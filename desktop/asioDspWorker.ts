import { parentPort, workerData } from 'node:worker_threads';
import { performance } from 'node:perf_hooks';
import { createRequire } from 'node:module';
import {
  WorkletProcessorCore,
  type WorkletInboundMessage,
  type WorkletOutboundMessage,
} from '../src/engine/WorkletProcessorCore';
import {
  ASIO_MAX_BLOCK_FRAMES,
  SAB_CTRL,
  type AsioWorkerCommand,
  type AsioWorkerEvent,
  type AsioWorkerInitData,
  type AsioWorkerStats,
} from './asioSharedLayout';

const initData = workerData as AsioWorkerInitData;
const port = parentPort;
if (!port) {
  throw new Error('asioDspWorker must be executed inside a Node.js worker_threads Worker.');
}

const ctrl = new Int32Array(initData.ctrlSab);
const captureData = new Float32Array(initData.captureSab);
const renderData = new Float32Array(initData.renderSab);
const inCh = initData.inputChannels;
const outCh = initData.outputChannels;
const cap = initData.capacityFrames;
const mask = cap - 1;

// Real ASIO mode requires native waitForCaptureBlock (SetEvent on Win32 / eventfd on Linux).
// Only standalone software tests (addonPath === null && requireNativeWait === false) use the timed fallback.
const requireNativeWait = initData.requireNativeWait ?? initData.addonPath !== null;
const FALLBACK_POLL_INTERVAL_MS = 4;
let nativeWaitForCapture: ((lastSeq: number, timeoutMs: number) => boolean) | null = null;
let nativeWaitError: string | null = null;
if (initData.addonPath) {
  try {
    const req = createRequire(__filename);
    const addon = req(initData.addonPath) as {
      waitForCaptureBlock?: (lastSeq: number, timeoutMs: number) => boolean;
    };
    if (typeof addon.waitForCaptureBlock === 'function') {
      nativeWaitForCapture = addon.waitForCaptureBlock.bind(addon);
    } else {
      nativeWaitError = `Addon ASIO en ${initData.addonPath} no exporta waitForCaptureBlock().`;
    }
  } catch (err) {
    nativeWaitError = `No se pudo cargar el addon ASIO en ${initData.addonPath}: ${
      err instanceof Error ? err.message : String(err)
    }`;
  }
} else if (requireNativeWait) {
  nativeWaitError = 'Falta addonPath para inicializar waitForCaptureBlock() en el worker ASIO.';
}
const nativeWaitAvailable = nativeWaitForCapture !== null;

function postEvent(ev: AsioWorkerEvent): void {
  port!.postMessage(ev);
}

// Single authoritative TEAC 144 DSP engine — zero duplicate or simplified DSP implementation.
let core = new WorkletProcessorCore(
  initData.deviceSampleRate,
  (msg: WorkletOutboundMessage) => {
    postEvent({ type: 'outbound', message: msg });
  },
  undefined,
  'teac-144',
  {
    projectSampleRate: initData.projectSampleRate,
    performanceProfile: 'balanced',
  }
);

// Pre-allocated audio scratch buffers (zero heap allocation inside steady-state DSP loop)
const inScratch: Float32Array[] = Array.from(
  { length: inCh },
  () => new Float32Array(ASIO_MAX_BLOCK_FRAMES)
);
const outScratchL = new Float32Array(ASIO_MAX_BLOCK_FRAMES);
const outScratchR = new Float32Array(ASIO_MAX_BLOCK_FRAMES);
const inSliceViews: Float32Array[] = inScratch.map((b) => b.subarray(0, initData.blockFrames));
let outSliceL = outScratchL.subarray(0, initData.blockFrames);
let outSliceR = outScratchR.subarray(0, initData.blockFrames);

let activeBlockFrames = Math.max(32, Math.min(ASIO_MAX_BLOCK_FRAMES, initData.blockFrames));
let activeSampleRateHz = initData.deviceSampleRate;
let running = false;
let shuttingDown = false;
let lastSeenSeq = 0;

// Fixed-capacity rolling DSP timing collector (zero per-block allocation)
const TIMING_WINDOW = 256;
const timingSamples = new Float64Array(TIMING_WINDOW);
const sortedScratch = new Float64Array(TIMING_WINDOW);
let timingWriteIdx = 0;
let timingCount = 0;
let timingMaxUs = 0;
let processedBlocks = 0;
let lastStatsPostMs = 0;
const STATS_POST_INTERVAL_MS = 150;

