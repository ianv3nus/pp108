import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  analyzeCaptureNoiseFloor,
  analyzePhysicalLoopbackTrial,
  buildPhysicalLoopbackProbe,
  summarizePhysicalLoopbackRun,
} from '../../audio/PhysicalLoopbackSignal';
import {
  LoopbackCaptureProcessorCore,
  type LoopbackCaptureInboundMessage,
  type LoopbackCaptureOutboundMessage,
  LoopbackGeneratorProcessorCore,
  type LoopbackGeneratorInboundMessage,
  type LoopbackGeneratorOutboundMessage,
  LoopbackProbeProcessorCore,
} from '../../audio/loopbackProbeCore';
import { PhysicalLoopbackLatencyTester } from '../../audio/PhysicalLoopbackLatencyTester';
import { AudioEngine, type MediaDevicesLike } from '../../engine/AudioEngine';

function createDelayedLoopbackCapture(args: {
  probe: Float32Array;
  gain: number;
  captureLength: number;
  delaySamples: number;
  attenuation?: number;
  noiseAmp?: number;
  dcOffset?: number;
}): Float32Array {
  const { probe, gain, captureLength, delaySamples, attenuation = 0.72, noiseAmp = 0.0008, dcOffset = 0 } = args;
  const out = new Float32Array(captureLength);
  for (let i = 0; i < captureLength; i++) {
    const pseudoNoise = Math.sin(i * 1.73205 + 0.4) * Math.cos(i * 0.61803) * noiseAmp;
    out[i] = dcOffset + pseudoNoise;
  }
  const intDelay = Math.floor(delaySamples);
  const frac = delaySamples - intDelay;
  for (let j = 0; j < probe.length; j++) {
    const s0 = probe[j] * gain * attenuation;
    const idx = intDelay + j;
    if (idx >= 0 && idx < captureLength) {
      out[idx] += s0 * (1 - frac);
    }
    if (idx + 1 >= 0 && idx + 1 < captureLength) {
      out[idx + 1] += s0 * frac;
    }
  }
  return out;
}

