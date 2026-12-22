import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ControlledProfileComparisonRunner,
  formatControlledProfileComparisonSummary,
  type ControlledProfileComparisonReport,
} from '../../audio/ControlledProfileComparison';
import type { HardwareValidationController } from '../../audio/HardwareStabilityValidator';
import { SharedMediaStreamManager } from '../../audio/SharedMediaStreamManager';
import {
  LoopbackCaptureProcessorCore,
  LoopbackGeneratorProcessorCore,
  type LoopbackCaptureInboundMessage,
  type LoopbackCaptureOutboundMessage,
  type LoopbackGeneratorInboundMessage,
  type LoopbackGeneratorOutboundMessage,
} from '../../audio/loopbackProbeCore';
import {
  analyzePhysicalLoopbackTrial,
  buildPhysicalLoopbackProbe,
} from '../../audio/PhysicalLoopbackSignal';
import {
  AudioEngine,
  type ConnectionDiagnosticsSnapshot,
  type MediaDevicesLike,
} from '../../engine/AudioEngine';
import {
  resolvePerformanceProfile,
  type PerformanceProfileId,
} from '../../engine/PerformanceProfile';

function createMockAudioStream(opts: {
  streamId: string;
  deviceId: string;
  label?: string;
  channelCount?: number;
  sampleRate?: number;
  echoCancellation?: boolean;
}) {
  let readyState: MediaStreamTrackState = 'live';
  const endedListeners = new Set<() => void>();
  const stopSpy = vi.fn(() => {
    readyState = 'ended';
    for (const fn of Array.from(endedListeners)) fn();
  });

  const track = {
    id: `${opts.streamId}-trk`,
    kind: 'audio',
    label: opts.label ?? 'PreSonus AudioBox GO',
    get readyState() {
      return readyState;
    },
    stop: stopSpy,
    getSettings: () => ({
      deviceId: opts.deviceId,
      channelCount: opts.channelCount ?? 2,
      sampleRate: opts.sampleRate ?? 48000,
      echoCancellation: opts.echoCancellation ?? false,
      latency: 0.01,
    }),
    getCapabilities: () => ({
      channelCount: { min: 1, max: opts.channelCount ?? 2 },
    }),
    addEventListener: vi.fn((ev: string, fn: () => void) => {
      if (ev === 'ended') endedListeners.add(fn);
    }),
    removeEventListener: vi.fn((ev: string, fn: () => void) => {
      if (ev === 'ended') endedListeners.delete(fn);
    }),
  } as unknown as MediaStreamTrack;

  const stream = {
    id: opts.streamId,
    getAudioTracks: () => [track],
    getTracks: () => [track],
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  } as unknown as MediaStream;

  return {
    stream,
    track,
    stopSpy,
    forceEndTrack: () => {
      readyState = 'ended';
      for (const fn of Array.from(endedListeners)) fn();
    },
  };
}

function createProfileAwareLoopbackSimulation(args: {
  sampleRate?: number;
  latencyMsForHint: (
    hint: AudioContextLatencyCategory | undefined,
    contextCreateIndex: number
  ) => number;
  overrideConstructorHint?: (
    requested: AudioContextLatencyCategory | undefined
  ) => AudioContextLatencyCategory | undefined;
  dropOptionsInConstructorOnLowLatency?: boolean;
  loopbackGain?: number;
  noiseAmplitude?: number;
  omitBrowserLatencyApis?: boolean;
  throwOnCreateIndex?: number;
  initialContextState?: AudioContextState;
  dynamicOutputLatencySec?: (
    ctxIndex: number,
    readCount: number,
    elapsedSamplesSinceCreation: number
  ) => number;
  fractionalSampleDrift?: (pumpFrame: number) => number;
  onLifecycleEvent?: (event: string) => void;
}) {
  const sr = args.sampleRate ?? 48000;
  const loopbackGain = args.loopbackGain ?? 1.15;
  const noiseAmp = args.noiseAmplitude ?? 0;
  let contextCreateIndex = 0;
  let activeLatencySamples = Math.round((args.latencyMsForHint('balanced', 1) / 1000) * sr);
  const maxDelaySamples = sr * 2;
  const delayLine = new Float32Array(maxDelaySamples);
  let writeIdx = 0;
  let pumpTimer: ReturnType<typeof setInterval> | null = null;
  let pumpFrame = 48000;

  let activeGenerator: { core: LoopbackGeneratorProcessorCore; ctx: AudioContext } | null = null;
  let activeCapture: { core: LoopbackCaptureProcessorCore; ctx: AudioContext } | null = null;
  const createdContexts: Array<{
    index: number;
    hintPassed: AudioContextLatencyCategory | undefined;
    ctx: AudioContext;
    closeSpy: ReturnType<typeof vi.fn>;
  }> = [];

  const ensurePump = () => {
    if (pumpTimer) return;
    pumpTimer = setInterval(() => {
      if (!activeGenerator && !activeCapture) return;
      const block = 128;
      const genOutL = new Float32Array(block);
      const genOutR = new Float32Array(block);
      const capInL = new Float32Array(block);
      const capInR = new Float32Array(block);
      const capOutL = new Float32Array(block);
      const capOutR = new Float32Array(block);

      const nowSec = pumpFrame / sr;
      if (activeGenerator) {
        activeGenerator.core.process([genOutL, genOutR], block, nowSec, pumpFrame);
      }

      const fracShift = args.fractionalSampleDrift ? args.fractionalSampleDrift(pumpFrame) : 0;
      for (let i = 0; i < block; i++) {
        const delayedReadIdx =
          (writeIdx - activeLatencySamples + maxDelaySamples) % maxDelaySamples;
        let delayedSample = delayLine[delayedReadIdx];
        if (fracShift > 0 && fracShift < 1) {
          const prevReadIdx = (delayedReadIdx - 1 + maxDelaySamples) % maxDelaySamples;
          delayedSample = delayedSample * (1 - fracShift) + delayLine[prevReadIdx] * fracShift;
        }
        const nVal =
          noiseAmp > 0
            ? noiseAmp * Math.sin((pumpFrame + i) * 0.27) * 0.7 +
              noiseAmp * Math.cos((pumpFrame + i) * 0.61) * 0.3
            : 0;
        capInL[i] = Math.max(-1, Math.min(1, delayedSample + nVal));
        capInR[i] = capInL[i];
        delayLine[writeIdx] = Math.max(-1, Math.min(1, genOutL[i] * loopbackGain));
        writeIdx = (writeIdx + 1) % maxDelaySamples;
      }

      if (activeCapture) {
        activeCapture.core.process([capInL, capInR], [capOutL, capOutR], block, nowSec, pumpFrame);
      }
      pumpFrame += block;
    }, 1);
  };

  const stopPump = () => {
    if (pumpTimer) {
      clearInterval(pumpTimer);
      pumpTimer = null;
    }
    activeGenerator = null;
    activeCapture = null;
  };

  const createAudioContext = (opts?: AudioContextOptions): AudioContext => {
    contextCreateIndex += 1;
    const thisCtxIndex = contextCreateIndex;
    args.onLifecycleEvent?.(`ctx#${thisCtxIndex}:newAudioContext`);
    if (args.throwOnCreateIndex === contextCreateIndex) {
      throw new Error(`Simulated AudioContext reconstruction failure at index ${contextCreateIndex}`);
    }
    if (args.dropOptionsInConstructorOnLowLatency && opts?.latencyHint === 'interactive') {
      throw new TypeError('Simulated rejection when interactive hint is passed');
    }
    const rawHint =
      typeof opts?.latencyHint === 'string'
        ? (opts.latencyHint as AudioContextLatencyCategory)
        : undefined;
    const effectiveHint = args.overrideConstructorHint
      ? args.overrideConstructorHint(rawHint)
      : rawHint;

    const latencyMs = args.latencyMsForHint(effectiveHint, contextCreateIndex);
    activeLatencySamples = Math.max(128, Math.round((latencyMs / 1000) * sr));
    delayLine.fill(0);

    let state: AudioContextState = args.initialContextState ?? 'running';
    let outputLatencyReadCount = 0;
    const createdAtPumpFrame = pumpFrame;
    const closeSpy = vi.fn(async () => {
      args.onLifecycleEvent?.(`ctx#${thisCtxIndex}:close`);
      state = 'closed';
    });

    const ctx: Record<string, unknown> = {
      sampleRate: opts?.sampleRate ?? sr,
      get state() {
        return state;
      },
      get currentTime() {
        return pumpFrame / sr;
      },
      baseLatency: args.omitBrowserLatencyApis
        ? undefined
        : effectiveHint === 'interactive'
          ? 0.004
          : 0.01,
      get outputLatency() {
        if (args.omitBrowserLatencyApis) return Number.NaN;
        outputLatencyReadCount += 1;
        if (args.dynamicOutputLatencySec) {
          return args.dynamicOutputLatencySec(
            thisCtxIndex,
            outputLatencyReadCount,
            pumpFrame - createdAtPumpFrame
          );
        }
        return effectiveHint === 'interactive' ? 0.012 : 0.04;
      },
      destination: { connect: vi.fn(), disconnect: vi.fn() },
      audioWorklet: {
        addModule: vi.fn(async (url?: string) => {
          args.onLifecycleEvent?.(
            `ctx#${thisCtxIndex}:addModule:${url?.includes('loopback') ? 'tester' : 'engine'}`
          );
          return undefined;
        }),
      },
      resume: vi.fn(async () => {
        args.onLifecycleEvent?.(`ctx#${thisCtxIndex}:resume`);
        state = 'running';
      }),
      close: closeSpy,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      createChannelMerger: vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn() })),
      createChannelSplitter: vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn() })),
      createMediaStreamSource: vi.fn(() => {
        args.onLifecycleEvent?.(`ctx#${thisCtxIndex}:createMediaStreamSource`);
        return {
          channelCount: 2,
          channelCountMode: 'max',
          channelInterpretation: 'discrete',
          connect: vi.fn(),
          disconnect: vi.fn(),
        };
      }),
      createGain: vi.fn(() => ({
        gain: { value: 1 },
        connect: vi.fn(),
        disconnect: vi.fn(),
      })),
      createAnalyser: vi.fn(() => ({
        fftSize: 256,
        smoothingTimeConstant: 0,
        connect: vi.fn(),
        disconnect: vi.fn(),
        getFloatTimeDomainData: (arr: Float32Array) => arr.fill(0),
      })),
    };
    if (!args.omitBrowserLatencyApis) {
      ctx.setSinkId = vi.fn(async () => {
        args.onLifecycleEvent?.(`ctx#${thisCtxIndex}:setSinkId`);
      });
      ctx.getOutputTimestamp = vi.fn(() => ({
        contextTime: Math.max(0, pumpFrame / sr - 0.015),
        performanceTime: performance.now(),
      }));
    }

    createdContexts.push({
      index: contextCreateIndex,
      hintPassed: rawHint,
      ctx: ctx as unknown as AudioContext,
      closeSpy,
    });
    return ctx as unknown as AudioContext;
  };

  const createWorkletNode = (ctx: AudioContext, name: string): AudioWorkletNode => {
    const ctxIdx = createdContexts.find((c) => c.ctx === ctx)?.index ?? contextCreateIndex;
    const port: {
      onmessage: ((ev: MessageEvent<unknown>) => void) | null;
      postMessage: (msg: unknown) => void;
    } = {
      onmessage: null,
      postMessage: () => {},
    };

    if (name === 'case-loopback-generator-processor') {
      args.onLifecycleEvent?.(`ctx#${ctxIdx}:workletNode:tester-gen`);
      const core = new LoopbackGeneratorProcessorCore(sr, (msg: LoopbackGeneratorOutboundMessage) => {
        port.onmessage?.({ data: msg } as MessageEvent<unknown>);
      });
      activeGenerator = { core, ctx };
      ensurePump();
      port.postMessage = (msg) => core.handleMessage(msg as LoopbackGeneratorInboundMessage);
      return {
        port,
        connect: vi.fn(),
        disconnect: vi.fn(() => {
          if (activeGenerator?.core === core) activeGenerator = null;
        }),
      } as unknown as AudioWorkletNode;
    }

    if (name === 'case-loopback-capture-processor') {
      args.onLifecycleEvent?.(`ctx#${ctxIdx}:workletNode:tester-cap`);
      const core = new LoopbackCaptureProcessorCore(sr, (msg: LoopbackCaptureOutboundMessage) => {
        port.onmessage?.({ data: msg } as MessageEvent<unknown>);
      });
      activeCapture = { core, ctx };
      ensurePump();
      port.postMessage = (msg) => core.handleMessage(msg as LoopbackCaptureInboundMessage);
      return {
        port,
        connect: vi.fn(),
        disconnect: vi.fn(() => {
          if (activeCapture?.core === core) activeCapture = null;
        }),
      } as unknown as AudioWorkletNode;
    }

    // AudioEngine main TapeCore worklet node
    args.onLifecycleEvent?.(`ctx#${ctxIdx}:workletNode:engine`);
    return {
      port: { onmessage: null, postMessage: vi.fn() },
      connect: vi.fn(),
      disconnect: vi.fn(),
      onprocessorerror: null,
    } as unknown as AudioWorkletNode;
  };

  return {
    createdContexts,
    createAudioContext,
    createWorkletNode,
    stopPump,
  };
}

function buildControllerFromEngine(engine: AudioEngine): HardwareValidationController {
  return {
    getDiagnostics: () => engine.getConnectionDiagnostics(),
    getMainAudioContext: () => engine.ensureAudioContext(),
    checkSafety: () => engine.checkPhysicalLoopbackSafety(),
    getControlledReinitStatus: () => engine.getControlledReinitStatus(),
    setPerformanceProfile: (profile) => engine.setPerformanceProfile(profile),
    getPerformanceProfile: () => engine.getPerformanceProfile(),
    reconstructAudioContextControlled: (opts) => engine.reconstructAudioContextControlled(opts),
    getSharedMediaStreamManager: () => engine.getSharedMediaStreamManager(),
    inspectSharedStreamCompatibility: (params) =>
      engine.getSharedMediaStreamManager().inspectCompatibility({
        ...params,
        ownerRoleFilter: 'audio-engine',
      }),
    acquireSharedInputStream: (params) => engine.acquireSharedStreamForConsumer(params),
    getEngineOpenStreamIds: () => engine.getOpenEngineStreamIds(),
    getReconstructCount: () => engine.getAudioContextRebuildCount(),
  };
}

