import React from 'react';
import {
  type DiagnosticExperimentMode,
  type DiagnosticExperimentReport,
  getLogicalAudioContextId,
  type PhysicalLoopbackProgress,
  type PhysicalLoopbackReport,
  type PhysicalLoopbackStatus,
  PhysicalLoopbackLatencyTester,
} from '../../audio/PhysicalLoopbackLatencyTester';
import type {
  ActiveExternalInputChannelInfo,
  ConnectionDiagnosticsSnapshot,
} from '../../engine/AudioEngine';
import { resolvePerformanceProfile, type PerformanceProfileId } from '../../engine/PerformanceProfile';
import type {
  HardwareStabilityValidator,
  HardwareValidationController,
  HardwareValidationProgress,
  HardwareValidationReport,
  PreparationResult,
  ValidationRequirementVerdict,
} from '../../audio/HardwareStabilityValidator';
import type {
  SharedStreamAcquireResult,
  SharedStreamIncompatibilityReason,
} from '../../audio/SharedMediaStreamManager';
import type {
  ControlledComparisonProgress,
  ControlledComparisonVerdict,
  ControlledProfileComparisonReport,
  ControlledProfileComparisonRunner,
} from '../../audio/ControlledProfileComparison';
import { inspectAudioBackendArchitecture } from '../../audio/AudioBackendManager';
import {
  evaluateIntervention20Validation,
  Intervention20Validator,
  type Intervention20RunProgress,
  type Intervention20ValidationReport,
} from '../../audio/Intervention20Validator';

export interface PreparedLoopbackProfileResult {
  audioContext: AudioContext | null;
  diagnostics: ConnectionDiagnosticsSnapshot;
}

export interface PhysicalLoopbackSafetyCheck {
  safe: boolean;
  reasons: string[];
  activeExternalInputChannels?: number[];
  activeExternalInputChannelDetails?: ActiveExternalInputChannelInfo[];
}

export type ExternalInputsPanelStatus = 'none' | 'active' | 'unavailable';

export interface ExternalInputChannelViewItem {
  channelNumber: number;
  channelName: string;
  inputType: string | null;
  mute: boolean | null;
  fader: number | null;
}

export interface ExternalInputsStatusSnapshot {
  status: ExternalInputsPanelStatus;
  statusLabel:
    | 'SIN CANALES EXTERNOS ACTIVOS'
    | 'CANALES EXTERNOS ACTIVOS — REVISAR ANTES DE CONTINUAR'
    | 'ESTADO NO DISPONIBLE';
  hasActiveExternalChannels: boolean | null;
  detectedCount: number | null;
  channels: ExternalInputChannelViewItem[];
  monitoringMode: string | null;
  channelSignature: string;
  unavailableReason: string | null;
  lastUpdatedIso: string;
}

function resolveExternalInputsStatus(args: {
  diagnostics: ConnectionDiagnosticsSnapshot;
  onCheckPhysicalLoopbackSafety?: () => PhysicalLoopbackSafetyCheck;
  hardwareValidatorController?: HardwareValidationController;
}): ExternalInputsStatusSnapshot {
  let safetyRes: {
    activeExternalInputChannels?: number[];
    activeExternalInputChannelDetails?: ActiveExternalInputChannelInfo[];
  } | null = null;
  let checkFailed = false;

  try {
    const hwRes = args.hardwareValidatorController?.checkSafety?.();
    if (hwRes && Array.isArray(hwRes.activeExternalInputChannels)) {
      safetyRes = hwRes;
    }
  } catch {
    checkFailed = true;
  }

  if (!safetyRes) {
    try {
      const cbRes = args.onCheckPhysicalLoopbackSafety?.();
      if (cbRes && Array.isArray(cbRes.activeExternalInputChannels)) {
        safetyRes = cbRes;
      }
    } catch {
      checkFailed = true;
    }
  }

  let liveDiag = args.diagnostics;
  try {
    const controllerDiag = args.hardwareValidatorController?.getDiagnostics?.();
    if (controllerDiag) {
      liveDiag = controllerDiag;
    }
  } catch {
    // Fallback to diagnostics prop
  }

  let liveSnapshot: ReturnType<NonNullable<HardwareValidationController['getSnapshot']>> | null = null;
  try {
    liveSnapshot = args.hardwareValidatorController?.getSnapshot?.() ?? null;
  } catch {
    liveSnapshot = null;
  }

  const monitoringMode = liveDiag.outputs?.monitoringMode ?? null;

  if (!safetyRes || !Array.isArray(safetyRes.activeExternalInputChannels)) {
    return {
      status: 'unavailable',
      statusLabel: 'ESTADO NO DISPONIBLE',
      hasActiveExternalChannels: null,
      detectedCount: null,
      channels: [],
      monitoringMode,
      channelSignature: 'unavailable',
      unavailableReason: checkFailed
        ? 'No se pudo consultar el estado de entradas externas en el motor real.'
        : 'El motor no reportó activeExternalInputChannels (no se asume 0 canales).',
      lastUpdatedIso: new Date().toISOString(),
    };
  }

  const uniqueChannelNumbers = Array.from(
    new Set(
      safetyRes.activeExternalInputChannels.filter(
        (n): n is number => typeof n === 'number' && Number.isFinite(n)
      )
    )
  ).sort((a, b) => a - b);

  const items: ExternalInputChannelViewItem[] = uniqueChannelNumbers.map((chNum) => {
    const detail = safetyRes?.activeExternalInputChannelDetails?.find(
      (d) => d.channelNumber === chNum
    );
    const diagCh = liveDiag.channels?.find((c) => c.channelNumber === chNum);
    const snapCh = liveSnapshot?.session?.mixer?.channels?.find(
      (c, idx) => (typeof c.id === 'number' ? c.id : idx + 1) === chNum
    );
    const baseName = detail?.channelName ?? `CH ${chNum}`;
    const channelName = diagCh?.assignedInputLabel
      ? `${baseName} · ${diagCh.assignedInputLabel}`
      : baseName;
    const inputType = detail?.inputSelect ?? diagCh?.inputSelect ?? snapCh?.inputSelect ?? null;
    const mute =
      typeof detail?.mute === 'boolean'
        ? detail.mute
        : typeof diagCh?.mute === 'boolean'
          ? diagCh.mute
          : typeof snapCh?.mute === 'boolean'
            ? snapCh.mute
            : null;
    const fader =
      typeof detail?.fader === 'number' && Number.isFinite(detail.fader)
        ? detail.fader
        : typeof diagCh?.fader === 'number' && Number.isFinite(diagCh.fader)
          ? diagCh.fader
          : typeof snapCh?.fader === 'number' && Number.isFinite(snapCh.fader)
            ? snapCh.fader
            : null;

    return {
      channelNumber: chNum,
      channelName,
      inputType,
      mute,
      fader,
    };
  });

  if (items.length === 0) {
    return {
      status: 'none',
      statusLabel: 'SIN CANALES EXTERNOS ACTIVOS',
      hasActiveExternalChannels: false,
      detectedCount: 0,
      channels: [],
      monitoringMode,
      channelSignature: 'none',
      unavailableReason: null,
      lastUpdatedIso: new Date().toISOString(),
    };
  }

  const channelSignature = items
    .map(
      (c) =>
        `${c.channelNumber}:${c.inputType ?? 'unknown'}:${c.mute === null ? 'na' : c.mute ? '1' : '0'}:${c.fader === null ? 'na' : c.fader.toFixed(3)}`
    )
    .join('|');

  return {
    status: 'active',
    statusLabel: 'CANALES EXTERNOS ACTIVOS — REVISAR ANTES DE CONTINUAR',
    hasActiveExternalChannels: true,
    detectedCount: items.length,
    channels: items,
    monitoringMode,
    channelSignature,
    unavailableReason: null,
    lastUpdatedIso: new Date().toISOString(),
  };
}

export interface PhysicalLoopbackLatencyPanelProps {
  diagnostics: ConnectionDiagnosticsSnapshot;
  isTransportBusy?: boolean;
  onConnectAudioDevice?: () => Promise<void> | void;
  onRefreshAudioDevices?: () => void;
  onDisableExternalSoftwareMonitoring?: () => void;
  getMainAudioContext?: () => Promise<AudioContext | null> | AudioContext | null;
  onPrepareLoopbackProfile?: (
    profile: 'balanced' | 'low-latency'
  ) => Promise<PreparedLoopbackProfileResult>;
  onCheckPhysicalLoopbackSafety?: () => PhysicalLoopbackSafetyCheck;
  acquireSharedInputStream?: (params: {
    consumerId: string;
    deviceId?: string;
    minChannels?: number;
    requiredSampleRate?: number | null;
    requireRawCaptureConstraints?: boolean;
  }) => SharedStreamAcquireResult;
  getEngineOpenStreamIds?: () => readonly string[];
  testerFactory?: () => PhysicalLoopbackLatencyTester;
  onSelectPerformanceProfile?: (profile: PerformanceProfileId) => Promise<void> | void;
  hardwareValidatorController?: HardwareValidationController;
  validatorFactory?: () => HardwareStabilityValidator;
  testGRunnerFactory?: () => ControlledProfileComparisonRunner;
}

export interface PhysicalLoopbackDiagnosticExportPayload {
  schemaVersion: 'case-physical-loopback-diag-v5';
  exportedAtIso: string;
  environment: ConnectionDiagnosticsSnapshot['environment'];
  machineId: string;
  machineName: string;
  sessionSampleRateHz: number;
  deviceSampleRateHz: number;
  activeRun: PhysicalLoopbackReport | null;
  abComparison: {
    balanced: PhysicalLoopbackReport | null;
    lowLatency: PhysicalLoopbackReport | null;
    evaluationState: 'unmeasured' | 'partial' | 'invalid' | 'valid';
    evaluationMessage: string;
    identicalBaseLatencyObserved: boolean;
  };
  experiments: {
    modeAStable: DiagnosticExperimentReport | null;
    modeBReopenStream: DiagnosticExperimentReport | null;
    modeCRebuildContext: DiagnosticExperimentReport | null;
  };
}

export function buildPhysicalLoopbackExportPayload(args: {
  diagnostics: ConnectionDiagnosticsSnapshot;
  activeRun: PhysicalLoopbackReport | null;
  balancedReport: PhysicalLoopbackReport | null;
  lowLatencyReport: PhysicalLoopbackReport | null;
  evaluationState: 'unmeasured' | 'partial' | 'invalid' | 'valid';
  evaluationMessage: string;
  identicalBaseLatencyObserved: boolean;
  modeAReport: DiagnosticExperimentReport | null;
  modeBReport: DiagnosticExperimentReport | null;
  modeCReport: DiagnosticExperimentReport | null;
}): PhysicalLoopbackDiagnosticExportPayload {
  return {
    schemaVersion: 'case-physical-loopback-diag-v5',
    exportedAtIso: new Date().toISOString(),
    environment: args.diagnostics.environment,
    machineId: args.diagnostics.machineId,
    machineName: args.diagnostics.machineName,
    sessionSampleRateHz: args.diagnostics.audioEngine.projectSampleRate,
    deviceSampleRateHz: args.diagnostics.audioEngine.deviceSampleRate,
    activeRun: args.activeRun,
    abComparison: {
      balanced: args.balancedReport,
      lowLatency: args.lowLatencyReport,
      evaluationState: args.evaluationState,
      evaluationMessage: args.evaluationMessage,
      identicalBaseLatencyObserved: args.identicalBaseLatencyObserved,
    },
    experiments: {
      modeAStable: args.modeAReport,
      modeBReopenStream: args.modeBReport,
      modeCRebuildContext: args.modeCReport,
    },
  };
}

function pickPreferredAudioBoxOrFirst<T extends { deviceId: string; label: string }>(
  devices: readonly T[],
  fallbackId = 'default'
): T | undefined {
  const audioBox = devices.find(
    (d) => d.deviceId !== 'default' && /audiobox|presonus/i.test(d.label)
  );
  if (audioBox) return audioBox;
  const nonDefault = devices.find((d) => d.deviceId !== 'default' && d.deviceId !== '');
  if (nonDefault) return nonDefault;
  return devices.find((d) => d.deviceId === fallbackId) ?? devices[0];
}

function getStatusPillStyle(status: PhysicalLoopbackStatus): {
  bg: string;
  ink: string;
  border: string;
} {
  switch (status) {
    case 'MEDICIÓN COMPLETADA':
      return {
        bg: 'var(--case-ok)',
        ink: 'var(--case-ok-ink)',
        border: 'var(--case-ok)',
      };
    case 'MEDICIÓN INVÁLIDA':
      return {
        bg: 'var(--case-danger)',
        ink: 'var(--case-danger-ink)',
        border: 'var(--case-danger)',
      };
    case 'MIDIENDO':
    case 'LISTO PARA MEDIR':
      return {
        bg: 'var(--case-accent-2)',
        ink: 'var(--case-accent-2-ink)',
        border: 'var(--case-accent-2)',
      };
    case 'SIN CONEXIÓN':
    default:
      return {
        bg: 'var(--case-panel)',
        ink: 'var(--case-ink-muted)',
        border: 'var(--case-border-muted)',
      };
  }
}

function formatProfileLabel(profile: PerformanceProfileId): string {
  return resolvePerformanceProfile(profile).label;
}

function extractEngineStreamInventory(
  diag: ConnectionDiagnosticsSnapshot,
  selectedInputDeviceId: string
): {
  engineOpenStreamIds: string[];
  engineStreamsForSelectedDeviceCount: number;
} {
  const audit = diag.inputRoutingAudit;
  if (!audit) {
    const connectedInputs = diag.detectedInputs.filter((d) => d.connected && !d.isVirtual);
    const sameDevice = connectedInputs.filter(
      (d) =>
        d.deviceId === selectedInputDeviceId ||
        (selectedInputDeviceId === 'default' && connectedInputs.length > 0)
    );
    return {
      engineOpenStreamIds: connectedInputs.map((d) => `connected:${d.deviceId}`),
      engineStreamsForSelectedDeviceCount: sameDevice.length,
    };
  }
  const engineOpenStreamIds = audit.distinctStreamIdsInUse ?? [];
  const matchingStreamIds = new Set<string>();
  for (const ch of audit.channels) {
    if (!ch.streamId || ch.streamId === 'virtual:test-synth') continue;
    if (
      ch.configuredDeviceId === selectedInputDeviceId ||
      ch.effectiveDeviceId === selectedInputDeviceId ||
      selectedInputDeviceId === 'default' ||
      ch.effectiveDeviceId === 'default'
    ) {
      matchingStreamIds.add(ch.streamId);
    }
  }
  return {
    engineOpenStreamIds,
    engineStreamsForSelectedDeviceCount: matchingStreamIds.size,
  };
}

function buildInvalidComparisonReport(args: {
  profile: 'balanced' | 'low-latency';
  experimentMode: PhysicalLoopbackReport['experimentMode'];
  diag: ConnectionDiagnosticsSnapshot;
  audioContext?: AudioContext | null;
  inputDeviceId: string;
  inputDeviceLabel: string;
  inputChannelIndex: number;
  outputDeviceId: string;
  outputDeviceLabel: string;
  sampleRate: number;
  stabilizationRequestedMs: number;
  error: string;
}): PhysicalLoopbackReport {
  const lb = args.diag.audioEngine.latencyBreakdown;
  const outputSinkApplied = args.diag.audioEngine.outputSinkApplied ?? true;
  const streamInv = extractEngineStreamInventory(args.diag, args.inputDeviceId);
  return {
    reportId: `invalid-${args.experimentMode}-${Date.now()}`,
    status: 'MEDICIÓN INVÁLIDA',
    measuredAtIso: new Date().toISOString(),
    experimentMode: args.experimentMode,
    audioContextOrigin: 'principal',
    usedTemporaryAudioContext: false,
    audioContextLogicalId: getLogicalAudioContextId(args.audioContext),
    performanceProfile: args.profile,
    requestedLatencyHint: lb.requestedLatencyHint,
    appliedLatencyHint: lb.appliedLatencyHint,
    audioBackend: args.diag.audioEngine.backend,
    workletQuantumFrames:
      args.diag.audioEngine.backend === 'scriptprocessor-fallback' ? 256 : 128,
    contextState: args.diag.audioEngine.contextState,
    inputDeviceId: args.inputDeviceId,
    inputDeviceLabel: args.inputDeviceLabel,
    inputChannelIndex: args.inputChannelIndex,
    outputDeviceId: args.outputDeviceId,
    outputDeviceLabel: args.outputDeviceLabel,
    outputChannelIndex: 0,
    outputSinkApplied,
    outputSinkWarning: args.diag.audioEngine.outputSinkWarning ?? null,
    outputDeviceInfo: {
      requestedOutputDeviceId: args.outputDeviceId,
      requestedOutputDeviceLabel: args.outputDeviceLabel,
      availableOutputDevicesCount: args.diag.detectedOutputs.length,
      usingDefaultSystemOutput: args.outputDeviceId === 'default' || !outputSinkApplied,
      outputSinkApplied,
      outputSinkWarning: args.diag.audioEngine.outputSinkWarning ?? null,
    },
    inputStreamInfo: {
      selectedInputDeviceId: args.inputDeviceId,
      selectedInputDeviceLabel: args.inputDeviceLabel,
      inputChannelIndex: args.inputChannelIndex,
      streamId: null,
      trackId: null,
      trackLabel: null,
      trackReadyState: 'unknown',
      channelCount: null,
      reportedSampleRate: null,
      reportedLatencyMs: null,
    },
    streamAcquisitionMode: 'independent-diagnostic-stream',
    streamReuseFallbackReason: null,
    concurrentStreams: {
      verifiableByBrowser: true,
      engineOpenStreamIds: streamInv.engineOpenStreamIds,
      engineStreamsForSelectedDeviceCount: streamInv.engineStreamsForSelectedDeviceCount,
      sameDeviceEngineStreamDetected: streamInv.engineStreamsForSelectedDeviceCount > 0,
      diagnosticStreamsOpen: 0,
      totalObservableStreamsInTab: streamInv.engineOpenStreamIds.length,
      note: 'No se abrió stream diagnóstico debido a condición inválida o bloqueada.',
    },
    stabilization: {
      requestedMs: args.stabilizationRequestedMs,
      effectiveElapsedMs: 0,
      confirmed: false,
      audioContextState: args.diag.audioEngine.contextState,
      trackReadyState: 'unknown',
      discardedSamples: 0,
      blocksProcessed: 0,
      hadInputSignalBus: false,
      inputChannelCount: 0,
      firstTrialStartIso: null,
      note: args.error,
    },
    sampleRate: args.sampleRate,
    executionMode:
      args.diag.audioEngine.backend === 'scriptprocessor-fallback'
        ? 'scriptprocessor-fallback'
        : 'audioworklet',
    averageCorrelation: null,
    apiEstimate: {
      baseLatencyMs: lb.baseLatencyKnown ? lb.baseLatencyMs : null,
      outputLatencyMs:
        lb.outputLatencySource !== 'unavailable' ? lb.reportedOutputLatencyMs : null,
      outputLatencySource: lb.outputLatencySource,
      captureLatencyMs: lb.reportedCaptureLatencyKnown ? lb.reportedCaptureLatencyMs : null,
      reportedInputSampleRate: null,
      reportedAudioContextSampleRate: args.sampleRate,
      sampleRateMismatch: false,
    },
    measurement: null,
    warnings: [],
    error: args.error,
  };
}

function formatMsOrStatus(
  value: number | null | undefined,
  reportPresent: boolean,
  unavailableLabel = 'No disponible'
): string {
  if (!reportPresent) return 'Sin medir';
  if (typeof value === 'number' && Number.isFinite(value)) {
    return `${value.toFixed(2)} ms`;
  }
  return unavailableLabel;
}

function getVerdictBadgeStyle(verdict: ValidationRequirementVerdict): {
  bg: string;
  ink: string;
  border: string;
} {
  if (verdict === 'APROBADO') {
    return {
      bg: 'var(--case-ok)',
      ink: 'var(--case-ok-ink)',
      border: 'var(--case-ok)',
    };
  }
  if (verdict === 'FALLIDO') {
    return {
      bg: 'var(--case-danger)',
      ink: 'var(--case-danger-ink)',
      border: 'var(--case-danger)',
    };
  }
  return {
    bg: 'var(--case-accent-2)',
    ink: 'var(--case-accent-2-ink)',
    border: 'var(--case-accent-2)',
  };
}

function getTestGVerdictStyle(verdict: ControlledComparisonVerdict): {
  bg: string;
  ink: string;
  border: string;
} {
  if (
    verdict === 'LOW_LATENCY_MEJORA' ||
    verdict === 'AA_ESTABLE' ||
    verdict === 'EXPERIMENTAL_ESTABLE'
  ) {
    return {
      bg: 'var(--case-ok)',
      ink: 'var(--case-ok-ink)',
      border: 'var(--case-ok)',
    };
  }
  if (
    verdict === 'INVÁLIDO' ||
    verdict === 'ABORTADO' ||
    verdict === 'EXPERIMENTAL_INVALIDO' ||
    verdict === 'EXPERIMENTAL_ABORTADO'
  ) {
    return {
      bg: 'var(--case-danger)',
      ink: 'var(--case-danger-ink)',
      border: 'var(--case-danger)',
    };
  }
  return {
    bg: 'var(--case-accent-2)',
    ink: 'var(--case-accent-2-ink)',
    border: 'var(--case-accent-2)',
  };
}