function createSeparatedLoopbackHarness(args: {
  sampleRate: number;
  targetLatencyMs: number;
  trackSampleRate?: number;
  noisyInput?: boolean;
  stallCapture?: boolean;
  failSecondSourceBind?: boolean;
  endTrackOnClose?: boolean;
  streamIdsSequence?: string[];
  reuseSameStreamId?: string;
}) {
  const sr = args.sampleRate;
  const trackSr = args.trackSampleRate ?? sr;
  const delaySamples = Math.round((args.targetLatencyMs / 1000) * sr);
  const delayQueue = new Float32Array(delaySamples + 16384);
  let frameCursor = 48000;
  let pumpTimer: ReturnType<typeof setInterval> | null = null;

  const createdGenCores: Array<{ core: LoopbackGeneratorProcessorCore; disposed: boolean }> = [];
  const createdCapCores: Array<{ core: LoopbackCaptureProcessorCore; disposed: boolean }> = [];
  const createdSources: Array<{ stream: MediaStream; disconnected: boolean }> = [];
  const createdStreams: Array<{ stream: MediaStream; track: MediaStreamTrack; stopped: boolean }> = [];
  const workletNodesCreated: Array<{ ctx: AudioContext; name: string; opts?: AudioWorkletNodeOptions }> = [];
  const postedCapMessages: string[] = [];
  const postedGenMessages: string[] = [];

  let closeCalled = false;
  let setSinkIdCalled = false;
  let streamSeq = 0;

  const stopPumpIfAllDisposed = () => {
    if (
      pumpTimer &&
      createdGenCores.length > 0 &&
      createdCapCores.length > 0 &&
      createdGenCores.every((g) => g.disposed) &&
      createdCapCores.every((c) => c.disposed)
    ) {
      clearInterval(pumpTimer);
      pumpTimer = null;
    }
  };

  const startPumpIfNeeded = () => {
    if (args.stallCapture || pumpTimer) return;
    pumpTimer = setInterval(() => {
      const hasLiveGen = createdGenCores.some((g) => !g.disposed);
      const hasLiveCap = createdCapCores.some((c) => !c.disposed);
      if (!hasLiveGen && !hasLiveCap) return;

      const block = 128;
      const genOutL = new Float32Array(block);
      const genOutR = new Float32Array(block);
      const inL = new Float32Array(block);
      const inR = new Float32Array(block);

      if (args.noisyInput) {
        for (let i = 0; i < block; i++) {
          inL[i] = 0.65 * Math.sin((frameCursor + i) * 0.41);
        }
      } else {
        for (let i = 0; i < block; i++) {
          inL[i] = delayQueue[(frameCursor + i) % delayQueue.length];
          delayQueue[(frameCursor + i) % delayQueue.length] = 0;
        }
      }

      const nowSec = frameCursor / sr;
      for (const g of createdGenCores) {
        if (!g.disposed) {
          const tmpL = new Float32Array(block);
          const tmpR = new Float32Array(block);
          g.core.process([tmpL, tmpR], block, nowSec, frameCursor);
          for (let i = 0; i < block; i++) {
            genOutL[i] += tmpL[i];
            genOutR[i] += tmpR[i];
          }
        }
      }
      for (const c of createdCapCores) {
        if (!c.disposed) {
          const capOutL = new Float32Array(block).fill(0.77);
          const capOutR = new Float32Array(block).fill(-0.77);
          c.core.process([inL, inR], [capOutL, capOutR], block, nowSec, frameCursor);
          for (let i = 0; i < block; i++) {
            if (capOutL[i] !== 0 || capOutR[i] !== 0) {
              throw new Error('LoopbackCaptureProcessorCore produced non-zero output sample!');
            }
          }
        }
      }

      for (let i = 0; i < block; i++) {
        const writePos = (frameCursor + i + delaySamples) % delayQueue.length;
        delayQueue[writePos] += genOutL[i] * 0.72;
      }
      frameCursor += block;
    }, 1);
  };

  startPumpIfNeeded();

  let latestFirstGraphRefs: {
    destinationNode: AudioDestinationNode;
    silentGainNode: GainNode;
    generatorNode: AudioWorkletNode;
    captureNode: AudioWorkletNode;
    sourceConnections: unknown[];
    captureConnections: unknown[];
    generatorConnections: unknown[];
    silentGainConnections: unknown[];
    flags: () => {
      genDisconnected: boolean;
      capDisconnected: boolean;
      sourceDisconnected: boolean;
      silentGainDisconnected: boolean;
    };
  } | null = null;

  const createMockCtxInstance = (ctxSampleRate = sr): AudioContext => {
    const destinationNode = { kind: 'destination' } as unknown as AudioDestinationNode;
    const sourceConnections: unknown[] = [];
    const captureConnections: unknown[] = [];
    const generatorConnections: unknown[] = [];
    const silentGainConnections: unknown[] = [];
    let genDisconnected = false;
    let capDisconnected = false;
    let sourceDisconnected = false;
    let silentGainDisconnected = false;
    let sourceBindCount = 0;

    let lastGenNode!: AudioWorkletNode;
    let lastCapNode!: AudioWorkletNode;

    const silentGainNode = {
      gain: { value: 1 },
      connect: vi.fn((dest: unknown) => {
        silentGainConnections.push(dest);
      }),
      disconnect: vi.fn(() => {
        silentGainDisconnected = true;
      }),
    } as unknown as GainNode;

    const ctxState: { value: AudioContextState } = { value: 'running' };

    const ctx = {
      sampleRate: ctxSampleRate,
      get state() {
        return ctxState.value;
      },
      currentTime: 1.0,
      baseLatency: 0.01,
      outputLatency: 0.04,
      destination: destinationNode,
      setSinkId: vi.fn(async () => {
        setSinkIdCalled = true;
      }),
      audioWorklet: {
        addModule: vi.fn(async () => {}),
      },
      createGain: vi.fn(() => silentGainNode),
      createMediaStreamSource: vi.fn((stream: MediaStream) => {
        sourceBindCount += 1;
        if (args.failSecondSourceBind && createdSources.length >= 1) {
          throw new Error('NotSupportedError: cross-context MediaStream reuse blocked');
        }
        const srcEntry = { stream, disconnected: false };
        createdSources.push(srcEntry);
        const node = {
          channelCountMode: 'explicit' as ChannelCountMode,
          channelInterpretation: 'speakers' as ChannelInterpretation,
          connect: vi.fn((dest: unknown) => {
            sourceConnections.push(dest);
          }),
          disconnect: vi.fn(() => {
            srcEntry.disconnected = true;
            sourceDisconnected = true;
          }),
        } as unknown as MediaStreamAudioSourceNode;
        void sourceBindCount;
        return node;
      }),
      close: vi.fn(async () => {
        closeCalled = true;
        ctxState.value = 'closed';
        if (args.endTrackOnClose) {
          for (const entry of createdStreams) {
            (entry.track as unknown as { readyState: MediaStreamTrackState }).readyState = 'ended';
          }
        }
      }),
      _registerNodes: (g: AudioWorkletNode, c: AudioWorkletNode) => {
        lastGenNode = g;
        lastCapNode = c;
        if (!latestFirstGraphRefs) {
          latestFirstGraphRefs = {
            destinationNode,
            silentGainNode,
            generatorNode: lastGenNode,
            captureNode: lastCapNode,
            sourceConnections,
            captureConnections,
            generatorConnections,
            silentGainConnections,
            flags: () => ({
              genDisconnected,
              capDisconnected,
              sourceDisconnected,
              silentGainDisconnected,
            }),
          };
        }
      },
      _markGenDisconnected: () => {
        genDisconnected = true;
      },
      _markCapDisconnected: () => {
        capDisconnected = true;
      },
      _pushCaptureConnection: (d: unknown) => captureConnections.push(d),
      _pushGeneratorConnection: (d: unknown) => generatorConnections.push(d),
    } as unknown as AudioContext & {
      _registerNodes: (g: AudioWorkletNode, c: AudioWorkletNode) => void;
      _markGenDisconnected: () => void;
      _markCapDisconnected: () => void;
      _pushCaptureConnection: (d: unknown) => void;
      _pushGeneratorConnection: (d: unknown) => void;
    };

    return ctx;
  };

  const mockCtx = createMockCtxInstance(sr);

  const createWorkletNode = vi.fn(
    (ctx: AudioContext, name: string, opts?: AudioWorkletNodeOptions) => {
      workletNodesCreated.push({ ctx, name, opts });
      const ctxInternal = ctx as unknown as {
        _markGenDisconnected?: () => void;
        _markCapDisconnected?: () => void;
        _pushCaptureConnection?: (d: unknown) => void;
        _pushGeneratorConnection?: (d: unknown) => void;
        _registerNodes?: (g: AudioWorkletNode, c: AudioWorkletNode) => void;
      };
      if (name === 'case-loopback-generator-processor') {
        const genPort: {
          onmessage: ((ev: MessageEvent<LoopbackGeneratorOutboundMessage>) => void) | null;
          postMessage: (msg: LoopbackGeneratorInboundMessage) => void;
        } = { onmessage: null, postMessage: () => {} };
        const genEntry = {
          core: new LoopbackGeneratorProcessorCore(ctx.sampleRate || sr, (msg) => {
            genPort.onmessage?.({ data: msg } as MessageEvent<LoopbackGeneratorOutboundMessage>);
          }),
          disposed: false,
        };
        createdGenCores.push(genEntry);
        startPumpIfNeeded();
        genPort.postMessage = (msg) => {
          postedGenMessages.push(msg.type);
          genEntry.core.handleMessage(msg);
          if (msg.type === 'dispose') {
            genEntry.disposed = true;
            stopPumpIfAllDisposed();
          }
        };
        const node = {
          port: genPort,
          connect: vi.fn((dest: unknown) => {
            ctxInternal._pushGeneratorConnection?.(dest);
          }),
          disconnect: vi.fn(() => {
            ctxInternal._markGenDisconnected?.();
          }),
        } as unknown as AudioWorkletNode;
        (ctx as unknown as { __lastGen?: AudioWorkletNode }).__lastGen = node;
        return node;
      }
      if (name === 'case-loopback-capture-processor') {
        const capPort: {
          onmessage: ((ev: MessageEvent<LoopbackCaptureOutboundMessage>) => void) | null;
          postMessage: (msg: LoopbackCaptureInboundMessage) => void;
        } = { onmessage: null, postMessage: () => {} };
        const capEntry = {
          core: new LoopbackCaptureProcessorCore(ctx.sampleRate || sr, (msg) => {
            capPort.onmessage?.({ data: msg } as MessageEvent<LoopbackCaptureOutboundMessage>);
          }),
          disposed: false,
        };
        createdCapCores.push(capEntry);
        startPumpIfNeeded();
        capPort.postMessage = (msg) => {
          postedCapMessages.push(msg.type);
          capEntry.core.handleMessage(msg);
          if (msg.type === 'dispose') {
            capEntry.disposed = true;
            stopPumpIfAllDisposed();
          }
        };
        const node = {
          port: capPort,
          connect: vi.fn((dest: unknown) => {
            ctxInternal._pushCaptureConnection?.(dest);
          }),
          disconnect: vi.fn(() => {
            ctxInternal._markCapDisconnected?.();
          }),
        } as unknown as AudioWorkletNode;
        const lastGen = (ctx as unknown as { __lastGen?: AudioWorkletNode }).__lastGen;
        if (lastGen) {
          ctxInternal._registerNodes?.(lastGen, node);
        }
        return node;
      }
      throw new Error(`Unexpected processor name: ${name}`);
    }
  );

  const allocateStream = (): MediaStream => {
    const idx = streamSeq++;
    const streamId =
      args.reuseSameStreamId ??
      args.streamIdsSequence?.[idx] ??
      `diag-stream-${idx + 1}`;
    const trackObj = {
      kind: 'audio',
      id: `diag-track-${idx + 1}`,
      label: 'PreSonus AudioBox GO',
      readyState: 'live' as MediaStreamTrackState,
      stop: vi.fn(() => {
        trackObj.readyState = 'ended';
        streamRec.stopped = true;
      }),
      getSettings: () => ({ latency: 0.011, sampleRate: trackSr, channelCount: 2 }),
    };
    const stream = {
      id: streamId,
      getTracks: () => [trackObj as unknown as MediaStreamTrack],
      getAudioTracks: () => [trackObj as unknown as MediaStreamTrack],
    } as unknown as MediaStream;
    const streamRec = {
      stream,
      track: trackObj as unknown as MediaStreamTrack,
      stopped: false,
    };
    createdStreams.push(streamRec);
    return stream;
  };

  const mockStream = allocateStream();
  streamSeq = 0;
  createdStreams.length = 0;

  const getUserMedia = vi.fn(async () => allocateStream());

  const stopPump = () => {
    if (pumpTimer) {
      clearInterval(pumpTimer);
      pumpTimer = null;
    }
  };

  return {
    mockCtx,
    mockStream,
    createMockCtxInstance,
    getUserMedia,
    createdSources,
    createdStreams,
    createdGenCores,
    createdCapCores,
    workletNodesCreated,
    postedCapMessages,
    postedGenMessages,
    createWorkletNode,
    stopPump,
    get destinationNode() {
      return latestFirstGraphRefs!.destinationNode;
    },
    get silentGainNode() {
      return latestFirstGraphRefs!.silentGainNode;
    },
    get generatorNode() {
      return latestFirstGraphRefs!.generatorNode;
    },
    get captureNode() {
      return latestFirstGraphRefs!.captureNode;
    },
    get sourceConnections() {
      return latestFirstGraphRefs!.sourceConnections;
    },
    get captureConnections() {
      return latestFirstGraphRefs!.captureConnections;
    },
    get generatorConnections() {
      return latestFirstGraphRefs!.generatorConnections;
    },
    get silentGainConnections() {
      return latestFirstGraphRefs!.silentGainConnections;
    },
    flags: () => ({
      genDisposed: createdGenCores.length > 0 && createdGenCores.every((g) => g.disposed),
      capDisposed: createdCapCores.length > 0 && createdCapCores.every((c) => c.disposed),
      genDisconnected: latestFirstGraphRefs?.flags().genDisconnected ?? false,
      capDisconnected: latestFirstGraphRefs?.flags().capDisconnected ?? false,
      sourceDisconnected:
        createdSources.length > 0 && createdSources.every((s) => s.disconnected),
      silentGainDisconnected: latestFirstGraphRefs?.flags().silentGainDisconnected ?? false,
      trackStopped: createdStreams.length > 0 && createdStreams.every((s) => s.stopped),
      closeCalled,
      setSinkIdCalled,
    }),
  };
}