describe('Intervención 08 — Prueba G: Comparación física controlada BALANCED vs LOW LATENCY', () => {
  const enginesToDispose: AudioEngine[] = [];
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (enginesToDispose.length > 0) {
      enginesToDispose.pop()?.dispose();
    }
    while (cleanups.length > 0) {
      cleanups.pop()?.();
    }
  });

  it('detecta mejora física reproducible de LOW LATENCY preservando el mismo MediaStream compartido y 0 llamadas extra a getUserMedia', async () => {
    const sim = createProfileAwareLoopbackSimulation({
      sampleRate: 48000,
      latencyMsForHint: (hint) => (hint === 'interactive' ? 21.5 : 58.25),
    });
    cleanups.push(sim.stopPump);

    const engineStream = createMockAudioStream({
      streamId: 'audiobox-shared-stream-08',
      deviceId: 'audiobox-go-in',
      label: 'PreSonus AudioBox GO',
      channelCount: 2,
      sampleRate: 48000,
    });
    const getUserMediaMock = vi.fn(async () => engineStream.stream);
    const mediaDevices: MediaDevicesLike = {
      enumerateDevices: vi.fn(async () => [
        {
          deviceId: 'audiobox-go-in',
          kind: 'audioinput' as MediaDeviceKind,
          label: 'PreSonus AudioBox GO',
          groupId: 'grp-audiobox',
        } as MediaDeviceInfo,
      ]),
      getUserMedia: getUserMediaMock,
    };

    const engine = new AudioEngine(undefined, {
      machineId: 'tascam-246',
      sampleRate: 48000,
      performanceProfile: 'balanced',
      mediaDevices,
      createAudioContext: sim.createAudioContext,
      createWorkletNode: sim.createWorkletNode,
    });
    enginesToDispose.push(engine);

    await engine.refreshAudioInputDevices();
    await engine.connectAudioInputDevice('audiobox-go-in');
    await engine.ensureAudioContext();

    // Even when slots don't explicitly reference the device stream, reconstructAudioContextControlled must keep it
    // while shared tester consumer holds its lease, AND AudioEngine retains the live stream.
    expect(getUserMediaMock).toHaveBeenCalledTimes(1);

    const runner = new ControlledProfileComparisonRunner();
    const report = await runner.run(buildControllerFromEngine(engine), {
      inputDeviceId: 'audiobox-go-in',
      inputChannelIndex: 0,
      cycleCount: 3,
      trialsPerBlock: 5,
      stabilizationWindowMs: 12,
      interTrialPauseMs: 4,
      interBlockPauseMs: 4,
      captureWindowMs: 180,
      workletModuleUrl: '/mock/loopbackProbeWorklet.js',
      createWorkletNode: sim.createWorkletNode,
      mediaDevices: { getUserMedia: getUserMediaMock },
    });

    expect(report.verdict).toBe('LOW_LATENCY_MEJORA');
    expect(report.limitationDetected).toBe(false);
    expect(report.abortedByUser).toBe(false);

    // CRITICAL: Single shared MediaStream preserved across all rebuilds, 0 extra getUserMedia calls
    expect(getUserMediaMock).toHaveBeenCalledTimes(1);
    expect(report.hardwareContext.sharedStreamId).toBe('audiobox-shared-stream-08');
    expect(report.hardwareContext.sharedStreamPreservedAcrossAllRebuilds).toBe(true);
    expect(report.hardwareContext.extraStreamsOpenedDuringTest).toBe(0);
    expect(report.hardwareContext.distinctStreamIds).toEqual(['audiobox-shared-stream-08']);
    expect(engineStream.stopSpy).not.toHaveBeenCalled();

    // Rebuilds genuinely occurred (C1-L1, C1-B2, C2-L1, C2-B1, C3-B1, C3-L1 + restore to initial balanced)
    expect(report.hardwareContext.totalRebuildsExecuted).toBeGreaterThanOrEqual(6);
    expect(report.hardwareContext.distinctAudioContextIds.length).toBeGreaterThanOrEqual(6);

    // 3 alternating cycles with return reproducibility check in C1
    expect(report.cycles).toHaveLength(3);
    expect(report.cycles[0].orderLabel).toBe('B → L');
    expect(report.cycles[0].returnBalancedMeanMs).not.toBeNull();
    expect(report.cycles[1].orderLabel).toBe('L → B');
    expect(report.cycles[2].orderLabel).toBe('B → L');

    // Total blocks: C1 (3 blocks) + C2 (2) + C3 (2) = 7 blocks, 5 valid captures each = 35 trials
    expect(report.blocks).toHaveLength(7);
    expect(report.trials).toHaveLength(35);
    expect(report.profileStats.balanced.validTrialCount).toBe(20);
    expect(report.profileStats.lowLatency.validTrialCount).toBe(15);

    // Verify constructor received exact hints and physical RTL matches ~58.25 ms vs ~21.5 ms
    expect(report.profileStats.balanced.meanMs!).toBeGreaterThan(56);
    expect(report.profileStats.balanced.meanMs!).toBeLessThan(61);
    expect(report.profileStats.lowLatency.meanMs!).toBeGreaterThan(20);
    expect(report.profileStats.lowLatency.meanMs!).toBeLessThan(24);
    expect(report.varianceDecomposition.betweenProfileDifference.absoluteDiffMs!).toBeLessThan(-30);
    expect(report.varianceDecomposition.betweenProfileDifference.consistentDirectionAcrossCycles).toBe(
      true
    );

    // Capture independence audit
    expect(report.captureIndependenceAudit.allTrialIdsUnique).toBe(true);
    expect(report.captureIndependenceAudit.distinctTrialIds).toBe(35);
    expect(report.captureIndependenceAudit.monotonicallyIncreasingFramesPerContext).toBe(true);
    for (const block of report.blocks) {
      expect(block.constructorLatencyHintVerified).toBe(true);
      expect(block.latencyHintPassedToConstructor).toBe(block.expectedLatencyHint);
      expect(block.streamPreservedAcrossRebuild).toBe(true);
      for (const trial of block.trials) {
        expect(trial.latencyHintPassedToConstructor).toBe(block.expectedLatencyHint);
        expect(trial.contextSampleRate).toBe(48000);
        expect(trial.trackSampleRate).toBe(48000);
        expect(trial.emitStartFrame).not.toBeNull();
        expect(trial.correlation).toBeGreaterThan(0.95);
        expect(trial.valid).toBe(true);
      }
    }

    // Post-test integrity & initial profile restored
    expect(report.integrity.passed).toBe(true);
    expect(report.integrity.initialProfileRestored).toBe(true);
    expect(report.integrity.finalProfile).toBe('balanced');
    expect(report.integrity.testerConsumersRemaining).toBe(0);
    expect(report.integrity.unexpectedStreamsCount).toBe(0);
    expect(engine.getPerformanceProfile()).toBe('balanced');
    expect(engine.getAppliedAudioContextLatencyHint()).toBe('balanced');
    expect(engine.getOpenEngineStreamIds()).toEqual(['audiobox-shared-stream-08']);
  }, 30000);

  it('declara honestamente INCONCLUSO cuando ambos perfiles arrojan 82,54 ms idénticos (y verifica capturas independientes)', async () => {
    const exact8254Ms = (3962 / 48000) * 1000; // 82.541666... ms (PreSonus WASAPI shared-mode observation)
    const sim = createProfileAwareLoopbackSimulation({
      sampleRate: 48000,
      latencyMsForHint: () => exact8254Ms,
    });
    cleanups.push(sim.stopPump);

    const engineStream = createMockAudioStream({
      streamId: 'audiobox-shared-8254',
      deviceId: 'audiobox-go-in',
      label: 'PreSonus AudioBox GO',
      sampleRate: 48000,
    });
    const getUserMediaMock = vi.fn(async () => engineStream.stream);
    const engine = new AudioEngine(undefined, {
      machineId: 'tascam-246',
      sampleRate: 48000,
      performanceProfile: 'balanced',
      mediaDevices: {
        enumerateDevices: vi.fn(async () => [
          {
            deviceId: 'audiobox-go-in',
            kind: 'audioinput' as MediaDeviceKind,
            label: 'PreSonus AudioBox GO',
            groupId: 'grp-ab',
          } as MediaDeviceInfo,
        ]),
        getUserMedia: getUserMediaMock,
      },
      createAudioContext: sim.createAudioContext,
      createWorkletNode: sim.createWorkletNode,
    });
    enginesToDispose.push(engine);

    await engine.refreshAudioInputDevices();
    await engine.connectAudioInputDevice('audiobox-go-in');
    await engine.ensureAudioContext();

    const runner = new ControlledProfileComparisonRunner();
    const report: ControlledProfileComparisonReport = await runner.run(
      buildControllerFromEngine(engine),
      {
        inputDeviceId: 'audiobox-go-in',
        cycleCount: 3,
        trialsPerBlock: 3,
        stabilizationWindowMs: 10,
        interTrialPauseMs: 4,
        interBlockPauseMs: 4,
        captureWindowMs: 220,
        workletModuleUrl: '/mock/loopbackProbeWorklet.js',
        createWorkletNode: sim.createWorkletNode,
      }
    );

    expect(report.verdict).toBe('INCONCLUSO');
    expect(report.captureIndependenceAudit.allTrialIdsUnique).toBe(true);
    expect(report.captureIndependenceAudit.monotonicallyIncreasingFramesPerContext).toBe(true);
    expect(report.captureIndependenceAudit.identicalRoundTripMsAcrossTrials).toBe(true);
    expect(report.captureIndependenceAudit.explanation).toContain('frames de emisión estrictamente crecientes');
    expect(report.captureIndependenceAudit.explanation).toContain('verificado');
    expect(report.profileStats.balanced.meanMs!).toBeCloseTo(82.54166, 2);
    expect(report.profileStats.lowLatency.meanMs!).toBeCloseTo(82.54166, 2);
    expect(
      Math.abs(report.varianceDecomposition.betweenProfileDifference.absoluteDiffMs ?? 99)
    ).toBeLessThan(0.05);

    const summary = formatControlledProfileComparisonSummary(report);
    expect(summary).toContain('Veredicto: INCONCLUSO');
    expect(summary).toContain('1) Intra-ciclo');
    expect(summary).toContain('2) Entre reconstrucciones');
    expect(summary).toContain('3) Entre perfiles');
    expect(summary).not.toContain('unidireccional');
  }, 30000);

  it('detiene Prueba G y registra LIMITACIÓN si el stream compartido muere al reconstruir (sin abrir stream independiente)', async () => {
    const sim = createProfileAwareLoopbackSimulation({
      sampleRate: 48000,
      latencyMsForHint: (hint) => (hint === 'interactive' ? 20 : 50),
    });
    cleanups.push(sim.stopPump);

    const engineStream = createMockAudioStream({
      streamId: 'audiobox-ephemeral-stream',
      deviceId: 'audiobox-go-in',
      label: 'PreSonus AudioBox GO',
      sampleRate: 48000,
    });
    const getUserMediaMock = vi.fn(async () => engineStream.stream);
    const mgr = new SharedMediaStreamManager();
    mgr.registerStream({
      stream: engineStream.stream,
      deviceId: 'audiobox-go-in',
      ownerConsumerId: 'audio-engine:device:audiobox-go-in',
      ownerRole: 'audio-engine',
      permitsOwnerClose: false,
      channelCount: 2,
      sampleRate: 48000,
    });

    let currentCtx = sim.createAudioContext({ latencyHint: 'balanced', sampleRate: 48000 });
    let profile: PerformanceProfileId = 'balanced';
    let appliedHint: AudioContextLatencyCategory = 'balanced';
    let rebuildCount = 0;

    const controller: HardwareValidationController = {
      getDiagnostics: () =>
        ({
          machineId: 'tascam-246',
          machineName: 'Tascam 246',
          overallStatus: 'green',
          category: 'none',
          summaryText: 'OK',
          actionHint: '',
          environment: {
            secureContext: true,
            permissionsPolicyAllowed: true,
            mediaDevicesAvailable: true,
            permissionState: 'granted',
          },
          audioEngine: {
            backend: 'audioworklet',
            contextState: currentCtx.state,
            transportState: 'STOP',
            auxLoopbackActive: false,
            selectedOutputDeviceId: 'audiobox-go-out',
            outputSinkApplied: true,
            outputSinkWarning: null,
            deviceSampleRate: 48000,
            projectSampleRate: 48000,
            srcActive: false,
            sampleRateMismatchWarning: null,
            pcmBitDepth: 24,
            error: null,
            status: 'green',
            performanceProfile: profile,
            performanceInstrumentationEnabled: false,
            performanceStats: null,
            latencyBreakdown: {
              requestedLatencyHint: resolvePerformanceProfile(profile).audioContextLatencyHint,
              appliedLatencyHint: appliedHint,
              latencyHintRebuildPending: false,
            } as ConnectionDiagnosticsSnapshot['audioEngine']['latencyBreakdown'],
          },
          detectedInputs: [
            {
              deviceId: 'audiobox-go-in',
              label: 'PreSonus AudioBox GO',
              groupId: 'grp-ab',
              channelCount: 2,
              connected: true,
              isVirtual: false,
            },
          ],
          detectedOutputs: [{ deviceId: 'audiobox-go-out', label: 'AudioBox Out' }],
          hasEnumeratedDevices: true,
          micConnected: true,
          availablePhysicalInputs: 2,
          lastError: null,
          channels: [
            {
              channelIndex: 0,
              channelNumber: 1,
              inputSelect: 'mic-line',
              monitorEnabled: false,
              monitorLevel: 0,
              status: 'green',
              statusText: 'OK',
            } as ConnectionDiagnosticsSnapshot['channels'][0],
          ],
          outputs: {} as ConnectionDiagnosticsSnapshot['outputs'],
        }) as ConnectionDiagnosticsSnapshot,
      getMainAudioContext: () => currentCtx,
      checkSafety: () => ({
        safe: true,
        reasons: [],
        transportState: 'STOP',
        activeMonitorChannels: [],
        recordingActive: false,
        playbackActive: false,
        auxLoopbackActive: false,
      }),
      getControlledReinitStatus: () => {
        const hint = resolvePerformanceProfile(profile).audioContextLatencyHint;
        return {
          requestedProfile: profile,
          requestedLatencyHint: hint,
          appliedLatencyHint: appliedHint,
          requiresControlledReinit: false,
          reason: null,
          lastConstructorOptions: {
            requestedLatencyHint: hint,
            passedLatencyHint: appliedHint,
            requestedSampleRate: 48000,
            passedSampleRate: 48000,
            usedFallbackWithoutOptions: false,
            createdAtIso: '2026-12-17T10:00:00.000Z',
          },
        };
      },
      setPerformanceProfile: async (next) => {
        profile = next;
      },
      getPerformanceProfile: () => profile,
      reconstructAudioContextControlled: async (opts) => {
        const prevCtx = currentCtx;
        const nextProfile = opts?.targetProfile ?? profile;
        profile = nextProfile;
        const hint = resolvePerformanceProfile(nextProfile).audioContextLatencyHint;
        rebuildCount += 1;
        await prevCtx.close();
        // Browser drops the MediaStream track when closing the first AudioContext for low-latency!
        if (nextProfile === 'low-latency') {
          engineStream.forceEndTrack();
        }
        currentCtx = sim.createAudioContext({ latencyHint: hint, sampleRate: 48000 });
        appliedHint = hint;
        return {
          ok: true,
          rebuilt: true,
          audioContext: currentCtx,
          previousAudioContext: prevCtx,
          backend: 'audioworklet',
          sampleRate: 48000,
          appliedLatencyHint: hint,
          requestedLatencyHint: hint,
          constructorOptionsPassed: {
            requestedLatencyHint: hint,
            passedLatencyHint: hint,
            requestedSampleRate: 48000,
            passedSampleRate: 48000,
            usedFallbackWithoutOptions: false,
            createdAtIso: '2026-12-17T10:00:00.000Z',
          },
          preservedStreamCount: 0,
          reboundStreamCount: 0,
          droppedDeadStreamIds: ['audiobox-ephemeral-stream'],
        };
      },
      getSharedMediaStreamManager: () => mgr,
      inspectSharedStreamCompatibility: (p) =>
        mgr.inspectCompatibility({ ...p, ownerRoleFilter: 'audio-engine' }),
      acquireSharedInputStream: (p) =>
        mgr.acquireLease({ ...p, ownerRoleFilter: 'audio-engine' }),
      getEngineOpenStreamIds: () =>
        mgr
          .listManagedStreams()
          .filter((s) => s.ownerRole === 'audio-engine' && s.active)
          .map((s) => s.streamId),
      getReconstructCount: () => rebuildCount,
    };

    const runner = new ControlledProfileComparisonRunner();
    const report = await runner.run(controller, {
      inputDeviceId: 'audiobox-go-in',
      cycleCount: 3,
      trialsPerBlock: 3,
      stabilizationWindowMs: 10,
      interTrialPauseMs: 4,
      interBlockPauseMs: 4,
      captureWindowMs: 180,
      workletModuleUrl: '/mock/loopbackProbeWorklet.js',
      createWorkletNode: sim.createWorkletNode,
      mediaDevices: { getUserMedia: getUserMediaMock },
    });

    expect(report.verdict).toBe('LIMITACIÓN');
    expect(report.limitationDetected).toBe(true);
    expect(report.limitationReason).toContain('MediaStream');
    expect(getUserMediaMock).not.toHaveBeenCalled();
    expect(report.hardwareContext.extraStreamsOpenedDuringTest).toBe(0);
    expect(report.integrity.initialProfileRestored).toBe(true);
    expect(report.integrity.finalProfile).toBe('balanced');
    expect(report.integrity.testerConsumersRemaining).toBe(0);
  }, 15000);

  it('detecta LIMITACIÓN si el constructor cae a fallback sin latencyHint interactive al reconstruir', async () => {
    const sim = createProfileAwareLoopbackSimulation({
      sampleRate: 48000,
      latencyMsForHint: () => 50,
      dropOptionsInConstructorOnLowLatency: true,
    });
    cleanups.push(sim.stopPump);

    const engineStream = createMockAudioStream({
      streamId: 'audiobox-fallback-test',
      deviceId: 'audiobox-go-in',
      label: 'PreSonus AudioBox GO',
      sampleRate: 48000,
    });
    const engine = new AudioEngine(undefined, {
      machineId: 'tascam-246',
      sampleRate: 48000,
      performanceProfile: 'balanced',
      mediaDevices: {
        enumerateDevices: vi.fn(async () => [
          {
            deviceId: 'audiobox-go-in',
            kind: 'audioinput' as MediaDeviceKind,
            label: 'PreSonus AudioBox GO',
            groupId: 'grp-ab',
          } as MediaDeviceInfo,
        ]),
        getUserMedia: vi.fn(async () => engineStream.stream),
      },
      createAudioContext: sim.createAudioContext,
      createWorkletNode: sim.createWorkletNode,
    });
    enginesToDispose.push(engine);

    await engine.refreshAudioInputDevices();
    await engine.connectAudioInputDevice('audiobox-go-in');
    await engine.ensureAudioContext();

    const runner = new ControlledProfileComparisonRunner();
    const report = await runner.run(buildControllerFromEngine(engine), {
      inputDeviceId: 'audiobox-go-in',
      cycleCount: 3,
      trialsPerBlock: 3,
      stabilizationWindowMs: 10,
      interTrialPauseMs: 4,
      interBlockPauseMs: 4,
      captureWindowMs: 180,
      workletModuleUrl: '/mock/loopbackProbeWorklet.js',
      createWorkletNode: sim.createWorkletNode,
    });

    expect(report.verdict).toBe('LIMITACIÓN');
    expect(report.limitationDetected).toBe(true);
    expect(report.limitationReason).toContain('interactive');
    expect(report.integrity.initialProfileRestored).toBe(true);
    expect(report.integrity.testerConsumersRemaining).toBe(0);
    expect(engine.getPerformanceProfile()).toBe('balanced');
  }, 15000);

  it('permite cancelación limpia mid-ensayo, restaura perfil inicial y libera el lease del tester', async () => {
    const sim = createProfileAwareLoopbackSimulation({
      sampleRate: 48000,
      latencyMsForHint: (hint) => (hint === 'interactive' ? 21 : 55),
    });
    cleanups.push(sim.stopPump);

    const engineStream = createMockAudioStream({
      streamId: 'audiobox-abort-stream',
      deviceId: 'audiobox-go-in',
      label: 'PreSonus AudioBox GO',
      sampleRate: 48000,
    });
    const engine = new AudioEngine(undefined, {
      machineId: 'tascam-246',
      sampleRate: 48000,
      performanceProfile: 'balanced',
      mediaDevices: {
        enumerateDevices: vi.fn(async () => [
          {
            deviceId: 'audiobox-go-in',
            kind: 'audioinput' as MediaDeviceKind,
            label: 'PreSonus AudioBox GO',
            groupId: 'grp-ab',
          } as MediaDeviceInfo,
        ]),
        getUserMedia: vi.fn(async () => engineStream.stream),
      },
      createAudioContext: sim.createAudioContext,
      createWorkletNode: sim.createWorkletNode,
    });
    enginesToDispose.push(engine);

    await engine.refreshAudioInputDevices();
    await engine.connectAudioInputDevice('audiobox-go-in');
    await engine.ensureAudioContext();

    const runner = new ControlledProfileComparisonRunner();
    let abortedAlready = false;
    const report = await runner.run(buildControllerFromEngine(engine), {
      inputDeviceId: 'audiobox-go-in',
      cycleCount: 3,
      trialsPerBlock: 5,
      stabilizationWindowMs: 12,
      interTrialPauseMs: 4,
      interBlockPauseMs: 4,
      captureWindowMs: 180,
      workletModuleUrl: '/mock/loopbackProbeWorklet.js',
      createWorkletNode: sim.createWorkletNode,
      onProgress: (p) => {
        if (!abortedAlready && p.phase === 'measuring-block' && p.blockIndex >= 2) {
          abortedAlready = true;
          runner.abort('Cancelado en Bloque 2 para prueba de seguridad');
        }
      },
    });

    expect(report.verdict).toBe('ABORTADO');
    expect(report.abortedByUser).toBe(true);
    expect(report.integrity.initialProfileRestored).toBe(true);
    expect(report.integrity.finalProfile).toBe('balanced');
    expect(report.integrity.testerConsumersRemaining).toBe(0);
    expect(engine.getPerformanceProfile()).toBe('balanced');
    expect(engine.getAppliedAudioContextLatencyHint()).toBe('balanced');
    expect(engineStream.stopSpy).not.toHaveBeenCalled();
  }, 15000);

  it('calibración segura no aborta en intento #1 cuando gain=0.12 cae por debajo de ruido de fondo; escala ganancia digital y completa Prueba G', async () => {
    const sim = createProfileAwareLoopbackSimulation({
      sampleRate: 48000,
      latencyMsForHint: (hint) => (hint === 'interactive' ? 24 : 58),
      // Weak physical return (~0.24x) + measurable electrical noise (~0.025 peak):
      // At initial gain 0.12, chirp peak ~0.036 < 1.8 * 0.025 = 0.045 (previously aborted immediately at 1.027s!).
      // With safe step-up (0.12 -> 0.198 -> 0.327), attempt 2/3 passes cleanly.
      loopbackGain: 0.28,
      noiseAmplitude: 0.025,
    });
    cleanups.push(sim.stopPump);

    const engineStream = createMockAudioStream({
      streamId: 'audiobox-stepup-stream',
      deviceId: 'audiobox-go-in',
      label: 'PreSonus AudioBox GO',
      sampleRate: 48000,
    });
    const engine = new AudioEngine(undefined, {
      machineId: 'tascam-246',
      sampleRate: 48000,
      performanceProfile: 'balanced',
      mediaDevices: {
        enumerateDevices: vi.fn(async () => [
          {
            deviceId: 'audiobox-go-in',
            kind: 'audioinput' as MediaDeviceKind,
            label: 'PreSonus AudioBox GO',
            groupId: 'grp-ab',
          } as MediaDeviceInfo,
        ]),
        getUserMedia: vi.fn(async () => engineStream.stream),
      },
      createAudioContext: sim.createAudioContext,
      createWorkletNode: sim.createWorkletNode,
    });
    enginesToDispose.push(engine);

    await engine.refreshAudioInputDevices();
    await engine.connectAudioInputDevice('audiobox-go-in');
    await engine.ensureAudioContext();

    const runner = new ControlledProfileComparisonRunner();
    const report = await runner.run(buildControllerFromEngine(engine), {
      inputDeviceId: 'audiobox-go-in',
      cycleCount: 2,
      trialsPerBlock: 3,
      stabilizationWindowMs: 10,
      interTrialPauseMs: 4,
      interBlockPauseMs: 4,
      captureWindowMs: 180,
      workletModuleUrl: '/mock/loopbackProbeWorklet.js',
      createWorkletNode: sim.createWorkletNode,
    });

    expect(report.calibrationDiagnostic.status).toBe('APROBADA');
    expect(report.calibrationDiagnostic.attempts.length).toBeGreaterThanOrEqual(2);
    expect(report.calibrationDiagnostic.attempts[0].valid).toBe(false);
    expect(report.calibrationDiagnostic.attempts[0].invalidReason).toBe('excessive-noise');
    expect(report.hardwareContext.calibratedGain).toBeGreaterThan(0.12);
    expect(report.hardwareContext.calibratedGain).toBeLessThanOrEqual(0.5);
    expect(report.verdict).toBe('LOW_LATENCY_MEJORA');
    expect(report.integrity.passed).toBe(true);
  }, 30000);

  it('cuando no existe retorno físico (cable desconectado), rechaza con diagnóstico numérico completo, ruteo y checklist sin falsear medición', async () => {
    const sim = createProfileAwareLoopbackSimulation({
      sampleRate: 48000,
      latencyMsForHint: () => 58,
      loopbackGain: 0,
      noiseAmplitude: 0.002,
    });
    cleanups.push(sim.stopPump);

    const engineStream = createMockAudioStream({
      streamId: 'audiobox-open-loop',
      deviceId: 'audiobox-go-in',
      label: 'PreSonus AudioBox GO',
      sampleRate: 48000,
    });
    const engine = new AudioEngine(undefined, {
      machineId: 'tascam-246',
      sampleRate: 48000,
      performanceProfile: 'balanced',
      mediaDevices: {
        enumerateDevices: vi.fn(async () => [
          {
            deviceId: 'audiobox-go-in',
            kind: 'audioinput' as MediaDeviceKind,
            label: 'PreSonus AudioBox GO',
            groupId: 'grp-ab',
          } as MediaDeviceInfo,
        ]),
        getUserMedia: vi.fn(async () => engineStream.stream),
      },
      createAudioContext: sim.createAudioContext,
      createWorkletNode: sim.createWorkletNode,
    });
    enginesToDispose.push(engine);

    await engine.refreshAudioInputDevices();
    await engine.connectAudioInputDevice('audiobox-go-in');
    await engine.ensureAudioContext();

    const runner = new ControlledProfileComparisonRunner();
    const report = await runner.run(buildControllerFromEngine(engine), {
      inputDeviceId: 'audiobox-go-in',
      cycleCount: 2,
      trialsPerBlock: 3,
      stabilizationWindowMs: 10,
      interTrialPauseMs: 4,
      interBlockPauseMs: 4,
      captureWindowMs: 180,
      workletModuleUrl: '/mock/loopbackProbeWorklet.js',
      createWorkletNode: sim.createWorkletNode,
    });

    expect(report.verdict).toBe('INVÁLIDO');
    expect(report.calibrationDiagnostic.status).toBe('RECHAZADA');
    expect(report.calibrationDiagnostic.signalReceived).toBe(false);
    expect(report.calibrationDiagnostic.attempts.length).toBeGreaterThanOrEqual(3);
    expect(report.calibrationDiagnostic.noiseFloorRms).toBeGreaterThan(0.0005);
    expect(report.calibrationDiagnostic.validSampleCount).toBeGreaterThan(0);
    expect(report.calibrationDiagnostic.routingVerification.generatorOutputChannel).toBe(1);
    expect(report.calibrationDiagnostic.routingVerification.captureInputChannel).toBe(1);
    expect(report.calibrationDiagnostic.rejectionReason).toBeTruthy();
    expect(report.calibrationDiagnostic.actionableChecklist.length).toBeGreaterThan(0);
    expect(report.hardwareContext.calibratedGain).toBeNull();
    expect(report.integrity.passed).toBe(true);

    const summary = formatControlledProfileComparisonSummary(report);
    expect(summary).toContain('Diagnóstico de Señal de Loopback');
    expect(summary).toContain('Estado: RECHAZADA');
    expect(summary).toContain('Señal recibida: NO');
  }, 15000);

  it('aborta calibración inmediatamente sin subir ganancia si detecta clipping incluso al nivel mínimo', async () => {
    const sim = createProfileAwareLoopbackSimulation({
      sampleRate: 48000,
      latencyMsForHint: () => 58,
      loopbackGain: 25, // 0.06 * 25 = saturated to 1.0
    });
    cleanups.push(sim.stopPump);

    const engineStream = createMockAudioStream({
      streamId: 'audiobox-clip-loop',
      deviceId: 'audiobox-go-in',
      label: 'PreSonus AudioBox GO',
      sampleRate: 48000,
    });
    const engine = new AudioEngine(undefined, {
      machineId: 'tascam-246',
      sampleRate: 48000,
      performanceProfile: 'balanced',
      mediaDevices: {
        enumerateDevices: vi.fn(async () => [
          {
            deviceId: 'audiobox-go-in',
            kind: 'audioinput' as MediaDeviceKind,
            label: 'PreSonus AudioBox GO',
            groupId: 'grp-ab',
          } as MediaDeviceInfo,
        ]),
        getUserMedia: vi.fn(async () => engineStream.stream),
      },
      createAudioContext: sim.createAudioContext,
      createWorkletNode: sim.createWorkletNode,
    });
    enginesToDispose.push(engine);

    await engine.refreshAudioInputDevices();
    await engine.connectAudioInputDevice('audiobox-go-in');
    await engine.ensureAudioContext();

    const runner = new ControlledProfileComparisonRunner();
    const report = await runner.run(buildControllerFromEngine(engine), {
      inputDeviceId: 'audiobox-go-in',
      initialProbeGain: 0.06,
      cycleCount: 2,
      trialsPerBlock: 3,
      stabilizationWindowMs: 10,
      interTrialPauseMs: 4,
      interBlockPauseMs: 4,
      captureWindowMs: 180,
      workletModuleUrl: '/mock/loopbackProbeWorklet.js',
      createWorkletNode: sim.createWorkletNode,
    });

    expect(report.verdict).toBe('INVÁLIDO');
    expect(report.calibrationDiagnostic.status).toBe('RECHAZADA');
    expect(report.calibrationDiagnostic.clipped).toBe(true);
    expect(report.calibrationDiagnostic.suspectedCauseCategory).toBe('input-clipping');
    expect(report.calibrationDiagnostic.attempts.length).toBe(1);
    expect(report.integrity.passed).toBe(true);
  }, 15000);
});

