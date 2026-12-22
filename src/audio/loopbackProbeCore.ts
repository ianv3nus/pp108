/**
 * Dedicated AudioWorklet cores for physical loopback latency measurement on C.A.S.E.'s principal AudioContext.
 * Strictly isolated from C.A.S.E. DSP, TapeCoreKernel, routing, and normal audio playback/monitoring.
 *
 * Separation & anti-feedback guarantees:
 * 1) LoopbackGeneratorProcessorCore has ZERO inputs and ONLY emits the controlled probe on `outputChannelIndex`.
 * 2) LoopbackCaptureProcessorCore captures `inBus[inputChannelIndex]` into a `currentFrame`-indexed ring buffer
 *    and ALWAYS writes strictly digital zero (0.0) to EVERY output channel and sample — NEVER copies input to output.
 */

// --- Generator Core (0 inputs -> 1 stereo output to main AudioContext.destination) ---

export type LoopbackGeneratorInboundMessage =
  | {
      type: 'emitProbe';
      trialIndex: number;
      probe: Float32Array;
      outputChannelIndex: number;
      gain: number;
    }
  | {
      type: 'abort';
    }
  | {
      type: 'dispose';
    };

export type LoopbackGeneratorOutboundMessage =
  | {
      type: 'probeStarted';
      trialIndex: number;
      emitStartFrame: number;
      emitAudioTimeSec: number;
    }
  | {
      type: 'probeFinished';
      trialIndex: number;
      emitStartFrame: number;
      sampleCount: number;
      finishAudioTimeSec: number;
    };

export class LoopbackGeneratorProcessorCore {
  private readonly sampleRate: number;
  private readonly postOutbound: (msg: LoopbackGeneratorOutboundMessage) => void;
  private disposed = false;

  private activeEmission: {
    trialIndex: number;
    probe: Float32Array;
    written: number;
    outputChannelIndex: number;
    gain: number;
    emitStartFrame: number | null;
  } | null = null;

  constructor(
    sampleRate: number,
    postOutbound: (msg: LoopbackGeneratorOutboundMessage) => void
  ) {
    this.sampleRate = Math.max(8000, sampleRate);
    this.postOutbound = postOutbound;
  }

  public isDisposed(): boolean {
    return this.disposed;
  }

  public handleMessage(msg: LoopbackGeneratorInboundMessage): void {
    if (!msg || typeof msg !== 'object') return;
    switch (msg.type) {
      case 'emitProbe': {
        if (this.disposed) return;
        this.activeEmission = {
          trialIndex: msg.trialIndex,
          probe: msg.probe,
          written: 0,
          outputChannelIndex: Math.max(0, Math.floor(msg.outputChannelIndex)),
          gain: Math.max(0.05, Math.min(0.85, msg.gain)),
          emitStartFrame: null,
        };
        return;
      }
      case 'abort': {
        this.activeEmission = null;
        return;
      }
      case 'dispose': {
        this.activeEmission = null;
        this.disposed = true;
        return;
      }
    }
  }

  public process(
    outBus: readonly Float32Array[],
    blockSize: number,
    audioTimeSec = 0,
    frameIndex?: number
  ): boolean {
    for (let ch = 0; ch < outBus.length; ch++) {
      outBus[ch].fill(0, 0, blockSize);
    }

    if (this.disposed || blockSize <= 0) {
      return !this.disposed;
    }

    const em = this.activeEmission;
    if (em) {
      const currentFrameIdx =
        typeof frameIndex === 'number' && Number.isFinite(frameIndex)
          ? Math.round(frameIndex)
          : Math.round(audioTimeSec * this.sampleRate);

      if (em.emitStartFrame === null) {
        em.emitStartFrame = currentFrameIdx;
        this.postOutbound({
          type: 'probeStarted',
          trialIndex: em.trialIndex,
          emitStartFrame: currentFrameIdx,
          emitAudioTimeSec: audioTimeSec,
        });
      }

      const startIdx = em.written;
      const outTarget = outBus[em.outputChannelIndex];
      const emitCount = Math.min(blockSize, em.probe.length - startIdx);
      if (outTarget && emitCount > 0) {
        const g = em.gain;
        for (let i = 0; i < emitCount; i++) {
          outTarget[i] = em.probe[startIdx + i] * g;
        }
      }
      em.written += emitCount;

      if (em.written >= em.probe.length) {
        const emitStartFrame = em.emitStartFrame;
        const trialIndex = em.trialIndex;
        const sampleCount = em.probe.length;
        this.activeEmission = null;
        this.postOutbound({
          type: 'probeFinished',
          trialIndex,
          emitStartFrame,
          sampleCount,
          finishAudioTimeSec: audioTimeSec + blockSize / this.sampleRate,
        });
      }
    }

    return true;
  }
}