const waitSamples = new Float64Array(TIMING_WINDOW);
const waitSortedScratch = new Float64Array(TIMING_WINDOW);
let waitWriteIdx = 0;
let waitCount = 0;
let waitMaxUs = 0;

function updateSliceViews(blockFrames: number): void {
  activeBlockFrames = Math.max(32, Math.min(ASIO_MAX_BLOCK_FRAMES, blockFrames));
  for (let ch = 0; ch < inCh; ch++) {
    inSliceViews[ch] = inScratch[ch].subarray(0, activeBlockFrames);
  }
  outSliceL = outScratchL.subarray(0, activeBlockFrames);
  outSliceR = outScratchR.subarray(0, activeBlockFrames);
}

function resetWorkerStats(): void {
  timingWriteIdx = 0;
  timingCount = 0;
  timingMaxUs = 0;
  processedBlocks = 0;
  lastStatsPostMs = 0;
  timingSamples.fill(0);
  waitWriteIdx = 0;
  waitCount = 0;
  waitMaxUs = 0;
  waitSamples.fill(0);
}

function recordDspUs(elapsedUs: number): void {
  timingSamples[timingWriteIdx] = elapsedUs;
  timingWriteIdx = (timingWriteIdx + 1) % TIMING_WINDOW;
  if (timingCount < TIMING_WINDOW) timingCount += 1;
  if (elapsedUs > timingMaxUs) timingMaxUs = elapsedUs;
  processedBlocks += 1;
}

function recordWaitUs(elapsedUs: number): void {
  if (!(elapsedUs >= 0) || !Number.isFinite(elapsedUs)) return;
  waitSamples[waitWriteIdx] = elapsedUs;
  waitWriteIdx = (waitWriteIdx + 1) % TIMING_WINDOW;
  if (waitCount < TIMING_WINDOW) waitCount += 1;
  if (elapsedUs > waitMaxUs) waitMaxUs = elapsedUs;
}

function availableCaptureFrames(): number {
  const w = Atomics.load(ctrl, SAB_CTRL.CAPTURE_WRITE_IDX) >>> 0;
  const r = Atomics.load(ctrl, SAB_CTRL.CAPTURE_READ_IDX) >>> 0;
  return (w - r) >>> 0;
}

function buildWorkerStats(): AsioWorkerStats {
  let sabCaptureWaitAvgUs = 0;
  let sabCaptureWaitP99Us = 0;
  if (waitCount > 0) {
    let wSum = 0;
    for (let i = 0; i < waitCount; i++) {
      const v = waitSamples[i];
      waitSortedScratch[i] = v;
      wSum += v;
    }
    const wView = waitSortedScratch.subarray(0, waitCount);
    wView.sort();
    sabCaptureWaitAvgUs = wSum / waitCount;
    sabCaptureWaitP99Us = wView[Math.min(waitCount - 1, Math.floor(waitCount * 0.99))];
  }

  const dspBudgetUs = activeSampleRateHz > 0 ? (activeBlockFrames * 1e6) / activeSampleRateHz : 2666.7;
  const n = timingCount;
  if (n === 0) {
    return {
      dspAvgUs: 0,
      dspP95Us: 0,
      dspP99Us: 0,
      dspMaxUs: 0,
      dspWindowMaxUs: 0,
      dspBudgetUs,
      dspCpuLoadPercent: 0,
      dspJitterUs: 0,
      sabCaptureWaitAvgUs,
      sabCaptureWaitP99Us,
      sabCaptureWaitMaxUs: waitMaxUs,
      processedBlocks,
      captureSabStaleDrops: Atomics.load(ctrl, SAB_CTRL.CAPTURE_STALE_DROPS) >>> 0,
      renderSabOverflowDrops: Atomics.load(ctrl, SAB_CTRL.RENDER_OVERFLOW_DROPS) >>> 0,
      workerDeadlineMisses: Atomics.load(ctrl, SAB_CTRL.WORKER_DEADLINE_MISSES) >>> 0,
      nativeWaitAvailable,
      nativeWaitError,
    };
  }
  let sum = 0;
  let mean = 0;
  let m2 = 0;
  let windowMaxUs = 0;
  for (let i = 0; i < n; i++) {
    const v = timingSamples[i];
    sortedScratch[i] = v;
    sum += v;
    if (v > windowMaxUs) windowMaxUs = v;
    const d = v - mean;
    mean += d / (i + 1);
    m2 += d * (v - mean);
  }
  const view = sortedScratch.subarray(0, n);
  view.sort();
  const dspAvgUs = sum / n;
  const dspCpuLoadPercent = dspBudgetUs > 0 ? (dspAvgUs / dspBudgetUs) * 100 : 0;
  return {
    dspAvgUs,
    dspP95Us: view[Math.min(n - 1, Math.floor(n * 0.95))],
    dspP99Us: view[Math.min(n - 1, Math.floor(n * 0.99))],
    dspMaxUs: timingMaxUs,
    dspWindowMaxUs: windowMaxUs,
    dspBudgetUs,
    dspCpuLoadPercent,
    dspJitterUs: n > 1 ? Math.sqrt(m2 / (n - 1)) : 0,
    sabCaptureWaitAvgUs,
    sabCaptureWaitP99Us,
    sabCaptureWaitMaxUs: waitMaxUs,
    processedBlocks,
    captureSabStaleDrops: Atomics.load(ctrl, SAB_CTRL.CAPTURE_STALE_DROPS) >>> 0,
    renderSabOverflowDrops: Atomics.load(ctrl, SAB_CTRL.RENDER_OVERFLOW_DROPS) >>> 0,
    workerDeadlineMisses: Atomics.load(ctrl, SAB_CTRL.WORKER_DEADLINE_MISSES) >>> 0,
    nativeWaitAvailable,
    nativeWaitError,
  };
}