describe('Intervención 10 — Instrumentación por toma, gates independientes y regímenes de test-g-1797535312352', () => {
  it('mantiene umbrales intactos (r>=0.55, SNR>=6dB) y expone gates + resumen de onda en los regímenes exactos de C3-L1 y C1-B1 T4-T5', () => {
    const sr = 48000;
    const probe = buildPhysicalLoopbackProbe(sr, 45);
    const delaySamples = Math.round((79.42 / 1000) * sr);
    const capLen = Math.round(0.36 * sr);

    // 1) Calibrated clean chirp (peak ~ 0.0436) over elevated block noise (RMS=0.032) -> passes correlation, fails active-snr
    const noisyBuf = new Float32Array(capLen);
    for (let i = 0; i < capLen; i++) {
      noisyBuf[i] = 0.032 * Math.SQRT2 * Math.sin(i * 0.13);
    }
    for (let i = 0; i < probe.length; i++) {
      noisyBuf[delaySamples + i] += probe[i] * 0.045;
    }
    const caseC3L1 = analyzePhysicalLoopbackTrial({
      trialIndex: 2,
      probe,
      captured: noisyBuf,
      sampleRate: sr,
      noiseFloor: {
        rms: 0.032,
        peak: 0.046,
        dcOffset: 0,
        sampleCount: 6720,
        startFrame: 10000,
        endFrame: 16720,
        excessiveNoise: false,
        clipped: false,
      },
    });
    expect(caseC3L1.thresholds?.minCorrelation).toBe(0.55);
    expect(caseC3L1.thresholds?.minActiveSnrDb).toBe(6.0);
    expect(caseC3L1.valid).toBe(false);
    expect(caseC3L1.invalidReason).toBe('excessive-noise');
    expect(caseC3L1.correlation).toBeGreaterThanOrEqual(0.55);
    expect(caseC3L1.gateEvaluation?.correlationPassed).toBe(true);
    expect(caseC3L1.gateEvaluation?.activeSnrPassed).toBe(false);
    expect(caseC3L1.gateEvaluation?.failedGates).toContain('active-snr');
    expect(caseC3L1.waveformSummary?.reference.segmentRms.length).toBe(16);
    expect(caseC3L1.waveformSummary?.captured.segmentRms.length).toBe(24);
    expect(caseC3L1.waveformSummary?.alignedActiveWindow?.segmentRms.length).toBe(16);

    // 2) Anomalous burst capturePeak ~0.23 over block noise (RMS=0.025) -> SNR > 11 dB passes SNR gate, fails correlation
    const burstBuf = new Float32Array(capLen);
    for (let i = 0; i < capLen; i++) {
      burstBuf[i] = 0.025 * Math.SQRT2 * Math.sin(i * 0.09);
    }
    for (let i = 0; i < probe.length; i++) {
      burstBuf[delaySamples + i] += probe[i] * 0.045;
    }
    // Foreign impulsive/tonal burst (~0.23 peak) overlapping the active region
    for (let i = 0; i < 600; i++) {
      burstBuf[delaySamples + 150 + i] += 0.228 * Math.sin(i * 0.41);
    }
    const caseC1B1T4 = analyzePhysicalLoopbackTrial({
      trialIndex: 4,
      probe,
      captured: burstBuf,
      sampleRate: sr,
      noiseFloor: {
        rms: 0.025,
        peak: 0.036,
        dcOffset: 0,
        sampleCount: 6720,
        startFrame: 10000,
        endFrame: 16720,
        excessiveNoise: false,
        clipped: false,
      },
    });
    expect(caseC1B1T4.valid).toBe(false);
    expect(caseC1B1T4.invalidReason).toBe('low-correlation');
    expect(caseC1B1T4.capturePeak).toBeGreaterThan(0.2);
    expect(caseC1B1T4.activeSnrDb).toBeGreaterThan(11);
    expect(caseC1B1T4.gateEvaluation?.activeSnrPassed).toBe(true);
    expect(caseC1B1T4.gateEvaluation?.correlationPassed).toBe(false);
    expect(caseC1B1T4.gateEvaluation?.failedGates).toContain('correlation');
    expect(caseC1B1T4.waveformSummary?.captured.peak).toBeGreaterThan(0.2);
  });

  it('LoopbackCaptureProcessorCore mide preEmitNoiseFloor por toma en el ring buffer e informa límites e índices sin alterar salidas en cero', () => {
    const sr = 48000;
    const outbound: LoopbackCaptureOutboundMessage[] = [];
    const cap = new LoopbackCaptureProcessorCore(sr, (msg) => outbound.push(msg), 3);

    const outL = new Float32Array(128);
    const outR = new Float32Array(128);
    const silent = new Float32Array(128);

    // 1. Stabilization (512 samples)
    cap.handleMessage({ type: 'startStabilization', sampleCount: 512, inputChannelIndex: 0 });
    let frame = 0;
    for (let b = 0; b < 4; b++) {
      cap.process([silent, silent], [outL, outR], 128, frame / sr, frame);
      expect(outL.every((v) => v === 0)).toBe(true);
      expect(outR.every((v) => v === 0)).toBe(true);
      frame += 128;
    }
    expect(outbound.some((m) => m.type === 'stabilizationComplete')).toBe(true);

    // 2. Pre-block quiet noise check (0.0005 sine)
    cap.handleMessage({ type: 'startNoiseCheck', sampleCount: 1024, inputChannelIndex: 0 });
    const quietIn = new Float32Array(128);
    for (let b = 0; b < 8; b++) {
      for (let i = 0; i < 128; i++) {
        quietIn[i] = 0.0005 * Math.SQRT2 * Math.sin((frame + i) * 0.2);
      }
      cap.process([quietIn, quietIn], [outL, outR], 128, frame / sr, frame);
      frame += 128;
    }
    const noiseMsg = outbound.find((m) => m.type === 'noiseCheckComplete');
    expect(noiseMsg?.type).toBe('noiseCheckComplete');
    if (noiseMsg?.type === 'noiseCheckComplete') {
      expect(noiseMsg.noiseStartFrame).toBe(512);
      expect(noiseMsg.noiseEndFrame).toBe(1536);
    }

    // 3. Noise rises later (0.03 RMS) right before trial 2 starts
    const loudIn = new Float32Array(128);
    for (let b = 0; b < 24; b++) {
      for (let i = 0; i < 128; i++) {
        loudIn[i] = 0.03 * Math.SQRT2 * Math.sin((frame + i) * 0.2);
      }
      cap.process([loudIn, loudIn], [outL, outR], 128, frame / sr, frame);
      frame += 128;
    }

    const trialStartFrame = frame;
    cap.handleMessage({
      type: 'captureWindow',
      trialIndex: 2,
      startFrame: trialStartFrame,
      sampleCount: 1024,
      inputChannelIndex: 0,
    });
    for (let b = 0; b < 8; b++) {
      cap.process([loudIn, loudIn], [outL, outR], 128, frame / sr, frame);
      frame += 128;
    }

    const capMsg = outbound.find((m) => m.type === 'trialCaptured');
    expect(capMsg?.type).toBe('trialCaptured');
    if (capMsg?.type === 'trialCaptured') {
      expect(capMsg.startFrame).toBe(trialStartFrame);
      expect(capMsg.endFrame).toBe(trialStartFrame + 1024);
      expect(capMsg.ringBufferDiagnostics?.ringCapacity).toBe(sr * 3);
      expect(capMsg.ringBufferDiagnostics?.windowAvailable).toBe(true);
      expect(capMsg.preEmitNoiseFloor).toBeTruthy();
      expect(capMsg.preEmitNoiseFloor!.rms).toBeCloseTo(0.03, 2);
      expect(capMsg.preEmitNoiseFloor!.endFrame).toBe(trialStartFrame);
    }
  });

  it('ControlledProfileComparisonReport expone instrumentación completa por toma incluyendo frames, índices de ring, ruido pre-toma y resumen de onda', async () => {
    const sim = createProfileAwareLoopbackSimulation({
      sampleRate: 48000,
      latencyMsForHint: (hint) => (hint === 'interactive' ? 22 : 58),
    });

    const engineStream = createMockAudioStream({
      streamId: 'audiobox-diag-stream-10',
      deviceId: 'audiobox-go-in',
      label: 'PreSonus AudioBox GO',
      sampleRate: 48000,
    });
    const engine = new AudioEngine(undefined, {
      machineId: 'tascam-246',
      sampleRate: 48000,
      performanceProfile: 'balanced',
      mediaDevices: {
        enumerateDevices: vi.fn(async () => [
          {
            deviceId: 'audiobox-go-in',
            kind: 'audioinput' as MediaDeviceKind,
            label: 'PreSonus AudioBox GO',
            groupId: 'grp-ab',
          } as MediaDeviceInfo,
        ]),
        getUserMedia: vi.fn(async () => engineStream.stream),
      },
      createAudioContext: sim.createAudioContext,
      createWorkletNode: sim.createWorkletNode,
    });

    try {
      await engine.refreshAudioInputDevices();
      await engine.connectAudioInputDevice('audiobox-go-in');
      await engine.ensureAudioContext();

      const runner = new ControlledProfileComparisonRunner();
      const report = await runner.run(buildControllerFromEngine(engine), {
        inputDeviceId: 'audiobox-go-in',
        cycleCount: 1,
        trialsPerBlock: 3,
        stabilizationWindowMs: 10,
        interTrialPauseMs: 8,
        interBlockPauseMs: 4,
        captureWindowMs: 220,
        workletModuleUrl: '/mock/loopbackProbeWorklet.js',
        createWorkletNode: sim.createWorkletNode,
      });

      expect(report.trials.length).toBeGreaterThanOrEqual(6);
      const t0 = report.trials[0];
      expect(t0.audioContextLogicalId).toBeTruthy();
      expect(t0.streamId).toBe('audiobox-diag-stream-10');
      expect(typeof t0.emitStartFrame).toBe('number');
      expect(typeof t0.captureStartFrame).toBe('number');
      expect(typeof t0.captureEndFrame).toBe('number');
      expect(typeof t0.noiseStartFrame).toBe('number');
      expect(typeof t0.noiseEndFrame).toBe('number');
      expect(t0.ringBufferDiagnostics?.ringCapacity).toBe(48000 * 3);
      expect(typeof t0.preTrialNoiseRms).toBe('number');
      expect(typeof t0.signalActiveRms).toBe('number');
      expect(typeof t0.captureTruePeak).toBe('number');
      expect(typeof t0.secondaryPeakCorrelation).toBe('number');
      expect(typeof t0.peakToSecondaryMargin).toBe('number');
      expect(t0.chirpReferenceState?.sampleCount).toBe(Math.round(48000 * 0.045));
      expect(t0.waveformSummary?.reference.segmentRms.length).toBe(16);
      expect(t0.waveformSummary?.captured.segmentRms.length).toBe(24);
      expect(t0.gateEvaluation?.failedGates).toEqual([]);

      const summary = formatControlledProfileComparisonSummary(report);
      expect(summary).toContain('Diagnóstico por Bloque / Toma');
      expect(summary).toContain('preNoise=');
    } finally {
      engine.dispose();
      sim.stopPump();
    }
  }, 15000);
});

