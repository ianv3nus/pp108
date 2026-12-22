import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AudioEngine,
  type ConnectionDiagnosticsSnapshot,
  type MediaDevicesLike,
} from '../../engine/AudioEngine';
import {
  inspectAudioBackendArchitecture,
  WEB_AUDIO_PARAMETER_LIMITATIONS,
  type CaseNativeAudioBridgeGlobal,
} from '../../audio/AudioBackendManager';
import type {
  ControlledProfileComparisonReport,
  ControlledProfileTrialRecord,
} from '../../audio/ControlledProfileComparison';
import {
  evaluateIntervention20Validation,
  INTERVENTION_20_TARGET_MAX_RTL_MS,
} from '../../audio/Intervention20Validator';

function createHarnessAudioContextFactory() {
  const createdContexts: AudioContext[] = [];
  let seq = 0;

  const createAudioContext = (opts?: AudioContextOptions): AudioContext => {
    const id = seq++;
    let state: AudioContextState = 'running';
    const ctx = {
      sampleRate: opts?.sampleRate ?? 48000,
      get state() {
        return state;
      },
      currentTime: 0.25,
      baseLatency: opts?.latencyHint === 'interactive' ? 0.00267 : 0.01,
      outputLatency: opts?.latencyHint === 'interactive' ? 0.006 : 0.04,
      destination: { connect: vi.fn(), disconnect: vi.fn() },
      audioWorklet: {
        addModule: vi.fn(async () => undefined),
      },
      resume: vi.fn(async () => {
        state = 'running';
      }),
      close: vi.fn(async () => {
        state = 'closed';
      }),
      setSinkId: vi.fn(async () => undefined),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      createChannelMerger: vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn() })),
      createChannelSplitter: vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn() })),
      createMediaStreamSource: vi.fn(() => ({
        channelCount: 2,
        connect: vi.fn(),
        disconnect: vi.fn(),
      })),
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
      createScriptProcessor: vi.fn(() => ({
        onaudioprocess: null,
        connect: vi.fn(),
        disconnect: vi.fn(),
      })),
      _testId: id,
    } as unknown as AudioContext;
    createdContexts.push(ctx);
    return ctx;
  };

  const createWorkletNode = (): AudioWorkletNode =>
    ({
      connect: vi.fn(),
      disconnect: vi.fn(),
      onprocessorerror: null,
      port: {
        onmessage: null,
        postMessage: vi.fn(),
      },
    }) as unknown as AudioWorkletNode;

  return { createdContexts, createAudioContext, createWorkletNode };
}