function readCaptureBlock(frames: number): boolean {
  const w = Atomics.load(ctrl, SAB_CTRL.CAPTURE_WRITE_IDX) >>> 0;
  let r = Atomics.load(ctrl, SAB_CTRL.CAPTURE_READ_IDX) >>> 0;
  let avail = (w - r) >>> 0;
  if (avail < frames) return false;

  // Guard against runaway latency buildup: if capture queue exceeds 3 blocks, drop oldest stale blocks.
  const maxQueue = frames * 3;
  if (avail > maxQueue) {
    const dropBlocks = Math.floor((avail - frames) / frames);
    const dropFrames = dropBlocks * frames;
    r = (r + dropFrames) >>> 0;
    Atomics.store(ctrl, SAB_CTRL.CAPTURE_READ_IDX, r | 0);
    Atomics.add(ctrl, SAB_CTRL.CAPTURE_STALE_DROPS, dropBlocks);
    avail = (w - r) >>> 0;
    if (avail < frames) return false;
  }

  const start = r & mask;
  const firstPart = Math.min(frames, cap - start);
  const secondPart = frames - firstPart;

  for (let ch = 0; ch < inCh; ch++) {
    const planeOffset = ch * cap;
    const dst = inSliceViews[ch];
    dst.set(captureData.subarray(planeOffset + start, planeOffset + start + firstPart), 0);
    if (secondPart > 0) {
      dst.set(captureData.subarray(planeOffset, planeOffset + secondPart), firstPart);
    }
  }

  Atomics.store(ctrl, SAB_CTRL.CAPTURE_READ_IDX, ((r + frames) >>> 0) | 0);
  return true;
}

function writeRenderBlock(frames: number): boolean {
  const w = Atomics.load(ctrl, SAB_CTRL.RENDER_WRITE_IDX) >>> 0;
  const r = Atomics.load(ctrl, SAB_CTRL.RENDER_READ_IDX) >>> 0;
  const freeFrames = (cap - ((w - r) >>> 0)) >>> 0;
  if (freeFrames < frames) {
    Atomics.add(ctrl, SAB_CTRL.RENDER_OVERFLOW_DROPS, 1);
    return false;
  }

  const start = w & mask;
  const firstPart = Math.min(frames, cap - start);
  const secondPart = frames - firstPart;

  if (outCh >= 1) {
    renderData.set(outSliceL.subarray(0, firstPart), start);
    if (secondPart > 0) {
      renderData.set(outSliceL.subarray(firstPart, frames), 0);
    }
  }
  if (outCh >= 2) {
    const planeR = cap;
    renderData.set(outSliceR.subarray(0, firstPart), planeR + start);
    if (secondPart > 0) {
      renderData.set(outSliceR.subarray(firstPart, frames), planeR);
    }
  }

  Atomics.store(ctrl, SAB_CTRL.RENDER_WRITE_IDX, ((w + frames) >>> 0) | 0);
  Atomics.add(ctrl, SAB_CTRL.RENDER_WRITE_SEQ, 1);
  return true;
}