// --- Capture Core (1 input from MediaStreamSource -> strictly digital ZERO output) ---

export type LoopbackCaptureInboundMessage =
  | {
      type: 'setInputChannel';
      inputChannelIndex: number;
    }
  | {
      type: 'startStabilization';
      sampleCount: number;
      inputChannelIndex: number;
    }
  | {
      type: 'startNoiseCheck';
      sampleCount: number;
      inputChannelIndex: number;
    }
  | {
      type: 'captureWindow';
      trialIndex: number;
      startFrame: number;
      sampleCount: number;
      inputChannelIndex: number;
    }
  | {
      type: 'abort';
    }
  | {
      type: 'dispose';
    };

export interface LoopbackRingBufferDiagnostics {
  ringCapacity: number;
  ringStartIndex: number;
  ringEndIndex: number;
  earliestAvailableFrame: number;
  latestEndFrame: number;
  windowAvailable: boolean;
  preEmitStartIndex: number | null;
  preEmitEndIndex: number | null;
}

export interface PreEmitRingNoiseMetrics {
  startFrame: number;
  endFrame: number;
  sampleCount: number;
  rms: number;
  peak: number;
  dcOffset: number;
}

export type LoopbackCaptureOutboundMessage =
  | {
      type: 'stabilizationComplete';
      discardedSamples: number;
      blocksProcessed: number;
      sampleRate: number;
      inputChannelCount: number;
      hadInputSignalBus: boolean;
      lastFrame: number;
    }
  | {
      type: 'noiseCheckComplete';
      captured: Float32Array;
      sampleRate: number;
      inputChannelCount: number;
      hadInputSignalBus: boolean;
      noiseStartFrame?: number;
      noiseEndFrame?: number;
      inputChannelIndex?: number;
    }
  | {
      type: 'trialCaptured';
      trialIndex: number;
      captured: Float32Array;
      sampleRate: number;
      inputChannelCount: number;
      hadInputSignalBus: boolean;
      startFrame: number;
      endFrame?: number;
      windowAvailable: boolean;
      ringBufferDiagnostics?: LoopbackRingBufferDiagnostics;
      preEmitNoiseFloor?: PreEmitRingNoiseMetrics | null;
    };

export class LoopbackCaptureProcessorCore {
  private readonly sampleRate: number;
  private readonly postOutbound: (msg: LoopbackCaptureOutboundMessage, transfer?: Transferable[]) => void;
  private disposed = false;

  private ring: Float32Array;
  private firstObservedFrame: number | null = null;
  private latestEndFrame = 0;
  private activeInputChannel = 0;
  private lastObservedInputChannels = 0;
  private lastHadBus = false;

  private stabilization: {
    targetSamples: number;
    discardedSamples: number;
    blocksProcessed: number;
    inputChannelIndex: number;
    observedInputChannels: number;
    hadBus: boolean;
  } | null = null;

  private noiseCheck: {
    buffer: Float32Array;
    written: number;
    startFrame: number | null;
    inputChannelIndex: number;
    observedInputChannels: number;
    hadBus: boolean;
  } | null = null;

  private pendingWindow: {
    trialIndex: number;
    startFrame: number;
    sampleCount: number;
    inputChannelIndex: number;
    observedInputChannels: number;
    hadBus: boolean;
  } | null = null;

  constructor(
    sampleRate: number,
    postOutbound: (msg: LoopbackCaptureOutboundMessage, transfer?: Transferable[]) => void,
    ringSeconds = 3
  ) {
    this.sampleRate = Math.max(8000, sampleRate);
    this.postOutbound = postOutbound;
    const cap = Math.max(16384, Math.ceil(this.sampleRate * Math.max(1, ringSeconds)));
    this.ring = new Float32Array(cap);
  }

  public isDisposed(): boolean {
    return this.disposed;
  }