function buildMockComparisonReport(params: {
  balancedRtls: number[];
  lowLatencyRtls: number[];
  clipping?: boolean;
  dropoutsInLow?: number;
  deviceLabel?: string;
}): ControlledProfileComparisonReport {
  const makeTrials = (
    profile: 'balanced' | 'low-latency',
    rtls: number[],
    blockId: string,
    invalidCount = 0
  ): ControlledProfileTrialRecord[] =>
    rtls.map((rtl, idx) => {
      const valid = idx >= invalidCount;
      return {
        trialId: `${blockId}-t${idx + 1}`,
        cycleIndex: 1,
        blockId,
        trialIndex: idx + 1,
        timestampIso: new Date().toISOString(),
        audioContextLogicalId: profile === 'balanced' ? 'main-ctx-#1' : 'main-ctx-#2',
        streamId: 'stream-audiobox-go',
        requestedProfile: profile,
        latencyHintPassedToConstructor: profile === 'balanced' ? 'balanced' : 'interactive',
        appliedLatencyHint: profile === 'balanced' ? 'balanced' : 'interactive',
        usedConstructorFallbackWithoutOptions: false,
        baseLatencyMs: profile === 'balanced' ? 10 : 2.67,
        outputLatencyMs: profile === 'balanced' ? 40 : 10,
        outputLatencySource: 'outputLatency',
        contextSampleRate: 48000,
        trackSampleRate: 48000,
        correlation: valid ? 0.97 : 0.1,
        integerLagSamples: Math.round((rtl / 1000) * 48000),
        fractionalLagSamples: (rtl / 1000) * 48000,
        fractionalLagSamplesFixed6: ((rtl / 1000) * 48000).toFixed(6),
        peakPosition: {
          integerLagSamples: Math.round((rtl / 1000) * 48000),
          fractionalLagSamples: (rtl / 1000) * 48000,
        },
        roundTripSamples: (rtl / 1000) * 48000,
        roundTripMs: rtl,
        emitStartFrame: 48000 + idx * 12000,
        capturePeak: params.clipping ? 0.995 : 0.42,
        captureTruePeak: params.clipping ? 0.996 : 0.43,
        captureRms: 0.12,
        valid,
        invalidReason: valid ? null : 'CORRELACION_BAJA',
        invalidDetail: valid ? null : 'Fallo simulado de captura',
        failedGates: params.clipping ? ['clipping'] : valid ? [] : ['correlation'],
      };
    });

  const balTrials = makeTrials('balanced', params.balancedRtls, 'C1-B1');
  const lowTrials = makeTrials(
    'low-latency',
    params.lowLatencyRtls,
    'C1-B2',
    params.dropoutsInLow ?? 0
  );
  const mean = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / arr.length;

  return {
    runId: 'cmp-i20-test',
    experimentMode: 'profile-comparison',
    startedAtIso: new Date().toISOString(),
    completedAtIso: new Date().toISOString(),
    durationMs: 4200,
    abortedByUser: false,
    verdict:
      mean(params.lowLatencyRtls) < mean(params.balancedRtls)
        ? 'LOW_LATENCY_MEJORA'
        : 'INCONCLUSO',
    conclusionHeadline: 'Comparación completada',
    conclusionDetail: 'Detalle de prueba',
    limitationDetected: false,
    limitationReason: null,
    alternativeMethodProposal: null,
    hardwareContext: {
      inputDeviceId: 'audiobox-go-in',
      inputDeviceLabel: params.deviceLabel ?? 'PreSonus AudioBox GO (USB)',
      inputChannelIndex: 0,
      outputDeviceId: 'audiobox-go-out',
      outputDeviceLabel: 'PreSonus AudioBox GO Main Out',
      sampleRateHz: 48000,
      backend: 'audioworklet',
      sharedStreamId: 'stream-audiobox-go',
      sharedStreamAcquisitionMode: 'shared-engine-stream',
      initialProfile: 'balanced',
      restoredProfile: 'balanced',
      totalContextRebuildsExecuted: 2,
      initialAudioContextLogicalId: 'main-ctx-#1',
      finalAudioContextLogicalId: 'main-ctx-#2',
    },
    calibration: {
      succeeded: true,
      attempts: 1,
      selectedOutputGain: 0.25,
      detectedPeak: 0.4,
      detectedCorrelation: 0.98,
      noiseFloorRms: 0.0004,
      failureReason: null,
      calibratedAtIso: new Date().toISOString(),
      calibratedAtPerfMs: 100,
    },
    cycles: [
      {
        cycleIndex: 1,
        orderLabel: 'BALANCED -> LOW LATENCY',
        balancedBlockId: 'C1-B1',
        lowLatencyBlockId: 'C1-B2',
        balancedMeanMs: mean(params.balancedRtls),
        lowLatencyMeanMs: mean(params.lowLatencyRtls),
        diffMs: mean(params.lowLatencyRtls) - mean(params.balancedRtls),
        percentDiff:
          ((mean(params.lowLatencyRtls) - mean(params.balancedRtls)) /
            mean(params.balancedRtls)) *
          100,
        returnBalancedMeanMs: null,
        returnReproducibilityDiffMs: null,
      },
    ],
    blocks: [
      {
        blockId: 'C1-B1',
        cycleIndex: 1,
        blockOrderInCycle: 1,
        profile: 'balanced',
        expectedLatencyHint: 'balanced',
        appliedLatencyHint: 'balanced',
        latencyHintPassedToConstructor: 'balanced',
        audioContextLogicalId: 'main-ctx-#1',
        streamId: 'stream-audiobox-go',
        sampleRate: 48000,
        requestedTrialCount: params.balancedRtls.length,
        validTrialCount: params.balancedRtls.length,
        meanRtlMs: mean(params.balancedRtls),
        medianRtlMs: mean(params.balancedRtls),
        minRtlMs: Math.min(...params.balancedRtls),
        maxRtlMs: Math.max(...params.balancedRtls),
        stdDevMs: 0.2,
        rangeMs: Math.max(...params.balancedRtls) - Math.min(...params.balancedRtls),
        trials: balTrials,
      },
      {
        blockId: 'C1-B2',
        cycleIndex: 1,
        blockOrderInCycle: 2,
        profile: 'low-latency',
        expectedLatencyHint: 'interactive',
        appliedLatencyHint: 'interactive',
        latencyHintPassedToConstructor: 'interactive',
        audioContextLogicalId: 'main-ctx-#2',
        streamId: 'stream-audiobox-go',
        sampleRate: 48000,
        requestedTrialCount: params.lowLatencyRtls.length,
        validTrialCount: params.lowLatencyRtls.length - (params.dropoutsInLow ?? 0),
        meanRtlMs: mean(params.lowLatencyRtls),
        medianRtlMs: mean(params.lowLatencyRtls),
        minRtlMs: Math.min(...params.lowLatencyRtls),
        maxRtlMs: Math.max(...params.lowLatencyRtls),
        stdDevMs: 0.2,
        rangeMs: Math.max(...params.lowLatencyRtls) - Math.min(...params.lowLatencyRtls),
        trials: lowTrials,
      },
    ],
    trials: [...balTrials, ...lowTrials],
    contextRecords: [],
    profileStats: {
      balanced: {
        profile: 'balanced',
        expectedLatencyHint: 'balanced',
        blockCount: 1,
        validTrialCount: params.balancedRtls.length,
        totalTrialCount: params.balancedRtls.length,
        meanMs: mean(params.balancedRtls),
        medianMs: mean(params.balancedRtls),
        minMs: Math.min(...params.balancedRtls),
        maxMs: Math.max(...params.balancedRtls),
        stdDevMs: 0.2,
        rangeMs: Math.max(...params.balancedRtls) - Math.min(...params.balancedRtls),
        blockMeansMs: [mean(params.balancedRtls)],
        baseLatencyValuesMs: [10],
        outputLatencyValuesMs: [40],
      },
      lowLatency: {
        profile: 'low-latency',
        expectedLatencyHint: 'interactive',
        blockCount: 1,
        validTrialCount: params.lowLatencyRtls.length - (params.dropoutsInLow ?? 0),
        totalTrialCount: params.lowLatencyRtls.length,
        meanMs: mean(params.lowLatencyRtls),
        medianMs: mean(params.lowLatencyRtls),
        minMs: Math.min(...params.lowLatencyRtls),
        maxMs: Math.max(...params.lowLatencyRtls),
        stdDevMs: 0.2,
        rangeMs: Math.max(...params.lowLatencyRtls) - Math.min(...params.lowLatencyRtls),
        blockMeansMs: [mean(params.lowLatencyRtls)],
        baseLatencyValuesMs: [2.67],
        outputLatencyValuesMs: [10],
      },
    },
    integrity: {
      checks: [
        { id: 'ctx', label: 'Contexto restaurado', passed: true, detail: 'OK' },
      ],
      passed: true,
      restoredProfile: 'balanced',
    },
  } as unknown as ControlledProfileComparisonReport;
}

