import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  formatHardwareValidationSummary,
  HardwareStabilityValidator,
  type HardwareValidationController,
  type HardwareValidationProgress,
} from '../../audio/HardwareStabilityValidator';
import {
  getLogicalAudioContextId,
  PhysicalLoopbackLatencyTester,
} from '../../audio/PhysicalLoopbackLatencyTester';
import {
  LoopbackCaptureProcessorCore,
  type LoopbackCaptureInboundMessage,
  type LoopbackCaptureOutboundMessage,
  LoopbackGeneratorProcessorCore,
  type LoopbackGeneratorInboundMessage,
  type LoopbackGeneratorOutboundMessage,
} from '../../audio/loopbackProbeCore';
import { SharedMediaStreamManager } from '../../audio/SharedMediaStreamManager';
import type { SessionSampleRate } from '../../audio/AudioStandard';
import type { ConnectionDiagnosticsSnapshot } from '../../engine/AudioEngine';
import {
  resolvePerformanceProfile,
  type PerformanceProfileId,
} from '../../engine/PerformanceProfile';

function createMockMediaStream(opts: {
  streamId: string;
  trackId: string;
  deviceId: string;
  label: string;
  channelCount?: number;
  sampleRate?: number;
  echoCancellation?: boolean;
  readyState?: MediaStreamTrackState;
}) {
  let trackState: MediaStreamTrackState = opts.readyState ?? 'live';
  const listeners = new Map<string, Array<() => void>>();
  let stopCalls = 0;

  const track = {
    id: opts.trackId,
    kind: 'audio',
    label: opts.label,
    get readyState() {
      return trackState;
    },
    getSettings: () => ({
      deviceId: opts.deviceId,
      channelCount: opts.channelCount ?? 2,
      sampleRate: opts.sampleRate ?? 48000,
      echoCancellation: opts.echoCancellation ?? false,
      latency: 0.01,
    }),
    stop: () => {
      stopCalls += 1;
      trackState = 'ended';
      for (const fn of listeners.get('ended') ?? []) fn();
    },
    addEventListener: (type: string, cb: () => void) => {
      const list = listeners.get(type) ?? [];
      list.push(cb);
      listeners.set(type, list);
    },
    removeEventListener: (type: string, cb: () => void) => {
      const list = listeners.get(type) ?? [];
      listeners.set(
        type,
        list.filter((fn) => fn !== cb)
      );
    },
  } as unknown as MediaStreamTrack;

  const stream = {
    id: opts.streamId,
    getAudioTracks: () => [track],
    getTracks: () => [track],
    addEventListener: () => {},
    removeEventListener: () => {},
  } as unknown as MediaStream;

  return {
    stream,
    track,
    getStopCalls: () => stopCalls,
    forceEndTrack: () => {
      trackState = 'ended';
      for (const fn of listeners.get('ended') ?? []) fn();
    },
  };
}