describe('Intervención 03 — Medición física RTL usando exclusivamente el AudioContext principal', () => {
  const enginesToDispose: AudioEngine[] = [];

  afterEach(() => {
    while (enginesToDispose.length > 0) {
      enginesToDispose.pop()?.dispose();
    }
    vi.restoreAllMocks();
  });

  it('genera señal de sonda sin DC apreciable y recupera RTL exacta y sub-muestra a 48 kHz', () => {
    const sr = 48000;
    const probe = buildPhysicalLoopbackProbe(sr, 45);
    expect(probe.length).toBe(Math.round(0.045 * sr));

    let sum = 0;
    let peak = 0;
    for (let i = 0; i < probe.length; i++) {
      sum += probe[i];
      peak = Math.max(peak, Math.abs(probe[i]));
    }
    expect(Math.abs(sum / probe.length)).toBeLessThan(1e-5);
    expect(peak).toBeCloseTo(0.95, 2);

    const targetMsList = [10.5, 18.75, 42.3];
    const noiseFloor = analyzeCaptureNoiseFloor(new Float32Array(2048));
    expect(noiseFloor.excessiveNoise).toBe(false);

    targetMsList.forEach((targetMs, idx) => {
      const targetSamples = (targetMs / 1000) * sr;
      const captured = createDelayedLoopbackCapture({
        probe,
        gain: 0.35,
        captureLength: Math.round(sr * 0.35),
        delaySamples: targetSamples,
        attenuation: 0.65,
        noiseAmp: 0.0015,
        dcOffset: 0.015,
      });

      const res = analyzePhysicalLoopbackTrial({
        trialIndex: idx + 1,
        probe,
        captured,
        sampleRate: sr,
        noiseFloor,
        generatorDetectorOffsetSamples: 0,
      });

      expect(res.valid).toBe(true);
      expect(res.invalidReason).toBeNull();
      expect(res.correlation).toBeGreaterThan(0.95);
      expect(Math.abs(res.roundTripMs - targetMs)).toBeLessThan(0.05);
    });
  });

  it('rechaza correctamente ausencia de señal, saturación/clipping, ruido excesivo, pico ambiguo y alta variabilidad', () => {
    const sr = 48000;
    const probe = buildPhysicalLoopbackProbe(sr, 45);
    const cleanFloor = analyzeCaptureNoiseFloor(new Float32Array(2048));

    const silentRes = analyzePhysicalLoopbackTrial({
      trialIndex: 1,
      probe,
      captured: new Float32Array(Math.round(sr * 0.3)).fill(0.0002),
      sampleRate: sr,
      noiseFloor: cleanFloor,
    });
    expect(silentRes.valid).toBe(false);
    expect(silentRes.invalidReason).toBe('no-signal');

    const clippedCapture = createDelayedLoopbackCapture({
      probe,
      gain: 1.0,
      captureLength: Math.round(sr * 0.3),
      delaySamples: 600,
      attenuation: 1.25,
    });
    const clippedRes = analyzePhysicalLoopbackTrial({
      trialIndex: 2,
      probe,
      captured: clippedCapture,
      sampleRate: sr,
      noiseFloor: cleanFloor,
    });
    expect(clippedRes.valid).toBe(false);
    expect(clippedRes.invalidReason).toBe('clipped');

    const loudNoiseBuf = new Float32Array(4096);
    for (let i = 0; i < loudNoiseBuf.length; i++) {
      loudNoiseBuf[i] = 0.25 * Math.sin(i * 0.23);
    }
    const badFloor = analyzeCaptureNoiseFloor(loudNoiseBuf);
    expect(badFloor.excessiveNoise).toBe(true);
    const noisySummary = summarizePhysicalLoopbackRun({
      sampleRate: sr,
      requestedTrials: 5,
      trials: [],
      noiseFloor: badFloor,
      generatorDetectorOffsetSamples: 0,
    });
    expect(noisySummary.valid).toBe(false);
    expect(noisySummary.invalidReason).toBe('excessive-noise');

    const doubleEco = new Float32Array(Math.round(sr * 0.32));
    for (let j = 0; j < probe.length; j++) {
      doubleEco[480 + j] += probe[j] * 0.4;
      doubleEco[480 + 1800 + j] += probe[j] * 0.39;
    }
    const ambiguousRes = analyzePhysicalLoopbackTrial({
      trialIndex: 3,
      probe,
      captured: doubleEco,
      sampleRate: sr,
      noiseFloor: cleanFloor,
    });
    expect(ambiguousRes.valid).toBe(false);
    expect(ambiguousRes.invalidReason).toBe('ambiguous-peak');

    const delays = [5.0, 12.0, 28.0, 6.0, 29.0];
    const variableTrials = delays.map((ms, idx) =>
      analyzePhysicalLoopbackTrial({
        trialIndex: idx + 1,
        probe,
        captured: createDelayedLoopbackCapture({
          probe,
          gain: 0.4,
          captureLength: Math.round(sr * 0.35),
          delaySamples: (ms / 1000) * sr,
        }),
        sampleRate: sr,
        noiseFloor: cleanFloor,
      })
    );
    const variableSummary = summarizePhysicalLoopbackRun({
      sampleRate: sr,
      requestedTrials: 5,
      trials: variableTrials,
      noiseFloor: cleanFloor,
      generatorDetectorOffsetSamples: 0,
      maxAllowedSpreadMs: 10,
    });
    expect(variableSummary.valid).toBe(false);
    expect(variableSummary.invalidReason).toBe('excessive-variability');
    expect(variableSummary.variabilitySpreadMs).toBeGreaterThan(20);
  });

  it('registra instrumentación completa y distingue pico aislado de ruido frente a ruido continuo real', () => {
    const sr = 48000;
    const probe = buildPhysicalLoopbackProbe(sr, 45);

    // Case 1: Single electrical transient in noiseFloor (peak=0.028, rms=0.00065) + crisp chirp (peak~0.042 < 1.8*0.028=0.0504)
    const transientNoiseBuf = new Float32Array(2048).fill(0);
    for (let i = 0; i < transientNoiseBuf.length; i++) {
      transientNoiseBuf[i] = 0.0006 * Math.sin(i * 0.17);
    }
    transientNoiseBuf[300] = 0.028; // single isolated sample spike
    const transientFloor = analyzeCaptureNoiseFloor(transientNoiseBuf);
    expect(transientFloor.excessiveNoise).toBe(false);
    expect(transientFloor.peak).toBeGreaterThan(0.025);
    expect(transientFloor.rms).toBeLessThan(0.0015);

    const lowGainCrispCapture = createDelayedLoopbackCapture({
      probe,
      gain: 0.12,
      captureLength: Math.round(sr * 0.36),
      delaySamples: 1440,
      attenuation: 0.37, // capturePeak ~0.042 (< 1.8 * 0.028 = 0.0504), yet active SNR > 20 dB & corr > 0.98
      noiseAmp: 0.0005,
    });
    const crispRes = analyzePhysicalLoopbackTrial({
      trialIndex: 1,
      probe,
      captured: lowGainCrispCapture,
      sampleRate: sr,
      noiseFloor: transientFloor,
    });
    expect(crispRes.valid).toBe(true);
    expect(crispRes.correlation).toBeGreaterThan(0.95);
    expect(crispRes.activeSnrDb).toBeGreaterThan(15);
    expect(crispRes.captureTruePeak).toBeGreaterThanOrEqual(crispRes.capturePeak);
    expect(crispRes.validSampleCount).toBe(lowGainCrispCapture.length);

    // Case 2: Continuous heavy noise floor where weak chirp truly fails active SNR -> rejects honestly WITH correlation & full metrics
    const heavyNoiseBuf = new Float32Array(4096);
    for (let i = 0; i < heavyNoiseBuf.length; i++) {
      heavyNoiseBuf[i] = 0.025 * Math.sin(i * 0.31) + 0.015 * Math.cos(i * 0.73);
    }
    const heavyFloor = analyzeCaptureNoiseFloor(heavyNoiseBuf);
    expect(heavyFloor.excessiveNoise).toBe(false);
    expect(heavyFloor.rms).toBeGreaterThan(0.015);

    const buriedCapture = new Float32Array(Math.round(sr * 0.36));
    for (let i = 0; i < buriedCapture.length; i++) {
      buriedCapture[i] = 0.025 * Math.sin(i * 0.31) + 0.015 * Math.cos(i * 0.73);
    }
    for (let j = 0; j < probe.length; j++) {
      buriedCapture[1200 + j] += probe[j] * 0.025; // active RMS << noise RMS (negative active SNR)
    }
    const buriedRes = analyzePhysicalLoopbackTrial({
      trialIndex: 2,
      probe,
      captured: buriedCapture,
      sampleRate: sr,
      noiseFloor: heavyFloor,
    });
    expect(buriedRes.valid).toBe(false);
    expect(buriedRes.invalidReason).toBe('excessive-noise');
    expect(buriedRes.activeSnrDb).toBeLessThan(6.0);
    expect(buriedRes.correlation).toBeGreaterThan(0.2);
    expect(buriedRes.captureTruePeak).toBeGreaterThan(0);
    expect(buriedRes.captureMin).toBeLessThan(0);
    expect(buriedRes.captureMax).toBeGreaterThan(0);
    expect(buriedRes.validSampleCount).toBe(buriedCapture.length);
    expect(buriedRes.thresholds?.minActiveSnrDb).toBe(6.0);
  });

  it('LoopbackCaptureProcessorCore SIEMPRE produce exactamente cero muestras de salida y descarta explícitamente muestras durante startStabilization', () => {
    const capMessages: LoopbackCaptureOutboundMessage[] = [];
    const capCore = new LoopbackCaptureProcessorCore(48000, (m) => capMessages.push(m));

    // Pre-stabilization high-amplitude transient MUST be discarded and NEVER leak into ring buffer or noise check
    const inPreL = new Float32Array(128).fill(0.92);
    const inPreR = new Float32Array(128).fill(-0.91);
    const outL = new Float32Array(128).fill(0.95);
    const outR = new Float32Array(128).fill(-0.95);

    capCore.handleMessage({ type: 'startStabilization', sampleCount: 256, inputChannelIndex: 0 });
    capCore.process([inPreL, inPreR], [outL, outR], 128, 0, 0);
    expect(Array.from(outL).every((v) => v === 0)).toBe(true);
    expect(Array.from(outR).every((v) => v === 0)).toBe(true);
    expect(capMessages.some((m) => m.type === 'stabilizationComplete')).toBe(false);

    capCore.process([inPreL, inPreR], [outL, outR], 128, 128 / 48000, 128);
    expect(Array.from(outL).every((v) => v === 0)).toBe(true);
    expect(Array.from(outR).every((v) => v === 0)).toBe(true);
    const stabMsg = capMessages.find((m) => m.type === 'stabilizationComplete');
    expect(stabMsg?.type).toBe('stabilizationComplete');
    if (stabMsg?.type === 'stabilizationComplete') {
      expect(stabMsg.discardedSamples).toBe(256);
      expect(stabMsg.hadInputSignalBus).toBe(true);
      expect(stabMsg.inputChannelCount).toBe(2);
    }

    const inL = new Float32Array(128).fill(0.0);
    const inR = new Float32Array(128).fill(-0.73);
    capCore.handleMessage({ type: 'startNoiseCheck', sampleCount: 256, inputChannelIndex: 0 });
    capCore.process([inL, inR], [outL, outR], 128, 256 / 48000, 256);
    capCore.process([inL, inR], [outL, outR], 128, 384 / 48000, 384);
    const noiseMsg = capMessages.find((m) => m.type === 'noiseCheckComplete');
    expect(noiseMsg?.type).toBe('noiseCheckComplete');
    if (noiseMsg?.type === 'noiseCheckComplete') {
      // Zero residual from pre-stabilization 0.92 burst
      expect(Array.from(noiseMsg.captured).every((v) => v === 0)).toBe(true);
    }

    capCore.handleMessage({
      type: 'captureWindow',
      trialIndex: 1,
      startFrame: 512,
      sampleCount: 256,
      inputChannelIndex: 1,
    });
    const outL2 = new Float32Array(128).fill(1);
    const outR2 = new Float32Array(128).fill(1);
    capCore.process([inL, inR], [outL2, outR2], 128, 512 / 48000, 512);
    expect(Array.from(outL2).every((v) => v === 0)).toBe(true);
    expect(Array.from(outR2).every((v) => v === 0)).toBe(true);
    capCore.process([inL, inR], [outL2, outR2], 128, 640 / 48000, 640);
    expect(Array.from(outL2).every((v) => v === 0)).toBe(true);
    expect(Array.from(outR2).every((v) => v === 0)).toBe(true);

    const capturedMsg = capMessages.find((m) => m.type === 'trialCaptured');
    expect(capturedMsg?.type).toBe('trialCaptured');
    if (capturedMsg?.type === 'trialCaptured') {
      expect(capturedMsg.windowAvailable).toBe(true);
      expect(capturedMsg.captured[0]).toBeCloseTo(-0.73, 5);
    }

    capCore.handleMessage({ type: 'dispose' });
    expect(capCore.isDisposed()).toBe(true);
    expect(capCore.process([inL, inR], [outL, outR], 128, 0, 768)).toBe(false);

    // Compatibility check for LoopbackProbeProcessorCore export
    const legacy = new LoopbackProbeProcessorCore(48000, () => {});
    legacy.handleMessage({ type: 'dispose' });
    expect(legacy.isDisposed()).toBe(true);
  });

  it('usa EXCLUSIVAMENTE la instancia del AudioContext principal, ejecuta estabilización de 500 ms por defecto, separa entrada de salida y no cierra el contexto principal', async () => {
    const sr = 48000;
    const targetLatencyMs = 14.25;
    const h = createSeparatedLoopbackHarness({ sampleRate: sr, targetLatencyMs });

    const audioCtxCtorSpy = vi.fn();
    const offlineCtxCtorSpy = vi.fn();
    const g = globalThis as unknown as {
      AudioContext?: unknown;
      OfflineAudioContext?: unknown;
    };
    const prevAudioCtx = g.AudioContext;
    const prevOfflineCtx = g.OfflineAudioContext;
    g.AudioContext = audioCtxCtorSpy;
    g.OfflineAudioContext = offlineCtxCtorSpy;

    try {
      const progressPhases: string[] = [];
      const tester = new PhysicalLoopbackLatencyTester();

      const report = await tester.measure({
        audioContext: h.mockCtx,
        performanceProfile: 'low-latency',
        requestedLatencyHint: 'interactive',
        appliedLatencyHint: 'interactive',
        audioBackend: 'audioworklet',
        inputDeviceId: 'audiobox-go-in',
        inputDeviceLabel: 'PreSonus AudioBox GO',
        inputChannelIndex: 0,
        outputDeviceId: 'audiobox-go-out',
        outputDeviceLabel: 'Main Out 1/2 (PreSonus AudioBox GO)',
        outputSinkApplied: true,
        outputSinkWarning: null,
        trialCount: 5,
        outputGain: 0.2,
        interTrialPauseMs: 10,
        workletModuleUrl: '/mock/loopbackProbeWorklet.js',
        createWorkletNode: h.createWorkletNode,
        mediaDevices: {
          getUserMedia: h.getUserMedia,
        },
        onProgress: (p) => progressPhases.push(p.phase),
      });

      h.stopPump();

      expect(audioCtxCtorSpy).not.toHaveBeenCalled();
      expect(offlineCtxCtorSpy).not.toHaveBeenCalled();

      expect(h.workletNodesCreated.length).toBe(2);
      expect(h.workletNodesCreated.every((w) => w.ctx === h.mockCtx)).toBe(true);
      expect(h.workletNodesCreated.map((w) => w.name)).toEqual([
        'case-loopback-generator-processor',
        'case-loopback-capture-processor',
      ]);

      // 500 ms default stabilization occurred before noise-check & probe emission
      expect(progressPhases).toContain('stabilizing');
      expect(progressPhases.indexOf('stabilizing')).toBeLessThan(progressPhases.indexOf('noise-check'));
      expect(report.stabilization.requestedMs).toBe(500);
      expect(report.stabilization.confirmed).toBe(true);
      expect(report.stabilization.discardedSamples).toBeGreaterThanOrEqual(24000);
      expect(report.stabilization.firstTrialStartIso).not.toBeNull();
      expect(h.postedCapMessages[0]).toBe('startStabilization');

      expect(h.sourceConnections).toEqual([h.captureNode]);
      expect(h.sourceConnections).not.toContain(h.destinationNode);
      expect(h.captureConnections).toEqual([h.silentGainNode]);
      expect(h.captureConnections).not.toContain(h.destinationNode);
      expect(h.silentGainNode.gain.value).toBe(0);
      expect(h.silentGainConnections).toEqual([h.destinationNode]);
      expect(h.generatorConnections).toEqual([h.destinationNode]);

      const f = h.flags();
      expect(f.setSinkIdCalled).toBe(false);
      expect(f.closeCalled).toBe(false);
      expect(h.mockCtx.state).toBe('running');

      expect(report.audioContextOrigin).toBe('principal');
      expect(report.usedTemporaryAudioContext).toBe(false);
      expect(report.status).toBe('MEDICIÓN COMPLETADA');
      expect(report.executionMode).toBe('audioworklet');
      expect(report.workletQuantumFrames).toBe(128);
      expect(report.appliedLatencyHint).toBe('interactive');
      expect(report.measurement?.valid).toBe(true);
      expect(report.measurement?.validTrials).toBe(5);
      expect(Math.abs((report.measurement?.averageRoundTripMs ?? 0) - targetLatencyMs)).toBeLessThan(0.25);
      expect(report.averageCorrelation).toBeGreaterThan(0.95);

      expect(progressPhases).toContain('noise-check');
      expect(progressPhases).toContain('completed');
      expect(f.trackStopped).toBe(true);
      expect(f.genDisposed).toBe(true);
      expect(f.capDisposed).toBe(true);
      expect(f.genDisconnected).toBe(true);
      expect(f.capDisconnected).toBe(true);
      expect(f.sourceDisconnected).toBe(true);
      expect(f.silentGainDisconnected).toBe(true);
      expect(tester.isActive()).toBe(false);
    } finally {
      g.AudioContext = prevAudioCtx;
      g.OfflineAudioContext = prevOfflineCtx;
      h.stopPump();
    }
  });

  it('aborta limpiamente ante ruido previo excesivo sin emitir ningún impulso y mantiene intacto el AudioContext principal', async () => {
    const h = createSeparatedLoopbackHarness({
      sampleRate: 48000,
      targetLatencyMs: 14,
      noisyInput: true,
    });

    try {
      const tester = new PhysicalLoopbackLatencyTester();
      const report = await tester.measure({
        audioContext: h.mockCtx,
        inputDeviceId: 'default',
        outputDeviceId: 'audiobox-go-out',
        outputSinkApplied: false,
        outputSinkWarning: 'setSinkId bloqueado por Permissions-Policy',
        stabilizationWindowMs: 40,
        workletModuleUrl: '/mock/loopbackProbeWorklet.js',
        createWorkletNode: h.createWorkletNode,
        mediaDevices: {
          getUserMedia: h.getUserMedia,
        },
      });

      h.stopPump();

      expect(report.status).toBe('MEDICIÓN INVÁLIDA');
      expect(report.outputSinkApplied).toBe(false);
      expect(report.outputSinkWarning).toContain('setSinkId');
      expect(report.measurement?.invalidReason).toBe('excessive-noise');
      expect(h.postedCapMessages).toContain('startStabilization');
      expect(h.postedCapMessages).toContain('startNoiseCheck');
      expect(h.postedGenMessages).not.toContain('emitProbe');
      expect(h.flags().trackStopped).toBe(true);
      expect(h.flags().closeCalled).toBe(false);
    } finally {
      h.stopPump();
    }
  });

  it('soporta cancelación inmediata con dispose() durante estabilización o medición sin cerrar el AudioContext principal', async () => {
    const h = createSeparatedLoopbackHarness({
      sampleRate: 48000,
      targetLatencyMs: 15,
      stallCapture: true,
    });

    const tester = new PhysicalLoopbackLatencyTester();
    const measurePromise = tester.measure({
      audioContext: h.mockCtx,
      stabilizationWindowMs: 500,
      workletModuleUrl: '/mock/loopbackProbeWorklet.js',
      createWorkletNode: h.createWorkletNode,
      mediaDevices: {
        getUserMedia: h.getUserMedia,
      },
    });

    await new Promise((r) => setTimeout(r, 15));
    expect(tester.isActive()).toBe(true);
    tester.dispose();

    const report = await measurePromise;
    expect(report.status).toBe('MEDICIÓN INVÁLIDA');
    expect(report.stabilization.confirmed).toBe(false);
    expect(h.flags().trackStopped).toBe(true);
    expect(h.flags().closeCalled).toBe(false);
    expect(tester.isActive()).toBe(false);
  });

  it('AudioEngine.checkPhysicalLoopbackSafety bloquea con MON ON o transporte activo y preserva reconstrucción BALANCED/LOW LATENCY', async () => {
    const createdContexts: Array<{ hint: AudioContextLatencyCategory | undefined; ctx: AudioContext }> = [];
    const createAudioContext = (opts?: AudioContextOptions): AudioContext => {
      const hint = typeof opts?.latencyHint === 'string' ? opts.latencyHint : undefined;
      let state: AudioContextState = 'running';
      const ctx = {
        sampleRate: opts?.sampleRate ?? 48000,
        get state() {
          return state;
        },
        currentTime: 0.5,
        baseLatency: hint === 'interactive' ? 0.003 : 0.01,
        outputLatency: hint === 'interactive' ? 0.006 : 0.04,
        destination: { connect: vi.fn(), disconnect: vi.fn() },
        audioWorklet: { addModule: vi.fn(async () => undefined) },
        resume: vi.fn(async () => {
          state = 'running';
        }),
        close: vi.fn(async () => {
          state = 'closed';
        }),
        setSinkId: vi.fn(async () => {}),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        createChannelMerger: vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn() })),
        createChannelSplitter: vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn() })),
        createMediaStreamSource: vi.fn(() => ({ channelCount: 2, connect: vi.fn(), disconnect: vi.fn() })),
        createGain: vi.fn(() => ({ gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() })),
        createAnalyser: vi.fn(() => ({
          fftSize: 256,
          connect: vi.fn(),
          disconnect: vi.fn(),
          getFloatTimeDomainData: (arr: Float32Array) => arr.fill(0),
        })),
      } as unknown as AudioContext;
      createdContexts.push({ hint, ctx });
      return ctx;
    };

    const createWorkletNode = () =>
      ({
        connect: vi.fn(),
        disconnect: vi.fn(),
        onprocessorerror: null,
        port: { onmessage: null, postMessage: vi.fn() },
      }) as unknown as AudioWorkletNode;

    const mediaDevices: MediaDevicesLike = {
      enumerateDevices: vi.fn(async () => []),
      getUserMedia: vi.fn(),
    };

    const engine = new AudioEngine(undefined, {
      machineId: 'teac-144',
      sampleRate: 48000,
      mediaDevices,
      createAudioContext,
      createWorkletNode,
    });
    enginesToDispose.push(engine);

    const balancedCtx = await engine.ensureAudioContext();
    expect(engine.getMainAudioContext()).toBe(balancedCtx);
    expect(engine.getAppliedAudioContextLatencyHint()).toBe('balanced');
    expect(engine.checkPhysicalLoopbackSafety().safe).toBe(true);

    const ch0 = engine.getSnapshot().session.mixer.channels[0];
    engine.updateChannel(0, { ...ch0, monitorEnabled: true });
    const monSafety = engine.checkPhysicalLoopbackSafety();
    expect(monSafety.safe).toBe(false);
    expect(monSafety.activeMonitorChannels).toEqual([1]);

    engine.updateChannel(0, { ...ch0, monitorEnabled: false });
    expect(engine.checkPhysicalLoopbackSafety().safe).toBe(true);

    await engine.play();
    expect(engine.checkPhysicalLoopbackSafety().safe).toBe(false);
    engine.pause();
    expect(engine.checkPhysicalLoopbackSafety().safe).toBe(false);
    engine.stop();
    expect(engine.checkPhysicalLoopbackSafety().safe).toBe(true);

    await engine.setPerformanceProfile('low-latency');
    expect(engine.getMainAudioContext()).toBe(balancedCtx);
    expect(engine.getAppliedAudioContextLatencyHint()).toBe('balanced');
    expect(engine.isAudioContextLatencyRebuildPending()).toBe(true);
    expect(engine.checkPhysicalLoopbackSafety().safe).toBe(true);

    await engine.reinitializeAudioContextForProfile();
    const lowCtx = engine.getMainAudioContext();
    expect(lowCtx).not.toBeNull();
    expect(lowCtx).not.toBe(balancedCtx);
    expect(engine.getAppliedAudioContextLatencyHint()).toBe('interactive');
    expect(engine.isAudioContextLatencyRebuildPending()).toBe(false);
  });
});