export const PhysicalLoopbackLatencyPanel: React.FC<PhysicalLoopbackLatencyPanelProps> = ({
  diagnostics,
  isTransportBusy = false,
  onConnectAudioDevice,
  onRefreshAudioDevices,
  onDisableExternalSoftwareMonitoring,
  getMainAudioContext,
  onPrepareLoopbackProfile,
  onCheckPhysicalLoopbackSafety,
  acquireSharedInputStream,
  getEngineOpenStreamIds,
  testerFactory,
  onSelectPerformanceProfile,
  hardwareValidatorController,
  validatorFactory,
  testGRunnerFactory,
}) => {
  const physicalInputs = React.useMemo(
    () => diagnostics.detectedInputs.filter((d) => !d.isVirtual),
    [diagnostics.detectedInputs]
  );
  const outputs = diagnostics.detectedOutputs;

  const preferredInput = React.useMemo(
    () => pickPreferredAudioBoxOrFirst(physicalInputs),
    [physicalInputs]
  );

  const [selectedInputId, setSelectedInputId] = React.useState<string>(
    () => preferredInput?.deviceId ?? 'default'
  );
  const [selectedInputChannel, setSelectedInputChannel] = React.useState<number>(0);
  const [outputGain, setOutputGain] = React.useState<number>(0.2);
  const [stabilizationWindowMs, setStabilizationWindowMs] = React.useState<number>(500);

  const [progress, setProgress] = React.useState<PhysicalLoopbackProgress | null>(null);
  const [isMeasuring, setIsMeasuring] = React.useState(false);
  const [activeRunLabel, setActiveRunLabel] = React.useState<string | null>(null);
  const [report, setReport] = React.useState<PhysicalLoopbackReport | null>(null);
  const [balancedReport, setBalancedReport] = React.useState<PhysicalLoopbackReport | null>(null);
  const [lowLatencyReport, setLowLatencyReport] = React.useState<PhysicalLoopbackReport | null>(null);

  const [modeAReport, setModeAReport] = React.useState<DiagnosticExperimentReport | null>(null);
  const [modeBReport, setModeBReport] = React.useState<DiagnosticExperimentReport | null>(null);
  const [modeCReport, setModeCReport] = React.useState<DiagnosticExperimentReport | null>(null);
  const [activeExperimentTab, setActiveExperimentTab] =
    React.useState<DiagnosticExperimentMode>('mode-a-stable');
  const [exportStatusNote, setExportStatusNote] = React.useState<string | null>(null);

  // Automatic Hardware & Audio Stability Validator state (Intervención 07)
  const [isValidating, setIsValidating] = React.useState(false);
  const [validationProgress, setValidationProgress] =
    React.useState<HardwareValidationProgress | null>(null);
  const [validationElapsedClockMs, setValidationElapsedClockMs] = React.useState<number>(0);
  const [consentPrompt, setConsentPrompt] = React.useState<{
    reason: SharedStreamIncompatibilityReason | 'engine-policy';
    detail: string;
    preparation: PreparationResult;
  } | null>(null);
  const [validationHistory, setValidationHistory] = React.useState<HardwareValidationReport[]>([]);
  const [selectedValidationRunId, setSelectedValidationRunId] = React.useState<string | null>(null);
  const [validationExportNote, setValidationExportNote] = React.useState<string | null>(null);
  const [validationRuntimeError, setValidationRuntimeError] = React.useState<string | null>(null);

  // Test G — Controlled Profile Comparison (BALANCED vs LOW LATENCY, Intervención 08)
  const [isRunningTestG, setIsRunningTestG] = React.useState(false);
  const [testGProgress, setTestGProgress] =
    React.useState<ControlledComparisonProgress | null>(null);
  const [testGReport, setTestGReport] =
    React.useState<ControlledProfileComparisonReport | null>(null);
  const [testGRuntimeError, setTestGRuntimeError] = React.useState<string | null>(null);
  const [testGExportNote, setTestGExportNote] = React.useState<string | null>(null);
  const [showTestGTrials, setShowTestGTrials] = React.useState<boolean>(false);

  // Independent A/A Control Mode (BALANCED -> BALANCED -> BALANCED, Intervención 13 + 15)
  const [isRunningAaControl, setIsRunningAaControl] = React.useState(false);
  const [aaProgress, setAaProgress] =
    React.useState<ControlledComparisonProgress | null>(null);
  const [aaReport, setAaReport] =
    React.useState<ControlledProfileComparisonReport | null>(null);
  const [aaHistory, setAaHistory] = React.useState<ControlledProfileComparisonReport[]>([]);
  const [selectedAaRunId, setSelectedAaRunId] = React.useState<string | null>(null);
  const [aaRuntimeError, setAaRuntimeError] = React.useState<string | null>(null);
  const [aaExportNote, setAaExportNote] = React.useState<string | null>(null);
  const [showAaTrials, setShowAaTrials] = React.useState<boolean>(false);
  const [selectedContextDetailKey, setSelectedContextDetailKey] = React.useState<string | null>(null);

  // Experimental Isolated A/A Mode (omit AudioEngine MediaStreamAudioSourceNode, Intervención 16)
  const [isRunningAaIsolated, setIsRunningAaIsolated] = React.useState(false);
  const [aaIsolatedProgress, setAaIsolatedProgress] =
    React.useState<ControlledComparisonProgress | null>(null);
  const [aaIsolatedReport, setAaIsolatedReport] =
    React.useState<ControlledProfileComparisonReport | null>(null);
  const [aaIsolatedHistory, setAaIsolatedHistory] = React.useState<
    ControlledProfileComparisonReport[]
  >([]);
  const [selectedAaIsolatedRunId, setSelectedAaIsolatedRunId] = React.useState<string | null>(null);
  const [aaIsolatedRuntimeError, setAaIsolatedRuntimeError] = React.useState<string | null>(null);
  const [aaIsolatedExportNote, setAaIsolatedExportNote] = React.useState<string | null>(null);
  const [showAaIsolatedTrials, setShowAaIsolatedTrials] = React.useState<boolean>(false);

  // Unified Preview Validation Suite (Control A/A -> Prueba G)
  const [isConnectingDevice, setIsConnectingDevice] = React.useState(false);
  const [connectDeviceError, setConnectDeviceError] = React.useState<string | null>(null);
  const [readinessRefreshTick, setReadinessRefreshTick] = React.useState(0);
  const [isRunningFullSuite, setIsRunningFullSuite] = React.useState(false);
  const [fullSuiteStage, setFullSuiteStage] = React.useState<
    'connecting' | 'aa-control' | 'test-g' | null
  >(null);
  const [fullSuiteStatusNote, setFullSuiteStatusNote] = React.useState<string | null>(null);
  const [summaryFormatter, setSummaryFormatter] = React.useState<
    ((report: ControlledProfileComparisonReport) => string) | null
  >(null);
  const [showFullSummaryMap, setShowFullSummaryMap] = React.useState<Record<string, boolean>>({});

  // Automated Intervención 20 (Physical RTL <= 20 ms) state
  const [isRunningI20, setIsRunningI20] = React.useState(false);
  const [i20Progress, setI20Progress] = React.useState<Intervention20RunProgress | null>(null);
  const [i20Report, setI20Report] = React.useState<Intervention20ValidationReport | null>(null);
  const [i20RuntimeError, setI20RuntimeError] = React.useState<string | null>(null);
  const [i20ExportNote, setI20ExportNote] = React.useState<string | null>(null);
  const [showI20FullReport, setShowI20FullReport] = React.useState<boolean>(true);

  // External input status pre-check for Test G (Intervención 11)
  const [externalInputsState, setExternalInputsState] =
    React.useState<ExternalInputsStatusSnapshot>(() =>
      resolveExternalInputsStatus({
        diagnostics,
        onCheckPhysicalLoopbackSafety,
        hardwareValidatorController,
      })
    );
  const [externalWarningReviewed, setExternalWarningReviewed] = React.useState<boolean>(false);
  const [reviewedChannelSignature, setReviewedChannelSignature] = React.useState<string | null>(
    null
  );

  const testerRef = React.useRef<PhysicalLoopbackLatencyTester | null>(null);
  const validatorRef = React.useRef<HardwareStabilityValidator | null>(null);
  const testGRunnerRef = React.useRef<ControlledProfileComparisonRunner | null>(null);
  const aaRunnerRef = React.useRef<ControlledProfileComparisonRunner | null>(null);
  const aaIsolatedRunnerRef = React.useRef<ControlledProfileComparisonRunner | null>(null);
  const fullSuiteRunnerRef = React.useRef<ControlledProfileComparisonRunner | null>(null);
  const i20ValidatorRef = React.useRef<Intervention20Validator | null>(null);
  const fullSuiteAbortedRef = React.useRef(false);
  const mountedRef = React.useRef(true);
  const comparisonCancelledRef = React.useRef(false);
  const latestDiagnosticsRef = React.useRef(diagnostics);
  latestDiagnosticsRef.current = diagnostics;
  const fallbackProfileRef = React.useRef<PerformanceProfileId>(
    diagnostics.audioEngine.performanceProfile
  );
  fallbackProfileRef.current = diagnostics.audioEngine.performanceProfile;

  const refreshExternalInputsStatus = React.useCallback((): ExternalInputsStatusSnapshot => {
    const next = resolveExternalInputsStatus({
      diagnostics: latestDiagnosticsRef.current,
      onCheckPhysicalLoopbackSafety,
      hardwareValidatorController,
    });
    setExternalInputsState((prev) => {
      if (
        prev.status === next.status &&
        prev.channelSignature === next.channelSignature &&
        prev.monitoringMode === next.monitoringMode &&
        prev.unavailableReason === next.unavailableReason
      ) {
        return prev;
      }
      return next;
    });
    if (next.status !== 'active') {
      setExternalWarningReviewed(false);
      setReviewedChannelSignature(null);
    } else if (
      reviewedChannelSignature !== null &&
      reviewedChannelSignature !== next.channelSignature
    ) {
      setExternalWarningReviewed(false);
      setReviewedChannelSignature(null);
    }
    return next;
  }, [hardwareValidatorController, onCheckPhysicalLoopbackSafety, reviewedChannelSignature]);

  React.useEffect(() => {
    refreshExternalInputsStatus();
  }, [diagnostics, refreshExternalInputsStatus]);

  React.useEffect(() => {
    if (!(aaReport || aaIsolatedReport || testGReport) || summaryFormatter) return;
    let active = true;
    void import('../../audio/ControlledProfileComparison')
      .then((mod) => {
        if (active && mountedRef.current) {
          setSummaryFormatter(() => mod.formatControlledProfileComparisonSummary);
        }
      })
      .catch(() => {
        // Summary formatter remains optional if dynamic chunk cannot be loaded
      });
    return () => {
      active = false;
    };
  }, [aaIsolatedReport, aaReport, summaryFormatter, testGReport]);

  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      comparisonCancelledRef.current = true;
      fullSuiteAbortedRef.current = true;
      validatorRef.current?.abort();
      validatorRef.current = null;
      fullSuiteRunnerRef.current?.abort('Panel cerrado durante Validación Completa.');
      fullSuiteRunnerRef.current = null;
      testGRunnerRef.current?.abort('Panel cerrado durante Prueba G.');
      testGRunnerRef.current = null;
      aaRunnerRef.current?.abort('Panel cerrado durante Control A/A.');
      aaRunnerRef.current = null;
      aaIsolatedRunnerRef.current?.abort('Panel cerrado durante Control A/A Experimental.');
      aaIsolatedRunnerRef.current = null;
      i20ValidatorRef.current?.abort('Panel cerrado durante Validación Intervención 20.');
      i20ValidatorRef.current = null;
      testerRef.current?.dispose();
      testerRef.current = null;
    };
  }, []);

  React.useEffect(() => {
    if (!isValidating) return;
    const t0 = Date.now();
    setValidationElapsedClockMs(0);
    const id = setInterval(() => {
      if (mountedRef.current) {
        setValidationElapsedClockMs(Date.now() - t0);
      }
    }, 200);
    return () => clearInterval(id);
  }, [isValidating]);

  React.useEffect(() => {
    if (
      physicalInputs.length > 0 &&
      !physicalInputs.some((d) => d.deviceId === selectedInputId)
    ) {
      setSelectedInputId(preferredInput?.deviceId ?? physicalInputs[0].deviceId);
    }
  }, [physicalInputs, preferredInput, selectedInputId]);

  const canAttemptConnection =
    diagnostics.environment.mediaDevicesAvailable &&
    diagnostics.environment.permissionState !== 'denied' &&
    physicalInputs.length > 0;

  const activeMonitorChannels = React.useMemo(
    () => diagnostics.channels.filter((ch) => ch.monitorEnabled),
    [diagnostics.channels]
  );

  const transportState = diagnostics.audioEngine.transportState ?? 'STOP';
  const transportBlocked = isTransportBusy || transportState !== 'STOP';
  const auxLoopbackBlocked = Boolean(diagnostics.audioEngine.auxLoopbackActive);
  const monitorBlocked = activeMonitorChannels.length > 0;
  const rebuildPending = diagnostics.audioEngine.latencyBreakdown.latencyHintRebuildPending;

  const safetyReasons = React.useMemo(() => {
    const reasons: string[] = [];
    if (transportBlocked) {
      reasons.push(
        `Transporte activo o fuera de STOP (estado: ${transportState}). Detené el transporte completamente antes de medir.`
      );
    }
    if (monitorBlocked) {
      reasons.push(
        `MON ON detectado en C.A.S.E. (CH ${activeMonitorChannels.map((c) => c.channelNumber).join(', ')}): todos los canales deben tener MON OFF.`
      );
    }
    if (auxLoopbackBlocked) {
      reasons.push('AUX Loopback interno activo: desactivalo antes de iniciar la medición física.');
    }
    return reasons;
  }, [
    activeMonitorChannels,
    auxLoopbackBlocked,
    monitorBlocked,
    transportBlocked,
    transportState,
  ]);

  const isSafetyBlocked = safetyReasons.length > 0;

  const status: PhysicalLoopbackStatus = React.useMemo(() => {
    if (isMeasuring) return 'MIDIENDO';
    if (!canAttemptConnection) return 'SIN CONEXIÓN';
    if (report) return report.status;
    return 'LISTO PARA MEDIR';
  }, [canAttemptConnection, isMeasuring, report]);

  const selectedInputObj =
    physicalInputs.find((d) => d.deviceId === selectedInputId) ?? preferredInput;

  const activeOutputId = diagnostics.audioEngine.selectedOutputDeviceId ?? 'default';
  const selectedOutputObj = outputs.find((d) => d.deviceId === activeOutputId);

  const resolvedInputLabel =
    selectedInputObj?.profileName ??
    selectedInputObj?.label ??
    'Entrada predeterminada del navegador';
  const resolvedOutputLabel =
    selectedOutputObj?.label ??
    (activeOutputId !== 'default'
      ? activeOutputId
      : 'Salida predeterminada del sistema / navegador');

  const evaluateLiveSafety = (): PhysicalLoopbackSafetyCheck => {
    if (onCheckPhysicalLoopbackSafety) {
      return onCheckPhysicalLoopbackSafety();
    }
    return {
      safe: safetyReasons.length === 0,
      reasons: safetyReasons,
    };
  };

  const buildSharedMeasureOptions = (args: {
    audioContext: AudioContext;
    diagSnapshot: ConnectionDiagnosticsSnapshot;
    experimentMode: PhysicalLoopbackReport['experimentMode'];
  }) => {
    const lb = args.diagSnapshot.audioEngine.latencyBreakdown;
    const devId = args.diagSnapshot.audioEngine.selectedOutputDeviceId ?? activeOutputId;
    const outObj = args.diagSnapshot.detectedOutputs.find((d) => d.deviceId === devId);
    const outLabel =
      outObj?.label ??
      (devId !== 'default' ? devId : 'Salida predeterminada del sistema / navegador');
    const resolvedInputId = selectedInputObj?.deviceId ?? selectedInputId;
    const streamInv = extractEngineStreamInventory(args.diagSnapshot, resolvedInputId);

    return {
      audioContext: args.audioContext,
      experimentMode: args.experimentMode,
      performanceProfile: args.diagSnapshot.audioEngine.performanceProfile,
      requestedLatencyHint: lb.requestedLatencyHint,
      appliedLatencyHint: lb.appliedLatencyHint,
      audioBackend: args.diagSnapshot.audioEngine.backend,
      inputDeviceId: resolvedInputId,
      inputDeviceLabel: resolvedInputLabel,
      inputChannelIndex: selectedInputChannel,
      outputDeviceId: devId,
      outputDeviceLabel: outLabel,
      availableOutputDevicesCount: args.diagSnapshot.detectedOutputs.length,
      outputChannelIndex: 0,
      outputSinkApplied: args.diagSnapshot.audioEngine.outputSinkApplied,
      outputSinkWarning: args.diagSnapshot.audioEngine.outputSinkWarning,
      engineOpenStreamIds: streamInv.engineOpenStreamIds,
      engineStreamsForSelectedDeviceCount: streamInv.engineStreamsForSelectedDeviceCount,
      getEngineOpenStreamIds,
      acquireSharedInputStream,
      trialCount: 5,
      outputGain,
      stabilizationWindowMs,
      safetyCheck: () => {
        const res = evaluateLiveSafety();
        return { safe: res.safe, reason: res.reasons[0] };
      },
      onProgress: (p: PhysicalLoopbackProgress) => {
        if (mountedRef.current) {
          setProgress(p);
        }
      },
    };
  };

  const runSinglePassOnContext = async (args: {
    audioContext: AudioContext;
    diagSnapshot: ConnectionDiagnosticsSnapshot;
    label: string;
    experimentMode: PhysicalLoopbackReport['experimentMode'];
  }): Promise<PhysicalLoopbackReport> => {
    const tester = testerFactory ? testerFactory() : new PhysicalLoopbackLatencyTester();
    testerRef.current?.dispose();
    testerRef.current = tester;

    if (mountedRef.current) {
      setActiveRunLabel(args.label);
      setProgress({
        phase: 'initializing',
        completedTrials: 0,
        totalTrials: 5,
        currentTrialIndex: 0,
        stabilizationTargetMs: stabilizationWindowMs,
      });
    }

    return tester.measure(buildSharedMeasureOptions(args));
  };

  const handleStartActiveMeasurement = async () => {
    if (isMeasuring || !canAttemptConnection || isSafetyBlocked) {
      return;
    }

    const activeProfile =
      diagnostics.audioEngine.performanceProfile === 'low-latency' ? 'low-latency' : 'balanced';

    const liveSafety = evaluateLiveSafety();
    if (!liveSafety.safe) {
      setReport(
        buildInvalidComparisonReport({
          profile: activeProfile,
          experimentMode: 'single',
          diag: diagnostics,
          inputDeviceId: selectedInputObj?.deviceId ?? selectedInputId,
          inputDeviceLabel: resolvedInputLabel,
          inputChannelIndex: selectedInputChannel,
          outputDeviceId: activeOutputId,
          outputDeviceLabel: resolvedOutputLabel,
          sampleRate: diagnostics.audioEngine.deviceSampleRate,
          stabilizationRequestedMs: stabilizationWindowMs,
          error: liveSafety.reasons.join(' '),
        })
      );
      return;
    }

    comparisonCancelledRef.current = false;
    setIsMeasuring(true);
    setReport(null);

    try {
      const mainCtx = getMainAudioContext ? await getMainAudioContext() : null;
      if (!mainCtx || (mainCtx.state as string) === 'closed') {
        if (mountedRef.current) {
          setReport(
            buildInvalidComparisonReport({
              profile: activeProfile,
              experimentMode: 'single',
              diag: diagnostics,
              inputDeviceId: selectedInputObj?.deviceId ?? selectedInputId,
              inputDeviceLabel: resolvedInputLabel,
              inputChannelIndex: selectedInputChannel,
              outputDeviceId: activeOutputId,
              outputDeviceLabel: resolvedOutputLabel,
              sampleRate: diagnostics.audioEngine.deviceSampleRate,
              stabilizationRequestedMs: stabilizationWindowMs,
              error:
                'El AudioContext principal de C.A.S.E. no está disponible. No se creará ningún AudioContext temporal.',
            })
          );
        }
        return;
      }

      const result = await runSinglePassOnContext({
        audioContext: mainCtx,
        diagSnapshot: diagnostics,
        experimentMode: 'single',
        label: `Perfil activo (${formatProfileLabel(diagnostics.audioEngine.performanceProfile)})`,
      });

      if (mountedRef.current) {
        setReport(result);
        if (result.performanceProfile === 'balanced') {
          setBalancedReport(result);
        } else if (result.performanceProfile === 'low-latency') {
          setLowLatencyReport(result);
        }
      }
    } finally {
      if (mountedRef.current) {
        setIsMeasuring(false);
        setActiveRunLabel(null);
      }
    }
  };

  const executeProfileTrial = async (
    targetProfile: 'balanced' | 'low-latency'
  ): Promise<PhysicalLoopbackReport | null> => {
    const expectedHint: AudioContextLatencyCategory =
      targetProfile === 'low-latency' ? 'interactive' : 'balanced';
    const experimentMode: PhysicalLoopbackReport['experimentMode'] =
      targetProfile === 'balanced' ? 'profile-a' : 'profile-b';

    const liveSafety = evaluateLiveSafety();
    if (!liveSafety.safe) {
      const blockedReport = buildInvalidComparisonReport({
        profile: targetProfile,
        experimentMode,
        diag: diagnostics,
        inputDeviceId: selectedInputObj?.deviceId ?? selectedInputId,
        inputDeviceLabel: resolvedInputLabel,
        inputChannelIndex: selectedInputChannel,
        outputDeviceId: activeOutputId,
        outputDeviceLabel: resolvedOutputLabel,
        sampleRate: diagnostics.audioEngine.deviceSampleRate,
        stabilizationRequestedMs: stabilizationWindowMs,
        error: liveSafety.reasons.join(' '),
      });
      if (mountedRef.current) {
        setReport(blockedReport);
        if (targetProfile === 'balanced') setBalancedReport(blockedReport);
        else setLowLatencyReport(blockedReport);
      }
      return blockedReport;
    }

    if (!onPrepareLoopbackProfile) {
      const missingPrep = buildInvalidComparisonReport({
        profile: targetProfile,
        experimentMode,
        diag: diagnostics,
        inputDeviceId: selectedInputObj?.deviceId ?? selectedInputId,
        inputDeviceLabel: resolvedInputLabel,
        inputChannelIndex: selectedInputChannel,
        outputDeviceId: activeOutputId,
        outputDeviceLabel: resolvedOutputLabel,
        sampleRate: diagnostics.audioEngine.deviceSampleRate,
        stabilizationRequestedMs: stabilizationWindowMs,
        error:
          'No está conectado el controlador del motor principal para cambiar y verificar el perfil antes de medir.',
      });
      if (mountedRef.current) {
        setReport(missingPrep);
        if (targetProfile === 'balanced') setBalancedReport(missingPrep);
        else setLowLatencyReport(missingPrep);
      }
      return missingPrep;
    }

    if (mountedRef.current) {
      setActiveRunLabel(
        `Preparando ${targetProfile === 'balanced' ? 'Prueba A (BALANCED)' : 'Prueba B (LOW LATENCY)'}...`
      );
    }

    const prepared = await onPrepareLoopbackProfile(targetProfile);
    if (comparisonCancelledRef.current || !mountedRef.current) return null;

    const freshDiag = prepared.diagnostics;
    const lb = freshDiag.audioEngine.latencyBreakdown;
    const effectiveRate = prepared.audioContext?.sampleRate || freshDiag.audioEngine.deviceSampleRate;

    if (
      !prepared.audioContext ||
      (prepared.audioContext.state as string) === 'closed' ||
      freshDiag.audioEngine.backend === 'uninitialized'
    ) {
      const invalidBackendReport = buildInvalidComparisonReport({
        profile: targetProfile,
        experimentMode,
        diag: freshDiag,
        audioContext: prepared.audioContext,
        inputDeviceId: selectedInputObj?.deviceId ?? selectedInputId,
        inputDeviceLabel: resolvedInputLabel,
        inputChannelIndex: selectedInputChannel,
        outputDeviceId: freshDiag.audioEngine.selectedOutputDeviceId ?? activeOutputId,
        outputDeviceLabel: resolvedOutputLabel,
        sampleRate: effectiveRate,
        stabilizationRequestedMs: stabilizationWindowMs,
        error: `El backend del motor principal no quedó inicializado para ${formatProfileLabel(targetProfile)} (estado=${freshDiag.audioEngine.backend}).`,
      });
      setReport(invalidBackendReport);
      if (targetProfile === 'balanced') setBalancedReport(invalidBackendReport);
      else setLowLatencyReport(invalidBackendReport);
      return invalidBackendReport;
    }

    if (lb.latencyHintRebuildPending || lb.appliedLatencyHint !== expectedHint) {
      const invalidHintReport = buildInvalidComparisonReport({
        profile: targetProfile,
        experimentMode,
        diag: freshDiag,
        audioContext: prepared.audioContext,
        inputDeviceId: selectedInputObj?.deviceId ?? selectedInputId,
        inputDeviceLabel: resolvedInputLabel,
        inputChannelIndex: selectedInputChannel,
        outputDeviceId: freshDiag.audioEngine.selectedOutputDeviceId ?? activeOutputId,
        outputDeviceLabel: resolvedOutputLabel,
        sampleRate: effectiveRate,
        stabilizationRequestedMs: stabilizationWindowMs,
        error: `El perfil ${formatProfileLabel(targetProfile)} no se aplicó realmente en el AudioContext principal (solicitado='${expectedHint}', aplicado='${lb.appliedLatencyHint ?? 'null'}', rebuildPending=${String(lb.latencyHintRebuildPending)}). Comparación no válida.`,
      });
      setReport(invalidHintReport);
      if (targetProfile === 'balanced') setBalancedReport(invalidHintReport);
      else setLowLatencyReport(invalidHintReport);
      return invalidHintReport;
    }

    const result = await runSinglePassOnContext({
      audioContext: prepared.audioContext,
      diagSnapshot: freshDiag,
      experimentMode,
      label:
        targetProfile === 'balanced' ? 'Prueba A — BALANCED' : 'Prueba B — LOW LATENCY',
    });

    if (mountedRef.current) {
      setReport(result);
      if (targetProfile === 'balanced') setBalancedReport(result);
      else setLowLatencyReport(result);
    }
    return result;
  };

  const handleRunProfileTrial = async (targetProfile: 'balanced' | 'low-latency') => {
    if (isMeasuring || !canAttemptConnection || isSafetyBlocked) return;
    comparisonCancelledRef.current = false;
    setIsMeasuring(true);
    setReport(null);
    try {
      await executeProfileTrial(targetProfile);
    } finally {
      if (mountedRef.current) {
        setIsMeasuring(false);
        setActiveRunLabel(null);
      }
    }
  };

  const handleRunBalancedVsLowComparison = async () => {
    if (isMeasuring || !canAttemptConnection || isSafetyBlocked) return;
    comparisonCancelledRef.current = false;
    setIsMeasuring(true);
    setReport(null);
    setBalancedReport(null);
    setLowLatencyReport(null);
    try {
      const resA = await executeProfileTrial('balanced');
      if (!resA || comparisonCancelledRef.current || !mountedRef.current) return;

      testerRef.current?.dispose();
      testerRef.current = null;

      await executeProfileTrial('low-latency');
    } finally {
      if (mountedRef.current) {
        setIsMeasuring(false);
        setActiveRunLabel(null);
      }
    }
  };

  const handleRunExperimentMode = async (mode: DiagnosticExperimentMode) => {
    if (isMeasuring || !canAttemptConnection || isSafetyBlocked) return;
    comparisonCancelledRef.current = false;
    setIsMeasuring(true);
    setActiveExperimentTab(mode);
    setExportStatusNote(null);

    try {
      const mainCtx = getMainAudioContext ? await getMainAudioContext() : null;
      if (!mainCtx || (mainCtx.state as string) === 'closed') {
        const failedExp: DiagnosticExperimentReport = {
          experimentId: `exp-no-ctx-${Date.now()}`,
          mode,
          title: `Experimento ${mode}`,
          startedAtIso: new Date().toISOString(),
          completedAtIso: new Date().toISOString(),
          status: 'INVÁLIDO',
          rounds: [],
          sameAudioContextAcrossRounds: false,
          sameStreamAcrossRounds: false,
          sameNodesAcrossRounds: false,
          distinctAudioContextIds: [],
          distinctStreamIds: [],
          roundAveragesMs: [],
          overallAverageMs: null,
          minRoundAverageMs: null,
          maxRoundAverageMs: null,
          interRoundSpreadMs: null,
          interRoundStdDevMs: null,
          validRounds: 0,
          totalRounds: mode === 'mode-c-rebuild-context' ? 2 : 3,
          concurrentStreams: {
            verifiableByBrowser: false,
            engineOpenStreamIds: [],
            engineStreamsForSelectedDeviceCount: 0,
            sameDeviceEngineStreamDetected: false,
            diagnosticStreamsOpen: 0,
            totalObservableStreamsInTab: 0,
            note: 'AudioContext principal no disponible.',
          },
          limitationDetected: false,
          limitationReason: null,
          alternativeMethodProposal: null,
          warnings: [],
          error:
            'El AudioContext principal de C.A.S.E. no está disponible. No se creará ningún AudioContext temporal.',
        };
        if (mountedRef.current) {
          if (mode === 'mode-a-stable') setModeAReport(failedExp);
          else if (mode === 'mode-b-reopen-stream') setModeBReport(failedExp);
          else setModeCReport(failedExp);
        }
        return;
      }

      const tester = testerFactory ? testerFactory() : new PhysicalLoopbackLatencyTester();
      testerRef.current?.dispose();
      testerRef.current = tester;

      const baseOpts = buildSharedMeasureOptions({
        audioContext: mainCtx,
        diagSnapshot: diagnostics,
        experimentMode: mode,
      });

      if (mode === 'mode-a-stable') {
        setActiveRunLabel('Modo A: 3 rondas con AudioContext y MediaStream fijos');
        const exp = await tester.runModeAStableContextAndStream({
          ...baseOpts,
          interRoundPauseMs: 1000,
          roundCount: 3,
        });
        if (mountedRef.current) {
          setModeAReport(exp);
          const lastValid = [...exp.rounds].reverse().find((r) => r.report.measurement?.valid);
          if (lastValid) setReport(lastValid.report);
        }
      } else if (mode === 'mode-b-reopen-stream') {
        setActiveRunLabel('Modo B: 3 rondas reabriendo solo MediaStream');
        const exp = await tester.runModeBReopenMediaStream({
          ...baseOpts,
          interRoundPauseMs: 400,
          roundCount: 3,
        });
        if (mountedRef.current) {
          setModeBReport(exp);
          const lastValid = [...exp.rounds].reverse().find((r) => r.report.measurement?.valid);
          if (lastValid) setReport(lastValid.report);
        }
      } else {
        setActiveRunLabel('Modo C: Reconstruir AudioContext conservando MediaStream');
        const exp = await tester.runModeCRebuildAudioContextKeepStream({
          ...baseOpts,
          prepareAudioContextRebuild: onPrepareLoopbackProfile
            ? async (targetProfile) => {
                const prep = await onPrepareLoopbackProfile(targetProfile);
                const freshLb = prep.diagnostics.audioEngine.latencyBreakdown;
                const devId =
                  prep.diagnostics.audioEngine.selectedOutputDeviceId ?? activeOutputId;
                const outObj = prep.diagnostics.detectedOutputs.find(
                  (d) => d.deviceId === devId
                );
                return {
                  audioContext: prep.audioContext,
                  performanceProfile: prep.diagnostics.audioEngine.performanceProfile,
                  requestedLatencyHint: freshLb.requestedLatencyHint,
                  appliedLatencyHint: freshLb.appliedLatencyHint,
                  audioBackend: prep.diagnostics.audioEngine.backend,
                  latencyHintRebuildPending: freshLb.latencyHintRebuildPending,
                  outputDeviceId: devId,
                  outputDeviceLabel:
                    outObj?.label ??
                    (devId !== 'default'
                      ? devId
                      : 'Salida predeterminada del sistema / navegador'),
                  availableOutputDevicesCount: prep.diagnostics.detectedOutputs.length,
                  outputSinkApplied: prep.diagnostics.audioEngine.outputSinkApplied,
                  outputSinkWarning: prep.diagnostics.audioEngine.outputSinkWarning,
                };
              }
            : undefined,
        });
        if (mountedRef.current) {
          setModeCReport(exp);
          const lastRound = exp.rounds[exp.rounds.length - 1];
          if (lastRound) setReport(lastRound.report);
        }
      }
    } finally {
      if (mountedRef.current) {
        setIsMeasuring(false);
        setActiveRunLabel(null);
      }
    }
  };

  const handleCancelMeasurement = () => {
    comparisonCancelledRef.current = true;
    testerRef.current?.abort();
  };

  const resolveValidationController = (): HardwareValidationController => {
    if (hardwareValidatorController) {
      return hardwareValidatorController;
    }
    return {
      getDiagnostics: () => latestDiagnosticsRef.current,
      getMainAudioContext: () =>
        getMainAudioContext ? getMainAudioContext() : null,
      checkSafety: () => {
        const res = onCheckPhysicalLoopbackSafety
          ? onCheckPhysicalLoopbackSafety()
          : { safe: safetyReasons.length === 0, reasons: safetyReasons };
        const snap = latestDiagnosticsRef.current;
        return {
          safe: res.safe,
          reasons: res.reasons,
          transportState: snap.audioEngine.transportState ?? 'STOP',
          activeMonitorChannels: snap.channels
            .filter((c) => c.monitorEnabled)
            .map((c) => c.channelNumber),
          activeExternalInputChannels: res.activeExternalInputChannels,
          activeExternalInputChannelDetails: res.activeExternalInputChannelDetails,
          recordingActive: snap.audioEngine.transportState === 'RECORD',
          playbackActive: snap.audioEngine.transportState === 'PLAY',
          auxLoopbackActive: Boolean(snap.audioEngine.auxLoopbackActive),
        };
      },
      getControlledReinitStatus: () => {
        const lb = latestDiagnosticsRef.current.audioEngine.latencyBreakdown;
        const prof = fallbackProfileRef.current;
        const requestedHint = resolvePerformanceProfile(prof).audioContextLatencyHint;
        const appliedHint = lb.appliedLatencyHint;
        return {
          requestedProfile: prof,
          requestedLatencyHint: requestedHint,
          appliedLatencyHint: appliedHint,
          requiresControlledReinit:
            lb.latencyHintRebuildPending ||
            (appliedHint !== null && appliedHint !== requestedHint),
          reason: lb.latencyHintRebuildPending ? 'Reinicialización controlada pendiente' : null,
        };
      },
      setPerformanceProfile: async (profile) => {
        fallbackProfileRef.current = profile;
        await onSelectPerformanceProfile?.(profile);
      },
      getPerformanceProfile: () => fallbackProfileRef.current,
      reconstructAudioContextControlled: onPrepareLoopbackProfile
        ? async (opts) => {
            const target: 'balanced' | 'low-latency' =
              opts?.targetProfile === 'low-latency' ? 'low-latency' : 'balanced';
            fallbackProfileRef.current = target;
            const prep = await onPrepareLoopbackProfile(target);
            const freshLb = prep.diagnostics.audioEngine.latencyBreakdown;
            return {
              ok:
                Boolean(prep.audioContext) &&
                prep.diagnostics.audioEngine.backend !== 'uninitialized',
              rebuilt: true,
              audioContext: prep.audioContext,
              previousAudioContext: null,
              backend: prep.diagnostics.audioEngine.backend,
              sampleRate: prep.diagnostics.audioEngine.deviceSampleRate,
              appliedLatencyHint: freshLb.appliedLatencyHint,
              requestedLatencyHint: freshLb.requestedLatencyHint,
              preservedStreamCount: 0,
              reboundStreamCount: 0,
              droppedDeadStreamIds: [],
            };
          }
        : undefined,
      acquireSharedInputStream,
      getEngineOpenStreamIds,
    };
  };

  const isTestGBlockedByExternalInputs =
    externalInputsState.status === 'active' &&
    !(
      externalWarningReviewed &&
      reviewedChannelSignature === externalInputsState.channelSignature
    );

  const sharedStreamReadiness = React.useMemo(() => {
    const targetDeviceId = selectedInputObj?.deviceId ?? selectedInputId;
    if (hardwareValidatorController?.inspectSharedStreamCompatibility) {
      try {
        const res = hardwareValidatorController.inspectSharedStreamCompatibility({
          deviceId: targetDeviceId,
          minChannels: selectedInputChannel + 1,
          requiredSampleRate: diagnostics.audioEngine.deviceSampleRate,
          requireRawCaptureConstraints: true,
        });
        return {
          checkedByController: true,
          compatible: Boolean(res.compatible && res.entry),
          streamId: res.entry?.streamId ?? null,
          reason: res.reason ?? null,
          detail: res.detail,
        };
      } catch {
        // Fallback below
      }
    }
    return {
      checkedByController: false,
      compatible: Boolean(diagnostics.micConnected && physicalInputs.length > 0),
      streamId: null as string | null,
      reason: diagnostics.micConnected ? null : ('no-active-stream' as const),
      detail: diagnostics.micConnected
        ? 'Entrada conectada en diagnóstico.'
        : 'MediaStream compartido aún no conectado en AudioEngine.',
    };
  }, [
    diagnostics.audioEngine.deviceSampleRate,
    diagnostics.micConnected,
    hardwareValidatorController,
    physicalInputs.length,
    readinessRefreshTick,
    selectedInputChannel,
    selectedInputId,
    selectedInputObj?.deviceId,
  ]);

  React.useEffect(() => {
    const isAnyComparisonActive =
      isRunningTestG || isRunningAaControl || isRunningAaIsolated || isRunningFullSuite;
    if (!isAnyComparisonActive) return;
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.addEventListener !== 'function'
    ) {
      return;
    }

    const handleDeviceChangeDuringValidation = () => {
      onRefreshAudioDevices?.();
      setReadinessRefreshTick((t) => t + 1);

      const ctrl = hardwareValidatorController;
      if (!ctrl?.inspectSharedStreamCompatibility) return;

      const compat = ctrl.inspectSharedStreamCompatibility({
        deviceId: selectedInputObj?.deviceId ?? selectedInputId,
        minChannels: selectedInputChannel + 1,
        requiredSampleRate: latestDiagnosticsRef.current.audioEngine.deviceSampleRate,
        requireRawCaptureConstraints: true,
      });
      const entryTracks = compat.entry?.stream?.getAudioTracks?.() ?? [];
      const streamAlive =
        Boolean(compat.compatible && compat.entry) &&
        (entryTracks.length === 0 || entryTracks.some((tr) => tr.readyState === 'live'));

      if (!streamAlive) {
        const lossReason = `Se perdió el acceso al hardware o al MediaStream compartido (${compat.detail}). Validación detenida sin simular capturas.`;
        fullSuiteAbortedRef.current = true;
        fullSuiteRunnerRef.current?.abort(lossReason);
        testGRunnerRef.current?.abort(lossReason);
        aaRunnerRef.current?.abort(lossReason);
        aaIsolatedRunnerRef.current?.abort(lossReason);
        if (mountedRef.current) {
          setTestGRuntimeError(lossReason);
          setAaRuntimeError(lossReason);
        }
      }
    };

    navigator.mediaDevices.addEventListener('devicechange', handleDeviceChangeDuringValidation);
    return () => {
      navigator.mediaDevices.removeEventListener('devicechange', handleDeviceChangeDuringValidation);
    };
  }, [
    hardwareValidatorController,
    isRunningAaControl,
    isRunningAaIsolated,
    isRunningFullSuite,
    isRunningTestG,
    onRefreshAudioDevices,
    selectedInputChannel,
    selectedInputId,
    selectedInputObj?.deviceId,
  ]);

  const handleConnectAudioDeviceInPanel = async () => {
    if (!onConnectAudioDevice || isConnectingDevice) return;
    setConnectDeviceError(null);
    setIsConnectingDevice(true);
    try {
      await onConnectAudioDevice();
      onRefreshAudioDevices?.();
      refreshExternalInputsStatus();
      if (mountedRef.current) {
        setReadinessRefreshTick((t) => t + 1);
      }
    } catch (err) {
      if (mountedRef.current) {
        setConnectDeviceError(
          err instanceof Error && err.message
            ? err.message
            : 'No se pudo autorizar/conectar la PreSonus AudioBox GO desde el navegador.'
        );
      }
    } finally {
      if (mountedRef.current) {
        setIsConnectingDevice(false);
      }
    }
  };

  const handleStartTestGComparison = async () => {
    if (
      isMeasuring ||
      isValidating ||
      isRunningTestG ||
      isRunningAaControl ||
      isRunningAaIsolated ||
      isRunningFullSuite ||
      isConnectingDevice
    ) {
      return;
    }
    const latestExternal = refreshExternalInputsStatus();
    const isReviewedForCurrent =
      externalWarningReviewed && reviewedChannelSignature === latestExternal.channelSignature;
    if (latestExternal.status === 'active' && !isReviewedForCurrent) {
      setExternalWarningReviewed(false);
      setReviewedChannelSignature(null);
      setTestGRuntimeError(
        'Canales externos activos detectados antes de iniciar la Prueba G. Revisá el estado en ESTADO DE ENTRADAS EXTERNAS antes de continuar.'
      );
      return;
    }

    setTestGRuntimeError(null);
    setTestGExportNote(null);
    setTestGProgress(null);
    setIsRunningTestG(true);

    try {
      let runner: ControlledProfileComparisonRunner;
      if (testGRunnerFactory) {
        runner = testGRunnerFactory();
      } else {
        const mod = await import('../../audio/ControlledProfileComparison');
        setSummaryFormatter(() => mod.formatControlledProfileComparisonSummary);
        runner = new mod.ControlledProfileComparisonRunner();
      }
      if (!mountedRef.current) {
        runner.abort('Panel cerrado antes de iniciar Prueba G.');
        return;
      }
      testGRunnerRef.current = runner;
      const result = await runner.run(resolveValidationController(), {
        inputDeviceId: selectedInputObj?.deviceId ?? selectedInputId,
        inputChannelIndex: selectedInputChannel,
        outputChannelIndex: 0,
        stabilizationWindowMs,
        aaBaselineReport: aaReport,
        testerFactory,
        onProgress: (p) => {
          if (mountedRef.current) {
            setTestGProgress(p);
          }
        },
      });
      if (!mountedRef.current) return;
      setTestGReport(result);
    } catch (err) {
      if (mountedRef.current) {
        const msg =
          err instanceof Error && err.message
            ? err.message
            : 'No se pudo ejecutar la comparación controlada (Prueba G).';
        setTestGRuntimeError(msg);
      }
    } finally {
      if (mountedRef.current) {
        setIsRunningTestG(false);
        testGRunnerRef.current = null;
      }
    }
  };

  const handleCancelTestGComparison = () => {
    testGRunnerRef.current?.abort('Prueba G cancelada por el usuario.');
  };

  const handleDownloadTestGJson = () => {
    if (!testGReport) return;
    try {
      const jsonText = JSON.stringify(testGReport, null, 2);
      const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `case-test-g-comparison-${testGReport.runId}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setTestGExportNote('JSON completo de Prueba G descargado.');
    } catch {
      setTestGExportNote('No se pudo generar la descarga JSON de Prueba G.');
    }
  };

  const handleCopyTestGSummary = async () => {
    if (!testGReport) return;
    try {
      const { formatControlledProfileComparisonSummary } = await import(
        '../../audio/ControlledProfileComparison'
      );
      const summaryText = formatControlledProfileComparisonSummary(testGReport);
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(summaryText);
        setTestGExportNote('Resumen de Prueba G copiado al portapapeles.');
      } else {
        setTestGExportNote('Portapapeles no disponible en este navegador.');
      }
    } catch {
      setTestGExportNote('Error copiando resumen de Prueba G.');
    }
  };

  const handleStartAaControl = async () => {
    if (
      isMeasuring ||
      isValidating ||
      isRunningTestG ||
      isRunningAaControl ||
      isRunningAaIsolated ||
      isRunningFullSuite ||
      isConnectingDevice
    ) {
      return;
    }
    const latestExternal = refreshExternalInputsStatus();
    const isReviewedForCurrent =
      externalWarningReviewed && reviewedChannelSignature === latestExternal.channelSignature;
    if (latestExternal.status === 'active' && !isReviewedForCurrent) {
      setExternalWarningReviewed(false);
      setReviewedChannelSignature(null);
      setAaRuntimeError(
        'Canales externos activos detectados antes de iniciar Control A/A. Revisá ESTADO DE ENTRADAS EXTERNAS antes de continuar.'
      );
      return;
    }

    setAaRuntimeError(null);
    setAaExportNote(null);
    setAaProgress(null);
    setIsRunningAaControl(true);

    try {
      let runner: ControlledProfileComparisonRunner;
      if (testGRunnerFactory) {
        runner = testGRunnerFactory();
      } else {
        const mod = await import('../../audio/ControlledProfileComparison');
        setSummaryFormatter(() => mod.formatControlledProfileComparisonSummary);
        runner = new mod.ControlledProfileComparisonRunner();
      }
      if (!mountedRef.current) {
        runner.abort('Panel cerrado antes de iniciar Control A/A.');
        return;
      }
      aaRunnerRef.current = runner;
      const result = await runner.runAaControl(resolveValidationController(), {
        inputDeviceId: selectedInputObj?.deviceId ?? selectedInputId,
        inputChannelIndex: selectedInputChannel,
        outputChannelIndex: 0,
        aaBlockCount: 3,
        stabilizationWindowMs,
        testerFactory,
        onProgress: (p) => {
          if (mountedRef.current) {
            setAaProgress(p);
          }
        },
      });
      if (!mountedRef.current) return;
      setAaHistory((prev) => [result, ...prev]);
      setSelectedAaRunId(result.runId);
      setAaReport(result);
    } catch (err) {
      if (mountedRef.current) {
        const msg =
          err instanceof Error && err.message
            ? err.message
            : 'No se pudo ejecutar el Control A/A (BALANCED ×3).';
        setAaRuntimeError(msg);
      }
    } finally {
      if (mountedRef.current) {
        setIsRunningAaControl(false);
        aaRunnerRef.current = null;
      }
    }
  };

  const handleCancelAaControl = () => {
    aaRunnerRef.current?.abort('Control A/A cancelado por el usuario.');
  };

  const handleStartFullValidationSuite = async () => {
    if (
      isMeasuring ||
      isValidating ||
      isRunningTestG ||
      isRunningAaControl ||
      isRunningAaIsolated ||
      isRunningFullSuite ||
      isConnectingDevice
    ) {
      return;
    }
    const latestExternal = refreshExternalInputsStatus();
    const isReviewedForCurrent =
      externalWarningReviewed && reviewedChannelSignature === latestExternal.channelSignature;
    if (latestExternal.status === 'active' && !isReviewedForCurrent) {
      setExternalWarningReviewed(false);
      setReviewedChannelSignature(null);
      setTestGRuntimeError(
        'Canales externos activos detectados antes de iniciar la validación completa. Revisá el estado en ESTADO DE ENTRADAS EXTERNAS antes de continuar.'
      );
      return;
    }

    fullSuiteAbortedRef.current = false;
    setConnectDeviceError(null);
    setAaRuntimeError(null);
    setTestGRuntimeError(null);
    setAaExportNote(null);
    setTestGExportNote(null);
    setAaProgress(null);
    setTestGProgress(null);
    setFullSuiteStatusNote(null);
    setIsRunningFullSuite(true);

    try {
      const controller = resolveValidationController();
      const targetDeviceId = selectedInputObj?.deviceId ?? selectedInputId;

      if (controller.inspectSharedStreamCompatibility || !latestDiagnosticsRef.current.micConnected) {
        const initialCompat = controller.inspectSharedStreamCompatibility
          ? controller.inspectSharedStreamCompatibility({
              deviceId: targetDeviceId,
              minChannels: selectedInputChannel + 1,
              requiredSampleRate: latestDiagnosticsRef.current.audioEngine.deviceSampleRate,
              requireRawCaptureConstraints: true,
            })
          : {
              compatible: Boolean(latestDiagnosticsRef.current.micConnected),
              entry: null,
              reason: 'no-active-stream' as const,
              detail: 'MediaStream compartido no conectado todavía.',
            };

        if (!initialCompat.compatible) {
          if (!onConnectAudioDevice) {
            setTestGRuntimeError(
              `Precondición fallida: no hay un MediaStream compartido compatible (${initialCompat.detail}). Conectá AudioBox GO en AudioEngine e intentá nuevamente.`
            );
            return;
          }
          setFullSuiteStage('connecting');
          setIsConnectingDevice(true);
          try {
            await onConnectAudioDevice();
            onRefreshAudioDevices?.();
            setReadinessRefreshTick((t) => t + 1);
          } finally {
            if (mountedRef.current) {
              setIsConnectingDevice(false);
            }
          }
          if (!mountedRef.current || fullSuiteAbortedRef.current) return;

          if (controller.inspectSharedStreamCompatibility) {
            const afterCompat = controller.inspectSharedStreamCompatibility({
              deviceId: targetDeviceId,
              minChannels: selectedInputChannel + 1,
              requiredSampleRate: latestDiagnosticsRef.current.audioEngine.deviceSampleRate,
              requireRawCaptureConstraints: true,
            });
            if (!afterCompat.compatible || !afterCompat.entry) {
              setTestGRuntimeError(
                `No se pudo verificar el MediaStream compartido tras conectar el dispositivo (${afterCompat.detail}). Validación detenida sin simular capturas.`
              );
              return;
            }
          } else if (!latestDiagnosticsRef.current.micConnected) {
            setTestGRuntimeError(
              'El acceso al dispositivo de audio no quedó activo tras solicitar conexión. Validación detenida sin simular capturas.'
            );
            return;
          }
        }
      }

      const preSafety = controller.checkSafety();
      if (!preSafety.safe) {
        setTestGRuntimeError(
          `Precondición de seguridad fallida antes de iniciar: ${preSafety.reasons.join(' | ')}`
        );
        return;
      }

      let runner: ControlledProfileComparisonRunner;
      if (testGRunnerFactory) {
        runner = testGRunnerFactory();
      } else {
        const mod = await import('../../audio/ControlledProfileComparison');
        setSummaryFormatter(() => mod.formatControlledProfileComparisonSummary);
        runner = new mod.ControlledProfileComparisonRunner();
      }

      if (!mountedRef.current || fullSuiteAbortedRef.current) {
        runner.abort('Validación completa cancelada antes de iniciar.');
        return;
      }

      fullSuiteRunnerRef.current = runner;
      aaRunnerRef.current = runner;
      setFullSuiteStage('aa-control');
      setIsRunningAaControl(true);

      const aaResult = await runner.runAaControl(controller, {
        inputDeviceId: targetDeviceId,
        inputChannelIndex: selectedInputChannel,
        outputChannelIndex: 0,
        aaBlockCount: 3,
        stabilizationWindowMs,
        testerFactory,
        onProgress: (p) => {
          if (mountedRef.current) {
            setAaProgress(p);
          }
        },
      });

      if (!mountedRef.current) return;
      setAaHistory((prev) => [aaResult, ...prev]);
      setSelectedAaRunId(aaResult.runId);
      setAaReport(aaResult);
      setIsRunningAaControl(false);
      aaRunnerRef.current = null;

      if (fullSuiteAbortedRef.current || aaResult.abortedByUser || aaResult.verdict === 'ABORTADO') {
        setFullSuiteStatusNote('Validación completa detenida/cancelada durante Etapa 1 (Control A/A).');
        return;
      }

      if (
        aaResult.verdict === 'INVÁLIDO' ||
        aaResult.verdict === 'LIMITACIÓN' ||
        aaResult.limitationDetected
      ) {
        setFullSuiteStatusNote(
          `Etapa 1 (Control A/A) finalizó como ${aaResult.verdict}: ${aaResult.conclusionHeadline}. Prueba G no se ejecutó.`
        );
        return;
      }

      const midSafety = controller.checkSafety();
      if (!midSafety.safe) {
        setTestGRuntimeError(
          `Precondición fallida antes de Etapa 2 (Prueba G): ${midSafety.reasons.join(' | ')}`
        );
        return;
      }

      if (controller.inspectSharedStreamCompatibility) {
        const midCompat = controller.inspectSharedStreamCompatibility({
          deviceId: targetDeviceId,
          minChannels: selectedInputChannel + 1,
          requiredSampleRate: latestDiagnosticsRef.current.audioEngine.deviceSampleRate,
          requireRawCaptureConstraints: true,
        });
        if (!midCompat.compatible || !midCompat.entry) {
          setTestGRuntimeError(
            `Se perdió el MediaStream compartido antes de Etapa 2 (Prueba G): ${midCompat.detail}. Validación detenida sin simular capturas.`
          );
          return;
        }
      }

      testGRunnerRef.current = runner;
      setFullSuiteStage('test-g');
      setIsRunningTestG(true);

      const testGResult = await runner.run(controller, {
        inputDeviceId: targetDeviceId,
        inputChannelIndex: selectedInputChannel,
        outputChannelIndex: 0,
        stabilizationWindowMs,
        aaBaselineReport: aaResult,
        testerFactory,
        onProgress: (p) => {
          if (mountedRef.current) {
            setTestGProgress(p);
          }
        },
      });

      if (!mountedRef.current) return;
      setTestGReport(testGResult);
      setFullSuiteStatusNote(
        `Validación física completa finalizada en navegador: Control A/A=${aaResult.verdict} · Prueba G=${testGResult.verdict} · Perfil restaurado=${testGResult.hardwareContext.restoredProfile}.`
      );
    } catch (err) {
      if (mountedRef.current) {
        const msg =
          err instanceof Error && err.message
            ? err.message
            : 'No se pudo completar la validación física en el navegador.';
        setTestGRuntimeError(msg);
      }
    } finally {
      if (mountedRef.current) {
        setIsConnectingDevice(false);
        setIsRunningAaControl(false);
        setIsRunningTestG(false);
        setIsRunningFullSuite(false);
        setFullSuiteStage(null);
        aaRunnerRef.current = null;
        testGRunnerRef.current = null;
        fullSuiteRunnerRef.current = null;
      }
    }
  };

  const handleCancelFullValidationSuite = () => {
    fullSuiteAbortedRef.current = true;
    const reason = 'Validación completa cancelada por el usuario desde C.A.S.E. Preview.';
    fullSuiteRunnerRef.current?.abort(reason);
    aaRunnerRef.current?.abort(reason);
    testGRunnerRef.current?.abort(reason);
  };

  const liveBackendArchitecture = React.useMemo(
    () =>
      diagnostics.audioEngine.backendArchitecture ??
      inspectAudioBackendArchitecture({
        runtimeBackend: diagnostics.audioEngine.backend,
        sampleRateHz: diagnostics.audioEngine.deviceSampleRate,
        performanceProfile: diagnostics.audioEngine.performanceProfile,
        requestedLatencyHint: diagnostics.audioEngine.latencyBreakdown.requestedLatencyHint,
        appliedLatencyHint: diagnostics.audioEngine.latencyBreakdown.appliedLatencyHint,
        captureConstraints: diagnostics.audioEngine.captureConstraintsApplied ?? null,
      }),
    [diagnostics]
  );

  const displayedI20Report = React.useMemo(
    () =>
      i20Report ??
      (testGReport
        ? evaluateIntervention20Validation({
            diagnostics,
            comparisonReport: testGReport,
            aaBaselineReport: aaReport,
          })
        : null),
    [aaReport, diagnostics, i20Report, testGReport]
  );

  const handleStartIntervention20Validation = async () => {
    if (
      isMeasuring ||
      isValidating ||
      isRunningTestG ||
      isRunningAaControl ||
      isRunningAaIsolated ||
      isRunningFullSuite ||
      isConnectingDevice ||
      isRunningI20
    ) {
      return;
    }
    const latestExternal = refreshExternalInputsStatus();
    const isReviewedForCurrent =
      externalWarningReviewed && reviewedChannelSignature === latestExternal.channelSignature;
    if (latestExternal.status === 'active' && !isReviewedForCurrent) {
      setExternalWarningReviewed(false);
      setReviewedChannelSignature(null);
      setI20RuntimeError(
        'Canales externos activos detectados antes de validar Intervención 20. Revisá ESTADO DE ENTRADAS EXTERNAS antes de continuar.'
      );
      return;
    }

    setI20RuntimeError(null);
    setI20ExportNote(null);
    setI20Progress(null);
    setIsRunningI20(true);

    try {
      const controller = resolveValidationController();
      const targetDeviceId = selectedInputObj?.deviceId ?? selectedInputId;

      if (controller.inspectSharedStreamCompatibility || !latestDiagnosticsRef.current.micConnected) {
        const compat = controller.inspectSharedStreamCompatibility
          ? controller.inspectSharedStreamCompatibility({
              deviceId: targetDeviceId,
              minChannels: selectedInputChannel + 1,
              requiredSampleRate: latestDiagnosticsRef.current.audioEngine.deviceSampleRate,
              requireRawCaptureConstraints: true,
            })
          : {
              compatible: Boolean(latestDiagnosticsRef.current.micConnected),
              entry: null,
              reason: 'no-active-stream' as const,
              detail: 'MediaStream compartido no conectado todavía.',
            };

        if (!compat.compatible && onConnectAudioDevice) {
          setIsConnectingDevice(true);
          try {
            await onConnectAudioDevice();
            onRefreshAudioDevices?.();
            setReadinessRefreshTick((t) => t + 1);
          } finally {
            if (mountedRef.current) setIsConnectingDevice(false);
          }
        }
      }

      if (!mountedRef.current) return;
      const safety = controller.checkSafety();
      if (!safety.safe) {
        setI20RuntimeError(`Precondición de seguridad fallida: ${safety.reasons.join(' | ')}`);
        return;
      }

      const i20 = new Intervention20Validator();
      i20ValidatorRef.current = i20;

      const result = await i20.run(controller, {
        inputDeviceId: targetDeviceId,
        inputChannelIndex: selectedInputChannel,
        outputChannelIndex: 0,
        stabilizationWindowMs,
        aaBaselineReport: aaReport,
        testerFactory,
        runnerFactory: testGRunnerFactory,
        onProgress: (p) => {
          if (mountedRef.current) {
            setI20Progress(p);
          }
        },
      });
      if (!mountedRef.current) return;
      setI20Report(result);
      if (result.comparisonReport) {
        setTestGReport(result.comparisonReport);
      }
    } catch (err) {
      if (mountedRef.current) {
        setI20RuntimeError(
          err instanceof Error && err.message
            ? err.message
            : 'Error ejecutando la validación física Intervención 20.'
        );
      }
    } finally {
      if (mountedRef.current) {
        setIsRunningI20(false);
        setIsConnectingDevice(false);
        i20ValidatorRef.current = null;
      }
    }
  };

  const handleCancelIntervention20Validation = () => {
    i20ValidatorRef.current?.abort('Validación Intervención 20 cancelada por el usuario.');
  };

  const handleCopyIntervention20Report = async () => {
    const active = displayedI20Report;
    if (!active) return;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(active.finalReportText);
        setI20ExportNote('Informe completo de Intervención 20 copiado al portapapeles.');
      } else {
        setI20ExportNote('Portapapeles no disponible en este navegador.');
      }
    } catch {
      setI20ExportNote('No se pudo copiar el informe de Intervención 20.');
    }
  };

  const handleDownloadIntervention20Json = () => {
    const active = displayedI20Report;
    if (!active) return;
    try {
      const blob = new Blob([JSON.stringify(active, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `case-intervencion-20-${active.runId}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setI20ExportNote('JSON Intervención 20 descargado.');
    } catch {
      setI20ExportNote('No se pudo descargar el JSON Intervención 20.');
    }
  };

  const handleDownloadAaJson = () => {
    if (!aaReport) return;
    try {
      const jsonText = JSON.stringify(aaReport, null, 2);
      const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `case-test-aa-control-${aaReport.runId}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setAaExportNote('JSON completo de Control A/A descargado.');
    } catch {
      setAaExportNote('No se pudo generar la descarga JSON de Control A/A.');
    }
  };

  const handleCopyAaSummary = async () => {
    if (!aaReport) return;
    try {
      const { formatControlledProfileComparisonSummary } = await import(
        '../../audio/ControlledProfileComparison'
      );
      const summaryText = formatControlledProfileComparisonSummary(aaReport);
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(summaryText);
        setAaExportNote('Resumen de Control A/A copiado al portapapeles.');
      } else {
        setAaExportNote('Portapapeles no disponible en este navegador.');
      }
    } catch {
      setAaExportNote('Error copiando resumen de Control A/A.');
    }
  };

  const handleStartAaIsolatedExperiment = async () => {
    if (
      isMeasuring ||
      isValidating ||
      isRunningTestG ||
      isRunningAaControl ||
      isRunningAaIsolated ||
      isRunningFullSuite ||
      isConnectingDevice
    ) {
      return;
    }
    const latestExternal = refreshExternalInputsStatus();
    const isReviewedForCurrent =
      externalWarningReviewed && reviewedChannelSignature === latestExternal.channelSignature;
    if (latestExternal.status === 'active' && !isReviewedForCurrent) {
      setExternalWarningReviewed(false);
      setReviewedChannelSignature(null);
      setAaIsolatedRuntimeError(
        'Canales externos activos detectados antes de iniciar Control A/A Experimental. Revisá ESTADO DE ENTRADAS EXTERNAS antes de continuar.'
      );
      return;
    }

    setAaIsolatedRuntimeError(null);
    setAaIsolatedExportNote(null);
    setAaIsolatedProgress(null);
    setIsRunningAaIsolated(true);

    try {
      let runner: ControlledProfileComparisonRunner;
      if (testGRunnerFactory) {
        runner = testGRunnerFactory();
      } else {
        const mod = await import('../../audio/ControlledProfileComparison');
        setSummaryFormatter(() => mod.formatControlledProfileComparisonSummary);
        runner = new mod.ControlledProfileComparisonRunner();
      }
      if (!mountedRef.current) {
        runner.abort('Panel cerrado antes de iniciar Control A/A Experimental.');
        return;
      }
      aaIsolatedRunnerRef.current = runner;
      const result = await runner.runAaIsolatedExperiment(resolveValidationController(), {
        inputDeviceId: selectedInputObj?.deviceId ?? selectedInputId,
        inputChannelIndex: selectedInputChannel,
        outputChannelIndex: 0,
        aaBlockCount: 3,
        stabilizationWindowMs,
        aaBaselineReport: aaReport,
        testerFactory,
        onProgress: (p) => {
          if (mountedRef.current) {
            setAaIsolatedProgress(p);
          }
        },
      });
      if (!mountedRef.current) return;
      setAaIsolatedHistory((prev) => [result, ...prev]);
      setSelectedAaIsolatedRunId(result.runId);
      setAaIsolatedReport(result);
    } catch (err) {
      if (mountedRef.current) {
        const msg =
          err instanceof Error && err.message
            ? err.message
            : 'No se pudo ejecutar el Control A/A Experimental (Sin nodo Engine).';
        setAaIsolatedRuntimeError(msg);
      }
    } finally {
      if (mountedRef.current) {
        setIsRunningAaIsolated(false);
        aaIsolatedRunnerRef.current = null;
      }
    }
  };

  const handleCancelAaIsolatedExperiment = () => {
    aaIsolatedRunnerRef.current?.abort('Control A/A Experimental cancelado por el usuario.');
  };

  const handleDownloadAaIsolatedJson = () => {
    if (!aaIsolatedReport) return;
    try {
      const jsonText = JSON.stringify(aaIsolatedReport, null, 2);
      const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `case-test-aa-isolated-experiment-${aaIsolatedReport.runId}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setAaIsolatedExportNote('JSON completo de Control A/A Experimental descargado.');
    } catch {
      setAaIsolatedExportNote('No se pudo generar la descarga JSON de Control A/A Experimental.');
    }
  };

  const handleCopyAaIsolatedSummary = async () => {
    if (!aaIsolatedReport) return;
    try {
      const { formatControlledProfileComparisonSummary } = await import(
        '../../audio/ControlledProfileComparison'
      );
      const summaryText = formatControlledProfileComparisonSummary(aaIsolatedReport);
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(summaryText);
        setAaIsolatedExportNote('Resumen de Control A/A Experimental copiado al portapapeles.');
      } else {
        setAaIsolatedExportNote('Portapapeles no disponible en este navegador.');
      }
    } catch {
      setAaIsolatedExportNote('Error copiando resumen de Control A/A Experimental.');
    }
  };

  const handleStartAutomaticValidation = async (allowIndependentStream = false) => {
    if (
      isMeasuring ||
      isValidating ||
      isRunningTestG ||
      isRunningAaControl ||
      isRunningAaIsolated ||
      isRunningFullSuite ||
      isConnectingDevice
    ) {
      return;
    }
    setConsentPrompt(null);
    setValidationExportNote(null);
    setValidationRuntimeError(null);
    setIsValidating(true);

    try {
      let validator: HardwareStabilityValidator;
      if (validatorFactory) {
        validator = validatorFactory();
      } else {
        const mod = await import('../../audio/HardwareStabilityValidator');
        validator = new mod.HardwareStabilityValidator();
      }
      if (!mountedRef.current) {
        validator.abort('Panel cerrado antes de iniciar la validación.');
        return;
      }
      validatorRef.current = validator;

      const outcome = await validator.run(resolveValidationController(), {
        inputDeviceId: selectedInputObj?.deviceId ?? selectedInputId,
        inputChannelIndex: selectedInputChannel,
        outputChannelIndex: 0,
        allowIndependentStream,
        testerFactory,
        onProgress: (p) => {
          if (mountedRef.current) {
            setValidationProgress(p);
          }
        },
      });

      if (!mountedRef.current) return;

      if (outcome.kind === 'consent-required') {
        setConsentPrompt({
          reason: outcome.incompatibilityReason,
          detail: outcome.incompatibilityDetail,
          preparation: outcome.preparation,
        });
      } else {
        setValidationHistory((prev) => [outcome.report, ...prev]);
        setSelectedValidationRunId(outcome.report.runId);
      }
    } catch (err) {
      if (mountedRef.current) {
        const msg =
          err instanceof Error && err.message
            ? err.message
            : 'No se pudo ejecutar la validación automática de hardware.';
        setValidationRuntimeError(msg);
      }
    } finally {
      if (mountedRef.current) {
        setIsValidating(false);
        validatorRef.current = null;
      }
    }
  };

  const handleCancelAutomaticValidation = () => {
    validatorRef.current?.abort('Validación automática cancelada por el usuario.');
  };

  const selectedValidationReport: HardwareValidationReport | null = React.useMemo(() => {
    if (validationHistory.length === 0) return null;
    if (selectedValidationRunId) {
      const matched = validationHistory.find((r) => r.runId === selectedValidationRunId);
      if (matched) return matched;
    }
    return validationHistory[0];
  }, [selectedValidationRunId, validationHistory]);

  const handleDownloadValidationJson = () => {
    if (!selectedValidationReport) return;
    try {
      const jsonText = JSON.stringify(selectedValidationReport, null, 2);
      const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `case-hw-validation-${selectedValidationReport.runId}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setValidationExportNote('JSON completo de validación descargado.');
    } catch {
      setValidationExportNote('No se pudo generar la descarga JSON en este entorno.');
    }
  };

  const handleCopyValidationJson = async () => {
    if (!selectedValidationReport) return;
    try {
      const jsonText = JSON.stringify(selectedValidationReport, null, 2);
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(jsonText);
        setValidationExportNote('JSON completo de validación copiado al portapapeles.');
      } else {
        setValidationExportNote('Portapapeles no disponible en este navegador.');
      }
    } catch {
      setValidationExportNote('Error copiando JSON al portapapeles.');
    }
  };

  const handleCopyValidationSummary = async () => {
    if (!selectedValidationReport) return;
    try {
      const { formatHardwareValidationSummary } = await import(
        '../../audio/HardwareStabilityValidator'
      );
      const summaryText = formatHardwareValidationSummary(selectedValidationReport);
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(summaryText);
        setValidationExportNote('Resumen legible de validación copiado al portapapeles.');
      } else {
        setValidationExportNote('Portapapeles no disponible en este navegador.');
      }
    } catch {
      setValidationExportNote('Error copiando resumen al portapapeles.');
    }
  };

  const pillStyle = getStatusPillStyle(status);
  const lbActive = diagnostics.audioEngine.latencyBreakdown;

  const identicalBaseLatencyObserved = Boolean(
    balancedReport &&
      lowLatencyReport &&
      balancedReport.apiEstimate.baseLatencyMs !== null &&
      lowLatencyReport.apiEstimate.baseLatencyMs !== null &&
      Math.abs(
        balancedReport.apiEstimate.baseLatencyMs - lowLatencyReport.apiEstimate.baseLatencyMs
      ) < 0.05
  );

  const comparisonEvaluation = React.useMemo(() => {
    if (!balancedReport && !lowLatencyReport) {
      return {
        state: 'unmeasured' as const,
        message:
          'Ejecutá Prueba A (BALANCED) y Prueba B (LOW LATENCY) para completar la comparación real sobre el AudioContext principal.',
      };
    }
    if (!balancedReport || !lowLatencyReport) {
      return {
        state: 'partial' as const,
        message:
          'Comparación incompleta: falta medir uno de los dos perfiles. No se completan valores no medidos.',
      };
    }
    const balancedHintOk = balancedReport.appliedLatencyHint === 'balanced';
    const lowHintOk = lowLatencyReport.appliedLatencyHint === 'interactive';
    const bothValid =
      balancedReport.status === 'MEDICIÓN COMPLETADA' &&
      lowLatencyReport.status === 'MEDICIÓN COMPLETADA' &&
      balancedReport.measurement?.valid &&
      lowLatencyReport.measurement?.valid;

    if (!balancedHintOk || !lowHintOk) {
      return {
        state: 'invalid' as const,
        message: `Comparación NO válida: los latencyHint registrados como aplicados fueron BALANCED='${balancedReport.appliedLatencyHint ?? 'null'}' y LOW LATENCY='${lowLatencyReport.appliedLatencyHint ?? 'null'}'.`,
      };
    }
    if (!bothValid) {
      return {
        state: 'invalid' as const,
        message:
          'Comparación NO válida: al menos una de las dos pruebas resultó inválida o fue cancelada.',
      };
    }
    const rtlA = balancedReport.measurement!.averageRoundTripMs!;
    const rtlB = lowLatencyReport.measurement!.averageRoundTripMs!;
    const deltaMs = rtlB - rtlA;
    return {
      state: 'valid' as const,
      message: `Comparación completada en AudioContext principal (${balancedReport.sampleRate} Hz): BALANCED = ${rtlA.toFixed(2)} ms · LOW LATENCY = ${rtlB.toFixed(2)} ms (diferencia LOW - BALANCED = ${deltaMs >= 0 ? '+' : ''}${deltaMs.toFixed(2)} ms).`,
    };
  }, [balancedReport, lowLatencyReport]);

  const hasAnyDataToExport = Boolean(
    report || balancedReport || lowLatencyReport || modeAReport || modeBReport || modeCReport
  );

  const buildCurrentExportJson = () => {
    const payload = buildPhysicalLoopbackExportPayload({
      diagnostics,
      activeRun: report,
      balancedReport,
      lowLatencyReport,
      evaluationState: comparisonEvaluation.state,
      evaluationMessage: comparisonEvaluation.message,
      identicalBaseLatencyObserved,
      modeAReport,
      modeBReport,
      modeCReport,
    });
    return JSON.stringify(payload, null, 2);
  };

  const handleDownloadExportJson = () => {
    try {
      const jsonText = buildCurrentExportJson();
      const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `case-loopback-diag-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setExportStatusNote('Archivo JSON descargado sin redondeos.');
      setTimeout(() => {
        if (mountedRef.current) setExportStatusNote(null);
      }, 2800);
    } catch {
      setExportStatusNote('No se pudo generar la descarga JSON en este entorno.');
    }
  };

  const handleCopyExportJson = async () => {
    try {
      const jsonText = buildCurrentExportJson();
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(jsonText);
        setExportStatusNote('JSON completo copiado al portapapeles.');
        setTimeout(() => {
          if (mountedRef.current) setExportStatusNote(null);
        }, 2800);
      } else {
        setExportStatusNote('Portapapeles no disponible en este navegador.');
      }
    } catch {
      setExportStatusNote('Error copiando JSON al portapapeles.');
    }
  };

  const displayedExperiment =
    activeExperimentTab === 'mode-a-stable'
      ? modeAReport
      : activeExperimentTab === 'mode-b-reopen-stream'
        ? modeBReport
        : modeCReport;

  const anyExperimentExists = Boolean(modeAReport || modeBReport || modeCReport);

  return (
    <section
      data-testid="physical-loopback-section"
      className="mt-3 case-panel p-3 flex flex-col gap-2.5 text-xs"
      aria-labelledby="physical-loopback-title"
    >
      {/* Header, Origin Badges & Exact State Badge */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <h3 id="physical-loopback-title" className="text-xs font-display font-bold tracking-wide">
              MEDICIÓN FÍSICA DE LATENCIA
            </h3>
            <span
              data-testid="physical-loopback-origin-principal"
              style={{
                backgroundColor: 'var(--case-ok)',
                color: 'var(--case-ok-ink)',
                borderColor: 'var(--case-ok)',
              }}
              className="px-1.5 py-0.5 text-[9px] font-mono font-bold rounded-[2px] border"
            >
              AUDIOCONTEXT PRINCIPAL — MEDICIÓN REAL
            </span>
            <span
              data-testid="physical-loopback-origin-no-temp"
              style={{
                backgroundColor: 'var(--case-panel-2)',
                color: 'var(--case-ink-muted)',
                borderColor: 'var(--case-border-muted)',
              }}
              className="px-1.5 py-0.5 text-[9px] font-mono font-bold rounded-[2px] border"
            >
              AUDIOCONTEXT TEMPORAL — NO UTILIZADO
            </span>
          </div>
          <p style={{ color: 'var(--case-ink-muted)' }} className="text-[10.5px] font-mono">
            Instrumentación comparativa y aislamiento de variabilidad sobre el AudioContext principal (Main Out 1/L → Entrada 1 Mic/Line · 5 tomas · salida digital cero del capturador · sin alterar DSP ni rutas).
          </p>
        </div>
        <span
          data-testid="physical-loopback-status-badge"
          style={{
            backgroundColor: pillStyle.bg,
            color: pillStyle.ink,
            borderColor: pillStyle.border,
          }}
          className="px-2 py-0.5 text-[10px] font-mono font-bold rounded-[2px] border shrink-0"
        >
          {status}
        </span>
      </div>

      {/* Live Principal AudioContext & Browser Preview Readiness Bar */}
      <div
        data-testid="physical-loopback-context-summary"
        style={{ borderColor: 'var(--case-border-muted)' }}
        className="case-panel-soft px-2.5 py-1.5 border font-mono text-[10px] flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums"
      >
        <span>
          Perfil activo: <strong>{formatProfileLabel(diagnostics.audioEngine.performanceProfile)}</strong>
        </span>
        <span>
          latencyHint: solicitado <strong>{lbActive.requestedLatencyHint}</strong> · aplicado{' '}
          <strong>{lbActive.appliedLatencyHint ?? 'sin inicializar'}</strong>
          {lbActive.latencyHintRebuildPending ? ' (rebuild pendiente)' : ''}
        </span>
        <span>
          Backend: <strong>{diagnostics.audioEngine.backend}</strong> ({diagnostics.audioEngine.contextState})
        </span>
        <span>
          Frecuencia efectiva: <strong>{diagnostics.audioEngine.deviceSampleRate} Hz</strong>
        </span>
      </div>

      <div
        data-testid="browser-preview-hardware-readiness"
        style={{
          borderColor: sharedStreamReadiness.compatible
            ? 'var(--case-ok)'
            : 'var(--case-border-muted)',
        }}
        className="case-panel-soft px-2.5 py-1.5 border font-mono text-[10px] flex flex-wrap items-center justify-between gap-2 tabular-nums"
      >
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>
            Ejecución física: <strong>Navegador Preview (sin pasar audio al servidor)</strong>
          </span>
          <span>
            Hardware detectado:{' '}
            <strong>
              {physicalInputs.length > 0 ? resolvedInputLabel : 'Sin entrada física detectada'}
            </strong>
          </span>
          <span>
            MediaStream compartido AudioEngine:{' '}
            <strong
              style={{
                color: sharedStreamReadiness.compatible ? 'var(--case-ok)' : 'var(--case-accent-2)',
              }}
            >
              {sharedStreamReadiness.compatible
                ? `Vivo${sharedStreamReadiness.streamId ? ` (${sharedStreamReadiness.streamId})` : ''}`
                : sharedStreamReadiness.detail}
            </strong>
          </span>
        </div>
        {onConnectAudioDevice && !sharedStreamReadiness.compatible && (
          <button
            type="button"
            data-testid="physical-loopback-connect-device-btn"
            disabled={isConnectingDevice || isRunningFullSuite || isValidating || isMeasuring}
            onClick={() => void handleConnectAudioDeviceInPanel()}
            className="case-drawn-btn-accent px-2.5 py-0.5 text-[9.5px] font-bold cursor-pointer disabled:opacity-50"
          >
            {isConnectingDevice ? 'Conectando AudioBox GO...' : 'Conectar / Autorizar AudioBox GO'}
          </button>
        )}
      </div>

      {connectDeviceError && (
        <div
          role="alert"
          data-testid="physical-loopback-connect-error"
          style={{ borderColor: 'var(--case-danger)', color: 'var(--case-danger)' }}
          className="case-panel-soft p-2 border font-mono text-[10px] font-bold"
        >
          Error conectando dispositivo en navegador: {connectDeviceError}
        </div>
      )}

      {/* Physical Connection & Safety Checklist */}
      <div
        style={{ borderColor: 'var(--case-border-muted)' }}
        className="case-panel-soft p-2.5 border flex flex-col gap-1 text-[10.5px]"
      >
        <div className="font-mono font-bold text-[10px] uppercase">
          Protocolo físico y seguridad anti-realimentación (PreSonus AudioBox GO)
        </div>
        <ol
          style={{ color: 'var(--case-ink-muted)' }}
          className="list-decimal pl-4 flex flex-col gap-0.5 font-mono text-[10px]"
        >
          <li>
            Conectá un cable mono TS de 6,35 mm desde <strong>Main Out 1/L</strong> hacia{' '}
            <strong>Entrada 1 (Mic/Line)</strong> de la AudioBox GO.
          </li>
          <li>
            Colocá la perilla física <strong>MIX</strong> de la AudioBox GO al{' '}
            <strong>100% en Playback</strong> y niveles <strong>GAIN / MAIN</strong> moderados (~30–40%).
          </li>
          <li>
            Mantené transporte en <strong>STOP</strong>, ninguna pista grabando/reproduciendo y{' '}
            <strong>MON OFF</strong> en todos los canales.
          </li>
          <li>
            El capturador corre con salida digital cero hacia ganancia 0 y descarta explícitamente las muestras de estabilización previa antes de emitir el primer chirp.
          </li>
        </ol>
      </div>

      {/* Safety Blocking Alert */}
      {isSafetyBlocked && (
        <div
          role="alert"
          data-testid="physical-loopback-safety-alert"
          style={{
            borderColor: 'var(--case-danger)',
            backgroundColor: 'var(--case-panel-2)',
          }}
          className="p-2 border rounded-[3px] flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-mono"
        >
          <div style={{ color: 'var(--case-danger)' }} className="font-bold flex flex-col gap-0.5">
            {safetyReasons.map((reason) => (
              <span key={reason}>{reason}</span>
            ))}
          </div>
          {monitorBlocked && onDisableExternalSoftwareMonitoring && (
            <button
              type="button"
              data-testid="physical-loopback-mute-mon-btn"
              onClick={onDisableExternalSoftwareMonitoring}
              className="case-drawn-btn px-2 py-0.5 text-[10px] font-mono font-bold cursor-pointer"
            >
              Desactivar MON en C.A.S.E.
            </button>
          )}
        </div>
      )}

      {/* Device & Measurement Configuration Controls */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 font-mono text-[10px]">
        <label className="flex flex-col gap-1">
          <span style={{ color: 'var(--case-ink-muted)' }}>DISPOSITIVO DE ENTRADA</span>
          <select
            aria-label="Dispositivo de entrada loopback"
            data-testid="physical-loopback-input-select"
            disabled={isMeasuring || physicalInputs.length === 0}
            value={selectedInputId}
            onChange={(e) => setSelectedInputId(e.target.value)}
            className="px-1.5 py-1 rounded-[2px] border border-[var(--case-border-muted)] bg-[var(--case-panel)] text-[10.5px]"
          >
            {physicalInputs.length > 0 ? (
              physicalInputs.map((dev) => (
                <option key={dev.deviceId} value={dev.deviceId}>
                  {dev.profileName ? `${dev.profileName} (${dev.label})` : dev.label}
                </option>
              ))
            ) : (
              <option value="default">Sin entrada detectada</option>
            )}
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span style={{ color: 'var(--case-ink-muted)' }}>CANAL FÍSICO ENTRADA</span>
          <select
            aria-label="Canal físico de entrada loopback"
            data-testid="physical-loopback-input-ch-select"
            disabled={isMeasuring}
            value={selectedInputChannel}
            onChange={(e) => setSelectedInputChannel(Number(e.target.value))}
            className="px-1.5 py-1 rounded-[2px] border border-[var(--case-border-muted)] bg-[var(--case-panel)] text-[10.5px]"
          >
            <option value={0}>Canal 1 (1 Mic/Line · Ch0)</option>
            <option value={1}>Canal 2 (2 Line/Inst · Ch1)</option>
          </select>
        </label>

        <div className="flex flex-col gap-1">
          <span style={{ color: 'var(--case-ink-muted)' }}>SALIDA DEL CONTEXTO PRINCIPAL</span>
          <div
            data-testid="physical-loopback-output-readonly"
            className="px-1.5 py-1 rounded-[2px] border border-[var(--case-border-muted)] bg-[var(--case-panel-2)] text-[10.5px] truncate"
            title={resolvedOutputLabel}
          >
            {resolvedOutputLabel}
          </div>
        </div>

        <label className="flex flex-col gap-1">
          <span style={{ color: 'var(--case-ink-muted)' }}>NIVEL DE IMPULSO</span>
          <select
            aria-label="Nivel de emisión de prueba"
            data-testid="physical-loopback-gain-select"
            disabled={isMeasuring}
            value={outputGain}
            onChange={(e) => setOutputGain(Number(e.target.value))}
            className="px-1.5 py-1 rounded-[2px] border border-[var(--case-border-muted)] bg-[var(--case-panel)] text-[10.5px]"
          >
            <option value={0.15}>Conservador (-16 dBFS · 0.15)</option>
            <option value={0.2}>Suave (-14 dBFS · 0.20)</option>
            <option value={0.35}>Estándar (-9 dBFS · 0.35)</option>
            <option value={0.55}>Alto (-5 dBFS · 0.55)</option>
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span style={{ color: 'var(--case-ink-muted)' }}>ESTABILIZACIÓN PREVIA</span>
          <select
            aria-label="Ventana de estabilización previa"
            data-testid="physical-loopback-stabilization-select"
            disabled={isMeasuring}
            value={stabilizationWindowMs}
            onChange={(e) => setStabilizationWindowMs(Number(e.target.value))}
            className="px-1.5 py-1 rounded-[2px] border border-[var(--case-border-muted)] bg-[var(--case-panel)] text-[10.5px]"
          >
            <option value={250}>250 ms (descarte inicial)</option>
            <option value={500}>500 ms (predeterminado)</option>
            <option value={1000}>1000 ms (extendida)</option>
            <option value={1500}>1500 ms (estricta)</option>
          </select>
        </label>
      </div>

      {diagnostics.audioEngine.outputSinkWarning && (
        <div
          data-testid="physical-loopback-engine-sink-warning"
          style={{ borderColor: 'var(--case-accent-2)', color: 'var(--case-ink)' }}
          className="case-panel-soft p-2 border font-mono text-[10px]"
        >
          <strong>Aviso de salida del motor principal:</strong> {diagnostics.audioEngine.outputSinkWarning}
        </div>
      )}

      {rebuildPending && (
        <div
          data-testid="physical-loopback-pending-reinit-note"
          style={{ borderColor: 'var(--case-accent-2)', color: 'var(--case-ink-muted)' }}
          className="case-panel-soft p-2 border font-mono text-[10px]"
        >
          Cambio de perfil solicitado ({lbActive.appliedLatencyHint ?? 'actual'} →{' '}
          {lbActive.requestedLatencyHint}) pendiente de reinicialización controlada: la medición
          activa evaluará el contexto vigente (<strong>{lbActive.appliedLatencyHint ?? 'sin inicializar'}</strong>).
          Las pruebas A/B y Modo C aplican reinicialización controlada en STOP antes de medir.
        </div>
      )}

      {/* External Inputs Pre-Test Diagnostic Status (Intervención 11) */}
      <div
        data-testid="test-g-external-inputs-section"
        style={{
          borderColor:
            externalInputsState.status === 'active'
              ? 'var(--case-danger)'
              : externalInputsState.status === 'none'
                ? 'var(--case-border-muted)'
                : 'var(--case-accent-2)',
        }}
        className="case-panel-soft p-2.5 border flex flex-col gap-2 font-mono text-[10px] tabular-nums"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold uppercase text-[10px]">
              ESTADO DE ENTRADAS EXTERNAS
            </span>
            <span
              data-testid="test-g-external-inputs-status-badge"
              style={
                externalInputsState.status === 'active'
                  ? {
                      backgroundColor: 'var(--case-danger)',
                      color: 'var(--case-danger-ink)',
                      borderColor: 'var(--case-danger)',
                    }
                  : externalInputsState.status === 'none'
                    ? {
                        backgroundColor: 'var(--case-ok)',
                        color: 'var(--case-ok-ink)',
                        borderColor: 'var(--case-ok)',
                      }
                    : {
                        backgroundColor: 'var(--case-accent-2)',
                        color: 'var(--case-accent-2-ink)',
                        borderColor: 'var(--case-accent-2)',
                      }
              }
              className="px-2 py-0.5 text-[9.5px] font-bold rounded-[2px] border"
            >
              {externalInputsState.statusLabel}
            </span>
          </div>

          <button
            type="button"
            data-testid="test-g-external-inputs-refresh-btn"
            onClick={() => refreshExternalInputsStatus()}
            className="case-drawn-btn px-2 py-0.5 text-[9.5px] font-bold cursor-pointer"
          >
            Actualizar estado
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px]">
          <span>
            Entradas externas activas:{' '}
            <strong data-testid="test-g-external-inputs-exists">
              {externalInputsState.hasActiveExternalChannels === null
                ? 'No disponible'
                : externalInputsState.hasActiveExternalChannels
                  ? 'Sí'
                  : 'No'}
            </strong>
          </span>
          <span>
            Canales detectados:{' '}
            <strong data-testid="test-g-external-inputs-count">
              {externalInputsState.detectedCount === null
                ? 'No disponible'
                : externalInputsState.detectedCount}
            </strong>
          </span>
          {externalInputsState.monitoringMode && (
            <span style={{ color: 'var(--case-ink-muted)' }}>
              Monitoreo consola:{' '}
              <strong style={{ color: 'var(--case-ink)' }}>
                {externalInputsState.monitoringMode.toUpperCase()}
              </strong>
            </span>
          )}
        </div>

        {externalInputsState.status === 'unavailable' && (
          <div
            data-testid="test-g-external-inputs-unavailable-note"
            style={{ color: 'var(--case-ink-muted)' }}
            className="text-[9.5px]"
          >
            {externalInputsState.unavailableReason ??
              'Estado de entradas externas no disponible desde el motor de audio.'}
          </div>
        )}

        {externalInputsState.status === 'active' && (
          <>
            <div
              role="alert"
              data-testid="test-g-external-inputs-warning"
              style={{ borderColor: 'var(--case-danger)', color: 'var(--case-danger)' }}
              className="case-panel p-2 border rounded-[2px] text-[9.5px] font-bold"
            >
              Advertencia: se detectaron {externalInputsState.detectedCount} canal(es) con entrada externa activa (no muteado y con fader abierto). En modo {externalInputsState.monitoringMode?.toUpperCase() ?? 'REMIX'}, esa señal puede pasar hacia Main Out incluso en STOP y MON OFF. Revisá los canales en la consola antes de ejecutar la Prueba G.
            </div>

            {externalInputsState.channels.length > 0 && (
              <div className="overflow-x-auto">
                <table
                  data-testid="test-g-external-inputs-list"
                  className="w-full text-left border-collapse text-[9.5px]"
                >
                  <thead>
                    <tr
                      style={{
                        borderColor: 'var(--case-border-muted)',
                        color: 'var(--case-ink-muted)',
                      }}
                      className="border-b"
                    >
                      <th className="py-1 pr-2">Canal</th>
                      <th className="py-1 pr-2">Tipo de entrada</th>
                      <th className="py-1 pr-2">Mute</th>
                      <th className="py-1">Fader</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--case-border-muted)]">
                    {externalInputsState.channels.map((ch) => (
                      <tr key={ch.channelNumber}>
                        <td className="py-1 pr-2 font-bold">{ch.channelName}</td>
                        <td className="py-1 pr-2">{ch.inputType ?? 'No disponible'}</td>
                        <td className="py-1 pr-2">
                          {ch.mute === null ? 'No disponible' : ch.mute ? 'ON (muteado)' : 'OFF'}
                        </td>
                        <td className="py-1">
                          {ch.fader === null
                            ? 'No disponible'
                            : `${ch.fader.toFixed(2)} (${Math.round(ch.fader * 100)}%)`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <label className="flex items-center gap-2 cursor-pointer text-[9.5px] pt-0.5">
              <input
                type="checkbox"
                data-testid="test-g-external-inputs-ack-checkbox"
                checked={
                  externalWarningReviewed &&
                  reviewedChannelSignature === externalInputsState.channelSignature
                }
                onChange={(e) => {
                  const checked = e.target.checked;
                  setExternalWarningReviewed(checked);
                  setReviewedChannelSignature(checked ? externalInputsState.channelSignature : null);
                  if (checked) {
                    setTestGRuntimeError(null);
                    setAaRuntimeError(null);
                    setAaIsolatedRuntimeError(null);
                  }
                }}
              />
              <span>
                He revisado el estado de las entradas externas activas y deseo habilitar Control A/A y Prueba G (sin cambios automáticos en consola)
              </span>
            </label>
          </>
        )}
      </div>

      {/* Primary Action Bar + Isolation Experiment Modes A/B/C */}
      <div className="flex flex-col gap-2 pt-1">
        <div
          style={{ color: 'var(--case-ink-muted)' }}
          className="font-mono text-[9.5px]"
        >
          Secuencia recomendada: <strong>1º Control A/A (BALANCED ×3)</strong> para cuantificar variabilidad propia de reconstruir el AudioContext →{' '}
          <strong>2º Prueba G (BALANCED vs LOW LATENCY)</strong>.
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div style={{ color: 'var(--case-ink-muted)' }} className="font-mono text-[10px]">
            Entrada: <strong style={{ color: 'var(--case-ink)' }}>{resolvedInputLabel}</strong> · Salida:{' '}
            <strong style={{ color: 'var(--case-ink)' }}>{resolvedOutputLabel}</strong> · Frecuencia:{' '}
            <strong style={{ color: 'var(--case-ink)' }}>{diagnostics.audioEngine.deviceSampleRate} Hz</strong>
            {isMeasuring && (
              <span style={{ color: 'var(--case-accent-2)' }} className="ml-2 font-bold">
                {activeRunLabel ? `${activeRunLabel} · ` : ''}
                {progress?.roundIndex && progress?.totalRounds
                  ? `Ronda ${progress.roundIndex}/${progress.totalRounds} · `
                  : ''}
                {progress?.phase === 'stabilizing'
                  ? `Estabilizando y descartando muestras iniciales (${progress.stabilizationTargetMs ?? stabilizationWindowMs} ms)...`
                  : progress?.phase === 'inter-round-wait'
                    ? 'Pausa entre rondas...'
                    : progress?.phase === 'rebuilding-context'
                      ? 'Reconstruyendo AudioContext principal...'
                      : progress?.phase === 'noise-check'
                        ? 'Verificando piso de ruido previo...'
                        : progress?.phase === 'measuring'
                          ? `Midiendo toma ${Math.min(progress.totalTrials, Math.max(1, progress.currentTrialIndex))} de ${progress.totalTrials} (completadas ${progress.completedTrials}/${progress.totalTrials})...`
                          : 'Inicializando en AudioContext principal...'}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {isMeasuring ? (
              <button
                type="button"
                data-testid="physical-loopback-cancel-btn"
                onClick={handleCancelMeasurement}
                className="case-drawn-btn px-3 py-1 text-[10.5px] font-mono font-bold cursor-pointer"
              >
                Cancelar medición
              </button>
            ) : isValidating ? (
              <button
                type="button"
                data-testid="auto-validator-cancel-btn"
                onClick={handleCancelAutomaticValidation}
                className="case-drawn-btn px-3 py-1 text-[10.5px] font-mono font-bold cursor-pointer"
              >
                Cancelar validación
              </button>
            ) : isRunningFullSuite ? (
              <button
                type="button"
                data-testid="test-g-full-suite-cancel-btn"
                onClick={handleCancelFullValidationSuite}
                className="case-drawn-btn px-3 py-1 text-[10.5px] font-mono font-bold cursor-pointer"
              >
                Cancelar validación completa
              </button>
            ) : isRunningI20 ? (
              <button
                type="button"
                data-testid="i20-cancel-validation-btn"
                onClick={handleCancelIntervention20Validation}
                className="case-drawn-btn px-3 py-1 text-[10.5px] font-mono font-bold cursor-pointer"
              >
                Cancelar Validación ≤ 20 ms
              </button>
            ) : isRunningAaControl ? (
              <button
                type="button"
                data-testid="test-aa-cancel-btn"
                onClick={handleCancelAaControl}
                className="case-drawn-btn px-3 py-1 text-[10.5px] font-mono font-bold cursor-pointer"
              >
                Cancelar Control A/A
              </button>
            ) : isRunningAaIsolated ? (
              <button
                type="button"
                data-testid="test-aa-exp-cancel-btn"
                onClick={handleCancelAaIsolatedExperiment}
                className="case-drawn-btn px-3 py-1 text-[10.5px] font-mono font-bold cursor-pointer"
              >
                Cancelar A/A Experimental
              </button>
            ) : isRunningTestG ? (
              <button
                type="button"
                data-testid="test-g-cancel-btn"
                onClick={handleCancelTestGComparison}
                className="case-drawn-btn px-3 py-1 text-[10.5px] font-mono font-bold cursor-pointer"
              >
                Cancelar Prueba G
              </button>
            ) : (
              <>
                <button
                  type="button"
                  data-testid="i20-run-validation-btn"
                  disabled={!canAttemptConnection || isSafetyBlocked || isTestGBlockedByExternalInputs || isConnectingDevice}
                  onClick={() => void handleStartIntervention20Validation()}
                  className="case-drawn-btn-accent px-3 py-1 text-[10.5px] font-mono font-bold cursor-pointer disabled:opacity-50"
                >
                  Validar Intervención 20 (Objetivo ≤ 20 ms · BAL + LOW)
                </button>
                <button
                  type="button"
                  data-testid="test-g-full-suite-btn"
                  disabled={!canAttemptConnection || isSafetyBlocked || isTestGBlockedByExternalInputs || isConnectingDevice}
                  onClick={() => void handleStartFullValidationSuite()}
                  className="case-drawn-btn-accent px-3 py-1 text-[10.5px] font-mono font-bold cursor-pointer disabled:opacity-50"
                >
                  Ejecutar Validación Física Completa (Control A/A + Prueba G)
                </button>
                <button
                  type="button"
                  data-testid="auto-validator-start-btn"
                  disabled={!canAttemptConnection || isSafetyBlocked}
                  onClick={() => void handleStartAutomaticValidation(false)}
                  className="case-drawn-btn-accent px-3 py-1 text-[10.5px] font-mono font-bold cursor-pointer disabled:opacity-50"
                >
                  INICIAR VALIDACIÓN AUTOMÁTICA
                </button>
                <button
                  type="button"
                  data-testid="test-aa-start-btn"
                  disabled={!canAttemptConnection || isSafetyBlocked || isTestGBlockedByExternalInputs}
                  onClick={() => void handleStartAaControl()}
                  className="case-drawn-btn px-2.5 py-1 text-[10px] font-mono font-bold cursor-pointer disabled:opacity-50"
                >
                  Control A/A: BALANCED ×3
                </button>
                <button
                  type="button"
                  data-testid="test-aa-exp-start-btn"
                  disabled={!canAttemptConnection || isSafetyBlocked || isTestGBlockedByExternalInputs}
                  onClick={() => void handleStartAaIsolatedExperiment()}
                  className="case-drawn-btn px-2.5 py-1 text-[10px] font-mono font-bold cursor-pointer disabled:opacity-50"
                >
                  Control A/A Experimental (Sin nodo Engine)
                </button>
                <button
                  type="button"
                  data-testid="test-g-start-btn"
                  disabled={!canAttemptConnection || isSafetyBlocked || isTestGBlockedByExternalInputs}
                  onClick={() => void handleStartTestGComparison()}
                  className="case-drawn-btn px-2.5 py-1 text-[10px] font-mono font-bold cursor-pointer disabled:opacity-50"
                >
                  G. Comparar BALANCED vs LOW LATENCY
                </button>
                <button
                  type="button"
                  data-testid="physical-loopback-start-btn"
                  disabled={!canAttemptConnection || isSafetyBlocked}
                  onClick={() => void handleStartActiveMeasurement()}
                  className="case-drawn-btn px-3 py-1 text-[10.5px] font-mono font-bold cursor-pointer disabled:opacity-50"
                >
                  {report ? 'Repetir medición activa' : 'Iniciar medición física'}
                </button>
                {onPrepareLoopbackProfile && (
                  <>
                    <button
                      type="button"
                      data-testid="physical-loopback-run-balanced-btn"
                      disabled={!canAttemptConnection || isSafetyBlocked}
                      onClick={() => void handleRunProfileTrial('balanced')}
                      className="case-drawn-btn px-2 py-1 text-[10px] font-mono font-bold cursor-pointer disabled:opacity-50"
                    >
                      Prueba A: BALANCED
                    </button>
                    <button
                      type="button"
                      data-testid="physical-loopback-run-lowlatency-btn"
                      disabled={!canAttemptConnection || isSafetyBlocked}
                      onClick={() => void handleRunProfileTrial('low-latency')}
                      className="case-drawn-btn px-2 py-1 text-[10px] font-mono font-bold cursor-pointer disabled:opacity-50"
                    >
                      Prueba B: LOW LATENCY
                    </button>
                    <button
                      type="button"
                      data-testid="physical-loopback-compare-ab-btn"
                      disabled={!canAttemptConnection || isSafetyBlocked}
                      onClick={() => void handleRunBalancedVsLowComparison()}
                      className="case-drawn-btn px-2 py-1 text-[10px] font-mono font-bold cursor-pointer disabled:opacity-50"
                    >
                      Comparar A → B
                    </button>
                  </>
                )}
              </>
            )}
          </div>
        </div>

        {isRunningFullSuite && (
          <div
            data-testid="test-g-full-suite-live-status"
            style={{ borderColor: 'var(--case-accent-2)' }}
            className="case-panel-soft p-2.5 border flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] tabular-nums"
          >
            <span className="font-bold uppercase text-[10px]">
              VALIDACIÓN FÍSICA COMPLETA EN NAVEGADOR PREVIEW —{' '}
              {fullSuiteStage === 'connecting'
                ? 'Preparando / autorizando PreSonus AudioBox GO y MediaStream compartido...'
                : fullSuiteStage === 'aa-control'
                  ? 'Etapa 1/2: Control A/A (BALANCED ×3)'
                  : 'Etapa 2/2: Prueba G (BALANCED vs LOW LATENCY)'}
            </span>
            <span style={{ color: 'var(--case-ink-muted)' }}>
              AudioContext principal y MediaStream real en navegador
            </span>
          </div>
        )}

        {fullSuiteStatusNote && !isRunningFullSuite && (
          <div
            data-testid="test-g-full-suite-status-note"
            style={{ borderColor: 'var(--case-border-muted)', color: 'var(--case-ink)' }}
            className="case-panel-soft p-2 border font-mono text-[10px] font-bold"
          >
            {fullSuiteStatusNote}
          </div>
        )}

        {/* Intervención 20 — Backend Architecture & <= 20 ms Automated Validation Report */}
        <div
          data-testid="i20-validation-section"
          style={{
            borderColor:
              displayedI20Report?.verdict === 'APROBADO_FISICO'
                ? 'var(--case-ok)'
                : displayedI20Report?.verdict === 'NO_APROBADO_SUPERA_20MS' ||
                    displayedI20Report?.verdict === 'NO_APROBADO_INESTABILIDAD'
                  ? 'var(--case-danger)'
                  : 'var(--case-border-muted)',
          }}
          className="case-panel-soft p-2.5 border flex flex-col gap-2 font-mono text-[10px] tabular-nums"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold uppercase text-[10px]">
                INTERVENCIÓN 20 — VALIDACIÓN AUTOMÁTICA OBJETIVO ≤ 20 ms
              </span>
              <span
                data-testid="i20-verdict-badge"
                style={{
                  backgroundColor:
                    displayedI20Report?.verdict === 'APROBADO_FISICO'
                      ? 'var(--case-ok)'
                      : displayedI20Report?.verdict === 'NO_APROBADO_SUPERA_20MS' ||
                          displayedI20Report?.verdict === 'NO_APROBADO_INESTABILIDAD'
                        ? 'var(--case-danger)'
                        : 'var(--case-panel-2)',
                  color:
                    displayedI20Report?.verdict === 'APROBADO_FISICO'
                      ? 'var(--case-ok-ink)'
                      : displayedI20Report?.verdict === 'NO_APROBADO_SUPERA_20MS' ||
                          displayedI20Report?.verdict === 'NO_APROBADO_INESTABILIDAD'
                        ? 'var(--case-danger-ink)'
                        : 'var(--case-ink-muted)',
                  borderColor: 'var(--case-border-muted)',
                }}
                className="px-2 py-0.5 text-[9px] font-bold rounded-[2px] border"
              >
                {displayedI20Report
                  ? displayedI20Report.verdict
                  : 'PENDIENTE DE VALIDACIÓN EN PREVIEW'}
              </span>
            </div>

            {displayedI20Report && (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  data-testid="i20-copy-report-btn"
                  onClick={() => void handleCopyIntervention20Report()}
                  className="case-drawn-btn px-2 py-0.5 text-[9px] font-bold cursor-pointer"
                >
                  Copiar Informe (10 puntos)
                </button>
                <button
                  type="button"
                  data-testid="i20-download-json-btn"
                  onClick={handleDownloadIntervention20Json}
                  className="case-drawn-btn px-2 py-0.5 text-[9px] font-bold cursor-pointer"
                >
                  Descargar JSON I20
                </button>
                <button
                  type="button"
                  data-testid="i20-toggle-report-btn"
                  onClick={() => setShowI20FullReport((v) => !v)}
                  className="case-drawn-btn px-2 py-0.5 text-[9px] font-bold cursor-pointer"
                >
                  {showI20FullReport ? 'Ocultar Informe' : 'Ver Informe'}
                </button>
              </div>
            )}
          </div>

          <div
            data-testid="i20-applied-params-bar"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-1.5 text-[9.5px]"
          >
            <div className="case-panel p-1.5 border border-[var(--case-border-muted)]">
              <div style={{ color: 'var(--case-ink-muted)' }}>BACKEND ACTIVO / SO</div>
              <div className="font-bold">
                {liveBackendArchitecture.activeBackend} ({liveBackendArchitecture.platform})
              </div>
              <div style={{ color: 'var(--case-ink-muted)' }}>
                Bridge nativo:{' '}
                {liveBackendArchitecture.nativeBridgeDetected
                  ? 'ACTIVO'
                  : `NO (rec. ${liveBackendArchitecture.recommendedNativeBackendForPlatform})`}
              </div>
            </div>
            <div className="case-panel p-1.5 border border-[var(--case-border-muted)]">
              <div style={{ color: 'var(--case-ink-muted)' }}>CAPTURA SOLICITADA VS REAL</div>
              <div className="font-bold">
                lat req=0 ms · real=
                {liveBackendArchitecture.captureConstraints?.appliedLatencyMs !== null &&
                liveBackendArchitecture.captureConstraints?.appliedLatencyMs !== undefined
                  ? `${liveBackendArchitecture.captureConstraints.appliedLatencyMs.toFixed(2)} ms`
                  : 'N/D'}
              </div>
              <div style={{ color: 'var(--case-ink-muted)' }}>
                Hz cap=
                {liveBackendArchitecture.captureConstraints?.appliedSampleRateHz ??
                  diagnostics.audioEngine.deviceSampleRate}{' '}
                Hz
              </div>
            </div>
            <div className="case-panel p-1.5 border border-[var(--case-border-muted)]">
              <div style={{ color: 'var(--case-ink-muted)' }}>MOTOR INTERNO C.A.S.E.</div>
              <div className="font-bold">
                {liveBackendArchitecture.workletRenderQuantumFrames} smp (
                {(
                  (liveBackendArchitecture.workletRenderQuantumFrames /
                    Math.max(8000, diagnostics.audioEngine.deviceSampleRate)) *
                  1000
                ).toFixed(2)}{' '}
                ms)
              </div>
              <div style={{ color: 'var(--case-ink-muted)' }}>
                SRC: {diagnostics.audioEngine.srcActive ? 'Activo' : 'Bypass 0 ms'} · PDC:{' '}
                {diagnostics.audioEngine.latencyBreakdown.pdcLatencyMs.toFixed(2)} ms
              </div>
            </div>
            <div className="case-panel p-1.5 border border-[var(--case-border-muted)]">
              <div style={{ color: 'var(--case-ink-muted)' }}>CAPACIDAD MIXER EXCLUSIVO</div>
              <div className="font-bold">
                Buffer HW:{' '}
                {liveBackendArchitecture.canControlHardwareBufferSize ? 'Controlable' : 'Fijo SO/WebAudio'}
              </div>
              <div style={{ color: 'var(--case-ink-muted)' }}>
                Bypass SO Mixer:{' '}
                {liveBackendArchitecture.canBypassOsSharedMixer ? 'Sí' : 'No (WASAPI Shared)'}
              </div>
            </div>
          </div>

          <div style={{ color: 'var(--case-ink-muted)' }} className="text-[9.5px]">
            {liveBackendArchitecture.architecturalConclusion}
          </div>

          {i20RuntimeError && !isRunningI20 && (
            <div
              role="alert"
              data-testid="i20-runtime-error"
              style={{ borderColor: 'var(--case-danger)', color: 'var(--case-danger)' }}
              className="case-panel p-2 border font-bold"
            >
              Error Validación Intervención 20: {i20RuntimeError}
            </div>
          )}

          {isRunningI20 && i20Progress && (
            <div
              data-testid="i20-live-progress"
              style={{ borderColor: 'var(--case-accent-2)' }}
              className="case-panel p-2 border flex flex-col gap-1"
            >
              <div className="font-bold uppercase">
                VALIDACIÓN INTERVENCIÓN 20 EN CURSO — {i20Progress.stageLabel}
              </div>
              {i20Progress.comparisonProgress && (
                <div style={{ color: 'var(--case-ink-muted)' }}>
                  Ciclo {i20Progress.comparisonProgress.cycleIndex}/
                  {i20Progress.comparisonProgress.totalCycles} · Bloque{' '}
                  {i20Progress.comparisonProgress.blockIndex}/
                  {i20Progress.comparisonProgress.totalBlocks} · Toma{' '}
                  {i20Progress.comparisonProgress.trialIndex}/
                  {i20Progress.comparisonProgress.totalTrials} (
                  {i20Progress.comparisonProgress.activeProfile})
                </div>
              )}
            </div>
          )}

          {i20ExportNote && (
            <div style={{ color: 'var(--case-ok)' }} className="font-bold text-[9.5px]">
              {i20ExportNote}
            </div>
          )}

          {displayedI20Report && (
            <div data-testid="i20-report-results" className="flex flex-col gap-2">
              <div className="case-panel p-2 border border-[var(--case-border-muted)]">
                <div className="font-bold">{displayedI20Report.verdictHeadline}</div>
                <div style={{ color: 'var(--case-ink-muted)' }} className="mt-0.5">
                  {displayedI20Report.verdictDetail}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {[displayedI20Report.balancedStats, displayedI20Report.lowLatencyStats].map((st) => (
                  <div
                    key={st.profile}
                    data-testid={`i20-profile-card-${st.profile}`}
                    style={{
                      borderColor: st.meets20MsAvgAndMax
                        ? 'var(--case-ok)'
                        : 'var(--case-border-muted)',
                    }}
                    className="case-panel p-2 border flex flex-col gap-0.5 text-[9.5px]"
                  >
                    <div className="font-bold uppercase">
                      {st.profile === 'low-latency' ? 'LOW LATENCY (Objetivo ≤ 20 ms)' : 'BALANCED (Referencia)'}
                    </div>
                    <div>
                      Promedio:{' '}
                      <strong>
                        {st.avgRtlMs !== null ? `${st.avgRtlMs.toFixed(2)} ms` : 'N/D'}
                      </strong>{' '}
                      · Máx:{' '}
                      <strong>
                        {st.maxRtlMs !== null ? `${st.maxRtlMs.toFixed(2)} ms` : 'N/D'}
                      </strong>{' '}
                      · Mín:{' '}
                      <strong>
                        {st.minRtlMs !== null ? `${st.minRtlMs.toFixed(2)} ms` : 'N/D'}
                      </strong>
                    </div>
                    <div>
                      Tomas válidas: <strong>{st.validTrials}/{st.requestedTrials}</strong> · Clipping:{' '}
                      <strong>{st.clippingDetected ? 'SÍ' : 'NO'}</strong> · Cumple ≤ 20 ms:{' '}
                      <strong
                        style={{
                          color: st.meets20MsAvgAndMax ? 'var(--case-ok)' : 'var(--case-danger)',
                        }}
                      >
                        {st.meets20MsAvgAndMax ? 'SÍ' : 'NO'}
                      </strong>
                    </div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-[9px]">
                {displayedI20Report.criteriaChecks.map((chk) => (
                  <div
                    key={chk.id}
                    style={{
                      borderColor: chk.passed ? 'var(--case-ok)' : 'var(--case-danger)',
                    }}
                    className="case-panel px-2 py-1 border"
                  >
                    <strong style={{ color: chk.passed ? 'var(--case-ok)' : 'var(--case-danger)' }}>
                      [{chk.passed ? 'CUMPLE' : 'NO CUMPLE'}]
                    </strong>{' '}
                    {chk.label}: <strong>{chk.measuredText}</strong> (req: {chk.requirementText})
                  </div>
                ))}
              </div>

              <div className="case-panel p-2 border border-[var(--case-border-muted)] text-[9px]">
                <div className="font-bold">COMPATIBILIDAD HARDWARE (SEPARADA POR MODELO)</div>
                <div>{displayedI20Report.compatibilityMatrix.verifiedResultSummary}</div>
                <div style={{ color: 'var(--case-ink-muted)' }}>
                  {displayedI20Report.compatibilityMatrix.untestedInterfacesNote}
                </div>
              </div>

              {showI20FullReport && (
                <pre
                  data-testid="i20-full-report-text"
                  className="max-h-64 overflow-auto p-2 bg-[var(--case-panel)] border border-[var(--case-border-muted)] text-[8.5px] whitespace-pre-wrap select-text"
                >
                  {displayedI20Report.finalReportText}
                </pre>
              )}
            </div>
          )}
        </div>

        {aaRuntimeError && !isRunningAaControl && (
          <div
            role="alert"
            data-testid="test-aa-runtime-error"
            style={{ borderColor: 'var(--case-danger)', color: 'var(--case-danger)' }}
            className="case-panel-soft p-2.5 border font-mono text-[10px] font-bold"
          >
            Error en Control A/A: {aaRuntimeError}
          </div>
        )}

        {isRunningAaControl && aaProgress && (
          <div
            data-testid="test-aa-live-status"
            style={{ borderColor: 'var(--case-accent-2)' }}
            className="case-panel-soft p-2.5 border flex flex-col gap-1.5 font-mono text-[10px] tabular-nums"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold uppercase text-[10px]">
                CONTROL A/A EN CURSO (BALANCED ×3) — {aaProgress.phaseLabel}
              </span>
              <span style={{ color: 'var(--case-ink-muted)' }}>
                Bloque {aaProgress.blockIndex}/{aaProgress.totalBlocks} · Toma {aaProgress.trialIndex}/{aaProgress.totalTrials}
              </span>
            </div>
            <div style={{ color: 'var(--case-ink-muted)' }}>
              AudioContext: <strong>{aaProgress.audioContextLogicalId}</strong> · Constructor hint:{' '}
              <strong>{aaProgress.latencyHintPassedToConstructor ?? 'N/D'}</strong> · Stream:{' '}
              <strong>{aaProgress.streamId ?? 'N/D'}</strong> ({aaProgress.streamLive ? 'live' : 'no-live'})
            </div>
          </div>
        )}

        {aaIsolatedRuntimeError && !isRunningAaIsolated && (
          <div
            role="alert"
            data-testid="test-aa-exp-runtime-error"
            style={{ borderColor: 'var(--case-danger)', color: 'var(--case-danger)' }}
            className="case-panel-soft p-2.5 border font-mono text-[10px] font-bold"
          >
            Error en Control A/A Experimental: {aaIsolatedRuntimeError}
          </div>
        )}

        {isRunningAaIsolated && aaIsolatedProgress && (
          <div
            data-testid="test-aa-exp-live-status"
            style={{ borderColor: 'var(--case-accent-2)' }}
            className="case-panel-soft p-2.5 border flex flex-col gap-1.5 font-mono text-[10px] tabular-nums"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold uppercase text-[10px]">
                CONTROL A/A EXPERIMENTAL EN CURSO (SIN NODO ENGINE · BALANCED ×3) — {aaIsolatedProgress.phaseLabel}
              </span>
              <span style={{ color: 'var(--case-ink-muted)' }}>
                Bloque {aaIsolatedProgress.blockIndex}/{aaIsolatedProgress.totalBlocks} · Toma {aaIsolatedProgress.trialIndex}/{aaIsolatedProgress.totalTrials}
              </span>
            </div>
            <div style={{ color: 'var(--case-ink-muted)' }}>
              AudioContext: <strong>{aaIsolatedProgress.audioContextLogicalId}</strong> · Constructor hint:{' '}
              <strong>{aaIsolatedProgress.latencyHintPassedToConstructor ?? 'N/D'}</strong> · Stream:{' '}
              <strong>{aaIsolatedProgress.streamId ?? 'N/D'}</strong> ({aaIsolatedProgress.streamLive ? 'live' : 'no-live'})
            </div>
          </div>
        )}

        {testGRuntimeError && !isRunningTestG && (
          <div
            role="alert"
            data-testid="test-g-runtime-error"
            style={{ borderColor: 'var(--case-danger)', color: 'var(--case-danger)' }}
            className="case-panel-soft p-2.5 border font-mono text-[10px] font-bold"
          >
            Error en Prueba G: {testGRuntimeError}
          </div>
        )}

        {isRunningTestG && testGProgress && (
          <div
            data-testid="test-g-live-status"
            style={{ borderColor: 'var(--case-accent-2)' }}
            className="case-panel-soft p-2.5 border flex flex-col gap-1.5 font-mono text-[10px] tabular-nums"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold uppercase text-[10px]">
                PRUEBA G EN CURSO — {testGProgress.phaseLabel}
              </span>
              <span style={{ color: 'var(--case-ink-muted)' }}>
                Ciclo {testGProgress.cycleIndex}/{testGProgress.totalCycles} · Bloque {testGProgress.blockIndex}/{testGProgress.totalBlocks} · Toma {testGProgress.trialIndex}/{testGProgress.totalTrials}
              </span>
            </div>
            <div style={{ color: 'var(--case-ink-muted)' }}>
              AudioContext: <strong>{testGProgress.audioContextLogicalId}</strong> · Constructor hint:{' '}
              <strong>{testGProgress.latencyHintPassedToConstructor ?? 'N/D'}</strong> · Stream:{' '}
              <strong>{testGProgress.streamId ?? 'N/D'}</strong> ({testGProgress.streamLive ? 'live' : 'no-live'})
            </div>
          </div>
        )}

        {validationRuntimeError && !isValidating && (
          <div
            role="alert"
            data-testid="auto-validator-runtime-error"
            style={{ borderColor: 'var(--case-danger)', color: 'var(--case-danger)' }}
            className="case-panel-soft p-2.5 border font-mono text-[10px] font-bold"
          >
            Error del validador automático: {validationRuntimeError}
          </div>
        )}

        {/* Mandatory Consent Box when AudioEngine MediaStream cannot be shared safely */}
        {consentPrompt && !isValidating && (
          <div
            role="alertdialog"
            aria-labelledby="auto-validator-consent-title"
            data-testid="auto-validator-independent-consent"
            style={{ borderColor: 'var(--case-accent-2)' }}
            className="case-panel-soft p-2.5 border flex flex-col gap-2 font-mono text-[10px]"
          >
            <div id="auto-validator-consent-title" className="font-bold uppercase text-[10px]">
              AUTORIZACIÓN EXPLÍCITA REQUERIDA — CAPTURA INDEPENDIENTE
            </div>
            <p style={{ color: 'var(--case-ink)' }}>
              El validador automático NO inició captura independiente de forma automática porque no pudo reutilizar de manera segura el MediaStream de AudioEngine.
            </p>
            <div style={{ color: 'var(--case-ink-muted)' }}>
              Motivo ({consentPrompt.reason}): <strong style={{ color: 'var(--case-ink)' }}>{consentPrompt.detail}</strong>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="auto-validator-authorize-independent-btn"
                onClick={() => void handleStartAutomaticValidation(true)}
                className="case-drawn-btn-accent px-2.5 py-1 text-[10px] font-bold cursor-pointer"
              >
                Autorizar captura independiente y continuar
              </button>
              <button
                type="button"
                data-testid="auto-validator-decline-independent-btn"
                onClick={() => setConsentPrompt(null)}
                className="case-drawn-btn px-2.5 py-1 text-[10px] cursor-pointer"
              >
                Cancelar sin capturar
              </button>
            </div>
          </div>
        )}

        {/* Live Automatic Validation Execution Status */}
        {isValidating && validationProgress && (
          <div
            data-testid="auto-validator-live-status"
            style={{ borderColor: 'var(--case-accent-2)' }}
            className="case-panel-soft p-2.5 border flex flex-col gap-2 font-mono text-[10px] tabular-nums"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold uppercase text-[10px]">
                VALIDADOR AUTOMÁTICO EN CURSO — {validationProgress.phaseLabel}
              </span>
              <span>
                Transcurrido:{' '}
                <strong>
                  {(Math.max(validationProgress.elapsedMs, validationElapsedClockMs) / 1000).toFixed(1)} s
                </strong>
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-1.5">
              <div className="case-panel p-1.5">
                <div style={{ color: 'var(--case-ink-muted)' }} className="text-[9px]">FASE / RONDA</div>
                <div className="font-bold">
                  {validationProgress.phase} · {validationProgress.roundIndex}/{validationProgress.totalRounds}
                </div>
              </div>
              <div className="case-panel p-1.5">
                <div style={{ color: 'var(--case-ink-muted)' }} className="text-[9px]">TOMA</div>
                <div className="font-bold">
                  {validationProgress.trialIndex} / {validationProgress.totalTrials}
                </div>
              </div>
              <div className="case-panel p-1.5">
                <div style={{ color: 'var(--case-ink-muted)' }} className="text-[9px]">AUDIOCONTEXT</div>
                <div className="font-bold truncate">
                  {validationProgress.audioContextState} ({validationProgress.audioContextLogicalId})
                </div>
              </div>
              <div className="case-panel p-1.5">
                <div style={{ color: 'var(--case-ink-muted)' }} className="text-[9px]">MEDIASTREAM</div>
                <div className="font-bold truncate">
                  {validationProgress.streamReadyState} ({validationProgress.streamId ? validationProgress.streamId.slice(0, 12) : 'N/D'})
                </div>
              </div>
              <div className="case-panel p-1.5">
                <div style={{ color: 'var(--case-ink-muted)' }} className="text-[9px]">ADQUISICIÓN</div>
                <div className="font-bold truncate">
                  {validationProgress.streamAcquisitionMode === 'shared-engine-stream'
                    ? 'Compartido AudioEngine'
                    : validationProgress.streamAcquisitionMode === 'independent-diagnostic-stream'
                      ? 'Independiente autorizado'
                      : 'Sin adquirir'}
                  {validationProgress.streamConsumerCount !== null
                    ? ` (${validationProgress.streamConsumerCount})`
                    : ''}
                </div>
              </div>
              <div className="case-panel p-1.5">
                <div style={{ color: 'var(--case-ink-muted)' }} className="text-[9px]">NIVEL CALIBRADO</div>
                <div className="font-bold">
                  {validationProgress.calibratedGain !== null
                    ? validationProgress.calibratedGain.toFixed(3)
                    : 'Calibrando...'}
                </div>
              </div>
            </div>

            {validationProgress.recentTrials.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {validationProgress.recentTrials.slice(-10).map((t, idx) => (
                  <div
                    key={`${t.roundLabel}-${t.trialIndex}-${idx}`}
                    style={{
                      borderColor: t.valid ? 'var(--case-ok)' : 'var(--case-danger)',
                    }}
                    className="case-panel px-1.5 py-1 border rounded-[2px] text-[9.5px]"
                  >
                    <strong>{t.roundLabel}#{t.trialIndex}</strong>:{' '}
                    {t.valid && t.roundTripMs !== null
                      ? `${t.roundTripMs.toFixed(2)} ms`
                      : 'INVÁLIDA'}{' '}
                    · r={t.correlation.toFixed(3)}
                  </div>
                ))}
              </div>
            )}

            {validationProgress.warnings.length > 0 && (
              <div style={{ color: 'var(--case-accent-2)' }}>
                Advertencias: {validationProgress.warnings.join(' | ')}
              </div>
            )}
            {validationProgress.errors.length > 0 && (
              <div style={{ color: 'var(--case-danger)' }} className="font-bold">
                Errores: {validationProgress.errors.join(' | ')}
              </div>
            )}
          </div>
        )}

        {/* Isolation Modes Bar (Intervención 05: Modes A, B, C) */}
        {!isMeasuring && (
          <div
            style={{ borderColor: 'var(--case-border-muted)' }}
            className="case-panel-soft p-2 border flex flex-wrap items-center justify-between gap-2 font-mono text-[10px]"
          >
            <div className="flex flex-col">
              <span className="font-bold uppercase text-[9.5px]">
                Experimentos de Aislamiento de Variabilidad (Modos A, B, C)
              </span>
              <span style={{ color: 'var(--case-ink-muted)' }} className="text-[9.5px]">
                Modo A fija contexto + stream (3 rondas · pausa 1 s) · Modo B reabre solo MediaStream (3 rondas) · Modo C reconstruye AudioContext conservando el stream.
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                data-testid="physical-loopback-mode-a-btn"
                disabled={!canAttemptConnection || isSafetyBlocked}
                onClick={() => void handleRunExperimentMode('mode-a-stable')}
                className="case-drawn-btn px-2 py-1 text-[10px] font-mono font-bold cursor-pointer disabled:opacity-50"
              >
                Modo A: 3× Fijos
              </button>
              <button
                type="button"
                data-testid="physical-loopback-mode-b-btn"
                disabled={!canAttemptConnection || isSafetyBlocked}
                onClick={() => void handleRunExperimentMode('mode-b-reopen-stream')}
                className="case-drawn-btn px-2 py-1 text-[10px] font-mono font-bold cursor-pointer disabled:opacity-50"
              >
                Modo B: 3× Reabrir Stream
              </button>
              {onPrepareLoopbackProfile && (
                <button
                  type="button"
                  data-testid="physical-loopback-mode-c-btn"
                  disabled={!canAttemptConnection || isSafetyBlocked}
                  onClick={() => void handleRunExperimentMode('mode-c-rebuild-context')}
                  className="case-drawn-btn px-2 py-1 text-[10px] font-mono font-bold cursor-pointer disabled:opacity-50"
                >
                  Modo C: Rebuild AudioContext
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Results: Active Run (A: Physical RTL, B: Methodological Scope, C: API Estimates + Stabilization + Streams) */}
      {report && (
        <div
          data-testid="physical-loopback-results"
          style={{ borderColor: 'var(--case-border-muted)' }}
          className="pt-2 border-t flex flex-col gap-2"
        >
          {report.warnings.length > 0 && (
            <div
              data-testid="physical-loopback-warnings"
              style={{ borderColor: 'var(--case-accent-2)', color: 'var(--case-ink)' }}
              className="case-panel-soft p-2 border font-mono text-[10px] flex flex-col gap-0.5"
            >
              <span className="font-bold uppercase text-[9.5px]">Observaciones y advertencias de validez:</span>
              {report.warnings.map((w, idx) => (
                <span key={idx}>• {w}</span>
              ))}
            </div>
          )}

          {report.outputSinkWarning && (
            <div
              data-testid="physical-loopback-sink-warning"
              style={{ borderColor: 'var(--case-accent-2)', color: 'var(--case-ink)' }}
              className="case-panel-soft p-2 border font-mono text-[10px]"
            >
              <strong>Aviso selección de salida:</strong> {report.outputSinkWarning}
            </div>
          )}

          {report.error && (
            <div
              data-testid="physical-loopback-error"
              style={{ borderColor: 'var(--case-danger)', color: 'var(--case-danger)' }}
              className="case-panel-soft p-2 border font-mono text-[10.5px] font-bold"
            >
              {report.error}
            </div>
          )}

          {/* Block A: Measured Physical Loopback Latency */}
          <div className="case-panel-soft p-2.5 border border-[var(--case-border-muted)] flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-[10px] font-bold uppercase">
                A. Medición Física Real — AudioContext Principal ({formatProfileLabel(report.performanceProfile)} · {report.audioContextLogicalId})
              </span>
              <span style={{ color: 'var(--case-ink-muted)' }} className="font-mono text-[9.5px] tabular-nums">
                Origen: AudioContext Principal ·{' '}
                hint sol./reg.: {report.requestedLatencyHint} / {report.appliedLatencyHint ?? 'N/D'} ·{' '}
                Backend: {report.audioBackend} ({report.executionMode} · {report.workletQuantumFrames} smp) ·{' '}
                {report.sampleRate} Hz ·{' '}
                {report.outputSinkApplied ? 'salida aplicada' : 'salida predeterminada SO'}
              </span>
            </div>

            {report.measurement ? (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2 font-mono text-[10.5px] tabular-nums">
                  <div className="case-panel p-2">
                    <div style={{ color: 'var(--case-ink-muted)' }} className="text-[9px]">
                      RTL FÍSICA PROMEDIO (MEDIDA)
                    </div>
                    <div data-testid="physical-loopback-avg-ms" className="font-bold text-xs">
                      {report.measurement.averageRoundTripMs !== null
                        ? `${report.measurement.averageRoundTripMs.toFixed(2)} ms`
                        : 'Inválida'}
                    </div>
                    <div style={{ color: 'var(--case-ink-muted)' }} className="text-[9px]">
                      {report.measurement.averageRoundTripSamples !== null
                        ? `${report.measurement.averageRoundTripSamples.toFixed(1)} smp`
                        : '—'}
                    </div>
                  </div>

                  <div className="case-panel p-2">
                    <div style={{ color: 'var(--case-ink-muted)' }} className="text-[9px]">
                      MÍNIMA / MÁXIMA (MEDIDA)
                    </div>
                    <div data-testid="physical-loopback-minmax-ms" className="font-bold">
                      {report.measurement.minRoundTripMs !== null &&
                      report.measurement.maxRoundTripMs !== null
                        ? `${report.measurement.minRoundTripMs.toFixed(2)} / ${report.measurement.maxRoundTripMs.toFixed(2)} ms`
                        : '—'}
                    </div>
                    <div style={{ color: 'var(--case-ink-muted)' }} className="text-[9px]">
                      Rango real medido
                    </div>
                  </div>

                  <div className="case-panel p-2">
                    <div style={{ color: 'var(--case-ink-muted)' }} className="text-[9px]">
                      VARIABILIDAD INTRA-SESIÓN
                    </div>
                    <div data-testid="physical-loopback-variability-ms" className="font-bold">
                      {report.measurement.variabilitySpreadMs !== null
                        ? `${report.measurement.variabilitySpreadMs.toFixed(2)} ms`
                        : '—'}
                    </div>
                    <div style={{ color: 'var(--case-ink-muted)' }} className="text-[9px]">
                      {report.measurement.variabilityStdDevMs !== null
                        ? `σ = ${report.measurement.variabilityStdDevMs.toFixed(2)} ms`
                        : '—'}
                    </div>
                  </div>

                  <div className="case-panel p-2">
                    <div style={{ color: 'var(--case-ink-muted)' }} className="text-[9px]">
                      TOMAS VÁLIDAS
                    </div>
                    <div data-testid="physical-loopback-valid-count" className="font-bold">
                      {report.measurement.validTrials} / {report.measurement.requestedTrials}
                    </div>
                    <div style={{ color: 'var(--case-ink-muted)' }} className="text-[9px]">
                      Completadas: {report.measurement.completedTrials}
                    </div>
                  </div>

                  <div className="case-panel p-2">
                    <div style={{ color: 'var(--case-ink-muted)' }} className="text-[9px]">
                      CORRELACIÓN PROMEDIO
                    </div>
                    <div data-testid="physical-loopback-avg-corr" className="font-bold">
                      {report.averageCorrelation !== null
                        ? report.averageCorrelation.toFixed(3)
                        : '—'}
                    </div>
                    <div style={{ color: 'var(--case-ink-muted)' }} className="text-[9px]">
                      Offset gen/det: {report.measurement.generatorDetectorOffsetSamples} smp
                    </div>
                  </div>

                  <div className="case-panel p-2">
                    <div style={{ color: 'var(--case-ink-muted)' }} className="text-[9px]">
                      ESTABILIZACIÓN Y RUIDO
                    </div>
                    <div data-testid="physical-loopback-stabilization-summary" className="font-bold">
                      {report.stabilization.confirmed ? 'OK' : 'NO CONF.'} ({report.stabilization.requestedMs} ms)
                    </div>
                    <div style={{ color: 'var(--case-ink-muted)' }} className="text-[9px]">
                      Descartadas: {report.stabilization.discardedSamples} smp · RMS {report.measurement.noiseFloorRms.toFixed(4)}
                    </div>
                  </div>
                </div>

                {/* Per-trial log */}
                {report.measurement.trials.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-5 gap-1.5 font-mono text-[9.5px] tabular-nums">
                    {report.measurement.trials.map((t) => (
                      <div
                        key={t.trialIndex}
                        style={{
                          borderColor: t.valid ? 'var(--case-ok)' : 'var(--case-danger)',
                        }}
                        className="case-panel p-1.5 border rounded-[2px]"
                      >
                        <div className="flex items-center justify-between font-bold">
                          <span>Toma #{t.trialIndex}</span>
                          <span style={{ color: t.valid ? 'var(--case-ok)' : 'var(--case-danger)' }}>
                            {t.valid ? `${t.roundTripMs.toFixed(2)} ms` : 'INVÁLIDA'}
                          </span>
                        </div>
                        <div style={{ color: 'var(--case-ink-muted)' }}>
                          r={t.correlation.toFixed(3)} · pico={t.capturePeak.toFixed(3)}
                        </div>
                        {t.invalidDetail && (
                          <div style={{ color: 'var(--case-danger)' }} className="truncate" title={t.invalidDetail}>
                            {t.invalidDetail}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <div style={{ color: 'var(--case-ink-muted)' }} className="font-mono text-[10px]">
                La medición no alcanzó a completar las tomas válidas.
              </div>
            )}
          </div>

          {/* Block B & C: Honest separation between Physical RTL and Browser API Estimates / Stream & Stabilization Metadata */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 font-mono text-[10px]">
            <div className="case-panel-soft p-2 border border-[var(--case-border-muted)] flex flex-col gap-1 tabular-nums">
              <div className="font-bold uppercase text-[9.5px]">
                B. Alcance Metodológico y Estabilización
              </div>
              <p style={{ color: 'var(--case-ink-muted)' }}>
                El loopback físico mide únicamente la latencia total combinada de ida y vuelta. No separa DAC, ADC ni FIFO interno, y el parámetro <code>appliedLatencyHint</code> solo confirma qué valor aceptó el constructor (no reduce por sí mismo los buffers del sistema operativo).
              </p>
              <div>
                Referencia aritmética RTL / 2 (NO medida unidireccional):{' '}
                <strong data-testid="physical-loopback-symmetric-estimate">
                  {report.measurement?.symmetricOneWayEstimateMs !== null &&
                  report.measurement?.symmetricOneWayEstimateMs !== undefined
                    ? `${report.measurement.symmetricOneWayEstimateMs.toFixed(2)} ms`
                    : 'No disponible'}
                </strong>
              </div>
              <div data-testid="physical-loopback-stabilization-details" style={{ color: 'var(--case-ink-muted)' }}>
                Estabilización: solicitada <strong>{report.stabilization.requestedMs} ms</strong> · efectiva{' '}
                <strong>{report.stabilization.effectiveElapsedMs.toFixed(1)} ms</strong> · descartadas{' '}
                <strong>{report.stabilization.discardedSamples} smp</strong> · estado ctx/track:{' '}
                <strong>{report.stabilization.audioContextState}/{report.stabilization.trackReadyState}</strong>
                {report.stabilization.firstTrialStartIso
                  ? ` · 1ª toma: ${report.stabilization.firstTrialStartIso}`
                  : ''}
              </div>
            </div>

            <div
              data-testid="physical-loopback-api-estimates"
              className="case-panel-soft p-2 border border-[var(--case-border-muted)] flex flex-col gap-1 tabular-nums"
            >
              <div className="font-bold uppercase text-[9.5px]">
                C. Métricas Informadas por APIs y Streams (NO medición física)
              </div>
              <div>
                AudioContext.baseLatency (API):{' '}
                <strong>
                  {report.apiEstimate.baseLatencyMs !== null
                    ? `${report.apiEstimate.baseLatencyMs.toFixed(2)} ms`
                    : 'No disponible'}
                </strong>
              </div>
              <div>
                AudioContext.outputLatency ({report.apiEstimate.outputLatencySource}):{' '}
                <strong>
                  {report.apiEstimate.outputLatencyMs !== null
                    ? `${report.apiEstimate.outputLatencyMs.toFixed(2)} ms`
                    : 'No disponible'}
                </strong>
              </div>
              <div>
                MediaStreamTrack.getSettings().latency (API):{' '}
                <strong>
                  {report.apiEstimate.captureLatencyMs !== null
                    ? `${report.apiEstimate.captureLatencyMs.toFixed(2)} ms`
                    : 'No disponible'}
                </strong>
              </div>
              <div>
                Frecuencia contexto vs track:{' '}
                <strong>{report.sampleRate} Hz</strong> (AudioContext) ·{' '}
                <strong
                  data-testid="physical-loopback-track-sample-rate"
                  style={{
                    color: report.apiEstimate.sampleRateMismatch
                      ? 'var(--case-danger)'
                      : 'var(--case-ink)',
                  }}
                >
                  {report.apiEstimate.reportedInputSampleRate !== null
                    ? `${report.apiEstimate.reportedInputSampleRate} Hz`
                    : 'No disponible'}
                </strong>{' '}
                (MediaStreamTrack)
                {report.apiEstimate.sampleRateMismatch ? ' · DESAJUSTE DE FRECUENCIA' : ''}
              </div>
              <div style={{ color: 'var(--case-ink-muted)' }}>
                Track: ch={report.inputStreamInfo.channelCount ?? 'N/D'} · readyState=
                <strong>{report.inputStreamInfo.trackReadyState}</strong> · quantum={report.workletQuantumFrames} smp · streamId=
                <span title={report.inputStreamInfo.streamId ?? undefined}>
                  {report.inputStreamInfo.streamId ? report.inputStreamInfo.streamId.slice(0, 14) : 'N/D'}
                </span>
              </div>
              <div data-testid="physical-loopback-stream-mode" style={{ color: 'var(--case-ink-muted)' }}>
                Modalidad de captura:{' '}
                <strong style={{ color: 'var(--case-ink)' }}>
                  {report.streamAcquisitionMode === 'shared-engine-stream'
                    ? 'Reutilizado de AudioEngine (compartido)'
                    : 'Stream diagnóstico independiente'}
                </strong>
                {report.streamConsumerCountAtCapture !== undefined
                  ? ` · consumidores=${report.streamConsumerCountAtCapture}`
                  : ''}
                {report.streamReuseFallbackReason
                  ? ` · motivo fallback: ${report.streamReuseFallbackReason}`
                  : ''}
              </div>
              <div data-testid="physical-loopback-concurrent-streams" style={{ color: 'var(--case-ink-muted)' }}>
                Streams en pestaña: <strong>{report.concurrentStreams.totalObservableStreamsInTab}</strong>{' '}
                (AudioEngine en dispositivo: {report.concurrentStreams.engineStreamsForSelectedDeviceCount} · diagnóstico:{' '}
                {report.concurrentStreams.diagnosticStreamsOpen})
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Multi-Round Experiment Results (Modes A, B, C) */}
      {anyExperimentExists && (
        <div
          data-testid="physical-loopback-experiment-results"
          style={{ borderColor: 'var(--case-border-muted)' }}
          className="case-panel-soft p-2.5 border flex flex-col gap-2 font-mono text-[10px]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold uppercase text-[9.5px]">
              Resultados de Aislamiento de Variabilidad (Intervención 05)
            </span>
            <div className="flex flex-wrap items-center gap-1">
              {modeAReport && (
                <button
                  type="button"
                  data-testid="experiment-tab-mode-a"
                  onClick={() => setActiveExperimentTab('mode-a-stable')}
                  style={
                    activeExperimentTab === 'mode-a-stable'
                      ? { backgroundColor: 'var(--case-accent-2)', color: 'var(--case-accent-2-ink)' }
                      : undefined
                  }
                  className="case-drawn-btn px-1.5 py-0.5 text-[9.5px] font-bold cursor-pointer"
                >
                  Modo A ({modeAReport.status})
                </button>
              )}
              {modeBReport && (
                <button
                  type="button"
                  data-testid="experiment-tab-mode-b"
                  onClick={() => setActiveExperimentTab('mode-b-reopen-stream')}
                  style={
                    activeExperimentTab === 'mode-b-reopen-stream'
                      ? { backgroundColor: 'var(--case-accent-2)', color: 'var(--case-accent-2-ink)' }
                      : undefined
                  }
                  className="case-drawn-btn px-1.5 py-0.5 text-[9.5px] font-bold cursor-pointer"
                >
                  Modo B ({modeBReport.status})
                </button>
              )}
              {modeCReport && (
                <button
                  type="button"
                  data-testid="experiment-tab-mode-c"
                  onClick={() => setActiveExperimentTab('mode-c-rebuild-context')}
                  style={
                    activeExperimentTab === 'mode-c-rebuild-context'
                      ? { backgroundColor: 'var(--case-accent-2)', color: 'var(--case-accent-2-ink)' }
                      : undefined
                  }
                  className="case-drawn-btn px-1.5 py-0.5 text-[9.5px] font-bold cursor-pointer"
                >
                  Modo C ({modeCReport.status})
                </button>
              )}
            </div>
          </div>

          {displayedExperiment && (
            <div className="flex flex-col gap-2 tabular-nums">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold">{displayedExperiment.title}</span>
                <span
                  data-testid="experiment-status-label"
                  style={{
                    color:
                      displayedExperiment.status === 'COMPLETADO'
                        ? 'var(--case-ok)'
                        : displayedExperiment.status === 'COMPLETADO CON LIMITACIÓN'
                          ? 'var(--case-accent-2)'
                          : 'var(--case-danger)',
                  }}
                  className="font-bold"
                >
                  {displayedExperiment.status} ({displayedExperiment.validRounds}/{displayedExperiment.totalRounds} rondas válidas)
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="case-panel p-1.5">
                  <div style={{ color: 'var(--case-ink-muted)' }} className="text-[9px]">
                    PROMEDIO ENTRE RONDAS
                  </div>
                  <div data-testid="experiment-overall-avg-ms" className="font-bold">
                    {displayedExperiment.overallAverageMs !== null
                      ? `${displayedExperiment.overallAverageMs.toFixed(2)} ms`
                      : 'No disponible'}
                  </div>
                </div>
                <div className="case-panel p-1.5">
                  <div style={{ color: 'var(--case-ink-muted)' }} className="text-[9px]">
                    VARIACIÓN ENTRE RONDAS
                  </div>
                  <div data-testid="experiment-interround-spread-ms" className="font-bold">
                    {displayedExperiment.interRoundSpreadMs !== null
                      ? `${displayedExperiment.interRoundSpreadMs.toFixed(2)} ms (σ=${displayedExperiment.interRoundStdDevMs?.toFixed(2) ?? '0.00'})`
                      : 'No disponible'}
                  </div>
                </div>
                <div className="case-panel p-1.5">
                  <div style={{ color: 'var(--case-ink-muted)' }} className="text-[9px]">
                    INSTANCIAS INVARIANTES
                  </div>
                  <div className="font-bold">
                    Ctx: {displayedExperiment.sameAudioContextAcrossRounds ? 'Mismo' : 'Reconstruido'} · Stream:{' '}
                    {displayedExperiment.sameStreamAcrossRounds ? 'Mismo' : 'Reabierto'}
                  </div>
                </div>
                <div className="case-panel p-1.5">
                  <div style={{ color: 'var(--case-ink-muted)' }} className="text-[9px]">
                    STREAMS CONCURRENTES
                  </div>
                  <div className="font-bold">
                    Obs: {displayedExperiment.concurrentStreams.totalObservableStreamsInTab} (Motor:{' '}
                    {displayedExperiment.concurrentStreams.engineStreamsForSelectedDeviceCount})
                  </div>
                </div>
              </div>

              {displayedExperiment.rounds.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-[9.5px]">
                    <thead>
                      <tr
                        style={{ borderColor: 'var(--case-border-muted)', color: 'var(--case-ink-muted)' }}
                        className="border-b"
                      >
                        <th className="py-1 pr-2">Ronda</th>
                        <th className="py-1 pr-2">AudioContext ID</th>
                        <th className="py-1 pr-2">Stream ID</th>
                        <th className="py-1 pr-2">Perfil / Hint</th>
                        <th className="py-1 pr-2">Hz Ctx / Track</th>
                        <th className="py-1 pr-2">Estabilización</th>
                        <th className="py-1 pr-2">RTL Prom.</th>
                        <th className="py-1">Tomas</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--case-border-muted)]">
                      {displayedExperiment.rounds.map((r) => (
                        <tr key={r.roundIndex}>
                          <td className="py-1 pr-2 font-bold">#{r.roundIndex}</td>
                          <td className="py-1 pr-2">{r.audioContextLogicalId}</td>
                          <td className="py-1 pr-2">{r.streamId ?? 'N/D'}</td>
                          <td className="py-1 pr-2">
                            {r.report.performanceProfile} ({r.report.appliedLatencyHint ?? 'N/D'})
                          </td>
                          <td className="py-1 pr-2">
                            {r.sampleRate} / {r.report.apiEstimate.reportedInputSampleRate ?? 'N/D'}
                          </td>
                          <td className="py-1 pr-2">
                            {r.report.stabilization.requestedMs} ms ({r.report.stabilization.discardedSamples} smp)
                          </td>
                          <td className="py-1 pr-2 font-bold">
                            {r.report.measurement?.averageRoundTripMs !== null &&
                            r.report.measurement?.averageRoundTripMs !== undefined
                              ? `${r.report.measurement.averageRoundTripMs.toFixed(2)} ms`
                              : 'Inválida'}
                          </td>
                          <td className="py-1">
                            {r.report.measurement
                              ? `${r.report.measurement.validTrials}/${r.report.measurement.requestedTrials}`
                              : '0/5'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {displayedExperiment.limitationDetected && displayedExperiment.limitationReason && (
                <div
                  data-testid="experiment-limitation-box"
                  style={{ borderColor: 'var(--case-accent-2)' }}
                  className="case-panel p-2 border flex flex-col gap-1"
                >
                  <div className="font-bold">
                    Limitación técnica registrada: {displayedExperiment.limitationReason}
                  </div>
                  {displayedExperiment.alternativeMethodProposal && (
                    <div style={{ color: 'var(--case-ink-muted)' }}>
                      {displayedExperiment.alternativeMethodProposal}
                    </div>
                  )}
                </div>
              )}

              {displayedExperiment.error && (
                <div style={{ color: 'var(--case-danger)' }} className="font-bold">
                  {displayedExperiment.error}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Comparative Block D: BALANCED vs LOW LATENCY on Principal AudioContext + Complete JSON Export */}
      <div
        data-testid="physical-loopback-comparison-table"
        style={{ borderColor: 'var(--case-border-muted)' }}
        className="case-panel-soft p-2.5 border flex flex-col gap-2 font-mono text-[10px]"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-bold uppercase text-[9.5px]">
            D. Comparación Física BALANCED vs LOW LATENCY (AudioContext Principal)
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <span
              style={{
                color:
                  comparisonEvaluation.state === 'valid'
                    ? 'var(--case-ok)'
                    : comparisonEvaluation.state === 'invalid'
                      ? 'var(--case-danger)'
                      : 'var(--case-ink-muted)',
              }}
              data-testid="physical-loopback-comparison-status"
              className="font-bold text-[9.5px]"
            >
              {comparisonEvaluation.state === 'valid'
                ? 'COMPARACIÓN VÁLIDA'
                : comparisonEvaluation.state === 'invalid'
                  ? 'COMPARACIÓN INVÁLIDA'
                  : comparisonEvaluation.state === 'partial'
                    ? 'PARCIAL'
                    : 'SIN MEDIR'}
            </span>
            <button
              type="button"
              data-testid="physical-loopback-export-json-btn"
              disabled={!hasAnyDataToExport}
              onClick={handleDownloadExportJson}
              className="case-drawn-btn px-2 py-0.5 text-[9.5px] font-mono font-bold cursor-pointer disabled:opacity-50"
            >
              Exportar JSON
            </button>
            <button
              type="button"
              data-testid="physical-loopback-copy-json-btn"
              disabled={!hasAnyDataToExport}
              onClick={() => void handleCopyExportJson()}
              className="case-drawn-btn px-2 py-0.5 text-[9.5px] font-mono font-bold cursor-pointer disabled:opacity-50"
            >
              Copiar JSON
            </button>
          </div>
        </div>

        {exportStatusNote && (
          <div
            data-testid="physical-loopback-export-note"
            style={{ color: 'var(--case-ok)' }}
            className="text-[9.5px] font-bold"
          >
            {exportStatusNote}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[10px] tabular-nums">
            <thead>
              <tr
                style={{ borderColor: 'var(--case-border-muted)', color: 'var(--case-ink-muted)' }}
                className="border-b"
              >
                <th className="py-1 pr-3">Parámetro</th>
                <th className="py-1 pr-3">BALANCED</th>
                <th className="py-1">LOW LATENCY</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--case-border-muted)]">
              <tr>
                <td className="py-1 pr-3 font-semibold">AudioContext</td>
                <td data-testid="compare-balanced-context" className="py-1 pr-3">
                  {balancedReport
                    ? `Principal (${balancedReport.audioContextLogicalId})`
                    : 'Sin medir'}
                </td>
                <td data-testid="compare-lowlatency-context" className="py-1">
                  {lowLatencyReport
                    ? `Principal (${lowLatencyReport.audioContextLogicalId})`
                    : 'Sin medir'}
                </td>
              </tr>
              <tr>
                <td className="py-1 pr-3 font-semibold">latencyHint aplicado (reg.)</td>
                <td data-testid="compare-balanced-hint" className="py-1 pr-3">
                  {balancedReport ? (balancedReport.appliedLatencyHint ?? 'Sin dato') : 'Sin medir'}
                </td>
                <td data-testid="compare-lowlatency-hint" className="py-1">
                  {lowLatencyReport ? (lowLatencyReport.appliedLatencyHint ?? 'Sin dato') : 'Sin medir'}
                </td>
              </tr>
              <tr>
                <td className="py-1 pr-3 font-semibold">Frecuencia AudioContext</td>
                <td data-testid="compare-balanced-rate" className="py-1 pr-3">
                  {balancedReport && balancedReport.sampleRate > 0
                    ? `${balancedReport.sampleRate} Hz`
                    : 'Sin medir'}
                </td>
                <td data-testid="compare-lowlatency-rate" className="py-1">
                  {lowLatencyReport && lowLatencyReport.sampleRate > 0
                    ? `${lowLatencyReport.sampleRate} Hz`
                    : 'Sin medir'}
                </td>
              </tr>
              <tr>
                <td className="py-1 pr-3 font-semibold">Frecuencia captura (track API)</td>
                <td data-testid="compare-balanced-capture-rate" className="py-1 pr-3">
                  {balancedReport
                    ? balancedReport.apiEstimate.reportedInputSampleRate !== null
                      ? `${balancedReport.apiEstimate.reportedInputSampleRate} Hz${balancedReport.apiEstimate.sampleRateMismatch ? ' (DESAJUSTE)' : ''}`
                      : 'No disponible'
                    : 'Sin medir'}
                </td>
                <td data-testid="compare-lowlatency-capture-rate" className="py-1">
                  {lowLatencyReport
                    ? lowLatencyReport.apiEstimate.reportedInputSampleRate !== null
                      ? `${lowLatencyReport.apiEstimate.reportedInputSampleRate} Hz${lowLatencyReport.apiEstimate.sampleRateMismatch ? ' (DESAJUSTE)' : ''}`
                      : 'No disponible'
                    : 'Sin medir'}
                </td>
              </tr>
              <tr>
                <td className="py-1 pr-3 font-semibold">baseLatency (API)</td>
                <td data-testid="compare-balanced-baselatency" className="py-1 pr-3">
                  {formatMsOrStatus(balancedReport?.apiEstimate.baseLatencyMs, Boolean(balancedReport))}
                </td>
                <td data-testid="compare-lowlatency-baselatency" className="py-1">
                  {formatMsOrStatus(
                    lowLatencyReport?.apiEstimate.baseLatencyMs,
                    Boolean(lowLatencyReport)
                  )}
                </td>
              </tr>
              <tr>
                <td className="py-1 pr-3 font-semibold">outputLatency (API)</td>
                <td data-testid="compare-balanced-outputlatency" className="py-1 pr-3">
                  {balancedReport
                    ? balancedReport.apiEstimate.outputLatencyMs !== null
                      ? `${balancedReport.apiEstimate.outputLatencyMs.toFixed(2)} ms (${balancedReport.apiEstimate.outputLatencySource})`
                      : 'No disponible'
                    : 'Sin medir'}
                </td>
                <td data-testid="compare-lowlatency-outputlatency" className="py-1">
                  {lowLatencyReport
                    ? lowLatencyReport.apiEstimate.outputLatencyMs !== null
                      ? `${lowLatencyReport.apiEstimate.outputLatencyMs.toFixed(2)} ms (${lowLatencyReport.apiEstimate.outputLatencySource})`
                      : 'No disponible'
                    : 'Sin medir'}
                </td>
              </tr>
              <tr>
                <td className="py-1 pr-3 font-semibold">captureLatency (track API)</td>
                <td data-testid="compare-balanced-capturelatency" className="py-1 pr-3">
                  {formatMsOrStatus(
                    balancedReport?.apiEstimate.captureLatencyMs,
                    Boolean(balancedReport)
                  )}
                </td>
                <td data-testid="compare-lowlatency-capturelatency" className="py-1">
                  {formatMsOrStatus(
                    lowLatencyReport?.apiEstimate.captureLatencyMs,
                    Boolean(lowLatencyReport)
                  )}
                </td>
              </tr>
              <tr>
                <td className="py-1 pr-3 font-semibold">RTL física (medida)</td>
                <td data-testid="compare-balanced-rtl" className="py-1 pr-3 font-bold">
                  {balancedReport?.measurement?.valid &&
                  balancedReport.measurement.averageRoundTripMs !== null
                    ? `${balancedReport.measurement.averageRoundTripMs.toFixed(2)} ms`
                    : balancedReport
                      ? 'Inválida'
                      : 'Sin medir'}
                </td>
                <td data-testid="compare-lowlatency-rtl" className="py-1 font-bold">
                  {lowLatencyReport?.measurement?.valid &&
                  lowLatencyReport.measurement.averageRoundTripMs !== null
                    ? `${lowLatencyReport.measurement.averageRoundTripMs.toFixed(2)} ms`
                    : lowLatencyReport
                      ? 'Inválida'
                      : 'Sin medir'}
                </td>
              </tr>
              <tr>
                <td className="py-1 pr-3 font-semibold">Variabilidad intra-sesión</td>
                <td data-testid="compare-balanced-variability" className="py-1 pr-3">
                  {balancedReport?.measurement?.valid &&
                  balancedReport.measurement.variabilitySpreadMs !== null
                    ? `${balancedReport.measurement.variabilitySpreadMs.toFixed(2)} ms`
                    : balancedReport
                      ? 'Inválida'
                      : 'Sin medir'}
                </td>
                <td data-testid="compare-lowlatency-variability" className="py-1">
                  {lowLatencyReport?.measurement?.valid &&
                  lowLatencyReport.measurement.variabilitySpreadMs !== null
                    ? `${lowLatencyReport.measurement.variabilitySpreadMs.toFixed(2)} ms`
                    : lowLatencyReport
                      ? 'Inválida'
                      : 'Sin medir'}
                </td>
              </tr>
              <tr>
                <td className="py-1 pr-3 font-semibold">Estabilización</td>
                <td data-testid="compare-balanced-stabilization" className="py-1 pr-3">
                  {balancedReport
                    ? `${balancedReport.stabilization.requestedMs} ms (${balancedReport.stabilization.discardedSamples} smp · ${balancedReport.stabilization.confirmed ? 'OK' : 'NO CONF.'})`
                    : 'Sin medir'}
                </td>
                <td data-testid="compare-lowlatency-stabilization" className="py-1">
                  {lowLatencyReport
                    ? `${lowLatencyReport.stabilization.requestedMs} ms (${lowLatencyReport.stabilization.discardedSamples} smp · ${lowLatencyReport.stabilization.confirmed ? 'OK' : 'NO CONF.'})`
                    : 'Sin medir'}
                </td>
              </tr>
              <tr>
                <td className="py-1 pr-3 font-semibold">Streams activos (pestaña)</td>
                <td data-testid="compare-balanced-streams" className="py-1 pr-3">
                  {balancedReport
                    ? `${balancedReport.concurrentStreams.totalObservableStreamsInTab} (Motor: ${balancedReport.concurrentStreams.engineStreamsForSelectedDeviceCount})`
                    : 'Sin medir'}
                </td>
                <td data-testid="compare-lowlatency-streams" className="py-1">
                  {lowLatencyReport
                    ? `${lowLatencyReport.concurrentStreams.totalObservableStreamsInTab} (Motor: ${lowLatencyReport.concurrentStreams.engineStreamsForSelectedDeviceCount})`
                    : 'Sin medir'}
                </td>
              </tr>
              <tr>
                <td className="py-1 pr-3 font-semibold">Advertencias</td>
                <td data-testid="compare-balanced-warnings" className="py-1 pr-3">
                  {balancedReport
                    ? balancedReport.warnings.length > 0
                      ? balancedReport.warnings.join(' | ')
                      : 'Ninguna'
                    : 'Sin medir'}
                </td>
                <td data-testid="compare-lowlatency-warnings" className="py-1">
                  {lowLatencyReport
                    ? lowLatencyReport.warnings.length > 0
                      ? lowLatencyReport.warnings.join(' | ')
                      : 'Ninguna'
                    : 'Sin medir'}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {identicalBaseLatencyObserved && (
          <div
            data-testid="compare-identical-baselatency-note"
            style={{ borderColor: 'var(--case-accent-2)', color: 'var(--case-ink)' }}
            className="case-panel p-1.5 border text-[9.5px]"
          >
            <strong>Observación API:</strong> <code>AudioContext.baseLatency</code> resultó idéntica en BALANCED y LOW LATENCY (
            {balancedReport?.apiEstimate.baseLatencyMs?.toFixed(2)} ms). Esto no concluye automáticamente que toda la ruta tenga idéntica latencia ni demuestra reducción o ausencia de buffering en todas las etapas.
          </div>
        )}

        <div style={{ color: 'var(--case-ink-muted)' }} className="text-[9.5px]">
          {comparisonEvaluation.message}
        </div>
      </div>

      {/* Automatic Hardware & Audio Stability Validation Report (Intervención 07) */}
      {selectedValidationReport && (() => {
        const vr = selectedValidationReport;
        const verdictStyle = getVerdictBadgeStyle(vr.conclusion.overallStatus);
        const allRounds = [
          ...(vr.reuseTest?.rounds ?? []),
          ...(vr.postTest.summary?.rounds ?? []),
        ];
        const comp = vr.postTest.comparisonVsA;
        return (
          <div
            data-testid="auto-validator-report"
            style={{ borderColor: verdictStyle.border }}
            className="case-panel-soft p-2.5 border flex flex-col gap-2.5 font-mono text-[10px] tabular-nums"
          >
            {/* Header + History Selector + Export Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold uppercase text-[10px]">
                  INFORME DE VALIDACIÓN AUTOMÁTICA DE HARDWARE (PreSonus AudioBox GO)
                </span>
                <span
                  data-testid="auto-validator-verdict-badge"
                  style={{
                    backgroundColor: verdictStyle.bg,
                    color: verdictStyle.ink,
                    borderColor: verdictStyle.border,
                  }}
                  className="px-2 py-0.5 text-[9.5px] font-bold rounded-[2px] border"
                >
                  {vr.conclusion.overallStatus} ({vr.executionStatus})
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  data-testid="auto-validator-export-json-btn"
                  onClick={handleDownloadValidationJson}
                  className="case-drawn-btn px-2 py-0.5 text-[9.5px] font-bold cursor-pointer"
                >
                  Exportar JSON Completo
                </button>
                <button
                  type="button"
                  data-testid="auto-validator-copy-json-btn"
                  onClick={() => void handleCopyValidationJson()}
                  className="case-drawn-btn px-2 py-0.5 text-[9.5px] font-bold cursor-pointer"
                >
                  Copiar JSON
                </button>
                <button
                  type="button"
                  data-testid="auto-validator-copy-summary-btn"
                  onClick={() => void handleCopyValidationSummary()}
                  className="case-drawn-btn px-2 py-0.5 text-[9.5px] font-bold cursor-pointer"
                >
                  Copiar Resumen
                </button>
              </div>
            </div>

            {validationHistory.length > 1 && (
              <div
                data-testid="auto-validator-history-bar"
                className="flex flex-wrap items-center gap-1.5 text-[9.5px]"
              >
                <span style={{ color: 'var(--case-ink-muted)' }}>
                  Historial ({validationHistory.length} ejecuciones):
                </span>
                {validationHistory.map((item, idx) => {
                  const selected = item.runId === vr.runId;
                  return (
                    <button
                      key={item.runId}
                      type="button"
                      data-testid={`auto-validator-history-item-${idx}`}
                      onClick={() => setSelectedValidationRunId(item.runId)}
                      style={
                        selected
                          ? { backgroundColor: 'var(--case-accent-2)', color: 'var(--case-accent-2-ink)' }
                          : undefined
                      }
                      className="case-drawn-btn px-1.5 py-0.5 cursor-pointer"
                    >
                      #{validationHistory.length - idx} · {item.conclusion.overallStatus} ({item.startedAtIso.slice(11, 19)})
                    </button>
                  );
                })}
              </div>
            )}

            {validationExportNote && (
              <div data-testid="auto-validator-export-note" style={{ color: 'var(--case-ok)' }} className="font-bold">
                {validationExportNote}
              </div>
            )}

            {vr.errors.length > 0 && (
              <div
                data-testid="auto-validator-errors-box"
                style={{ borderColor: 'var(--case-danger)', color: 'var(--case-danger)' }}
                className="case-panel p-2 border font-bold"
              >
                {vr.errors.join(' | ')}
              </div>
            )}

            {/* A. Estado Inicial y Calibración */}
            <div className="case-panel p-2 border border-[var(--case-border-muted)] flex flex-col gap-1.5">
              <div className="font-bold uppercase text-[9.5px]">
                A. Estado Inicial, Preparación ({vr.preparation.checks.filter((c) => c.passed).length}/{vr.preparation.checks.length}) y Calibración Segura
              </div>
              <div style={{ color: 'var(--case-ink-muted)' }}>
                AudioContext: <strong style={{ color: 'var(--case-ink)' }}>{vr.initialState.audioContextLogicalId}</strong> ({vr.initialState.audioContextState}) · Backend: <strong>{vr.initialState.audioBackend}</strong> · Hw/Sesión: <strong>{vr.initialState.deviceSampleRate}/{vr.initialState.projectSampleRate} Hz</strong> · Perfil: <strong>{vr.initialState.performanceProfile}</strong> (hint aplicado: <strong>{vr.initialState.appliedLatencyHint ?? 'null'}</strong>)
              </div>
              <div style={{ color: 'var(--case-ink-muted)' }}>
                Dispositivos: <strong>{vr.initialState.inputDeviceLabel}</strong> → <strong>{vr.initialState.outputDeviceLabel}</strong> · Stream: <strong>{vr.acquisitionModeUsed}</strong> ({vr.initialState.initialStreamId ?? 'N/D'}) · Nivel calibrado: <strong>{vr.calibration ? `${vr.calibration.initialProbeGain} → ${vr.calibration.calibratedGain}` : 'N/D'}</strong>
              </div>
              {vr.preparation.checks.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-1 text-[9px]">
                  {vr.preparation.checks.map((chk) => (
                    <div
                      key={chk.id}
                      style={{
                        borderColor: chk.passed ? 'var(--case-border-muted)' : 'var(--case-danger)',
                        color: chk.passed ? 'var(--case-ink-muted)' : 'var(--case-danger)',
                      }}
                      className="px-1.5 py-0.5 border rounded-[2px] truncate"
                      title={chk.detail}
                    >
                      [{chk.passed ? 'OK' : 'FAIL'}] {chk.label}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Comparative Rounds Table (A1-A3 vs C1-C3) */}
            {allRounds.length > 0 && (
              <div className="case-panel p-2 border border-[var(--case-border-muted)] flex flex-col gap-1.5">
                <div className="font-bold uppercase text-[9.5px]">
                  B & D. Tabla Comparativa de Rondas (Prueba A vs Prueba C)
                </div>
                <div className="overflow-x-auto">
                  <table data-testid="auto-validator-rounds-table" className="w-full text-left border-collapse text-[9.5px]">
                    <thead>
                      <tr style={{ borderColor: 'var(--case-border-muted)', color: 'var(--case-ink-muted)' }} className="border-b">
                        <th className="py-1 pr-2">Ronda</th>
                        <th className="py-1 pr-2">AudioContext ID</th>
                        <th className="py-1 pr-2">Stream ID</th>
                        <th className="py-1 pr-2">Modo / Cons.</th>
                        <th className="py-1 pr-2">Perfil / Hint</th>
                        <th className="py-1 pr-2">RTL Prom.</th>
                        <th className="py-1 pr-2">Variabilidad</th>
                        <th className="py-1">Tomas</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--case-border-muted)]">
                      {allRounds.map((r) => (
                        <tr key={`${r.phase}-${r.roundCode}`}>
                          <td className="py-1 pr-2 font-bold">{r.roundCode}</td>
                          <td className="py-1 pr-2">{r.audioContextLogicalId}</td>
                          <td className="py-1 pr-2">{r.streamId ?? 'N/D'}</td>
                          <td className="py-1 pr-2">
                            {r.streamAcquisitionMode === 'shared-engine-stream' ? 'Compartido' : 'Indep.'} ({r.streamConsumerCountAtCapture ?? '—'})
                          </td>
                          <td className="py-1 pr-2">
                            {r.report.performanceProfile} ({r.report.appliedLatencyHint ?? 'N/D'})
                          </td>
                          <td className="py-1 pr-2 font-bold">
                            {r.report.measurement?.averageRoundTripMs !== null &&
                            r.report.measurement?.averageRoundTripMs !== undefined
                              ? `${r.report.measurement.averageRoundTripMs.toFixed(2)} ms`
                              : 'Inválida'}
                          </td>
                          <td className="py-1 pr-2">
                            {r.report.measurement?.variabilitySpreadMs !== null &&
                            r.report.measurement?.variabilitySpreadMs !== undefined
                              ? `${r.report.measurement.variabilitySpreadMs.toFixed(2)} ms`
                              : '—'}
                          </td>
                          <td className="py-1">
                            {r.report.measurement
                              ? `${r.report.measurement.validTrials}/${r.report.measurement.requestedTrials}`
                              : '0'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {comp && (
                  <div data-testid="auto-validator-ac-comparison" style={{ color: 'var(--case-ink)' }} className="pt-1 border-t border-[var(--case-border-muted)]">
                    <strong>Comparación A vs C:</strong> {comp.comparisonNote}
                  </div>
                )}
              </div>
            )}

            {/* C. Prueba B Persistence */}
            {vr.persistenceTest && (
              <div className="case-panel p-2 border border-[var(--case-border-muted)] flex flex-col gap-1">
                <div className="font-bold uppercase text-[9.5px]">
                  C. Prueba B — Cambio de Perfil sin Reconstrucción Indebida ({vr.persistenceTest.passed ? 'OK' : 'FALLO'})
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-[9.5px]">
                    <thead>
                      <tr style={{ borderColor: 'var(--case-border-muted)', color: 'var(--case-ink-muted)' }} className="border-b">
                        <th className="py-1 pr-2">Transición</th>
                        <th className="py-1 pr-2">Ctx antes→después</th>
                        <th className="py-1 pr-2">Rebuild</th>
                        <th className="py-1 pr-2">Hint aplicado</th>
                        <th className="py-1 pr-2">Reinit pendiente</th>
                        <th className="py-1">Nuevos streams</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--case-border-muted)]">
                      {vr.persistenceTest.transitions.map((t) => (
                        <tr key={t.stepIndex}>
                          <td className="py-1 pr-2 font-bold">{t.actionLabel}</td>
                          <td className="py-1 pr-2">{t.audioContextIdBefore} → {t.audioContextIdAfter}</td>
                          <td className="py-1 pr-2" style={{ color: t.reconstructTriggered ? 'var(--case-danger)' : 'var(--case-ok)' }}>
                            {t.reconstructTriggered ? 'SÍ (ERROR)' : 'NO'}
                          </td>
                          <td className="py-1 pr-2">{t.appliedLatencyHintAfter ?? 'null'}</td>
                          <td className="py-1 pr-2">{String(t.requiresControlledReinitActual)}</td>
                          <td className="py-1" style={{ color: t.newStreamCreated ? 'var(--case-danger)' : 'var(--case-ok)' }}>
                            {t.newStreamCreated ? 'SÍ (ERROR)' : '0'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* E. Integridad Posterior */}
            {vr.integrity && (
              <div className="case-panel p-2 border border-[var(--case-border-muted)] flex flex-col gap-1">
                <div className="font-bold uppercase text-[9.5px]">
                  E. Validación de Integridad Posterior ({vr.integrity.checks.filter((c) => c.passed).length}/{vr.integrity.checks.length} · Consumidores residuales tester={vr.integrity.testerConsumersRemaining})
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-1 text-[9px]">
                  {vr.integrity.checks.map((chk) => (
                    <div
                      key={chk.id}
                      style={{
                        borderColor: chk.passed ? 'var(--case-border-muted)' : 'var(--case-danger)',
                        color: chk.passed ? 'var(--case-ink)' : 'var(--case-danger)',
                      }}
                      className="px-1.5 py-0.5 border rounded-[2px]"
                      title={chk.detail}
                    >
                      <strong>[{chk.passed ? 'OK' : 'FAIL'}]</strong> {chk.label}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* F. Conclusión Final por Requisito */}
            <div className="case-panel p-2 border border-[var(--case-border-muted)] flex flex-col gap-1.5">
              <div className="font-bold uppercase text-[9.5px]">
                F. Conclusión Final Automática
              </div>
              <p style={{ color: 'var(--case-ink)' }}>
                {vr.conclusion.honestInterpretation}
              </p>
              <div className="flex flex-col gap-1 text-[9.5px]">
                {vr.conclusion.requirements.map((req) => {
                  const st = getVerdictBadgeStyle(req.verdict);
                  return (
                    <div
                      key={req.id}
                      className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--case-border-muted)] pb-0.5"
                    >
                      <span className="font-bold">{req.label}</span>
                      <div className="flex items-center gap-2">
                        <span style={{ color: 'var(--case-ink-muted)' }}>{req.evidence}</span>
                        <span
                          style={{ backgroundColor: st.bg, color: st.ink }}
                          className="px-1.5 py-0.5 text-[8.5px] font-bold rounded-[2px] shrink-0"
                        >
                          {req.verdict}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })()}

      {[
        aaIsolatedReport
          ? {
              key: 'aa-exp' as const,
              prefix: 'test-aa-exp',
              label: 'Control A/A Experimental',
              report: aaIsolatedReport,
              exportNote: aaIsolatedExportNote,
              showTrials: showAaIsolatedTrials,
              onToggleTrials: () => setShowAaIsolatedTrials((prev) => !prev),
              onDownloadJson: handleDownloadAaIsolatedJson,
              onCopySummary: () => void handleCopyAaIsolatedSummary(),
            }
          : null,
        aaReport
          ? {
              key: 'aa' as const,
              prefix: 'test-aa',
              label: 'Control A/A',
              report: aaReport,
              exportNote: aaExportNote,
              showTrials: showAaTrials,
              onToggleTrials: () => setShowAaTrials((prev) => !prev),
              onDownloadJson: handleDownloadAaJson,
              onCopySummary: () => void handleCopyAaSummary(),
            }
          : null,
        testGReport
          ? {
              key: 'g' as const,
              prefix: 'test-g',
              label: 'Prueba G',
              report: testGReport,
              exportNote: testGExportNote,
              showTrials: showTestGTrials,
              onToggleTrials: () => setShowTestGTrials((prev) => !prev),
              onDownloadJson: handleDownloadTestGJson,
              onCopySummary: () => void handleCopyTestGSummary(),
            }
          : null,
      ]
        .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
        .map((entry) => {
          const gr = entry.report;
          const prefix = entry.prefix;
          const isIsolatedExpMode = gr.experimentMode === 'aa-rebuild-control-isolated';
          const isAaMode = gr.experimentMode === 'aa-rebuild-control' || isIsolatedExpMode;
          const gStyle = getTestGVerdictStyle(gr.verdict);
          const bStats = gr.profileStats.balanced;
          const lStats = gr.profileStats.lowLatency;
          const vDec = gr.varianceDecomposition;
          const fmt = (v: number | null | undefined, d = 2) =>
            typeof v === 'number' && Number.isFinite(v) ? `${v.toFixed(d)} ms` : 'N/D';
          const fmtSigned = (v: number | null | undefined, d = 2) =>
            typeof v === 'number' && Number.isFinite(v)
              ? `${v >= 0 ? '+' : ''}${v.toFixed(d)} ms`
              : 'N/D';
          return (
            <div
              key={entry.key}
              data-testid={`${prefix}-report-section`}
              style={{ borderColor: gStyle.border }}
              className="case-panel-soft p-2.5 border flex flex-col gap-2.5 font-mono text-[10px] tabular-nums"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold uppercase text-[10px]">
                    {gr.title}
                  </span>
                  <span
                    data-testid={`${prefix}-verdict-badge`}
                    style={{
                      backgroundColor: gStyle.bg,
                      color: gStyle.ink,
                      borderColor: gStyle.border,
                    }}
                    className="px-2 py-0.5 text-[9.5px] font-bold rounded-[2px] border"
                  >
                    {gr.verdict}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    data-testid={`${prefix}-export-json-btn`}
                    onClick={entry.onDownloadJson}
                    className="case-drawn-btn px-2 py-0.5 text-[9.5px] font-bold cursor-pointer"
                  >
                    {isIsolatedExpMode
                      ? 'Exportar JSON A/A Exp'
                      : isAaMode
                        ? 'Exportar JSON A/A'
                        : 'Exportar JSON G'}
                  </button>
                  <button
                    type="button"
                    data-testid={`${prefix}-copy-summary-btn`}
                    onClick={entry.onCopySummary}
                    className="case-drawn-btn px-2 py-0.5 text-[9.5px] font-bold cursor-pointer"
                  >
                    {isIsolatedExpMode
                      ? 'Copiar Resumen A/A Exp'
                      : isAaMode
                        ? 'Copiar Resumen A/A'
                        : 'Copiar Resumen G'}
                  </button>
                </div>
              </div>

              {entry.exportNote && (
                <div style={{ color: 'var(--case-ok)' }} className="font-bold">
                  {entry.exportNote}
                </div>
              )}

              <div className="case-panel p-2 border border-[var(--case-border-muted)] flex flex-col gap-1">
                <div data-testid={`${prefix}-headline`} className="font-bold">
                  {gr.conclusionHeadline}
                </div>
                <div style={{ color: 'var(--case-ink-muted)' }}>{gr.conclusionDetail}</div>
                <div style={{ color: 'var(--case-ink-muted)' }}>
                  Hardware: <strong>{gr.hardwareContext.inputDeviceLabel}</strong> →{' '}
                  <strong>{gr.hardwareContext.outputDeviceLabel}</strong> @{' '}
                  <strong>{gr.hardwareContext.sampleRateHz} Hz</strong> ({gr.hardwareContext.audioBackend}) ·
                  Reconstrucciones: <strong>{gr.hardwareContext.totalRebuildsExecuted}</strong> ·
                  Perfil inicial/restaurado: <strong>{gr.hardwareContext.initialProfile}</strong> →{' '}
                  <strong>{gr.hardwareContext.restoredProfile}</strong> ·
                  Stream compartido: <strong>{gr.hardwareContext.sharedStreamId ?? 'N/D'}</strong> (preservado=
                  <strong>{String(gr.hardwareContext.sharedStreamPreservedAcrossAllRebuilds)}</strong> ·
                  streams extra=<strong>{gr.hardwareContext.extraStreamsOpenedDuringTest}</strong>) ·
                  Ganancia fija: <strong>{gr.hardwareContext.calibratedGain?.toFixed(3) ?? 'N/D'}</strong>
                </div>
                <div data-testid={`${prefix}-contexts-audit-summary`} style={{ color: 'var(--case-ink-muted)' }}>
                  AudioContexts: <strong>{gr.hardwareContext.distinctAudioContextIds.length > 0 ? gr.hardwareContext.distinctAudioContextIds.join(' → ') : gr.hardwareContext.initialAudioContextLogicalId}</strong> ·
                  Capturas válidas/descartadas total: <strong>{gr.trials.filter((t) => t.valid).length} válidas</strong> / <strong>{gr.trials.filter((t) => !t.valid).length} descartadas</strong>
                </div>
              </div>

              {gr.aaControlAnalysis && (
                <div
                  data-testid={`${prefix}-aa-summary`}
                  className="case-panel p-2 border border-[var(--case-border-muted)] flex flex-col gap-1 text-[9.5px]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold uppercase text-[9.5px]">
                      {isIsolatedExpMode
                        ? `Resumen Control A/A Experimental — Sin nodo Engine (${gr.aaControlAnalysis.sequenceLabel})`
                        : `Resumen Control A/A (${gr.aaControlAnalysis.sequenceLabel})`}
                    </span>
                    {!isIsolatedExpMode && isAaMode && aaHistory.length > 1 && (
                      <div
                        data-testid="aa-history-selector"
                        className="flex flex-wrap items-center gap-1 text-[8.5px]"
                      >
                        <span style={{ color: 'var(--case-ink-muted)' }}>Historial ({aaHistory.length}):</span>
                        {aaHistory.map((histRun, hIdx) => {
                          const isSelected = (selectedAaRunId ?? aaReport?.runId) === histRun.runId;
                          return (
                            <button
                              key={histRun.runId}
                              type="button"
                              onClick={() => {
                                setSelectedAaRunId(histRun.runId);
                                setAaReport(histRun);
                              }}
                              style={{
                                borderColor: isSelected ? 'var(--case-accent-2)' : 'var(--case-border-muted)',
                              }}
                              className="px-1.5 py-0.5 border rounded-[2px] cursor-pointer"
                            >
                              #{aaHistory.length - hIdx} ({histRun.verdict})
                            </button>
                          );
                        })}
                      </div>
                    )}
                    {isIsolatedExpMode && aaIsolatedHistory.length > 1 && (
                      <div
                        data-testid="aa-exp-history-selector"
                        className="flex flex-wrap items-center gap-1 text-[8.5px]"
                      >
                        <span style={{ color: 'var(--case-ink-muted)' }}>
                          Historial Exp ({aaIsolatedHistory.length}):
                        </span>
                        {aaIsolatedHistory.map((histRun, hIdx) => {
                          const isSelected =
                            (selectedAaIsolatedRunId ?? aaIsolatedReport?.runId) === histRun.runId;
                          return (
                            <button
                              key={histRun.runId}
                              type="button"
                              onClick={() => {
                                setSelectedAaIsolatedRunId(histRun.runId);
                                setAaIsolatedReport(histRun);
                              }}
                              style={{
                                borderColor: isSelected ? 'var(--case-accent-2)' : 'var(--case-border-muted)',
                              }}
                              className="px-1.5 py-0.5 border rounded-[2px] cursor-pointer"
                            >
                              #{aaIsolatedHistory.length - hIdx} ({histRun.verdict})
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                  <div style={{ color: 'var(--case-ink-muted)' }}>
                    Bloques completados: <strong>{gr.aaControlAnalysis.completedBlocks}/{gr.aaControlAnalysis.blockCount}</strong> ·
                    Unidades estadísticas independientes (contextos): <strong>{gr.aaControlAnalysis.independentStatisticalUnitsCount ?? gr.aaControlAnalysis.distinctContextCount}</strong> ·
                    Capturas válidas: <strong>{gr.aaControlAnalysis.totalValidCaptures ?? gr.trials.filter((t) => t.valid).length}</strong> ·
                    Stream preservado: <strong>{String(gr.aaControlAnalysis.sharedStreamPreserved)}</strong> ·
                    Espera pre-bloque simétrica: <strong>{gr.aaControlAnalysis.symmetricPreBlockWaitRequestedMs ?? 'N/D'} ms ({gr.aaControlAnalysis.symmetricPreBlockWaitVerified ? 'verificada' : 'revisar'})</strong>
                  </div>
                  <div style={{ color: 'var(--case-ink-muted)' }}>
                    <strong>RTL física medida:</strong> Prom/Mediana=<strong>{fmt(gr.aaControlAnalysis.overallMeanMs)}</strong> / <strong>{fmt(gr.aaControlAnalysis.overallMedianMs)}</strong> ·
                    Rango entre reconstrucciones=<strong>{fmt(gr.aaControlAnalysis.betweenRebuildRangeMs, 6)}</strong> (umbral ≤ {gr.aaControlAnalysis.stableRebuildsThresholdMs.toFixed(2)} ms) ·
                    Intra-bloque máx=<strong>{fmt(gr.aaControlAnalysis.maxWithinBlockRangeMs ?? vDec.withinCycleVariability.maxWithinBlockRangeMs, 6)}</strong> ·
                    Outliers=<strong>{gr.aaControlAnalysis.outliersDetected ? 'Detectados' : 'Ninguno'}</strong>
                  </div>
                </div>
              )}

              {isIsolatedExpMode && gr.isolatedExperimentAnalysis && (() => {
                const iso = gr.isolatedExperimentAnalysis;
                const cmp = iso.controlVsExperimentalComparison;
                const liveCtrlReport =
                  !cmp.available && aaReport && aaReport.experimentMode === 'aa-rebuild-control'
                    ? aaReport
                    : null;
                const ctrlStats =
                  cmp.controlStats ??
                  (liveCtrlReport
                    ? {
                        runId: liveCtrlReport.runId,
                        experimentMode: liveCtrlReport.experimentMode,
                        verdict: liveCtrlReport.verdict,
                        blockCount: liveCtrlReport.blocks.length,
                        completedBlocks: liveCtrlReport.blocks.filter(
                          (b) => typeof b.meanRtlMs === 'number' && Number.isFinite(b.meanRtlMs)
                        ).length,
                        validCaptures: liveCtrlReport.trials.filter((t) => t.valid).length,
                        meanMs: liveCtrlReport.varianceDecomposition.aaRebuildVariability.meanMs,
                        medianMs: liveCtrlReport.varianceDecomposition.aaRebuildVariability.medianMs,
                        betweenRebuildRangeMs:
                          liveCtrlReport.varianceDecomposition.aaRebuildVariability.rangeMs,
                        betweenRebuildStdDevMs:
                          liveCtrlReport.varianceDecomposition.aaRebuildVariability.stdDevMs,
                        pooledWithinBlockStdDevMs:
                          liveCtrlReport.varianceDecomposition.withinCycleVariability
                            .pooledWithinBlockStdDevMs,
                        maxWithinBlockRangeMs:
                          liveCtrlReport.varianceDecomposition.withinCycleVariability
                            .maxWithinBlockRangeMs,
                        blockMeansMs: [
                          ...liveCtrlReport.varianceDecomposition.aaRebuildVariability.blockMeansMs,
                        ],
                      }
                    : null);
                const expStats = cmp.experimentalStats;
                return (
                  <div
                    data-testid="test-aa-exp-isolation-panel"
                    className="case-panel p-2 border border-[var(--case-border-muted)] flex flex-col gap-1.5 text-[9.5px]"
                  >
                    <div className="font-bold uppercase text-[9.5px]">
                      Auditoría de Aislamiento Experimental (Antes / Durante / Después de Restauración)
                    </div>
                    <div style={{ color: 'var(--case-ink-muted)' }}>
                      Variable aislada: <strong style={{ color: 'var(--case-ink)' }}>{iso.variableIsolated}</strong>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 text-[9px]">
                      <div className="case-panel-soft p-1.5 border border-[var(--case-border-muted)]">
                        <div style={{ color: 'var(--case-ink-muted)' }} className="font-bold">
                          1. ANTES DEL EXPERIMENTO
                        </div>
                        {iso.graphStateBeforeExperiment ? (
                          <div>
                            Ctx: <strong>{iso.graphStateBeforeExperiment.audioContextLogicalId}</strong> ·
                            Nodos: Engine=<strong>{iso.graphStateBeforeExperiment.engineBoundMediaStreamSourceCount ?? 'N/D'}</strong>,
                            Tester=<strong>{iso.graphStateBeforeExperiment.testerBoundMediaStreamSourceCount}</strong> ·
                            Deferred=<strong>{String(iso.graphStateBeforeExperiment.engineSourceCreationDeferredForExperiment)}</strong>
                          </div>
                        ) : (
                          <div style={{ color: 'var(--case-ink-muted)' }}>No capturado</div>
                        )}
                      </div>
                      <div className="case-panel-soft p-1.5 border border-[var(--case-border-muted)]">
                        <div style={{ color: 'var(--case-ink-muted)' }} className="font-bold">
                          2. DURANTE BLOQUES EXPERIMENTALES
                        </div>
                        <div>
                          Omisión verificada en todos los bloques:{' '}
                          <strong style={{ color: iso.engineSourceCreationOmittedInAllBlocks ? 'var(--case-ok)' : 'var(--case-danger)' }}>
                            {String(iso.engineSourceCreationOmittedInAllBlocks)}
                          </strong>
                        </div>
                        <div style={{ color: 'var(--case-ink-muted)' }}>
                          {iso.perBlockIsolationAudit.map((a) => (
                            <span key={a.blockId} className="mr-2">
                              {a.blockId}: eng={a.engineBoundMediaStreamSourceCount ?? 'N/D'}/tst={a.testerBoundMediaStreamSourceCount}
                            </span>
                          ))}
                        </div>
                      </div>
                      <div className="case-panel-soft p-1.5 border border-[var(--case-border-muted)]">
                        <div style={{ color: 'var(--case-ink-muted)' }} className="font-bold">
                          3. DESPUÉS DE RESTAURACIÓN
                        </div>
                        <div>
                          Grafo restaurado:{' '}
                          <strong style={{ color: iso.engineGraphRestoredVerified ? 'var(--case-ok)' : 'var(--case-danger)' }}>
                            {String(iso.engineGraphRestoredVerified)}
                          </strong>
                        </div>
                        {iso.graphStateAfterRestoration && (
                          <div style={{ color: 'var(--case-ink-muted)' }}>
                            Ctx: <strong>{iso.graphStateAfterRestoration.audioContextLogicalId}</strong> ({iso.graphStateAfterRestoration.audioContextState}) ·
                            Engine=<strong>{iso.graphStateAfterRestoration.engineBoundMediaStreamSourceCount ?? 'N/D'}</strong> ·
                            Tester=<strong>{iso.graphStateAfterRestoration.testerBoundMediaStreamSourceCount}</strong> ·
                            Deferred=<strong>{String(iso.graphStateAfterRestoration.engineSourceCreationDeferredForExperiment)}</strong>
                          </div>
                        )}
                      </div>
                    </div>

                    <div
                      data-testid="test-aa-exp-control-comparison"
                      className="case-panel-soft p-1.5 border border-[var(--case-border-muted)] flex flex-col gap-1"
                    >
                      <div className="font-bold uppercase text-[9px]">
                        Comparación Separada: Control A/A vs Experimental A/A (capturas nunca mezcladas)
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-[8.5px]">
                          <thead>
                            <tr style={{ borderColor: 'var(--case-border-muted)', color: 'var(--case-ink-muted)' }} className="border-b">
                              <th className="py-0.5 pr-2">Condición</th>
                              <th className="py-0.5 pr-2">Veredicto</th>
                              <th className="py-0.5 pr-2">RTL Prom / Med</th>
                              <th className="py-0.5 pr-2">Rango entre rebuilds</th>
                              <th className="py-0.5 pr-2">σ entre rebuilds</th>
                              <th className="py-0.5 pr-2">Intra-bloque σ (6 dec)</th>
                              <th className="py-0.5">Capturas válidas</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--case-border-muted)]">
                            <tr>
                              <td className="py-0.5 pr-2 font-bold">Control A/A (2 nodos: Engine + Tester)</td>
                              <td className="py-0.5 pr-2">{ctrlStats ? ctrlStats.verdict : 'Sin ejecutar'}</td>
                              <td className="py-0.5 pr-2">
                                {ctrlStats ? `${fmt(ctrlStats.meanMs)} / ${fmt(ctrlStats.medianMs)}` : 'Sin ejecutar'}
                              </td>
                              <td className="py-0.5 pr-2 font-bold">
                                {ctrlStats ? fmt(ctrlStats.betweenRebuildRangeMs, 6) : 'Sin ejecutar'}
                              </td>
                              <td className="py-0.5 pr-2">
                                {ctrlStats ? fmt(ctrlStats.betweenRebuildStdDevMs, 6) : 'Sin ejecutar'}
                              </td>
                              <td className="py-0.5 pr-2">
                                {ctrlStats ? fmt(ctrlStats.pooledWithinBlockStdDevMs, 6) : 'Sin ejecutar'}
                              </td>
                              <td className="py-0.5">{ctrlStats ? ctrlStats.validCaptures : '—'}</td>
                            </tr>
                            <tr>
                              <td className="py-0.5 pr-2 font-bold">Experimental A/A (1 nodo: Solo Tester)</td>
                              <td className="py-0.5 pr-2 font-bold">{expStats.verdict}</td>
                              <td className="py-0.5 pr-2">
                                {fmt(expStats.meanMs)} / {fmt(expStats.medianMs)}
                              </td>
                              <td className="py-0.5 pr-2 font-bold">
                                {fmt(expStats.betweenRebuildRangeMs, 6)}
                              </td>
                              <td className="py-0.5 pr-2">
                                {fmt(expStats.betweenRebuildStdDevMs, 6)}
                              </td>
                              <td className="py-0.5 pr-2">
                                {fmt(expStats.pooledWithinBlockStdDevMs, 6)}
                              </td>
                              <td className="py-0.5">{expStats.validCaptures}</td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                      <div style={{ color: 'var(--case-ink-muted)' }} className="text-[8.5px]">
                        {cmp.interpretationNote}
                      </div>
                    </div>
                  </div>
                );
              })()}

              {gr.limitationDetected && gr.limitationReason && (
                <div
                  data-testid={`${prefix}-limitation-box`}
                  style={{ borderColor: 'var(--case-accent-2)', color: 'var(--case-ink)' }}
                  className="case-panel p-2 border font-bold"
                >
                  Limitación registrada (no se abrió stream independiente): {gr.limitationReason}
                </div>
              )}

              {/* 6. Visual Loopback Signal Diagnostic Section (Intervención 09) */}
              {gr.calibrationDiagnostic && (() => {
                const cd = gr.calibrationDiagnostic;
                const rv = cd.routingVerification;
                const fmtF = (v: number | null | undefined, digits = 4) =>
                  typeof v === 'number' && Number.isFinite(v) ? v.toFixed(digits) : 'N/D';
                const fmtDb = (v: number | null | undefined) =>
                  typeof v === 'number' && Number.isFinite(v) ? `${v.toFixed(2)} dB` : 'N/D';
                return (
                  <div
                    data-testid={`${prefix}-loopback-diag`}
                    style={{
                      borderColor:
                        cd.status === 'APROBADA'
                          ? 'var(--case-border-muted)'
                          : cd.status === 'RECHAZADA'
                            ? 'var(--case-danger)'
                            : 'var(--case-accent-2)',
                    }}
                    className="case-panel p-2 border flex flex-col gap-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold uppercase text-[9.5px]">
                        DIAGNÓSTICO DE SEÑAL DE LOOPBACK
                      </span>
                      <span
                        data-testid={`${prefix}-diag-status`}
                        style={{
                          color:
                            cd.status === 'APROBADA'
                              ? 'var(--case-ok)'
                              : cd.status === 'RECHAZADA'
                                ? 'var(--case-danger)'
                                : 'var(--case-accent-2)',
                        }}
                        className="font-bold text-[9.5px]"
                      >
                        Estado de calibración: {cd.status} ({cd.attempts.length} intento{cd.attempts.length === 1 ? '' : 's'})
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[9.5px]">
                      <div className="case-panel-soft p-1.5 border border-[var(--case-border-muted)]">
                        <div style={{ color: 'var(--case-ink-muted)' }} className="text-[8.5px]">
                          SEÑAL RECIBIDA
                        </div>
                        <div
                          data-testid={`${prefix}-diag-signal-received`}
                          style={{ color: cd.signalReceived ? 'var(--case-ok)' : 'var(--case-danger)' }}
                          className="font-bold"
                        >
                          {cd.signalReceived ? 'Sí' : 'No'} (r={fmtF(cd.correlation, 3)})
                        </div>
                      </div>
                      <div className="case-panel-soft p-1.5 border border-[var(--case-border-muted)]">
                        <div style={{ color: 'var(--case-ink-muted)' }} className="text-[8.5px]">
                          NIVEL DE SEÑAL
                        </div>
                        <div data-testid={`${prefix}-diag-signal-level`} className="font-bold">
                          Pico={fmtF(cd.peak)} · Activa RMS={fmtF(cd.signalActiveRms)}
                        </div>
                        <div style={{ color: 'var(--case-ink-muted)' }} className="text-[8.5px]">
                          Ventana RMS={fmtF(cd.signalRms)} · TruePeak={fmtF(cd.truePeak)}
                        </div>
                      </div>
                      <div className="case-panel-soft p-1.5 border border-[var(--case-border-muted)]">
                        <div style={{ color: 'var(--case-ink-muted)' }} className="text-[8.5px]">
                          NIVEL DE RUIDO
                        </div>
                        <div data-testid={`${prefix}-diag-noise-level`} className="font-bold">
                          RMS={fmtF(cd.noiseFloorRms)} · Pico={fmtF(cd.noiseFloorPeak)}
                        </div>
                        <div style={{ color: 'var(--case-ink-muted)' }} className="text-[8.5px]">
                          Min/Max=[{fmtF(cd.minLevel)}, {fmtF(cd.maxLevel)}]
                        </div>
                      </div>
                      <div className="case-panel-soft p-1.5 border border-[var(--case-border-muted)]">
                        <div style={{ color: 'var(--case-ink-muted)' }} className="text-[8.5px]">
                          SNR / UMBRAL REQUERIDO
                        </div>
                        <div data-testid={`${prefix}-diag-snr`} className="font-bold">
                          SNR={fmtDb(cd.activeSnrDb)} (req &ge; {cd.requiredMinSnrDb.toFixed(1)} dB)
                        </div>
                        <div style={{ color: 'var(--case-ink-muted)' }} className="text-[8.5px]">
                          Pico req &ge; {fmtF(cd.requiredMinPeakVsNoise)} · r &ge; {cd.requiredMinCorrelation.toFixed(2)}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 text-[9.5px]">
                      <div className="case-panel-soft p-1.5 border border-[var(--case-border-muted)]">
                        <div style={{ color: 'var(--case-ink-muted)' }} className="text-[8.5px]">
                          CLIPPING / GANANCIA
                        </div>
                        <div data-testid={`${prefix}-diag-clipping`} className="font-bold">
                          Clipping:{' '}
                          <span style={{ color: cd.clipped ? 'var(--case-danger)' : 'var(--case-ok)' }}>
                            {cd.clipped ? 'Sí' : 'No'}
                          </span>{' '}
                          · Sol={fmtF(cd.requestedGain, 3)} / Apl={fmtF(cd.appliedGain, 3)}
                        </div>
                      </div>
                      <div className="case-panel-soft p-1.5 border border-[var(--case-border-muted)]">
                        <div style={{ color: 'var(--case-ink-muted)' }} className="text-[8.5px]">
                          CANAL DE ENTRADA Y RUTEO
                        </div>
                        <div data-testid={`${prefix}-diag-channel`} className="font-bold">
                          {cd.inputChannelUsed}
                        </div>
                        <div style={{ color: 'var(--case-ink-muted)' }} className="text-[8.5px]">
                          {rv.generatorOutputLabel} (sink={rv.effectiveSinkId}, aplicado={String(rv.outputSinkApplied)})
                        </div>
                      </div>
                      <div className="case-panel-soft p-1.5 border border-[var(--case-border-muted)]">
                        <div style={{ color: 'var(--case-ink-muted)' }} className="text-[8.5px]">
                          CAPTURA Y SEÑAL GENERADA
                        </div>
                        <div className="font-bold">
                          {cd.actualCaptureSampleRate ?? gr.hardwareContext.sampleRateHz} Hz · válidas={cd.validSampleCount} · desc={cd.discardedSamples}
                        </div>
                        <div style={{ color: 'var(--case-ink-muted)' }} className="text-[8.5px] truncate" title={cd.generatedSignalState}>
                          {cd.generatedSignalState}
                        </div>
                      </div>
                    </div>

                    {cd.rejectionReason && (
                      <div
                        data-testid={`${prefix}-diag-rejection-reason`}
                        style={{ borderColor: 'var(--case-danger)', color: 'var(--case-danger)' }}
                        className="case-panel-soft p-1.5 border font-bold text-[9.5px]"
                      >
                        Motivo concreto de rechazo: {cd.rejectionReason}
                      </div>
                    )}

                    {cd.actionableChecklist.length > 0 && (
                      <div
                        data-testid={`${prefix}-diag-checklist`}
                        style={{ borderColor: 'var(--case-accent-2)' }}
                        className="case-panel-soft p-1.5 border flex flex-col gap-0.5 text-[9px]"
                      >
                        <div className="font-bold uppercase">Verificación recomendada (sin cambios automáticos en hardware):</div>
                        {cd.actionableChecklist.map((item, idx) => (
                          <div key={idx} style={{ color: 'var(--case-ink)' }}>
                            • {item}
                          </div>
                        ))}
                      </div>
                    )}

                    {rv.warnings.length > 0 && (
                      <div style={{ color: 'var(--case-accent-2)' }} className="text-[9px]">
                        Advertencia de ruteo: {rv.warnings.join(' | ')}
                      </div>
                    )}

                    {cd.attempts.length > 0 && (
                      <div className="overflow-x-auto">
                        <table data-testid={`${prefix}-diag-attempts-table`} className="w-full text-left border-collapse text-[8.5px]">
                          <thead>
                            <tr style={{ borderColor: 'var(--case-border-muted)', color: 'var(--case-ink-muted)' }} className="border-b">
                              <th className="py-0.5 pr-1.5">Intento</th>
                              <th className="py-0.5 pr-1.5">Gain sol/apl</th>
                              <th className="py-0.5 pr-1.5">Pico / TruePeak</th>
                              <th className="py-0.5 pr-1.5">RMS act / ruido</th>
                              <th className="py-0.5 pr-1.5">SNR act</th>
                              <th className="py-0.5 pr-1.5">r</th>
                              <th className="py-0.5">Resultado</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--case-border-muted)]">
                            {cd.attempts.map((a) => (
                              <tr key={a.attemptIndex}>
                                <td className="py-0.5 pr-1.5 font-bold">#{a.attemptIndex}</td>
                                <td className="py-0.5 pr-1.5">{a.requestedGain.toFixed(3)} / {a.appliedGain.toFixed(3)}</td>
                                <td className="py-0.5 pr-1.5">{a.peak.toFixed(4)} / {fmtF(a.truePeak)}</td>
                                <td className="py-0.5 pr-1.5">{fmtF(a.signalActiveRms)} / {a.noiseFloorRms.toFixed(4)}</td>
                                <td className="py-0.5 pr-1.5">{fmtDb(a.activeSnrDb)}</td>
                                <td className="py-0.5 pr-1.5">{a.correlation.toFixed(3)}</td>
                                <td className="py-0.5" style={{ color: a.valid ? 'var(--case-ok)' : 'var(--case-danger)' }}>
                                  {a.valid ? 'OK' : a.invalidReason ?? 'RECHAZADA'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Profile Summary Statistics (full RTL, never divided by 2) */}
              <div className="case-panel p-2 border border-[var(--case-border-muted)] flex flex-col gap-1.5">
                <div className="font-bold uppercase text-[9.5px]">
                  {isAaMode
                    ? 'Estadísticas Control A/A BALANCED ×3 (RTL física completa ida+vuelta)'
                    : 'Comparación Estadística por Perfil (RTL física completa ida+vuelta)'}
                </div>
                <div className="overflow-x-auto">
                  <table data-testid={`${prefix}-profile-stats-table`} className="w-full text-left border-collapse text-[9.5px]">
                    <thead>
                      <tr style={{ borderColor: 'var(--case-border-muted)', color: 'var(--case-ink-muted)' }} className="border-b">
                        <th className="py-1 pr-2">Perfil</th>
                        <th className="py-1 pr-2">Hint</th>
                        <th className="py-1 pr-2">Promedio</th>
                        <th className="py-1 pr-2">Mediana</th>
                        <th className="py-1 pr-2">Mín / Máx</th>
                        <th className="py-1 pr-2">σ (StdDev)</th>
                        <th className="py-1 pr-2">Rango</th>
                        <th className="py-1">Tomas válidas</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--case-border-muted)]">
                      {(() => {
                        const summarizeProfileHints = (targetProf: 'balanced' | 'low-latency') => {
                          const req =
                            targetProf === 'low-latency'
                              ? lStats.expectedLatencyHint ?? 'interactive'
                              : bStats.expectedLatencyHint ?? 'balanced';
                          const ctxApplied = gr.contextRecords
                            .filter((cr) => cr.requestedProfile === targetProf)
                            .map((cr) => cr.latencyHintPassedToConstructor ?? 'null');
                          const trialApplied = gr.trials
                            .filter((t) => t.requestedProfile === targetProf)
                            .map((t) => String(t.appliedLatencyHint ?? t.latencyHintPassedToConstructor ?? 'null'));
                          const uniqueApplied = Array.from(
                            new Set(ctxApplied.length > 0 ? ctxApplied : trialApplied)
                          );
                          return uniqueApplied.length > 0
                            ? `sol: ${req} · apl: ${uniqueApplied.join(', ')}`
                            : req;
                        };
                        const bDiscarded = Math.max(0, bStats.totalTrialCount - bStats.validTrialCount);
                        const lDiscarded = Math.max(0, lStats.totalTrialCount - lStats.validTrialCount);
                        return (
                          <>
                            <tr>
                              <td className="py-1 pr-2 font-bold">BALANCED</td>
                              <td className="py-1 pr-2">{summarizeProfileHints('balanced')}</td>
                              <td data-testid={`${prefix}-balanced-mean`} className="py-1 pr-2 font-bold">{fmt(bStats.meanMs)}</td>
                              <td className="py-1 pr-2">{fmt(bStats.medianMs)}</td>
                              <td className="py-1 pr-2">{fmt(bStats.minMs)} / {fmt(bStats.maxMs)}</td>
                              <td className="py-1 pr-2">{fmt(bStats.stdDevMs, 3)}</td>
                              <td className="py-1 pr-2">{fmt(bStats.rangeMs, 3)}</td>
                              <td className="py-1">
                                {bStats.validTrialCount}/{bStats.totalTrialCount} (desc. {bDiscarded})
                              </td>
                            </tr>
                            {!isAaMode && (
                              <tr>
                                <td className="py-1 pr-2 font-bold">LOW LATENCY</td>
                                <td className="py-1 pr-2">{summarizeProfileHints('low-latency')}</td>
                                <td data-testid={`${prefix}-lowlatency-mean`} className="py-1 pr-2 font-bold">{fmt(lStats.meanMs)}</td>
                                <td className="py-1 pr-2">{fmt(lStats.medianMs)}</td>
                                <td className="py-1 pr-2">{fmt(lStats.minMs)} / {fmt(lStats.maxMs)}</td>
                                <td className="py-1 pr-2">{fmt(lStats.stdDevMs, 3)}</td>
                                <td className="py-1 pr-2">{fmt(lStats.rangeMs, 3)}</td>
                                <td className="py-1">
                                  {lStats.validTrialCount}/{lStats.totalTrialCount} (desc. {lDiscarded})
                                </td>
                              </tr>
                            )}
                          </>
                        );
                      })()}
                    </tbody>
                  </table>
                </div>

                {/* Explicit Variance Separation + AA Rebuild + Outliers + Instrument Resolution */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                  <div className="case-panel-soft p-1.5 border border-[var(--case-border-muted)]">
                    <div style={{ color: 'var(--case-ink-muted)' }} className="text-[9px] font-bold">
                      1. VARIACIÓN INTRA-BLOQUE (6 DECIMALES)
                    </div>
                    <div data-testid={`${prefix}-within-std-6`}>
                      σ combinada: <strong>{fmt(vDec.withinCycleVariability.pooledWithinBlockStdDevMs, 6)}</strong>
                    </div>
                    <div data-testid={`${prefix}-within-range-6`}>
                      Rango máx bloque: <strong>{fmt(vDec.withinCycleVariability.maxWithinBlockRangeMs, 6)}</strong>
                    </div>
                    <div style={{ color: 'var(--case-ink-muted)' }} className="text-[8.5px]">
                      Capturas: <strong>{gr.captureIndependenceAudit.totalCapturesCount ?? gr.trials.filter((t) => t.valid).length}</strong> ·
                      Unidades indep. (contextos): <strong>{gr.captureIndependenceAudit.independentStatisticalUnitsCount ?? gr.blocks.length}</strong> ·
                      Sub-muestra distintos (total): <strong>{gr.captureIndependenceAudit.distinctSubSampleValuesAcrossRun ?? 'N/D'}</strong>
                    </div>
                  </div>
                  <div className="case-panel-soft p-1.5 border border-[var(--case-border-muted)]">
                    <div style={{ color: 'var(--case-ink-muted)' }} className="text-[9px] font-bold">
                      2. VARIACIÓN ENTRE BLOQUES / CONTEXTOS
                    </div>
                    <div>
                      A/A ({vDec.aaRebuildVariability.source}): <strong>{fmt(vDec.aaRebuildVariability.rangeMs, 6)}</strong>
                    </div>
                    <div>
                      BAL rango: <strong>{fmt(vDec.betweenRebuildVariability.balancedBetweenRebuildRangeMs, 6)}</strong> · LOW rango: <strong>{fmt(vDec.betweenRebuildVariability.lowLatencyBetweenRebuildRangeMs, 6)}</strong>
                    </div>
                  </div>
                  <div className="case-panel-soft p-1.5 border border-[var(--case-border-muted)]">
                    <div style={{ color: 'var(--case-ink-muted)' }} className="text-[9px] font-bold">
                      3. DIFERENCIA ENTRE PERFILES
                    </div>
                    <div data-testid={`${prefix}-profile-diff`}>
                      Δ (LOW - BAL): <strong>{fmtSigned(vDec.betweenProfileDifference.absoluteDiffMs, 3)}</strong> (
                      {vDec.betweenProfileDifference.percentDiff !== null
                        ? `${vDec.betweenProfileDifference.percentDiff >= 0 ? '+' : ''}${vDec.betweenProfileDifference.percentDiff.toFixed(2)}%`
                        : 'N/D'})
                    </div>
                    <div>Dirección consistente: <strong>{vDec.betweenProfileDifference.consistentDirectionAcrossCycles ? 'Sí' : 'No'}</strong></div>
                  </div>
                </div>

                {vDec.withinCycleVariability.perBlockPrecisionStats &&
                  vDec.withinCycleVariability.perBlockPrecisionStats.length > 0 && (
                    <div className="overflow-x-auto pt-1">
                      <table
                        data-testid={`${prefix}-per-block-precision-table`}
                        className="w-full text-left border-collapse text-[8.5px]"
                      >
                        <thead>
                          <tr
                            style={{ borderColor: 'var(--case-border-muted)', color: 'var(--case-ink-muted)' }}
                            className="border-b"
                          >
                            <th className="py-0.5 pr-1.5">Bloque</th>
                            <th className="py-0.5 pr-1.5">Contexto</th>
                            <th className="py-0.5 pr-1.5">RTL media física</th>
                            <th className="py-0.5 pr-1.5">σ intra-bloque (6 dec)</th>
                            <th className="py-0.5 pr-1.5">Rango intra-bloque (6 dec)</th>
                            <th className="py-0.5 pr-1.5">Sub-muestra distintos</th>
                            <th className="py-0.5">Lags enteros distintos</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--case-border-muted)]">
                          {vDec.withinCycleVariability.perBlockPrecisionStats.map((pb) => (
                            <tr key={pb.blockId}>
                              <td className="py-0.5 pr-1.5 font-bold">{pb.blockId}</td>
                              <td className="py-0.5 pr-1.5">{pb.audioContextLogicalId}</td>
                              <td className="py-0.5 pr-1.5 font-bold">{fmt(pb.meanRtlMs, 4)}</td>
                              <td className="py-0.5 pr-1.5">{pb.stdDevRtlMsFixed6 ? `${pb.stdDevRtlMsFixed6} ms` : 'N/D'}</td>
                              <td className="py-0.5 pr-1.5">{pb.rangeRtlMsFixed6 ? `${pb.rangeRtlMsFixed6} ms` : 'N/D'}</td>
                              <td className="py-0.5 pr-1.5">{pb.distinctSubSampleValuesCount}/{pb.validTrialCount}</td>
                              <td className="py-0.5">{pb.distinctIntegerLagCount}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-0.5 text-[9px]">
                  <div
                    data-testid={`${prefix}-outliers-summary`}
                    className="case-panel-soft p-1.5 border border-[var(--case-border-muted)]"
                  >
                    <div style={{ color: 'var(--case-ink-muted)' }} className="font-bold">
                      4. DETECCIÓN DE ATÍPICOS (MAD POR PERFIL)
                    </div>
                    <div>
                      Estado:{' '}
                      <strong style={{ color: vDec.outliers.detected ? 'var(--case-accent-2)' : 'var(--case-ok)' }}>
                        {vDec.outliers.detected
                          ? `${vDec.outliers.outliers.length} atípico(s): ${vDec.outliers.outliers.map((o) => `${o.blockId}=${o.meanRtlMs.toFixed(2)}ms`).join(', ')}`
                          : 'Sin bloques atípicos'}
                      </strong>
                    </div>
                  </div>
                  <div
                    data-testid={`${prefix}-instrument-resolution`}
                    className="case-panel-soft p-1.5 border border-[var(--case-border-muted)]"
                  >
                    <div style={{ color: 'var(--case-ink-muted)' }} className="font-bold">
                      5. RESOLUCIÓN DEL INSTRUMENTO
                    </div>
                    <div>{vDec.instrumentResolution.explanation}</div>
                  </div>
                </div>
              </div>

              {/* Context Reconstruction Timing, Pre/Post API Estimates & Passive Capture Node Audit (Intervención 13 + 15) */}
              {gr.contextRecords && gr.contextRecords.length > 0 && (
                <div className="case-panel p-2 border border-[var(--case-border-muted)] flex flex-col gap-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold uppercase text-[9.5px]">
                      Telemetría Temporal Forense por Reconstrucción ({gr.contextRecords.length} bloque{gr.contextRecords.length === 1 ? '' : 's'})
                    </span>
                    <span style={{ color: 'var(--case-ink-muted)' }} className="text-[8.5px]">
                      Nota: Las columnas API son estimaciones del navegador (NO equivalen a RTL física medida).
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table data-testid={`${prefix}-context-records-table`} className="w-full text-left border-collapse text-[8.5px]">
                      <thead>
                        <tr style={{ borderColor: 'var(--case-border-muted)', color: 'var(--case-ink-muted)' }} className="border-b">
                          <th className="py-1 pr-1.5">Bloque</th>
                          <th className="py-1 pr-1.5">Perfil / Hint (sol → apl)</th>
                          <th className="py-1 pr-1.5">Prev → Nuevo Ctx</th>
                          <th className="py-1 pr-1.5">Espera pre (sol/real)</th>
                          <th className="py-1 pr-1.5">Init / Estab / Pared→1ªem</th>
                          <th className="py-1 pr-1.5">API pre vs post (outLat)</th>
                          <th className="py-1 pr-1.5">API ctxTime-outTs (pre→post)</th>
                          <th className="py-1 pr-1.5">MediaStreamSrc (Eng / Tst)</th>
                          <th className="py-1 pr-1.5">Válidas / Desc.</th>
                          <th className="py-1 pr-1.5">RTL física media</th>
                          <th className="py-1">Detalle</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--case-border-muted)]">
                        {gr.contextRecords.map((cr) => {
                          const detailKey = `${prefix}:${gr.runId}:${cr.blockId}`;
                          const isDetailOpen = selectedContextDetailKey === detailKey;
                          const matchedBlock = gr.blocks.find((b) => b.blockId === cr.blockId);
                          const blockDiscarded = matchedBlock
                            ? Math.max(0, matchedBlock.requestedTrialCount - matchedBlock.validTrialCount)
                            : null;
                          const preApi = cr.preStabilizationApiEstimate;
                          const postApi = cr.postStabilizationApiEstimate;
                          const durs = cr.lifecycleTimeline?.derivedDurationsMs;
                          const engStatus =
                            cr.captureNodeAudit?.engineNode?.activeProcessingRouteDuringStopMonOffAuxOff ??
                            (cr.engineSourceCreationDeferredForExperiment ? 'OMITIDO(0)' : 'unknown');
                          const tstStatus =
                            cr.captureNodeAudit?.testerNode?.activeProcessingRouteDuringStopMonOffAuxOff ??
                            'unknown';
                          return (
                            <React.Fragment key={cr.blockId}>
                              <tr>
                                <td className="py-0.5 pr-1.5 font-bold">{cr.blockId}</td>
                                <td className="py-0.5 pr-1.5">
                                  {cr.requestedProfile} ({cr.expectedLatencyHint} → <strong>{cr.latencyHintPassedToConstructor ?? 'null'}</strong>)
                                </td>
                                <td className="py-0.5 pr-1.5">
                                  {cr.previousAudioContextLogicalId ?? 'null'} → <strong>{cr.audioContextLogicalId}</strong>
                                </td>
                                <td className="py-0.5 pr-1.5">
                                  {cr.preBlockWait
                                    ? `${cr.preBlockWait.requestedWaitMs}ms / ${cr.preBlockWait.actualWaitMs !== null ? `${cr.preBlockWait.actualWaitMs.toFixed(1)}ms` : 'null'}`
                                    : 'N/D'}
                                </td>
                                <td className="py-0.5 pr-1.5">
                                  {durs?.initializationDurationMs !== null && durs?.initializationDurationMs !== undefined
                                    ? `${durs.initializationDurationMs.toFixed(1)}ms`
                                    : 'null'}{' '}
                                  /{' '}
                                  {durs?.stabilizationDurationMs !== null && durs?.stabilizationDurationMs !== undefined
                                    ? `${durs.stabilizationDurationMs.toFixed(1)}ms`
                                    : 'null'}{' '}
                                  /{' '}
                                  {cr.elapsedCreationToFirstEmissionMs !== null
                                    ? `${cr.elapsedCreationToFirstEmissionMs.toFixed(2)} ms`
                                    : 'null'}
                                </td>
                                <td className="py-0.5 pr-1.5">
                                  {(preApi?.outputLatencyMs ?? cr.outputLatencyMs) !== null
                                    ? `${(preApi?.outputLatencyMs ?? cr.outputLatencyMs)!.toFixed(2)} ms`
                                    : `null (${preApi?.outputLatencyUnavailableReason ?? cr.outputLatencyUnavailableReason ?? 'no disponible'})`}{' '}
                                  →{' '}
                                  {postApi?.outputLatencyMs !== null && postApi?.outputLatencyMs !== undefined
                                    ? `${postApi.outputLatencyMs.toFixed(2)} ms`
                                    : 'null'}
                                </td>
                                <td className="py-0.5 pr-1.5" title={cr.currentTimeMinusOutputTimestampNote}>
                                  {(preApi?.currentTimeMinusOutputTimestampContextTimeMs ??
                                    cr.currentTimeMinusOutputTimestampContextTimeMs) !== null
                                    ? `${(preApi?.currentTimeMinusOutputTimestampContextTimeMs ?? cr.currentTimeMinusOutputTimestampContextTimeMs)!.toFixed(3)} ms`
                                    : `null (${preApi?.outputTimestamp.reason ?? cr.outputTimestamp.reason ?? 'no disponible'})`}{' '}
                                  →{' '}
                                  {postApi?.currentTimeMinusOutputTimestampContextTimeMs !== null &&
                                  postApi?.currentTimeMinusOutputTimestampContextTimeMs !== undefined
                                    ? `${postApi.currentTimeMinusOutputTimestampContextTimeMs.toFixed(3)} ms`
                                    : 'null'}
                                </td>
                                <td className="py-0.5 pr-1.5">
                                  {cr.boundMediaStreamSourceCount ?? 'null'} (eng={engStatus}, tst={tstStatus})
                                </td>
                                <td className="py-0.5 pr-1.5">
                                  {matchedBlock
                                    ? `${matchedBlock.validTrialCount}/${matchedBlock.requestedTrialCount} (desc. ${blockDiscarded})`
                                    : 'N/D'}
                                </td>
                                <td className="py-0.5 pr-1.5 font-bold">
                                  {matchedBlock?.meanRtlMs !== null && matchedBlock?.meanRtlMs !== undefined
                                    ? `${matchedBlock.meanRtlMs.toFixed(4)} ms`
                                    : 'N/D'}
                                </td>
                                <td className="py-0.5">
                                  <button
                                    type="button"
                                    data-testid={`${prefix}-ctx-detail-btn-${cr.blockId}`}
                                    onClick={() =>
                                      setSelectedContextDetailKey(isDetailOpen ? null : detailKey)
                                    }
                                    className="case-drawn-btn px-1.5 py-0.5 text-[8px] font-bold cursor-pointer"
                                  >
                                    {isDetailOpen ? 'Ocultar' : 'Ver detalle'}
                                  </button>
                                </td>
                              </tr>
                              {isDetailOpen && (
                                <tr>
                                  <td colSpan={11} className="p-2 bg-[var(--case-panel-soft)]">
                                    <div
                                      data-testid={`${prefix}-ctx-detail-panel-${cr.blockId}`}
                                      className="flex flex-col gap-2 text-[8.5px]"
                                    >
                                      <div className="font-bold uppercase">
                                        Detalle Forense de Reconstrucción · {cr.blockId} ({cr.audioContextLogicalId})
                                      </div>

                                      {cr.preBlockWait && (
                                        <div className="border border-[var(--case-border-muted)] p-1.5">
                                          <div className="font-bold">Espera Pre-Bloque y Simetría</div>
                                          <div>
                                            Solicitada: <strong>{cr.preBlockWait.requestedWaitMs} ms</strong> ·
                                            Real: <strong>{cr.preBlockWait.actualWaitMs !== null ? `${cr.preBlockWait.actualWaitMs.toFixed(3)} ms` : `null (${cr.preBlockWait.waitSkippedReason ?? 'N/D'})`}</strong> ·
                                            Inicio/Fin perf: {cr.preBlockWait.waitStartPerfMs !== null ? cr.preBlockWait.waitStartPerfMs.toFixed(3) : 'null'} → {cr.preBlockWait.waitEndPerfMs !== null ? cr.preBlockWait.waitEndPerfMs.toFixed(3) : 'null'} ·
                                            Desde calibración hasta inicio rebuild: <strong>{cr.preBlockWait.elapsedCalibrationToBlockRebuildStartMs !== null ? `${cr.preBlockWait.elapsedCalibrationToBlockRebuildStartMs.toFixed(3)} ms` : `null (${cr.preBlockWait.elapsedCalibrationToBlockRebuildUnavailableReason ?? 'N/D'})`}</strong>
                                          </div>
                                        </div>
                                      )}

                                      {cr.lifecycleTimeline && (
                                        <div className="border border-[var(--case-border-muted)] p-1.5 flex flex-col gap-1">
                                          <div className="font-bold">Hitos Monotónicos del Lifecycle (performance.now) y Duraciones Derivadas</div>
                                          <div style={{ color: 'var(--case-ink-muted)' }}>
                                            {cr.lifecycleTimeline.semanticSeparationNote}
                                          </div>
                                          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-1">
                                            {(
                                              Object.entries(cr.lifecycleTimeline.timestamps) as Array<
                                                [keyof typeof cr.lifecycleTimeline.timestamps, number | null]
                                              >
                                            ).map(([k, val]) => (
                                              <div key={k} className="truncate" title={cr.lifecycleTimeline!.unavailableReasons[k] ?? undefined}>
                                                <span style={{ color: 'var(--case-ink-muted)' }}>{k}:</span>{' '}
                                                <strong>
                                                  {val !== null
                                                    ? `${val.toFixed(3)} ms`
                                                    : `null (${cr.lifecycleTimeline!.unavailableReasons[k] ?? 'no ejecutado'})`}
                                                </strong>
                                              </div>
                                            ))}
                                          </div>
                                          <div className="pt-1 border-t border-[var(--case-border-muted)] grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-1">
                                            <div>
                                              Cierre ctx previo: <strong>{fmt(cr.lifecycleTimeline.derivedDurationsMs.previousCtxCloseDurationMs, 3)}</strong>
                                            </div>
                                            <div>
                                              Inicialización (crea→grafo tester): <strong>{fmt(cr.lifecycleTimeline.derivedDurationsMs.initializationDurationMs, 3)}</strong>
                                            </div>
                                            <div>
                                              Estabilización: <strong>{fmt(cr.lifecycleTimeline.derivedDurationsMs.stabilizationDurationMs, 3)}</strong>
                                            </div>
                                            <div>
                                              Noise check: <strong>{fmt(cr.lifecycleTimeline.derivedDurationsMs.noiseCheckDurationMs, 3)}</strong>
                                            </div>
                                            <div>
                                              resume(): <strong>{fmt(cr.lifecycleTimeline.derivedDurationsMs.resumeDurationMs, 3)}</strong> · setSinkId(): <strong>{fmt(cr.lifecycleTimeline.derivedDurationsMs.setSinkIdDurationMs, 3)}</strong>
                                            </div>
                                            <div>
                                              Pared creación→1ª emisión: <strong>{fmt(cr.lifecycleTimeline.derivedDurationsMs.wallClockCreationToFirstEmissionMs, 3)}</strong>
                                            </div>
                                          </div>
                                        </div>
                                      )}

                                      <div className="border border-[var(--case-border-muted)] p-1.5 flex flex-col gap-1">
                                        <div className="font-bold">
                                          Estimaciones de API del Navegador (Pre vs Post Estabilización — NO son RTL física)
                                        </div>
                                        {cr.apiEstimateDriftSummary && (
                                          <div style={{ color: 'var(--case-ink-muted)' }}>
                                            {cr.apiEstimateDriftSummary.note}
                                          </div>
                                        )}
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                          {[
                                            { label: 'PRE-ESTABILIZACIÓN', snap: preApi },
                                            { label: 'POST-ESTABILIZACIÓN (antes de Toma 1)', snap: postApi },
                                          ].map(({ label, snap }) => (
                                            <div key={label} className="border border-[var(--case-border-muted)] p-1">
                                              <div className="font-bold">{label}</div>
                                              {snap ? (
                                                <>
                                                  <div>
                                                    baseLatency: <strong>{snap.baseLatencyMs !== null ? `${snap.baseLatencyMs.toFixed(3)} ms` : `null (${snap.baseLatencyUnavailableReason ?? 'N/D'})`}</strong> ·
                                                    outputLatency: <strong>{snap.outputLatencyMs !== null ? `${snap.outputLatencyMs.toFixed(3)} ms (${snap.outputLatencySource})` : `null (${snap.outputLatencyUnavailableReason ?? 'N/D'})`}</strong>
                                                  </div>
                                                  <div>
                                                    currentTime: <strong>{snap.currentTimeSec !== null ? `${snap.currentTimeSec.toFixed(4)} s` : 'null'}</strong> ·
                                                    outTs.ctxTime: <strong>{snap.outputTimestamp.contextTime !== null ? `${snap.outputTimestamp.contextTime.toFixed(4)} s` : `null (${snap.outputTimestamp.reason ?? 'N/D'})`}</strong> ·
                                                    outTs.perfTime: <strong>{snap.outputTimestamp.performanceTime !== null ? `${snap.outputTimestamp.performanceTime.toFixed(2)} ms` : 'null'}</strong>
                                                  </div>
                                                  <div>
                                                    ctxTime - outTs.ctxTime (diag): <strong>{snap.currentTimeMinusOutputTimestampContextTimeMs !== null ? `${snap.currentTimeMinusOutputTimestampContextTimeMs.toFixed(3)} ms` : `null (${snap.currentTimeMinusOutputTimestampUnavailableReason ?? 'N/D'})`}</strong> ·
                                                    Hz={snap.sampleRateHz ?? 'null'} · state={snap.contextState ?? 'null'} · perf={snap.timestampPerfMs !== null ? `${snap.timestampPerfMs.toFixed(2)}ms` : 'null'}
                                                  </div>
                                                </>
                                              ) : (
                                                <div style={{ color: 'var(--case-ink-muted)' }}>
                                                  null ({cr.postStabilizationApiEstimateUnavailableReason ?? 'no disponible'})
                                                </div>
                                              )}
                                            </div>
                                          ))}
                                        </div>
                                      </div>

                                      {cr.captureNodeAudit && (
                                        <div className="border border-[var(--case-border-muted)] p-1.5 flex flex-col gap-1">
                                          <div className="font-bold">
                                            Auditoría Pasiva de Nodos MediaStreamAudioSourceNode (sin modificar grafo)
                                          </div>
                                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                            {[
                                              {
                                                title: 'A. Nodo AudioEngine (rebindPreservedStreamsToContext)',
                                                node: cr.captureNodeAudit.engineNode,
                                                reason: cr.captureNodeAudit.engineNodeUnavailableReason,
                                              },
                                              {
                                                title: 'B. Nodo Tester (attachGraphOnContext)',
                                                node: cr.captureNodeAudit.testerNode,
                                                reason: cr.captureNodeAudit.testerNodeUnavailableReason,
                                              },
                                            ].map(({ title, node, reason }) => (
                                              <div key={title} className="border border-[var(--case-border-muted)] p-1 flex flex-col gap-0.5">
                                                <div className="font-bold">{title}</div>
                                                {node ? (
                                                  <>
                                                    <div>
                                                      ID: <strong>{node.logicalNodeId}</strong> · Ctx: <strong>{node.audioContextLogicalId ?? 'null'}</strong> · Grafo: <strong>{node.usedByGraph}</strong>
                                                    </div>
                                                    <div>
                                                      Alcanza ctx.destination: <strong>{String(node.reachesDestination)}</strong> · Splitter downstream activo: <strong>{String(node.splitterHasActiveDownstream)}</strong>
                                                    </div>
                                                    <div>
                                                      Ruta activa en STOP/MON OFF/AUX OFF: <strong>{node.activeProcessingRouteDuringStopMonOffAuxOff}</strong>
                                                    </div>
                                                    <div style={{ color: 'var(--case-ink-muted)' }}>
                                                      Conexiones conocidas: {node.knownConnections.length > 0 ? node.knownConnections.join(' | ') : 'ninguna'}
                                                    </div>
                                                    <div style={{ color: 'var(--case-ink-muted)' }}>
                                                      {node.activeProcessingRouteReason}
                                                    </div>
                                                    <div style={{ color: 'var(--case-ink-muted)' }}>
                                                      Limitación Web Audio: {node.browserVerificationLimitation}
                                                    </div>
                                                  </>
                                                ) : (
                                                  <div style={{ color: 'var(--case-ink-muted)' }}>
                                                    unknown ({reason ?? 'no reportado'})
                                                  </div>
                                                )}
                                              </div>
                                            ))}
                                          </div>
                                        </div>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Per-Cycle Table */}
              {gr.cycles.length > 0 && (
                <div className="case-panel p-2 border border-[var(--case-border-muted)] flex flex-col gap-1">
                  <div className="font-bold uppercase text-[9.5px]">
                    Resultados por Ciclo (orden alternado)
                  </div>
                  <div className="overflow-x-auto">
                    <table data-testid={`${prefix}-cycles-table`} className="w-full text-left border-collapse text-[9.5px]">
                      <thead>
                        <tr style={{ borderColor: 'var(--case-border-muted)', color: 'var(--case-ink-muted)' }} className="border-b">
                          <th className="py-1 pr-2">Ciclo</th>
                          <th className="py-1 pr-2">Orden</th>
                          <th className="py-1 pr-2">BALANCED</th>
                          <th className="py-1 pr-2">LOW LATENCY</th>
                          <th className="py-1 pr-2">Δ (LOW - BAL)</th>
                          <th className="py-1">Retorno BAL</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--case-border-muted)]">
                        {gr.cycles.map((c) => (
                          <tr key={c.cycleIndex}>
                            <td className="py-1 pr-2 font-bold">Ciclo {c.cycleIndex}</td>
                            <td className="py-1 pr-2">{c.orderLabel}</td>
                            <td className="py-1 pr-2">{fmt(c.balancedMeanMs)}</td>
                            <td className="py-1 pr-2">{fmt(c.lowLatencyMeanMs)}</td>
                            <td className="py-1 pr-2 font-bold">{fmtSigned(c.diffMs, 3)}</td>
                            <td className="py-1">
                              {c.returnBalancedMeanMs !== null && c.returnBalancedMeanMs !== undefined
                                ? `${fmt(c.returnBalancedMeanMs)} (${fmtSigned(c.returnReproducibilityDiffMs, 3)})`
                                : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Capture Independence Audit & Per-Trial Toggle */}
              <div className="case-panel p-2 border border-[var(--case-border-muted)] flex flex-col gap-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold uppercase text-[9.5px]">
                    Auditoría de Capturas Individuales ({gr.trials.length} tomas · IDs únicos={String(gr.captureIndependenceAudit.allTrialIdsUnique)} · Frames crecientes={String(gr.captureIndependenceAudit.monotonicallyIncreasingFramesPerContext)})
                  </span>
                  <button
                    type="button"
                    data-testid={`${prefix}-toggle-trials-btn`}
                    onClick={entry.onToggleTrials}
                    className="case-drawn-btn px-2 py-0.5 text-[9px] font-bold cursor-pointer"
                  >
                    {entry.showTrials ? 'Ocultar tomas' : 'Ver detalle por toma'}
                  </button>
                </div>
                <div style={{ color: 'var(--case-ink-muted)' }}>
                  {gr.captureIndependenceAudit.explanation}
                </div>

                {entry.showTrials && gr.trials.length > 0 && (
                  <div className="overflow-x-auto max-h-60 overflow-y-auto">
                    <table data-testid={`${prefix}-trials-table`} className="w-full text-left border-collapse text-[8.5px]">
                      <thead>
                        <tr style={{ borderColor: 'var(--case-border-muted)', color: 'var(--case-ink-muted)' }} className="border-b">
                          <th className="py-1 pr-1.5">Bloque/Toma</th>
                          <th className="py-1 pr-1.5">Ctx</th>
                          <th className="py-1 pr-1.5">Perfil / Ctor Hint</th>
                          <th className="py-1 pr-1.5">base / out (API)</th>
                          <th className="py-1 pr-1.5">ctxTime-outTs (diag)</th>
                          <th className="py-1 pr-1.5">Hz ctx / track</th>
                          <th className="py-1 pr-1.5">Pico / TruePk</th>
                          <th className="py-1 pr-1.5">Ruido blk / Pre-toma</th>
                          <th className="py-1 pr-1.5">SNR act</th>
                          <th className="py-1 pr-1.5">Lag int / frac (6 dec)</th>
                          <th className="py-1 pr-1.5">r (sec/mrg)</th>
                          <th className="py-1 pr-1.5">RTL (ms)</th>
                          <th className="py-1">Estado / Gates</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--case-border-muted)]">
                        {gr.trials.map((t) => (
                          <tr key={t.trialId} title={t.invalidDetail ?? t.generatedSignalState ?? undefined}>
                            <td className="py-0.5 pr-1.5">{t.blockId} #{t.trialIndex}</td>
                            <td className="py-0.5 pr-1.5">{t.audioContextLogicalId}</td>
                            <td className="py-0.5 pr-1.5">
                              {t.requestedProfile} / {t.latencyHintPassedToConstructor ?? 'null'}
                            </td>
                            <td className="py-0.5 pr-1.5">
                              {t.baseLatencyMs !== null ? t.baseLatencyMs.toFixed(2) : 'null'} /{' '}
                              {t.outputLatencyMs !== null ? t.outputLatencyMs.toFixed(2) : 'null'}
                            </td>
                            <td className="py-0.5 pr-1.5" title={t.currentTimeMinusOutputTimestampNote}>
                              {typeof t.currentTimeMinusOutputTimestampContextTimeMs === 'number'
                                ? `${t.currentTimeMinusOutputTimestampContextTimeMs.toFixed(3)}ms`
                                : 'null'}
                            </td>
                            <td className="py-0.5 pr-1.5">
                              {t.contextSampleRate} / {t.trackSampleRate ?? 'N/D'}
                            </td>
                            <td className="py-0.5 pr-1.5">
                              {t.capturePeak.toFixed(4)} /{' '}
                              {typeof t.captureTruePeak === 'number' ? t.captureTruePeak.toFixed(4) : '—'}
                            </td>
                            <td className="py-0.5 pr-1.5">
                              {typeof t.noiseFloorRms === 'number' ? t.noiseFloorRms.toFixed(4) : '—'} /{' '}
                              {typeof t.preTrialNoiseRms === 'number' ? t.preTrialNoiseRms.toFixed(4) : '—'}
                            </td>
                            <td className="py-0.5 pr-1.5">
                              {typeof t.activeSnrDb === 'number' ? `${t.activeSnrDb.toFixed(1)} dB` : '—'}
                            </td>
                            <td className="py-0.5 pr-1.5">
                              {t.integerLagSamples} / {t.fractionalLagSamplesFixed6}
                            </td>
                            <td className="py-0.5 pr-1.5">
                              {t.correlation.toFixed(3)}
                              {typeof t.secondaryPeakCorrelation === 'number' && typeof t.peakToSecondaryMargin === 'number'
                                ? ` (${t.secondaryPeakCorrelation.toFixed(2)}/${t.peakToSecondaryMargin.toFixed(2)})`
                                : ''}
                            </td>
                            <td className="py-0.5 pr-1.5 font-bold" title={`roundTripSamples=${t.roundTripSamples}`}>
                              {t.roundTripMs.toFixed(6)}
                            </td>
                            <td className="py-0.5" style={{ color: t.valid ? 'var(--case-ok)' : 'var(--case-danger)' }}>
                              {t.valid
                                ? 'OK'
                                : `${t.invalidReason ?? 'FAIL'}${t.failedGates && t.failedGates.length > 0 ? ` [${t.failedGates.join(',')}]` : ''}`}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Post-Test Integrity */}
              <div className="case-panel p-2 border border-[var(--case-border-muted)] flex flex-col gap-1">
                <div className="font-bold uppercase text-[9.5px]">
                  Restauración e Integridad ({isIsolatedExpMode ? 'Control A/A Experimental' : isAaMode ? 'Control A/A' : 'Prueba G'}: {gr.integrity.checks.filter((c) => c.passed).length}/{gr.integrity.checks.length})
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-1 text-[9px]">
                  {gr.integrity.checks.map((chk) => (
                    <div
                      key={chk.id}
                      style={{
                        borderColor: chk.passed ? 'var(--case-border-muted)' : 'var(--case-danger)',
                        color: chk.passed ? 'var(--case-ink)' : 'var(--case-danger)',
                      }}
                      className="px-1.5 py-0.5 border rounded-[2px]"
                      title={chk.detail}
                    >
                      <strong>[{chk.passed ? 'OK' : 'FAIL'}]</strong> {chk.label}
                    </div>
                  ))}
                </div>
              </div>

              {/* Complete In-App Formatted Summary (readable directly in C.A.S.E. without copying externally) */}
              {(() => {
                let inlineSummaryText: string | null = null;
                if (summaryFormatter) {
                  try {
                    inlineSummaryText = summaryFormatter(gr);
                  } catch {
                    inlineSummaryText = null;
                  }
                }
                const summaryKey = `${prefix}:${gr.runId}`;
                const isSummaryOpen = showFullSummaryMap[summaryKey] ?? true;
                return (
                  <div
                    data-testid={`${prefix}-full-summary-box`}
                    className="case-panel p-2 border border-[var(--case-border-muted)] flex flex-col gap-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold uppercase text-[9.5px]">
                        Informe Completo en C.A.S.E. (sin copiar a herramientas externas)
                      </span>
                      <button
                        type="button"
                        data-testid={`${prefix}-toggle-full-summary-btn`}
                        onClick={() =>
                          setShowFullSummaryMap((prev) => ({
                            ...prev,
                            [summaryKey]: !isSummaryOpen,
                          }))
                        }
                        className="case-drawn-btn px-2 py-0.5 text-[9px] font-bold cursor-pointer"
                      >
                        {isSummaryOpen ? 'Ocultar informe completo' : 'Mostrar informe completo'}
                      </button>
                    </div>
                    {isSummaryOpen && inlineSummaryText && (
                      <pre
                        data-testid={`${prefix}-full-summary-text`}
                        className="max-h-72 overflow-auto p-2 bg-[var(--case-panel-soft)] border border-[var(--case-border-muted)] text-[8.5px] whitespace-pre-wrap select-text"
                      >
                        {inlineSummaryText}
                      </pre>
                    )}
                  </div>
                );
              })()}
            </div>
          );
        })}
    </section>
  );
};