function createAudioBoxValidatorHarness(args?: {
  sampleRate?: SessionSampleRate;
  latencyMs?: number;
  preampGain?: number;
  echoFeedbackMode?: boolean;
  registerEngineStream?: boolean;
  engineStreamDeviceId?: string;
  engineStreamChannels?: number;
  engineStreamSampleRate?: number;
  engineEchoCancellation?: boolean;
  engineStreamDead?: boolean;
  missingAudioBoxGo?: boolean;
  monitorEnabled?: boolean;
  transportState?: 'STOP' | 'PLAY' | 'RECORD' | 'PAUSE';
  auxLoopbackActive?: boolean;
  pendingRebuildOnStart?: boolean;
  orphanTesterStream?: boolean;
  buggyRebuildCtxInProfileChange?: boolean;
  buggyOpenNewStreamInProfileChange?: boolean;
  dishonestLatencyHint?: boolean;
  dropStreamOnRound?: number;
}) {
  const sr: SessionSampleRate = args?.sampleRate ?? 48000;
  const delaySamples = Math.round(((args?.latencyMs ?? 18.5) / 1000) * sr);
  const preampGain = args?.preampGain ?? 1.2;
  const delayQueue = new Float32Array(delaySamples + 32768);
  let frameCursor = 48000;
  let pumpTimer: ReturnType<typeof setInterval> | null = null;
  let workletCallCount = 0;
  let roundCompletedTrigger = 0;

  const genCores: Array<{ core: LoopbackGeneratorProcessorCore; disposed: boolean }> = [];
  const capCores: Array<{ core: LoopbackCaptureProcessorCore; disposed: boolean }> = [];

  const startPump = () => {
    if (pumpTimer) return;
    pumpTimer = setInterval(() => {
      if (!genCores.some((g) => !g.disposed) && !capCores.some((c) => !c.disposed)) {
        return;
      }
      const block = 128;
      const genOutL = new Float32Array(block);
      const genOutR = new Float32Array(block);
      const inL = new Float32Array(block);
      const inR = new Float32Array(block);

      for (let i = 0; i < block; i++) {
        inL[i] = delayQueue[(frameCursor + i) % delayQueue.length];
        delayQueue[(frameCursor + i) % delayQueue.length] = 0;
      }

      const nowSec = frameCursor / sr;
      for (const g of genCores) {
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
      for (const c of capCores) {
        if (!c.disposed) {
          const capOutL = new Float32Array(block);
          const capOutR = new Float32Array(block);
          c.core.process([inL, inR], [capOutL, capOutR], block, nowSec, frameCursor);
        }
      }
      for (let i = 0; i < block; i++) {
        const writePos = (frameCursor + i + delaySamples) % delayQueue.length;
        const primary = Math.max(-1, Math.min(1, genOutL[i] * preampGain));
        delayQueue[writePos] += primary;
        if (args?.echoFeedbackMode) {
          const echoPos = (frameCursor + i + delaySamples + Math.round(sr * 0.045)) % delayQueue.length;
          delayQueue[echoPos] += Math.max(-1, Math.min(1, genOutL[i] * preampGain * 0.96));
        }
      }
      frameCursor += block;
    }, 1);
  };
  startPump();

  const makeAudioContext = (hint: AudioContextLatencyCategory = 'balanced') =>
    ({
      state: 'running' as AudioContextState,
      sampleRate: sr,
      baseLatency: 0.01,
      outputLatency: 0.04,
      get currentTime() {
        return frameCursor / sr;
      },
      destination: {} as AudioDestinationNode,
      audioWorklet: {
        addModule: vi.fn(async () => {}),
      },
      resume: vi.fn(async () => {}),
      close: vi.fn(async () => {}),
      createMediaStreamSource: vi.fn(() => ({
        channelCountMode: 'max',
        channelInterpretation: 'discrete',
        connect: vi.fn(),
        disconnect: vi.fn(),
      })),
      createGain: vi.fn(() => ({
        gain: { value: 1 },
        connect: vi.fn(),
        disconnect: vi.fn(),
      })),
      _hint: hint,
    }) as unknown as AudioContext;

  const primaryCtx = makeAudioContext('balanced');
  let activeCtx = primaryCtx;
  let currentProfile: PerformanceProfileId = args?.pendingRebuildOnStart ? 'low-latency' : 'balanced';
  let appliedHint: AudioContextLatencyCategory = 'balanced';
  let reconstructCount = 0;

  const sharedManager = new SharedMediaStreamManager();
  const engineStreamMock =
    args?.registerEngineStream === false
      ? null
      : createMockMediaStream({
          streamId: 'engine-audiobox-stream-1',
          trackId: 'engine-audiobox-track-1',
          deviceId: args?.engineStreamDeviceId ?? 'audiobox-go-in',
          label: 'PreSonus AudioBox GO',
          channelCount: args?.engineStreamChannels ?? 2,
          sampleRate: args?.engineStreamSampleRate ?? sr,
          echoCancellation: args?.engineEchoCancellation ?? false,
          readyState: args?.engineStreamDead ? 'ended' : 'live',
        });

  if (engineStreamMock) {
    sharedManager.registerStream({
      stream: engineStreamMock.stream,
      deviceId: args?.engineStreamDeviceId ?? 'audiobox-go-in',
      aliasDeviceIds: ['default'],
      ownerConsumerId: 'audio-engine:device:audiobox-go-in',
      ownerRole: 'audio-engine',
      permitsOwnerClose: false,
      channelCount: args?.engineStreamChannels ?? 2,
      sampleRate: args?.engineStreamSampleRate ?? sr,
    });
  }

  if (args?.orphanTesterStream) {
    const orphanMock = createMockMediaStream({
      streamId: 'orphan-tester-stream-99',
      trackId: 'orphan-track-99',
      deviceId: 'audiobox-go-in',
      label: 'PreSonus AudioBox GO',
      sampleRate: sr,
    });
    sharedManager.registerStream({
      stream: orphanMock.stream,
      deviceId: 'audiobox-go-in',
      ownerConsumerId: 'loopback-tester:stale:99',
      ownerRole: 'loopback-tester',
      permitsOwnerClose: true,
      sampleRate: sr,
    });
  }

  const extraEngineIds: string[] = [];

  const getUserMediaMock = vi.fn(async () => {
    const created = createMockMediaStream({
      streamId: 'diag-indep-stream-1',
      trackId: 'diag-indep-track-1',
      deviceId: 'audiobox-go-in',
      label: 'PreSonus AudioBox GO',
      channelCount: 2,
      sampleRate: sr,
      echoCancellation: false,
    });
    return created.stream;
  });

  const createWorkletNode = (
    _ctx: AudioContext,
    name: string
  ): AudioWorkletNode => {
    workletCallCount += 1;
    if (name === 'case-loopback-generator-processor') {
      let portOnMessage: ((ev: MessageEvent<LoopbackGeneratorOutboundMessage>) => void) | null =
        null;
      const core = new LoopbackGeneratorProcessorCore(sr, (msg) => {
        portOnMessage?.({ data: msg } as MessageEvent<LoopbackGeneratorOutboundMessage>);
      });
      const rec = { core, disposed: false };
      genCores.push(rec);
      return {
        port: {
          postMessage: (msg: LoopbackGeneratorInboundMessage) => {
            if (msg.type === 'dispose') rec.disposed = true;
            core.handleMessage(msg);
          },
          set onmessage(
            fn: ((ev: MessageEvent<LoopbackGeneratorOutboundMessage>) => void) | null
          ) {
            portOnMessage = fn;
          },
        },
        connect: vi.fn(),
        disconnect: vi.fn(() => {
          rec.disposed = true;
        }),
      } as unknown as AudioWorkletNode;
    }

    let portOnMessage: ((ev: MessageEvent<LoopbackCaptureOutboundMessage>) => void) | null = null;
    const core = new LoopbackCaptureProcessorCore(sr, (msg) => {
      if (args?.dropStreamOnRound && msg.type === 'trialCaptured') {
        roundCompletedTrigger += 1;
        if (roundCompletedTrigger >= args.dropStreamOnRound * 5) {
          engineStreamMock?.forceEndTrack();
        }
      }
      portOnMessage?.({ data: msg } as MessageEvent<LoopbackCaptureOutboundMessage>);
    });
    const rec = { core, disposed: false };
    capCores.push(rec);
    return {
      port: {
        postMessage: (msg: LoopbackCaptureInboundMessage) => {
          if (msg.type === 'dispose') rec.disposed = true;
          core.handleMessage(msg);
        },
        set onmessage(
          fn: ((ev: MessageEvent<LoopbackCaptureOutboundMessage>) => void) | null
        ) {
          portOnMessage = fn;
        },
      },
      connect: vi.fn(),
      disconnect: vi.fn(() => {
        rec.disposed = true;
      }),
    } as unknown as AudioWorkletNode;
  };

  const controller: HardwareValidationController = {
    getDiagnostics: (): ConnectionDiagnosticsSnapshot => {
      const reqHint = resolvePerformanceProfile(currentProfile).audioContextLatencyHint;
      const pending = appliedHint !== reqHint;
      return {
        machineId: 'tascam-246',
        machineName: 'Tascam 246',
        overallStatus: 'green',
        category: 'none',
        summaryText: 'OK',
        actionHint: 'None',
        environment: {
          secureContext: true,
          permissionsPolicyAllowed: true,
          mediaDevicesAvailable: true,
          permissionState: 'granted',
        },
        audioEngine: {
          backend: 'audioworklet',
          contextState: activeCtx.state,
          transportState: args?.transportState ?? 'STOP',
          auxLoopbackActive: args?.auxLoopbackActive ?? false,
          selectedOutputDeviceId: 'audiobox-go-out',
          outputSinkApplied: true,
          outputSinkWarning: null,
          deviceSampleRate: sr,
          projectSampleRate: sr,
          srcActive: false,
          sampleRateMismatchWarning: null,
          pcmBitDepth: 24,
          error: null,
          status: 'green',
          performanceProfile: currentProfile,
          performanceInstrumentationEnabled: false,
          performanceStats: null,
          latencyBreakdown: {
            inputLatencyMs: 10,
            outputLatencyMs: 40,
            internalBlockSize: 128,
            internalBlockMs: (128 / sr) * 1000,
            pdcLatencySamples: 0,
            pdcLatencyMs: 0,
            limiterLookaheadSamples: 0,
            limiterLookaheadMs: 0,
            srcLatencySamples: 0,
            srcLatencyMs: 0,
            totalEstimatedMs: 50,
            bufferProfileDecoupledFromSampleRate: true,
            isNativeSampleRate: true,
            audioContextAvailable: true,
            deviceSampleRate: sr,
            sessionSampleRate: sr,
            backend: 'audioworklet',
            extraBackendBlockMs: 0,
            baseLatencyMs: 10,
            baseLatencyKnown: true,
            hardwareOutputLatencyMs: 40,
            reportedOutputLatencyMs: 40,
            outputLatencySource: 'outputLatency',
            timestampOutputLatencyMs: null,
            reportedCaptureLatencyMs: 10,
            reportedCaptureLatencyKnown: true,
            srcInputLatencyMs: 0,
            srcOutputLatencyMs: 0,
            calibrationOffsetMs: 0,
            residualIoOffsetMs: 0,
            manualTrimMs: 0,
            calibrationMethod: 'none',
            calibratedDeviceId: 'audiobox-go-in',
            hasPhysicalLoopbackMeasurement: false,
            physicalLoopbackMeasurementValid: false,
            latencyMeasurementStatus: 'estimated-api',
            hardwareIoLatencyFullyReported: true,
            measuredRoundTripMs: null,
            measuredAtSampleRate: null,
            measuredOutputDeviceId: null,
            measuredAtIso: null,
            sampleRateChangedSinceMeasurement: false,
            outputDeviceChangedSinceMeasurement: false,
            activeMonitorPlaybackDelaySamples: 0,
            activeMonitorPlaybackDelayMs: 0,
            appliedRecordCompensationMs: 50,
            appliedRecordCompensationSamples: 2400,
            monitoringOneWayMs: 50,
            perInputLatencyMs: [],
            perInputReportedKnown: [],
            perInputAlignmentDelaySamples: [],
            perInputSlotDiagnostics: [],
            requestedLatencyHint: reqHint,
            appliedLatencyHint: appliedHint,
            latencyHintRebuildPending: pending,
          },
        },
        detectedInputs: args?.missingAudioBoxGo
          ? [
              {
                deviceId: 'built-in-mic',
                label: 'Built-in Microphone',
                groupId: 'grp-0',
                channelCount: 2,
                connected: true,
                isVirtual: false,
              },
            ]
          : [
              {
                deviceId: 'audiobox-go-in',
                label: 'PreSonus AudioBox GO',
                groupId: 'grp-1',
                channelCount: 2,
                connected: true,
                isVirtual: false,
                profileName: 'PreSonus AudioBox GO (2×2)',
                confidence: 'high',
              },
            ],
        detectedOutputs: [
          {
            deviceId: 'audiobox-go-out',
            label: 'Speakers (PreSonus AudioBox GO)',
          },
        ],
        hasEnumeratedDevices: true,
        micConnected: !args?.missingAudioBoxGo,
        availablePhysicalInputs: 2,
        lastError: null,
        channels: [
          {
            channelIndex: 0,
            channelNumber: 1,
            inputSelect: 'mic-line',
            assignedDeviceId: 'audiobox-go-in',
            assignedDeviceLabel: 'PreSonus AudioBox GO',
            assignedInputChannel: 1,
            assignedInputLabel: '1 Mic/Line',
            availableDeviceChannels: 2,
            streamConnected: true,
            signalVerified: false,
            liveSignalPeak: 0,
            recArmed: false,
            armedTracks: [],
            monitorEnabled: Boolean(args?.monitorEnabled),
            monitorSource: 'input',
            monitorLevel: 0,
            status: 'green',
            statusText: 'OK',
          },
        ],
        outputs: {
          masterFader: 0.75,
          phonesLevel: 0.5,
          auxReturnGain: 0,
          monitoringMode: 'remix',
          lineOutStatus: 'green',
          lineOutNote: 'OK',
          phonesStatus: 'green',
          phonesNote: 'OK',
          mixdownWavStatus: 'green',
          mixdownWavNote: 'OK',
        },
      };
    },
    getMainAudioContext: () => activeCtx,
    checkSafety: () => {
      const reasons: string[] = [];
      const ts = args?.transportState ?? 'STOP';
      if (ts !== 'STOP') reasons.push(`Transporte en ${ts}`);
      if (args?.monitorEnabled) reasons.push('MON ON activo en CH 1');
      if (args?.auxLoopbackActive) reasons.push('AUX loopback activo');
      return {
        safe: reasons.length === 0,
        reasons,
        transportState: ts,
        activeMonitorChannels: args?.monitorEnabled ? [1] : [],
        recordingActive: ts === 'RECORD',
        playbackActive: ts === 'PLAY',
        auxLoopbackActive: Boolean(args?.auxLoopbackActive),
      };
    },
    getControlledReinitStatus: () => {
      const reqHint = resolvePerformanceProfile(currentProfile).audioContextLatencyHint;
      const effApplied = args?.dishonestLatencyHint ? reqHint : appliedHint;
      return {
        requestedProfile: currentProfile,
        requestedLatencyHint: reqHint,
        appliedLatencyHint: effApplied,
        requiresControlledReinit: effApplied !== reqHint,
        reason: effApplied !== reqHint ? 'Requiere reinicialización controlada en STOP' : null,
      };
    },
    setPerformanceProfile: async (profile) => {
      currentProfile = profile;
      if (args?.buggyRebuildCtxInProfileChange && profile === 'low-latency') {
        reconstructCount += 1;
        activeCtx = makeAudioContext('interactive');
        appliedHint = 'interactive';
      }
      if (args?.buggyOpenNewStreamInProfileChange && profile === 'low-latency') {
        extraEngineIds.push(`unexpected-stream-${extraEngineIds.length + 1}`);
      }
    },
    getPerformanceProfile: () => currentProfile,
    getSharedMediaStreamManager: () => sharedManager,
    inspectSharedStreamCompatibility: (params) =>
      sharedManager.inspectCompatibility({
        ...params,
        ownerRoleFilter: 'audio-engine',
      }),
    acquireSharedInputStream: (params) =>
      sharedManager.acquireLease({
        ...params,
        ownerRoleFilter: 'audio-engine',
      }),
    getEngineOpenStreamIds: () => {
      const liveIds = sharedManager
        .listManagedStreams()
        .filter((m) => m.ownerRole === 'audio-engine' && m.active)
        .map((m) => m.streamId);
      return [...liveIds, ...extraEngineIds];
    },
    getReconstructCount: () => reconstructCount,
  };

  return {
    controller,
    sharedManager,
    primaryCtx,
    engineStreamMock,
    getUserMediaMock,
    createWorkletNode,
    getWorkletCallCount: () => workletCallCount,
    cleanup: () => {
      if (pumpTimer) {
        clearInterval(pumpTimer);
        pumpTimer = null;
      }
    },
  };
}

describe('Intervención 07 — HardwareStabilityValidator (PreSonus AudioBox GO)', () => {
  let activeCleanup: (() => void) | null = null;

  afterEach(() => {
    activeCleanup?.();
    activeCleanup = null;
  });

  it('ejecuta flujo completo (Preparación -> Calibración -> Prueba A -> Prueba B -> Prueba C -> Integridad -> Informe) compartiendo stream sin llamar getUserMedia', async () => {
    const h = createAudioBoxValidatorHarness({
      sampleRate: 48000,
      latencyMs: 18.5,
      preampGain: 1.2,
    });
    activeCleanup = h.cleanup;

    const phasesSeen = new Set<string>();
    const validator = new HardwareStabilityValidator();
    const outcome = await validator.run(h.controller, {
      inputDeviceId: 'audiobox-go-in',
      inputChannelIndex: 0,
      interRoundPauseMs: 5,
      stabilizationWindowMs: 25,
      trialsPerRound: 3,
      roundCount: 3,
      interTrialPauseMs: 2,
      probeDurationMs: 22,
      captureWindowMs: 220,
      testerFactory: () => new PhysicalLoopbackLatencyTester(),
      createWorkletNode: h.createWorkletNode,
      mediaDevices: { getUserMedia: h.getUserMediaMock },
      onProgress: (p: HardwareValidationProgress) => {
        phasesSeen.add(p.phase);
      },
    });

    expect(outcome.kind).toBe('report');
    if (outcome.kind !== 'report') return;
    const report = outcome.report;

    // 1) Zero getUserMedia calls when AudioEngine stream is shared cleanly
    expect(h.getUserMediaMock).not.toHaveBeenCalled();
    expect(report.acquisitionModeUsed).toBe('shared-engine-stream');
    expect(report.executionStatus).toBe('COMPLETADO');
    expect(report.conclusion.overallStatus).toBe('APROBADO');
    expect(report.conclusion.latencyReductionClaimed).toBe(false);

    // 2) All 14 preparation checks passed
    expect(report.preparation.checks).toHaveLength(14);
    expect(report.preparation.passed).toBe(true);

    // 3) Safety & calibration verified
    expect(report.calibration?.passed).toBe(true);
    expect(report.calibration?.routeVerified).toBe(true);

    // 4) Prueba A & C ran 3 rounds preserving exact same AudioContext, MediaStream & Nodes
    expect(report.reuseTest?.completed).toBe(true);
    expect(report.reuseTest?.validRounds).toBe(3);
    expect(report.reuseTest?.sameAudioContextAcrossRounds).toBe(true);
    expect(report.reuseTest?.sameStreamAcrossRounds).toBe(true);
    expect(report.reuseTest?.sameNodesAcrossRounds).toBe(true);
    expect(report.reuseTest?.rounds[0].streamConsumerCountAtCapture).toBe(2);

    // Generator + capture nodes created ONLY ONCE (2 AudioWorkletNodes total across entire run!)
    expect(h.getWorkletCallCount()).toBe(2);

    expect(report.postTest.summary?.completed).toBe(true);
    expect(report.postTest.summary?.validRounds).toBe(3);
    expect(report.postTest.comparisonVsA?.sameAudioContextAcrossAAndC).toBe(true);
    expect(report.postTest.comparisonVsA?.sameStreamAcrossAAndC).toBe(true);
    expect(report.postTest.comparisonVsA?.sameNodesAcrossAAndC).toBe(true);
    expect(report.postTest.comparisonVsA?.sameProfileEffectivelyRunning).toBe(true);

    // 5) Prueba B verified profile toggles WITHOUT AudioContext rebuilds or new streams
    expect(report.persistenceTest?.passed).toBe(true);
    expect(report.persistenceTest?.zeroAudioContextRebuilds).toBe(true);
    expect(report.persistenceTest?.zeroNewStreamsOpened).toBe(true);
    expect(report.persistenceTest?.honestLatencyHintPolicyVerified).toBe(true);
    expect(report.persistenceTest?.restoredOriginalProfile).toBe(true);

    // 6) Post-validation integrity verified clean lease release & intact engine
    expect(report.integrity?.passed).toBe(true);
    expect(report.integrity?.testerConsumersRemaining).toBe(0);
    expect(report.integrity?.orphanStreamIdsAfter).toEqual([]);
    expect(h.sharedManager.getConsumerCount('engine-audiobox-stream-1')).toBe(1);
    expect(h.engineStreamMock?.getStopCalls()).toBe(0);

    // 7) Readable summary formatting & raw trial retention check
    const summary = formatHardwareValidationSummary(report);
    expect(summary).toContain('APROBADO');
    expect(summary).toContain('A1:');
    expect(summary).toContain('C3:');
    expect(report.reuseTest?.rounds[0].report.measurement?.trials.length).toBe(3);
    expect(phasesSeen.has('safety-calibration')).toBe(true);
    expect(phasesSeen.has('test-a-reuse')).toBe(true);
    expect(phasesSeen.has('test-b-persistence')).toBe(true);
    expect(phasesSeen.has('test-c-post')).toBe(true);
    expect(phasesSeen.has('integrity-check')).toBe(true);
  });

  it('condición obligatoria: no inicia captura independiente automáticamente cuando el stream de AudioEngine no es compartible y permite continuar tras autorización explícita', async () => {
    const h = createAudioBoxValidatorHarness({
      registerEngineStream: false,
    });
    activeCleanup = h.cleanup;

    const validator = new HardwareStabilityValidator();
    const firstOutcome = await validator.run(h.controller, {
      inputDeviceId: 'audiobox-go-in',
      allowIndependentStream: false,
      createWorkletNode: h.createWorkletNode,
      mediaDevices: { getUserMedia: h.getUserMediaMock },
    });

    // Must stop cleanly with consent-required and NEVER call getUserMedia automatically
    expect(firstOutcome.kind).toBe('consent-required');
    expect(h.getUserMediaMock).not.toHaveBeenCalled();

    // After explicit user consent, it executes cleanly and discloses independent fallback honestly
    const secondOutcome = await validator.run(h.controller, {
      inputDeviceId: 'audiobox-go-in',
      allowIndependentStream: true,
      interRoundPauseMs: 5,
      stabilizationWindowMs: 25,
      trialsPerRound: 3,
      roundCount: 2,
      interTrialPauseMs: 2,
      probeDurationMs: 22,
      captureWindowMs: 220,
      createWorkletNode: h.createWorkletNode,
      mediaDevices: { getUserMedia: h.getUserMediaMock },
    });

    expect(secondOutcome.kind).toBe('report');
    if (secondOutcome.kind !== 'report') return;
    expect(h.getUserMediaMock).toHaveBeenCalledTimes(1);
    expect(secondOutcome.report.acquisitionModeUsed).toBe('independent-diagnostic-stream');
    expect(secondOutcome.report.independentStreamAuthorizedByUser).toBe(true);
    // Honest conclusion: cannot certify engine stream sharing when engine stream wasn't active -> NO VERIFICABLE
    const streamReq = secondOutcome.report.conclusion.requirements.find(
      (r) => r.id === 'shared-engine-stream-no-duplication'
    );
    expect(streamReq?.verdict).toBe('NO VERIFICABLE');
    expect(secondOutcome.report.integrity?.testerConsumersRemaining).toBe(0);
    expect(secondOutcome.report.integrity?.orphanStreamIdsAfter).toEqual([]);
  });

  it('detecta streams incompatibles y bloqueos de seguridad en preparación (canales, echoCancellation, rate mismatch, huérfanos, sin AudioBox GO, MON ON)', async () => {
    // 1. Insufficient channels -> asks consent because engine stream isn't compatible
    const hCh = createAudioBoxValidatorHarness({ engineStreamChannels: 1 });
    activeCleanup = hCh.cleanup;
    const v1 = new HardwareStabilityValidator();
    const outCh = await v1.run(hCh.controller, {
      inputDeviceId: 'audiobox-go-in',
      inputChannelIndex: 1, // EF2 requires >= 2 ch
    });
    expect(outCh.kind).toBe('consent-required');
    if (outCh.kind === 'consent-required') {
      expect(outCh.incompatibilityReason).toBe('insufficient-channels');
    }
    hCh.cleanup();

    // 2. echoCancellation enabled on engine stream -> rejected as incompatible
    const hEc = createAudioBoxValidatorHarness({ engineEchoCancellation: true });
    const outEc = await new HardwareStabilityValidator().run(hEc.controller, {
      inputDeviceId: 'audiobox-go-in',
    });
    expect(outEc.kind).toBe('consent-required');
    if (outEc.kind === 'consent-required') {
      expect(outEc.incompatibilityReason).toBe('constraints-incompatible');
    }
    hEc.cleanup();

    // 3. Orphan tester stream present before run -> blocked in preparation
    const hOrphan = createAudioBoxValidatorHarness({ orphanTesterStream: true });
    const outOrphan = await new HardwareStabilityValidator().run(hOrphan.controller, {
      inputDeviceId: 'audiobox-go-in',
    });
    expect(outOrphan.kind).toBe('report');
    if (outOrphan.kind === 'report') {
      expect(outOrphan.report.executionStatus).toBe('FALLIDO');
      const chk = outOrphan.report.preparation.checks.find((c) => c.id === 'no-orphan-resources');
      expect(chk?.passed).toBe(false);
    }
    hOrphan.cleanup();

    // 4. AudioBox GO missing + MON ON + pending rebuild -> blocked in preparation
    const hBlocked = createAudioBoxValidatorHarness({
      missingAudioBoxGo: true,
      monitorEnabled: true,
      pendingRebuildOnStart: true,
    });
    const outBlocked = await new HardwareStabilityValidator().run(hBlocked.controller, {
      inputDeviceId: 'built-in-mic',
      requireAudioBoxGo: true,
    });
    expect(outBlocked.kind).toBe('report');
    if (outBlocked.kind === 'report') {
      expect(outBlocked.report.executionStatus).toBe('FALLIDO');
      expect(
        outBlocked.report.preparation.checks.find((c) => c.id === 'audiobox-go-available')?.passed
      ).toBe(false);
      expect(
        outBlocked.report.preparation.checks.find((c) => c.id === 'monitors-off')?.passed
      ).toBe(false);
      expect(
        outBlocked.report.preparation.checks.find((c) => c.id === 'no-pending-rebuild')?.passed
      ).toBe(false);
    }
    hBlocked.cleanup();
  });

  it('atenúa ganancia automáticamente ante clipping moderado en calibración y aborta si el clipping persiste al mínimo o hay realimentación', async () => {
    // 1. High preamp (8.2 -> clips at 0.12 because 0.12*8.2=0.984, succeeds after step-down to 0.066 -> peak ~0.54)
    const hAttenuate = createAudioBoxValidatorHarness({
      sampleRate: 48000,
      preampGain: 8.2,
    });
    activeCleanup = hAttenuate.cleanup;
    const resAtt = await new HardwareStabilityValidator().run(hAttenuate.controller, {
      inputDeviceId: 'audiobox-go-in',
      initialProbeGain: 0.12,
      interRoundPauseMs: 2,
      stabilizationWindowMs: 20,
      trialsPerRound: 3,
      roundCount: 2,
      interTrialPauseMs: 2,
      probeDurationMs: 22,
      captureWindowMs: 220,
      createWorkletNode: hAttenuate.createWorkletNode,
      mediaDevices: { getUserMedia: hAttenuate.getUserMediaMock },
    });
    expect(resAtt.kind).toBe('report');
    if (resAtt.kind === 'report') {
      expect(resAtt.report.calibration?.passed).toBe(true);
      expect(resAtt.report.calibration?.clippingDetected).toBe(true);
      expect(resAtt.report.calibration?.calibratedGain).toBeLessThan(0.12);
      expect(resAtt.report.calibration?.calibratedGain).toBeGreaterThanOrEqual(0.06);
      expect(resAtt.report.conclusion.overallStatus).toBe('APROBADO');
    }
    hAttenuate.cleanup();

    // 2. Extreme preamp (25.0 -> clips even at minimum 0.06 -> clean abort)
    const hClipAbort = createAudioBoxValidatorHarness({
      sampleRate: 48000,
      preampGain: 25.0,
    });
    const resClipAbort = await new HardwareStabilityValidator().run(hClipAbort.controller, {
      inputDeviceId: 'audiobox-go-in',
      initialProbeGain: 0.12,
      stabilizationWindowMs: 20,
      probeDurationMs: 22,
      captureWindowMs: 220,
      createWorkletNode: hClipAbort.createWorkletNode,
      mediaDevices: { getUserMedia: hClipAbort.getUserMediaMock },
    });
    expect(resClipAbort.kind).toBe('report');
    if (resClipAbort.kind === 'report') {
      expect(resClipAbort.report.executionStatus).toBe('FALLIDO');
      expect(resClipAbort.report.calibration?.passed).toBe(false);
      expect(resClipAbort.report.calibration?.clippingDetected).toBe(true);
      expect(resClipAbort.report.integrity?.passed).toBe(true);
      expect(resClipAbort.report.integrity?.testerConsumersRemaining).toBe(0);
    }
    hClipAbort.cleanup();

    // 3. Feedback / secondary echo peak -> immediate abort during calibration
    const hFeedback = createAudioBoxValidatorHarness({
      sampleRate: 48000,
      preampGain: 1.2,
      echoFeedbackMode: true,
    });
    const resFeedback = await new HardwareStabilityValidator().run(hFeedback.controller, {
      inputDeviceId: 'audiobox-go-in',
      initialProbeGain: 0.12,
      stabilizationWindowMs: 20,
      probeDurationMs: 22,
      captureWindowMs: 220,
      createWorkletNode: hFeedback.createWorkletNode,
      mediaDevices: { getUserMedia: hFeedback.getUserMediaMock },
    });
    expect(resFeedback.kind).toBe('report');
    if (resFeedback.kind === 'report') {
      expect(resFeedback.report.executionStatus).toBe('FALLIDO');
      expect(resFeedback.report.calibration?.passed).toBe(false);
      expect(resFeedback.report.calibration?.feedbackRiskDetected).toBe(true);
      expect(resFeedback.report.integrity?.testerConsumersRemaining).toBe(0);
    }
    hFeedback.cleanup();
  });

  it('detecta reconstrucción inesperada del AudioContext y creación de streams en Prueba B marcando FALLIDO', async () => {
    const hBuggy = createAudioBoxValidatorHarness({
      buggyRebuildCtxInProfileChange: true,
      buggyOpenNewStreamInProfileChange: true,
      dishonestLatencyHint: true,
    });
    activeCleanup = hBuggy.cleanup;

    const out = await new HardwareStabilityValidator().run(hBuggy.controller, {
      inputDeviceId: 'audiobox-go-in',
      interRoundPauseMs: 2,
      stabilizationWindowMs: 20,
      trialsPerRound: 3,
      roundCount: 2,
      interTrialPauseMs: 2,
      probeDurationMs: 22,
      captureWindowMs: 220,
      createWorkletNode: hBuggy.createWorkletNode,
      mediaDevices: { getUserMedia: hBuggy.getUserMediaMock },
    });

    expect(out.kind).toBe('report');
    if (out.kind !== 'report') return;
    expect(out.report.persistenceTest?.passed).toBe(false);
    expect(out.report.persistenceTest?.zeroAudioContextRebuilds).toBe(false);
    expect(out.report.persistenceTest?.zeroNewStreamsOpened).toBe(false);
    expect(out.report.persistenceTest?.honestLatencyHintPolicyVerified).toBe(false);
    expect(out.report.conclusion.overallStatus).toBe('FALLIDO');
    expect(
      out.report.conclusion.requirements.find((r) => r.id === 'no-rebuild-on-profile-change')
        ?.verdict
    ).toBe('FALLIDO');
    expect(out.report.integrity?.testerConsumersRemaining).toBe(0);
  });

  it('permite cancelación segura en pausa entre rondas liberando leases/nodos y preservando contexto y stream del motor', async () => {
    const h = createAudioBoxValidatorHarness();
    activeCleanup = h.cleanup;

    const validator = new HardwareStabilityValidator();
    let aborted = false;

    const out = await validator.run(h.controller, {
      inputDeviceId: 'audiobox-go-in',
      interRoundPauseMs: 400,
      stabilizationWindowMs: 20,
      trialsPerRound: 3,
      roundCount: 3,
      interTrialPauseMs: 2,
      probeDurationMs: 22,
      captureWindowMs: 220,
      createWorkletNode: h.createWorkletNode,
      mediaDevices: { getUserMedia: h.getUserMediaMock },
      onProgress: (p) => {
        if (!aborted && p.phase === 'test-a-reuse' && p.roundIndex === 1 && p.trialIndex === 3) {
          aborted = true;
          setTimeout(() => validator.abort('Cancelado en prueba'), 10);
        }
      },
    });

    expect(out.kind).toBe('report');
    if (out.kind !== 'report') return;
    expect(out.report.executionStatus).toBe('ABORTADO');
    expect(out.report.conclusion.overallStatus).toBe('NO VERIFICABLE');
    expect(h.sharedManager.getConsumerCount('engine-audiobox-stream-1')).toBe(1);
    expect(h.engineStreamMock?.getStopCalls()).toBe(0);
    expect(h.controller.getPerformanceProfile()).toBe('balanced');
    expect(out.report.integrity?.passed).toBe(true);
  });

  it('detecta caída de stream a mitad de ejecución y falla con recuperación limpia', async () => {
    const h = createAudioBoxValidatorHarness({
      dropStreamOnRound: 2,
    });
    activeCleanup = h.cleanup;

    const out = await new HardwareStabilityValidator().run(h.controller, {
      inputDeviceId: 'audiobox-go-in',
      interRoundPauseMs: 2,
      stabilizationWindowMs: 20,
      trialsPerRound: 3,
      roundCount: 3,
      interTrialPauseMs: 2,
      probeDurationMs: 22,
      captureWindowMs: 220,
      createWorkletNode: h.createWorkletNode,
      mediaDevices: { getUserMedia: h.getUserMediaMock },
    });

    expect(out.kind).toBe('report');
    if (out.kind !== 'report') return;
    expect(out.report.executionStatus).toBe('FALLIDO');
    expect(out.report.conclusion.overallStatus).toBe('FALLIDO');
    expect(
      out.report.reuseTest?.streamDroppedDuringPhase || out.report.postTest.summary?.streamDroppedDuringPhase
    ).toBe(true);
    expect(out.report.integrity?.testerConsumersRemaining).toBe(0);
  });
});