function drainPendingCaptureBlocks(): number {
  const budgetUs = activeSampleRateHz > 0 ? (activeBlockFrames * 1e6) / activeSampleRateHz : 2666.7;
  let drained = 0;
  while (readCaptureBlock(activeBlockFrames)) {
    const t0 = performance.now();
    try {
      core.process(inSliceViews, outSliceL, outSliceR, activeBlockFrames);
    } catch (err) {
      outSliceL.fill(0);
      outSliceR.fill(0);
      postEvent({
        type: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
    }
    const elapsedUs = (performance.now() - t0) * 1000;
    recordDspUs(elapsedUs);
    if (elapsedUs > budgetUs) {
      Atomics.add(ctrl, SAB_CTRL.WORKER_DEADLINE_MISSES, 1);
    }
    writeRenderBlock(activeBlockFrames);
    drained += 1;
  }
  return drained;
}

let pollTimer: NodeJS.Immediate | null = null;
let backoffTimer: NodeJS.Timeout | null = null;
let consecutiveEmptyWakes = 0;

function clearScheduledTimers(): void {
  if (pollTimer) {
    clearImmediate(pollTimer);
    pollTimer = null;
  }
  if (backoffTimer) {
    clearTimeout(backoffTimer);
    backoffTimer = null;
  }
}

function schedulePump(): void {
  pollTimer = null;
  backoffTimer = null;
  if (shuttingDown || !running) return;
  let drained = 0;
  let fastTimeoutReturn = false;
  if (nativeWaitForCapture) {
    // Low-jitter OS wake driven by C++ RT callback (SetEvent on Win32 / eventfd on Linux).
    // 15 ms fallback timeout avoids 500 Hz idle OS wakeups when stopped; RT SetEvent still wakes immediately.
    const waitT0 = performance.now();
    const woken = nativeWaitForCapture(lastSeenSeq, 15);
    const waitUs = (performance.now() - waitT0) * 1000;
    const seqBeforeDrain = Atomics.load(ctrl, SAB_CTRL.CAPTURE_WRITE_SEQ) >>> 0;
    if (woken || seqBeforeDrain !== lastSeenSeq || availableCaptureFrames() >= activeBlockFrames) {
      lastSeenSeq = seqBeforeDrain;
      drained = drainPendingCaptureBlocks();
      if (drained > 0) {
        recordWaitUs(waitUs);
        consecutiveEmptyWakes = 0;
      } else {
        consecutiveEmptyWakes += 1;
      }
    } else if (waitUs < 1000) {
      // Native wait returned false immediately (e.g. C++ running_ == false during stop/reset).
      // Back off with a timed wait instead of spinning on setImmediate.
      fastTimeoutReturn = true;
      consecutiveEmptyWakes += 1;
    } else {
      consecutiveEmptyWakes = 0;
    }
  } else {
    // Standalone / software-test fallback only (never allowed in real ASIO mode).
    // Strictly timed wait — never an unbounded setImmediate() busy-spin loop.
    drained = drainPendingCaptureBlocks();
  }

  const nowMs = performance.now();
  if (nowMs - lastStatsPostMs >= STATS_POST_INTERVAL_MS) {
    lastStatsPostMs = nowMs;
    postEvent({ type: 'stats', stats: buildWorkerStats() });
  }

  if (running && !shuttingDown) {
    if (!nativeWaitForCapture) {
      backoffTimer = setTimeout(schedulePump, FALLBACK_POLL_INTERVAL_MS);
    } else if (fastTimeoutReturn || (drained === 0 && consecutiveEmptyWakes >= 3)) {
      // Anti-spin guard: if native wait returned false immediately or repeated wakeups occur
      // with no full capture block available, yield with a timed wait instead of setImmediate.
      backoffTimer = setTimeout(schedulePump, fastTimeoutReturn ? FALLBACK_POLL_INTERVAL_MS : 1);
    } else {
      pollTimer = setImmediate(schedulePump);
    }
  }
}

port.on('message', (cmd: AsioWorkerCommand) => {
  switch (cmd.type) {
    case 'dspMessage': {
      try {
        core.handleMessage(cmd.message as WorkletInboundMessage);
      } catch (err) {
        postEvent({
          type: 'error',
          message: err instanceof Error ? err.message : String(err),
        });
      }
      break;
    }
    case 'configure': {
      const nextSr = Math.max(8000, cmd.sampleRateHz);
      if (Math.abs(nextSr - activeSampleRateHz) > 0.5) {
        activeSampleRateHz = nextSr;
        const projSr: 44100 | 48000 = nextSr === 44100 ? 44100 : 48000;
        core.handleMessage({ type: 'dispose' });
        core = new WorkletProcessorCore(
          nextSr,
          (msg: WorkletOutboundMessage) => postEvent({ type: 'outbound', message: msg }),
          undefined,
          'teac-144',
          { projectSampleRate: projSr, performanceProfile: 'balanced' }
        );
        updateSliceViews(cmd.blockFrames);
        resetWorkerStats();
        postEvent({ type: 'coreReset', sampleRateHz: nextSr, blockFrames: activeBlockFrames });
      } else {
        // Same sample rate (e.g. buffer-size change or kAsioResetRequest):
        // preserve WorkletProcessorCore instance, tape chunks, transport position, EQ, PRE, Dolby B intact.
        updateSliceViews(cmd.blockFrames);
        resetWorkerStats();
      }
      break;
    }
    case 'start': {
      if (requireNativeWait && !nativeWaitAvailable) {
        const message =
          nativeWaitError ??
          'waitForCaptureBlock() no está disponible en el worker ASIO; se bloquea el inicio para evitar busy-spin.';
        running = false;
        clearScheduledTimers();
        postEvent({ type: 'error', message });
        postEvent({ type: 'stats', stats: buildWorkerStats() });
        break;
      }
      if (!running) {
        running = true;
        consecutiveEmptyWakes = 0;
        lastSeenSeq = Atomics.load(ctrl, SAB_CTRL.CAPTURE_WRITE_SEQ) >>> 0;
        schedulePump();
      }
      break;
    }
    case 'stop': {
      running = false;
      consecutiveEmptyWakes = 0;
      clearScheduledTimers();
      postEvent({ type: 'stats', stats: buildWorkerStats() });
      postEvent({ type: 'stopAck' });
      break;
    }
    case 'resetStats': {
      resetWorkerStats();
      postEvent({ type: 'stats', stats: buildWorkerStats() });
      break;
    }
    case 'shutdown': {
      running = false;
      shuttingDown = true;
      consecutiveEmptyWakes = 0;
      clearScheduledTimers();
      core.handleMessage({ type: 'dispose' });
      process.exit(0);
    }
  }
});

function warmupDisposableCore(): void {
  const frames = activeBlockFrames;
  const dummyCore = new WorkletProcessorCore(
    activeSampleRateHz,
    () => {},
    undefined,
    'teac-144',
    {
      projectSampleRate: initData.projectSampleRate,
      performanceProfile: 'balanced',
    }
  );
  const warmInputs = Array.from({ length: inCh }, () => new Float32Array(frames));
  const discardL = new Float32Array(frames);
  const discardR = new Float32Array(frames);
  for (let b = 0; b < 64; b++) {
    for (let i = 0; i < frames; i++) {
      warmInputs[0][i] = Math.sin((b * frames + i) * 0.11) * 0.25;
    }
    dummyCore.process(warmInputs, discardL, discardR, frames);
  }
  for (let ch = 0; ch < inCh; ch++) warmInputs[ch].fill(0);
  dummyCore.handleMessage({ type: 'play' });
  for (let b = 0; b < 256; b++) {
    dummyCore.process(warmInputs, discardL, discardR, frames);
  }
  dummyCore.handleMessage({ type: 'stop' });
  dummyCore.handleMessage({ type: 'dispose' });
}

if (requireNativeWait && !nativeWaitAvailable) {
  postEvent({
    type: 'error',
    message:
      nativeWaitError ??
      'waitForCaptureBlock() no está disponible en el worker ASIO; no se iniciará el bucle de procesamiento.',
  });
} else {
  // Warm up V8 JIT paths using a throwaway silent core before signaling ready.
  // Leaves the real `core` instance completely untouched and writes zero audio to renderSab.
  warmupDisposableCore();
}

postEvent({ type: 'ready', nativeWaitAvailable, nativeWaitError });