describe('Intervención 20 — Optimización de latencia, arquitectura multi-backend y validación física <= 20 ms', () => {
  const enginesToDispose: AudioEngine[] = [];

  afterEach(() => {
    while (enginesToDispose.length > 0) {
      enginesToDispose.pop()?.dispose();
    }
    delete (globalThis as unknown as { __CASE_NATIVE_AUDIO_BRIDGE__?: unknown })
      .__CASE_NATIVE_AUDIO_BRIDGE__;
  });

  it('Tarea 1 & 4: conserva el AudioContext principal sin reconstrucciones inesperadas y protege integridad entre máquinas y perfiles', async () => {
    const harness = createHarnessAudioContextFactory();
    const engine = new AudioEngine(undefined, {
      machineId: 'teac-144',
      sampleRate: 48000,
      createAudioContext: harness.createAudioContext,
      createWorkletNode: harness.createWorkletNode,
      workletModuleUrl: 'mock://worklet-i20.js',
    });
    enginesToDispose.push(engine);

    await engine.ensureAudioContext();
    const initialCtx = engine.getMainAudioContext();
    expect(harness.createdContexts.length).toBe(1);

    // Normal machine switches keep the single principal AudioContext intact
    await engine.selectMachineAsync('tascam-246');
    await engine.selectMachineAsync('fostex-x15');
    await engine.selectMachineAsync('teac-144');
    expect(engine.getMainAudioContext()).toBe(initialCtx);
    expect(harness.createdContexts.length).toBe(1);
    expect(engine.getAudioContextRebuildCount()).toBe(0);

    // Profile switch to LOW LATENCY keeps sampleRate at 48 kHz (srcActive === false) and sound integrity
    await engine.setPerformanceProfile('low-latency');
    const diagPending = engine.getConnectionDiagnostics();
    expect(diagPending.audioEngine.deviceSampleRate).toBe(48000);
    expect(diagPending.audioEngine.projectSampleRate).toBe(48000);
    expect(diagPending.audioEngine.srcActive).toBe(false);
    expect(diagPending.audioEngine.latencyBreakdown.requestedLatencyHint).toBe('interactive');
    expect(harness.createdContexts.length).toBe(1);
  });

  it('Tarea 3: solicita latency: ideal=0 y sampleRate nativo en captura, optimiza con applyConstraints y reporta parámetros reales sin fallar ante rechazo', async () => {
    const harness = createHarnessAudioContextFactory();
    const requestedConstraints: MediaStreamConstraints[] = [];
    const applyConstraintsCalls: MediaTrackConstraints[] = [];
    let currentLatencySec = 0.025;

    const track = {
      id: 'trk-abgo',
      label: 'PreSonus AudioBox GO',
      readyState: 'live',
      stop: vi.fn(),
      getSettings: () => ({
        deviceId: 'audiobox-go-in',
        channelCount: 2,
        sampleRate: 48000,
        latency: currentLatencySec,
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      }),
      getCapabilities: () => ({
        channelCount: { min: 1, max: 2 },
        latency: { min: 0.00267, max: 0.05 },
      }),
      applyConstraints: vi.fn(async (c: MediaTrackConstraints) => {
        applyConstraintsCalls.push(c);
        const ideal = (c as { latency?: { ideal?: number } }).latency?.ideal;
        if (typeof ideal === 'number') {
          currentLatencySec = ideal;
        }
      }),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };

    const mockStream = {
      id: 'stream-abgo',
      getAudioTracks: () => [track],
      getTracks: () => [track],
    } as unknown as MediaStream;

    const mediaDevices: MediaDevicesLike = {
      enumerateDevices: vi.fn(async () => [
        {
          deviceId: 'audiobox-go-in',
          kind: 'audioinput' as MediaDeviceKind,
          label: 'PreSonus AudioBox GO',
          groupId: 'grp-abgo',
        } as MediaDeviceInfo,
      ]),
      getUserMedia: vi.fn(async (c: MediaStreamConstraints) => {
        requestedConstraints.push(c);
        return mockStream;
      }),
    };

    const engine = new AudioEngine(undefined, {
      machineId: 'tascam-246',
      sampleRate: 48000,
      mediaDevices,
      createAudioContext: harness.createAudioContext,
      createWorkletNode: harness.createWorkletNode,
      workletModuleUrl: 'mock://worklet-i20.js',
    });
    enginesToDispose.push(engine);

    await engine.refreshAudioInputDevices();
    await engine.connectAudioInputDevice('audiobox-go-in');

    const firstReqAudio = requestedConstraints[0]?.audio as MediaTrackConstraints & {
      latency?: { ideal?: number };
      sampleRate?: { ideal?: number };
    };
    expect(firstReqAudio.latency).toEqual({ ideal: 0 });
    expect(firstReqAudio.sampleRate).toEqual({ ideal: 48000 });
    expect(applyConstraintsCalls.length).toBeGreaterThanOrEqual(1);

    const diag = engine.getConnectionDiagnostics();
    const applied = diag.audioEngine.captureConstraintsApplied;
    expect(applied).toBeTruthy();
    expect(applied!.requestedLatencySec).toBe(0);
    expect(applied!.postAcquireLatencyConstraintApplied).toBe(true);
    expect(applied!.appliedLatencyMs).toBeCloseTo(2.67, 2);
    expect(applied!.appliedSampleRateHz).toBe(48000);
    expect(applied!.fallbackWithoutLatencyConstraintUsed).toBe(false);
  });

  it('Tarea 3 Arquitectura: documenta limitaciones de Web Audio en Windows WASAPI Shared y conmuta al bridge nativo ASIO cuando está disponible', () => {
    expect(WEB_AUDIO_PARAMETER_LIMITATIONS.length).toBeGreaterThanOrEqual(5);

    const browserOnlySnap = inspectAudioBackendArchitecture({
      runtimeBackend: 'audioworklet',
      sampleRateHz: 48000,
      performanceProfile: 'low-latency',
      requestedLatencyHint: 'interactive',
      appliedLatencyHint: 'interactive',
      captureConstraints: null,
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/134.0.0.0',
      platformStr: 'Win32',
    });
    expect(browserOnlySnap.activeBackend).toBe('web-audioworklet');
    expect(browserOnlySnap.recommendedNativeBackendForPlatform).toBe('native-asio-bridge');
    expect(browserOnlySnap.canControlHardwareBufferSize).toBe(false);
    expect(browserOnlySnap.canBypassOsSharedMixer).toBe(false);
    expect(browserOnlySnap.canGuaranteeUnder20MsRtl).toBe(false);

    const bridge: CaseNativeAudioBridgeGlobal = {
      isConnected: () => true,
      getCapabilities: () => ({
        backend: 'native-asio-bridge',
        driverName: 'PreSonus AudioBox ASIO Driver',
        deviceName: 'PreSonus AudioBox GO',
        sampleRateHz: 48000,
        bufferFrames: 64,
        exclusiveMode: true,
        synchronizedAdcDacCallback: true,
        reportedInputLatencyMs: 2.4,
        reportedOutputLatencyMs: 2.8,
      }),
    };
    (globalThis as unknown as { __CASE_NATIVE_AUDIO_BRIDGE__: CaseNativeAudioBridgeGlobal })
      .__CASE_NATIVE_AUDIO_BRIDGE__ = bridge;

    const nativeSnap = inspectAudioBackendArchitecture({
      runtimeBackend: 'audioworklet',
      sampleRateHz: 48000,
      performanceProfile: 'low-latency',
      requestedLatencyHint: 'interactive',
      appliedLatencyHint: 'interactive',
      captureConstraints: null,
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
      platformStr: 'Win32',
    });
    expect(nativeSnap.activeBackend).toBe('native-asio-bridge');
    expect(nativeSnap.nativeBridgeDetected).toBe(true);
    expect(nativeSnap.canControlHardwareBufferSize).toBe(true);
    expect(nativeSnap.canBypassOsSharedMixer).toBe(true);
    expect(nativeSnap.canGuaranteeUnder20MsRtl).toBe(true);
    expect(nativeSnap.workletRenderQuantumFrames).toBe(64);
  });

  it('Tarea 5 & 6: evalúa estrictamente <= 20 ms promedio Y máximo (rechaza >20 ms, rechaza clipping/drops y solo aprueba con <=20 ms real)', async () => {
    const harness = createHarnessAudioContextFactory();
    const engine = new AudioEngine(undefined, {
      machineId: 'tascam-246',
      sampleRate: 48000,
      createAudioContext: harness.createAudioContext,
      createWorkletNode: harness.createWorkletNode,
      workletModuleUrl: 'mock://worklet-i20.js',
    });
    enginesToDispose.push(engine);
    await engine.ensureAudioContext();
    const diagnostics: ConnectionDiagnosticsSnapshot = engine.getConnectionDiagnostics();

    // Case 1: Windows Web Audio actual (~73-82 ms) -> NO_APROBADO_SUPERA_20MS
    const windowsWebAudioReport = buildMockComparisonReport({
      balancedRtls: [73.29, 82.63, 81.29, 79.5, 78.1],
      lowLatencyRtls: [71.2, 74.8, 72.1, 75.4, 73.0],
    });
    const resWin = evaluateIntervention20Validation({
      diagnostics,
      comparisonReport: windowsWebAudioReport,
    });
    expect(resWin.verdict).toBe('NO_APROBADO_SUPERA_20MS');
    expect(resWin.lowLatencyStats.meets20MsAvgAndMax).toBe(false);
    expect(resWin.finalReportText).toContain('1. Latencia física inicial y final');
    expect(resWin.finalReportText).toContain('10. Próximo paso concreto');
    expect(resWin.compatibilityMatrix.untestedInterfacesNote).toContain('NO comprobada');

    // Case 2: Avg <= 20 ms BUT 1 trial spikes max = 20.4 ms -> MUST FAIL strict max <= 20 ms requirement!
    const borderSpikeReport = buildMockComparisonReport({
      balancedRtls: [24.0, 24.1, 24.2, 23.9, 24.0],
      lowLatencyRtls: [17.8, 18.1, 20.4, 18.0, 17.9],
    });
    const resSpike = evaluateIntervention20Validation({
      diagnostics,
      comparisonReport: borderSpikeReport,
    });
    expect(resSpike.targetMaxRtlMs).toBe(INTERVENTION_20_TARGET_MAX_RTL_MS);
    expect(resSpike.lowLatencyStats.avgRtlMs!).toBeLessThanOrEqual(20);
    expect(resSpike.lowLatencyStats.maxRtlMs!).toBeGreaterThan(20);
    expect(resSpike.verdict).toBe('NO_APROBADO_SUPERA_20MS');
    expect(resSpike.lowLatencyStats.meets20MsAvgAndMax).toBe(false);

    // Case 3: RTL <= 20 ms BUT clipping detected -> MUST FAIL
    const clippingReport = buildMockComparisonReport({
      balancedRtls: [14.0, 14.1, 14.2, 13.9, 14.0],
      lowLatencyRtls: [8.2, 8.3, 8.4, 8.1, 8.2],
      clipping: true,
    });
    const resClip = evaluateIntervention20Validation({
      diagnostics,
      comparisonReport: clippingReport,
    });
    expect(resClip.verdict).toBe('NO_APROBADO_INESTABILIDAD');

    // Case 4: Valid native-level low-latency physical measurement avg <= 20 && max <= 20, zero clipping, zero drops -> APROBADO_FISICO
    const passReport = buildMockComparisonReport({
      balancedRtls: [16.5, 16.8, 16.7, 16.6, 16.9],
      lowLatencyRtls: [8.2, 8.4, 8.3, 8.5, 8.1],
    });
    const resPass = evaluateIntervention20Validation({
      diagnostics,
      comparisonReport: passReport,
    });
    expect(resPass.verdict).toBe('APROBADO_FISICO');
    expect(resPass.lowLatencyStats.meets20MsAvgAndMax).toBe(true);
    expect(resPass.criteriaChecks.every((c) => c.passed)).toBe(true);
  });
});