describe('Intervención 13 — Simetría de reconstrucciones, Control A/A, outliers MAD y telemetría temporal', () => {
  const enginesToDispose: AudioEngine[] = [];
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (enginesToDispose.length > 0) {
      enginesToDispose.pop()?.dispose();
    }
    while (cleanups.length > 0) {
      cleanups.pop()?.();
    }
  });

  function createStandardEngine(
    sim: ReturnType<typeof createProfileAwareLoopbackSimulation>,
    streamId: string,
    getUserMediaSpy?: (constraints?: MediaStreamConstraints) => Promise<MediaStream>
  ) {
    const engineStream = createMockAudioStream({
      streamId,
      deviceId: 'audiobox-go-in',
      label: 'PreSonus AudioBox GO',
      channelCount: 2,
      sampleRate: 48000,
    });
    const getUserMediaMock =
      getUserMediaSpy ??
      (vi.fn(async () => engineStream.stream) as unknown as (
        constraints?: MediaStreamConstraints
      ) => Promise<MediaStream>);
    const engine = new AudioEngine(undefined, {
      machineId: 'tascam-246',
      sampleRate: 48000,
      performanceProfile: 'balanced',
      mediaDevices: {
        enumerateDevices: vi.fn(async () => [
          {
            deviceId: 'audiobox-go-in',
            kind: 'audioinput' as MediaDeviceKind,
            label: 'PreSonus AudioBox GO',
            groupId: 'grp-ab',
          } as MediaDeviceInfo,
        ]),
        getUserMedia: getUserMediaMock as MediaDevicesLike['getUserMedia'],
      },
      createAudioContext: sim.createAudioContext,
      createWorkletNode: sim.createWorkletNode,
    });
    enginesToDispose.push(engine);
    return { engine, engineStream, getUserMediaMock };
  }

  it('1 y 6. C1-B1 reconstruye BALANCED simétricamente, expone contextRecords completos, fractionalLag >= 6 decimales y getOutputTimestamp diagnóstico', async () => {
    const sim = createProfileAwareLoopbackSimulation({
      sampleRate: 48000,
      latencyMsForHint: (hint) => (hint === 'interactive' ? 21.5 : 58.25),
      initialContextState: 'suspended',
    });
    cleanups.push(sim.stopPump);

    const { engine, getUserMediaMock } = createStandardEngine(sim, 'stream-symmetry-13');
    await engine.refreshAudioInputDevices();
    await engine.connectAudioInputDevice('audiobox-go-in');
    await engine.ensureAudioContext();
    await engine.setAudioOutputDevice('audiobox-go-out');

    const runner = new ControlledProfileComparisonRunner();
    const report = await runner.run(buildControllerFromEngine(engine), {
      inputDeviceId: 'audiobox-go-in',
      cycleCount: 3,
      trialsPerBlock: 5,
      stabilizationWindowMs: 10,
      interTrialPauseMs: 4,
      interBlockPauseMs: 4,
      captureWindowMs: 180,
      workletModuleUrl: '/mock/loopbackProbeWorklet.js',
      createWorkletNode: sim.createWorkletNode,
      mediaDevices: { getUserMedia: getUserMediaMock },
    });

    // Every single block including C1-B1 performs a controlled rebuild
    expect(report.blocks).toHaveLength(7);
    expect(report.blocks[0].blockId).toBe('C1-B1');
    expect(report.blocks[0].rebuiltBeforeBlock).toBe(true);
    expect(report.blocks[0].previousAudioContextLogicalId).toBe(
      report.hardwareContext.initialAudioContextLogicalId
    );
    expect(report.blocks[0].audioContextLogicalId).not.toBe(
      report.hardwareContext.initialAudioContextLogicalId
    );
    for (const blk of report.blocks) {
      expect(blk.rebuiltBeforeBlock).toBe(true);
      expect(blk.previousAudioContextLogicalId).toBeTruthy();
      expect(blk.audioContextLogicalId).not.toBe(blk.previousAudioContextLogicalId);
      expect(blk.streamPreservedAcrossRebuild).toBe(true);
    }
    // 7 block rebuilds + 1 final restore rebuild to initial balanced = 8 rebuilds, 8 distinct contexts created during test
    expect(report.hardwareContext.totalRebuildsExecuted).toBe(8);
    expect(report.contextRecords).toHaveLength(7);
    expect(getUserMediaMock).toHaveBeenCalledTimes(1);

    const cr0 = report.contextRecords[0];
    expect(cr0.blockId).toBe('C1-B1');
    expect(cr0.createdAtIso).toBeTruthy();
    expect(cr0.resumedAtIso).toBeTruthy();
    expect(cr0.setSinkIdCalled).toBe(true);
    expect(cr0.setSinkIdApplied).toBe(true);
    expect(cr0.setSinkIdAtIso).toBeTruthy();
    expect(cr0.firstEmissionAtIso).toBeTruthy();
    expect(typeof cr0.elapsedCreationToFirstEmissionMs).toBe('number');
    expect(cr0.elapsedCreationToFirstEmissionMs!).toBeGreaterThanOrEqual(0);
    expect(cr0.boundMediaStreamSourceCount).toBeGreaterThanOrEqual(2);
    expect(cr0.testerBoundMediaStreamSourceCount).toBe(1);
    expect(cr0.outputTimestamp.available).toBe(true);
    expect(cr0.outputTimestamp.valid).toBe(true);
    expect(typeof cr0.currentTimeMinusOutputTimestampContextTimeMs).toBe('number');
    expect(cr0.currentTimeMinusOutputTimestampNote).toContain('NO representa RTL físico');

    // Fractional lag precision >= 6 decimals & JSON serializable
    const t0 = report.trials[0];
    expect(typeof t0.integerLagSamples).toBe('number');
    expect(typeof t0.fractionalLagSamples).toBe('number');
    expect(t0.fractionalLagSamplesFixed6).toMatch(/^\d+\.\d{6}$/);
    expect(typeof t0.currentTimeMinusOutputTimestampContextTimeMs).toBe('number');
    expect(t0.currentTimeMinusOutputTimestampNote).toContain('NO representa RTL físico');
    const serialized = JSON.parse(JSON.stringify(report)) as ControlledProfileComparisonReport;
    expect(serialized.contextRecords).toHaveLength(7);
    expect(serialized.trials[0].fractionalLagSamplesFixed6).toMatch(/^\d+\.\d{6}$/);

    // Integrity & restoration
    expect(report.integrity.passed).toBe(true);
    expect(report.integrity.initialProfileRestored).toBe(true);
    expect(report.hardwareContext.restoredProfile).toBe('balanced');
    expect(report.integrity.testerConsumersRemaining).toBe(0);
    expect(report.integrity.unexpectedStreamsCount).toBe(0);
  }, 30000);

  it('2a. Control A/A (BALANCED → BALANCED → BALANCED) ejecuta 3 reconstrucciones reales en contextos distintos y emite AA_ESTABLE cuando es reproducible', async () => {
    const sim = createProfileAwareLoopbackSimulation({
      sampleRate: 48000,
      latencyMsForHint: () => 87.56,
    });
    cleanups.push(sim.stopPump);

    const { engine, engineStream, getUserMediaMock } = createStandardEngine(
      sim,
      'stream-aa-stable'
    );
    await engine.refreshAudioInputDevices();
    await engine.connectAudioInputDevice('audiobox-go-in');
    await engine.ensureAudioContext();

    const runner = new ControlledProfileComparisonRunner();
    const aaReport = await runner.runAaControl(buildControllerFromEngine(engine), {
      inputDeviceId: 'audiobox-go-in',
      aaBlockCount: 3,
      trialsPerBlock: 5,
      stabilizationWindowMs: 10,
      interTrialPauseMs: 4,
      interBlockPauseMs: 4,
      captureWindowMs: 200,
      workletModuleUrl: '/mock/loopbackProbeWorklet.js',
      createWorkletNode: sim.createWorkletNode,
      mediaDevices: { getUserMedia: getUserMediaMock },
    });

    expect(aaReport.experimentMode).toBe('aa-rebuild-control');
    expect(aaReport.runId.startsWith('test-aa-')).toBe(true);
    expect(aaReport.verdict).toBe('AA_ESTABLE');
    expect(aaReport.cycles).toHaveLength(0);
    expect(aaReport.blocks).toHaveLength(3);
    expect(aaReport.trials).toHaveLength(15);
    expect(aaReport.blocks.map((b) => b.blockId)).toEqual(['AA-B1', 'AA-B2', 'AA-B3']);
    expect(aaReport.blocks.every((b) => b.profile === 'balanced')).toBe(true);
    expect(aaReport.blocks.every((b) => b.rebuiltBeforeBlock)).toBe(true);
    expect(new Set(aaReport.blocks.map((b) => b.audioContextLogicalId)).size).toBe(3);
    expect(aaReport.aaControlAnalysis?.allRebuildsDistinctContexts).toBe(true);
    expect(aaReport.aaControlAnalysis?.stableRebuildsConfirmed).toBe(true);
    expect(aaReport.aaControlAnalysis?.outliersDetected).toBe(false);
    expect(aaReport.hardwareContext.extraStreamsOpenedDuringTest).toBe(0);
    expect(getUserMediaMock).toHaveBeenCalledTimes(1);
    expect(engineStream.stopSpy).not.toHaveBeenCalled();
    expect(aaReport.integrity.passed).toBe(true);
    expect(aaReport.integrity.finalProfile).toBe('balanced');
    expect(aaReport.integrity.testerConsumersRemaining).toBe(0);
  }, 30000);

  it('2b. Control A/A detecta AA_VARIABILIDAD_ELEVADA + outlier cuando una reconstrucción BALANCED salta de 87.5ms a 130.2ms, y Test G mantiene INCONCLUSO', async () => {
    const rtlByContextIndex = [87.5, 130.23, 87.6, 87.55];
    let aaCtxIdx = 0;
    const sim = createProfileAwareLoopbackSimulation({
      sampleRate: 48000,
      latencyMsForHint: (hint, ctxIndex) => {
        // ctxIndex 1 is engine startup context before AA rebuilds; ctxIndex 2,3,4 are AA-B1, AA-B2, AA-B3
        if (ctxIndex >= 2 && ctxIndex <= 4) {
          aaCtxIdx = ctxIndex - 2;
          return rtlByContextIndex[aaCtxIdx] ?? 87.5;
        }
        return hint === 'interactive' ? 84.0 : 87.5;
      },
    });
    cleanups.push(sim.stopPump);

    const { engine, getUserMediaMock } = createStandardEngine(sim, 'stream-aa-outlier');
    await engine.refreshAudioInputDevices();
    await engine.connectAudioInputDevice('audiobox-go-in');
    await engine.ensureAudioContext();

    const runner = new ControlledProfileComparisonRunner();
    const aaReport = await runner.runAaControl(buildControllerFromEngine(engine), {
      inputDeviceId: 'audiobox-go-in',
      aaBlockCount: 3,
      trialsPerBlock: 5,
      stabilizationWindowMs: 10,
      interTrialPauseMs: 4,
      interBlockPauseMs: 4,
      captureWindowMs: 240,
      workletModuleUrl: '/mock/loopbackProbeWorklet.js',
      createWorkletNode: sim.createWorkletNode,
      mediaDevices: { getUserMedia: getUserMediaMock },
    });

    expect(aaReport.verdict).toBe('AA_VARIABILIDAD_ELEVADA');
    expect(aaReport.aaControlAnalysis?.outliersDetected).toBe(true);
    expect(aaReport.varianceDecomposition.outliers.detected).toBe(true);
    expect(aaReport.varianceDecomposition.outliers.outliers.some((o) => o.blockId === 'AA-B2')).toBe(true);
    expect(aaReport.varianceDecomposition.aaRebuildVariability.rangeMs!).toBeGreaterThan(40);
    expect(aaReport.varianceDecomposition.instrumentResolution.singleSampleMs).toBeCloseTo(
      1000 / 48000,
      6
    );
    expect(aaReport.integrity.initialProfileRestored).toBe(true);

    // Passing this noisy A/A baseline into Test G prevents small ~3.5 ms difference from being falsely promoted over ~42.7 ms rebuild noise
    const gRunner = new ControlledProfileComparisonRunner();
    const gReport = await gRunner.run(buildControllerFromEngine(engine), {
      inputDeviceId: 'audiobox-go-in',
      aaBaselineReport: aaReport,
      cycleCount: 2,
      trialsPerBlock: 3,
      stabilizationWindowMs: 10,
      interTrialPauseMs: 4,
      interBlockPauseMs: 4,
      captureWindowMs: 220,
      workletModuleUrl: '/mock/loopbackProbeWorklet.js',
      createWorkletNode: sim.createWorkletNode,
      mediaDevices: { getUserMedia: getUserMediaMock },
    });

    expect(gReport.verdict).toBe('INCONCLUSO');
    expect(gReport.varianceDecomposition.aaRebuildVariability.source).toBe('provided-aa-baseline');
    expect(gReport.integrity.passed).toBe(true);
    expect(gReport.integrity.testerConsumersRemaining).toBe(0);
  }, 45000);

  it('7. Nunca fabrica valores en 0 cuando baseLatency, outputLatency, getOutputTimestamp o setSinkId no están disponibles (devuelve null + razón)', async () => {
    const sim = createProfileAwareLoopbackSimulation({
      sampleRate: 48000,
      latencyMsForHint: () => 58.0,
      omitBrowserLatencyApis: true,
    });
    cleanups.push(sim.stopPump);

    const { engine, getUserMediaMock } = createStandardEngine(sim, 'stream-null-apis');
    await engine.refreshAudioInputDevices();
    await engine.connectAudioInputDevice('audiobox-go-in');
    await engine.ensureAudioContext();

    const runner = new ControlledProfileComparisonRunner();
    const aaReport = await runner.runAaControl(buildControllerFromEngine(engine), {
      inputDeviceId: 'audiobox-go-in',
      aaBlockCount: 3,
      trialsPerBlock: 3,
      stabilizationWindowMs: 10,
      interTrialPauseMs: 4,
      interBlockPauseMs: 4,
      captureWindowMs: 180,
      workletModuleUrl: '/mock/loopbackProbeWorklet.js',
      createWorkletNode: sim.createWorkletNode,
      mediaDevices: { getUserMedia: getUserMediaMock },
    });

    expect(aaReport.contextRecords.length).toBe(3);
    for (const cr of aaReport.contextRecords) {
      expect(cr.baseLatencyMs).toBeNull();
      expect(cr.baseLatencyUnavailableReason).toBeTruthy();
      expect(cr.outputLatencyMs).toBeNull();
      expect(cr.outputLatencySource).toBe('unavailable');
      expect(cr.outputLatencyUnavailableReason).toBeTruthy();
      expect(cr.outputTimestamp.available).toBe(false);
      expect(cr.outputTimestamp.valid).toBe(false);
      expect(cr.outputTimestamp.contextTime).toBeNull();
      expect(cr.outputTimestamp.reason).toBeTruthy();
      expect(cr.currentTimeMinusOutputTimestampContextTimeMs).toBeNull();
      expect(cr.setSinkIdApplied).toBeNull();
      expect(cr.setSinkIdUnavailableReason).toBeTruthy();
    }

    const t0 = aaReport.trials[0];
    expect(t0.baseLatencyMs).toBeNull();
    expect(t0.baseLatencyUnavailableReason).toBeTruthy();
    expect(t0.outputLatencyMs).toBeNull();
    expect(t0.outputLatencyUnavailableReason).toBeTruthy();
    expect(t0.outputTimestamp?.available).toBe(false);
    expect(t0.currentTimeMinusOutputTimestampContextTimeMs).toBeNull();
  }, 30000);

  it('8. Si ocurre error durante reconstrucción intermedia de AudioContext, restaura BALANCED, libera leases y no abre streams extra', async () => {
    const sim = createProfileAwareLoopbackSimulation({
      sampleRate: 48000,
      latencyMsForHint: () => 58.0,
      throwOnCreateIndex: 3, // Fail on second comparative block rebuild (context #3)
    });
    cleanups.push(sim.stopPump);

    const { engine, engineStream, getUserMediaMock } = createStandardEngine(
      sim,
      'stream-rebuild-fail'
    );
    await engine.refreshAudioInputDevices();
    await engine.connectAudioInputDevice('audiobox-go-in');
    await engine.ensureAudioContext();

    const runner = new ControlledProfileComparisonRunner();
    const report = await runner.run(buildControllerFromEngine(engine), {
      inputDeviceId: 'audiobox-go-in',
      cycleCount: 2,
      trialsPerBlock: 3,
      stabilizationWindowMs: 10,
      interTrialPauseMs: 4,
      interBlockPauseMs: 4,
      captureWindowMs: 180,
      workletModuleUrl: '/mock/loopbackProbeWorklet.js',
      createWorkletNode: sim.createWorkletNode,
      mediaDevices: { getUserMedia: getUserMediaMock },
    });

    expect(report.verdict).toBe('LIMITACIÓN');
    expect(report.limitationDetected).toBe(true);
    expect(report.hardwareContext.extraStreamsOpenedDuringTest).toBe(0);
    expect(getUserMediaMock).toHaveBeenCalledTimes(1);
    expect(engineStream.stopSpy).not.toHaveBeenCalled();
    expect(report.integrity.testerConsumersRemaining).toBe(0);
    expect(report.integrity.initialProfileRestored).toBe(true);
    expect(engine.getPerformanceProfile()).toBe('balanced');
  }, 20000);

  it('8b. Cancelación durante Control A/A interrumpe de forma segura, restaura BALANCED, libera leases/nodos y conserva el stream compartido', async () => {
    const sim = createProfileAwareLoopbackSimulation({
      sampleRate: 48000,
      latencyMsForHint: () => 87.5,
    });
    cleanups.push(sim.stopPump);

    const { engine, engineStream, getUserMediaMock } = createStandardEngine(
      sim,
      'stream-aa-cancel'
    );
    await engine.refreshAudioInputDevices();
    await engine.connectAudioInputDevice('audiobox-go-in');
    await engine.ensureAudioContext();

    const runner = new ControlledProfileComparisonRunner();
    let abortedOnce = false;
    const aaReport = await runner.runAaControl(buildControllerFromEngine(engine), {
      inputDeviceId: 'audiobox-go-in',
      aaBlockCount: 3,
      trialsPerBlock: 5,
      stabilizationWindowMs: 10,
      interTrialPauseMs: 6,
      interBlockPauseMs: 25,
      captureWindowMs: 200,
      workletModuleUrl: '/mock/loopbackProbeWorklet.js',
      createWorkletNode: sim.createWorkletNode,
      mediaDevices: { getUserMedia: getUserMediaMock },
      onProgress: (p) => {
        if (!abortedOnce && p.phase === 'measuring-block' && p.blockIndex >= 2) {
          abortedOnce = true;
          runner.abort('Cancelación solicitada durante Control A/A.');
        }
      },
    });

    expect(abortedOnce).toBe(true);
    expect(aaReport.experimentMode).toBe('aa-rebuild-control');
    expect(aaReport.verdict).toBe('ABORTADO');
    expect(aaReport.abortedByUser).toBe(true);
    expect(aaReport.blocks.length).toBeLessThan(3);
    expect(getUserMediaMock).toHaveBeenCalledTimes(1);
    expect(engineStream.stopSpy).not.toHaveBeenCalled();
    expect(aaReport.integrity.passed).toBe(true);
    expect(aaReport.integrity.initialProfileRestored).toBe(true);
    expect(aaReport.integrity.testerConsumersRemaining).toBe(0);
    expect(aaReport.integrity.temporaryNodesDisconnected).toBe(true);
    expect(engine.getPerformanceProfile()).toBe('balanced');
  }, 25000);

  it('10. Control A/A conserva umbrales originales (r>=0.55, SNR>=6dB), usa 5 capturas por bloque y expone telemetría completa por toma', async () => {
    const sim = createProfileAwareLoopbackSimulation({
      sampleRate: 48000,
      latencyMsForHint: () => 87.54,
      noiseAmplitude: 0.001,
    });
    cleanups.push(sim.stopPump);

    const { engine, getUserMediaMock } = createStandardEngine(sim, 'stream-aa-thresholds');
    await engine.refreshAudioInputDevices();
    await engine.connectAudioInputDevice('audiobox-go-in');
    await engine.ensureAudioContext();

    const runner = new ControlledProfileComparisonRunner();
    const aaReport = await runner.runAaControl(buildControllerFromEngine(engine), {
      inputDeviceId: 'audiobox-go-in',
      stabilizationWindowMs: 10,
      interTrialPauseMs: 4,
      interBlockPauseMs: 4,
      captureWindowMs: 200,
      workletModuleUrl: '/mock/loopbackProbeWorklet.js',
      createWorkletNode: sim.createWorkletNode,
      mediaDevices: { getUserMedia: getUserMediaMock },
    });

    // Default A/A config: 3 BALANCED blocks × 5 trials = 15 trials, original thresholds intact
    expect(aaReport.experimentMode).toBe('aa-rebuild-control');
    expect(aaReport.blocks).toHaveLength(3);
    expect(aaReport.trials).toHaveLength(15);
    expect(aaReport.calibrationDiagnostic.requiredMinCorrelation).toBe(0.55);
    expect(aaReport.calibrationDiagnostic.requiredMinSnrDb).toBe(6.0);

    for (const tr of aaReport.trials) {
      expect(tr.trialId).toBeTruthy();
      expect(typeof tr.emitStartFrame).toBe('number');
      expect(typeof tr.captureStartFrame).toBe('number');
      expect(typeof tr.captureEndFrame).toBe('number');
      expect(typeof tr.integerLagSamples).toBe('number');
      expect(typeof tr.fractionalLagSamples).toBe('number');
      expect(tr.fractionalLagSamplesFixed6).toMatch(/^\d+\.\d{6}$/);
      expect(typeof tr.roundTripSamples).toBe('number');
      expect(typeof tr.roundTripMs).toBe('number');
      expect(typeof tr.correlation).toBe('number');
      expect(typeof tr.secondaryPeakCorrelation).toBe('number');
      expect(typeof tr.peakToSecondaryMargin).toBe('number');
      expect(typeof tr.signalActiveRms).toBe('number');
      expect(typeof tr.activeSnrDb).toBe('number');
      expect(Array.isArray(tr.failedGates)).toBe(true);
      expect(tr.outputTimestamp).toBeDefined();
      expect(tr.currentTimeMinusOutputTimestampNote).toContain('NO representa RTL físico');
    }
  }, 30000);
});