  public handleMessage(msg: LoopbackCaptureInboundMessage): void {
    if (!msg || typeof msg !== 'object') return;
    switch (msg.type) {
      case 'setInputChannel': {
        this.activeInputChannel = Math.max(0, Math.floor(msg.inputChannelIndex));
        return;
      }
      case 'startStabilization': {
        this.noiseCheck = null;
        this.pendingWindow = null;
        const targetSamples = Math.max(0, Math.round(msg.sampleCount));
        const ch = Math.max(0, Math.floor(msg.inputChannelIndex));
        this.activeInputChannel = ch;
        this.stabilization = {
          targetSamples,
          discardedSamples: 0,
          blocksProcessed: 0,
          inputChannelIndex: ch,
          observedInputChannels: 0,
          hadBus: false,
        };
        return;
      }
      case 'startNoiseCheck': {
        this.stabilization = null;
        this.pendingWindow = null;
        const count = Math.max(128, Math.round(msg.sampleCount));
        const ch = Math.max(0, Math.floor(msg.inputChannelIndex));
        this.activeInputChannel = ch;
        this.noiseCheck = {
          buffer: new Float32Array(count),
          written: 0,
          startFrame: null,
          inputChannelIndex: ch,
          observedInputChannels: 0,
          hadBus: false,
        };
        return;
      }
      case 'captureWindow': {
        this.stabilization = null;
        this.noiseCheck = null;
        const ch = Math.max(0, Math.floor(msg.inputChannelIndex));
        this.activeInputChannel = ch;
        const sampleCount = Math.max(128, Math.round(msg.sampleCount));
        const startFrame = Math.round(msg.startFrame);
        this.pendingWindow = {
          trialIndex: msg.trialIndex,
          startFrame,
          sampleCount,
          inputChannelIndex: ch,
          observedInputChannels: this.lastObservedInputChannels,
          hadBus: this.lastHadBus,
        };
        this.tryFlushPendingWindow();
        return;
      }
      case 'abort': {
        this.stabilization = null;
        this.noiseCheck = null;
        this.pendingWindow = null;
        return;
      }
      case 'dispose': {
        this.stabilization = null;
        this.noiseCheck = null;
        this.pendingWindow = null;
        this.ring = new Float32Array(0);
        this.disposed = true;
        return;
      }
    }
  }

  private tryFlushPendingWindow(): void {
    const w = this.pendingWindow;
    if (!w || this.disposed || this.ring.length === 0) return;
    const endTarget = w.startFrame + w.sampleCount;
    if (this.latestEndFrame < endTarget) return;

    const ringLen = this.ring.length;
    const wrapIdx = (frame: number): number => ((frame % ringLen) + ringLen) % ringLen;
    const earliestAvailable = Math.max(
      this.firstObservedFrame ?? 0,
      this.latestEndFrame - ringLen
    );
    const windowAvailable = w.startFrame >= earliestAvailable;
    const captured = new Float32Array(w.sampleCount);
    if (windowAvailable) {
      for (let i = 0; i < w.sampleCount; i++) {
        captured[i] = this.ring[wrapIdx(w.startFrame + i)];
      }
    }

    const ringStartIndex = wrapIdx(w.startFrame);
    const ringEndIndex = wrapIdx(endTarget);

    // Zero-allocation read-only noise floor sample strictly preceding emitStartFrame
    const maxPreSamples = Math.min(2048, Math.round(this.sampleRate * 0.04));
    const availablePreSamples = Math.max(0, w.startFrame - earliestAvailable);
    const preSampleCount = windowAvailable ? Math.min(maxPreSamples, availablePreSamples) : 0;
    let preEmitNoiseFloor: PreEmitRingNoiseMetrics | null = null;
    let preEmitStartIndex: number | null = null;
    let preEmitEndIndex: number | null = null;
    if (preSampleCount >= 128) {
      const preStartFrame = w.startFrame - preSampleCount;
      preEmitStartIndex = wrapIdx(preStartFrame);
      preEmitEndIndex = ringStartIndex;
      let sum = 0;
      for (let i = 0; i < preSampleCount; i++) {
        sum += this.ring[wrapIdx(preStartFrame + i)];
      }
      const dcOffset = sum / preSampleCount;
      let sq = 0;
      let peak = 0;
      for (let i = 0; i < preSampleCount; i++) {
        const ac = this.ring[wrapIdx(preStartFrame + i)] - dcOffset;
        const abs = ac < 0 ? -ac : ac;
        if (abs > peak) peak = abs;
        sq += ac * ac;
      }
      preEmitNoiseFloor = {
        startFrame: preStartFrame,
        endFrame: w.startFrame,
        sampleCount: preSampleCount,
        rms: Math.sqrt(sq / preSampleCount),
        peak,
        dcOffset,
      };
    }

    const ringBufferDiagnostics: LoopbackRingBufferDiagnostics = {
      ringCapacity: ringLen,
      ringStartIndex,
      ringEndIndex,
      earliestAvailableFrame: earliestAvailable,
      latestEndFrame: this.latestEndFrame,
      windowAvailable,
      preEmitStartIndex,
      preEmitEndIndex,
    };

    const trialIndex = w.trialIndex;
    const startFrame = w.startFrame;
    const endFrame = endTarget;
    const inputChannelCount = Math.max(w.observedInputChannels, this.lastObservedInputChannels);
    const hadInputSignalBus = w.hadBus || this.lastHadBus;
    this.pendingWindow = null;

    this.postOutbound(
      {
        type: 'trialCaptured',
        trialIndex,
        captured,
        sampleRate: this.sampleRate,
        inputChannelCount,
        hadInputSignalBus,
        startFrame,
        endFrame,
        windowAvailable,
        ringBufferDiagnostics,
        preEmitNoiseFloor,
      },
      [captured.buffer]
    );
  }

