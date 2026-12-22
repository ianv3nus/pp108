// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AudioEngine,
  type ConnectionDiagnosticsSnapshot,
  type MediaDevicesLike,
} from '../../engine/AudioEngine';
import {
  type DiagnosticExperimentReport,
  getLogicalAudioContextId,
  PhysicalLoopbackLatencyTester,
  type PhysicalLoopbackReport,
} from '../../audio/PhysicalLoopbackLatencyTester';
import type {
  HardwareStabilityValidator,
  HardwareValidationController,
  HardwareValidationReport,
} from '../../audio/HardwareStabilityValidator';
import type {
  ControlledProfileComparisonReport,
  ControlledProfileComparisonRunner,
} from '../../audio/ControlledProfileComparison';
import type { PerformanceProfileId } from '../../engine/PerformanceProfile';
import { ConnectionDiagnosticDialog } from '../../ui/dialogs/ConnectionDiagnosticDialog';

type TestTransportState = NonNullable<
  ConnectionDiagnosticsSnapshot['audioEngine']['transportState']
>;

function createMockDiagnostics(overrides?: {
  noInputs?: boolean;
  monitoringOn?: boolean;
  monitorLevel?: number;
  inputSelect?: 'mic-line' | 'tape' | 'line';
  transportState?: TestTransportState;
  auxLoopbackActive?: boolean;
  contextState?: AudioContextState | 'uninitialized';
  performanceProfile?: 'balanced' | 'low-latency';
  requestedLatencyHint?: AudioContextLatencyCategory;
  appliedLatencyHint?: AudioContextLatencyCategory | null;
  latencyHintRebuildPending?: boolean;
}): ConnectionDiagnosticsSnapshot {
  const noInputs = overrides?.noInputs ?? false;
  const monitoringOn = overrides?.monitoringOn ?? false;
  const monitorLevel = overrides?.monitorLevel ?? (monitoringOn ? 0.8 : 0);
  const inputSelect = overrides?.inputSelect ?? 'mic-line';
  const transportState = overrides?.transportState ?? 'STOP';
  const auxLoopbackActive = overrides?.auxLoopbackActive ?? false;
  const contextState = overrides?.contextState ?? 'running';
  const performanceProfile = overrides?.performanceProfile ?? 'low-latency';
  const requestedLatencyHint =
    overrides?.requestedLatencyHint ??
    (performanceProfile === 'low-latency' ? 'interactive' : 'balanced');
  const appliedLatencyHint =
    overrides?.appliedLatencyHint !== undefined
      ? overrides.appliedLatencyHint
      : requestedLatencyHint;
  const latencyHintRebuildPending = overrides?.latencyHintRebuildPending ?? false;

  return {
    machineId: 'tascam-246',
    machineName: 'Tascam 246',
    overallStatus: noInputs ? 'yellow' : 'green',
    category: noInputs ? 'no-device' : 'none',
    summaryText: 'Diagnóstico listo',
    actionHint: 'Sin acciones pendientes',
    environment: {
      secureContext: true,
      permissionsPolicyAllowed: true,
      mediaDevicesAvailable: true,
      permissionState: 'granted',
    },
    audioEngine: {
      backend: 'audioworklet',
      contextState,
      transportState,
      auxLoopbackActive,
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
      performanceProfile,
      performanceInstrumentationEnabled: false,
      performanceStats: null,
      latencyBreakdown: {
        inputLatencyMs: 10,
        outputLatencyMs: 50,
        internalBlockSize: 128,
        internalBlockMs: 2.6667,
        pdcLatencySamples: 0,
        pdcLatencyMs: 0,
        limiterLookaheadSamples: 0,
        limiterLookaheadMs: 0,
        srcLatencySamples: 0,
        srcLatencyMs: 0,
        totalEstimatedMs: 60,
        bufferProfileDecoupledFromSampleRate: true,
        isNativeSampleRate: true,
        audioContextAvailable: contextState !== 'uninitialized',
        deviceSampleRate: 48000,
        sessionSampleRate: 48000,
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
        monitoringOneWayMs: 60,
        perInputLatencyMs: [],
        perInputReportedKnown: [],
        perInputAlignmentDelaySamples: [],
        perInputSlotDiagnostics: [],
        requestedLatencyHint,
        appliedLatencyHint,
        latencyHintRebuildPending,
      },
    },
    detectedInputs: noInputs
      ? []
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
    detectedOutputs: noInputs
      ? []
      : [
          {
            deviceId: 'audiobox-go-out',
            label: 'Speakers (PreSonus AudioBox GO)',
          },
        ],
    hasEnumeratedDevices: !noInputs,
    micConnected: !noInputs,
    availablePhysicalInputs: noInputs ? 0 : 2,
    lastError: null,
    channels: [
      {
        channelIndex: 0,
        channelNumber: 1,
        inputSelect,
        assignedDeviceId: 'audiobox-go-in',
        assignedDeviceLabel: 'PreSonus AudioBox GO',
        assignedInputChannel: 1,
        assignedInputLabel: '1 Mic/Line',
        availableDeviceChannels: 2,
        streamConnected: !noInputs,
        signalVerified: false,
        liveSignalPeak: 0,
        recArmed: false,
        armedTracks: [],
        monitorEnabled: monitoringOn,
        monitorSource: 'input',
        monitorLevel,
        status: noInputs ? 'yellow' : 'green',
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
}

function buildFakeReport(overrides?: {
  profile?: 'balanced' | 'low-latency';
  experimentMode?: PhysicalLoopbackReport['experimentMode'];
  audioContext?: AudioContext;
  appliedHint?: AudioContextLatencyCategory | null;
  avgMs?: number;
  spreadMs?: number;
  valid?: boolean;
  error?: string | null;
  baseLatencyMs?: number | null;
  outputLatencyMs?: number | null;
  captureLatencyMs?: number | null;
  ctxSampleRate?: number;
  trackSampleRate?: number | null;
  stabilizationRequestedMs?: number;
}): PhysicalLoopbackReport {
  const profile = overrides?.profile ?? 'low-latency';
  const requestedLatencyHint: AudioContextLatencyCategory =
    profile === 'low-latency' ? 'interactive' : 'balanced';
  const appliedLatencyHint =
    overrides?.appliedHint !== undefined ? overrides.appliedHint : requestedLatencyHint;
  const avgMs = overrides?.avgMs ?? 18.4;
  const spreadMs = overrides?.spreadMs ?? 0.6;
  const valid = overrides?.valid ?? true;
  const ctxSampleRate = overrides?.ctxSampleRate ?? 48000;
  const trackSampleRate =
    overrides?.trackSampleRate !== undefined ? overrides.trackSampleRate : ctxSampleRate;
  const sampleRateMismatch =
    trackSampleRate !== null && Math.abs(trackSampleRate - ctxSampleRate) >= 1;
  const stabMs = overrides?.stabilizationRequestedMs ?? 500;

  return {
    reportId: `rep-${profile}-${Math.round(avgMs * 1000)}`,
    status: valid ? 'MEDICIÓN COMPLETADA' : 'MEDICIÓN INVÁLIDA',
    measuredAtIso: '2026-12-17T06:40:00.000Z',
    experimentMode: overrides?.experimentMode ?? 'single',
    audioContextOrigin: 'principal',
    usedTemporaryAudioContext: false,
    audioContextLogicalId: getLogicalAudioContextId(overrides?.audioContext),
    performanceProfile: profile,
    requestedLatencyHint,
    appliedLatencyHint,
    audioBackend: 'audioworklet',
    workletQuantumFrames: 128,
    contextState: 'running',
    inputDeviceId: 'audiobox-go-in',
    inputDeviceLabel: 'PreSonus AudioBox GO (2×2)',
    inputChannelIndex: 0,
    outputDeviceId: 'audiobox-go-out',
    outputDeviceLabel: 'Speakers (PreSonus AudioBox GO)',
    outputChannelIndex: 0,
    outputSinkApplied: true,
    outputSinkWarning: null,
    outputDeviceInfo: {
      requestedOutputDeviceId: 'audiobox-go-out',
      requestedOutputDeviceLabel: 'Speakers (PreSonus AudioBox GO)',
      availableOutputDevicesCount: 1,
      usingDefaultSystemOutput: false,
      outputSinkApplied: true,
      outputSinkWarning: null,
    },
    inputStreamInfo: {
      selectedInputDeviceId: 'audiobox-go-in',
      selectedInputDeviceLabel: 'PreSonus AudioBox GO (2×2)',
      inputChannelIndex: 0,
      streamId: 'diag-stream-ui-1',
      trackId: 'diag-track-ui-1',
      trackLabel: 'PreSonus AudioBox GO',
      trackReadyState: 'live',
      channelCount: 2,
      reportedSampleRate: trackSampleRate,
      reportedLatencyMs: overrides?.captureLatencyMs !== undefined ? overrides.captureLatencyMs : 11,
    },
    streamAcquisitionMode: 'independent-diagnostic-stream',
    streamReuseFallbackReason: null,
    concurrentStreams: {
      verifiableByBrowser: true,
      engineOpenStreamIds: [],
      engineStreamsForSelectedDeviceCount: 0,
      sameDeviceEngineStreamDetected: false,
      diagnosticStreamsOpen: 1,
      totalObservableStreamsInTab: 1,
      note: '1 stream diagnóstico activo.',
    },
    stabilization: {
      requestedMs: stabMs,
      effectiveElapsedMs: stabMs + 3.2,
      confirmed: true,
      audioContextState: 'running',
      trackReadyState: 'live',
      discardedSamples: Math.round((stabMs / 1000) * ctxSampleRate),
      blocksProcessed: Math.ceil(((stabMs / 1000) * ctxSampleRate) / 128),
      hadInputSignalBus: true,
      inputChannelCount: 2,
      firstTrialStartIso: '2026-12-17T06:40:00.500Z',
      note: null,
    },
    sampleRate: ctxSampleRate,
    executionMode: 'audioworklet',
    averageCorrelation: valid ? 0.992 : null,
    apiEstimate: {
      baseLatencyMs: overrides?.baseLatencyMs !== undefined ? overrides.baseLatencyMs : 10,
      outputLatencyMs: overrides?.outputLatencyMs !== undefined ? overrides.outputLatencyMs : 40,
      outputLatencySource: 'outputLatency',
      captureLatencyMs: overrides?.captureLatencyMs !== undefined ? overrides.captureLatencyMs : 11,
      reportedInputSampleRate: trackSampleRate,
      reportedAudioContextSampleRate: ctxSampleRate,
      sampleRateMismatch,
    },
    measurement: valid
      ? {
          valid: true,
          invalidReason: null,
          invalidDetail: null,
          sampleRate: ctxSampleRate,
          requestedTrials: 5,
          completedTrials: 5,
          validTrials: 5,
          averageRoundTripMs: avgMs,
          averageRoundTripSamples: (avgMs / 1000) * ctxSampleRate,
          minRoundTripMs: avgMs - spreadMs / 2,
          maxRoundTripMs: avgMs + spreadMs / 2,
          variabilitySpreadMs: spreadMs,
          variabilityStdDevMs: 0.21,
          symmetricOneWayEstimateMs: avgMs / 2,
          generatorDetectorOffsetSamples: 0,
          generatorDetectorOffsetMs: 0,
          noiseFloorRms: 0.0005,
          noiseFloorPeak: 0.0018,
          trials: Array.from({ length: 5 }, (_, idx) => ({
            trialIndex: idx + 1,
            valid: true,
            invalidReason: null,
            invalidDetail: null,
            roundTripSamples: (avgMs / 1000) * ctxSampleRate,
            roundTripMs: avgMs,
            integerLagSamples: Math.round((avgMs / 1000) * ctxSampleRate),
            fractionalLagSamples: (avgMs / 1000) * ctxSampleRate,
            correlation: 0.992,
            secondaryPeakCorrelation: 0.14,
            peakToSecondaryMargin: 0.852,
            capturePeak: 0.24,
            captureRms: 0.07,
            clipped: false,
            snrDb: 42,
          })),
        }
      : null,
    warnings: sampleRateMismatch
      ? [`Desajuste ${trackSampleRate} Hz vs ${ctxSampleRate} Hz`]
      : [],
    error: overrides?.error ?? null,
  };
}

describe('Intervención 03 — UI MEDICIÓN FÍSICA DE LATENCIA en AudioContext Principal', () => {
  afterEach(() => {
    cleanup();
  });

  it('muestra etiquetas de AudioContext principal, tabla comparativa sin prellenar (Sin medir) y no mide automáticamente', () => {
    const mockMeasure = vi.fn();
    const factory = () =>
      ({
        measure: mockMeasure,
        abort: vi.fn(),
        dispose: vi.fn(),
        isActive: () => false,
      }) as unknown as PhysicalLoopbackLatencyTester;

    const { rerender } = render(
      React.createElement(ConnectionDiagnosticDialog, {
        open: true,
        diagnostics: createMockDiagnostics({ noInputs: true }),
        onClose: vi.fn(),
        onRefresh: vi.fn(),
        onConnectAudioDevice: vi.fn(),
        physicalLoopbackTesterFactory: factory,
      })
    );

    expect(screen.getByText('MEDICIÓN FÍSICA DE LATENCIA')).toBeTruthy();
    expect(screen.getByTestId('physical-loopback-origin-principal').textContent).toBe(
      'AUDIOCONTEXT PRINCIPAL — MEDICIÓN REAL'
    );
    expect(screen.getByTestId('physical-loopback-origin-no-temp').textContent).toBe(
      'AUDIOCONTEXT TEMPORAL — NO UTILIZADO'
    );
    expect(screen.getByTestId('physical-loopback-status-badge').textContent).toBe('SIN CONEXIÓN');
    expect((screen.getByTestId('physical-loopback-start-btn') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId('physical-loopback-comparison-status').textContent).toBe('SIN MEDIR');
    expect(screen.getByTestId('compare-balanced-rtl').textContent).toBe('Sin medir');
    expect(screen.getByTestId('compare-lowlatency-rtl').textContent).toBe('Sin medir');
    expect(mockMeasure).not.toHaveBeenCalled();

    rerender(
      React.createElement(ConnectionDiagnosticDialog, {
        open: true,
        diagnostics: createMockDiagnostics({ noInputs: false }),
        onClose: vi.fn(),
        onRefresh: vi.fn(),
        onConnectAudioDevice: vi.fn(),
        physicalLoopbackTesterFactory: factory,
      })
    );

    expect(screen.getByTestId('physical-loopback-status-badge').textContent).toBe('LISTO PARA MEDIR');
    expect((screen.getByTestId('physical-loopback-start-btn') as HTMLButtonElement).disabled).toBe(false);
    expect(mockMeasure).not.toHaveBeenCalled();
  });

  it('bloquea la medición con MON ON (incluso con nivel 0 o inputSelect=tape) y ofrece desactivar MON', () => {
    const onDisableMon = vi.fn();
    render(
      React.createElement(ConnectionDiagnosticDialog, {
        open: true,
        diagnostics: createMockDiagnostics({
          monitoringOn: true,
          monitorLevel: 0,
          inputSelect: 'tape',
          contextState: 'running',
        }),
        onClose: vi.fn(),
        onRefresh: vi.fn(),
        onConnectAudioDevice: vi.fn(),
        onDisableExternalSoftwareMonitoring: onDisableMon,
      })
    );

    expect(screen.getByTestId('physical-loopback-safety-alert')).toBeTruthy();
    expect((screen.getByTestId('physical-loopback-start-btn') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByTestId('physical-loopback-mute-mon-btn'));
    expect(onDisableMon).toHaveBeenCalledTimes(1);
  });

  it('bloquea la medición si el transporte no está en STOP (PLAY, RECORD, PAUSE) o si AUX loopback está activo', () => {
    for (const transportState of ['PLAY', 'RECORD', 'PAUSE'] as TestTransportState[]) {
      const { unmount } = render(
        React.createElement(ConnectionDiagnosticDialog, {
          open: true,
          diagnostics: createMockDiagnostics({ transportState }),
          onClose: vi.fn(),
          onRefresh: vi.fn(),
          onConnectAudioDevice: vi.fn(),
        })
      );
      expect(screen.getByTestId('physical-loopback-safety-alert').textContent).toContain(transportState);
      expect((screen.getByTestId('physical-loopback-start-btn') as HTMLButtonElement).disabled).toBe(true);
      unmount();
    }

    render(
      React.createElement(ConnectionDiagnosticDialog, {
        open: true,
        diagnostics: createMockDiagnostics({ auxLoopbackActive: true }),
        onClose: vi.fn(),
        onRefresh: vi.fn(),
        onConnectAudioDevice: vi.fn(),
      })
    );
    expect(screen.getByTestId('physical-loopback-safety-alert').textContent).toContain('AUX Loopback');
    expect((screen.getByTestId('physical-loopback-start-btn') as HTMLButtonElement).disabled).toBe(true);
  });

  it('pasa la instancia exacta del AudioContext principal al tester, separa RTL de APIs y nunca cierra el contexto principal', async () => {
    const disposeMock = vi.fn();
    const mainCloseSpy = vi.fn(async () => {});
    const mainCtx = {
      state: 'running',
      sampleRate: 48000,
      close: mainCloseSpy,
    } as unknown as AudioContext;

    const fakeReport = buildFakeReport({
      profile: 'low-latency',
      appliedHint: 'interactive',
      avgMs: 18.4,
      spreadMs: 0.6,
    });

    const measureSpy = vi.fn(async (opts) => {
      expect(opts.audioContext).toBe(mainCtx);
      opts?.onProgress?.({
        phase: 'measuring',
        completedTrials: 2,
        totalTrials: 5,
        currentTrialIndex: 3,
      });
      return fakeReport;
    });

    const factory = () =>
      ({
        measure: measureSpy,
        abort: vi.fn(),
        dispose: disposeMock,
        isActive: () => false,
      }) as unknown as PhysicalLoopbackLatencyTester;

    const { rerender } = render(
      React.createElement(ConnectionDiagnosticDialog, {
        open: true,
        diagnostics: createMockDiagnostics(),
        onClose: vi.fn(),
        onRefresh: vi.fn(),
        onConnectAudioDevice: vi.fn(),
        getMainAudioContext: () => mainCtx,
        physicalLoopbackTesterFactory: factory,
      })
    );

    fireEvent.click(screen.getByTestId('physical-loopback-start-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('physical-loopback-status-badge').textContent).toBe('MEDICIÓN COMPLETADA');
    });

    expect(measureSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('physical-loopback-avg-ms').textContent).toBe('18.40 ms');
    expect(screen.getByTestId('physical-loopback-minmax-ms').textContent).toBe('18.10 / 18.70 ms');
    expect(screen.getByTestId('physical-loopback-variability-ms').textContent).toBe('0.60 ms');
    expect(screen.getByTestId('physical-loopback-valid-count').textContent).toBe('5 / 5');
    expect(screen.getByTestId('physical-loopback-avg-corr').textContent).toBe('0.992');
    expect(screen.getByTestId('physical-loopback-symmetric-estimate').textContent).toContain('9.20 ms');
    expect(screen.getByTestId('physical-loopback-api-estimates').textContent).toContain('10.00 ms');
    expect(screen.getByTestId('physical-loopback-api-estimates').textContent).toContain('40.00 ms');
    expect(screen.getByTestId('physical-loopback-start-btn').textContent).toBe('Repetir medición activa');

    rerender(
      React.createElement(ConnectionDiagnosticDialog, {
        open: false,
        diagnostics: createMockDiagnostics(),
        onClose: vi.fn(),
        onRefresh: vi.fn(),
        onConnectAudioDevice: vi.fn(),
        getMainAudioContext: () => mainCtx,
        physicalLoopbackTesterFactory: factory,
      })
    );
    expect(disposeMock).toHaveBeenCalledTimes(1);
    expect(mainCloseSpy).not.toHaveBeenCalled();
  });

  it('ejecuta Comparar A -> B (BALANCED vs LOW LATENCY) validando appliedLatencyHint y detecta comparación inválida si no aplica', async () => {
    const mainCtxBalanced = { state: 'running', sampleRate: 48000 } as unknown as AudioContext;
    const mainCtxLow = { state: 'running', sampleRate: 48000 } as unknown as AudioContext;

    const onPrepareValid = vi.fn(async (profile: 'balanced' | 'low-latency') => ({
      audioContext: profile === 'balanced' ? mainCtxBalanced : mainCtxLow,
      diagnostics: createMockDiagnostics({
        performanceProfile: profile,
        requestedLatencyHint: profile === 'low-latency' ? 'interactive' : 'balanced',
        appliedLatencyHint: profile === 'low-latency' ? 'interactive' : 'balanced',
        latencyHintRebuildPending: false,
      }),
    }));

    const validFactory = () =>
      ({
        measure: vi.fn(async (opts) =>
          buildFakeReport({
            profile: opts.performanceProfile ?? 'balanced',
            appliedHint: opts.appliedLatencyHint ?? 'balanced',
            avgMs: opts.performanceProfile === 'low-latency' ? 32.1 : 54.8,
            spreadMs: 0.4,
          })
        ),
        abort: vi.fn(),
        dispose: vi.fn(),
        isActive: () => false,
      }) as unknown as PhysicalLoopbackLatencyTester;

    const { unmount } = render(
      React.createElement(ConnectionDiagnosticDialog, {
        open: true,
        diagnostics: createMockDiagnostics(),
        onClose: vi.fn(),
        onRefresh: vi.fn(),
        onConnectAudioDevice: vi.fn(),
        getMainAudioContext: () => mainCtxLow,
        onPrepareLoopbackProfile: onPrepareValid,
        physicalLoopbackTesterFactory: validFactory,
      })
    );

    fireEvent.click(screen.getByTestId('physical-loopback-compare-ab-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('physical-loopback-comparison-status').textContent).toBe('COMPARACIÓN VÁLIDA');
    });

    expect(onPrepareValid).toHaveBeenNthCalledWith(1, 'balanced');
    expect(onPrepareValid).toHaveBeenNthCalledWith(2, 'low-latency');
    expect(screen.getByTestId('compare-balanced-hint').textContent).toBe('balanced');
    expect(screen.getByTestId('compare-lowlatency-hint').textContent).toBe('interactive');
    expect(screen.getByTestId('compare-balanced-rtl').textContent).toBe('54.80 ms');
    expect(screen.getByTestId('compare-lowlatency-rtl').textContent).toBe('32.10 ms');

    unmount();

    // Case where LOW LATENCY does not actually apply interactive (stays balanced) -> invalid comparison
    const onPrepareInvalid = vi.fn(async (profile: 'balanced' | 'low-latency') => ({
      audioContext: mainCtxBalanced,
      diagnostics: createMockDiagnostics({
        performanceProfile: profile,
        requestedLatencyHint: profile === 'low-latency' ? 'interactive' : 'balanced',
        appliedLatencyHint: 'balanced',
        latencyHintRebuildPending: false,
      }),
    }));

    render(
      React.createElement(ConnectionDiagnosticDialog, {
        open: true,
        diagnostics: createMockDiagnostics(),
        onClose: vi.fn(),
        onRefresh: vi.fn(),
        onConnectAudioDevice: vi.fn(),
        getMainAudioContext: () => mainCtxBalanced,
        onPrepareLoopbackProfile: onPrepareInvalid,
        physicalLoopbackTesterFactory: validFactory,
      })
    );

    fireEvent.click(screen.getByTestId('physical-loopback-compare-ab-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('physical-loopback-comparison-status').textContent).toBe('COMPARACIÓN INVÁLIDA');
    });
    expect(screen.getByTestId('physical-loopback-status-badge').textContent).toBe('MEDICIÓN INVÁLIDA');
    expect(screen.getByTestId('compare-lowlatency-rtl').textContent).toBe('Inválida');
  });

  it('conserva métricas completas de A y B, detecta baseLatency idéntica y desajuste de sampleRate, ejecuta Modos A/B/C y exporta JSON sin redondeos', async () => {
    const mainCtxA = { state: 'running', sampleRate: 44100 } as unknown as AudioContext;
    const mainCtxB = { state: 'running', sampleRate: 44100 } as unknown as AudioContext;

    const onPrepare = vi.fn(async (profile: 'balanced' | 'low-latency') => ({
      audioContext: profile === 'balanced' ? mainCtxA : mainCtxB,
      diagnostics: createMockDiagnostics({
        performanceProfile: profile,
        requestedLatencyHint: profile === 'low-latency' ? 'interactive' : 'balanced',
        appliedLatencyHint: profile === 'low-latency' ? 'interactive' : 'balanced',
      }),
    }));

    const modeAReport: DiagnosticExperimentReport = {
      experimentId: 'exp-mode-a-1',
      mode: 'mode-a-stable',
      title: 'Modo A — Repetibilidad con AudioContext, MediaStream y nodos estables',
      startedAtIso: '2026-12-17T07:00:00.000Z',
      completedAtIso: '2026-12-17T07:00:05.000Z',
      status: 'COMPLETADO',
      rounds: [
        {
          roundIndex: 1,
          label: 'Ronda 1',
          audioContextLogicalId: getLogicalAudioContextId(mainCtxA),
          contextState: 'running',
          sampleRate: 44100,
          streamId: 'stream-a-1',
          trackId: 'track-a-1',
          reopenedStreamInRound: true,
          rebuiltAudioContextInRound: false,
          report: buildFakeReport({ profile: 'balanced', avgMs: 75.43219, ctxSampleRate: 44100, trackSampleRate: 48000 }),
        },
        {
          roundIndex: 2,
          label: 'Ronda 2',
          audioContextLogicalId: getLogicalAudioContextId(mainCtxA),
          contextState: 'running',
          sampleRate: 44100,
          streamId: 'stream-a-1',
          trackId: 'track-a-1',
          reopenedStreamInRound: false,
          rebuiltAudioContextInRound: false,
          report: buildFakeReport({ profile: 'balanced', avgMs: 75.44219, ctxSampleRate: 44100, trackSampleRate: 48000 }),
        },
        {
          roundIndex: 3,
          label: 'Ronda 3',
          audioContextLogicalId: getLogicalAudioContextId(mainCtxA),
          contextState: 'running',
          sampleRate: 44100,
          streamId: 'stream-a-1',
          trackId: 'track-a-1',
          reopenedStreamInRound: false,
          rebuiltAudioContextInRound: false,
          report: buildFakeReport({ profile: 'balanced', avgMs: 75.43219, ctxSampleRate: 44100, trackSampleRate: 48000 }),
        },
      ],
      sameAudioContextAcrossRounds: true,
      sameStreamAcrossRounds: true,
      sameNodesAcrossRounds: true,
      distinctAudioContextIds: [getLogicalAudioContextId(mainCtxA)],
      distinctStreamIds: ['stream-a-1'],
      roundAveragesMs: [75.43219, 75.44219, 75.43219],
      overallAverageMs: 75.4355233333,
      minRoundAverageMs: 75.43219,
      maxRoundAverageMs: 75.44219,
      interRoundSpreadMs: 0.01,
      interRoundStdDevMs: 0.004714,
      validRounds: 3,
      totalRounds: 3,
      concurrentStreams: {
        verifiableByBrowser: true,
        engineOpenStreamIds: ['engine-str-1'],
        engineStreamsForSelectedDeviceCount: 1,
        sameDeviceEngineStreamDetected: true,
        diagnosticStreamsOpen: 1,
        totalObservableStreamsInTab: 2,
        note: 'Concurrent stream detectado',
      },
      limitationDetected: false,
      limitationReason: null,
      alternativeMethodProposal: null,
      warnings: [],
      error: null,
    };

    const modeCReport: DiagnosticExperimentReport = {
      ...modeAReport,
      experimentId: 'exp-mode-c-1',
      mode: 'mode-c-rebuild-context',
      title: 'Modo C — Reconstrucción de AudioContext principal conservando MediaStream',
      status: 'COMPLETADO CON LIMITACIÓN',
      rounds: [modeAReport.rounds[0]],
      roundAveragesMs: [75.43219],
      validRounds: 1,
      totalRounds: 2,
      streamPreservedAcrossRebuild: false,
      limitationDetected: true,
      limitationReason: 'El track finalizó al cerrar ctx1.',
      alternativeMethodProposal: 'Comparar Modo A y Modo B.',
    };

    const writeTextMock = vi.fn(async (_text: string) => {});
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: writeTextMock },
    });

    const runModeAMock = vi.fn(async () => modeAReport);
    const runModeBMock = vi.fn(async () => ({ ...modeAReport, mode: 'mode-b-reopen-stream' as const }));
    const runModeCMock = vi.fn(async () => modeCReport);

    const factory = () =>
      ({
        measure: vi.fn(async (opts) =>
          buildFakeReport({
            profile: opts.performanceProfile ?? 'balanced',
            audioContext: opts.audioContext,
            appliedHint: opts.appliedLatencyHint ?? 'balanced',
            avgMs: opts.performanceProfile === 'low-latency' ? 76.123456 : 75.43219,
            baseLatencyMs: 10,
            outputLatencyMs: opts.performanceProfile === 'low-latency' ? 32 : 42,
            captureLatencyMs: 10,
            ctxSampleRate: 44100,
            trackSampleRate: 48000,
            stabilizationRequestedMs: opts.stabilizationWindowMs,
          })
        ),
        runModeAStableContextAndStream: runModeAMock,
        runModeBReopenMediaStream: runModeBMock,
        runModeCRebuildAudioContextKeepStream: runModeCMock,
        abort: vi.fn(),
        dispose: vi.fn(),
        isActive: () => false,
      }) as unknown as PhysicalLoopbackLatencyTester;

    render(
      React.createElement(ConnectionDiagnosticDialog, {
        open: true,
        diagnostics: createMockDiagnostics(),
        onClose: vi.fn(),
        onRefresh: vi.fn(),
        onConnectAudioDevice: vi.fn(),
        getMainAudioContext: () => mainCtxA,
        onPrepareLoopbackProfile: onPrepare,
        physicalLoopbackTesterFactory: factory,
      })
    );

    // Run A -> B comparison
    fireEvent.click(screen.getByTestId('physical-loopback-compare-ab-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('physical-loopback-comparison-status').textContent).toBe('COMPARACIÓN VÁLIDA');
    });

    // Block D preserves both API latencies, capture sampleRate mismatch, and identical baseLatency observation
    expect(screen.getByTestId('compare-balanced-baselatency').textContent).toBe('10.00 ms');
    expect(screen.getByTestId('compare-lowlatency-baselatency').textContent).toBe('10.00 ms');
    expect(screen.getByTestId('compare-balanced-outputlatency').textContent).toContain('42.00 ms');
    expect(screen.getByTestId('compare-lowlatency-outputlatency').textContent).toContain('32.00 ms');
    expect(screen.getByTestId('compare-balanced-capture-rate').textContent).toContain('48000 Hz (DESAJUSTE)');
    expect(screen.getByTestId('compare-identical-baselatency-note').textContent).toContain('10.00 ms');
    expect(screen.getByTestId('physical-loopback-track-sample-rate').textContent).toBe('48000 Hz');

    // Run Mode A and Mode C
    fireEvent.click(screen.getByTestId('physical-loopback-mode-a-btn'));
    await waitFor(() => {
      expect(runModeAMock).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByTestId('experiment-overall-avg-ms').textContent).toBe('75.44 ms');

    fireEvent.click(screen.getByTestId('physical-loopback-mode-c-btn'));
    await waitFor(() => {
      expect(runModeCMock).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByTestId('experiment-limitation-box').textContent).toContain('El track finalizó');

    // Export / Copy JSON keeps exact unrounded floats, trials, rounds, stabilization, and Mode C limitation
    fireEvent.click(screen.getByTestId('physical-loopback-copy-json-btn'));
    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledTimes(1);
    });
    const exported = JSON.parse(writeTextMock.mock.calls[0][0] as string);
    expect(exported.schemaVersion).toBe('case-physical-loopback-diag-v5');
    expect(exported.abComparison.balanced.measurement.averageRoundTripMs).toBe(75.43219);
    expect(exported.abComparison.lowLatency.measurement.averageRoundTripMs).toBe(76.123456);
    expect(exported.abComparison.identicalBaseLatencyObserved).toBe(true);
    expect(exported.experiments.modeAStable.overallAverageMs).toBeCloseTo(75.4355233333, 8);
    expect(exported.experiments.modeCRebuildContext.limitationDetected).toBe(true);
  });

  it('muestra aviso honesto de reinicialización controlada sin prometer rebuild automático y botón explícito deshabilitado fuera de STOP', async () => {
    const onReinit = vi.fn(async () => {});
    const { rerender } = render(
      React.createElement(ConnectionDiagnosticDialog, {
        open: true,
        diagnostics: createMockDiagnostics({
          performanceProfile: 'low-latency',
          requestedLatencyHint: 'interactive',
          appliedLatencyHint: 'balanced',
          latencyHintRebuildPending: true,
          transportState: 'STOP',
        }),
        isTransportBusy: false,
        onClose: vi.fn(),
        onRefresh: vi.fn(),
        onConnectAudioDevice: vi.fn(),
        onReinitializeAudioContext: onReinit,
      })
    );

    const notice = screen.getByTestId('latency-hint-pending-notice');
    expect(notice.textContent).toContain('NO está aplicado todavía');
    expect(notice.textContent).toContain('reinicialización controlada en STOP');
    expect((screen.getByTestId('physical-loopback-start-btn') as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByTestId('physical-loopback-pending-reinit-note').textContent).toContain(
      'contexto vigente (balanced)'
    );

    const reinitBtn = screen.getByTestId('reinitialize-audiocontext-btn') as HTMLButtonElement;
    expect(reinitBtn.disabled).toBe(false);
    fireEvent.click(reinitBtn);
    await waitFor(() => {
      expect(onReinit).toHaveBeenCalledTimes(1);
    });

    rerender(
      React.createElement(ConnectionDiagnosticDialog, {
        open: true,
        diagnostics: createMockDiagnostics({
          performanceProfile: 'low-latency',
          requestedLatencyHint: 'interactive',
          appliedLatencyHint: 'balanced',
          latencyHintRebuildPending: true,
          transportState: 'PLAY',
        }),
        isTransportBusy: true,
        onClose: vi.fn(),
        onRefresh: vi.fn(),
        onConnectAudioDevice: vi.fn(),
        onReinitializeAudioContext: onReinit,
      })
    );
    expect((screen.getByTestId('reinitialize-audiocontext-btn') as HTMLButtonElement).disabled).toBe(true);
  });
});

function buildFakeValidationReport(args: {
  runId: string;
  avgA: number;
  avgC: number;
  overallStatus?: 'APROBADO' | 'FALLIDO' | 'NO VERIFICABLE';
}): HardwareValidationReport {
  const overallStatus = args.overallStatus ?? 'APROBADO';
  const makeRound = (phase: 'test-a-reuse' | 'test-c-post', idx: number, avg: number) => ({
    phase,
    roundCode: `${phase === 'test-a-reuse' ? 'A' : 'C'}${idx}`,
    roundIndex: idx,
    audioContextLogicalId: 'main-ctx-#1',
    contextState: 'running',
    streamId: 'engine-audiobox-stream-1',
    trackId: 'engine-audiobox-track-1',
    streamAcquisitionMode: 'shared-engine-stream' as const,
    streamConsumerCountAtCapture: 2,
    nodesReused: !(phase === 'test-a-reuse' && idx === 1),
    report: buildFakeReport({
      profile: 'balanced',
      appliedHint: 'balanced',
      avgMs: avg + idx * 0.012345,
      spreadMs: 0.35,
    }),
  });

  const aRounds = [1, 2, 3].map((i) => makeRound('test-a-reuse', i, args.avgA));
  const cRounds = [1, 2, 3].map((i) => makeRound('test-c-post', i, args.avgC));

  return {
    schemaVersion: 'case-hardware-stability-validator-v1',
    runId: args.runId,
    startedAtIso: '2026-12-17T08:00:00.000Z',
    completedAtIso: '2026-12-17T08:00:12.000Z',
    durationMs: 12000,
    executionStatus: overallStatus === 'FALLIDO' ? 'FALLIDO' : 'COMPLETADO',
    abortReason: null,
    acquisitionModeUsed: 'shared-engine-stream',
    independentStreamAuthorizedByUser: false,
    preparation: {
      passed: true,
      requiresIndependentConsent: false,
      incompatibilityReason: null,
      incompatibilityDetail: null,
      checks: [
        { id: 'transport-stop', label: 'Transporte en STOP', passed: true, detail: 'OK' },
      ],
      sharedStreamReusePossible: true,
      audioContextLogicalId: 'main-ctx-#1',
      audioContextState: 'running',
      audioBackend: 'audioworklet',
      deviceSampleRate: 48000,
      projectSampleRate: 48000,
      selectedInputDeviceId: 'audiobox-go-in',
      selectedInputDeviceLabel: 'PreSonus AudioBox GO (2×2)',
      selectedOutputDeviceId: 'audiobox-go-out',
      selectedOutputDeviceLabel: 'Speakers (PreSonus AudioBox GO)',
      audioBoxDetected: true,
      baselineProfile: 'balanced',
      baselineAppliedLatencyHint: 'balanced',
      baselineEngineStreamIds: ['engine-audiobox-stream-1'],
      baselineSharedEntry: {
        streamId: 'engine-audiobox-stream-1',
        consumerCount: 1,
        channelCount: 2,
        sampleRate: 48000,
        trackReadyState: 'live',
      },
      warnings: [],
      error: null,
    },
    calibration: {
      passed: true,
      routeVerified: true,
      initialProbeGain: 0.12,
      calibratedGain: 0.12,
      minAllowedGain: 0.06,
      maxAllowedGain: 0.45,
      noiseFloorRms: 0.0004,
      noiseFloorPeak: 0.0012,
      clippingDetected: false,
      feedbackRiskDetected: false,
      steps: [],
      abortReason: null,
    },
    initialState: {
      audioContextLogicalId: 'main-ctx-#1',
      audioContextState: 'running',
      audioBackend: 'audioworklet',
      deviceSampleRate: 48000,
      projectSampleRate: 48000,
      performanceProfile: 'balanced',
      requestedLatencyHint: 'balanced',
      appliedLatencyHint: 'balanced',
      requiresControlledReinit: false,
      inputDeviceId: 'audiobox-go-in',
      inputDeviceLabel: 'PreSonus AudioBox GO (2×2)',
      outputDeviceId: 'audiobox-go-out',
      outputDeviceLabel: 'Speakers (PreSonus AudioBox GO)',
      streamAcquisitionMode: 'shared-engine-stream',
      initialStreamId: 'engine-audiobox-stream-1',
      initialConsumerCount: 1,
      calibratedGeneratorGain: 0.12,
    },
    reuseTest: {
      completed: true,
      requestedRounds: 3,
      validRounds: 3,
      interRoundPauseMs: 1000,
      stabilizationWindowMs: 500,
      rounds: aRounds,
      roundAveragesMs: aRounds.map((r) => r.report.measurement!.averageRoundTripMs),
      overallAverageMs: args.avgA,
      minRoundAverageMs: args.avgA,
      maxRoundAverageMs: args.avgA + 0.037,
      interRoundSpreadMs: 0.037,
      interRoundStdDevMs: 0.015,
      distinctAudioContextIds: ['main-ctx-#1'],
      distinctStreamIds: ['engine-audiobox-stream-1'],
      sameAudioContextAcrossRounds: true,
      sameStreamAcrossRounds: true,
      sameNodesAcrossRounds: true,
      streamDuplicatedBetweenRounds: false,
      unexpectedContextRebuildDetected: false,
      streamDroppedDuringPhase: false,
      warnings: [],
      error: null,
    },
    persistenceTest: {
      completed: true,
      baselineProfile: 'balanced',
      baselineAppliedLatencyHint: 'balanced',
      restoredOriginalProfile: true,
      transitions: [
        {
          stepIndex: 1,
          actionLabel: 'BALANCED → LOW LATENCY',
          targetProfile: 'low-latency',
          requestedLatencyHint: 'interactive',
          appliedLatencyHintBefore: 'balanced',
          appliedLatencyHintAfter: 'balanced',
          requiresControlledReinitExpected: true,
          requiresControlledReinitActual: true,
          honestPendingFlagMatches: true,
          audioContextIdBefore: 'main-ctx-#1',
          audioContextIdAfter: 'main-ctx-#1',
          sameAudioContextInstance: true,
          reconstructTriggered: false,
          streamStillLive: true,
          streamIdsBefore: ['engine-audiobox-stream-1'],
          streamIdsAfter: ['engine-audiobox-stream-1'],
          newStreamCreated: false,
          passed: true,
          note: 'OK',
        },
      ],
      zeroAudioContextRebuilds: true,
      zeroNewStreamsOpened: true,
      honestLatencyHintPolicyVerified: true,
      passed: true,
      warnings: [],
      error: null,
    },
    postTest: {
      summary: {
        completed: true,
        requestedRounds: 3,
        validRounds: 3,
        interRoundPauseMs: 1000,
        stabilizationWindowMs: 500,
        rounds: cRounds,
        roundAveragesMs: cRounds.map((r) => r.report.measurement!.averageRoundTripMs),
        overallAverageMs: args.avgC,
        minRoundAverageMs: args.avgC,
        maxRoundAverageMs: args.avgC + 0.037,
        interRoundSpreadMs: 0.037,
        interRoundStdDevMs: 0.015,
        distinctAudioContextIds: ['main-ctx-#1'],
        distinctStreamIds: ['engine-audiobox-stream-1'],
        sameAudioContextAcrossRounds: true,
        sameStreamAcrossRounds: true,
        sameNodesAcrossRounds: true,
        streamDuplicatedBetweenRounds: false,
        unexpectedContextRebuildDetected: false,
        streamDroppedDuringPhase: false,
        warnings: [],
        error: null,
      },
      comparisonVsA: {
        pruebaAAverageMs: args.avgA,
        pruebaCAverageMs: args.avgC,
        deltaMs: args.avgC - args.avgA,
        pruebaASpreadMs: 0.037,
        pruebaCSpreadMs: 0.037,
        pruebaAStdDevMs: 0.015,
        pruebaCStdDevMs: 0.015,
        combinedSpreadMs: 0.12,
        combinedStdDevMs: 0.04,
        sameAudioContextAcrossAAndC: true,
        sameStreamAcrossAAndC: true,
        sameNodesAcrossAAndC: true,
        sameProfileEffectivelyRunning: true,
        comparisonNote: `Prueba A = ${args.avgA.toFixed(2)} ms · Prueba C = ${args.avgC.toFixed(2)} ms`,
      },
    },
    integrity: {
      passed: true,
      checks: [
        {
          id: 'same-audiocontext-instance',
          label: 'Mismo AudioContext que al inicio',
          passed: true,
          detail: 'main-ctx-#1',
        },
        {
          id: 'tester-leases-released',
          label: 'Liberación total de leases del validador',
          passed: true,
          detail: '0 residuales',
        },
      ],
      audioContextLogicalIdAfter: 'main-ctx-#1',
      audioContextStateAfter: 'running',
      engineOpenStreamIdsAfter: ['engine-audiobox-stream-1'],
      managedStreamCountAfter: 1,
      orphanStreamIdsAfter: [],
      testerConsumersRemaining: 0,
      error: null,
    },
    conclusion: {
      overallStatus,
      latencyReductionClaimed: false,
      honestInterpretation: 'Estabilidad verificada sobre AudioContext único sin reconstrucción.',
      requirements: [
        {
          id: 'unique-audiocontext',
          label: 'AudioContext único durante toda la sesión',
          verdict: overallStatus,
          evidence: 'OK',
        },
      ],
    },
    warnings: [],
    errors: [],
  };
}

describe('Intervención 07 — UI Validador Automático de Hardware y Estabilidad', () => {
  afterEach(() => {
    cleanup();
  });

  it('muestra consentimiento explícito cuando no puede compartir el stream, permite autorizar, preserva historial sin sobrescribir y exporta JSON/Resumen íntegros', async () => {
    const writeTextMock = vi.fn(async (_txt: string) => {});
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: writeTextMock },
    });

    const report1 = buildFakeValidationReport({
      runId: 'run-001',
      avgA: 24.123456,
      avgC: 24.145678,
      overallStatus: 'APROBADO',
    });
    const report2 = buildFakeValidationReport({
      runId: 'run-002',
      avgA: 25.987654,
      avgC: 26.012345,
      overallStatus: 'APROBADO',
    });

    let callCount = 0;
    const runSpy = vi.fn(async (_ctrl, opts) => {
      callCount += 1;
      if (callCount === 1) {
        expect(opts.allowIndependentStream).toBe(false);
        return {
          kind: 'consent-required' as const,
          incompatibilityReason: 'no-active-stream' as const,
          incompatibilityDetail: 'AudioEngine no tiene stream activo para PreSonus AudioBox GO.',
          preparation: report1.preparation,
        };
      }
      if (callCount === 2) {
        expect(opts.allowIndependentStream).toBe(true);
        opts.onProgress?.({
          phase: 'test-a-reuse',
          phaseLabel: 'Prueba A — Ronda A1',
          roundIndex: 1,
          totalRounds: 3,
          trialIndex: 2,
          totalTrials: 5,
          elapsedMs: 1200,
          audioContextState: 'running',
          audioContextLogicalId: 'main-ctx-#1',
          streamReadyState: 'live',
          streamId: 'diag-indep-1',
          streamAcquisitionMode: 'independent-diagnostic-stream',
          streamConsumerCount: 1,
          calibratedGain: 0.12,
          recentTrials: [
            {
              roundLabel: 'A1',
              roundIndex: 1,
              trialIndex: 1,
              roundTripMs: 24.12,
              correlation: 0.991,
              capturePeak: 0.25,
              valid: true,
              invalidReason: null,
            },
          ],
          warnings: [],
          errors: [],
        });
        return { kind: 'report' as const, report: report1 };
      }
      return { kind: 'report' as const, report: report2 };
    });

    const validatorFactory = () =>
      ({
        run: runSpy,
        abort: vi.fn(),
        isActive: () => false,
      }) as unknown as HardwareStabilityValidator;

    render(
      React.createElement(ConnectionDiagnosticDialog, {
        open: true,
        diagnostics: createMockDiagnostics({ performanceProfile: 'balanced' }),
        onClose: vi.fn(),
        onRefresh: vi.fn(),
        onConnectAudioDevice: vi.fn(),
        validatorFactory,
      })
    );

    const startBtn = screen.getByTestId('auto-validator-start-btn');
    expect(startBtn.textContent).toBe('INICIAR VALIDACIÓN AUTOMÁTICA');
    fireEvent.click(startBtn);

    // Must stop cleanly and render consent prompt without auto-capturing
    await waitFor(() => {
      expect(screen.getByTestId('auto-validator-independent-consent')).toBeTruthy();
    });
    expect(screen.getByTestId('auto-validator-independent-consent').textContent).toContain(
      'AudioEngine no tiene stream activo'
    );

    // Authorize independent stream -> completes Run #1
    fireEvent.click(screen.getByTestId('auto-validator-authorize-independent-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('auto-validator-report')).toBeTruthy();
    });
    expect(screen.getByTestId('auto-validator-verdict-badge').textContent).toContain('APROBADO');
    expect(screen.getByTestId('auto-validator-rounds-table').textContent).toContain('A1');
    expect(screen.getByTestId('auto-validator-rounds-table').textContent).toContain('C3');

    // Run again -> Run #2 added to history without overwriting Run #1
    fireEvent.click(screen.getByTestId('auto-validator-start-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('auto-validator-history-bar')).toBeTruthy();
    });

    // Switch back to Run #1 in history and verify its exact unrounded values are preserved in JSON export
    fireEvent.click(screen.getByTestId('auto-validator-history-item-1'));
    fireEvent.click(screen.getByTestId('auto-validator-copy-json-btn'));

    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledTimes(1);
    });
    const parsed = JSON.parse(writeTextMock.mock.calls[0][0] as string) as HardwareValidationReport;
    expect(parsed.runId).toBe('run-001');
    expect(parsed.reuseTest?.overallAverageMs).toBe(24.123456);
    expect(parsed.postTest.summary?.overallAverageMs).toBe(24.145678);
    expect(parsed.reuseTest?.rounds[0].report.measurement?.trials.length).toBe(5);

    // Copy summary button
    fireEvent.click(screen.getByTestId('auto-validator-copy-summary-btn'));
    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledTimes(2);
    });
    expect(writeTextMock.mock.calls[1][0]).toContain('ID Ejecución: run-001');
  });

  it('permite cancelar la validación automática desde la interfaz mientras se ejecuta', async () => {
    const abortSpy = vi.fn();
    let resolveRun!: (val: { kind: 'report'; report: HardwareValidationReport }) => void;

    const validatorFactory = () =>
      ({
        run: vi.fn(
          async (_ctrl, opts) =>
            new Promise((resolve) => {
              opts.onProgress?.({
                phase: 'test-a-reuse',
                phaseLabel: 'Prueba A — Ronda A1',
                roundIndex: 1,
                totalRounds: 3,
                trialIndex: 1,
                totalTrials: 5,
                elapsedMs: 400,
                audioContextState: 'running',
                audioContextLogicalId: 'main-ctx-#1',
                streamReadyState: 'live',
                streamId: 'engine-stream-1',
                streamAcquisitionMode: 'shared-engine-stream',
                streamConsumerCount: 2,
                calibratedGain: 0.12,
                recentTrials: [],
                warnings: [],
                errors: [],
              });
              resolveRun = resolve;
            })
        ),
        abort: () => {
          abortSpy();
          resolveRun({
            kind: 'report',
            report: buildFakeValidationReport({
              runId: 'run-cancelled',
              avgA: 22,
              avgC: 22,
              overallStatus: 'NO VERIFICABLE',
            }),
          });
        },
        isActive: () => true,
      }) as unknown as HardwareStabilityValidator;

    render(
      React.createElement(ConnectionDiagnosticDialog, {
        open: true,
        diagnostics: createMockDiagnostics(),
        onClose: vi.fn(),
        onRefresh: vi.fn(),
        onConnectAudioDevice: vi.fn(),
        validatorFactory,
      })
    );

    fireEvent.click(screen.getByTestId('auto-validator-start-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('auto-validator-live-status')).toBeTruthy();
      expect(screen.getByTestId('auto-validator-cancel-btn')).toBeTruthy();
    });

    fireEvent.click(screen.getByTestId('auto-validator-cancel-btn'));
    expect(abortSpy).toHaveBeenCalledTimes(1);

    await waitFor(() => {
      expect(screen.getByTestId('auto-validator-report')).toBeTruthy();
    });
    expect(screen.getByTestId('auto-validator-verdict-badge').textContent).toContain('NO VERIFICABLE');
  });

  it('Prueba G: no se auto-ejecuta al abrir, muestra estadísticas completas, descomposición de varianza, tabla de ciclos y tomas individuales al pulsar botón', async () => {
    const writeTextMock = vi.fn(async (_text: string) => {});
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: writeTextMock },
    });

    const fakeTestGReport: ControlledProfileComparisonReport = {
      runId: 'test-g-ui-001',
      experimentMode: 'profile-comparison',
      title: 'G. COMPARACIÓN FÍSICA CONTROLADA DE PERFILES (BALANCED vs LOW LATENCY)',
      startedAtIso: '2026-12-17T10:00:00.000Z',
      completedAtIso: '2026-12-17T10:00:12.000Z',
      durationMs: 12000,
      verdict: 'LOW_LATENCY_MEJORA',
      conclusionHeadline: 'LOW LATENCY redujo la RTL física en 35.10 ms (60.52%)',
      conclusionDetail: 'Resultados consistentes en 3 ciclos con orden alternado y stream compartido preservado.',
      limitationDetected: false,
      limitationReason: null,
      abortedByUser: false,
      abortReason: null,
      hardwareContext: {
        inputDeviceId: 'audiobox-go-in',
        inputDeviceLabel: 'PreSonus AudioBox GO (2×2)',
        outputDeviceId: 'audiobox-go-out',
        outputDeviceLabel: 'Speakers (PreSonus AudioBox GO)',
        audioBoxDetected: true,
        initialProfile: 'balanced',
        restoredProfile: 'balanced',
        initialAudioContextLogicalId: 'main-ctx-#1',
        sampleRateHz: 48000,
        audioBackend: 'audioworklet',
        sharedStreamId: 'shared-stream-audiobox',
        streamAcquisitionMode: 'shared-engine-stream',
        calibratedGain: 0.12,
        totalRebuildsExecuted: 6,
        distinctAudioContextIds: [
          'main-ctx-#1',
          'main-ctx-#2',
          'main-ctx-#3',
          'main-ctx-#4',
          'main-ctx-#5',
          'main-ctx-#6',
          'main-ctx-#7',
        ],
        distinctStreamIds: ['shared-stream-audiobox'],
        sharedStreamPreservedAcrossAllRebuilds: true,
        extraStreamsOpenedDuringTest: 0,
      },
      calibrationDiagnostic: {
        status: 'APROBADA',
        signalReceived: true,
        signalRms: 0.11,
        signalActiveRms: 0.31,
        noiseFloorRms: 0.0004,
        noiseFloorPeak: 0.0014,
        peak: 0.42,
        truePeak: 0.424,
        minLevel: -0.41,
        maxLevel: 0.42,
        snrDb: 48.8,
        activeSnrDb: 57.7,
        requiredMinSnrDb: 6.0,
        requiredMinPeakVsNoise: 0.008,
        requiredMinCorrelation: 0.55,
        requestedGain: 0.12,
        appliedGain: 0.12,
        validSampleCount: 17280,
        discardedSamples: 24000,
        actualCaptureSampleRate: 48000,
        inputChannelUsed: 'ch 1 (PreSonus AudioBox GO)',
        generatedSignalState: 'chirp-emitted(45ms@gain=0.120,chOut=1)',
        physicalOutputState: 'Speakers (PreSonus AudioBox GO) · Main Out 1/L · sink=audiobox-go-out (aplicado)',
        correlation: 0.994,
        clipped: false,
        rejectionReason: null,
        suspectedCauseCategory: 'none',
        suggestedSafeGain: null,
        actionableChecklist: [],
        routingVerification: {
          generatorOutputChannel: 1,
          generatorOutputLabel: 'Main Out 1/L (ch 1)',
          outputDeviceId: 'audiobox-go-out',
          outputDeviceLabel: 'Speakers (PreSonus AudioBox GO)',
          effectiveSinkId: 'audiobox-go-out',
          outputSinkApplied: true,
          usingDefaultSystemOutput: false,
          captureInputChannel: 1,
          captureInputLabel: 'Entrada 1 Mic/Line (ch 1)',
          inputDeviceId: 'audiobox-go-in',
          inputDeviceLabel: 'PreSonus AudioBox GO (2×2)',
          sharedStreamId: 'shared-stream-audiobox',
          sharedStreamMatchesSelectedInput: true,
          inputChannelCount: 2,
          hadInputSignalBus: true,
          trackSampleRate: 48000,
          contextSampleRate: 48000,
          digitalVsAnalogNote: 'Control digital.',
          verified: true,
          warnings: [],
        },
        attempts: [
          {
            attemptIndex: 1,
            requestedGain: 0.12,
            appliedGain: 0.12,
            valid: true,
            invalidReason: null,
            invalidDetail: null,
            signalRms: 0.11,
            signalActiveRms: 0.31,
            noiseFloorRms: 0.0004,
            noiseFloorPeak: 0.0014,
            peak: 0.42,
            truePeak: 0.424,
            minLevel: -0.41,
            maxLevel: 0.42,
            snrDb: 48.8,
            activeSnrDb: 57.7,
            requiredMinSnrDb: 6.0,
            requiredPeakRatioVsNoise: 1.8,
            requiredMinCorrelation: 0.55,
            validSampleCount: 17280,
            discardedSamples: 24000,
            captureSampleRate: 48000,
            inputChannelIndex: 0,
            inputChannelCount: 2,
            outputChannelIndex: 0,
            generatedSignalState: 'chirp-emitted(45ms@gain=0.120,chOut=1)',
            physicalOutputState: 'Speakers (PreSonus AudioBox GO)',
            correlation: 0.994,
            secondaryPeakCorrelation: 0.08,
            peakToSecondaryMargin: 0.914,
            clipped: false,
            rejectionReason: null,
          },
        ],
      },
      contextRecords: [],
      blocks: [],
      trials: [
        {
          trialId: 'C1-B1-t1',
          cycleIndex: 1,
          blockId: 'C1-B1',
          trialIndex: 1,
          timestampIso: '2026-12-17T10:00:02.000Z',
          audioContextLogicalId: 'main-ctx-#1',
          streamId: 'shared-stream-audiobox',
          requestedProfile: 'balanced',
          latencyHintPassedToConstructor: 'balanced',
          appliedLatencyHint: 'balanced',
          usedConstructorFallbackWithoutOptions: false,
          baseLatencyMs: 10,
          outputLatencyMs: 40,
          outputLatencySource: 'outputLatency',
          contextSampleRate: 48000,
          trackSampleRate: 48000,
          correlation: 0.994,
          integerLagSamples: 2784,
          fractionalLagSamples: 2784.12,
          fractionalLagSamplesFixed6: '2784.120000',
          peakPosition: { integerLagSamples: 2784, fractionalLagSamples: 2784.12 },
          roundTripSamples: 2784.12,
          roundTripMs: 58.0025,
          emitStartFrame: 48000,
          capturePeak: 0.42,
          captureRms: 0.11,
          valid: true,
          invalidReason: null,
          invalidDetail: null,
        },
        {
          trialId: 'C1-L1-t1',
          cycleIndex: 1,
          blockId: 'C1-L1',
          trialIndex: 1,
          timestampIso: '2026-12-17T10:00:04.000Z',
          audioContextLogicalId: 'main-ctx-#2',
          streamId: 'shared-stream-audiobox',
          requestedProfile: 'low-latency',
          latencyHintPassedToConstructor: 'interactive',
          appliedLatencyHint: 'interactive',
          usedConstructorFallbackWithoutOptions: false,
          baseLatencyMs: 4,
          outputLatencyMs: 12,
          outputLatencySource: 'outputLatency',
          contextSampleRate: 48000,
          trackSampleRate: 48000,
          correlation: 0.996,
          integerLagSamples: 1099,
          fractionalLagSamples: 1099.2,
          fractionalLagSamplesFixed6: '1099.200000',
          peakPosition: { integerLagSamples: 1099, fractionalLagSamples: 1099.2 },
          roundTripSamples: 1099.2,
          roundTripMs: 22.9,
          emitStartFrame: 48256,
          capturePeak: 0.44,
          captureRms: 0.12,
          valid: true,
          invalidReason: null,
          invalidDetail: null,
        },
      ],
      profileStats: {
        balanced: {
          profile: 'balanced',
          expectedLatencyHint: 'balanced',
          blockCount: 4,
          validTrialCount: 20,
          totalTrialCount: 20,
          meanMs: 58.0,
          medianMs: 58.0,
          minMs: 57.8,
          maxMs: 58.2,
          stdDevMs: 0.12,
          rangeMs: 0.4,
          blockMeansMs: [58.0, 58.05, 57.95, 58.0],
          baseLatencyValuesMs: [10],
          outputLatencyValuesMs: [40],
        },
        lowLatency: {
          profile: 'low-latency',
          expectedLatencyHint: 'interactive',
          blockCount: 3,
          validTrialCount: 15,
          totalTrialCount: 15,
          meanMs: 22.9,
          medianMs: 22.9,
          minMs: 22.7,
          maxMs: 23.1,
          stdDevMs: 0.11,
          rangeMs: 0.4,
          blockMeansMs: [22.9, 22.88, 22.92],
          baseLatencyValuesMs: [4],
          outputLatencyValuesMs: [12],
        },
      },
      cycles: [
        {
          cycleIndex: 1,
          orderLabel: 'B → L',
          balancedBlockId: 'C1-B1',
          lowLatencyBlockId: 'C1-L1',
          returnBalancedBlockId: 'C1-B2',
          balancedMeanMs: 58.0,
          lowLatencyMeanMs: 22.9,
          returnBalancedMeanMs: 58.05,
          diffMs: -35.1,
          percentDiff: -60.52,
          returnReproducibilityDiffMs: 0.05,
        },
        {
          cycleIndex: 2,
          orderLabel: 'L → B',
          balancedBlockId: 'C2-B1',
          lowLatencyBlockId: 'C2-L1',
          balancedMeanMs: 57.95,
          lowLatencyMeanMs: 22.88,
          diffMs: -35.07,
          percentDiff: -60.52,
          returnReproducibilityDiffMs: null,
        },
        {
          cycleIndex: 3,
          orderLabel: 'B → L',
          balancedBlockId: 'C3-B1',
          lowLatencyBlockId: 'C3-L1',
          balancedMeanMs: 58.0,
          lowLatencyMeanMs: 22.92,
          diffMs: -35.08,
          percentDiff: -60.48,
          returnReproducibilityDiffMs: null,
        },
      ],
      aaControlAnalysis: null,
      varianceDecomposition: {
        withinCycleVariability: {
          balancedMeanWithinStdDevMs: 0.12,
          balancedMaxWithinRangeMs: 0.3,
          lowLatencyMeanWithinStdDevMs: 0.11,
          lowLatencyMaxWithinRangeMs: 0.25,
          pooledWithinBlockStdDevMs: 0.115,
          maxWithinBlockRangeMs: 0.3,
        },
        aaRebuildVariability: {
          source: 'balanced-blocks-in-comparison',
          blockIds: ['C1-B1', 'C1-B2', 'C2-B1', 'C3-B1'],
          blockMeansMs: [58.0, 58.05, 57.95, 58.0],
          meanMs: 58.0,
          medianMs: 58.0,
          minMs: 57.95,
          maxMs: 58.05,
          stdDevMs: 0.04,
          rangeMs: 0.1,
          outlierBlockIds: [],
          note: 'Estimación desde bloques BALANCED.',
        },
        betweenRebuildVariability: {
          balancedRebuildMeansMs: [58.0, 58.05, 57.95, 58.0],
          balancedBetweenRebuildRangeMs: 0.1,
          balancedBetweenRebuildStdDevMs: 0.04,
          lowLatencyRebuildMeansMs: [22.9, 22.88, 22.92],
          lowLatencyBetweenRebuildRangeMs: 0.04,
          lowLatencyBetweenRebuildStdDevMs: 0.016,
          maxBetweenRebuildRangeMs: 0.1,
        },
        betweenProfileDifference: {
          absoluteDiffMs: -35.1,
          absMagnitudeMs: 35.1,
          percentDiff: -60.52,
          medianDiffMs: -35.1,
          interCycleDiffRangeMs: 0.03,
          interCycleDiffStdDevMs: 0.012,
          consistentDirectionAcrossCycles: true,
        },
        outliers: {
          detected: false,
          method: 'MAD-por-perfil',
          evaluatedBlockCount: 7,
          thresholdDeviationFloorMs: 5.0,
          outliers: [],
        },
        instrumentResolution: {
          sampleRateHz: 48000,
          singleSampleMs: 1000 / 48000,
          parabolicSubSampleInterpolationSupported: true,
          observedWithinBlockStdDevMs: 0.115,
          observedWithinBlockRangeMs: 0.3,
          observedBetweenRebuildRangeMs: 0.1,
          ratioWithinRangeToSingleSample: 14.4,
          ratioRebuildRangeToSingleSample: 4.8,
          explanation: '1 muestra @ 48000 Hz = 0.020833 ms.',
        },
      },
      captureIndependenceAudit: {
        allTrialIdsUnique: true,
        totalRecordedTrials: 2,
        distinctTrialIds: 2,
        monotonicallyIncreasingFramesPerContext: true,
        identicalRoundTripMsAcrossTrials: false,
        explanation: 'Todas las tomas tienen trialId único y frames emitStartFrame crecientes.',
      },
      integrity: {
        passed: true,
        initialProfileRestored: true,
        finalProfile: 'balanced',
        finalAudioContextLogicalId: 'main-ctx-#7',
        finalAudioContextState: 'running',
        sharedStreamLive: true,
        sharedStreamId: 'shared-stream-audiobox',
        unexpectedStreamsCount: 0,
        testerConsumersRemaining: 0,
        temporaryNodesDisconnected: true,
        transportStop: true,
        monitorsOff: true,
        auxLoopbackOff: true,
        sampleRatePreserved: true,
        noPendingRebuilds: true,
        checks: [
          { id: 'restore', label: 'Perfil inicial restaurado', passed: true, detail: 'balanced' },
        ],
      },
      warnings: [],
      errors: [],
    };

    const runSpy = vi.fn(async () => fakeTestGReport);
    const testGRunnerFactory = () =>
      ({
        run: runSpy,
        abort: vi.fn(),
        isActive: () => false,
      }) as unknown as ControlledProfileComparisonRunner;

    render(
      React.createElement(ConnectionDiagnosticDialog, {
        open: true,
        diagnostics: createMockDiagnostics({ performanceProfile: 'balanced' }),
        onClose: vi.fn(),
        onRefresh: vi.fn(),
        onConnectAudioDevice: vi.fn(),
        testGRunnerFactory,
      })
    );

    // Must NOT auto-run Test G on mount
    expect(runSpy).not.toHaveBeenCalled();
    expect(screen.queryByTestId('test-g-report-section')).toBeNull();
    // Existing A-F validator button remains intact
    expect(screen.getByTestId('auto-validator-start-btn')).toBeTruthy();

    fireEvent.click(screen.getByTestId('test-g-start-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('test-g-report-section')).toBeTruthy();
    });

    expect(runSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('test-g-verdict-badge').textContent).toContain('LOW_LATENCY_MEJORA');
    expect(screen.getByTestId('test-g-loopback-diag').textContent).toContain('DIAGNÓSTICO DE SEÑAL DE LOOPBACK');
    expect(screen.getByTestId('test-g-diag-signal-received').textContent).toContain('Sí');
    expect(screen.getByTestId('test-g-diag-clipping').textContent).toContain('No');
    expect(screen.getByTestId('test-g-balanced-mean').textContent).toContain('58.00 ms');
    expect(screen.getByTestId('test-g-lowlatency-mean').textContent).toContain('22.90 ms');
    expect(screen.getByTestId('test-g-profile-diff').textContent).toContain('-35.100 ms');
    expect(screen.getByTestId('test-g-cycles-table').textContent).toContain('L → B');

    // Expand per-trial audit table
    expect(screen.queryByTestId('test-g-trials-table')).toBeNull();
    fireEvent.click(screen.getByTestId('test-g-toggle-trials-btn'));
    expect(screen.getByTestId('test-g-trials-table').textContent).toContain('interactive');
    expect(screen.getByTestId('test-g-trials-table').textContent).toContain('22.900');

    // Copy summary button
    fireEvent.click(screen.getByTestId('test-g-copy-summary-btn'));
    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledTimes(1);
    });
    expect(writeTextMock.mock.calls[0][0]).toContain('Veredicto: LOW_LATENCY_MEJORA');
    expect(writeTextMock.mock.calls[0][0]).toContain('Reconstrucciones=6');
  });

  it('Prueba G: permite cancelar desde la interfaz mientras está en curso', async () => {
    const abortSpy = vi.fn();
    let resolveRun!: (report: ControlledProfileComparisonReport) => void;

    const testGRunnerFactory = () =>
      ({
        run: vi.fn(
          async (_ctrl, opts) =>
            new Promise((resolve) => {
              opts.onProgress?.({
                phase: 'measuring-block',
                phaseLabel: 'Midiendo Ciclo 1 Bloque C1-L1 (LOW LATENCY)',
                cycleIndex: 1,
                totalCycles: 3,
                blockIndex: 2,
                totalBlocks: 7,
                activeProfile: 'low-latency',
                trialIndex: 2,
                totalTrials: 5,
                audioContextLogicalId: 'main-ctx-#2',
                latencyHintPassedToConstructor: 'interactive',
                streamId: 'shared-stream-audiobox',
                streamLive: true,
                elapsedMs: 1200,
                recentTrials: [],
                warnings: [],
              });
              resolveRun = resolve;
            })
        ),
        abort: () => {
          abortSpy();
          resolveRun({
            runId: 'test-g-cancelled',
            experimentMode: 'profile-comparison',
            title: 'G. COMPARACIÓN FÍSICA CONTROLADA DE PERFILES',
            startedAtIso: '2026-12-17T10:00:00.000Z',
            completedAtIso: '2026-12-17T10:00:02.000Z',
            durationMs: 2000,
            verdict: 'ABORTADO',
            conclusionHeadline: 'Comparación cancelada por el usuario',
            conclusionDetail: 'Motor restaurado.',
            limitationDetected: false,
            limitationReason: null,
            abortedByUser: true,
            abortReason: 'Cancelado desde UI',
            hardwareContext: {
              inputDeviceId: 'audiobox-go-in',
              inputDeviceLabel: 'PreSonus AudioBox GO',
              outputDeviceId: 'audiobox-go-out',
              outputDeviceLabel: 'AudioBox Out',
              audioBoxDetected: true,
              initialProfile: 'balanced',
              restoredProfile: 'balanced',
              initialAudioContextLogicalId: 'main-ctx-#1',
              sampleRateHz: 48000,
              audioBackend: 'audioworklet',
              sharedStreamId: 'shared-stream-audiobox',
              streamAcquisitionMode: 'shared-engine-stream',
              calibratedGain: 0.12,
              totalRebuildsExecuted: 1,
              distinctAudioContextIds: ['main-ctx-#1', 'main-ctx-#2'],
              distinctStreamIds: ['shared-stream-audiobox'],
              sharedStreamPreservedAcrossAllRebuilds: true,
              extraStreamsOpenedDuringTest: 0,
            },
            calibrationDiagnostic: {
              status: 'APROBADA',
              signalReceived: true,
              signalRms: 0.1,
              signalActiveRms: 0.25,
              noiseFloorRms: 0.0004,
              noiseFloorPeak: 0.0014,
              peak: 0.4,
              truePeak: 0.402,
              minLevel: -0.4,
              maxLevel: 0.4,
              snrDb: 47.9,
              activeSnrDb: 55.9,
              requiredMinSnrDb: 6.0,
              requiredMinPeakVsNoise: 0.008,
              requiredMinCorrelation: 0.55,
              requestedGain: 0.12,
              appliedGain: 0.12,
              validSampleCount: 17280,
              discardedSamples: 24000,
              actualCaptureSampleRate: 48000,
              inputChannelUsed: 'ch 1 (PreSonus AudioBox GO)',
              generatedSignalState: 'chirp-emitted(45ms@gain=0.120,chOut=1)',
              physicalOutputState: 'AudioBox Out · Main Out 1/L · sink=audiobox-go-out (aplicado)',
              correlation: 0.99,
              clipped: false,
              rejectionReason: null,
              suspectedCauseCategory: 'none',
              suggestedSafeGain: null,
              actionableChecklist: [],
              routingVerification: {
                generatorOutputChannel: 1,
                generatorOutputLabel: 'Main Out 1/L (ch 1)',
                outputDeviceId: 'audiobox-go-out',
                outputDeviceLabel: 'AudioBox Out',
                effectiveSinkId: 'audiobox-go-out',
                outputSinkApplied: true,
                usingDefaultSystemOutput: false,
                captureInputChannel: 1,
                captureInputLabel: 'Entrada 1 Mic/Line (ch 1)',
                inputDeviceId: 'audiobox-go-in',
                inputDeviceLabel: 'PreSonus AudioBox GO',
                sharedStreamId: 'shared-stream-audiobox',
                sharedStreamMatchesSelectedInput: true,
                inputChannelCount: 2,
                hadInputSignalBus: true,
                trackSampleRate: 48000,
                contextSampleRate: 48000,
                digitalVsAnalogNote: 'Control digital.',
                verified: true,
                warnings: [],
              },
              attempts: [],
            },
            contextRecords: [],
            blocks: [],
            trials: [],
            profileStats: {
              balanced: {
                profile: 'balanced',
                expectedLatencyHint: 'balanced',
                blockCount: 1,
                validTrialCount: 5,
                totalTrialCount: 5,
                meanMs: 58.0,
                medianMs: 58.0,
                minMs: 57.9,
                maxMs: 58.1,
                stdDevMs: 0.08,
                rangeMs: 0.2,
                blockMeansMs: [58.0],
                baseLatencyValuesMs: [10],
                outputLatencyValuesMs: [40],
              },
              lowLatency: {
                profile: 'low-latency',
                expectedLatencyHint: 'interactive',
                blockCount: 0,
                validTrialCount: 0,
                totalTrialCount: 0,
                meanMs: null,
                medianMs: null,
                minMs: null,
                maxMs: null,
                stdDevMs: null,
                rangeMs: null,
                blockMeansMs: [],
                baseLatencyValuesMs: [],
                outputLatencyValuesMs: [],
              },
            },
            cycles: [],
            aaControlAnalysis: null,
            varianceDecomposition: {
              withinCycleVariability: {
                balancedMeanWithinStdDevMs: 0.08,
                balancedMaxWithinRangeMs: 0.2,
                lowLatencyMeanWithinStdDevMs: null,
                lowLatencyMaxWithinRangeMs: null,
                pooledWithinBlockStdDevMs: 0.08,
                maxWithinBlockRangeMs: 0.2,
              },
              aaRebuildVariability: {
                source: 'unavailable',
                blockIds: ['C1-B1'],
                blockMeansMs: [58.0],
                meanMs: 58.0,
                medianMs: 58.0,
                minMs: 58.0,
                maxMs: 58.0,
                stdDevMs: null,
                rangeMs: null,
                outlierBlockIds: [],
                note: 'Cancelado.',
              },
              betweenRebuildVariability: {
                balancedRebuildMeansMs: [58.0],
                balancedBetweenRebuildRangeMs: null,
                balancedBetweenRebuildStdDevMs: null,
                lowLatencyRebuildMeansMs: [],
                lowLatencyBetweenRebuildRangeMs: null,
                lowLatencyBetweenRebuildStdDevMs: null,
                maxBetweenRebuildRangeMs: null,
              },
              betweenProfileDifference: {
                absoluteDiffMs: null,
                absMagnitudeMs: null,
                percentDiff: null,
                medianDiffMs: null,
                interCycleDiffRangeMs: null,
                interCycleDiffStdDevMs: null,
                consistentDirectionAcrossCycles: false,
              },
              outliers: {
                detected: false,
                method: 'MAD-por-perfil',
                evaluatedBlockCount: 1,
                thresholdDeviationFloorMs: 5.0,
                outliers: [],
              },
              instrumentResolution: {
                sampleRateHz: 48000,
                singleSampleMs: 1000 / 48000,
                parabolicSubSampleInterpolationSupported: true,
                observedWithinBlockStdDevMs: 0.08,
                observedWithinBlockRangeMs: 0.2,
                observedBetweenRebuildRangeMs: null,
                ratioWithinRangeToSingleSample: 9.6,
                ratioRebuildRangeToSingleSample: null,
                explanation: '1 muestra @ 48000 Hz = 0.020833 ms.',
              },
            },
            captureIndependenceAudit: {
              allTrialIdsUnique: true,
              totalRecordedTrials: 0,
              distinctTrialIds: 0,
              monotonicallyIncreasingFramesPerContext: true,
              identicalRoundTripMsAcrossTrials: false,
              explanation: 'Cancelado.',
            },
            integrity: {
              passed: true,
              initialProfileRestored: true,
              finalProfile: 'balanced',
              finalAudioContextLogicalId: 'main-ctx-#3',
              finalAudioContextState: 'running',
              sharedStreamLive: true,
              sharedStreamId: 'shared-stream-audiobox',
              unexpectedStreamsCount: 0,
              testerConsumersRemaining: 0,
              temporaryNodesDisconnected: true,
              transportStop: true,
              monitorsOff: true,
              auxLoopbackOff: true,
              sampleRatePreserved: true,
              noPendingRebuilds: true,
              checks: [
                { id: 'restore', label: 'Perfil inicial restaurado', passed: true, detail: 'balanced' },
              ],
            },
            warnings: [],
            errors: [],
          });
        },
        isActive: () => true,
      }) as unknown as ControlledProfileComparisonRunner;

    render(
      React.createElement(ConnectionDiagnosticDialog, {
        open: true,
        diagnostics: createMockDiagnostics({ performanceProfile: 'balanced' }),
        onClose: vi.fn(),
        onRefresh: vi.fn(),
        onConnectAudioDevice: vi.fn(),
        testGRunnerFactory,
      })
    );

    fireEvent.click(screen.getByTestId('test-g-start-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('test-g-live-status')).toBeTruthy();
      expect(screen.getByTestId('test-g-cancel-btn')).toBeTruthy();
    });
    expect(screen.getByTestId('test-g-live-status').textContent).toContain('interactive');

    fireEvent.click(screen.getByTestId('test-g-cancel-btn'));
    expect(abortSpy).toHaveBeenCalledTimes(1);

    await waitFor(() => {
      expect(screen.getByTestId('test-g-report-section')).toBeTruthy();
    });
    expect(screen.getByTestId('test-g-verdict-badge').textContent).toContain('ABORTADO');
  });

  it('Prueba G: muestra DIAGNÓSTICO DE SEÑAL DE LOOPBACK detallado cuando la calibración falla', async () => {
    const failedCalReport: ControlledProfileComparisonReport = {
      runId: 'test-g-cal-fail',
      experimentMode: 'profile-comparison',
      title: 'G. COMPARACIÓN FÍSICA CONTROLADA DE PERFILES (BALANCED vs LOW LATENCY)',
      startedAtIso: '2026-12-17T10:00:00.000Z',
      completedAtIso: '2026-12-17T10:00:02.000Z',
      durationMs: 2000,
      verdict: 'INVÁLIDO',
      conclusionHeadline: 'Calibración física rechazada antes de iniciar los ciclos comparativos',
      conclusionDetail: 'No se detectó retorno físico válido en Entrada 1 desde Main Out 1/L (SNR activa -2.1 dB < 6.0 dB).',
      limitationDetected: false,
      limitationReason: null,
      abortedByUser: false,
      abortReason: null,
      hardwareContext: {
        inputDeviceId: 'audiobox-go-in',
        inputDeviceLabel: 'PreSonus AudioBox GO (2×2)',
        outputDeviceId: 'audiobox-go-out',
        outputDeviceLabel: 'Speakers (PreSonus AudioBox GO)',
        audioBoxDetected: true,
        initialProfile: 'balanced',
        restoredProfile: 'balanced',
        initialAudioContextLogicalId: 'main-ctx-#1',
        sampleRateHz: 48000,
        audioBackend: 'audioworklet',
        sharedStreamId: 'shared-stream-audiobox',
        streamAcquisitionMode: 'shared-engine-stream',
        calibratedGain: null,
        totalRebuildsExecuted: 0,
        distinctAudioContextIds: ['main-ctx-#1'],
        distinctStreamIds: ['shared-stream-audiobox'],
        sharedStreamPreservedAcrossAllRebuilds: true,
        extraStreamsOpenedDuringTest: 0,
      },
      calibrationDiagnostic: {
        status: 'RECHAZADA',
        signalReceived: false,
        signalRms: 0.0021,
        signalActiveRms: 0.0024,
        noiseFloorRms: 0.0031,
        noiseFloorPeak: 0.0112,
        peak: 0.0072,
        truePeak: 0.0075,
        minLevel: -0.0071,
        maxLevel: 0.0072,
        snrDb: -3.38,
        activeSnrDb: -2.22,
        requiredMinSnrDb: 6.0,
        requiredMinPeakVsNoise: 0.0202,
        requiredMinCorrelation: 0.55,
        requestedGain: 0.5,
        appliedGain: 0.5,
        validSampleCount: 17280,
        discardedSamples: 24000,
        actualCaptureSampleRate: 48000,
        inputChannelUsed: 'ch 1 (PreSonus AudioBox GO (2×2))',
        generatedSignalState: 'chirp-emitted(45ms@gain=0.500,chOut=1)',
        physicalOutputState: 'Speakers (PreSonus AudioBox GO) · Main Out 1/L · sink=audiobox-go-out (aplicado)',
        correlation: 0.142,
        clipped: false,
        rejectionReason: 'No se detectó retorno físico válido en Entrada 1 desde Main Out 1/L.',
        suspectedCauseCategory: 'no-return-or-routing',
        suggestedSafeGain: null,
        actionableChecklist: [
          'Verificá el cable físico TRS/TS entre Main Out 1/L y Entrada 1.',
          'Confirmá la perilla Mixer en Playback y ganancia de Entrada 1 abierta.',
        ],
        routingVerification: {
          generatorOutputChannel: 1,
          generatorOutputLabel: 'Main Out 1/L (ch 1)',
          outputDeviceId: 'audiobox-go-out',
          outputDeviceLabel: 'Speakers (PreSonus AudioBox GO)',
          effectiveSinkId: 'audiobox-go-out',
          outputSinkApplied: true,
          usingDefaultSystemOutput: false,
          captureInputChannel: 1,
          captureInputLabel: 'Entrada 1 Mic/Line (ch 1)',
          inputDeviceId: 'audiobox-go-in',
          inputDeviceLabel: 'PreSonus AudioBox GO (2×2)',
          sharedStreamId: 'shared-stream-audiobox',
          sharedStreamMatchesSelectedInput: true,
          inputChannelCount: 2,
          hadInputSignalBus: true,
          trackSampleRate: 48000,
          contextSampleRate: 48000,
          digitalVsAnalogNote: 'Control digital.',
          verified: true,
          warnings: [],
        },
        attempts: [
          {
            attemptIndex: 1,
            requestedGain: 0.12,
            appliedGain: 0.12,
            valid: false,
            invalidReason: 'no-signal',
            invalidDetail: 'Ausencia de señal de retorno.',
            signalRms: 0.0021,
            signalActiveRms: 0.0024,
            noiseFloorRms: 0.0031,
            noiseFloorPeak: 0.0112,
            peak: 0.006,
            truePeak: 0.0062,
            minLevel: -0.006,
            maxLevel: 0.006,
            snrDb: -3.3,
            activeSnrDb: -2.2,
            requiredMinSnrDb: 6.0,
            requiredPeakRatioVsNoise: 1.8,
            requiredMinCorrelation: 0.55,
            validSampleCount: 17280,
            discardedSamples: 24000,
            captureSampleRate: 48000,
            inputChannelIndex: 0,
            inputChannelCount: 2,
            outputChannelIndex: 0,
            generatedSignalState: 'chirp-emitted(45ms@gain=0.120,chOut=1)',
            physicalOutputState: 'Speakers (PreSonus AudioBox GO)',
            correlation: 0.12,
            secondaryPeakCorrelation: 0.09,
            peakToSecondaryMargin: 0.03,
            clipped: false,
            rejectionReason: 'Ausencia de señal de retorno.',
          },
        ],
      },
      contextRecords: [],
      blocks: [],
      trials: [],
      profileStats: {
        balanced: {
          profile: 'balanced',
          expectedLatencyHint: 'balanced',
          blockCount: 0,
          validTrialCount: 0,
          totalTrialCount: 0,
          meanMs: null,
          medianMs: null,
          minMs: null,
          maxMs: null,
          stdDevMs: null,
          rangeMs: null,
          blockMeansMs: [],
          baseLatencyValuesMs: [],
          outputLatencyValuesMs: [],
        },
        lowLatency: {
          profile: 'low-latency',
          expectedLatencyHint: 'interactive',
          blockCount: 0,
          validTrialCount: 0,
          totalTrialCount: 0,
          meanMs: null,
          medianMs: null,
          minMs: null,
          maxMs: null,
          stdDevMs: null,
          rangeMs: null,
          blockMeansMs: [],
          baseLatencyValuesMs: [],
          outputLatencyValuesMs: [],
        },
      },
      cycles: [],
      aaControlAnalysis: null,
      varianceDecomposition: {
        withinCycleVariability: {
          balancedMeanWithinStdDevMs: null,
          balancedMaxWithinRangeMs: null,
          lowLatencyMeanWithinStdDevMs: null,
          lowLatencyMaxWithinRangeMs: null,
          pooledWithinBlockStdDevMs: null,
          maxWithinBlockRangeMs: null,
        },
        aaRebuildVariability: {
          source: 'unavailable',
          blockIds: [],
          blockMeansMs: [],
          meanMs: null,
          medianMs: null,
          minMs: null,
          maxMs: null,
          stdDevMs: null,
          rangeMs: null,
          outlierBlockIds: [],
          note: 'Sin bloques.',
        },
        betweenRebuildVariability: {
          balancedRebuildMeansMs: [],
          balancedBetweenRebuildRangeMs: null,
          balancedBetweenRebuildStdDevMs: null,
          lowLatencyRebuildMeansMs: [],
          lowLatencyBetweenRebuildRangeMs: null,
          lowLatencyBetweenRebuildStdDevMs: null,
          maxBetweenRebuildRangeMs: null,
        },
        betweenProfileDifference: {
          absoluteDiffMs: null,
          absMagnitudeMs: null,
          percentDiff: null,
          medianDiffMs: null,
          interCycleDiffRangeMs: null,
          interCycleDiffStdDevMs: null,
          consistentDirectionAcrossCycles: false,
        },
        outliers: {
          detected: false,
          method: 'MAD-por-perfil',
          evaluatedBlockCount: 0,
          thresholdDeviationFloorMs: 5.0,
          outliers: [],
        },
        instrumentResolution: {
          sampleRateHz: 48000,
          singleSampleMs: 1000 / 48000,
          parabolicSubSampleInterpolationSupported: true,
          observedWithinBlockStdDevMs: null,
          observedWithinBlockRangeMs: null,
          observedBetweenRebuildRangeMs: null,
          ratioWithinRangeToSingleSample: null,
          ratioRebuildRangeToSingleSample: null,
          explanation: 'Sin datos.',
        },
      },
      captureIndependenceAudit: {
        allTrialIdsUnique: true,
        totalRecordedTrials: 0,
        distinctTrialIds: 0,
        monotonicallyIncreasingFramesPerContext: true,
        identicalRoundTripMsAcrossTrials: false,
        explanation: 'Sin tomas.',
      },
      integrity: {
        passed: true,
        initialProfileRestored: true,
        finalProfile: 'balanced',
        finalAudioContextLogicalId: 'main-ctx-#1',
        finalAudioContextState: 'running',
        sharedStreamLive: true,
        sharedStreamId: 'shared-stream-audiobox',
        unexpectedStreamsCount: 0,
        testerConsumersRemaining: 0,
        temporaryNodesDisconnected: true,
        transportStop: true,
        monitorsOff: true,
        auxLoopbackOff: true,
        sampleRatePreserved: true,
        noPendingRebuilds: true,
        checks: [{ id: 'restore', label: 'Perfil inicial restaurado', passed: true, detail: 'balanced' }],
      },
      warnings: [],
      errors: ['No se detectó retorno físico válido en Entrada 1 desde Main Out 1/L.'],
    };

    const testGRunnerFactory = () =>
      ({
        run: vi.fn(async () => failedCalReport),
        abort: vi.fn(),
        isActive: () => false,
      }) as unknown as ControlledProfileComparisonRunner;

    render(
      React.createElement(ConnectionDiagnosticDialog, {
        open: true,
        diagnostics: createMockDiagnostics({ performanceProfile: 'balanced' }),
        onClose: vi.fn(),
        onRefresh: vi.fn(),
        onConnectAudioDevice: vi.fn(),
        testGRunnerFactory,
      })
    );

    fireEvent.click(screen.getByTestId('test-g-start-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('test-g-loopback-diag')).toBeTruthy();
    });

    expect(screen.getByTestId('test-g-verdict-badge').textContent).toContain('INVÁLIDO');
    expect(screen.getByTestId('test-g-diag-status').textContent).toContain('RECHAZADA');
    expect(screen.getByTestId('test-g-diag-signal-received').textContent).toContain('No');
    expect(screen.getByTestId('test-g-diag-snr').textContent).toContain('-2.22 dB');
    expect(screen.getByTestId('test-g-diag-snr').textContent).toContain('6.0 dB');
    expect(screen.getByTestId('test-g-diag-rejection-reason').textContent).toContain(
      'No se detectó retorno físico válido'
    );
    expect(screen.getByTestId('test-g-diag-checklist').textContent).toContain('Main Out 1/L');
    expect(screen.getByTestId('test-g-diag-attempts-table')).toBeTruthy();
  });
});