describe('Intervención 15 — Telemetría forense de reconstrucciones, simetría A/A, API pre/post y auditoría pasiva de nodos', () => {
  const enginesToDispose: AudioEngine[] = [];
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (enginesToDispose.length > 0) {
      enginesToDispose.pop()?.dispose();
    }
    while (cleanups.length > 0) {
      cleanups.pop()?.();
    }
  });

  function createEngine15(
    sim: ReturnType<typeof createProfileAwareLoopbackSimulation>,
    streamId: string
  ) {
    const engineStream = createMockAudioStream({
      streamId,
      deviceId: 'audiobox-go-in',
      label: 'PreSonus AudioBox GO',
      channelCount: 2,
      sampleRate: 48000,
    });
    const getUserMediaMock = vi.fn(async () => engineStream.stream);
    const engine = new AudioEngine(undefined, {
      machineId: 'tascam-246',
      sampleRate: 48000,
      performanceProfile: 'balanced',
      mediaDevices: {
        enumerateDevices: vi.fn(async () => [
          {
            deviceId: 'audiobox-go-in',
            kind: 'audioinput' as MediaDeviceKind,
            label: 'PreSonus AudioBox GO',
            groupId: 'grp-ab',
          } as MediaDeviceInfo,
        ]),
        getUserMedia: getUserMediaMock as MediaDevicesLike['getUserMedia'],
      },
      createAudioContext: sim.createAudioContext,
      createWorkletNode: sim.createWorkletNode,
    });
    enginesToDispose.push(engine);
    return { engine, engineStream, getUserMediaMock };
  }

  it('1. Espera simétrica antes de los tres bloques A/A (AA-B1, AA-B2, AA-B3) con telemetría monotónica; sin alterar Prueba G', async () => {
    const sim = createProfileAwareLoopbackSimulation({
      sampleRate: 48000,
      latencyMsForHint: () => 87.5,
    });
    cleanups.push(sim.stopPump);

    const { engine, getUserMediaMock } = createEngine15(sim, 'stream-15-sym');
    await engine.refreshAudioInputDevices();
    await engine.connectAudioInputDevice('audiobox-go-in');
    await engine.ensureAudioContext();

    const runner = new ControlledProfileComparisonRunner();
    const aaReport = await runner.runAaControl(buildControllerFromEngine(engine), {
      inputDeviceId: 'audiobox-go-in',
      aaBlockCount: 3,
      trialsPerBlock: 5,
      stabilizationWindowMs: 10,
      interTrialPauseMs: 4,
      interBlockPauseMs: 25,
      captureWindowMs: 200,
      workletModuleUrl: '/mock/loopbackProbeWorklet.js',
      createWorkletNode: sim.createWorkletNode,
      mediaDevices: { getUserMedia: getUserMediaMock },
    });

    expect(aaReport.contextRecords).toHaveLength(3);
    expect(aaReport.aaControlAnalysis?.symmetricPreBlockWaitVerified).toBe(true);
    expect(aaReport.aaControlAnalysis?.symmetricPreBlockWaitRequestedMs).toBe(25);
    expect(typeof aaReport.contextRecords[0].preBlockWait?.elapsedCalibrationToBlockRebuildStartMs).toBe(
      'number'
    );
    expect(
      aaReport.contextRecords[0].preBlockWait!.elapsedCalibrationToBlockRebuildStartMs!
    ).toBeGreaterThanOrEqual(20);

    for (const cr of aaReport.contextRecords) {
      expect(cr.preBlockWait).toBeDefined();
      expect(cr.preBlockWait!.waitExecuted).toBe(true);
      expect(cr.preBlockWait!.requestedWaitMs).toBe(25);
      expect(typeof cr.preBlockWait!.actualWaitMs).toBe('number');
      expect(cr.preBlockWait!.actualWaitMs!).toBeGreaterThanOrEqual(15);
      expect(typeof cr.preBlockWait!.waitStartPerfMs).toBe('number');
      expect(typeof cr.preBlockWait!.waitEndPerfMs).toBe('number');
      expect(cr.preBlockWait!.waitEndPerfMs!).toBeGreaterThanOrEqual(
        cr.preBlockWait!.waitStartPerfMs!
      );
      expect(typeof cr.preBlockWait!.elapsedCalibrationToBlockRebuildStartMs).toBe('number');
      expect(cr.preBlockWait!.elapsedCalibrationToBlockRebuildStartMs!).toBeGreaterThanOrEqual(0);
    }

    // Verify Prueba G preserves its original timing behavior (no pre-block wait added to C1-B1)
    const gRunner = new ControlledProfileComparisonRunner();
    const gReport = await gRunner.run(buildControllerFromEngine(engine), {
      inputDeviceId: 'audiobox-go-in',
      cycleCount: 1,
      trialsPerBlock: 3,
      stabilizationWindowMs: 10,
      interTrialPauseMs: 4,
      interBlockPauseMs: 20,
      captureWindowMs: 200,
      workletModuleUrl: '/mock/loopbackProbeWorklet.js',
      createWorkletNode: sim.createWorkletNode,
      mediaDevices: { getUserMedia: getUserMediaMock },
    });
    expect(gReport.contextRecords[0].blockId).toBe('C1-B1');
    expect(gReport.contextRecords[0].preBlockWait?.waitExecuted).toBe(false);
    expect(gReport.contextRecords[0].preBlockWait?.actualWaitMs).toBeNull();
  }, 35000);

  it('2. Timestamps ausentes son null con razón explícita (nunca 0) cuando resume() o setSinkId() no se ejecutan', async () => {
    const sim = createProfileAwareLoopbackSimulation({
      sampleRate: 48000,
      latencyMsForHint: () => 87.5,
      initialContextState: 'running', // resume() not called
    });
    cleanups.push(sim.stopPump);

    const { engine, getUserMediaMock } = createEngine15(sim, 'stream-15-null-ts');
    await engine.refreshAudioInputDevices();
    await engine.connectAudioInputDevice('audiobox-go-in');
    await engine.ensureAudioContext();
    // Output device remains 'default' -> setSinkId() not called

    const runner = new ControlledProfileComparisonRunner();
    const aaReport = await runner.runAaControl(buildControllerFromEngine(engine), {
      inputDeviceId: 'audiobox-go-in',
      aaBlockCount: 3,
      trialsPerBlock: 3,
      stabilizationWindowMs: 10,
      interTrialPauseMs: 4,
      interBlockPauseMs: 5,
      captureWindowMs: 200,
      workletModuleUrl: '/mock/loopbackProbeWorklet.js',
      createWorkletNode: sim.createWorkletNode,
      mediaDevices: { getUserMedia: getUserMediaMock },
    });

    expect(aaReport.contextRecords).toHaveLength(3);
    for (const cr of aaReport.contextRecords) {
      const tl = cr.lifecycleTimeline!;
      expect(tl).toBeDefined();
      expect(tl.timestamps.resumeStartPerfMs).toBeNull();
      expect(tl.timestamps.resumeDonePerfMs).toBeNull();
      expect(tl.unavailableReasons.resumeStartPerfMs).toBeTruthy();
      expect(tl.unavailableReasons.resumeDonePerfMs).toBeTruthy();
      expect(tl.derivedDurationsMs.resumeDurationMs).toBeNull();

      expect(tl.timestamps.setSinkIdStartPerfMs).toBeNull();
      expect(tl.timestamps.setSinkIdDonePerfMs).toBeNull();
      expect(tl.unavailableReasons.setSinkIdStartPerfMs).toBeTruthy();
      expect(tl.unavailableReasons.setSinkIdDonePerfMs).toBeTruthy();
      expect(tl.derivedDurationsMs.setSinkIdDurationMs).toBeNull();
    }
  }, 30000);

  it('3 y 7. Orden monotónico de los 17 hitos temporales y ausencia total de cambios en la secuencia de reconstrucción del motor', async () => {
    const lifecycleEvents: string[] = [];
    const sim = createProfileAwareLoopbackSimulation({
      sampleRate: 48000,
      latencyMsForHint: () => 87.5,
      initialContextState: 'suspended',
      onLifecycleEvent: (ev) => lifecycleEvents.push(ev),
    });
    cleanups.push(sim.stopPump);

    const { engine, getUserMediaMock } = createEngine15(sim, 'stream-15-order');
    await engine.refreshAudioInputDevices();
    await engine.connectAudioInputDevice('audiobox-go-in');
    await engine.ensureAudioContext();
    await engine.setAudioOutputDevice('audiobox-go-out');

    // Clear initial setup events so we inspect strictly the A/A controlled rebuilds
    lifecycleEvents.length = 0;

    const runner = new ControlledProfileComparisonRunner();
    const aaReport = await runner.runAaControl(buildControllerFromEngine(engine), {
      inputDeviceId: 'audiobox-go-in',
      aaBlockCount: 3,
      trialsPerBlock: 3,
      stabilizationWindowMs: 12,
      interTrialPauseMs: 4,
      interBlockPauseMs: 6,
      captureWindowMs: 200,
      workletModuleUrl: '/mock/loopbackProbeWorklet.js',
      createWorkletNode: sim.createWorkletNode,
      mediaDevices: { getUserMedia: getUserMediaMock },
    });

    // Assert all 17 monotonic timestamps are non-null and monotonically non-decreasing in every A/A block
    expect(aaReport.contextRecords).toHaveLength(3);
    for (const cr of aaReport.contextRecords) {
      const ts = cr.lifecycleTimeline!.timestamps;
      const ordered = [
        ts.previousCtxCloseStartPerfMs,
        ts.previousCtxCloseDonePerfMs,
        ts.newContextCreatedPerfMs,
        ts.engineSourceBoundPerfMs,
        ts.engineWorkletReadyPerfMs,
        ts.resumeStartPerfMs,
        ts.resumeDonePerfMs,
        ts.setSinkIdStartPerfMs,
        ts.setSinkIdDonePerfMs,
        ts.testerSourceBoundPerfMs,
        ts.testerWorkletReadyPerfMs,
        ts.testerGraphBoundPerfMs,
        ts.stabilizationStartPerfMs,
        ts.stabilizationDonePerfMs,
        ts.noiseCheckStartPerfMs,
        ts.noiseCheckDonePerfMs,
        ts.firstEmissionPerfMs,
      ];
      for (const v of ordered) {
        expect(typeof v).toBe('number');
        expect(Number.isFinite(v!)).toBe(true);
      }
      for (let i = 1; i < ordered.length; i++) {
        expect(ordered[i]!).toBeGreaterThanOrEqual(ordered[i - 1]!);
      }
      const d = cr.lifecycleTimeline!.derivedDurationsMs;
      expect(d.previousCtxCloseDurationMs!).toBeGreaterThanOrEqual(0);
      expect(d.newContextToEngineSourceBoundMs!).toBeGreaterThanOrEqual(0);
      expect(d.engineSourceToEngineWorkletReadyMs!).toBeGreaterThanOrEqual(0);
      expect(d.resumeDurationMs!).toBeGreaterThanOrEqual(0);
      expect(d.setSinkIdDurationMs!).toBeGreaterThanOrEqual(0);
      expect(d.testerWorkletToTesterGraphBoundMs!).toBeGreaterThanOrEqual(0);
      expect(d.stabilizationDurationMs!).toBeGreaterThanOrEqual(0);
      expect(d.noiseCheckDurationMs!).toBeGreaterThanOrEqual(0);
      expect(d.initializationDurationMs!).toBeGreaterThanOrEqual(0);
      expect(d.wallClockCreationToFirstEmissionMs!).toBeGreaterThanOrEqual(
        d.initializationDurationMs!
      );
      expect(cr.lifecycleTimeline!.semanticSeparationNote).toContain('NO equivalentes');
    }

    // Assert exact unchanged call sequence for AA-B1 (ctx#2) rebuild:
    // prev.close -> newAudioContext -> engine createMediaStreamSource -> engine addModule -> engine workletNode -> resume -> setSinkId -> tester addModule -> tester workletNode -> tester createMediaStreamSource
    const ctx2Events = lifecycleEvents.filter(
      (e) => e === 'ctx#1:close' || e.startsWith('ctx#2:')
    );
    const idxPrevClose = ctx2Events.indexOf('ctx#1:close');
    const idxNewCtx = ctx2Events.indexOf('ctx#2:newAudioContext');
    const idxEngineSrc = ctx2Events.indexOf('ctx#2:createMediaStreamSource');
    const idxEngineMod = ctx2Events.indexOf('ctx#2:addModule:engine');
    const idxEngineNode = ctx2Events.indexOf('ctx#2:workletNode:engine');
    const idxResume = ctx2Events.indexOf('ctx#2:resume');
    const idxSetSink = ctx2Events.indexOf('ctx#2:setSinkId');
    const idxTesterSrc = ctx2Events.lastIndexOf('ctx#2:createMediaStreamSource');
    const idxTesterMod = ctx2Events.indexOf('ctx#2:addModule:tester');

    expect(idxPrevClose).toBeGreaterThanOrEqual(0);
    expect(idxNewCtx).toBeGreaterThan(idxPrevClose);
    expect(idxEngineSrc).toBeGreaterThan(idxNewCtx);
    expect(idxEngineMod).toBeGreaterThan(idxEngineSrc);
    expect(idxEngineNode).toBeGreaterThan(idxEngineMod);
    expect(idxResume).toBeGreaterThan(idxEngineNode);
    expect(idxSetSink).toBeGreaterThan(idxResume);
    expect(idxTesterMod).toBeGreaterThan(idxSetSink);
    expect(idxTesterSrc).toBeGreaterThan(idxSetSink);
    expect(idxTesterSrc).not.toBe(idxEngineSrc);
  }, 30000);

  it('4. API estimates pre y post estabilización detectan cambio entre lecturas y conservan los 5 snapshots por toma', async () => {
    const sim = createProfileAwareLoopbackSimulation({
      sampleRate: 48000,
      latencyMsForHint: () => 87.5,
      // Pre-stabilization reads (before stabilization+noiseCheck audio frames advance) return 0.042s (42ms);
      // post-stabilization & trial reads (after stabilization+noiseCheck >= 5000 frames) shift to 0.032s (32ms)
      dynamicOutputLatencySec: (ctxIndex, _readCount, elapsedSamples) => {
        if (ctxIndex >= 2) {
          return elapsedSamples < 4000 ? 0.042 : 0.032;
        }
        return 0.04;
      },
    });
    cleanups.push(sim.stopPump);

    const { engine, getUserMediaMock } = createEngine15(sim, 'stream-15-api-shift');
    await engine.refreshAudioInputDevices();
    await engine.connectAudioInputDevice('audiobox-go-in');
    await engine.ensureAudioContext();

    const runner = new ControlledProfileComparisonRunner();
    const aaReport = await runner.runAaControl(buildControllerFromEngine(engine), {
      inputDeviceId: 'audiobox-go-in',
      aaBlockCount: 3,
      trialsPerBlock: 5,
      stabilizationWindowMs: 12,
      interTrialPauseMs: 4,
      interBlockPauseMs: 5,
      captureWindowMs: 200,
      workletModuleUrl: '/mock/loopbackProbeWorklet.js',
      createWorkletNode: sim.createWorkletNode,
      mediaDevices: { getUserMedia: getUserMediaMock },
    });

    expect(aaReport.contextRecords).toHaveLength(3);
    for (const cr of aaReport.contextRecords) {
      const pre = cr.preStabilizationApiEstimate!;
      const post = cr.postStabilizationApiEstimate!;
      expect(pre).toBeDefined();
      expect(post).toBeDefined();
      expect(pre.stage).toBe('pre-stabilization');
      expect(post.stage).toBe('post-stabilization');
      expect(pre.outputLatencyMs).toBeCloseTo(42, 4);
      expect(post.outputLatencyMs).toBeCloseTo(32, 4);
      expect(pre.sampleRateHz).toBe(48000);
      expect(post.sampleRateHz).toBe(48000);
      expect(pre.contextState).toBe('running');
      expect(post.contextState).toBe('running');
      expect(typeof pre.timestampPerfMs).toBe('number');
      expect(typeof post.timestampPerfMs).toBe('number');
      expect(post.timestampPerfMs!).toBeGreaterThanOrEqual(pre.timestampPerfMs!);
      expect(typeof pre.currentTimeSec).toBe('number');
      expect(typeof post.currentTimeSec).toBe('number');
      expect(typeof pre.outputTimestamp.contextTime).toBe('number');
      expect(typeof post.outputTimestamp.contextTime).toBe('number');
      expect(typeof pre.currentTimeMinusOutputTimestampContextTimeMs).toBe('number');
      expect(typeof post.currentTimeMinusOutputTimestampContextTimeMs).toBe('number');
      expect(cr.apiEstimateDriftSummary?.outputLatencyDeltaMs).toBeCloseTo(-10, 4);
    }

    // All 15 trials (5 per block × 3 blocks) preserve individual apiEstimateSnapshot
    expect(aaReport.trials).toHaveLength(15);
    for (const tr of aaReport.trials) {
      expect(tr.apiEstimateSnapshot).toBeDefined();
      expect(tr.apiEstimateSnapshot!.stage).toBe('trial');
      expect(tr.apiEstimateSnapshot!.sampleRateHz).toBe(48000);
      expect(tr.apiEstimateSnapshot!.contextState).toBe('running');
      expect(typeof tr.apiEstimateSnapshot!.timestampPerfMs).toBe('number');
      expect(tr.apiEstimateSnapshot!.outputLatencyMs).toBeCloseTo(32, 4);
    }
  }, 30000);

  it('5. Conserva precisión estadística de 6 decimales (<0.0005 ms no colapsa a 0.000), cuenta valores sub-muestra y separa 15 capturas de 3 unidades independientes', async () => {
    // Sub-microsecond fractional delay drift (0.002..0.018 samples ≈ 0.00004..0.000375 ms, < 0.0005 ms!)
    // At 3 decimals, 0.0003 ms rounds to "0.000", whereas 6 decimals preserves the real sub-microsecond variation.
    const sim = createProfileAwareLoopbackSimulation({
      sampleRate: 48000,
      latencyMsForHint: () => 87.5,
      fractionalSampleDrift: (pumpFrame) => {
        const bucket = Math.floor(pumpFrame / 12000) % 5;
        return 0.002 + bucket * 0.004;
      },
    });
    cleanups.push(sim.stopPump);

    const { engine, getUserMediaMock } = createEngine15(sim, 'stream-15-precision');
    await engine.refreshAudioInputDevices();
    await engine.connectAudioInputDevice('audiobox-go-in');
    await engine.ensureAudioContext();

    const runner = new ControlledProfileComparisonRunner();
    const aaReport = await runner.runAaControl(buildControllerFromEngine(engine), {
      inputDeviceId: 'audiobox-go-in',
      aaBlockCount: 3,
      trialsPerBlock: 5,
      stabilizationWindowMs: 10,
      interTrialPauseMs: 5,
      interBlockPauseMs: 5,
      captureWindowMs: 200,
      workletModuleUrl: '/mock/loopbackProbeWorklet.js',
      createWorkletNode: sim.createWorkletNode,
      mediaDevices: { getUserMedia: getUserMediaMock },
    });

    const wv = aaReport.varianceDecomposition.withinCycleVariability;
    expect(wv.maxWithinBlockRangeMs!).toBeGreaterThan(0);
    expect(wv.maxWithinBlockRangeMs!).toBeLessThan(0.001);
    expect(wv.maxWithinBlockRangeMsFixed6).toMatch(/^0\.000\d{3}$/);
    expect(wv.maxWithinBlockRangeMsFixed6).not.toBe('0.000000');
    expect(wv.pooledWithinBlockStdDevMsFixed6).toMatch(/^\d+\.\d{6}$/);
    expect(wv.pooledWithinBlockStdDevMsFixed6).not.toBe('0.000000');
    expect(wv.perBlockPrecisionStats).toHaveLength(3);
    for (const ps of wv.perBlockPrecisionStats!) {
      expect(ps.rangeRtlMsFixed6).toMatch(/^\d+\.\d{6}$/);
      expect(ps.stdDevRtlMsFixed6).toMatch(/^\d+\.\d{6}$/);
      expect(ps.distinctSubSampleValuesCount).toBeGreaterThanOrEqual(2);
      expect(ps.validTrialCount).toBe(5);
    }
    expect(aaReport.captureIndependenceAudit.distinctSubSampleValuesAcrossRun!).toBeGreaterThanOrEqual(2);

    // Explicit distinction: 15 captures vs 3 independent reconstructed AudioContexts
    expect(aaReport.captureIndependenceAudit.totalCapturesCount).toBe(15);
    expect(aaReport.captureIndependenceAudit.independentStatisticalUnitsCount).toBe(3);
    expect(aaReport.captureIndependenceAudit.statisticalUnitNote).toContain('15 capturas');
    expect(aaReport.captureIndependenceAudit.statisticalUnitNote).toContain('3');
    expect(aaReport.aaControlAnalysis?.totalValidCaptures).toBe(15);
    expect(aaReport.aaControlAnalysis?.independentStatisticalUnitsCount).toBe(3);

    // Raw unrounded trial values preserved in JSON serialization
    const serialized = JSON.parse(JSON.stringify(aaReport)) as ControlledProfileComparisonReport;
    for (let i = 0; i < aaReport.trials.length; i++) {
      expect(serialized.trials[i].roundTripMs).toBe(aaReport.trials[i].roundTripMs);
      expect(serialized.trials[i].roundTripSamples).toBe(aaReport.trials[i].roundTripSamples);
      expect(serialized.trials[i].fractionalLagSamples).toBe(aaReport.trials[i].fractionalLagSamples);
      expect(serialized.trials[i].integerLagSamples).toBe(aaReport.trials[i].integerLagSamples);
    }
  }, 30000);

  it('6. Distinción pasiva entre nodos creados y ramas efectivamente activas (Engine=unknown en STOP/MON OFF/AUX OFF, Tester=active) sin desconectar ningún nodo', async () => {
    const sim = createProfileAwareLoopbackSimulation({
      sampleRate: 48000,
      latencyMsForHint: () => 87.5,
    });
    cleanups.push(sim.stopPump);

    const { engine, getUserMediaMock } = createEngine15(sim, 'stream-15-nodes');
    await engine.refreshAudioInputDevices();
    await engine.connectAudioInputDevice('audiobox-go-in');
    await engine.ensureAudioContext();

    const runner = new ControlledProfileComparisonRunner();
    const aaReport = await runner.runAaControl(buildControllerFromEngine(engine), {
      inputDeviceId: 'audiobox-go-in',
      aaBlockCount: 3,
      trialsPerBlock: 3,
      stabilizationWindowMs: 10,
      interTrialPauseMs: 4,
      interBlockPauseMs: 5,
      captureWindowMs: 200,
      workletModuleUrl: '/mock/loopbackProbeWorklet.js',
      createWorkletNode: sim.createWorkletNode,
      mediaDevices: { getUserMedia: getUserMediaMock },
    });

    for (const cr of aaReport.contextRecords) {
      // Both nodes remain present (neither disconnected nor moved)
      expect(cr.engineBoundMediaStreamSourceCount).toBe(1);
      expect(cr.testerBoundMediaStreamSourceCount).toBe(1);
      expect(cr.boundMediaStreamSourceCount).toBe(2);

      const audit = cr.captureNodeAudit!;
      expect(audit).toBeDefined();

      // Engine node A: created and connected to splitter, no active downstream during STOP/MON OFF/AUX OFF -> status MUST be 'unknown' with limitation
      const eng = audit.engineNode!;
      expect(eng).toBeTruthy();
      expect(eng.role).toBe('audio-engine');
      expect(eng.usedByGraph).toBe('production-engine');
      expect(eng.logicalNodeId).toBeTruthy();
      expect(eng.audioContextLogicalId).toBe(cr.audioContextLogicalId);
      expect(eng.createdAtIso).toBeTruthy();
      expect(eng.knownConnections.length).toBeGreaterThan(0);
      expect(eng.reachesDestination).toBe(false);
      expect(eng.splitterHasActiveDownstream).toBe(false);
      expect(eng.activeProcessingRouteDuringStopMonOffAuxOff).toBe('unknown');
      expect(eng.browserVerificationLimitation).toContain('Web Audio');

      // Tester node B: connected through capture worklet -> silent sink -> ctx.destination -> confirmed active
      const tst = audit.testerNode!;
      expect(tst).toBeTruthy();
      expect(tst.role).toBe('loopback-tester');
      expect(tst.usedByGraph).toBe('loopback-tester');
      expect(tst.logicalNodeId).toBeTruthy();
      expect(tst.audioContextLogicalId).toBe(cr.audioContextLogicalId);
      expect(tst.createdAtIso).toBeTruthy();
      expect(tst.knownConnections.length).toBeGreaterThan(0);
      expect(tst.reachesDestination).toBe(true);
      expect(tst.activeProcessingRouteDuringStopMonOffAuxOff).toBe('active');
    }
  }, 30000);
});