  public process(
    inBus: readonly (Float32Array | undefined)[],
    outBus: readonly Float32Array[],
    blockSize: number,
    audioTimeSec = 0,
    frameIndex?: number
  ): boolean {
    // ABSOLUTE SAFETY INVARIANT: capture processor ALWAYS outputs digital zero (0.0) on all channels.
    // NEVER copies input to output under any circumstance.
    for (let ch = 0; ch < outBus.length; ch++) {
      outBus[ch].fill(0, 0, blockSize);
    }

    if (this.disposed || blockSize <= 0 || this.ring.length === 0) {
      return !this.disposed;
    }

    const currentFrameIdx =
      typeof frameIndex === 'number' && Number.isFinite(frameIndex)
        ? Math.round(frameIndex)
        : Math.round(audioTimeSec * this.sampleRate);

    if (inBus.length > 0) {
      this.lastHadBus = true;
      if (inBus.length > this.lastObservedInputChannels) {
        this.lastObservedInputChannels = inBus.length;
      }
    }

    // Explicit initial-sample discard stabilization phase: DO NOT store samples in ring buffer
    const st = this.stabilization;
    if (st) {
      if (inBus.length > 0) {
        st.hadBus = true;
        if (inBus.length > st.observedInputChannels) {
          st.observedInputChannels = inBus.length;
        }
      }
      st.discardedSamples += blockSize;
      st.blocksProcessed += 1;
      if (st.discardedSamples >= st.targetSamples) {
        this.ring.fill(0);
        this.firstObservedFrame = currentFrameIdx + blockSize;
        this.latestEndFrame = currentFrameIdx + blockSize;
        const payload: LoopbackCaptureOutboundMessage = {
          type: 'stabilizationComplete',
          discardedSamples: st.discardedSamples,
          blocksProcessed: st.blocksProcessed,
          sampleRate: this.sampleRate,
          inputChannelCount: st.observedInputChannels,
          hadInputSignalBus: st.hadBus,
          lastFrame: currentFrameIdx + blockSize,
        };
        this.stabilization = null;
        this.postOutbound(payload);
      }
      return true;
    }

    if (this.firstObservedFrame === null) {
      this.firstObservedFrame = currentFrameIdx;
    }

    // Store active input channel into rolling frame-indexed ring buffer
    const ringLen = this.ring.length;
    const activeInCh = inBus[this.activeInputChannel];
    for (let i = 0; i < blockSize; i++) {
      const ringIdx = (((currentFrameIdx + i) % ringLen) + ringLen) % ringLen;
      this.ring[ringIdx] = activeInCh && i < activeInCh.length ? activeInCh[i] : 0;
    }
    this.latestEndFrame = currentFrameIdx + blockSize;

    // Handle pre-flight silent noise check
    const nc = this.noiseCheck;
    if (nc) {
      if (inBus.length > 0) {
        nc.hadBus = true;
        if (inBus.length > nc.observedInputChannels) {
          nc.observedInputChannels = inBus.length;
        }
      }
      if (nc.startFrame === null) {
        nc.startFrame = currentFrameIdx;
      }
      const inCh = inBus[nc.inputChannelIndex];
      const rem = nc.buffer.length - nc.written;
      const take = Math.min(blockSize, rem);
      if (take > 0) {
        if (inCh && inCh.length >= take) {
          nc.buffer.set(inCh.subarray(0, take), nc.written);
        }
        nc.written += take;
      }
      if (nc.written >= nc.buffer.length) {
        const doneBuf = nc.buffer;
        const chCount = nc.observedInputChannels;
        const hadBus = nc.hadBus;
        const noiseStartFrame = nc.startFrame ?? currentFrameIdx;
        const noiseEndFrame = noiseStartFrame + doneBuf.length;
        const noiseInputCh = nc.inputChannelIndex;
        this.noiseCheck = null;
        this.postOutbound(
          {
            type: 'noiseCheckComplete',
            captured: doneBuf,
            sampleRate: this.sampleRate,
            inputChannelCount: chCount,
            hadInputSignalBus: hadBus,
            noiseStartFrame,
            noiseEndFrame,
            inputChannelIndex: noiseInputCh,
          },
          [doneBuf.buffer]
        );
      }
    }

    if (this.pendingWindow) {
      if (inBus.length > 0) {
        this.pendingWindow.hadBus = true;
        if (inBus.length > this.pendingWindow.observedInputChannels) {
          this.pendingWindow.observedInputChannels = inBus.length;
        }
      }
      this.tryFlushPendingWindow();
    }

    return true;
  }
}