describe('Intervención 11 — ESTADO DE ENTRADAS EXTERNAS antes de la Prueba G', () => {
  const enginesToDispose: AudioEngine[] = [];

  afterEach(() => {
    cleanup();
    while (enginesToDispose.length > 0) {
      enginesToDispose.pop()?.dispose();
    }
  });

  it('muestra los tres estados posibles (SIN CANALES EXTERNOS ACTIVOS, CANALES EXTERNOS ACTIVOS y ESTADO NO DISPONIBLE) sin asumir 0 cuando no está disponible', () => {
    const diagBase = createMockDiagnostics({ performanceProfile: 'balanced' });

    // 1. ESTADO NO DISPONIBLE (sin activeExternalInputChannels; nunca asume 0)
    const { rerender } = render(
      React.createElement(ConnectionDiagnosticDialog, {
        open: true,
        diagnostics: diagBase,
        onClose: vi.fn(),
        onRefresh: vi.fn(),
        onConnectAudioDevice: vi.fn(),
        onCheckPhysicalLoopbackSafety: () => ({ safe: true, reasons: [] }),
      })
    );

    expect(screen.getByTestId('test-g-external-inputs-section').textContent).toContain(
      'ESTADO DE ENTRADAS EXTERNAS'
    );
    expect(screen.getByTestId('test-g-external-inputs-status-badge').textContent).toBe(
      'ESTADO NO DISPONIBLE'
    );
    expect(screen.getByTestId('test-g-external-inputs-exists').textContent).toBe('No disponible');
    expect(screen.getByTestId('test-g-external-inputs-count').textContent).toBe('No disponible');
    expect(screen.getByTestId('test-g-external-inputs-unavailable-note')).toBeTruthy();

    // 2. SIN CANALES EXTERNOS ACTIVOS
    rerender(
      React.createElement(ConnectionDiagnosticDialog, {
        open: true,
        diagnostics: {
          ...diagBase,
          channels: [
            { ...diagBase.channels[0], inputSelect: 'tape', mute: false, fader: 0.75 },
          ],
        },
        onClose: vi.fn(),
        onRefresh: vi.fn(),
        onConnectAudioDevice: vi.fn(),
        onCheckPhysicalLoopbackSafety: () => ({
          safe: true,
          reasons: [],
          activeExternalInputChannels: [],
          activeExternalInputChannelDetails: [],
        }),
      })
    );

    expect(screen.getByTestId('test-g-external-inputs-status-badge').textContent).toBe(
      'SIN CANALES EXTERNOS ACTIVOS'
    );
    expect(screen.getByTestId('test-g-external-inputs-exists').textContent).toBe('No');
    expect(screen.getByTestId('test-g-external-inputs-count').textContent).toBe('0');
    expect(screen.queryByTestId('test-g-external-inputs-warning')).toBeNull();
    expect((screen.getByTestId('test-g-start-btn') as HTMLButtonElement).disabled).toBe(false);

    // 3. CANALES EXTERNOS ACTIVOS — REVISAR ANTES DE CONTINUAR
    rerender(
      React.createElement(ConnectionDiagnosticDialog, {
        open: true,
        diagnostics: {
          ...diagBase,
          channels: [
            {
              ...diagBase.channels[0],
              channelIndex: 0,
              channelNumber: 1,
              inputSelect: 'mic-line',
              assignedInputLabel: '1 Mic/Line',
              mute: false,
              fader: 0.75,
            },
            {
              ...diagBase.channels[0],
              channelIndex: 4,
              channelNumber: 5,
              inputSelect: 'line-b',
              assignedInputLabel: 'Line B 5',
              mute: false,
              fader: 0.42,
            },
          ],
        },
        onClose: vi.fn(),
        onRefresh: vi.fn(),
        onConnectAudioDevice: vi.fn(),
        onCheckPhysicalLoopbackSafety: () => ({
          safe: true,
          reasons: [],
          activeExternalInputChannels: [1, 5],
          activeExternalInputChannelDetails: [
            {
              channelNumber: 1,
              channelIndex: 0,
              channelName: 'CH 1',
              inputSelect: 'mic-line' as const,
              mute: false,
              fader: 0.75,
            },
            {
              channelNumber: 5,
              channelIndex: 4,
              channelName: 'CH 5',
              inputSelect: 'line-b' as const,
              mute: false,
              fader: 0.42,
            },
          ],
        }),
      })
    );

    expect(screen.getByTestId('test-g-external-inputs-status-badge').textContent).toBe(
      'CANALES EXTERNOS ACTIVOS — REVISAR ANTES DE CONTINUAR'
    );
    expect(screen.getByTestId('test-g-external-inputs-exists').textContent).toBe('Sí');
    expect(screen.getByTestId('test-g-external-inputs-count').textContent).toBe('2');
    const listText = screen.getByTestId('test-g-external-inputs-list').textContent ?? '';
    expect(listText).toContain('CH 1');
    expect(listText).toContain('mic-line');
    expect(listText).toContain('0.75 (75%)');
    expect(listText).toContain('CH 5');
    expect(listText).toContain('line-b');
    expect(listText).toContain('0.42 (42%)');
    expect(listText).toContain('OFF');
    expect(screen.getByTestId('test-g-external-inputs-warning')).toBeTruthy();
    expect((screen.getByTestId('test-g-start-btn') as HTMLButtonElement).disabled).toBe(true);
  });

  it('evita ejecución accidental antes de revisar y vuelve a comprobar el estado antes de iniciar la Prueba G', async () => {
    const runSpy = vi.fn();
    const testGRunnerFactory = () =>
      ({
        run: runSpy,
        abort: vi.fn(),
        isActive: () => false,
      }) as unknown as ControlledProfileComparisonRunner;

    let liveChannels: Array<{
      channelNumber: number;
      channelIndex: number;
      channelName: string;
      inputSelect: 'mic-line' | 'line' | 'line-b';
      mute: boolean;
      fader: number;
    }> = [
      {
        channelNumber: 1,
        channelIndex: 0,
        channelName: 'CH 1',
        inputSelect: 'mic-line',
        mute: false,
        fader: 0.75,
      },
    ];

    const checkSafetyMock = vi.fn(() => ({
      safe: true,
      reasons: [],
      activeExternalInputChannels: liveChannels.map((c) => c.channelNumber),
      activeExternalInputChannelDetails: liveChannels,
    }));

    const diagBase = createMockDiagnostics({ performanceProfile: 'balanced' });

    render(
      React.createElement(ConnectionDiagnosticDialog, {
        open: true,
        diagnostics: diagBase,
        onClose: vi.fn(),
        onRefresh: vi.fn(),
        onConnectAudioDevice: vi.fn(),
        onCheckPhysicalLoopbackSafety: checkSafetyMock,
        testGRunnerFactory,
      })
    );

    const startBtn = screen.getByTestId('test-g-start-btn') as HTMLButtonElement;
    expect(startBtn.disabled).toBe(true);
    fireEvent.click(startBtn);
    expect(runSpy).not.toHaveBeenCalled();

    // User reviews and checks confirmation
    const ackCheckbox = screen.getByTestId(
      'test-g-external-inputs-ack-checkbox'
    ) as HTMLInputElement;
    fireEvent.click(ackCheckbox);
    expect(startBtn.disabled).toBe(false);

    // Before clicking start, another external channel becomes active on the engine
    liveChannels = [
      ...liveChannels,
      {
        channelNumber: 2,
        channelIndex: 1,
        channelName: 'CH 2',
        inputSelect: 'line',
        mute: false,
        fader: 0.65,
      },
    ];

    fireEvent.click(startBtn);

    await waitFor(() => {
      expect(screen.getByTestId('test-g-external-inputs-count').textContent).toBe('2');
    });
    expect(screen.getByTestId('test-g-external-inputs-list').textContent).toContain('CH 2');
    expect(screen.getByTestId('test-g-external-inputs-list').textContent).toContain('line');
    expect(runSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId('test-g-runtime-error').textContent).toContain(
      'ESTADO DE ENTRADAS EXTERNAS'
    );
    expect((screen.getByTestId('test-g-start-btn') as HTMLButtonElement).disabled).toBe(true);
  });

  it('obtiene el estado real desde AudioEngine sin valores simulados ni alterar inputs, mute, faders o routing', () => {
    const mediaDevices: MediaDevicesLike = {
      enumerateDevices: vi.fn(async () => [
        {
          deviceId: 'audiobox-go-in',
          kind: 'audioinput',
          label: 'PreSonus AudioBox GO',
          groupId: 'grp-1',
        } as MediaDeviceInfo,
      ]),
      getUserMedia: vi.fn(),
    };

    const engine = new AudioEngine(undefined, {
      machineId: 'tascam-246',
      sampleRate: 48000,
      mediaDevices,
    });
    enginesToDispose.push(engine);

    const runSpy = vi.fn();
    const testGRunnerFactory = () =>
      ({
        run: runSpy,
        abort: vi.fn(),
        isActive: () => false,
      }) as unknown as ControlledProfileComparisonRunner;

    const buildController = () => ({
      getDiagnostics: () => engine.getConnectionDiagnostics(),
      getSnapshot: () => engine.getSnapshot(),
      getMainAudioContext: () => engine.getMainAudioContext(),
      checkSafety: () => engine.checkPhysicalLoopbackSafety(),
      getControlledReinitStatus: () => engine.getControlledReinitStatus(),
      setPerformanceProfile: async (p: PerformanceProfileId) => engine.setPerformanceProfile(p),
      getPerformanceProfile: () => engine.getPerformanceProfile(),
    });

    const diagInitial = engine.getConnectionDiagnostics();
    // Provide a physical device descriptor so panel is interactive without simulating channel states
    const withDevice = (d: ConnectionDiagnosticsSnapshot): ConnectionDiagnosticsSnapshot => ({
      ...d,
      detectedInputs: d.detectedInputs.length > 0
        ? d.detectedInputs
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
    });

    const { rerender } = render(
      React.createElement(ConnectionDiagnosticDialog, {
        open: true,
        diagnostics: withDevice(diagInitial),
        onClose: vi.fn(),
        onRefresh: vi.fn(),
        onConnectAudioDevice: vi.fn(),
        onCheckPhysicalLoopbackSafety: () => engine.checkPhysicalLoopbackSafety(),
        hardwareValidatorController: buildController(),
        testGRunnerFactory,
      })
    );

    // Default Tascam 246 channels: 1-4 'tape', 5-6 'off' -> 0 active external channels
    expect(screen.getByTestId('test-g-external-inputs-status-badge').textContent).toBe(
      'SIN CANALES EXTERNOS ACTIVOS'
    );
    expect(screen.getByTestId('test-g-external-inputs-exists').textContent).toBe('No');
    expect(screen.getByTestId('test-g-external-inputs-count').textContent).toBe('0');
    expect(runSpy).not.toHaveBeenCalled();

    // Activate CH 1 (mic-line) and CH 6 (line-b) in the real AudioEngine
    const ch0 = engine.getSnapshot().session.mixer.channels[0];
    const ch5 = engine.getSnapshot().session.mixer.channels[5];
    engine.updateChannel(0, { ...ch0, inputSelect: 'mic-line', mute: false, fader: 0.8 });
    engine.updateChannel(5, { ...ch5, inputSelect: 'line-b', mute: false, fader: 0.55 });

    rerender(
      React.createElement(ConnectionDiagnosticDialog, {
        open: true,
        diagnostics: withDevice(engine.getConnectionDiagnostics()),
        onClose: vi.fn(),
        onRefresh: vi.fn(),
        onConnectAudioDevice: vi.fn(),
        onCheckPhysicalLoopbackSafety: () => engine.checkPhysicalLoopbackSafety(),
        hardwareValidatorController: buildController(),
        testGRunnerFactory,
      })
    );

    expect(screen.getByTestId('test-g-external-inputs-status-badge').textContent).toBe(
      'CANALES EXTERNOS ACTIVOS — REVISAR ANTES DE CONTINUAR'
    );
    expect(screen.getByTestId('test-g-external-inputs-exists').textContent).toBe('Sí');
    expect(screen.getByTestId('test-g-external-inputs-count').textContent).toBe('2');
    const listText = screen.getByTestId('test-g-external-inputs-list').textContent ?? '';
    expect(listText).toContain('CH 1');
    expect(listText).toContain('mic-line');
    expect(listText).toContain('0.80 (80%)');
    expect(listText).toContain('CH 6');
    expect(listText).toContain('line-b');
    expect(listText).toContain('0.55 (55%)');
    expect((screen.getByTestId('test-g-start-btn') as HTMLButtonElement).disabled).toBe(true);

    // Verify UI did NOT auto-modify any channel inputSelect, mute, fader, or monitoringMode
    const afterSnap = engine.getSnapshot();
    expect(afterSnap.session.mixer.channels[0].inputSelect).toBe('mic-line');
    expect(afterSnap.session.mixer.channels[0].mute).toBe(false);
    expect(afterSnap.session.mixer.channels[0].fader).toBeCloseTo(0.8, 5);
    expect(afterSnap.session.mixer.channels[5].inputSelect).toBe('line-b');
    expect(afterSnap.session.mixer.channels[5].mute).toBe(false);
    expect(afterSnap.session.mixer.channels[5].fader).toBeCloseTo(0.55, 5);

    // Muting CH 1 and closing CH 6 fader in real engine updates live status via refresh button
    engine.updateChannel(0, { ...afterSnap.session.mixer.channels[0], mute: true });
    engine.updateChannel(5, { ...afterSnap.session.mixer.channels[5], fader: 0 });
    fireEvent.click(screen.getByTestId('test-g-external-inputs-refresh-btn'));

    expect(screen.getByTestId('test-g-external-inputs-status-badge').textContent).toBe(
      'SIN CANALES EXTERNOS ACTIVOS'
    );
    expect(screen.getByTestId('test-g-external-inputs-count').textContent).toBe('0');
    expect((screen.getByTestId('test-g-start-btn') as HTMLButtonElement).disabled).toBe(false);
    expect(runSpy).not.toHaveBeenCalled();
  });
});