describe('Intervención 16 — Aislamiento experimental del MediaStreamAudioSourceNode de AudioEngine durante Control A/A', () => {
  const enginesToDispose: AudioEngine[] = [];
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (enginesToDispose.length > 0) {
      enginesToDispose.pop()?.dispose();
    }
    while (cleanups.length > 0) {
      cleanups.pop()?.();
    }
  });

  function createEngine16(
    sim: ReturnType<typeof createProfileAwareLoopbackSimulation>,
    streamId: string
  ) {
    const engineStream = createMockAudioStream({
      streamId,
      deviceId: 'audiobox-go-in',
      label: 'PreSonus AudioBox GO',
      sampleRate: 48000,
    });
    const getUserMediaMock = vi.fn(async () => engineStream.stream);
    const engine = new AudioEngine(undefined, {
      machineId: 'tascam-246',
      sampleRate: 48000,
      performanceProfile: 'balanced',
      mediaDevices: {
        enumerateDevices: vi.fn(async () => [
          {
            deviceId: 'audiobox-go-in',
            kind: 'audioinput' as MediaDeviceKind,
            label: 'PreSonus AudioBox GO',
            groupId: 'grp-ab-16',
          } as MediaDeviceInfo,
        ]),
        getUserMedia: getUserMediaMock,
      },
      createAudioContext: sim.createAudioContext,
      createWorkletNode: sim.createWorkletNode,
    });
    enginesToDispose.push(engine);
    return { engine, engineStream, getUserMediaMock };
  }

  it('1. AudioEngine real: deferEngineMediaStreamSourceCreation=true omite genuinamente ctx.createMediaStreamSource (0 llamadas), preserva MediaStream/leases y restaura grafo completo', async () => {
    const sim = createProfileAwareLoopbackSimulation({
      sampleRate: 48000,
      latencyMsForHint: () => 86.7,
    });
    cleanups.push(sim.stopPump);

    const { engine, engineStream, getUserMediaMock } = createEngine16(sim, 'stream-16-engine-unit');
    await engine.refreshAudioInputDevices();
    await engine.connectAudioInputDevice('audiobox-go-in');
    await engine.ensureAudioContext();

    // Baseline production context (#1): AudioEngine created 1 MediaStreamAudioSourceNode
    expect(sim.createdContexts).toHaveLength(1);
    const ctx1 = sim.createdContexts[0].ctx as unknown as {
      createMediaStreamSource: ReturnType<typeof vi.fn>;
    };
    expect(ctx1.createMediaStreamSource).toHaveBeenCalledTimes(1);
    expect(engine.getControlledReinitStatus().engineSourceCreationDeferredForExperiment).toBe(false);
    expect(engine.getControlledReinitStatus().deferredPreservedStreamCount).toBe(0);
    expect(engine.getOpenEngineStreamIds()).toEqual(['stream-16-engine-unit']);

    // Guardrail: reject deferEngineMediaStreamSourceCreation=true if MON is ON
    const ch0 = engine.getSnapshot().session.mixer.channels[0];
    engine.updateChannel(0, { ...ch0, monitorEnabled: true });
    const blockedRes = await engine.reconstructAudioContextControlled({
      reason: 'profile-latency-hint',
      targetProfile: 'balanced',
      deferEngineMediaStreamSourceCreation: true,
    });
    expect(blockedRes.ok).toBe(false);
    expect(blockedRes.rebuilt).toBe(false);
    expect(blockedRes.error).toContain('MON OFF');
    expect(sim.createdContexts).toHaveLength(1);

    // Restore MON OFF and run experimental isolated rebuild (#2)
    engine.updateChannel(0, { ...ch0, monitorEnabled: false });
    const expRes = await engine.reconstructAudioContextControlled({
      reason: 'profile-latency-hint',
      targetProfile: 'balanced',
      deferEngineMediaStreamSourceCreation: true,
    });

    expect(expRes.ok).toBe(true);
    expect(expRes.rebuilt).toBe(true);
    expect(expRes.engineSourceCreationDeferredForExperiment).toBe(true);
    expect(expRes.deferredPreservedStreamCount).toBe(1);
    expect(expRes.reboundStreamCount).toBe(0);
    expect(expRes.preservedStreamCount).toBe(1);
    expect(expRes.backend).toBe('audioworklet');

    // CRITICAL: ctx#2 NEVER called createMediaStreamSource inside AudioEngine (genuinely omitted, NOT create-then-disconnect)
    expect(sim.createdContexts).toHaveLength(2);
    const ctx2 = sim.createdContexts[1].ctx as unknown as {
      createMediaStreamSource: ReturnType<typeof vi.fn>;
    };
    expect(ctx2.createMediaStreamSource).toHaveBeenCalledTimes(0);

    // Shared stream remains live, registered in SharedMediaStreamManager, and listed in getOpenEngineStreamIds()
    expect(engineStream.stopSpy).not.toHaveBeenCalled();
    expect(engine.getOpenEngineStreamIds()).toEqual(['stream-16-engine-unit']);
    const sharedEntries = engine.getSharedMediaStreamManager().listManagedStreams();
    expect(sharedEntries).toHaveLength(1);
    expect(sharedEntries[0].streamId).toBe('stream-16-engine-unit');
    expect(sharedEntries[0].active).toBe(true);

    const statusDuring = engine.getControlledReinitStatus();
    expect(statusDuring.engineSourceCreationDeferredForExperiment).toBe(true);
    expect(statusDuring.deferredPreservedStreamCount).toBe(1);
    expect(statusDuring.lastContextLifecycle?.boundMediaStreamSourceCount).toBe(0);
    expect(statusDuring.lastContextLifecycle?.engineSourceBoundPerfMs).toBeNull();
    expect(statusDuring.lastContextLifecycle?.engineSourceBoundUnavailableReason).toContain(
      'omitida'
    );

    // Default restoration rebuild (#3) without defer flag restores AudioEngine's full graph identically to production
    const restoreRes = await engine.reconstructAudioContextControlled({
      reason: 'profile-latency-hint',
      targetProfile: 'balanced',
    });
    expect(restoreRes.ok).toBe(true);
    expect(restoreRes.rebuilt).toBe(true);
    expect(restoreRes.engineSourceCreationDeferredForExperiment).toBe(false);
    expect(restoreRes.deferredPreservedStreamCount).toBe(0);
    expect(restoreRes.reboundStreamCount).toBe(1);

    expect(sim.createdContexts).toHaveLength(3);
    const ctx3 = sim.createdContexts[2].ctx as unknown as {
      createMediaStreamSource: ReturnType<typeof vi.fn>;
    };
    expect(ctx3.createMediaStreamSource).toHaveBeenCalledTimes(1);
    expect(engine.getControlledReinitStatus().engineSourceCreationDeferredForExperiment).toBe(false);
    expect(engine.getControlledReinitStatus().deferredPreservedStreamCount).toBe(0);
    expect(engine.getControlledReinitStatus().lastContextLifecycle?.boundMediaStreamSourceCount).toBe(1);
    expect(getUserMediaMock).toHaveBeenCalledTimes(1);
    expect(engineStream.stopSpy).not.toHaveBeenCalled();
  }, 15000);

  it('2. Control A/A Experimental: omite nodo del Engine en AA-EXP-B1..B3 (1 nodo total=tester), declara EXPERIMENTAL_ESTABLE, compara contra Control A/A sin mezclar y restaura grafo', async () => {
    // Contexts #2..#4 = Control A/A (varies 86.7, 90.2, 84.1 -> range 6.1 ms > 2 ms)
    // Contexts #5..#7 = Experimental A/A (stable ~86.7 ms -> range < 0.2 ms <= 2 ms)
    // Context #8 = Restoration rebuild
    const sim = createProfileAwareLoopbackSimulation({
      sampleRate: 48000,
      latencyMsForHint: (_hint, ctxIndex) => {
        if (ctxIndex === 2) return 86.7;
        if (ctxIndex === 3) return 90.2;
        if (ctxIndex === 4) return 84.1;
        return 86.7;
      },
    });
    cleanups.push(sim.stopPump);

    const { engine, engineStream, getUserMediaMock } = createEngine16(sim, 'stream-16-exp-stable');
    await engine.refreshAudioInputDevices();
    await engine.connectAudioInputDevice('audiobox-go-in');
    await engine.ensureAudioContext();

    const controller = buildControllerFromEngine(engine);
    const runner = new ControlledProfileComparisonRunner();

    // Run standard Control A/A baseline first
    const controlReport = await runner.runAaControl(controller, {
      inputDeviceId: 'audiobox-go-in',
      aaBlockCount: 3,
      trialsPerBlock: 5,
      stabilizationWindowMs: 10,
      interTrialPauseMs: 4,
      interBlockPauseMs: 6,
      captureWindowMs: 200,
      workletModuleUrl: '/mock/loopbackProbeWorklet.js',
      createWorkletNode: sim.createWorkletNode,
      mediaDevices: { getUserMedia: getUserMediaMock },
    });
    expect(controlReport.verdict).toBe('AA_VARIABILIDAD_ELEVADA');
    expect(controlReport.contextRecords).toHaveLength(3);
    for (const cr of controlReport.contextRecords) {
      expect(cr.engineBoundMediaStreamSourceCount).toBe(1);
      expect(cr.testerBoundMediaStreamSourceCount).toBe(1);
      expect(cr.boundMediaStreamSourceCount).toBe(2);
    }

    const ctxCountBeforeExp = sim.createdContexts.length;

    // Run Experimental Isolated A/A passing controlReport as baseline
    const expReport = await runner.runAaIsolatedExperiment(controller, {
      inputDeviceId: 'audiobox-go-in',
      aaBlockCount: 3,
      trialsPerBlock: 5,
      stabilizationWindowMs: 10,
      interTrialPauseMs: 4,
      interBlockPauseMs: 6,
      captureWindowMs: 200,
      workletModuleUrl: '/mock/loopbackProbeWorklet.js',
      createWorkletNode: sim.createWorkletNode,
      mediaDevices: { getUserMedia: getUserMediaMock },
      aaBaselineReport: controlReport,
    });

    expect(expReport.experimentMode).toBe('aa-rebuild-control-isolated');
    expect(expReport.runId).toMatch(/^test-aa-exp-/);
    expect(expReport.verdict).toBe('EXPERIMENTAL_ESTABLE');
    expect(expReport.blocks.map((b) => b.blockId)).toEqual(['AA-EXP-B1', 'AA-EXP-B2', 'AA-EXP-B3']);
    expect(expReport.trials).toHaveLength(15);
    expect(expReport.trials.every((t) => t.valid)).toBe(true);

    // Verify 3 distinct contexts during experiment + 1 restoration context
    const expCreatedContexts = sim.createdContexts.slice(ctxCountBeforeExp);
    expect(expCreatedContexts.length).toBe(4); // 3 experimental + 1 restoration
    // Each of the 3 experimental contexts must have called createMediaStreamSource EXACTLY ONCE (only tester, 0 from AudioEngine)
    for (let i = 0; i < 3; i++) {
      const c = expCreatedContexts[i].ctx as unknown as {
        createMediaStreamSource: ReturnType<typeof vi.fn>;
      };
      expect(c.createMediaStreamSource).toHaveBeenCalledTimes(1);
    }
    // Restoration context (#4) re-binds AudioEngine's source (1 call from AudioEngine, 0 from tester)
    const restoreCtx = expCreatedContexts[3].ctx as unknown as {
      createMediaStreamSource: ReturnType<typeof vi.fn>;
    };
    expect(restoreCtx.createMediaStreamSource).toHaveBeenCalledTimes(1);

    // Per-block telemetry confirms isolation + symmetric waits + 17 milestones
    expect(expReport.contextRecords).toHaveLength(3);
    for (const cr of expReport.contextRecords) {
      expect(cr.engineSourceCreationDeferredForExperiment).toBe(true);
      expect(cr.engineBoundMediaStreamSourceCount).toBe(0);
      expect(cr.testerBoundMediaStreamSourceCount).toBe(1);
      expect(cr.boundMediaStreamSourceCount).toBe(1);
      expect(cr.streamPreservedAcrossRebuild).toBe(true);
      expect(cr.preBlockWait?.requestedWaitMs).toBe(6);
      expect(cr.lifecycleTimeline?.timestamps.engineSourceBoundPerfMs).toBeNull();
      expect(cr.lifecycleTimeline?.unavailableReasons.engineSourceBoundPerfMs).toContain('omitida');
      expect(cr.captureNodeAudit?.engineNode).toBeNull();
      expect(cr.captureNodeAudit?.testerNode?.activeProcessingRouteDuringStopMonOffAuxOff).toBe(
        'active'
      );
    }

    // Isolated analysis & strictly separated comparison
    const iso = expReport.isolatedExperimentAnalysis!;
    expect(iso).toBeTruthy();
    expect(iso.engineSourceCreationOmittedInAllBlocks).toBe(true);
    expect(iso.graphStateBeforeExperiment?.engineBoundMediaStreamSourceCount).toBe(1);
    expect(iso.graphStatesDuringExperiment).toHaveLength(3);
    for (const gs of iso.graphStatesDuringExperiment) {
      expect(gs.engineBoundMediaStreamSourceCount).toBe(0);
      expect(gs.testerBoundMediaStreamSourceCount).toBe(1);
      expect(gs.engineSourceCreationDeferredForExperiment).toBe(true);
    }
    expect(iso.graphStateAfterRestoration?.engineBoundMediaStreamSourceCount).toBe(1);
    expect(iso.graphStateAfterRestoration?.engineSourceCreationDeferredForExperiment).toBe(false);
    expect(iso.graphStateAfterRestoration?.deferredPreservedStreamCount).toBe(0);
    expect(iso.engineGraphRestoredVerified).toBe(true);

    // Control vs Experimental statistics MUST remain strictly separated
    const cmp = iso.controlVsExperimentalComparison;
    expect(cmp.available).toBe(true);
    expect(cmp.statsStrictlySeparated).toBe(true);
    expect(cmp.controlStats?.runId).toBe(controlReport.runId);
    expect(cmp.controlStats?.validCaptures).toBe(15);
    expect(cmp.experimentalStats.runId).toBe(expReport.runId);
    expect(cmp.experimentalStats.validCaptures).toBe(15);
    expect(cmp.controlStats!.betweenRebuildRangeMs!).toBeGreaterThan(2.0);
    expect(cmp.experimentalStats.betweenRebuildRangeMs!).toBeLessThanOrEqual(2.0);
    expect(cmp.betweenRebuildRangeDeltaMs!).toBeLessThan(-2.0);

    // Shared stream preserved, 0 extra getUserMedia calls, full integrity & engine graph restored
    expect(getUserMediaMock).toHaveBeenCalledTimes(1);
    expect(engineStream.stopSpy).not.toHaveBeenCalled();
    expect(expReport.hardwareContext.sharedStreamPreservedAcrossAllRebuilds).toBe(true);
    expect(expReport.hardwareContext.extraStreamsOpenedDuringTest).toBe(0);
    expect(expReport.integrity.passed).toBe(true);
    expect(expReport.integrity.engineGraphRestored).toBe(true);
    expect(expReport.integrity.testerConsumersRemaining).toBe(0);
    expect(expReport.integrity.unexpectedStreamsCount).toBe(0);
    expect(expReport.integrity.finalAudioContextState).toBe('running');
    expect(engine.getControlledReinitStatus().engineSourceCreationDeferredForExperiment).toBe(false);
    expect(engine.getControlledReinitStatus().lastContextLifecycle?.boundMediaStreamSourceCount).toBe(1);

    const summary = formatControlledProfileComparisonSummary(expReport);
    expect(summary).toContain('CONTROL A/A EXPERIMENTAL');
    expect(summary).toContain('EXPERIMENTAL_ESTABLE');
    expect(summary).toContain('Comparación separada (sin mezclar capturas)');
  }, 45000);

  it('3. Control A/A Experimental declara EXPERIMENTAL_VARIABILIDAD_ELEVADA si persiste rango > 2.00 ms sin el nodo del Engine y restaura grafo completo', async () => {
    const sim = createProfileAwareLoopbackSimulation({
      sampleRate: 48000,
      latencyMsForHint: (_hint, ctxIndex) => {
        if (ctxIndex === 2) return 86.7;
        if (ctxIndex === 3) return 89.4;
        if (ctxIndex === 4) return 84.7;
        return 86.7;
      },
    });
    cleanups.push(sim.stopPump);

    const { engine, getUserMediaMock } = createEngine16(sim, 'stream-16-exp-var');
    await engine.refreshAudioInputDevices();
    await engine.connectAudioInputDevice('audiobox-go-in');
    await engine.ensureAudioContext();

    const runner = new ControlledProfileComparisonRunner();
    const expReport = await runner.runAaIsolatedExperiment(buildControllerFromEngine(engine), {
      inputDeviceId: 'audiobox-go-in',
      aaBlockCount: 3,
      trialsPerBlock: 3,
      stabilizationWindowMs: 10,
      interTrialPauseMs: 4,
      interBlockPauseMs: 5,
      captureWindowMs: 200,
      workletModuleUrl: '/mock/loopbackProbeWorklet.js',
      createWorkletNode: sim.createWorkletNode,
      mediaDevices: { getUserMedia: getUserMediaMock },
    });

    expect(expReport.verdict).toBe('EXPERIMENTAL_VARIABILIDAD_ELEVADA');
    expect(expReport.isolatedExperimentAnalysis?.engineSourceCreationOmittedInAllBlocks).toBe(true);
    expect(expReport.isolatedExperimentAnalysis?.engineGraphRestoredVerified).toBe(true);
    expect(expReport.integrity.passed).toBe(true);
    expect(expReport.integrity.engineGraphRestored).toBe(true);
    expect(engine.getControlledReinitStatus().engineSourceCreationDeferredForExperiment).toBe(false);
  }, 30000);

  it('4. Control A/A Experimental declara EXPERIMENTAL_INVALIDO si falla la calibración física (sin retorno) y restaura estado limpio', async () => {
    const sim = createProfileAwareLoopbackSimulation({
      sampleRate: 48000,
      latencyMsForHint: () => 86.7,
      loopbackGain: 0,
      noiseAmplitude: 0.002,
    });
    cleanups.push(sim.stopPump);

    const { engine, getUserMediaMock } = createEngine16(sim, 'stream-16-exp-invalid');
    await engine.refreshAudioInputDevices();
    await engine.connectAudioInputDevice('audiobox-go-in');
    await engine.ensureAudioContext();

    const runner = new ControlledProfileComparisonRunner();
    const expReport = await runner.runAaIsolatedExperiment(buildControllerFromEngine(engine), {
      inputDeviceId: 'audiobox-go-in',
      aaBlockCount: 3,
      trialsPerBlock: 3,
      stabilizationWindowMs: 10,
      interTrialPauseMs: 4,
      interBlockPauseMs: 5,
      captureWindowMs: 180,
      workletModuleUrl: '/mock/loopbackProbeWorklet.js',
      createWorkletNode: sim.createWorkletNode,
      mediaDevices: { getUserMedia: getUserMediaMock },
    });

    expect(expReport.verdict).toBe('EXPERIMENTAL_INVALIDO');
    expect(expReport.calibrationDiagnostic.status).toBe('RECHAZADA');
    expect(expReport.integrity.passed).toBe(true);
    expect(expReport.integrity.engineGraphRestored).toBe(true);
    expect(expReport.integrity.testerConsumersRemaining).toBe(0);
    expect(engine.getControlledReinitStatus().engineSourceCreationDeferredForExperiment).toBe(false);
  }, 15000);

  it('5. Control A/A Experimental declara EXPERIMENTAL_LIMITACION si el controlador no logra omitir el MediaStreamAudioSourceNode de AudioEngine', async () => {
    const sim = createProfileAwareLoopbackSimulation({
      sampleRate: 48000,
      latencyMsForHint: () => 86.7,
    });
    cleanups.push(sim.stopPump);

    const { engine, getUserMediaMock } = createEngine16(sim, 'stream-16-exp-limit');
    await engine.refreshAudioInputDevices();
    await engine.connectAudioInputDevice('audiobox-go-in');
    await engine.ensureAudioContext();

    // Wrap controller to intentionally ignore deferEngineMediaStreamSourceCreation (simulating inability to isolate)
    const baseController = buildControllerFromEngine(engine);
    const nonIsolatingController: HardwareValidationController = {
      ...baseController,
      reconstructAudioContextControlled: async (opts) =>
        engine.reconstructAudioContextControlled({
          ...opts,
          deferEngineMediaStreamSourceCreation: false,
        }),
    };

    const runner = new ControlledProfileComparisonRunner();
    const expReport = await runner.runAaIsolatedExperiment(nonIsolatingController, {
      inputDeviceId: 'audiobox-go-in',
      aaBlockCount: 3,
      trialsPerBlock: 3,
      stabilizationWindowMs: 10,
      interTrialPauseMs: 4,
      interBlockPauseMs: 5,
      captureWindowMs: 200,
      workletModuleUrl: '/mock/loopbackProbeWorklet.js',
      createWorkletNode: sim.createWorkletNode,
      mediaDevices: { getUserMedia: getUserMediaMock },
    });

    expect(expReport.verdict).toBe('EXPERIMENTAL_LIMITACION');
    expect(expReport.limitationDetected).toBe(true);
    expect(expReport.limitationReason).toContain('MediaStreamAudioSourceNode');
    expect(expReport.integrity.testerConsumersRemaining).toBe(0);
    expect(expReport.integrity.engineGraphRestored).toBe(true);
  }, 15000);

  it('6. Cancelación mid-run en Control A/A Experimental declara EXPERIMENTAL_ABORTADO y garantiza restauración completa del grafo de AudioEngine', async () => {
    const sim = createProfileAwareLoopbackSimulation({
      sampleRate: 48000,
      latencyMsForHint: () => 86.7,
    });
    cleanups.push(sim.stopPump);

    const { engine, engineStream, getUserMediaMock } = createEngine16(sim, 'stream-16-exp-abort');
    await engine.refreshAudioInputDevices();
    await engine.connectAudioInputDevice('audiobox-go-in');
    await engine.ensureAudioContext();

    const runner = new ControlledProfileComparisonRunner();
    let abortedAlready = false;
    const expReport = await runner.runAaIsolatedExperiment(buildControllerFromEngine(engine), {
      inputDeviceId: 'audiobox-go-in',
      aaBlockCount: 3,
      trialsPerBlock: 5,
      stabilizationWindowMs: 10,
      interTrialPauseMs: 4,
      interBlockPauseMs: 5,
      captureWindowMs: 200,
      workletModuleUrl: '/mock/loopbackProbeWorklet.js',
      createWorkletNode: sim.createWorkletNode,
      mediaDevices: { getUserMedia: getUserMediaMock },
      onProgress: (p) => {
        if (!abortedAlready && p.phase === 'measuring-block' && p.blockIndex >= 2) {
          abortedAlready = true;
          runner.abort('Cancelación controlada en AA-EXP-B2');
        }
      },
    });

    expect(expReport.verdict).toBe('EXPERIMENTAL_ABORTADO');
    expect(expReport.abortedByUser).toBe(true);
    // CRITICAL: AudioEngine graph MUST be fully restored despite mid-run abort while deferred!
    expect(expReport.integrity.passed).toBe(true);
    expect(expReport.integrity.engineGraphRestored).toBe(true);
    expect(expReport.integrity.testerConsumersRemaining).toBe(0);
    expect(expReport.integrity.unexpectedStreamsCount).toBe(0);
    expect(expReport.integrity.finalAudioContextState).toBe('running');
    expect(engine.getControlledReinitStatus().engineSourceCreationDeferredForExperiment).toBe(false);
    expect(engine.getControlledReinitStatus().deferredPreservedStreamCount).toBe(0);
    expect(engine.getControlledReinitStatus().lastContextLifecycle?.boundMediaStreamSourceCount).toBe(1);
    expect(engineStream.stopSpy).not.toHaveBeenCalled();
  }, 20000);
});