// --- Legacy combined core retained for unit-test compatibility (never used for new separated path) ---

export type LoopbackProbeInboundMessage =
  | {
      type: 'startNoiseCheck';
      sampleCount: number;
      inputChannelIndex: number;
    }
  | {
      type: 'runTrial';
      trialIndex: number;
      probe: Float32Array;
      captureTotalSamples: number;
      outputChannelIndex: number;
      inputChannelIndex: number;
      gain: number;
    }
  | {
      type: 'abort';
    }
  | {
      type: 'dispose';
    };

export type LoopbackProbeOutboundMessage =
  | {
      type: 'noiseCheckComplete';
      captured: Float32Array;
      sampleRate: number;
      inputChannelCount: number;
      hadInputSignalBus: boolean;
    }
  | {
      type: 'trialComplete';
      trialIndex: number;
      captured: Float32Array;
      sampleRate: number;
      inputChannelCount: number;
      hadInputSignalBus: boolean;
      emitAudioTimeSec: number;
      finishAudioTimeSec: number;
    };

export class LoopbackProbeProcessorCore {
  private readonly sampleRate: number;
  private readonly postOutbound: (msg: LoopbackProbeOutboundMessage, transfer?: Transferable[]) => void;
  private disposed = false;

  private noiseBuffer: Float32Array | null = null;
  private noiseWritten = 0;
  private noiseInputChannel = 0;
  private noiseObservedInputChannels = 0;
  private noiseHadBus = false;

  private activeTrial: {
    trialIndex: number;
    probe: Float32Array;
    captured: Float32Array;
    written: number;
    outputChannelIndex: number;
    inputChannelIndex: number;
    gain: number;
    observedInputChannels: number;
    hadBus: boolean;
    emitAudioTimeSec: number | null;
  } | null = null;

  constructor(
    sampleRate: number,
    postOutbound: (msg: LoopbackProbeOutboundMessage, transfer?: Transferable[]) => void
  ) {
    this.sampleRate = Math.max(8000, sampleRate);
    this.postOutbound = postOutbound;
  }

  public isDisposed(): boolean {
    return this.disposed;
  }