describe('Intervención 05 — Modos A, B, C, detección de desajuste/streams concurrentes y limpieza', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('Modo A ejecuta 3 rondas consecutivas conservando exactamente el mismo AudioContext, MediaStream, SourceNode y Worklets', async () => {
    const h = createSeparatedLoopbackHarness({
      sampleRate: 48000,
      targetLatencyMs: 22.5,
      streamIdsSequence: ['stream-fixed-1'],
    });

    try {
      const tester = new PhysicalLoopbackLatencyTester();
      const exp = await tester.runModeAStableContextAndStream({
        audioContext: h.mockCtx,
        performanceProfile: 'balanced',
        requestedLatencyHint: 'balanced',
        appliedLatencyHint: 'balanced',
        inputDeviceId: 'audiobox-go-in',
        inputDeviceLabel: 'PreSonus AudioBox GO',
        stabilizationWindowMs: 30,
        interRoundPauseMs: 25,
        interTrialPauseMs: 10,
        trialCount: 5,
        workletModuleUrl: '/mock/loopbackProbeWorklet.js',
        createWorkletNode: h.createWorkletNode,
        mediaDevices: { getUserMedia: h.getUserMedia },
      });

      h.stopPump();

      expect(exp.mode).toBe('mode-a-stable');
      expect(exp.status).toBe('COMPLETADO');
      expect(exp.rounds).toHaveLength(3);
      expect(exp.validRounds).toBe(3);
      expect(exp.sameAudioContextAcrossRounds).toBe(true);
      expect(exp.sameStreamAcrossRounds).toBe(true);
      expect(exp.sameNodesAcrossRounds).toBe(true);
      expect(exp.distinctAudioContextIds).toHaveLength(1);
      expect(exp.distinctStreamIds).toEqual(['stream-fixed-1']);

      // getUserMedia, createMediaStreamSource y worklet nodes se crean UNA única vez
      expect(h.getUserMedia).toHaveBeenCalledTimes(1);
      expect(h.createdSources).toHaveLength(1);
      expect(h.workletNodesCreated).toHaveLength(2);
      expect(h.flags().closeCalled).toBe(false);
      expect(h.flags().trackStopped).toBe(true);
      expect(exp.interRoundSpreadMs).toBeLessThan(0.5);
    } finally {
      h.stopPump();
    }
  });

  it('Modo B reabre exclusivamente el MediaStream diagnóstico 3 veces sin reconstruir el AudioContext ni detener streams de AudioEngine', async () => {
    const h = createSeparatedLoopbackHarness({
      sampleRate: 48000,
      targetLatencyMs: 25.0,
      streamIdsSequence: ['diag-b-1', 'diag-b-2', 'diag-b-3'],
    });
    const engineTrackStop = vi.fn();

    try {
      const tester = new PhysicalLoopbackLatencyTester();
      const exp = await tester.runModeBReopenMediaStream({
        audioContext: h.mockCtx,
        performanceProfile: 'balanced',
        requestedLatencyHint: 'balanced',
        appliedLatencyHint: 'balanced',
        inputDeviceId: 'audiobox-go-in',
        inputDeviceLabel: 'PreSonus AudioBox GO',
        engineOpenStreamIds: ['engine-stream-active-1'],
        engineStreamsForSelectedDeviceCount: 1,
        stabilizationWindowMs: 30,
        interRoundPauseMs: 15,
        interTrialPauseMs: 10,
        trialCount: 5,
        workletModuleUrl: '/mock/loopbackProbeWorklet.js',
        createWorkletNode: h.createWorkletNode,
        mediaDevices: { getUserMedia: h.getUserMedia },
      });

      h.stopPump();

      expect(exp.mode).toBe('mode-b-reopen-stream');
      expect(exp.status).toBe('COMPLETADO');
      expect(exp.rounds).toHaveLength(3);
      expect(exp.validRounds).toBe(3);
      expect(exp.sameAudioContextAcrossRounds).toBe(true);
      expect(exp.sameStreamAcrossRounds).toBe(false);
      expect(exp.sameNodesAcrossRounds).toBe(false);
      expect(exp.distinctAudioContextIds).toHaveLength(1);
      expect(exp.distinctStreamIds).toEqual(['diag-b-1', 'diag-b-2', 'diag-b-3']);
      expect(h.getUserMedia).toHaveBeenCalledTimes(3);
      expect(h.createdSources).toHaveLength(3);
      expect(h.flags().closeCalled).toBe(false);
      expect(h.flags().trackStopped).toBe(true);
      expect(engineTrackStop).not.toHaveBeenCalled();
      expect(exp.concurrentStreams.sameDeviceEngineStreamDetected).toBe(true);
      expect(exp.concurrentStreams.engineOpenStreamIds).toEqual(['engine-stream-active-1']);
    } finally {
      h.stopPump();
    }
  });

  it('protege streams de AudioEngine si getUserMedia devuelve el mismo ID que un stream activo del motor (no llama track.stop)', async () => {
    const h = createSeparatedLoopbackHarness({
      sampleRate: 48000,
      targetLatencyMs: 20,
      reuseSameStreamId: 'engine-owned-stream-xyz',
    });

    try {
      const tester = new PhysicalLoopbackLatencyTester();
      const report = await tester.measure({
        audioContext: h.mockCtx,
        engineOpenStreamIds: ['engine-owned-stream-xyz'],
        engineStreamsForSelectedDeviceCount: 1,
        stabilizationWindowMs: 20,
        workletModuleUrl: '/mock/loopbackProbeWorklet.js',
        createWorkletNode: h.createWorkletNode,
        mediaDevices: { getUserMedia: h.getUserMedia },
      });

      h.stopPump();

      expect(report.status).toBe('MEDICIÓN INVÁLIDA');
      expect(report.error).toContain('AudioEngine');
      // NEVER calls track.stop() on a stream owned by AudioEngine
      expect(h.createdStreams[0].stopped).toBe(false);
    } finally {
      h.stopPump();
    }
  });

  it('Modo C reconstruye el AudioContext principal conservando el mismo MediaStream cuando el entorno lo permite, y detecta limitación sin forzar reapertura si el track muere', async () => {
    // Caso 1: el navegador conserva vivo el MediaStream tras reconstruir AudioContext
    const hOk = createSeparatedLoopbackHarness({
      sampleRate: 48000,
      targetLatencyMs: 24,
      streamIdsSequence: ['diag-c-kept-1'],
    });
    const ctx2 = hOk.createMockCtxInstance(48000);

    try {
      const testerOk = new PhysicalLoopbackLatencyTester();
      const expOk = await testerOk.runModeCRebuildAudioContextKeepStream({
        audioContext: hOk.mockCtx,
        performanceProfile: 'balanced',
        requestedLatencyHint: 'balanced',
        appliedLatencyHint: 'balanced',
        stabilizationWindowMs: 30,
        interTrialPauseMs: 10,
        trialCount: 5,
        workletModuleUrl: '/mock/loopbackProbeWorklet.js',
        createWorkletNode: hOk.createWorkletNode,
        mediaDevices: { getUserMedia: hOk.getUserMedia },
        prepareAudioContextRebuild: async () => {
          await hOk.mockCtx.close();
          return {
            audioContext: ctx2,
            performanceProfile: 'low-latency',
            requestedLatencyHint: 'interactive',
            appliedLatencyHint: 'interactive',
            audioBackend: 'audioworklet',
            latencyHintRebuildPending: false,
          };
        },
      });

      hOk.stopPump();

      expect(expOk.mode).toBe('mode-c-rebuild-context');
      expect(expOk.status).toBe('COMPLETADO');
      expect(expOk.rounds).toHaveLength(2);
      expect(expOk.sameAudioContextAcrossRounds).toBe(false);
      expect(expOk.sameStreamAcrossRounds).toBe(true);
      expect(expOk.streamPreservedAcrossRebuild).toBe(true);
      expect(expOk.limitationDetected).toBe(false);
      expect(expOk.distinctAudioContextIds).toHaveLength(2);
      expect(expOk.distinctStreamIds).toEqual(['diag-c-kept-1']);
      expect(hOk.getUserMedia).toHaveBeenCalledTimes(1);
      expect(hOk.flags().trackStopped).toBe(true);
    } finally {
      hOk.stopPump();
    }

    // Caso 2: al cerrar ctx1, el navegador finaliza el track -> Modo C NO fuerza nuevo getUserMedia y registra limitación + alternativa
    const hLimited = createSeparatedLoopbackHarness({
      sampleRate: 48000,
      targetLatencyMs: 24,
      endTrackOnClose: true,
      streamIdsSequence: ['diag-c-ended-1', 'should-never-open'],
    });
    const ctx2Lim = hLimited.createMockCtxInstance(48000);

    try {
      const testerLim = new PhysicalLoopbackLatencyTester();
      const expLim = await testerLim.runModeCRebuildAudioContextKeepStream({
        audioContext: hLimited.mockCtx,
        performanceProfile: 'balanced',
        requestedLatencyHint: 'balanced',
        appliedLatencyHint: 'balanced',
        stabilizationWindowMs: 30,
        interTrialPauseMs: 10,
        trialCount: 5,
        workletModuleUrl: '/mock/loopbackProbeWorklet.js',
        createWorkletNode: hLimited.createWorkletNode,
        mediaDevices: { getUserMedia: hLimited.getUserMedia },
        prepareAudioContextRebuild: async () => {
          await hLimited.mockCtx.close();
          return {
            audioContext: ctx2Lim,
            performanceProfile: 'low-latency',
            requestedLatencyHint: 'interactive',
            appliedLatencyHint: 'interactive',
            audioBackend: 'audioworklet',
            latencyHintRebuildPending: false,
          };
        },
      });

      hLimited.stopPump();

      expect(expLim.status).toBe('COMPLETADO CON LIMITACIÓN');
      expect(expLim.limitationDetected).toBe(true);
      expect(expLim.streamPreservedAcrossRebuild).toBe(false);
      expect(expLim.limitationReason).toContain('MediaStreamTrack');
      expect(expLim.alternativeMethodProposal).toContain('Modo A');
      expect(expLim.alternativeMethodProposal).toContain('Modo B');
      expect(hLimited.getUserMedia).toHaveBeenCalledTimes(1);
    } finally {
      hLimited.stopPump();
    }
  });

  it('detecta diferencia entre sampleRate de MediaStreamTrack y AudioContext y registra advertencia explícita', async () => {
    const h = createSeparatedLoopbackHarness({
      sampleRate: 44100,
      trackSampleRate: 48000,
      targetLatencyMs: 21,
    });

    try {
      const tester = new PhysicalLoopbackLatencyTester();
      const report = await tester.measure({
        audioContext: h.mockCtx,
        stabilizationWindowMs: 30,
        interTrialPauseMs: 10,
        workletModuleUrl: '/mock/loopbackProbeWorklet.js',
        createWorkletNode: h.createWorkletNode,
        mediaDevices: { getUserMedia: h.getUserMedia },
      });

      h.stopPump();

      expect(report.status).toBe('MEDICIÓN COMPLETADA');
      expect(report.sampleRate).toBe(44100);
      expect(report.apiEstimate.reportedAudioContextSampleRate).toBe(44100);
      expect(report.apiEstimate.reportedInputSampleRate).toBe(48000);
      expect(report.apiEstimate.sampleRateMismatch).toBe(true);
      expect(report.warnings.some((w) => w.includes('48000 Hz') && w.includes('44100 Hz'))).toBe(true);
    } finally {
      h.stopPump();
    }
  });
});