describe('Intervención 13 — Control A/A independiente y telemetría temporal avanzada en UI', () => {
  afterEach(() => {
    cleanup();
  });

  it('ejecuta Control A/A (BALANCED ×3) separado de Prueba G, muestra telemetría por contexto y pasa aaBaselineReport a Prueba G', async () => {
    const fakeAaReport: ControlledProfileComparisonReport = {
      runId: 'test-aa-ui-001',
      experimentMode: 'aa-rebuild-control',
      title: 'CONTROL A/A — VARIABILIDAD DE RECONSTRUCCIONES SIN CAMBIO DE PERFIL (BALANCED → BALANCED → BALANCED)',
      startedAtIso: '2026-12-17T10:00:00.000Z',
      completedAtIso: '2026-12-17T10:00:06.000Z',
      durationMs: 6000,
      verdict: 'AA_ESTABLE',
      conclusionHeadline: 'Control A/A estable: rango entre reconstrucciones BALANCED=0.320 ms (≤ 2.00 ms)',
      conclusionDetail: '3 reconstrucciones reales BALANCED→BALANCED con stream preservado.',
      limitationDetected: false,
      limitationReason: null,
      abortedByUser: false,
      abortReason: null,
      hardwareContext: {
        inputDeviceId: 'audiobox-go-in',
        inputDeviceLabel: 'PreSonus AudioBox GO',
        outputDeviceId: 'audiobox-go-out',
        outputDeviceLabel: 'Speakers (PreSonus AudioBox GO)',
        audioBoxDetected: true,
        initialProfile: 'balanced',
        restoredProfile: 'balanced',
        initialAudioContextLogicalId: 'main-ctx-#1',
        sampleRateHz: 48000,
        audioBackend: 'audioworklet',
        sharedStreamId: 'shared-stream-audiobox',
        streamAcquisitionMode: 'shared-engine-stream',
        calibratedGain: 0.14,
        totalRebuildsExecuted: 4,
        distinctAudioContextIds: ['main-ctx-#1', 'main-ctx-#2', 'main-ctx-#3', 'main-ctx-#4'],
        distinctStreamIds: ['shared-stream-audiobox'],
        sharedStreamPreservedAcrossAllRebuilds: true,
        extraStreamsOpenedDuringTest: 0,
      },
      calibrationDiagnostic: {
        status: 'APROBADA',
        signalReceived: true,
        signalRms: 0.1,
        signalActiveRms: 0.28,
        noiseFloorRms: 0.0004,
        noiseFloorPeak: 0.0012,
        peak: 0.4,
        truePeak: 0.401,
        minLevel: -0.4,
        maxLevel: 0.4,
        snrDb: 48,
        activeSnrDb: 56,
        requiredMinSnrDb: 6,
        requiredMinPeakVsNoise: 0.008,
        requiredMinCorrelation: 0.55,
        requestedGain: 0.14,
        appliedGain: 0.14,
        validSampleCount: 17280,
        discardedSamples: 24000,
        actualCaptureSampleRate: 48000,
        inputChannelUsed: 'ch 1',
        generatedSignalState: 'chirp-emitted',
        physicalOutputState: 'AudioBox Out',
        correlation: 0.995,
        clipped: false,
        rejectionReason: null,
        suspectedCauseCategory: 'none',
        suggestedSafeGain: null,
        actionableChecklist: [],
        routingVerification: {
          generatorOutputChannel: 1,
          generatorOutputLabel: 'Main Out 1/L',
          outputDeviceId: 'audiobox-go-out',
          outputDeviceLabel: 'Speakers (PreSonus AudioBox GO)',
          effectiveSinkId: 'audiobox-go-out',
          outputSinkApplied: true,
          usingDefaultSystemOutput: false,
          captureInputChannel: 1,
          captureInputLabel: 'Entrada 1',
          inputDeviceId: 'audiobox-go-in',
          inputDeviceLabel: 'PreSonus AudioBox GO',
          sharedStreamId: 'shared-stream-audiobox',
          sharedStreamMatchesSelectedInput: true,
          inputChannelCount: 2,
          hadInputSignalBus: true,
          trackSampleRate: 48000,
          contextSampleRate: 48000,
          digitalVsAnalogNote: 'Control digital.',
          verified: true,
          warnings: [],
        },
        attempts: [],
      },
      contextRecords: [
        {
          blockId: 'AA-B1',
          cycleIndex: 1,
          previousAudioContextLogicalId: 'main-ctx-#1',
          audioContextLogicalId: 'main-ctx-#2',
          rebuiltBeforeBlock: true,
          requestedProfile: 'balanced',
          appliedProfile: 'balanced',
          expectedLatencyHint: 'balanced',
          latencyHintPassedToConstructor: 'balanced',
          appliedLatencyHint: 'balanced',
          sampleRateHz: 48000,
          trackSampleRateHz: 48000,
          baseLatencyMs: 10,
          baseLatencyUnavailableReason: null,
          outputLatencyMs: null,
          outputLatencySource: 'unavailable',
          outputLatencyUnavailableReason: 'AudioContext.outputLatency no expuesto o no finito en este navegador',
          outputTimestamp: {
            available: true,
            valid: false,
            contextTime: null,
            performanceTime: null,
            reason: 'getOutputTimestamp() devolvió contextTime no finito o null',
          },
          contextCurrentTimeSec: 0.42,
          currentTimeMinusOutputTimestampContextTimeMs: null,
          currentTimeMinusOutputTimestampNote:
            'Telemetría diagnóstica del reloj WebAudio (ctx.currentTime - getOutputTimestamp().contextTime); NO representa RTL físico DAC+ADC directa.',
          createdAtIso: '2026-12-17T10:00:01.000Z',
          createdPerfMs: 1000,
          resumedAtIso: '2026-12-17T10:00:01.020Z',
          resumedPerfMs: 1020,
          resumeUnavailableReason: null,
          setSinkIdCalled: true,
          setSinkIdApplied: true,
          setSinkIdAtIso: '2026-12-17T10:00:01.035Z',
          setSinkIdPerfMs: 1035,
          setSinkIdUnavailableReason: null,
          firstEmissionAtIso: '2026-12-17T10:00:01.280Z',
          firstEmissionPerfMs: 1280,
          elapsedCreationToFirstEmissionMs: 280,
          elapsedCreationToFirstEmissionSource: 'perf-monotonic',
          elapsedCreationToFirstEmissionUnavailableReason: null,
          sharedStreamId: 'shared-stream-audiobox',
          streamPreservedAcrossRebuild: true,
          engineBoundMediaStreamSourceCount: 1,
          testerBoundMediaStreamSourceCount: 1,
          boundMediaStreamSourceCount: 2,
          boundMediaStreamSourceUnavailableReason: null,
        },
      ],
      blocks: [],
      trials: [
        {
          trialId: 'AA-B1-t1',
          cycleIndex: 1,
          blockId: 'AA-B1',
          trialIndex: 1,
          timestampIso: '2026-12-17T10:00:01.500Z',
          audioContextLogicalId: 'main-ctx-#2',
          streamId: 'shared-stream-audiobox',
          requestedProfile: 'balanced',
          latencyHintPassedToConstructor: 'balanced',
          appliedLatencyHint: 'balanced',
          usedConstructorFallbackWithoutOptions: false,
          baseLatencyMs: 10,
          baseLatencyUnavailableReason: null,
          outputLatencyMs: null,
          outputLatencySource: 'unavailable',
          outputLatencyUnavailableReason: 'AudioContext.outputLatency no expuesto o no finito en este navegador',
          contextSampleRate: 48000,
          trackSampleRate: 48000,
          correlation: 0.995,
          integerLagSamples: 4203,
          fractionalLagSamples: 4203.125432,
          fractionalLagSamplesFixed6: '4203.125432',
          peakPosition: { integerLagSamples: 4203, fractionalLagSamples: 4203.125432 },
          roundTripSamples: 4203.125432,
          roundTripMs: 87.565113,
          emitStartFrame: 48000,
          capturePeak: 0.41,
          captureRms: 0.11,
          valid: true,
          invalidReason: null,
          invalidDetail: null,
        },
      ],
      profileStats: {
        balanced: {
          profile: 'balanced',
          expectedLatencyHint: 'balanced',
          blockCount: 3,
          validTrialCount: 15,
          totalTrialCount: 15,
          meanMs: 87.56,
          medianMs: 87.56,
          minMs: 87.4,
          maxMs: 87.72,
          stdDevMs: 0.12,
          rangeMs: 0.32,
          blockMeansMs: [87.42, 87.56, 87.72],
          baseLatencyValuesMs: [10],
          outputLatencyValuesMs: [],
        },
        lowLatency: {
          profile: 'low-latency',
          expectedLatencyHint: 'interactive',
          blockCount: 0,
          validTrialCount: 0,
          totalTrialCount: 0,
          meanMs: null,
          medianMs: null,
          minMs: null,
          maxMs: null,
          stdDevMs: null,
          rangeMs: null,
          blockMeansMs: [],
          baseLatencyValuesMs: [],
          outputLatencyValuesMs: [],
        },
      },
      cycles: [],
      aaControlAnalysis: {
        sequenceLabel: 'BALANCED → BALANCED → BALANCED',
        blockCount: 3,
        completedBlocks: 3,
        distinctContextCount: 3,
        allRebuildsDistinctContexts: true,
        sharedStreamPreserved: true,
        overallMeanMs: 87.56,
        overallMedianMs: 87.56,
        betweenRebuildRangeMs: 0.32,
        betweenRebuildStdDevMs: 0.12,
        pooledWithinBlockStdDevMs: 0.05,
        stableRebuildsThresholdMs: 2.0,
        stableRebuildsConfirmed: true,
        outliersDetected: false,
      },
      varianceDecomposition: {
        withinCycleVariability: {
          balancedMeanWithinStdDevMs: 0.05,
          balancedMaxWithinRangeMs: 0.1,
          lowLatencyMeanWithinStdDevMs: null,
          lowLatencyMaxWithinRangeMs: null,
          pooledWithinBlockStdDevMs: 0.05,
          maxWithinBlockRangeMs: 0.1,
        },
        aaRebuildVariability: {
          source: 'measured-aa-run',
          blockIds: ['AA-B1', 'AA-B2', 'AA-B3'],
          blockMeansMs: [87.42, 87.56, 87.72],
          meanMs: 87.56,
          medianMs: 87.56,
          minMs: 87.42,
          maxMs: 87.72,
          stdDevMs: 0.12,
          rangeMs: 0.3,
          outlierBlockIds: [],
          note: 'Medición directa A/A.',
        },
        betweenRebuildVariability: {
          balancedRebuildMeansMs: [87.42, 87.56, 87.72],
          balancedBetweenRebuildRangeMs: 0.3,
          balancedBetweenRebuildStdDevMs: 0.12,
          lowLatencyRebuildMeansMs: [],
          lowLatencyBetweenRebuildRangeMs: null,
          lowLatencyBetweenRebuildStdDevMs: null,
          maxBetweenRebuildRangeMs: 0.3,
        },
        betweenProfileDifference: {
          absoluteDiffMs: null,
          absMagnitudeMs: null,
          percentDiff: null,
          medianDiffMs: null,
          interCycleDiffRangeMs: null,
          interCycleDiffStdDevMs: null,
          consistentDirectionAcrossCycles: false,
        },
        outliers: {
          detected: false,
          method: 'MAD-por-perfil',
          evaluatedBlockCount: 3,
          thresholdDeviationFloorMs: 5.0,
          outliers: [],
        },
        instrumentResolution: {
          sampleRateHz: 48000,
          singleSampleMs: 1000 / 48000,
          parabolicSubSampleInterpolationSupported: true,
          observedWithinBlockStdDevMs: 0.05,
          observedWithinBlockRangeMs: 0.1,
          observedBetweenRebuildRangeMs: 0.3,
          ratioWithinRangeToSingleSample: 4.8,
          ratioRebuildRangeToSingleSample: 14.4,
          explanation: '1 muestra @ 48000 Hz = 0.020833 ms.',
        },
      },
      captureIndependenceAudit: {
        allTrialIdsUnique: true,
        totalRecordedTrials: 1,
        distinctTrialIds: 1,
        monotonicallyIncreasingFramesPerContext: true,
        identicalRoundTripMsAcrossTrials: false,
        explanation: '1 toma válida.',
      },
      integrity: {
        passed: true,
        initialProfileRestored: true,
        finalProfile: 'balanced',
        finalAudioContextLogicalId: 'main-ctx-#4',
        finalAudioContextState: 'running',
        sharedStreamLive: true,
        sharedStreamId: 'shared-stream-audiobox',
        unexpectedStreamsCount: 0,
        testerConsumersRemaining: 0,
        temporaryNodesDisconnected: true,
        transportStop: true,
        monitorsOff: true,
        auxLoopbackOff: true,
        sampleRatePreserved: true,
        noPendingRebuilds: true,
        checks: [{ id: 'restore', label: 'Perfil inicial restaurado', passed: true, detail: 'balanced' }],
      },
      warnings: [],
      errors: [],
    };

    const runAaSpy = vi.fn(async () => fakeAaReport);
    const runGSpy = vi.fn(
      async (
        _controller: unknown,
        _options?: { aaBaselineReport?: ControlledProfileComparisonReport | null }
      ) => ({
        ...fakeAaReport,
        runId: 'test-g-ui-after-aa',
        experimentMode: 'profile-comparison' as const,
        title: 'G. COMPARACIÓN FÍSICA CONTROLADA DE PERFILES (BALANCED vs LOW LATENCY)',
        verdict: 'INCONCLUSO' as const,
        aaControlAnalysis: null,
      })
    );

    const testGRunnerFactory = () =>
      ({
        runAaControl: runAaSpy,
        run: runGSpy,
        abort: vi.fn(),
        isActive: () => false,
      }) as unknown as ControlledProfileComparisonRunner;

    render(
      React.createElement(ConnectionDiagnosticDialog, {
        open: true,
        diagnostics: createMockDiagnostics({ performanceProfile: 'balanced' }),
        onClose: vi.fn(),
        onRefresh: vi.fn(),
        onConnectAudioDevice: vi.fn(),
        testGRunnerFactory,
      })
    );

    // 1. Run A/A first
    fireEvent.click(screen.getByTestId('test-aa-start-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('test-aa-report-section')).toBeTruthy();
    });
    expect(runAaSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('test-aa-verdict-badge').textContent).toBe('AA_ESTABLE');
    expect(screen.getByTestId('test-aa-aa-summary').textContent).toContain('BALANCED → BALANCED → BALANCED');
    // Context telemetry table shows prev -> new ctx & honest null + reason (never fabricated 0)
    const ctxTableText = screen.getByTestId('test-aa-context-records-table').textContent ?? '';
    expect(ctxTableText).toContain('AA-B1');
    expect(ctxTableText).toContain('main-ctx-#1 → main-ctx-#2');
    expect(ctxTableText).toContain('280.00 ms');
    expect(ctxTableText).toContain('null (');
    // Toggle trials to verify 6-decimal fractional lag rendering
    fireEvent.click(screen.getByTestId('test-aa-toggle-trials-btn'));
    expect(screen.getByTestId('test-aa-trials-table').textContent).toContain('4203.125432');
    // Test G section remains separate and absent until Test G is explicitly run
    expect(screen.queryByTestId('test-g-report-section')).toBeNull();

    // 2. Run Test G afterward and confirm A/A report is forwarded as aaBaselineReport
    fireEvent.click(screen.getByTestId('test-g-start-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('test-g-report-section')).toBeTruthy();
    });
    expect(runGSpy).toHaveBeenCalledTimes(1);
    const gCallOpts = runGSpy.mock.calls[0]?.[1];
    expect(gCallOpts?.aaBaselineReport?.runId).toBe('test-aa-ui-001');
  });
});