  public handleMessage(msg: LoopbackProbeInboundMessage): void {
    if (!msg || typeof msg !== 'object') return;
    switch (msg.type) {
      case 'startNoiseCheck': {
        this.activeTrial = null;
        const count = Math.max(128, Math.round(msg.sampleCount));
        this.noiseBuffer = new Float32Array(count);
        this.noiseWritten = 0;
        this.noiseInputChannel = Math.max(0, Math.floor(msg.inputChannelIndex));
        this.noiseObservedInputChannels = 0;
        this.noiseHadBus = false;
        return;
      }
      case 'runTrial': {
        this.noiseBuffer = null;
        const total = Math.max(msg.probe.length + 128, Math.round(msg.captureTotalSamples));
        this.activeTrial = {
          trialIndex: msg.trialIndex,
          probe: msg.probe,
          captured: new Float32Array(total),
          written: 0,
          outputChannelIndex: Math.max(0, Math.floor(msg.outputChannelIndex)),
          inputChannelIndex: Math.max(0, Math.floor(msg.inputChannelIndex)),
          gain: Math.max(0.05, Math.min(0.85, msg.gain)),
          observedInputChannels: 0,
          hadBus: false,
          emitAudioTimeSec: null,
        };
        return;
      }
      case 'abort': {
        this.noiseBuffer = null;
        this.activeTrial = null;
        return;
      }
      case 'dispose': {
        this.noiseBuffer = null;
        this.activeTrial = null;
        this.disposed = true;
        return;
      }
    }
  }

  public process(
    inBus: readonly (Float32Array | undefined)[],
    outBus: readonly Float32Array[],
    blockSize: number,
    audioTimeSec = 0
  ): boolean {
    for (let ch = 0; ch < outBus.length; ch++) {
      outBus[ch].fill(0, 0, blockSize);
    }

    if (this.disposed || blockSize <= 0) {
      return !this.disposed;
    }

    if (this.noiseBuffer) {
      if (inBus.length > 0) {
        this.noiseHadBus = true;
        if (inBus.length > this.noiseObservedInputChannels) {
          this.noiseObservedInputChannels = inBus.length;
        }
      }
      const inCh = inBus[this.noiseInputChannel];
      const rem = this.noiseBuffer.length - this.noiseWritten;
      const take = Math.min(blockSize, rem);
      if (take > 0) {
        if (inCh && inCh.length >= take) {
          this.noiseBuffer.set(inCh.subarray(0, take), this.noiseWritten);
        }
        this.noiseWritten += take;
      }
      if (this.noiseWritten >= this.noiseBuffer.length) {
        const doneBuf = this.noiseBuffer;
        const chCount = this.noiseObservedInputChannels;
        const hadBus = this.noiseHadBus;
        this.noiseBuffer = null;
        this.postOutbound(
          {
            type: 'noiseCheckComplete',
            captured: doneBuf,
            sampleRate: this.sampleRate,
            inputChannelCount: chCount,
            hadInputSignalBus: hadBus,
          },
          [doneBuf.buffer]
        );
      }
      return true;
    }

    const tr = this.activeTrial;
    if (tr) {
      if (tr.emitAudioTimeSec === null) {
        tr.emitAudioTimeSec = audioTimeSec;
      }
      if (inBus.length > 0) {
        tr.hadBus = true;
        if (inBus.length > tr.observedInputChannels) {
          tr.observedInputChannels = inBus.length;
        }
      }

      const startIdx = tr.written;
      const outTarget = outBus[tr.outputChannelIndex];
      if (outTarget && startIdx < tr.probe.length) {
        const emitCount = Math.min(blockSize, tr.probe.length - startIdx);
        const g = tr.gain;
        for (let i = 0; i < emitCount; i++) {
          outTarget[i] = tr.probe[startIdx + i] * g;
        }
      }

      const inCh = inBus[tr.inputChannelIndex];
      const take = Math.min(blockSize, tr.captured.length - startIdx);
      if (take > 0) {
        if (inCh && inCh.length >= take) {
          tr.captured.set(inCh.subarray(0, take), startIdx);
        }
        tr.written += take;
      }

      if (tr.written >= tr.captured.length) {
        const finishedBuf = tr.captured;
        const trialIndex = tr.trialIndex;
        const chCount = tr.observedInputChannels;
        const hadBus = tr.hadBus;
        const emitTime = tr.emitAudioTimeSec ?? audioTimeSec;
        this.activeTrial = null;
        this.postOutbound(
          {
            type: 'trialComplete',
            trialIndex,
            captured: finishedBuf,
            sampleRate: this.sampleRate,
            inputChannelCount: chCount,
            hadInputSignalBus: hadBus,
            emitAudioTimeSec: emitTime,
            finishAudioTimeSec: audioTimeSec + blockSize / this.sampleRate,
          },
          [finishedBuf.buffer]
        );
      }
    }

    return true;
  }
}