describe('Intervención 15 — Panel forense A/A, detalle expandible por reconstrucción, precisión 6 decimales, historial no destructivo y JSON completo', () => {
  afterEach(() => {
    cleanup();
  });

  function buildForensicAaReport(runId: string, meanRtlMs: number): ControlledProfileComparisonReport {
    return {
      runId,
      experimentMode: 'aa-rebuild-control',
      title: 'CONTROL A/A — VARIABILIDAD DE RECONSTRUCCIONES SIN CAMBIO DE PERFIL (BALANCED → BALANCED → BALANCED)',
      startedAtIso: '2026-12-17T12:00:00.000Z',
      completedAtIso: '2026-12-17T12:00:08.000Z',
      durationMs: 8000,
      verdict: 'AA_VARIABILIDAD_ELEVADA',
      conclusionHeadline: `Control A/A (${runId}): rango=8.667 ms`,
      conclusionDetail: '3 reconstrucciones BALANCED→BALANCED con telemetría forense.',
      limitationDetected: false,
      limitationReason: null,
      abortedByUser: false,
      abortReason: null,
      hardwareContext: {
        inputDeviceId: 'audiobox-go-in',
        inputDeviceLabel: 'PreSonus AudioBox GO',
        outputDeviceId: 'audiobox-go-out',
        outputDeviceLabel: 'Speakers (PreSonus AudioBox GO)',
        audioBoxDetected: true,
        initialProfile: 'balanced',
        restoredProfile: 'balanced',
        initialAudioContextLogicalId: 'main-ctx-#1',
        sampleRateHz: 48000,
        audioBackend: 'audioworklet',
        sharedStreamId: 'shared-stream-15',
        streamAcquisitionMode: 'shared-engine-stream',
        calibratedGain: 0.14,
        totalRebuildsExecuted: 4,
        distinctAudioContextIds: ['main-ctx-#1', 'main-ctx-#2', 'main-ctx-#3', 'main-ctx-#4'],
        distinctStreamIds: ['shared-stream-15'],
        sharedStreamPreservedAcrossAllRebuilds: true,
        extraStreamsOpenedDuringTest: 0,
      },
      calibrationDiagnostic: {
        status: 'APROBADA',
        signalReceived: true,
        signalRms: 0.1,
        signalActiveRms: 0.28,
        noiseFloorRms: 0.0004,
        noiseFloorPeak: 0.0012,
        peak: 0.4,
        truePeak: 0.401,
        minLevel: -0.4,
        maxLevel: 0.4,
        snrDb: 48,
        activeSnrDb: 56,
        requiredMinSnrDb: 6,
        requiredMinPeakVsNoise: 0.008,
        requiredMinCorrelation: 0.55,
        requestedGain: 0.14,
        appliedGain: 0.14,
        validSampleCount: 17280,
        discardedSamples: 24000,
        actualCaptureSampleRate: 48000,
        inputChannelUsed: 'ch 1',
        generatedSignalState: 'chirp-emitted',
        physicalOutputState: 'AudioBox Out',
        correlation: 0.995,
        clipped: false,
        rejectionReason: null,
        suspectedCauseCategory: 'none',
        suggestedSafeGain: null,
        actionableChecklist: [],
        routingVerification: {
          generatorOutputChannel: 1,
          generatorOutputLabel: 'Main Out 1/L',
          outputDeviceId: 'audiobox-go-out',
          outputDeviceLabel: 'Speakers (PreSonus AudioBox GO)',
          effectiveSinkId: 'audiobox-go-out',
          outputSinkApplied: true,
          usingDefaultSystemOutput: false,
          captureInputChannel: 1,
          captureInputLabel: 'Entrada 1',
          inputDeviceId: 'audiobox-go-in',
          inputDeviceLabel: 'PreSonus AudioBox GO',
          sharedStreamId: 'shared-stream-15',
          sharedStreamMatchesSelectedInput: true,
          inputChannelCount: 2,
          hadInputSignalBus: true,
          trackSampleRate: 48000,
          contextSampleRate: 48000,
          digitalVsAnalogNote: 'Control digital.',
          verified: true,
          warnings: [],
        },
        attempts: [],
      },
      contextRecords: [
        {
          blockId: 'AA-B1',
          cycleIndex: 1,
          previousAudioContextLogicalId: 'main-ctx-#1',
          audioContextLogicalId: 'main-ctx-#2',
          rebuiltBeforeBlock: true,
          requestedProfile: 'balanced',
          appliedProfile: 'balanced',
          expectedLatencyHint: 'balanced',
          latencyHintPassedToConstructor: 'balanced',
          appliedLatencyHint: 'balanced',
          sampleRateHz: 48000,
          trackSampleRateHz: 48000,
          baseLatencyMs: 10,
          baseLatencyUnavailableReason: null,
          outputLatencyMs: 42,
          outputLatencySource: 'outputLatency',
          outputLatencyUnavailableReason: null,
          outputTimestamp: {
            available: true,
            valid: true,
            contextTime: 0.38,
            performanceTime: 1050,
            reason: null,
          },
          contextCurrentTimeSec: 0.42,
          currentTimeMinusOutputTimestampContextTimeMs: 40,
          currentTimeMinusOutputTimestampNote:
            'Telemetría diagnóstica del reloj WebAudio; NO representa RTL físico DAC+ADC directa.',
          createdAtIso: '2026-12-17T12:00:01.000Z',
          createdPerfMs: 1000,
          resumedAtIso: null,
          resumedPerfMs: null,
          resumeUnavailableReason: 'El AudioContext ya nació en estado running',
          setSinkIdCalled: true,
          setSinkIdApplied: true,
          setSinkIdAtIso: '2026-12-17T12:00:01.030Z',
          setSinkIdPerfMs: 1030,
          setSinkIdUnavailableReason: null,
          firstEmissionAtIso: '2026-12-17T12:00:03.660Z',
          firstEmissionPerfMs: 3660,
          elapsedCreationToFirstEmissionMs: 2660,
          elapsedCreationToFirstEmissionSource: 'perf-monotonic',
          elapsedCreationToFirstEmissionUnavailableReason: null,
          sharedStreamId: 'shared-stream-15',
          streamPreservedAcrossRebuild: true,
          engineBoundMediaStreamSourceCount: 1,
          testerBoundMediaStreamSourceCount: 1,
          boundMediaStreamSourceCount: 2,
          boundMediaStreamSourceUnavailableReason: null,
          preBlockWait: {
            requestedWaitMs: 150,
            actualWaitMs: 151.4,
            waitStartPerfMs: 840,
            waitEndPerfMs: 991.4,
            elapsedCalibrationToBlockRebuildStartMs: 155.2,
            elapsedCalibrationToBlockRebuildUnavailableReason: null,
            waitExecuted: true,
            waitSkippedReason: null,
          },
          lifecycleTimeline: {
            timestamps: {
              previousCtxCloseStartPerfMs: 992,
              previousCtxCloseDonePerfMs: 999,
              newContextCreatedPerfMs: 1000,
              engineSourceBoundPerfMs: 1003,
              engineWorkletReadyPerfMs: 1015,
              resumeStartPerfMs: null,
              resumeDonePerfMs: null,
              setSinkIdStartPerfMs: 1016,
              setSinkIdDonePerfMs: 1030,
              testerSourceBoundPerfMs: 1035,
              testerWorkletReadyPerfMs: 1042,
              testerGraphBoundPerfMs: 1045,
              stabilizationStartPerfMs: 1046,
              stabilizationDonePerfMs: 3046,
              noiseCheckStartPerfMs: 3047,
              noiseCheckDonePerfMs: 3187,
              firstEmissionPerfMs: 3660,
            },
            unavailableReasons: {
              resumeStartPerfMs: 'AudioContext ya estaba en running',
              resumeDonePerfMs: 'AudioContext ya estaba en running',
            },
            derivedDurationsMs: {
              previousCtxCloseDurationMs: 7,
              closeDoneToNewContextCreatedMs: 1,
              newContextToEngineSourceBoundMs: 3,
              engineSourceToEngineWorkletReadyMs: 12,
              newContextToEngineWorkletReadyMs: 15,
              resumeDurationMs: null,
              setSinkIdDurationMs: 14,
              engineReadyToTesterSourceBoundMs: 20,
              testerSourceToTesterWorkletReadyMs: 7,
              testerWorkletToTesterGraphBoundMs: 3,
              testerGraphBoundToStabilizationStartMs: 1,
              stabilizationDurationMs: 2000,
              noiseCheckDurationMs: 140,
              noiseCheckDoneToFirstEmissionMs: 473,
              initializationDurationMs: 45,
              wallClockCreationToFirstEmissionMs: 2660,
            },
            semanticSeparationNote:
              'initializationDurationMs, stabilizationDurationMs, wallClockCreationToFirstEmissionMs y RTL física son magnitudes independientes.',
          },
          preStabilizationApiEstimate: {
            stage: 'pre-stabilization',
            timestampPerfMs: 1046,
            timestampPerfUnavailableReason: null,
            sampleRateHz: 48000,
            contextState: 'running',
            baseLatencyMs: 10,
            baseLatencyUnavailableReason: null,
            outputLatencyMs: 42,
            outputLatencySource: 'outputLatency',
            outputLatencyUnavailableReason: null,
            currentTimeSec: 0.05,
            currentTimeUnavailableReason: null,
            outputTimestamp: {
              available: true,
              valid: true,
              contextTime: 0.01,
              performanceTime: 1046,
              reason: null,
            },
            currentTimeMinusOutputTimestampContextTimeMs: 40,
            currentTimeMinusOutputTimestampUnavailableReason: null,
            currentTimeMinusOutputTimestampNote: 'Pre-estabilización (NO equivale a RTL física).',
          },
          postStabilizationApiEstimate: {
            stage: 'post-stabilization',
            timestampPerfMs: 3188,
            timestampPerfUnavailableReason: null,
            sampleRateHz: 48000,
            contextState: 'running',
            baseLatencyMs: 10,
            baseLatencyUnavailableReason: null,
            outputLatencyMs: 32,
            outputLatencySource: 'outputLatency',
            outputLatencyUnavailableReason: null,
            currentTimeSec: 2.2,
            currentTimeUnavailableReason: null,
            outputTimestamp: {
              available: true,
              valid: true,
              contextTime: 2.17,
              performanceTime: 3188,
              reason: null,
            },
            currentTimeMinusOutputTimestampContextTimeMs: 30,
            currentTimeMinusOutputTimestampUnavailableReason: null,
            currentTimeMinusOutputTimestampNote: 'Post-estabilización (NO equivale a RTL física).',
          },
          apiEstimateDriftSummary: {
            outputLatencyDeltaMs: -10,
            baseLatencyDeltaMs: 0,
            currentTimeMinusOutputTsDeltaMs: -10,
            note: 'outputLatency varió -10.000 ms entre pre y post estabilización.',
          },
          captureNodeAudit: {
            engineNode: {
              logicalNodeId: 'engine-mssn-#2',
              role: 'audio-engine',
              audioContextLogicalId: 'main-ctx-#2',
              streamId: 'shared-stream-15',
              deviceId: 'audiobox-go-in',
              createdAtIso: '2026-12-17T12:00:01.003Z',
              createdPerfMs: 1003,
              knownConnections: ['MediaStreamAudioSourceNode -> ChannelSplitterNode(2ch)'],
              reachesDestination: false,
              reachesDestinationDetail: 'Sin ruta conectada hacia ctx.destination en STOP/MON OFF/AUX OFF.',
              splitterHasActiveDownstream: false,
              splitterDownstreamDetail: 'ChannelSplitter sin destinos activos.',
              activeProcessingRouteDuringStopMonOffAuxOff: 'unknown',
              activeProcessingRouteReason: 'Sin ruta a destination; estado de pull interno no observable.',
              usedByGraph: 'production-engine',
              browserVerificationLimitation:
                'Web Audio API no permite verificar si Chromium hace pull interno sobre un MediaStreamAudioSourceNode sin ruta a ctx.destination.',
            },
            engineNodeUnavailableReason: null,
            testerNode: {
              logicalNodeId: 'tester-mssn-#2',
              role: 'loopback-tester',
              audioContextLogicalId: 'main-ctx-#2',
              streamId: 'shared-stream-15',
              deviceId: 'audiobox-go-in',
              createdAtIso: '2026-12-17T12:00:01.035Z',
              createdPerfMs: 1035,
              knownConnections: ['MediaStreamAudioSourceNode -> CaptureWorklet -> SilentGain(0) -> ctx.destination'],
              reachesDestination: true,
              reachesDestinationDetail: 'Conectado a ctx.destination mediante silent sink.',
              splitterHasActiveDownstream: 'not-applicable',
              splitterDownstreamDetail: 'El tester no usa ChannelSplitter.',
              activeProcessingRouteDuringStopMonOffAuxOff: 'active',
              activeProcessingRouteReason: 'Bloques de captura procesados en AudioWorklet.',
              usedByGraph: 'loopback-tester',
              browserVerificationLimitation:
                'Confirmado por bloques procesados en AudioWorklet de captura.',
            },
            testerNodeUnavailableReason: null,
            summaryNote: 'Engine(route=unknown) · Tester(route=active).',
          },
        },
      ],
      blocks: [
        {
          blockId: 'AA-B1',
          cycleIndex: 1,
          orderInCycle: 1,
          cycleOrderLabel: 'BAL → BAL',
          isReturnReproducibilityCheck: false,
          profile: 'balanced',
          expectedLatencyHint: 'balanced',
          latencyHintPassedToConstructor: 'balanced',
          appliedLatencyHint: 'balanced',
          constructorLatencyHintVerified: true,
          usedConstructorFallbackWithoutOptions: false,
          rebuiltBeforeBlock: true,
          previousAudioContextLogicalId: 'main-ctx-#1',
          audioContextLogicalId: 'main-ctx-#2',
          audioContextState: 'running',
          audioBackend: 'audioworklet',
          streamId: 'shared-stream-15',
          streamPreservedAcrossRebuild: true,
          trackReadyState: 'live',
          contextSampleRate: 48000,
          trackSampleRate: 48000,
          stabilizationRequestedMs: 2000,
          stabilizationDiscardedSamples: 96000,
          stabilizationConfirmed: true,
          requestedTrialCount: 5,
          validTrialCount: 5,
          meanRtlMs,
          medianRtlMs: meanRtlMs,
          minRtlMs: meanRtlMs - 0.00012,
          maxRtlMs: meanRtlMs + 0.00012,
          stdDevRtlMs: 0.000095,
          rangeRtlMs: 0.00024,
          stdDevRtlMsFixed6: '0.000095',
          rangeRtlMsFixed6: '0.000240',
          distinctSubSampleValuesCount: 3,
          distinctIntegerLagCount: 1,
          baseLatencyMs: 10,
          outputLatencyMs: 42,
          outputLatencySource: 'outputLatency',
          trials: [],
          warnings: [],
          error: null,
        },
      ],
      trials: [
        {
          trialId: `${runId}-t1`,
          cycleIndex: 1,
          blockId: 'AA-B1',
          trialIndex: 1,
          timestampIso: '2026-12-17T12:00:03.700Z',
          audioContextLogicalId: 'main-ctx-#2',
          streamId: 'shared-stream-15',
          requestedProfile: 'balanced',
          latencyHintPassedToConstructor: 'balanced',
          appliedLatencyHint: 'balanced',
          usedConstructorFallbackWithoutOptions: false,
          baseLatencyMs: 10,
          baseLatencyUnavailableReason: null,
          outputLatencyMs: 32,
          outputLatencySource: 'outputLatency',
          outputLatencyUnavailableReason: null,
          contextSampleRate: 48000,
          trackSampleRate: 48000,
          correlation: 0.996,
          integerLagSamples: 4333,
          fractionalLagSamples: 4333.123456,
          fractionalLagSamplesFixed6: '4333.123456',
          peakPosition: { integerLagSamples: 4333, fractionalLagSamples: 4333.123456 },
          roundTripSamples: 4333.123456,
          roundTripMs: meanRtlMs,
          emitStartFrame: 48000,
          capturePeak: 0.41,
          captureRms: 0.11,
          valid: true,
          invalidReason: null,
          invalidDetail: null,
        },
      ],
      profileStats: {
        balanced: {
          profile: 'balanced',
          expectedLatencyHint: 'balanced',
          blockCount: 3,
          validTrialCount: 15,
          totalTrialCount: 15,
          meanMs: meanRtlMs,
          medianMs: meanRtlMs,
          minMs: meanRtlMs - 4,
          maxMs: meanRtlMs + 4.667,
          stdDevMs: 3.705,
          rangeMs: 8.667,
          blockMeansMs: [meanRtlMs, meanRtlMs - 4, meanRtlMs + 4.667],
          baseLatencyValuesMs: [10],
          outputLatencyValuesMs: [42, 32],
        },
        lowLatency: {
          profile: 'low-latency',
          expectedLatencyHint: 'interactive',
          blockCount: 0,
          validTrialCount: 0,
          totalTrialCount: 0,
          meanMs: null,
          medianMs: null,
          minMs: null,
          maxMs: null,
          stdDevMs: null,
          rangeMs: null,
          blockMeansMs: [],
          baseLatencyValuesMs: [],
          outputLatencyValuesMs: [],
        },
      },
      cycles: [],
      aaControlAnalysis: {
        sequenceLabel: 'BALANCED → BALANCED → BALANCED',
        blockCount: 3,
        completedBlocks: 3,
        distinctContextCount: 3,
        allRebuildsDistinctContexts: true,
        sharedStreamPreserved: true,
        overallMeanMs: meanRtlMs,
        overallMedianMs: meanRtlMs,
        betweenRebuildRangeMs: 8.667,
        betweenRebuildStdDevMs: 3.705,
        pooledWithinBlockStdDevMs: 0.000095,
        pooledWithinBlockStdDevMsFixed6: '0.000095',
        maxWithinBlockRangeMs: 0.00024,
        maxWithinBlockRangeMsFixed6: '0.000240',
        symmetricPreBlockWaitVerified: true,
        symmetricPreBlockWaitRequestedMs: 150,
        totalValidCaptures: 15,
        independentStatisticalUnitsCount: 3,
        stableRebuildsThresholdMs: 2.0,
        stableRebuildsConfirmed: false,
        outliersDetected: false,
      },
      varianceDecomposition: {
        withinCycleVariability: {
          balancedMeanWithinStdDevMs: 0.000095,
          balancedMaxWithinRangeMs: 0.00024,
          lowLatencyMeanWithinStdDevMs: null,
          lowLatencyMaxWithinRangeMs: null,
          pooledWithinBlockStdDevMs: 0.000095,
          maxWithinBlockRangeMs: 0.00024,
          pooledWithinBlockStdDevMsFixed6: '0.000095',
          maxWithinBlockRangeMsFixed6: '0.000240',
          perBlockPrecisionStats: [
            {
              blockId: 'AA-B1',
              audioContextLogicalId: 'main-ctx-#2',
              validTrialCount: 5,
              meanRtlMs,
              stdDevRtlMs: 0.000095,
              rangeRtlMs: 0.00024,
              stdDevRtlMsFixed6: '0.000095',
              rangeRtlMsFixed6: '0.000240',
              distinctSubSampleValuesCount: 3,
              distinctIntegerLagCount: 1,
            },
          ],
        },
        aaRebuildVariability: {
          source: 'measured-aa-run',
          blockIds: ['AA-B1', 'AA-B2', 'AA-B3'],
          blockMeansMs: [meanRtlMs, meanRtlMs - 4, meanRtlMs + 4.667],
          meanMs: meanRtlMs,
          medianMs: meanRtlMs,
          minMs: meanRtlMs - 4,
          maxMs: meanRtlMs + 4.667,
          stdDevMs: 3.705,
          rangeMs: 8.667,
          outlierBlockIds: [],
          note: 'Medición directa A/A.',
        },
        betweenRebuildVariability: {
          balancedRebuildMeansMs: [meanRtlMs, meanRtlMs - 4, meanRtlMs + 4.667],
          balancedBetweenRebuildRangeMs: 8.667,
          balancedBetweenRebuildStdDevMs: 3.705,
          lowLatencyRebuildMeansMs: [],
          lowLatencyBetweenRebuildRangeMs: null,
          lowLatencyBetweenRebuildStdDevMs: null,
          maxBetweenRebuildRangeMs: 8.667,
        },
        betweenProfileDifference: {
          absoluteDiffMs: null,
          absMagnitudeMs: null,
          percentDiff: null,
          medianDiffMs: null,
          interCycleDiffRangeMs: null,
          interCycleDiffStdDevMs: null,
          consistentDirectionAcrossCycles: false,
        },
        outliers: {
          detected: false,
          method: 'MAD-por-perfil',
          evaluatedBlockCount: 3,
          thresholdDeviationFloorMs: 5.0,
          outliers: [],
        },
        instrumentResolution: {
          sampleRateHz: 48000,
          singleSampleMs: 1000 / 48000,
          parabolicSubSampleInterpolationSupported: true,
          observedWithinBlockStdDevMs: 0.000095,
          observedWithinBlockRangeMs: 0.00024,
          observedBetweenRebuildRangeMs: 8.667,
          ratioWithinRangeToSingleSample: 0.01152,
          ratioRebuildRangeToSingleSample: 416.016,
          explanation: '1 muestra @ 48000 Hz = 0.020833 ms.',
        },
      },
      captureIndependenceAudit: {
        allTrialIdsUnique: true,
        totalRecordedTrials: 15,
        distinctTrialIds: 15,
        monotonicallyIncreasingFramesPerContext: true,
        identicalRoundTripMsAcrossTrials: false,
        distinctSubSampleValuesAcrossRun: 4,
        totalCapturesCount: 15,
        independentStatisticalUnitsCount: 3,
        statisticalUnitNote:
          '15 capturas válidas agrupadas en 3 unidades estadísticas independientes (contextos reconstruidos).',
        explanation: '15 tomas válidas en 3 contextos distintos.',
      },
      integrity: {
        passed: true,
        initialProfileRestored: true,
        finalProfile: 'balanced',
        finalAudioContextLogicalId: 'main-ctx-#4',
        finalAudioContextState: 'running',
        sharedStreamLive: true,
        sharedStreamId: 'shared-stream-15',
        unexpectedStreamsCount: 0,
        testerConsumersRemaining: 0,
        temporaryNodesDisconnected: true,
        transportStop: true,
        monitorsOff: true,
        auxLoopbackOff: true,
        sampleRatePreserved: true,
        noPendingRebuilds: true,
        checks: [{ id: 'restore', label: 'Perfil inicial restaurado', passed: true, detail: 'balanced' }],
      },
      warnings: [],
      errors: [],
    };
  }

  it('preserva historial A/A sin sobrescribir, despliega detalle forense de reconstrucción (17 hitos, API pre/post, unknown), muestra 6 decimales y exporta JSON completo', async () => {
    const run1 = buildForensicAaReport('test-aa-hist-1', 90.273456);
    const run2 = buildForensicAaReport('test-aa-hist-2', 84.125987);
    let callIdx = 0;
    const runAaSpy = vi.fn(async () => {
      callIdx += 1;
      return callIdx === 1 ? run1 : run2;
    });

    const writeTextMock = vi.fn(async (_txt: string) => {});
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: writeTextMock },
    });

    const testGRunnerFactory = () =>
      ({
        runAaControl: runAaSpy,
        run: vi.fn(),
        abort: vi.fn(),
        isActive: () => false,
      }) as unknown as ControlledProfileComparisonRunner;

    render(
      React.createElement(ConnectionDiagnosticDialog, {
        open: true,
        diagnostics: createMockDiagnostics({ performanceProfile: 'balanced' }),
        onClose: vi.fn(),
        onRefresh: vi.fn(),
        onConnectAudioDevice: vi.fn(),
        testGRunnerFactory,
      })
    );

    // Execute first A/A run
    fireEvent.click(screen.getByTestId('test-aa-start-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('test-aa-report-section')).toBeTruthy();
    });

    // 6-decimal precision visible & per-block precision table rendered
    expect(screen.getByTestId('test-aa-within-std-6').textContent).toContain('0.000095 ms');
    expect(screen.getByTestId('test-aa-within-range-6').textContent).toContain('0.000240 ms');
    const precisionTable = screen.getByTestId('test-aa-per-block-precision-table').textContent ?? '';
    expect(precisionTable).toContain('0.000240 ms');
    expect(precisionTable).toContain('0.000095 ms');

    // Expand forensic detail for AA-B1
    fireEvent.click(screen.getByTestId('test-aa-ctx-detail-btn-AA-B1'));
    const detailPanel = screen.getByTestId('test-aa-ctx-detail-panel-AA-B1').textContent ?? '';
    expect(detailPanel).toContain('previousCtxCloseStartPerfMs');
    expect(detailPanel).toContain('firstEmissionPerfMs');
    expect(detailPanel).toContain('AudioContext ya estaba en running');
    expect(detailPanel).toContain('42.000 ms');
    expect(detailPanel).toContain('32.000 ms');
    expect(detailPanel).toContain('unknown');
    expect(detailPanel).toContain('Web Audio API');
    expect(detailPanel).toContain('active');

    // Execute second A/A run -> history preserves BOTH runs without overwriting run 1
    fireEvent.click(screen.getByTestId('test-aa-start-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('aa-history-selector')).toBeTruthy();
    });
    const historyBox = screen.getByTestId('aa-history-selector');
    const historyBtns = historyBox.querySelectorAll('button');
    expect(historyBtns.length).toBe(2);
    expect(screen.getByTestId('test-aa-context-records-table').textContent).toContain('84.1260 ms');

    // Switch back to first A/A run in history (#1 button is the second item since newest is prepended)
    fireEvent.click(historyBtns[1]);
    expect(screen.getByTestId('test-aa-context-records-table').textContent).toContain('90.2735 ms');

    // Export full JSON via download button and verify all Intervención 15 forensic structures & unrounded floats
    let capturedBlob: Blob | null = null;
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn((blob: Blob) => {
      capturedBlob = blob;
      return 'blob:mock-aa-json';
    });
    URL.revokeObjectURL = vi.fn();
    try {
      fireEvent.click(screen.getByTestId('test-aa-export-json-btn'));
      expect(capturedBlob).not.toBeNull();
      const rawJson = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ''));
        reader.onerror = () => reject(reader.error ?? new Error('FileReader error'));
        reader.readAsText(capturedBlob!);
      });
      const exported = JSON.parse(rawJson) as ControlledProfileComparisonReport;
      expect(exported.runId).toBe('test-aa-hist-1');
      expect(exported.contextRecords[0].preBlockWait?.requestedWaitMs).toBe(150);
      expect(exported.contextRecords[0].lifecycleTimeline?.timestamps.firstEmissionPerfMs).toBe(3660);
      expect(exported.contextRecords[0].lifecycleTimeline?.timestamps.resumeStartPerfMs).toBeNull();
      expect(exported.contextRecords[0].preStabilizationApiEstimate?.outputLatencyMs).toBe(42);
      expect(exported.contextRecords[0].postStabilizationApiEstimate?.outputLatencyMs).toBe(32);
      expect(
        exported.contextRecords[0].captureNodeAudit?.engineNode?.activeProcessingRouteDuringStopMonOffAuxOff
      ).toBe('unknown');
      expect(
        exported.contextRecords[0].captureNodeAudit?.testerNode?.activeProcessingRouteDuringStopMonOffAuxOff
      ).toBe('active');
      expect(exported.varianceDecomposition.withinCycleVariability.maxWithinBlockRangeMsFixed6).toBe(
        '0.000240'
      );
      expect(exported.captureIndependenceAudit.totalCapturesCount).toBe(15);
      expect(exported.captureIndependenceAudit.independentStatisticalUnitsCount).toBe(3);
      expect(exported.trials[0].roundTripMs).toBe(90.273456);
    } finally {
      URL.createObjectURL = origCreateObjectURL;
      URL.revokeObjectURL = origRevokeObjectURL;
    }

    // Copy summary also succeeds and includes 6-decimal precision & independent units
    fireEvent.click(screen.getByTestId('test-aa-copy-summary-btn'));
    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledTimes(1);
    });
    const summaryText = writeTextMock.mock.calls[0][0] as string;
    expect(summaryText).toContain('0.000095 ms');
    expect(summaryText).toContain('0.000240 ms');
    expect(summaryText).toContain('Unidades estadísticas independientes');
  });

  it('Intervención 16 — ejecuta Control A/A Experimental (Sin nodo Engine), muestra auditoría de grafo/restauración, tabla separada Control vs Experimental, historial y exporta JSON', async () => {
    const controlRun = buildForensicAaReport('test-aa-ctrl-16', 86.7323);
    const buildIsolatedExpReport = (
      runId: string,
      meanRtlMs: number,
      verdict: ControlledProfileComparisonReport['verdict']
    ): ControlledProfileComparisonReport => {
      const base = buildForensicAaReport(runId, meanRtlMs);
      return {
        ...base,
        experimentMode: 'aa-rebuild-control-isolated',
        verdict,
        contextRecords: base.contextRecords.map((cr) => ({
          ...cr,
          blockId: 'AA-EXP-B1',
          engineBoundMediaStreamSourceCount: 0,
          testerBoundMediaStreamSourceCount: 1,
          boundMediaStreamSourceCount: 1,
          engineSourceCreationDeferredForExperiment: true,
          deferredPreservedStreamCount: 1,
          captureNodeAudit: cr.captureNodeAudit
            ? {
                ...cr.captureNodeAudit,
                engineNode: null,
                engineNodeUnavailableReason: 'Omitido experimentalmente',
              }
            : undefined,
        })),
        blocks: base.blocks.map((b) => ({ ...b, blockId: 'AA-EXP-B1' })),
        integrity: {
          ...base.integrity,
          engineGraphRestored: true,
        },
        isolatedExperimentAnalysis: {
          conditionLabel: 'Condición Experimental — Control A/A omitiendo nodo Engine',
          variableIsolated: 'MediaStreamAudioSourceNode de AudioEngine',
          isolationMechanism: 'deferEngineMediaStreamSourceCreation=true',
          engineSourceCreationOmittedInAllBlocks: true,
          perBlockIsolationAudit: [
            {
              blockId: 'AA-EXP-B1',
              audioContextLogicalId: 'main-ctx-#5',
              engineBoundMediaStreamSourceCount: 0,
              testerBoundMediaStreamSourceCount: 1,
              totalBoundMediaStreamSourceCount: 1,
              engineSourceDeferredConfirmed: true,
              deferredPreservedStreamCount: 1,
              sharedStreamId: 'shared-stream-15',
              sharedStreamPreserved: true,
              activeLeaseConsumerCount: 2,
              activeLeaseConsumerIds: ['audio-engine:device:audiobox-go-in', 'loopback-tester:1'],
            },
          ],
          graphStateBeforeExperiment: {
            stage: 'before-experiment',
            blockId: null,
            audioContextLogicalId: 'main-ctx-#4',
            audioContextState: 'running',
            audioBackend: 'audioworklet',
            engineBoundMediaStreamSourceCount: 1,
            testerBoundMediaStreamSourceCount: 1,
            totalBoundMediaStreamSourceCount: 2,
            engineSourceCreationDeferredForExperiment: false,
            deferredPreservedStreamCount: 0,
            sharedStreamId: 'shared-stream-15',
            sharedStreamLive: true,
            activeLeaseConsumerCount: 2,
            activeLeaseConsumerIds: ['audio-engine:device:audiobox-go-in', 'loopback-tester:1'],
            engineNodeRoles: ['audio-engine:engine-mssn-#4'],
          },
          graphStatesDuringExperiment: [
            {
              stage: 'during-experiment',
              blockId: 'AA-EXP-B1',
              audioContextLogicalId: 'main-ctx-#5',
              audioContextState: 'running',
              audioBackend: 'audioworklet',
              engineBoundMediaStreamSourceCount: 0,
              testerBoundMediaStreamSourceCount: 1,
              totalBoundMediaStreamSourceCount: 1,
              engineSourceCreationDeferredForExperiment: true,
              deferredPreservedStreamCount: 1,
              sharedStreamId: 'shared-stream-15',
              sharedStreamLive: true,
              activeLeaseConsumerCount: 2,
              activeLeaseConsumerIds: ['audio-engine:device:audiobox-go-in', 'loopback-tester:1'],
              engineNodeRoles: [],
            },
          ],
          graphStateAfterRestoration: {
            stage: 'after-restoration',
            blockId: null,
            audioContextLogicalId: 'main-ctx-#8',
            audioContextState: 'running',
            audioBackend: 'audioworklet',
            engineBoundMediaStreamSourceCount: 1,
            testerBoundMediaStreamSourceCount: 0,
            totalBoundMediaStreamSourceCount: 1,
            engineSourceCreationDeferredForExperiment: false,
            deferredPreservedStreamCount: 0,
            sharedStreamId: 'shared-stream-15',
            sharedStreamLive: true,
            activeLeaseConsumerCount: 1,
            activeLeaseConsumerIds: ['audio-engine:device:audiobox-go-in'],
            engineNodeRoles: ['audio-engine:engine-mssn-#8'],
          },
          engineGraphRestoredVerified: true,
          engineGraphRestorationDetail: 'Grafo restaurado íntegramente en main-ctx-#8.',
          controlVsExperimentalComparison: {
            available: true,
            statsStrictlySeparated: true,
            controlStats: {
              runId: controlRun.runId,
              experimentMode: 'aa-rebuild-control',
              verdict: 'AA_VARIABILIDAD_ELEVADA',
              blockCount: 3,
              completedBlocks: 3,
              validCaptures: 15,
              meanMs: 86.7323,
              medianMs: 86.7323,
              betweenRebuildRangeMs: 2.666667,
              betweenRebuildStdDevMs: 1.133116,
              pooledWithinBlockStdDevMs: 0.000095,
              maxWithinBlockRangeMs: 0.00024,
              blockMeansMs: [86.7323, 87.399, 84.7323],
            },
            experimentalStats: {
              runId,
              experimentMode: 'aa-rebuild-control-isolated',
              verdict,
              blockCount: 3,
              completedBlocks: 3,
              validCaptures: 15,
              meanMs: meanRtlMs,
              medianMs: meanRtlMs,
              betweenRebuildRangeMs: 0.125,
              betweenRebuildStdDevMs: 0.052,
              pooledWithinBlockStdDevMs: 0.000095,
              maxWithinBlockRangeMs: 0.00024,
              blockMeansMs: [meanRtlMs, meanRtlMs + 0.05, meanRtlMs + 0.125],
            },
            betweenRebuildRangeDeltaMs: 0.125 - 2.666667,
            betweenRebuildStdDevDeltaMs: 0.052 - 1.133116,
            meanRtlDeltaMs: meanRtlMs - 86.7323,
            interpretationNote: 'Estadísticas estrictamente separadas (nunca mezcladas).',
          },
        },
      };
    };

    const expRun1 = buildIsolatedExpReport('test-aa-exp-1', 86.512345, 'EXPERIMENTAL_ESTABLE');
    const expRun2 = buildIsolatedExpReport('test-aa-exp-2', 85.912345, 'EXPERIMENTAL_ESTABLE');
    let expCallIdx = 0;
    const runAaSpy = vi.fn(async () => controlRun);
    const runAaIsolatedSpy = vi.fn(async (_ctrl, opts) => {
      expCallIdx += 1;
      expect(opts.aaBaselineReport?.runId).toBe(controlRun.runId);
      return expCallIdx === 1 ? expRun1 : expRun2;
    });

    const testGRunnerFactory = () =>
      ({
        runAaControl: runAaSpy,
        runAaIsolatedExperiment: runAaIsolatedSpy,
        run: vi.fn(),
        abort: vi.fn(),
        isActive: () => false,
      }) as unknown as ControlledProfileComparisonRunner;

    render(
      React.createElement(ConnectionDiagnosticDialog, {
        open: true,
        diagnostics: createMockDiagnostics({ performanceProfile: 'balanced' }),
        onClose: vi.fn(),
        onRefresh: vi.fn(),
        onConnectAudioDevice: vi.fn(),
        testGRunnerFactory,
      })
    );

    // 1) Run Control A/A first
    fireEvent.click(screen.getByTestId('test-aa-start-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('test-aa-report-section')).toBeTruthy();
    });

    // 2) Run Experimental Isolated A/A (1st run)
    fireEvent.click(screen.getByTestId('test-aa-exp-start-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('test-aa-exp-report-section')).toBeTruthy();
    });

    expect(screen.getByTestId('test-aa-exp-verdict-badge').textContent).toBe(
      'EXPERIMENTAL_ESTABLE'
    );
    const isoPanel = screen.getByTestId('test-aa-exp-isolation-panel').textContent ?? '';
    expect(isoPanel).toContain('Omisión verificada en todos los bloques: true');
    expect(isoPanel).toContain('Grafo restaurado: true');
    expect(isoPanel).toContain('main-ctx-#8');
    expect(isoPanel).toContain('eng=0/tst=1');

    const cmpPanel = screen.getByTestId('test-aa-exp-control-comparison').textContent ?? '';
    expect(cmpPanel).toContain('2.666667 ms');
    expect(cmpPanel).toContain('0.125000 ms');
    expect(cmpPanel).toContain('estrictamente separadas');

    expect(screen.getByTestId('test-aa-exp-context-records-table').textContent).toContain(
      'OMITIDO(0)'
    );

    // 3) Run Experimental Isolated A/A again -> history preserves both without overwriting
    fireEvent.click(screen.getByTestId('test-aa-exp-start-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('aa-exp-history-selector')).toBeTruthy();
    });
    const histBtns = screen.getByTestId('aa-exp-history-selector').querySelectorAll('button');
    expect(histBtns.length).toBe(2);

    // 4) Export Experimental JSON and verify filename + payload
    let capturedBlob: Blob | null = null;
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn((blob: Blob) => {
      capturedBlob = blob;
      return 'blob:mock-aa-exp-json';
    });
    URL.revokeObjectURL = vi.fn();
    try {
      fireEvent.click(screen.getByTestId('test-aa-exp-export-json-btn'));
      expect(capturedBlob).not.toBeNull();
      const rawJson = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ''));
        reader.onerror = () => reject(reader.error ?? new Error('FileReader error'));
        reader.readAsText(capturedBlob!);
      });
      const exported = JSON.parse(rawJson) as ControlledProfileComparisonReport;
      expect(exported.runId).toBe('test-aa-exp-2');
      expect(exported.experimentMode).toBe('aa-rebuild-control-isolated');
      expect(exported.isolatedExperimentAnalysis?.engineSourceCreationOmittedInAllBlocks).toBe(true);
      expect(exported.isolatedExperimentAnalysis?.engineGraphRestoredVerified).toBe(true);
      expect(
        exported.isolatedExperimentAnalysis?.controlVsExperimentalComparison.statsStrictlySeparated
      ).toBe(true);
    } finally {
      URL.createObjectURL = origCreateObjectURL;
      URL.revokeObjectURL = origRevokeObjectURL;
    }
  });

  it('Intervención 18: ejecuta Control A/A + Prueba G desde el navegador Preview, conecta stream si falta y muestra el informe completo en C.A.S.E. sin copiar', async () => {
    let streamConnected = false;
    const onConnectAudioDevice = vi.fn(async () => {
      streamConnected = true;
    });

    const mockSharedStream = {
      id: 'shared-stream-preview-18',
      getAudioTracks: () => [{ readyState: 'live' }],
    } as unknown as MediaStream;

    const controller = {
      getDiagnostics: () => createMockDiagnostics({ performanceProfile: 'balanced' }),
      getSnapshot: () => ({
        session: {
          mixer: {
            channels: [
              { id: 1, inputSelect: 'off', monitorEnabled: false, mute: false, fader: 0 },
            ],
          },
        },
      }),
      getMainAudioContext: vi.fn(async () => ({ state: 'running' }) as unknown as AudioContext),
      checkSafety: vi.fn(() => ({
        safe: true,
        reasons: [],
        transportState: 'STOP',
        activeMonitorChannels: [],
        activeExternalInputChannels: [],
        activeExternalInputChannelDetails: [],
        recordingActive: false,
        playbackActive: false,
        auxLoopbackActive: false,
      })),
      getControlledReinitStatus: vi.fn(() => ({
        requestedProfile: 'balanced',
        requestedLatencyHint: 'balanced',
        appliedLatencyHint: 'balanced',
        requiresControlledReinit: false,
        reason: null,
      })),
      setPerformanceProfile: vi.fn(async () => {}),
      getPerformanceProfile: vi.fn(() => 'balanced' as const),
      inspectSharedStreamCompatibility: vi.fn(() =>
        streamConnected
          ? {
              compatible: true,
              entry: {
                streamId: 'shared-stream-preview-18',
                stream: mockSharedStream,
                deviceId: 'audiobox-go-in',
                channelCount: 2,
              },
              reason: null,
              detail: 'Stream compartido vivo y compatible.',
            }
          : {
              compatible: false,
              entry: null,
              reason: 'no-active-stream' as const,
              detail: 'No hay stream compartido activo en AudioEngine.',
            }
      ),
    } as unknown as HardwareValidationController;

    const aaRunReport: ControlledProfileComparisonReport = {
      runId: 'test-aa-preview-18',
      experimentMode: 'aa-rebuild-control',
      title: 'CONTROL A/A: RECONSTRUCCIÓN IDÉNTICA DE AUDIOCONTEXT (BALANCED ×3)',
      startedAtIso: '2026-12-17T12:00:00.000Z',
      completedAtIso: '2026-12-17T12:00:05.000Z',
      durationMs: 5000,
      verdict: 'AA_ESTABLE',
      conclusionHeadline: 'Control A/A estable (rango=0.100 ms)',
      conclusionDetail: 'BALANCED ×3 reproducible.',
      limitationDetected: false,
      limitationReason: null,
      abortedByUser: false,
      abortReason: null,
      hardwareContext: {
        inputDeviceId: 'audiobox-go-in',
        inputDeviceLabel: 'PreSonus AudioBox GO (2×2)',
        outputDeviceId: 'audiobox-go-out',
        outputDeviceLabel: 'Speakers (PreSonus AudioBox GO)',
        audioBoxDetected: true,
        initialProfile: 'balanced',
        restoredProfile: 'balanced',
        initialAudioContextLogicalId: 'main-ctx-#1',
        sampleRateHz: 48000,
        audioBackend: 'audioworklet',
        sharedStreamId: 'shared-stream-preview-18',
        streamAcquisitionMode: 'shared-engine-stream',
        calibratedGain: 0.12,
        totalRebuildsExecuted: 3,
        distinctAudioContextIds: ['main-ctx-#1', 'main-ctx-#2', 'main-ctx-#3', 'main-ctx-#4'],
        distinctStreamIds: ['shared-stream-preview-18'],
        sharedStreamPreservedAcrossAllRebuilds: true,
        extraStreamsOpenedDuringTest: 0,
      },
      calibrationDiagnostic: {
        status: 'APROBADA',
        signalReceived: true,
        signalRms: 0.11,
        signalActiveRms: 0.31,
        noiseFloorRms: 0.0004,
        noiseFloorPeak: 0.0014,
        peak: 0.42,
        truePeak: 0.424,
        minLevel: -0.41,
        maxLevel: 0.42,
        snrDb: 48.8,
        activeSnrDb: 57.7,
        requiredMinSnrDb: 6.0,
        requiredMinPeakVsNoise: 0.008,
        requiredMinCorrelation: 0.55,
        requestedGain: 0.12,
        appliedGain: 0.12,
        validSampleCount: 17280,
        discardedSamples: 24000,
        actualCaptureSampleRate: 48000,
        inputChannelUsed: 'ch 1 (PreSonus AudioBox GO)',
        generatedSignalState: 'chirp-emitted(45ms@gain=0.120,chOut=1)',
        physicalOutputState: 'Speakers (PreSonus AudioBox GO) · Main Out 1/L · sink=audiobox-go-out (aplicado)',
        correlation: 0.994,
        clipped: false,
        rejectionReason: null,
        suspectedCauseCategory: 'none',
        suggestedSafeGain: null,
        actionableChecklist: [],
        routingVerification: {
          generatorOutputChannel: 1,
          generatorOutputLabel: 'Main Out 1/L (ch 1)',
          outputDeviceId: 'audiobox-go-out',
          outputDeviceLabel: 'Speakers (PreSonus AudioBox GO)',
          effectiveSinkId: 'audiobox-go-out',
          outputSinkApplied: true,
          usingDefaultSystemOutput: false,
          captureInputChannel: 1,
          captureInputLabel: 'Entrada 1 Mic/Line (ch 1)',
          inputDeviceId: 'audiobox-go-in',
          inputDeviceLabel: 'PreSonus AudioBox GO (2×2)',
          sharedStreamId: 'shared-stream-preview-18',
          sharedStreamMatchesSelectedInput: true,
          inputChannelCount: 2,
          hadInputSignalBus: true,
          trackSampleRate: 48000,
          contextSampleRate: 48000,
          digitalVsAnalogNote: 'Control digital.',
          verified: true,
          warnings: [],
        },
        attempts: [],
      },
      contextRecords: [],
      blocks: [],
      trials: [],
      profileStats: {
        balanced: {
          profile: 'balanced',
          expectedLatencyHint: 'balanced',
          blockCount: 3,
          validTrialCount: 15,
          totalTrialCount: 15,
          meanMs: 58.0,
          medianMs: 58.0,
          minMs: 57.9,
          maxMs: 58.1,
          stdDevMs: 0.05,
          rangeMs: 0.2,
          blockMeansMs: [58.0, 58.05, 57.95],
          baseLatencyValuesMs: [10],
          outputLatencyValuesMs: [40],
        },
        lowLatency: {
          profile: 'low-latency',
          expectedLatencyHint: 'interactive',
          blockCount: 0,
          validTrialCount: 0,
          totalTrialCount: 0,
          meanMs: null,
          medianMs: null,
          minMs: null,
          maxMs: null,
          stdDevMs: null,
          rangeMs: null,
          blockMeansMs: [],
          baseLatencyValuesMs: [],
          outputLatencyValuesMs: [],
        },
      },
      cycles: [],
      aaControlAnalysis: {
        sequenceLabel: 'BALANCED → BALANCED → BALANCED',
        blockCount: 3,
        completedBlocks: 3,
        distinctContextCount: 3,
        allRebuildsDistinctContexts: true,
        sharedStreamPreserved: true,
        overallMeanMs: 58.0,
        overallMedianMs: 58.0,
        betweenRebuildRangeMs: 0.1,
        betweenRebuildStdDevMs: 0.04,
        pooledWithinBlockStdDevMs: 0.04,
        stableRebuildsThresholdMs: 2.0,
        stableRebuildsConfirmed: true,
        outliersDetected: false,
      },
      varianceDecomposition: {
        withinCycleVariability: {
          balancedMeanWithinStdDevMs: 0.04,
          balancedMaxWithinRangeMs: 0.12,
          lowLatencyMeanWithinStdDevMs: null,
          lowLatencyMaxWithinRangeMs: null,
          pooledWithinBlockStdDevMs: 0.04,
          maxWithinBlockRangeMs: 0.12,
        },
        aaRebuildVariability: {
          source: 'measured-aa-run',
          blockIds: ['AA-B1', 'AA-B2', 'AA-B3'],
          blockMeansMs: [58.0, 58.05, 57.95],
          meanMs: 58.0,
          medianMs: 58.0,
          minMs: 57.95,
          maxMs: 58.05,
          stdDevMs: 0.04,
          rangeMs: 0.1,
          outlierBlockIds: [],
          note: 'Control A/A estable.',
        },
        betweenRebuildVariability: {
          balancedRebuildMeansMs: [58.0, 58.05, 57.95],
          balancedBetweenRebuildRangeMs: 0.1,
          balancedBetweenRebuildStdDevMs: 0.04,
          lowLatencyRebuildMeansMs: [],
          lowLatencyBetweenRebuildRangeMs: null,
          lowLatencyBetweenRebuildStdDevMs: null,
          maxBetweenRebuildRangeMs: 0.1,
        },
        betweenProfileDifference: {
          absoluteDiffMs: null,
          absMagnitudeMs: null,
          percentDiff: null,
          medianDiffMs: null,
          interCycleDiffRangeMs: null,
          interCycleDiffStdDevMs: null,
          consistentDirectionAcrossCycles: false,
        },
        outliers: {
          detected: false,
          method: 'MAD-por-perfil',
          evaluatedBlockCount: 3,
          thresholdDeviationFloorMs: 5.0,
          outliers: [],
        },
        instrumentResolution: {
          sampleRateHz: 48000,
          singleSampleMs: 1000 / 48000,
          parabolicSubSampleInterpolationSupported: true,
          observedWithinBlockStdDevMs: 0.04,
          observedWithinBlockRangeMs: 0.12,
          observedBetweenRebuildRangeMs: 0.1,
          ratioWithinRangeToSingleSample: 5.76,
          ratioRebuildRangeToSingleSample: 4.8,
          explanation: '1 muestra @ 48000 Hz = 0.020833 ms.',
        },
      },
      captureIndependenceAudit: {
        allTrialIdsUnique: true,
        totalRecordedTrials: 15,
        distinctTrialIds: 15,
        monotonicallyIncreasingFramesPerContext: true,
        identicalRoundTripMsAcrossTrials: false,
        explanation: '15 tomas únicas.',
      },
      integrity: {
        passed: true,
        initialProfileRestored: true,
        finalProfile: 'balanced',
        finalAudioContextLogicalId: 'main-ctx-#4',
        finalAudioContextState: 'running',
        sharedStreamLive: true,
        sharedStreamId: 'shared-stream-preview-18',
        unexpectedStreamsCount: 0,
        testerConsumersRemaining: 0,
        temporaryNodesDisconnected: true,
        transportStop: true,
        monitorsOff: true,
        auxLoopbackOff: true,
        sampleRatePreserved: true,
        noPendingRebuilds: true,
        checks: [{ id: 'restore', label: 'Perfil inicial restaurado', passed: true, detail: 'balanced' }],
      },
      warnings: [],
      errors: [],
    };

    const gRunReport: ControlledProfileComparisonReport = {
      ...aaRunReport,
      runId: 'test-g-preview-18',
      experimentMode: 'profile-comparison',
      title: 'G. COMPARACIÓN FÍSICA CONTROLADA DE PERFILES (BALANCED vs LOW LATENCY)',
      verdict: 'INCONCLUSO',
      conclusionHeadline: 'No hay diferencia medible entre BALANCED y LOW LATENCY',
      conclusionDetail: 'Ambos perfiles midieron ~58.0 ms con hint realmente aplicado balanced / interactive.',
      aaControlAnalysis: null,
      hardwareContext: {
        ...aaRunReport.hardwareContext,
        totalRebuildsExecuted: 6,
        distinctAudioContextIds: ['main-ctx-#4', 'main-ctx-#5', 'main-ctx-#6'],
      },
      profileStats: {
        balanced: {
          ...aaRunReport.profileStats.balanced,
          blockCount: 4,
          validTrialCount: 19,
          totalTrialCount: 20,
          meanMs: 58.0,
        },
        lowLatency: {
          profile: 'low-latency',
          expectedLatencyHint: 'interactive',
          blockCount: 3,
          validTrialCount: 14,
          totalTrialCount: 15,
          meanMs: 57.95,
          medianMs: 57.95,
          minMs: 57.8,
          maxMs: 58.1,
          stdDevMs: 0.06,
          rangeMs: 0.3,
          blockMeansMs: [57.95, 57.94, 57.96],
          baseLatencyValuesMs: [10],
          outputLatencyValuesMs: [40],
        },
      },
      cycles: [
        {
          cycleIndex: 1,
          orderLabel: 'B → L',
          balancedBlockId: 'C1-B1',
          lowLatencyBlockId: 'C1-L1',
          returnBalancedBlockId: 'C1-B2',
          balancedMeanMs: 58.0,
          lowLatencyMeanMs: 57.95,
          returnBalancedMeanMs: 58.01,
          diffMs: -0.05,
          percentDiff: -0.09,
          returnReproducibilityDiffMs: 0.01,
        },
      ],
      varianceDecomposition: {
        ...aaRunReport.varianceDecomposition,
        aaRebuildVariability: {
          ...aaRunReport.varianceDecomposition.aaRebuildVariability,
          source: 'provided-aa-baseline',
        },
        betweenProfileDifference: {
          absoluteDiffMs: -0.05,
          absMagnitudeMs: 0.05,
          percentDiff: -0.09,
          medianDiffMs: -0.05,
          interCycleDiffRangeMs: 0.02,
          interCycleDiffStdDevMs: 0.01,
          consistentDirectionAcrossCycles: true,
        },
      },
    };

    const runAaControlSpy = vi.fn(async () => aaRunReport);
    const runSpy = vi.fn(async () => gRunReport);
    const testGRunnerFactory = () =>
      ({
        runAaControl: runAaControlSpy,
        run: runSpy,
        abort: vi.fn(),
        isActive: () => false,
      }) as unknown as ControlledProfileComparisonRunner;

    render(
      React.createElement(ConnectionDiagnosticDialog, {
        open: true,
        diagnostics: createMockDiagnostics({ performanceProfile: 'balanced' }),
        onClose: vi.fn(),
        onRefresh: vi.fn(),
        onConnectAudioDevice,
        hardwareValidatorController: controller,
        testGRunnerFactory,
      })
    );

    // Must never auto-run on mount
    expect(onConnectAudioDevice).not.toHaveBeenCalled();
    expect(runAaControlSpy).not.toHaveBeenCalled();
    expect(runSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId('browser-preview-hardware-readiness').textContent).toContain(
      'Navegador Preview'
    );
    expect(screen.getByTestId('physical-loopback-connect-device-btn')).toBeTruthy();

    fireEvent.click(screen.getByTestId('test-g-full-suite-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('test-aa-report-section')).toBeTruthy();
      expect(screen.getByTestId('test-g-report-section')).toBeTruthy();
    });

    expect(onConnectAudioDevice).toHaveBeenCalledTimes(1);
    expect(runAaControlSpy).toHaveBeenCalledTimes(1);
    expect(runSpy).toHaveBeenCalledTimes(1);
    const runOpts = (runSpy.mock.calls[0] as unknown as [unknown, { aaBaselineReport?: ControlledProfileComparisonReport }])[1];
    expect(runOpts.aaBaselineReport?.runId).toBe('test-aa-preview-18');

    // Shows discarded counts, distinct AudioContext IDs, and inline summary directly in UI
    expect(screen.getByTestId('test-g-profile-stats-table').textContent).toContain('desc. 1');
    expect(screen.getByTestId('test-g-contexts-audit-summary').textContent).toContain('main-ctx-#4');
    await waitFor(() => {
      expect(screen.getByTestId('test-g-full-summary-text').textContent).toContain(
        'Veredicto: INCONCLUSO'
      );
    });
  });

  it('Intervención 18: detiene la validación completa y explica el motivo si falla la precondición de stream o hardware', async () => {
    const onConnectAudioDevice = vi.fn(async () => {
      // Simulates user cancelling permission or missing hardware: stream remains missing
    });
    const controller = {
      getDiagnostics: () => createMockDiagnostics({ performanceProfile: 'balanced' }),
      getSnapshot: () => ({
        session: { mixer: { channels: [{ id: 1, inputSelect: 'off', monitorEnabled: false }] } },
      }),
      getMainAudioContext: vi.fn(async () => ({ state: 'running' }) as unknown as AudioContext),
      checkSafety: vi.fn(() => ({
        safe: true,
        reasons: [],
        transportState: 'STOP',
        activeMonitorChannels: [],
        activeExternalInputChannels: [],
        recordingActive: false,
        playbackActive: false,
        auxLoopbackActive: false,
      })),
      getControlledReinitStatus: vi.fn(() => ({
        requestedProfile: 'balanced',
        requestedLatencyHint: 'balanced',
        appliedLatencyHint: 'balanced',
        requiresControlledReinit: false,
        reason: null,
      })),
      setPerformanceProfile: vi.fn(async () => {}),
      getPerformanceProfile: vi.fn(() => 'balanced' as const),
      inspectSharedStreamCompatibility: vi.fn(() => ({
        compatible: false,
        entry: null,
        reason: 'no-active-stream' as const,
        detail: 'PreSonus AudioBox GO desconectada o permiso denegado.',
      })),
    } as unknown as HardwareValidationController;

    const runAaControlSpy = vi.fn();
    const runSpy = vi.fn();
    const testGRunnerFactory = () =>
      ({
        runAaControl: runAaControlSpy,
        run: runSpy,
        abort: vi.fn(),
        isActive: () => false,
      }) as unknown as ControlledProfileComparisonRunner;

    render(
      React.createElement(ConnectionDiagnosticDialog, {
        open: true,
        diagnostics: createMockDiagnostics({ performanceProfile: 'balanced' }),
        onClose: vi.fn(),
        onRefresh: vi.fn(),
        onConnectAudioDevice,
        hardwareValidatorController: controller,
        testGRunnerFactory,
      })
    );

    fireEvent.click(screen.getByTestId('test-g-full-suite-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('test-g-runtime-error')).toBeTruthy();
    });

    expect(screen.getByTestId('test-g-runtime-error').textContent).toContain('sin simular capturas');
    expect(runAaControlSpy).not.toHaveBeenCalled();
    expect(runSpy).not.toHaveBeenCalled();
  });
});
