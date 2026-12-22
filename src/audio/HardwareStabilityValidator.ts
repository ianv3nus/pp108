import type {
  ActiveExternalInputChannelInfo,
  AudioContextConstructorOptionsRecord,
  AudioContextLifecycleTiming,
  AudioContextTransitionReason,
  AudioContextTransitionResult,
  ConnectionDiagnosticsSnapshot,
  EngineUiSnapshot,
} from '../engine/AudioEngine';
import {
  resolvePerformanceProfile,
  type PerformanceProfileId,
} from '../engine/PerformanceProfile';
import {
  getLogicalAudioContextId,
  PhysicalLoopbackLatencyTester,
  SharedStreamConsentRequiredError,
  type BoundLoopbackSessionHandle,
  type PhysicalLoopbackProgress,
  type PhysicalLoopbackReport,
} from './PhysicalLoopbackLatencyTester';
import type { PhysicalLoopbackTrialResult } from './PhysicalLoopbackSignal';
import {
  isMediaStreamLive,
  type SharedMediaStreamAcquisitionMode,
  type SharedMediaStreamEntry,
  type SharedMediaStreamManager,
  type SharedStreamAcquireResult,
  type SharedStreamIncompatibilityReason,
} from './SharedMediaStreamManager';

export type ValidationPhaseId =
  | 'preparing'
  | 'awaiting-consent'
  | 'safety-calibration'
  | 'test-a-reuse'
  | 'test-b-persistence'
  | 'test-c-post'
  | 'integrity-check'
  | 'completed'
  | 'aborted'
  | 'failed';

export type ValidationRequirementVerdict = 'APROBADO' | 'FALLIDO' | 'NO VERIFICABLE';

export interface HardwareValidationController {
  getDiagnostics: () => ConnectionDiagnosticsSnapshot;
  getSnapshot?: () => EngineUiSnapshot;
  getMainAudioContext: () => Promise<AudioContext | null> | AudioContext | null;
  checkSafety: () => {
    safe: boolean;
    reasons: string[];
    transportState: string;
    activeMonitorChannels: number[];
    activeExternalInputChannels?: number[];
    activeExternalInputChannelDetails?: ActiveExternalInputChannelInfo[];
    recordingActive: boolean;
    playbackActive: boolean;
    auxLoopbackActive: boolean;
  };
  getControlledReinitStatus: () => {
    requestedProfile: PerformanceProfileId;
    requestedLatencyHint: AudioContextLatencyCategory;
    appliedLatencyHint: AudioContextLatencyCategory | null;
    requiresControlledReinit: boolean;
    reason: string | null;
    lastConstructorOptions?: AudioContextConstructorOptionsRecord | null;
    lastContextLifecycle?: AudioContextLifecycleTiming | null;
    engineSourceCreationDeferredForExperiment?: boolean;
    deferredPreservedStreamCount?: number;
  };
  setPerformanceProfile: (profile: PerformanceProfileId) => Promise<void> | void;
  getPerformanceProfile: () => PerformanceProfileId;
  reconstructAudioContextControlled?: (options: {
    reason?: AudioContextTransitionReason;
    targetProfile?: PerformanceProfileId;
    deferEngineMediaStreamSourceCreation?: boolean;
  }) => Promise<AudioContextTransitionResult>;
  getSharedMediaStreamManager?: () => SharedMediaStreamManager;
  inspectSharedStreamCompatibility?: (params: {
    deviceId?: string;
    minChannels?: number;
    requiredSampleRate?: number | null;
    requireRawCaptureConstraints?: boolean;
  }) => {
    compatible: boolean;
    entry: SharedMediaStreamEntry | null;
    reason: SharedStreamIncompatibilityReason | 'compatible-shared-stream';
    detail: string;
  };
  acquireSharedInputStream?: (params: {
    consumerId: string;
    deviceId?: string;
    minChannels?: number;
    requiredSampleRate?: number | null;
    requireRawCaptureConstraints?: boolean;
  }) => SharedStreamAcquireResult;
  getEngineOpenStreamIds?: () => readonly string[];
  /** Optional read-only counter or hook used to assert zero controlled rebuilds occurred during validation. */
  getReconstructCount?: () => number;
}

export interface ValidationTrialTelemetry {
  roundLabel: string;
  roundIndex: number;
  trialIndex: number;
  roundTripMs: number | null;
  correlation: number;
  capturePeak: number;
  valid: boolean;
  invalidReason: string | null;
}

export interface HardwareValidationProgress {
  phase: ValidationPhaseId;
  phaseLabel: string;
  roundIndex: number;
  totalRounds: number;
  trialIndex: number;
  totalTrials: number;
  elapsedMs: number;
  audioContextState: AudioContextState | 'uninitialized';
  audioContextLogicalId: string;
  streamReadyState: MediaStreamTrackState | 'none' | 'unknown';
  streamId: string | null;
  streamAcquisitionMode: SharedMediaStreamAcquisitionMode | 'unacquired';
  streamConsumerCount: number | null;
  calibratedGain: number | null;
  recentTrials: ValidationTrialTelemetry[];
  warnings: string[];
  errors: string[];
}

export interface PreparationCheckItem {
  id:
    | 'transport-stop'
    | 'no-recording'
    | 'no-playback'
    | 'monitors-off'
    | 'aux-loopback-off'
    | 'audiocontext-running'
    | 'audioworklet-ready'
    | 'sample-rates-valid'
    | 'io-devices-valid'
    | 'audiobox-go-available'
    | 'input-stream-live'
    | 'stream-engine-compatible'
    | 'no-pending-rebuild'
    | 'no-orphan-resources';
  label: string;
  passed: boolean;
  detail: string;
}

export interface PreparationResult {
  passed: boolean;
  requiresIndependentConsent: boolean;
  incompatibilityReason: SharedStreamIncompatibilityReason | 'engine-policy' | null;
  incompatibilityDetail: string | null;
  checks: PreparationCheckItem[];
  sharedStreamReusePossible: boolean;
  audioContextLogicalId: string;
  audioContextState: AudioContextState | 'uninitialized';
  audioBackend: 'uninitialized' | 'audioworklet' | 'scriptprocessor-fallback';
  deviceSampleRate: number;
  projectSampleRate: number;
  selectedInputDeviceId: string;
  selectedInputDeviceLabel: string;
  selectedOutputDeviceId: string;
  selectedOutputDeviceLabel: string;
  audioBoxDetected: boolean;
  baselineProfile: PerformanceProfileId;
  baselineAppliedLatencyHint: AudioContextLatencyCategory | null;
  baselineEngineStreamIds: string[];
  baselineSharedEntry: {
    streamId: string;
    consumerCount: number;
    channelCount: number;
    sampleRate: number | null;
    trackReadyState: string;
  } | null;
  warnings: string[];
  error: string | null;
}

export interface SafetyCalibrationStep {
  stepIndex: number;
  probeGain: number;
  capturePeak: number;
  correlation: number;
  clipped: boolean;
  valid: boolean;
  invalidReason: string | null;
  action: 'accepted' | 'attenuate' | 'boost' | 'abort';
  detail: string;
}

export interface SafetyCalibrationResult {
  passed: boolean;
  routeVerified: boolean;
  initialProbeGain: number;
  calibratedGain: number;
  minAllowedGain: number;
  maxAllowedGain: number;
  noiseFloorRms: number;
  noiseFloorPeak: number;
  clippingDetected: boolean;
  feedbackRiskDetected: boolean;
  steps: SafetyCalibrationStep[];
  abortReason: string | null;
}

export interface HardwareValidationRoundRecord {
  phase: 'test-a-reuse' | 'test-c-post';
  roundCode: string;
  roundIndex: number;
  audioContextLogicalId: string;
  contextState: AudioContextState | string;
  streamId: string | null;
  trackId: string | null;
  streamAcquisitionMode: SharedMediaStreamAcquisitionMode;
  streamConsumerCountAtCapture: number | null;
  nodesReused: boolean;
  report: PhysicalLoopbackReport;
}

export interface MultiRoundPhaseSummary {
  completed: boolean;
  requestedRounds: number;
  validRounds: number;
  interRoundPauseMs: number;
  stabilizationWindowMs: number;
  rounds: HardwareValidationRoundRecord[];
  roundAveragesMs: Array<number | null>;
  overallAverageMs: number | null;
  minRoundAverageMs: number | null;
  maxRoundAverageMs: number | null;
  interRoundSpreadMs: number | null;
  interRoundStdDevMs: number | null;
  distinctAudioContextIds: string[];
  distinctStreamIds: string[];
  sameAudioContextAcrossRounds: boolean;
  sameStreamAcrossRounds: boolean;
  sameNodesAcrossRounds: boolean;
  streamDuplicatedBetweenRounds: boolean;
  unexpectedContextRebuildDetected: boolean;
  streamDroppedDuringPhase: boolean;
  warnings: string[];
  error: string | null;
}

export interface ProfilePersistenceStepResult {
  stepIndex: number;
  actionLabel: string;
  targetProfile: PerformanceProfileId;
  requestedLatencyHint: AudioContextLatencyCategory;
  appliedLatencyHintBefore: AudioContextLatencyCategory | null;
  appliedLatencyHintAfter: AudioContextLatencyCategory | null;
  requiresControlledReinitExpected: boolean;
  requiresControlledReinitActual: boolean;
  honestPendingFlagMatches: boolean;
  audioContextIdBefore: string;
  audioContextIdAfter: string;
  sameAudioContextInstance: boolean;
  reconstructTriggered: boolean;
  streamStillLive: boolean;
  streamIdsBefore: string[];
  streamIdsAfter: string[];
  newStreamCreated: boolean;
  passed: boolean;
  note: string;
}

export interface PersistenceTestResult {
  completed: boolean;
  baselineProfile: PerformanceProfileId;
  baselineAppliedLatencyHint: AudioContextLatencyCategory | null;
  restoredOriginalProfile: boolean;
  transitions: ProfilePersistenceStepResult[];
  zeroAudioContextRebuilds: boolean;
  zeroNewStreamsOpened: boolean;
  honestLatencyHintPolicyVerified: boolean;
  passed: boolean;
  warnings: string[];
  error: string | null;
}

export interface PostStabilityComparison {
  pruebaAAverageMs: number | null;
  pruebaCAverageMs: number | null;
  deltaMs: number | null;
  pruebaASpreadMs: number | null;
  pruebaCSpreadMs: number | null;
  pruebaAStdDevMs: number | null;
  pruebaCStdDevMs: number | null;
  combinedSpreadMs: number | null;
  combinedStdDevMs: number | null;
  sameAudioContextAcrossAAndC: boolean;
  sameStreamAcrossAAndC: boolean;
  sameNodesAcrossAAndC: boolean;
  sameProfileEffectivelyRunning: boolean;
  comparisonNote: string;
}

export interface IntegrityCheckItem {
  id:
    | 'same-audiocontext-instance'
    | 'audiocontext-not-closed'
    | 'same-engine-stream-live'
    | 'no-unexpected-streams'
    | 'tester-leases-released'
    | 'tester-nodes-disconnected'
    | 'no-engine-tracks-stopped'
    | 'zero-orphan-streams'
    | 'transport-in-stop'
    | 'routing-and-controls-preserved'
    | 'profile-restored';
  label: string;
  passed: boolean;
  detail: string;
}

export interface IntegrityValidationResult {
  passed: boolean;
  checks: IntegrityCheckItem[];
  audioContextLogicalIdAfter: string;
  audioContextStateAfter: AudioContextState | 'uninitialized';
  engineOpenStreamIdsAfter: string[];
  managedStreamCountAfter: number;
  orphanStreamIdsAfter: string[];
  testerConsumersRemaining: number;
  error: string | null;
}

export interface RequirementConclusionItem {
  id:
    | 'unique-audiocontext'
    | 'no-rebuild-on-profile-change'
    | 'honest-latency-hint'
    | 'shared-engine-stream-no-duplication'
    | 'clean-resource-disposal'
    | 'inter-round-stability'
    | 'post-execution-integrity';
  label: string;
  verdict: ValidationRequirementVerdict;
  evidence: string;
}

export interface HardwareValidationConclusion {
  overallStatus: ValidationRequirementVerdict;
  latencyReductionClaimed: boolean;
  honestInterpretation: string;
  requirements: RequirementConclusionItem[];
}

export interface HardwareValidationReport {
  schemaVersion: 'case-hardware-stability-validator-v1';
  runId: string;
  startedAtIso: string;
  completedAtIso: string;
  durationMs: number;
  executionStatus: 'COMPLETADO' | 'ABORTADO' | 'FALLIDO';
  abortReason: string | null;
  acquisitionModeUsed: SharedMediaStreamAcquisitionMode | 'unacquired';
  independentStreamAuthorizedByUser: boolean;
  preparation: PreparationResult;
  calibration: SafetyCalibrationResult | null;
  initialState: {
    audioContextLogicalId: string;
    audioContextState: AudioContextState | 'uninitialized';
    audioBackend: string;
    deviceSampleRate: number;
    projectSampleRate: number;
    performanceProfile: PerformanceProfileId;
    requestedLatencyHint: AudioContextLatencyCategory;
    appliedLatencyHint: AudioContextLatencyCategory | null;
    requiresControlledReinit: boolean;
    inputDeviceId: string;
    inputDeviceLabel: string;
    outputDeviceId: string;
    outputDeviceLabel: string;
    streamAcquisitionMode: SharedMediaStreamAcquisitionMode | 'unacquired';
    initialStreamId: string | null;
    initialConsumerCount: number | null;
    calibratedGeneratorGain: number | null;
  };
  reuseTest: MultiRoundPhaseSummary | null;
  persistenceTest: PersistenceTestResult | null;
  postTest: {
    summary: MultiRoundPhaseSummary | null;
    comparisonVsA: PostStabilityComparison | null;
  };
  integrity: IntegrityValidationResult | null;
  conclusion: HardwareValidationConclusion;
  warnings: string[];
  errors: string[];
}

export type HardwareValidationRunOutcome =
  | {
      kind: 'consent-required';
      incompatibilityReason: SharedStreamIncompatibilityReason | 'engine-policy';
      incompatibilityDetail: string;
      preparation: PreparationResult;
    }
  | {
      kind: 'report';
      report: HardwareValidationReport;
    };

export interface HardwareValidationRunOptions {
  inputDeviceId?: string;
  inputChannelIndex?: number;
  outputChannelIndex?: number;
  allowIndependentStream?: boolean;
  requireAudioBoxGo?: boolean;
  interRoundPauseMs?: number;
  stabilizationWindowMs?: number;
  trialsPerRound?: number;
  roundCount?: number;
  interTrialPauseMs?: number;
  initialProbeGain?: number;
  probeDurationMs?: number;
  captureWindowMs?: number;
  testerFactory?: () => PhysicalLoopbackLatencyTester;
  createWorkletNode?: (
    ctx: AudioContext,
    name: string,
    options?: AudioWorkletNodeOptions
  ) => AudioWorkletNode;
  mediaDevices?: Pick<MediaDevices, 'getUserMedia'>;
  workletModuleUrl?: string;
  onProgress?: (progress: HardwareValidationProgress) => void;
}

const PHASE_LABELS: Record<ValidationPhaseId, string> = {
  preparing: 'Preparación automática y verificación de seguridad',
  'awaiting-consent': 'Autorización requerida para stream independiente',
  'safety-calibration': 'Calibración automática segura de nivel loopback',
  'test-a-reuse': 'Prueba A — Estabilidad base y reutilización de stream (3×5)',
  'test-b-persistence': 'Prueba B — Persistencia de AudioContext ante cambio de perfil',
  'test-c-post': 'Prueba C — Repetibilidad post-cambio de perfil (3×5)',
  'integrity-check': 'Validación final de integridad del motor',
  completed: 'Validación automática completada',
  aborted: 'Validación cancelada por el usuario',
  failed: 'Validación detenida por fallo de seguridad o hardware',
};

const MIN_GENERATOR_GAIN = 0.06;
const MAX_GENERATOR_GAIN = 0.45;
const CLIPPING_PEAK_CEILING = 0.88;
const MIN_SIGNAL_PEAK = 0.03;

function clampGain(g: number): number {
  return Math.max(MIN_GENERATOR_GAIN, Math.min(MAX_GENERATOR_GAIN, Number(g.toFixed(3))));
}

function computeRoundStats(roundAverages: Array<number | null>): {
  overallAverageMs: number | null;
  minRoundAverageMs: number | null;
  maxRoundAverageMs: number | null;
  interRoundSpreadMs: number | null;
  interRoundStdDevMs: number | null;
  validRounds: number;
} {
  const valid = roundAverages.filter(
    (v): v is number => typeof v === 'number' && Number.isFinite(v)
  );
  if (valid.length === 0) {
    return {
      overallAverageMs: null,
      minRoundAverageMs: null,
      maxRoundAverageMs: null,
      interRoundSpreadMs: null,
      interRoundStdDevMs: null,
      validRounds: 0,
    };
  }
  const sum = valid.reduce((a, b) => a + b, 0);
  const mean = sum / valid.length;
  const min = Math.min(...valid);
  const max = Math.max(...valid);
  const variance = valid.reduce((a, v) => a + (v - mean) * (v - mean), 0) / valid.length;
  return {
    overallAverageMs: mean,
    minRoundAverageMs: min,
    maxRoundAverageMs: max,
    interRoundSpreadMs: max - min,
    interRoundStdDevMs: Math.sqrt(variance),
    validRounds: valid.length,
  };
}

function pickSelectedInput(
  diag: ConnectionDiagnosticsSnapshot,
  requestedDeviceId?: string
): { deviceId: string; label: string; isAudioBox: boolean } {
  const physicalInputs = diag.detectedInputs.filter((d) => !d.isVirtual);
  if (requestedDeviceId) {
    const matched = physicalInputs.find((d) => d.deviceId === requestedDeviceId);
    if (matched) {
      return {
        deviceId: matched.deviceId,
        label: matched.profileName ?? matched.label,
        isAudioBox: /audiobox|presonus/i.test(`${matched.label} ${matched.profileName ?? ''}`),
      };
    }
  }
  const audioBox = physicalInputs.find(
    (d) => d.deviceId !== 'default' && /audiobox|presonus/i.test(`${d.label} ${d.profileName ?? ''}`)
  );
  if (audioBox) {
    return {
      deviceId: audioBox.deviceId,
      label: audioBox.profileName ?? audioBox.label,
      isAudioBox: true,
    };
  }
  const fallback =
    physicalInputs.find((d) => d.deviceId !== 'default') ?? physicalInputs[0];
  return {
    deviceId: requestedDeviceId ?? fallback?.deviceId ?? 'default',
    label: fallback ? fallback.profileName ?? fallback.label : 'Sin entrada detectada',
    isAudioBox: Boolean(
      fallback && /audiobox|presonus/i.test(`${fallback.label} ${fallback.profileName ?? ''}`)
    ),
  };
}

function buildSafetyClosure(controller: HardwareValidationController) {
  return () => {
    const safety = controller.checkSafety();
    if (!safety.safe) {
      return { safe: false, reason: safety.reasons[0] ?? 'Estado inseguro del motor.' };
    }
    return { safe: true };
  };
}

export class HardwareStabilityValidator {
  private active = false;
  private aborted = false;
  private abortReason: string | null = null;
  private activeTester: PhysicalLoopbackLatencyTester | null = null;
  private activeSleepReject: ((err: Error) => void) | null = null;

  public isActive(): boolean {
    return this.active;
  }

  public abort(reason = 'Validación automática cancelada por el usuario.'): void {
    if (!this.active) return;
    this.aborted = true;
    this.abortReason = reason;
    this.activeSleepReject?.(new Error(reason));
    this.activeSleepReject = null;
    this.activeTester?.abort();
  }

  private assertNotAborted(): void {
    if (this.aborted) {
      throw new Error(this.abortReason ?? 'Validación automática cancelada por el usuario.');
    }
  }

  private sleepCancellable(ms: number): Promise<void> {
    const safeMs = Math.max(0, ms);
    if (safeMs === 0) return Promise.resolve();
    return new Promise((resolve, reject) => {
      if (this.aborted) {
        reject(new Error(this.abortReason ?? 'Validación automática cancelada por el usuario.'));
        return;
      }
      const timer = setTimeout(() => {
        this.activeSleepReject = null;
        resolve();
      }, safeMs);
      this.activeSleepReject = (err: Error) => {
        clearTimeout(timer);
        this.activeSleepReject = null;
        reject(err);
      };
    });
  }

  public async run(
    controller: HardwareValidationController,
    options: HardwareValidationRunOptions = {}
  ): Promise<HardwareValidationRunOutcome> {
    if (this.active) {
      throw new Error('Ya hay una validación automática de hardware en curso.');
    }

    this.active = true;
    this.aborted = false;
    this.abortReason = null;

    const runId = `hw-val-${Date.now()}`;
    const startedMs = Date.now();
    const startedAtIso = new Date(startedMs).toISOString();

    const interRoundPauseMs = Math.max(0, Math.min(5000, Math.round(options.interRoundPauseMs ?? 1000)));
    const stabilizationWindowMs = Math.max(
      0,
      Math.min(3000, Math.round(options.stabilizationWindowMs ?? 500))
    );
    const trialsPerRound = Math.max(3, Math.min(8, Math.round(options.trialsPerRound ?? 5)));
    const roundCount = Math.max(2, Math.min(5, Math.round(options.roundCount ?? 3)));
    const inputChannelIndex = Math.max(0, Math.floor(options.inputChannelIndex ?? 0));
    const outputChannelIndex = Math.max(0, Math.floor(options.outputChannelIndex ?? 0));
    const requireAudioBoxGo = options.requireAudioBoxGo ?? true;

    const warnings: string[] = [];
    const errors: string[] = [];
    const recentTrials: ValidationTrialTelemetry[] = [];

    let currentPhase: ValidationPhaseId = 'preparing';
    let currentRoundIndex = 0;
    let currentTotalRounds = roundCount;
    let currentTrialIndex = 0;
    let currentStreamId: string | null = null;
    let currentStreamReadyState: MediaStreamTrackState | 'none' | 'unknown' = 'none';
    let currentAcquisitionMode: SharedMediaStreamAcquisitionMode | 'unacquired' = 'unacquired';
    let currentConsumerCount: number | null = null;
    let currentCalibratedGain: number | null = null;
    let currentCtx: AudioContext | null = null;
    let currentCtxLogicalId = 'ctx-unavailable';

    const pushWarning = (w: string) => {
      if (w && !warnings.includes(w)) warnings.push(w);
    };
    const pushError = (e: string) => {
      if (e && !errors.includes(e)) errors.push(e);
    };

    const emitTelemetry = (override?: Partial<HardwareValidationProgress>) => {
      options.onProgress?.({
        phase: override?.phase ?? currentPhase,
        phaseLabel: override?.phaseLabel ?? PHASE_LABELS[override?.phase ?? currentPhase],
        roundIndex: override?.roundIndex ?? currentRoundIndex,
        totalRounds: override?.totalRounds ?? currentTotalRounds,
        trialIndex: override?.trialIndex ?? currentTrialIndex,
        totalTrials: override?.totalTrials ?? trialsPerRound,
        elapsedMs: Math.max(0, Date.now() - startedMs),
        audioContextState:
          override?.audioContextState ??
          ((currentCtx?.state as AudioContextState | undefined) ?? 'uninitialized'),
        audioContextLogicalId: override?.audioContextLogicalId ?? currentCtxLogicalId,
        streamReadyState: override?.streamReadyState ?? currentStreamReadyState,
        streamId: override?.streamId ?? currentStreamId,
        streamAcquisitionMode: override?.streamAcquisitionMode ?? currentAcquisitionMode,
        streamConsumerCount: override?.streamConsumerCount ?? currentConsumerCount,
        calibratedGain: override?.calibratedGain ?? currentCalibratedGain,
        recentTrials: [...recentTrials],
        warnings: [...warnings],
        errors: [...errors],
      });
    };

    let boundSession: BoundLoopbackSessionHandle | null = null;
    let tester: PhysicalLoopbackLatencyTester | null = null;
    let baselineProfile: PerformanceProfileId = controller.getPerformanceProfile();
    let profileModifiedDuringRun = false;

    const initialReconstructCount = controller.getReconstructCount?.() ?? 0;

    try {
      // ============================================================
      // PHASE 3: PREPARACIÓN AUTOMÁTICA
      // ============================================================
      emitTelemetry({ phase: 'preparing' });
      const diagBefore = controller.getDiagnostics();
      const safetyBefore = controller.checkSafety();
      const reinitBefore = controller.getControlledReinitStatus();
      baselineProfile = controller.getPerformanceProfile();

      currentCtx = await controller.getMainAudioContext();
      this.assertNotAborted();

      if (currentCtx && currentCtx.state === 'suspended' && typeof currentCtx.resume === 'function') {
        try {
          await currentCtx.resume();
        } catch {
          // handled explicitly below by context running check
        }
      }

      const diag = controller.getDiagnostics();
      currentCtxLogicalId = getLogicalAudioContextId(currentCtx);
      const selectedIn = pickSelectedInput(diag, options.inputDeviceId);
      const selectedOutId = diag.audioEngine.selectedOutputDeviceId ?? 'default';
      const outObj = diag.detectedOutputs.find((d) => d.deviceId === selectedOutId);
      const selectedOutLabel =
        outObj?.label ??
        (selectedOutId !== 'default' ? selectedOutId : 'Salida predeterminada del sistema');

      const sharedManager = controller.getSharedMediaStreamManager?.();
      const preManagedStreams = sharedManager?.listManagedStreams() ?? [];
      const orphanRecordsBefore = preManagedStreams.filter(
        (m) =>
          !m.active ||
          !isMediaStreamLive(m.stream) ||
          (m.consumers.size === 0 && !m.ownerActive) ||
          m.ownerRole === 'loopback-tester'
      );

      const ctxRunning = Boolean(currentCtx && currentCtx.state === 'running');
      const ctxSampleRate =
        currentCtx?.sampleRate && Number.isFinite(currentCtx.sampleRate) ? currentCtx.sampleRate : 0;
      const sampleRateValid =
        ctxSampleRate > 0 &&
        diag.audioEngine.deviceSampleRate > 0 &&
        Math.abs(ctxSampleRate - diag.audioEngine.deviceSampleRate) <= 1;

      const audioBoxAvailable = diag.detectedInputs.some(
        (d) => !d.isVirtual && /audiobox|presonus/i.test(`${d.label} ${d.profileName ?? ''}`)
      );

      const sharedCompat = controller.inspectSharedStreamCompatibility
        ? controller.inspectSharedStreamCompatibility({
            deviceId: selectedIn.deviceId,
            minChannels: inputChannelIndex + 1,
            requiredSampleRate: ctxSampleRate > 0 ? ctxSampleRate : diag.audioEngine.deviceSampleRate,
            requireRawCaptureConstraints: true,
          })
        : sharedManager
          ? sharedManager.inspectCompatibility({
              deviceId: selectedIn.deviceId,
              minChannels: inputChannelIndex + 1,
              requiredSampleRate:
                ctxSampleRate > 0 ? ctxSampleRate : diag.audioEngine.deviceSampleRate,
              ownerRoleFilter: 'audio-engine',
              requireRawCaptureConstraints: true,
            })
          : {
              compatible: false,
              entry: null,
              reason: 'no-active-stream' as const,
              detail: 'No está disponible la inspección de streams compartidos de AudioEngine.',
            };

      const sharedEntry = sharedCompat.entry;
      const sharedEntryLive = Boolean(sharedEntry && isMediaStreamLive(sharedEntry.stream));
      if (sharedEntry) {
        currentStreamId = sharedEntry.streamId;
        currentStreamReadyState =
          sharedEntry.stream.getAudioTracks?.()?.[0]?.readyState ?? (sharedEntryLive ? 'live' : 'ended');
        currentConsumerCount = sharedEntry.consumers.size;
      }

      const ioDevicesValid =
        diag.environment.mediaDevicesAvailable &&
        diag.environment.permissionState !== 'denied' &&
        diag.detectedInputs.some((d) => !d.isVirtual) &&
        selectedIn.deviceId !== '';

      const workletInitialized = diag.audioEngine.backend === 'audioworklet';
      const noPendingRebuild =
        !reinitBefore.requiresControlledReinit &&
        !diag.audioEngine.latencyBreakdown.latencyHintRebuildPending;

      const checks: PreparationCheckItem[] = [
        {
          id: 'transport-stop',
          label: 'Transporte en STOP',
          passed: safetyBefore.transportState === 'STOP',
          detail:
            safetyBefore.transportState === 'STOP'
              ? 'Transporte detenido en STOP.'
              : `Transporte en estado ${safetyBefore.transportState}.`,
        },
        {
          id: 'no-recording',
          label: 'Ninguna grabación activa',
          passed: !safetyBefore.recordingActive,
          detail: !safetyBefore.recordingActive
            ? 'Sin grabación en curso.'
            : 'Hay una grabación o mixdown activo.',
        },
        {
          id: 'no-playback',
          label: 'Ninguna reproducción activa',
          passed: !safetyBefore.playbackActive,
          detail: !safetyBefore.playbackActive
            ? 'Sin reproducción activa.'
            : 'Hay reproducción activa en transporte principal o secundario.',
        },
        {
          id: 'monitors-off',
          label: 'MON OFF en todos los canales',
          passed: safetyBefore.activeMonitorChannels.length === 0,
          detail:
            safetyBefore.activeMonitorChannels.length === 0
              ? 'Todos los canales con MON OFF.'
              : `MON ON activo en CH ${safetyBefore.activeMonitorChannels.join(', ')}.`,
        },
        {
          id: 'aux-loopback-off',
          label: 'AUX loopback desactivado',
          passed: !safetyBefore.auxLoopbackActive,
          detail: !safetyBefore.auxLoopbackActive
            ? 'AUX loopback apagado.'
            : 'AUX loopback interno activo.',
        },
        {
          id: 'audiocontext-running',
          label: 'AudioContext principal disponible y running',
          passed: ctxRunning,
          detail: currentCtx
            ? `AudioContext ${currentCtxLogicalId} en estado "${currentCtx.state}".`
            : 'AudioContext principal no inicializado.',
        },
        {
          id: 'audioworklet-ready',
          label: 'Backend AudioWorklet inicializado',
          passed: workletInitialized,
          detail: `Backend activo: ${diag.audioEngine.backend}.`,
        },
        {
          id: 'sample-rates-valid',
          label: 'Frecuencia de contexto y dispositivo',
          passed: sampleRateValid,
          detail: `AudioContext ${ctxSampleRate} Hz · Dispositivo ${diag.audioEngine.deviceSampleRate} Hz · Proyecto ${diag.audioEngine.projectSampleRate} Hz.`,
        },
        {
          id: 'io-devices-valid',
          label: 'Dispositivo de entrada y salida válidos',
          passed: ioDevicesValid,
          detail: ioDevicesValid
            ? `Entrada "${selectedIn.label}" → Salida "${selectedOutLabel}".`
            : 'Permiso o dispositivos de entrada/salida inválidos o ausentes.',
        },
        {
          id: 'audiobox-go-available',
          label: 'AudioBox GO disponible',
          passed: requireAudioBoxGo ? audioBoxAvailable : true,
          detail: audioBoxAvailable
            ? `PreSonus AudioBox GO detectada (${selectedIn.label}).`
            : 'No se detectó la interfaz PreSonus AudioBox GO en las entradas enumeradas.',
        },
        {
          id: 'input-stream-live',
          label: 'Stream de entrada compartido vivo',
          passed: sharedCompat.compatible ? sharedEntryLive : Boolean(options.allowIndependentStream),
          detail: sharedCompat.compatible && sharedEntry
            ? `Stream ${sharedEntry.streamId} en estado live.`
            : options.allowIndependentStream
              ? 'Sin stream compartido vivo; usuario autorizó captura diagnóstica independiente.'
              : sharedCompat.detail,
        },
        {
          id: 'stream-engine-compatible',
          label: 'Compatibilidad del stream con el motor',
          passed: sharedCompat.compatible ? true : Boolean(options.allowIndependentStream),
          detail: sharedCompat.compatible
            ? `Compatible (${sharedEntry?.channelCount ?? '?'} ch, ${sharedEntry?.sampleRate ?? ctxSampleRate} Hz, sin echoCancellation).`
            : options.allowIndependentStream
              ? `Stream compartido no compatible (${sharedCompat.reason}); se abrirá captura independiente autorizada.`
              : sharedCompat.detail,
        },
        {
          id: 'no-pending-rebuild',
          label: 'Ausencia de reconstrucciones pendientes',
          passed: noPendingRebuild,
          detail: noPendingRebuild
            ? `Sin reinicialización pendiente (hint aplicado="${reinitBefore.appliedLatencyHint ?? 'N/D'}").`
            : `Reconstrucción pendiente: ${reinitBefore.reason ?? 'perfil diferente al AudioContext vigente'}.`,
        },
        {
          id: 'no-orphan-resources',
          label: 'Ausencia de recursos huérfanos',
          passed: orphanRecordsBefore.length === 0,
          detail:
            orphanRecordsBefore.length === 0
              ? '0 streams huérfanos o sesiones diagnósticas previas colgadas.'
              : `Se detectaron ${orphanRecordsBefore.length} recurso(s) huérfano(s)/previo(s): ${orphanRecordsBefore.map((o) => o.streamId).join(', ')}.`,
        },
      ];

      if (diag.audioEngine.srcActive) {
        pushWarning(
          `SRC activo entre dispositivo (${diag.audioEngine.deviceSampleRate} Hz) y sesión (${diag.audioEngine.projectSampleRate} Hz).`
        );
      }
      if (diag.audioEngine.outputSinkWarning) {
        pushWarning(diag.audioEngine.outputSinkWarning);
      }

      const baselineEngineStreamIds = controller.getEngineOpenStreamIds?.()
        ? [...controller.getEngineOpenStreamIds()]
        : [];

      const nonStreamBlockers = checks.filter(
        (c) => c.id !== 'input-stream-live' && c.id !== 'stream-engine-compatible' && !c.passed
      );

      const requiresIndependentConsent =
        !sharedCompat.compatible && !options.allowIndependentStream;

      const preparation: PreparationResult = {
        passed: checks.every((c) => c.passed),
        requiresIndependentConsent,
        incompatibilityReason: !sharedCompat.compatible
          ? sharedCompat.reason === 'compatible-shared-stream'
            ? 'no-active-stream'
            : sharedCompat.reason
          : null,
        incompatibilityDetail: !sharedCompat.compatible ? sharedCompat.detail : null,
        checks,
        sharedStreamReusePossible: sharedCompat.compatible,
        audioContextLogicalId: currentCtxLogicalId,
        audioContextState:
          (currentCtx?.state as AudioContextState | undefined) ?? 'uninitialized',
        audioBackend: diag.audioEngine.backend,
        deviceSampleRate: diag.audioEngine.deviceSampleRate,
        projectSampleRate: diag.audioEngine.projectSampleRate,
        selectedInputDeviceId: selectedIn.deviceId,
        selectedInputDeviceLabel: selectedIn.label,
        selectedOutputDeviceId: selectedOutId,
        selectedOutputDeviceLabel: selectedOutLabel,
        audioBoxDetected: audioBoxAvailable,
        baselineProfile,
        baselineAppliedLatencyHint: reinitBefore.appliedLatencyHint,
        baselineEngineStreamIds,
        baselineSharedEntry: sharedEntry
          ? {
              streamId: sharedEntry.streamId,
              consumerCount: sharedEntry.consumers.size,
              channelCount: sharedEntry.channelCount,
              sampleRate: sharedEntry.sampleRate,
              trackReadyState:
                sharedEntry.stream.getAudioTracks?.()?.[0]?.readyState ?? 'live',
            }
          : null,
        warnings: [...warnings],
        error: null,
      };

      // If hardware/safety/context prerequisites fail, abort preparation immediately (never prompt consent on broken state)
      if (nonStreamBlockers.length > 0) {
        const errorMsg = nonStreamBlockers.map((b) => `${b.label}: ${b.detail}`).join(' | ');
        preparation.passed = false;
        preparation.error = errorMsg;
        pushError(errorMsg);
        emitTelemetry({ phase: 'failed' });
        return {
          kind: 'report',
          report: this.buildEarlyFailureReport({
            runId,
            startedAtIso,
            durationMs: Date.now() - startedMs,
            executionStatus: 'FALLIDO',
            abortReason: errorMsg,
            independentStreamAuthorizedByUser: Boolean(options.allowIndependentStream),
            preparation,
            calibration: null,
            diag,
            reinitStatus: reinitBefore,
            ctx: currentCtx,
            warnings,
            errors,
          }),
        };
      }

      // MANDATORY CONDITION (Section 3): If AudioEngine stream cannot be shared safely and user has NOT authorized
      // independent fallback yet, stop BEFORE calling getUserMedia and ask user explicitly.
      if (requiresIndependentConsent) {
        currentPhase = 'awaiting-consent';
        emitTelemetry({
          phase: 'awaiting-consent',
          streamAcquisitionMode: 'unacquired',
        });
        return {
          kind: 'consent-required',
          incompatibilityReason:
            preparation.incompatibilityReason ?? 'no-active-stream',
          incompatibilityDetail:
            preparation.incompatibilityDetail ??
            'No existe un MediaStream compartido compatible en AudioEngine.',
          preparation,
        };
      }

      if (!sharedCompat.compatible && options.allowIndependentStream) {
        pushWarning(
          `Stream compartido de AudioEngine no utilizable (${sharedCompat.detail}). Continuando en modalidad independiente autorizada explícitamente.`
        );
      }

      // Check Context presence cleanly
      const mainCtx = currentCtx!;
      const lb = diag.audioEngine.latencyBreakdown;
      const streamInvCount = baselineEngineStreamIds.length;

      tester = options.testerFactory
        ? options.testerFactory()
        : new PhysicalLoopbackLatencyTester();
      this.activeTester = tester;

      // Open ONE persistent bound session (shared lease OR explicitly consented independent stream + isolated graph)
      try {
        boundSession = await tester.openBoundLoopbackSession({
          audioContext: mainCtx,
          experimentMode: 'mode-a-stable',
          performanceProfile: diag.audioEngine.performanceProfile,
          requestedLatencyHint: lb.requestedLatencyHint,
          appliedLatencyHint: lb.appliedLatencyHint,
          audioBackend: diag.audioEngine.backend,
          inputDeviceId: selectedIn.deviceId,
          inputDeviceLabel: selectedIn.label,
          inputChannelIndex,
          outputDeviceId: selectedOutId,
          outputDeviceLabel: selectedOutLabel,
          availableOutputDevicesCount: diag.detectedOutputs.length,
          outputChannelIndex,
          outputSinkApplied: diag.audioEngine.outputSinkApplied,
          outputSinkWarning: diag.audioEngine.outputSinkWarning,
          engineOpenStreamIds: baselineEngineStreamIds,
          engineStreamsForSelectedDeviceCount: streamInvCount,
          getEngineOpenStreamIds: controller.getEngineOpenStreamIds,
          acquireSharedInputStream: controller.acquireSharedInputStream,
          sharedStreamManager: sharedManager,
          allowIndependentFallback: Boolean(options.allowIndependentStream),
          trialCount: trialsPerRound,
          outputGain: clampGain(options.initialProbeGain ?? 0.12),
          probeDurationMs: options.probeDurationMs,
          captureWindowMs: options.captureWindowMs,
          interTrialPauseMs: options.interTrialPauseMs,
          stabilizationWindowMs,
          safetyCheck: buildSafetyClosure(controller),
          createWorkletNode: options.createWorkletNode,
          mediaDevices: options.mediaDevices,
          workletModuleUrl: options.workletModuleUrl,
        });
      } catch (openErr) {
        if (openErr instanceof SharedStreamConsentRequiredError) {
          currentPhase = 'awaiting-consent';
          preparation.requiresIndependentConsent = true;
          preparation.incompatibilityReason = openErr.reason;
          preparation.incompatibilityDetail = openErr.detail;
          emitTelemetry({ phase: 'awaiting-consent' });
          return {
            kind: 'consent-required',
            incompatibilityReason: openErr.reason,
            incompatibilityDetail: openErr.detail,
            preparation,
          };
        }
        throw openErr;
      }

      this.assertNotAborted();

      currentStreamId = boundSession.streamId;
      currentStreamReadyState = boundSession.isStreamLive() ? 'live' : 'ended';
      currentAcquisitionMode = boundSession.acquisitionMode;
      currentConsumerCount = boundSession.getConsumerCount() ?? null;

      // ============================================================
      // PHASE 4: FASE DE SEGURIDAD Y CALIBRACIÓN AUTOMÁTICA
      // ============================================================
      currentPhase = 'safety-calibration';
      emitTelemetry({ phase: 'safety-calibration', roundIndex: 0, trialIndex: 0 });

      const preflight = await boundSession.runStabilizationAndNoiseCheck({
        stabilizationWindowMs,
        inputChannelIndex,
        onProgress: (p: PhysicalLoopbackProgress) => {
          emitTelemetry({
            phase: 'safety-calibration',
            phaseLabel:
              p.phase === 'stabilizing'
                ? `Calibración — estabilizando ruta (${p.stabilizationTargetMs ?? stabilizationWindowMs} ms)`
                : 'Calibración — verificando piso de ruido',
          });
        },
      });
      this.assertNotAborted();

      const calibrationSteps: SafetyCalibrationStep[] = [];
      let calGain = clampGain(options.initialProbeGain ?? 0.12);
      const initialProbeGain = calGain;
      let clippingDetected = preflight.noiseFloor.clipped;
      let feedbackRiskDetected = false;
      let calibrationPassed = false;
      let calibrationAbortReason: string | null = null;

      if (!preflight.stabilization.confirmed) {
        calibrationAbortReason =
          preflight.stabilization.note ??
          'La ruta de loopback no confirmó flujo estable durante la calibración.';
      } else if (preflight.noiseFloor.clipped || preflight.noiseFloor.excessiveNoise) {
        calibrationAbortReason = `Piso de ruido excesivo o saturación previa sin emitir impulso (RMS=${preflight.noiseFloor.rms.toFixed(4)}, pico=${preflight.noiseFloor.peak.toFixed(4)}). Verificá la ganancia física de entrada.`;
      } else {
        for (let stepIdx = 1; stepIdx <= 5; stepIdx++) {
          this.assertNotAborted();
          const probeTrial: PhysicalLoopbackTrialResult =
            await boundSession.emitSingleProbeCheck({
              trialIndex: stepIdx,
              outputGain: calGain,
              probeDurationMs: options.probeDurationMs,
              captureWindowMs: options.captureWindowMs,
              inputChannelIndex,
              outputChannelIndex,
              noiseFloor: preflight.noiseFloor,
              safetyCheck: buildSafetyClosure(controller),
            });

          recentTrials.push({
            roundLabel: 'Calibración',
            roundIndex: 0,
            trialIndex: stepIdx,
            roundTripMs: probeTrial.valid ? probeTrial.roundTripMs : null,
            correlation: probeTrial.correlation,
            capturePeak: probeTrial.capturePeak,
            valid: probeTrial.valid,
            invalidReason: probeTrial.invalidReason,
          });

          const tooHot = probeTrial.clipped || probeTrial.capturePeak >= CLIPPING_PEAK_CEILING;
          const feedbackLike = probeTrial.invalidReason === 'ambiguous-peak';
          const tooQuiet =
            probeTrial.invalidReason === 'no-signal' ||
            probeTrial.capturePeak < MIN_SIGNAL_PEAK;

          if (feedbackLike) {
            feedbackRiskDetected = true;
            calibrationAbortReason =
              'Riesgo de realimentación o ecos múltiples detectado durante calibración (picos ambiguos). Verificá MIX al 100% Playback y MON OFF.';
            calibrationSteps.push({
              stepIndex: stepIdx,
              probeGain: calGain,
              capturePeak: probeTrial.capturePeak,
              correlation: probeTrial.correlation,
              clipped: probeTrial.clipped,
              valid: probeTrial.valid,
              invalidReason: probeTrial.invalidReason,
              action: 'abort',
              detail: calibrationAbortReason,
            });
            break;
          }

          if (tooHot) {
            clippingDetected = true;
            const nextGain = clampGain(calGain * 0.55);
            if (calGain <= MIN_GENERATOR_GAIN + 0.002 || nextGain >= calGain - 0.002) {
              calibrationAbortReason = `Clipping persistente (pico=${probeTrial.capturePeak.toFixed(3)}) incluso al nivel mínimo del generador (${MIN_GENERATOR_GAIN}). Reducí el Gain físico de entrada de la interfaz.`;
              calibrationSteps.push({
                stepIndex: stepIdx,
                probeGain: calGain,
                capturePeak: probeTrial.capturePeak,
                correlation: probeTrial.correlation,
                clipped: true,
                valid: false,
                invalidReason: probeTrial.invalidReason ?? 'clipped',
                action: 'abort',
                detail: calibrationAbortReason,
              });
              break;
            }
            calibrationSteps.push({
              stepIndex: stepIdx,
              probeGain: calGain,
              capturePeak: probeTrial.capturePeak,
              correlation: probeTrial.correlation,
              clipped: true,
              valid: false,
              invalidReason: probeTrial.invalidReason ?? 'clipped',
              action: 'attenuate',
              detail: `Pico alto (${probeTrial.capturePeak.toFixed(3)}); atenuando generador ${calGain.toFixed(3)} → ${nextGain.toFixed(3)}.`,
            });
            calGain = nextGain;
            emitTelemetry({ calibratedGain: calGain });
            continue;
          }

          if (tooQuiet) {
            const nextGain = clampGain(calGain * 1.65);
            if (calGain >= MAX_GENERATOR_GAIN - 0.002 || nextGain <= calGain + 0.002) {
              calibrationAbortReason = `Sin señal loopback utilizable (pico=${probeTrial.capturePeak.toFixed(3)}) al límite seguro del generador (${MAX_GENERATOR_GAIN}). Verificá cable Main Out 1/L → Entrada 1 y perilla MIX.`;
              calibrationSteps.push({
                stepIndex: stepIdx,
                probeGain: calGain,
                capturePeak: probeTrial.capturePeak,
                correlation: probeTrial.correlation,
                clipped: false,
                valid: false,
                invalidReason: probeTrial.invalidReason ?? 'no-signal',
                action: 'abort',
                detail: calibrationAbortReason,
              });
              break;
            }
            calibrationSteps.push({
              stepIndex: stepIdx,
              probeGain: calGain,
              capturePeak: probeTrial.capturePeak,
              correlation: probeTrial.correlation,
              clipped: false,
              valid: false,
              invalidReason: probeTrial.invalidReason ?? 'no-signal',
              action: 'boost',
              detail: `Señal débil (${probeTrial.capturePeak.toFixed(3)}); incrementando generador ${calGain.toFixed(3)} → ${nextGain.toFixed(3)}.`,
            });
            calGain = nextGain;
            emitTelemetry({ calibratedGain: calGain });
            continue;
          }

          if (!probeTrial.valid) {
            calibrationAbortReason =
              probeTrial.invalidDetail ??
              `La señal de calibración no resultó válida (${probeTrial.invalidReason ?? 'desconocido'}).`;
            calibrationSteps.push({
              stepIndex: stepIdx,
              probeGain: calGain,
              capturePeak: probeTrial.capturePeak,
              correlation: probeTrial.correlation,
              clipped: probeTrial.clipped,
              valid: false,
              invalidReason: probeTrial.invalidReason,
              action: 'abort',
              detail: calibrationAbortReason,
            });
            break;
          }

          calibrationPassed = true;
          calibrationSteps.push({
            stepIndex: stepIdx,
            probeGain: calGain,
            capturePeak: probeTrial.capturePeak,
            correlation: probeTrial.correlation,
            clipped: false,
            valid: true,
            invalidReason: null,
            action: 'accepted',
            detail: `Nivel calibrado seguro: gain=${calGain.toFixed(3)}, pico=${probeTrial.capturePeak.toFixed(3)}, r=${probeTrial.correlation.toFixed(3)}.`,
          });
          break;
        }
      }

      if (!calibrationPassed && !calibrationAbortReason) {
        calibrationAbortReason = 'La calibración no convergió dentro del máximo de intentos.';
      }

      currentCalibratedGain = calGain;

      const calibrationResult: SafetyCalibrationResult = {
        passed: calibrationPassed,
        routeVerified: preflight.stabilization.confirmed && !feedbackRiskDetected,
        initialProbeGain,
        calibratedGain: calGain,
        minAllowedGain: MIN_GENERATOR_GAIN,
        maxAllowedGain: MAX_GENERATOR_GAIN,
        noiseFloorRms: preflight.noiseFloor.rms,
        noiseFloorPeak: preflight.noiseFloor.peak,
        clippingDetected,
        feedbackRiskDetected,
        steps: calibrationSteps,
        abortReason: calibrationAbortReason,
      };

      if (!calibrationPassed) {
        const calErr = calibrationAbortReason ?? 'Fallo de calibración de seguridad.';
        pushError(calErr);
        boundSession.release();
        const integrity = await this.evaluateIntegrity(controller, boundSession, {
          baselineCtx: mainCtx,
          baselineCtxLogicalId: currentCtxLogicalId,
          baselineProfile,
          baselineSampleRate: diag.audioEngine.projectSampleRate,
          baselineEngineStreamIds,
          baselineSharedEntry: preparation.baselineSharedEntry,
          initialReconstructCount,
        });
        emitTelemetry({ phase: 'failed' });
        return {
          kind: 'report',
          report: this.buildCompleteReport({
            runId,
            startedAtIso,
            durationMs: Date.now() - startedMs,
            executionStatus: 'FALLIDO',
            abortReason: calErr,
            acquisitionModeUsed: boundSession.acquisitionMode,
            independentStreamAuthorizedByUser: Boolean(options.allowIndependentStream),
            preparation,
            calibration: calibrationResult,
            diag,
            reinitStatus: reinitBefore,
            ctx: mainCtx,
            initialStreamId: boundSession.streamId,
            initialConsumerCount: preparation.baselineSharedEntry?.consumerCount ?? null,
            reuseTest: null,
            persistenceTest: null,
            postTestSummary: null,
            integrity,
            warnings,
            errors,
          }),
        };
      }

      // ============================================================
      // PHASE 5: PRUEBA A — REUTILIZACIÓN DE STREAM Y ESTABILIDAD BASE (3×5)
      // ============================================================
      currentPhase = 'test-a-reuse';
      const reuseTest = await this.runThreeByFivePhase({
        phase: 'test-a-reuse',
        prefix: 'A',
        roundCount,
        trialsPerRound,
        interRoundPauseMs,
        stabilizationWindowMs,
        calibratedGain: calGain,
        session: boundSession,
        baselineCtx: mainCtx,
        baselineCtxLogicalId: currentCtxLogicalId,
        controller,
        recentTrials,
        pushWarning,
        emitTelemetry: (partial) => {
          currentRoundIndex = partial.roundIndex ?? currentRoundIndex;
          currentTotalRounds = partial.totalRounds ?? currentTotalRounds;
          currentTrialIndex = partial.trialIndex ?? currentTrialIndex;
          emitTelemetry(partial);
        },
        assertNotAborted: () => this.assertNotAborted(),
        sleep: (ms) => boundSession!.sleepCancellable(ms),
      });

      if (reuseTest.validRounds < roundCount || reuseTest.unexpectedContextRebuildDetected) {
        const reasonA =
          reuseTest.error ??
          `Prueba A incompleta (${reuseTest.validRounds}/${roundCount} rondas válidas).`;
        pushError(reasonA);
      }

      // ============================================================
      // PHASE 6: PRUEBA B — CAMBIO DE PERFIL SIN RECONSTRUCCIÓN INDEBIDA
      // ============================================================
      currentPhase = 'test-b-persistence';
      emitTelemetry({
        phase: 'test-b-persistence',
        roundIndex: 0,
        totalRounds: 0,
        trialIndex: 0,
        totalTrials: 0,
      });

      const persistenceTest = await this.runPersistenceTest({
        controller,
        session: boundSession,
        baselineCtx: mainCtx,
        baselineCtxLogicalId: currentCtxLogicalId,
        baselineProfile,
        baselineAppliedLatencyHint: reinitBefore.appliedLatencyHint,
        initialReconstructCount,
        assertNotAborted: () => this.assertNotAborted(),
        onProfileModified: () => {
          profileModifiedDuringRun = true;
        },
        pushWarning,
        pushError,
      });

      profileModifiedDuringRun =
        controller.getPerformanceProfile() !== baselineProfile;

      // Refresh stream telemetry after Prueba B
      currentStreamReadyState = boundSession.isStreamLive() ? 'live' : 'ended';
      currentConsumerCount = boundSession.getConsumerCount() ?? null;

      // ============================================================
      // PHASE 7: PRUEBA C — POST-CAMBIO DE PERFIL (3×5, mismos recursos)
      // ============================================================
      currentPhase = 'test-c-post';
      const postTestSummary = await this.runThreeByFivePhase({
        phase: 'test-c-post',
        prefix: 'C',
        roundCount,
        trialsPerRound,
        interRoundPauseMs,
        stabilizationWindowMs,
        calibratedGain: calGain,
        session: boundSession,
        baselineCtx: mainCtx,
        baselineCtxLogicalId: currentCtxLogicalId,
        controller,
        recentTrials,
        pushWarning,
        emitTelemetry: (partial) => {
          currentRoundIndex = partial.roundIndex ?? currentRoundIndex;
          currentTotalRounds = partial.totalRounds ?? currentTotalRounds;
          currentTrialIndex = partial.trialIndex ?? currentTrialIndex;
          emitTelemetry(partial);
        },
        assertNotAborted: () => this.assertNotAborted(),
        sleep: (ms) => boundSession!.sleepCancellable(ms),
      });

      // Release diagnostic session nodes and leases BEFORE Phase 8 Integrity Validation
      const capturedAcqMode = boundSession.acquisitionMode;
      const capturedInitialStreamId = boundSession.streamId;
      boundSession.release();

      // Ensure baseline profile is restored before integrity validation
      if (controller.getPerformanceProfile() !== baselineProfile) {
        await controller.setPerformanceProfile(baselineProfile);
        profileModifiedDuringRun = false;
      }

      // ============================================================
      // PHASE 8: VALIDACIÓN DE INTEGRIDAD POSTERIOR
      // ============================================================
      currentPhase = 'integrity-check';
      emitTelemetry({
        phase: 'integrity-check',
        streamConsumerCount: controller.getSharedMediaStreamManager?.()?.getConsumerCount(
          capturedInitialStreamId ?? ''
        ) ?? null,
      });

      const integrity = await this.evaluateIntegrity(controller, boundSession, {
        baselineCtx: mainCtx,
        baselineCtxLogicalId: currentCtxLogicalId,
        baselineProfile,
        baselineSampleRate: diag.audioEngine.projectSampleRate,
        baselineEngineStreamIds,
        baselineSharedEntry: preparation.baselineSharedEntry,
        initialReconstructCount,
      });

      const overallFailed =
        !reuseTest.completed ||
        reuseTest.validRounds < roundCount ||
        !persistenceTest.passed ||
        !postTestSummary.completed ||
        postTestSummary.validRounds < roundCount ||
        !integrity.passed;

      const report = this.buildCompleteReport({
        runId,
        startedAtIso,
        durationMs: Date.now() - startedMs,
        executionStatus: overallFailed ? 'FALLIDO' : 'COMPLETADO',
        abortReason: overallFailed ? errors[0] ?? 'Al menos una verificación falló.' : null,
        acquisitionModeUsed: capturedAcqMode,
        independentStreamAuthorizedByUser: Boolean(options.allowIndependentStream),
        preparation,
        calibration: calibrationResult,
        diag,
        reinitStatus: reinitBefore,
        ctx: mainCtx,
        initialStreamId: capturedInitialStreamId,
        initialConsumerCount: preparation.baselineSharedEntry?.consumerCount ?? null,
        reuseTest,
        persistenceTest,
        postTestSummary,
        integrity,
        warnings,
        errors,
      });

      currentPhase = report.conclusion.overallStatus === 'FALLIDO' ? 'failed' : 'completed';
      emitTelemetry({ phase: currentPhase });
      return { kind: 'report', report };
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : String(err ?? 'Error inesperado durante la validación.');
      pushError(msg);

      if (boundSession && !boundSession.isReleased()) {
        boundSession.release();
      }
      if (profileModifiedDuringRun && controller.getPerformanceProfile() !== baselineProfile) {
        try {
          await controller.setPerformanceProfile(baselineProfile);
        } catch {
          // ignore restore error on abort
        }
      }

      const diagAfter = controller.getDiagnostics();
      const reinitAfter = controller.getControlledReinitStatus();
      const ctxAfter = await controller.getMainAudioContext();
      const integrityAfterAbort =
        currentCtx !== null
          ? await this.evaluateIntegrity(controller, boundSession, {
              baselineCtx: currentCtx,
              baselineCtxLogicalId: currentCtxLogicalId,
              baselineProfile,
              baselineSampleRate: diagAfter.audioEngine.projectSampleRate,
              baselineEngineStreamIds: controller.getEngineOpenStreamIds?.()
                ? [...controller.getEngineOpenStreamIds()]
                : [],
              baselineSharedEntry: null,
              initialReconstructCount,
            })
          : null;

      const isAborted = this.aborted;
      emitTelemetry({ phase: isAborted ? 'aborted' : 'failed' });

      const dummyPrep: PreparationResult = {
        passed: false,
        requiresIndependentConsent: false,
        incompatibilityReason: null,
        incompatibilityDetail: null,
        checks: [],
        sharedStreamReusePossible: false,
        audioContextLogicalId: currentCtxLogicalId,
        audioContextState:
          (ctxAfter?.state as AudioContextState | undefined) ?? 'uninitialized',
        audioBackend: diagAfter.audioEngine.backend,
        deviceSampleRate: diagAfter.audioEngine.deviceSampleRate,
        projectSampleRate: diagAfter.audioEngine.projectSampleRate,
        selectedInputDeviceId: options.inputDeviceId ?? 'default',
        selectedInputDeviceLabel: 'Entrada seleccionada',
        selectedOutputDeviceId: diagAfter.audioEngine.selectedOutputDeviceId ?? 'default',
        selectedOutputDeviceLabel: 'Salida',
        audioBoxDetected: false,
        baselineProfile,
        baselineAppliedLatencyHint: reinitAfter.appliedLatencyHint,
        baselineEngineStreamIds: [],
        baselineSharedEntry: null,
        warnings: [...warnings],
        error: msg,
      };

      return {
        kind: 'report',
        report: this.buildEarlyFailureReport({
          runId,
          startedAtIso,
          durationMs: Date.now() - startedMs,
          executionStatus: isAborted ? 'ABORTADO' : 'FALLIDO',
          abortReason: msg,
          independentStreamAuthorizedByUser: Boolean(options.allowIndependentStream),
          preparation: dummyPrep,
          calibration: null,
          diag: diagAfter,
          reinitStatus: reinitAfter,
          ctx: ctxAfter,
          integrity: integrityAfterAbort,
          warnings,
          errors,
        }),
      };
    } finally {
      this.activeSleepReject = null;
      if (boundSession && !boundSession.isReleased()) {
        boundSession.release();
      }
      tester?.dispose();
      this.activeTester = null;
      this.active = false;
    }
  }

  private async runThreeByFivePhase(args: {
    phase: 'test-a-reuse' | 'test-c-post';
    prefix: 'A' | 'C';
    roundCount: number;
    trialsPerRound: number;
    interRoundPauseMs: number;
    stabilizationWindowMs: number;
    calibratedGain: number;
    session: BoundLoopbackSessionHandle;
    baselineCtx: AudioContext;
    baselineCtxLogicalId: string;
    controller: HardwareValidationController;
    recentTrials: ValidationTrialTelemetry[];
    pushWarning: (w: string) => void;
    emitTelemetry: (partial: Partial<HardwareValidationProgress>) => void;
    assertNotAborted: () => void;
    sleep: (ms: number) => Promise<void>;
  }): Promise<MultiRoundPhaseSummary> {
    const rounds: HardwareValidationRoundRecord[] = [];
    let unexpectedContextRebuildDetected = false;
    let streamDroppedDuringPhase = false;
    let phaseError: string | null = null;

    for (let r = 1; r <= args.roundCount; r++) {
      args.assertNotAborted();
      const roundCode = `${args.prefix}${r}`;

      const liveCtx = await args.controller.getMainAudioContext();
      if (!liveCtx || liveCtx !== args.baselineCtx) {
        unexpectedContextRebuildDetected = true;
      }
      if (!args.session.isStreamLive()) {
        streamDroppedDuringPhase = true;
        phaseError = `El MediaStream dejó de estar en estado live antes de la ronda ${roundCode}.`;
        break;
      }

      const freshDiag = args.controller.getDiagnostics();
      const lb = freshDiag.audioEngine.latencyBreakdown;
      const report = await args.session.runRound({
        experimentMode: 'mode-a-stable',
        roundIndex: r,
        totalRounds: args.roundCount,
        trialCount: args.trialsPerRound,
        outputGain: args.calibratedGain,
        runStabilizationDiscard: args.phase === 'test-a-reuse' && r === 1,
        stabilizationWindowMs: args.stabilizationWindowMs,
        performanceProfile: freshDiag.audioEngine.performanceProfile,
        requestedLatencyHint: lb.requestedLatencyHint,
        appliedLatencyHint: lb.appliedLatencyHint,
        audioBackend: freshDiag.audioEngine.backend,
        safetyCheck: buildSafetyClosure(args.controller),
        onProgress: (p: PhysicalLoopbackProgress) => {
          args.emitTelemetry({
            phase: args.phase,
            phaseLabel: `${PHASE_LABELS[args.phase]} · Ronda ${roundCode}`,
            roundIndex: r,
            totalRounds: args.roundCount,
            trialIndex: p.currentTrialIndex,
            totalTrials: args.trialsPerRound,
            streamConsumerCount: args.session.getConsumerCount() ?? null,
            streamReadyState: args.session.isStreamLive() ? 'live' : 'ended',
          });
        },
      });

      const recordedTrials = report.measurement?.trials ?? [];
      for (const t of recordedTrials) {
        args.recentTrials.push({
          roundLabel: roundCode,
          roundIndex: r,
          trialIndex: t.trialIndex,
          roundTripMs: t.valid ? t.roundTripMs : null,
          correlation: t.correlation,
          capturePeak: t.capturePeak,
          valid: t.valid,
          invalidReason: t.invalidReason,
        });
      }

      for (const w of report.warnings) {
        args.pushWarning(w);
      }

      rounds.push({
        phase: args.phase,
        roundCode,
        roundIndex: r,
        audioContextLogicalId: report.audioContextLogicalId,
        contextState: report.contextState,
        streamId: args.session.streamId,
        trackId: args.session.trackId,
        streamAcquisitionMode: args.session.acquisitionMode,
        streamConsumerCountAtCapture: report.streamConsumerCountAtCapture ?? null,
        nodesReused: !(args.phase === 'test-a-reuse' && r === 1),
        report,
      });

      args.emitTelemetry({
        phase: args.phase,
        roundIndex: r,
        totalRounds: args.roundCount,
        trialIndex: args.trialsPerRound,
        totalTrials: args.trialsPerRound,
        streamConsumerCount: args.session.getConsumerCount() ?? null,
        streamReadyState: args.session.isStreamLive() ? 'live' : 'ended',
      });

      if (report.audioContextLogicalId !== args.baselineCtxLogicalId) {
        unexpectedContextRebuildDetected = true;
      }

      if (r < args.roundCount) {
        args.emitTelemetry({
          phase: args.phase,
          phaseLabel: `${PHASE_LABELS[args.phase]} · Pausa ${args.interRoundPauseMs} ms tras ${roundCode}`,
          roundIndex: r,
          totalRounds: args.roundCount,
        });
        await args.sleep(args.interRoundPauseMs);
      }
    }

    const roundAveragesMs = rounds.map((r) =>
      r.report.status === 'MEDICIÓN COMPLETADA' && r.report.measurement?.valid
        ? r.report.measurement.averageRoundTripMs
        : null
    );
    const stats = computeRoundStats(roundAveragesMs);
    const distinctAudioContextIds = Array.from(
      new Set(rounds.map((r) => r.audioContextLogicalId))
    );
    const distinctStreamIds = Array.from(
      new Set(rounds.map((r) => r.streamId).filter((v): v is string => Boolean(v)))
    );

    const sameAudioContextAcrossRounds =
      !unexpectedContextRebuildDetected &&
      distinctAudioContextIds.length <= 1 &&
      (distinctAudioContextIds.length === 0 ||
        distinctAudioContextIds[0] === args.baselineCtxLogicalId);
    const sameStreamAcrossRounds = distinctStreamIds.length <= 1;

    return {
      completed:
        !phaseError &&
        !streamDroppedDuringPhase &&
        stats.validRounds === args.roundCount,
      requestedRounds: args.roundCount,
      validRounds: stats.validRounds,
      interRoundPauseMs: args.interRoundPauseMs,
      stabilizationWindowMs: args.stabilizationWindowMs,
      rounds,
      roundAveragesMs,
      overallAverageMs: stats.overallAverageMs,
      minRoundAverageMs: stats.minRoundAverageMs,
      maxRoundAverageMs: stats.maxRoundAverageMs,
      interRoundSpreadMs: stats.interRoundSpreadMs,
      interRoundStdDevMs: stats.interRoundStdDevMs,
      distinctAudioContextIds,
      distinctStreamIds,
      sameAudioContextAcrossRounds,
      sameStreamAcrossRounds,
      sameNodesAcrossRounds: true,
      streamDuplicatedBetweenRounds: distinctStreamIds.length > 1,
      unexpectedContextRebuildDetected,
      streamDroppedDuringPhase,
      warnings: Array.from(new Set(rounds.flatMap((r) => r.report.warnings))),
      error:
        phaseError ??
        (stats.validRounds === args.roundCount
          ? null
          : `Solo ${stats.validRounds} de ${args.roundCount} rondas válidas en ${args.phase}.`),
    };
  }

  private async runPersistenceTest(args: {
    controller: HardwareValidationController;
    session: BoundLoopbackSessionHandle;
    baselineCtx: AudioContext;
    baselineCtxLogicalId: string;
    baselineProfile: PerformanceProfileId;
    baselineAppliedLatencyHint: AudioContextLatencyCategory | null;
    initialReconstructCount: number;
    assertNotAborted: () => void;
    onProfileModified: () => void;
    pushWarning: (w: string) => void;
    pushError: (e: string) => void;
  }): Promise<PersistenceTestResult> {
    const sequence: Array<{ actionLabel: string; target: PerformanceProfileId }> =
      args.baselineProfile === 'balanced'
        ? [
            { actionLabel: 'BALANCED → LOW LATENCY', target: 'low-latency' },
            { actionLabel: 'LOW LATENCY → BALANCED (restaurar)', target: 'balanced' },
          ]
        : args.baselineProfile === 'low-latency'
          ? [
              { actionLabel: 'LOW LATENCY → BALANCED', target: 'balanced' },
              { actionLabel: 'BALANCED → LOW LATENCY (restaurar)', target: 'low-latency' },
            ]
          : [
              { actionLabel: `${args.baselineProfile.toUpperCase()} → BALANCED`, target: 'balanced' },
              { actionLabel: 'BALANCED → LOW LATENCY', target: 'low-latency' },
              {
                actionLabel: `LOW LATENCY → ${args.baselineProfile.toUpperCase()} (restaurar)`,
                target: args.baselineProfile,
              },
            ];

    const transitions: ProfilePersistenceStepResult[] = [];
    let zeroAudioContextRebuilds = true;
    let zeroNewStreamsOpened = true;
    let honestLatencyHintPolicyVerified = true;

    for (let idx = 0; idx < sequence.length; idx++) {
      args.assertNotAborted();
      const step = sequence[idx];
      const beforeStatus = args.controller.getControlledReinitStatus();
      const beforeCtx = await args.controller.getMainAudioContext();
      const beforeCtxId = getLogicalAudioContextId(beforeCtx);
      const beforeStreamIds = args.controller.getEngineOpenStreamIds?.()
        ? [...args.controller.getEngineOpenStreamIds()]
        : [];
      const beforeReconstruct = args.controller.getReconstructCount?.() ?? args.initialReconstructCount;

      args.onProfileModified();
      await args.controller.setPerformanceProfile(step.target);

      const afterStatus = args.controller.getControlledReinitStatus();
      const afterCtx = await args.controller.getMainAudioContext();
      const afterCtxId = getLogicalAudioContextId(afterCtx);
      const afterStreamIds = args.controller.getEngineOpenStreamIds?.()
        ? [...args.controller.getEngineOpenStreamIds()]
        : [];
      const afterReconstruct = args.controller.getReconstructCount?.() ?? beforeReconstruct;

      const expectedHint = resolvePerformanceProfile(step.target).audioContextLatencyHint;
      const sameInstance =
        Boolean(afterCtx) &&
        afterCtx === args.baselineCtx &&
        afterCtxId === args.baselineCtxLogicalId;
      const reconstructTriggered =
        !sameInstance || afterReconstruct > beforeReconstruct;

      const unexpectedNewStreams = afterStreamIds.filter(
        (id) => !beforeStreamIds.includes(id)
      );
      const streamLive = args.session.isStreamLive();
      const newStreamCreated = unexpectedNewStreams.length > 0;

      const expectedPending =
        args.baselineAppliedLatencyHint !== null &&
        expectedHint !== args.baselineAppliedLatencyHint;
      const appliedRemainedTrueToOriginal =
        afterStatus.appliedLatencyHint === args.baselineAppliedLatencyHint;
      const honestFlag =
        appliedRemainedTrueToOriginal &&
        afterStatus.requiresControlledReinit === expectedPending;

      if (!sameInstance || reconstructTriggered) {
        zeroAudioContextRebuilds = false;
        args.pushError(
          `Prueba B (${step.actionLabel}): se detectó reconstrucción indebida del AudioContext (${beforeCtxId} → ${afterCtxId}).`
        );
      }
      if (newStreamCreated || !streamLive) {
        zeroNewStreamsOpened = false;
        args.pushError(
          `Prueba B (${step.actionLabel}): alteración del MediaStream (nuevos=${unexpectedNewStreams.length}, live=${String(streamLive)}).`
        );
      }
      if (!honestFlag) {
        honestLatencyHintPolicyVerified = false;
        args.pushError(
          `Prueba B (${step.actionLabel}): desajuste en política honesta de latencyHint (esperado aplicado='${args.baselineAppliedLatencyHint}', obtenido='${afterStatus.appliedLatencyHint}'; pending esperado=${String(expectedPending)}, obtenido=${String(afterStatus.requiresControlledReinit)}).`
        );
      }

      const passed = sameInstance && !reconstructTriggered && !newStreamCreated && streamLive && honestFlag;
      transitions.push({
        stepIndex: idx + 1,
        actionLabel: step.actionLabel,
        targetProfile: step.target,
        requestedLatencyHint: expectedHint,
        appliedLatencyHintBefore: beforeStatus.appliedLatencyHint,
        appliedLatencyHintAfter: afterStatus.appliedLatencyHint,
        requiresControlledReinitExpected: expectedPending,
        requiresControlledReinitActual: afterStatus.requiresControlledReinit,
        honestPendingFlagMatches: honestFlag,
        audioContextIdBefore: beforeCtxId,
        audioContextIdAfter: afterCtxId,
        sameAudioContextInstance: sameInstance,
        reconstructTriggered,
        streamStillLive: streamLive,
        streamIdsBefore: beforeStreamIds,
        streamIdsAfter: afterStreamIds,
        newStreamCreated,
        passed,
        note: passed
          ? `AudioContext preservado (${afterCtxId}), appliedLatencyHint='${afterStatus.appliedLatencyHint ?? 'null'}', requiresControlledReinit=${String(afterStatus.requiresControlledReinit)}, sin nuevos streams.`
          : 'Falló la persistencia o la notificación honesta de latencyHint en esta transición.',
      });
    }

    const restoredOriginalProfile =
      args.controller.getPerformanceProfile() === args.baselineProfile;
    if (!restoredOriginalProfile) {
      args.pushWarning(
        `No se restauró automáticamente el perfil original (${args.baselineProfile}).`
      );
    }

    const passed =
      zeroAudioContextRebuilds &&
      zeroNewStreamsOpened &&
      honestLatencyHintPolicyVerified &&
      restoredOriginalProfile;

    return {
      completed: true,
      baselineProfile: args.baselineProfile,
      baselineAppliedLatencyHint: args.baselineAppliedLatencyHint,
      restoredOriginalProfile,
      transitions,
      zeroAudioContextRebuilds,
      zeroNewStreamsOpened,
      honestLatencyHintPolicyVerified,
      passed,
      warnings: [],
      error: passed
        ? null
        : 'La Prueba B detectó reconstrucción indebida, apertura de streams o reporte inexacto de latencyHint.',
    };
  }

  private async evaluateIntegrity(
    controller: HardwareValidationController,
    session: BoundLoopbackSessionHandle | null,
    baseline: {
      baselineCtx: AudioContext;
      baselineCtxLogicalId: string;
      baselineProfile: PerformanceProfileId;
      baselineSampleRate: number;
      baselineEngineStreamIds: string[];
      baselineSharedEntry: PreparationResult['baselineSharedEntry'];
      initialReconstructCount: number;
    }
  ): Promise<IntegrityValidationResult> {
    const ctxAfter = await controller.getMainAudioContext();
    const ctxAfterId = getLogicalAudioContextId(ctxAfter);
    const ctxStateAfter =
      (ctxAfter?.state as AudioContextState | undefined) ?? 'uninitialized';
    const safetyAfter = controller.checkSafety();
    const diagAfter = controller.getDiagnostics();
    const currentProfileAfter = controller.getPerformanceProfile();
    const engineStreamIdsAfter = controller.getEngineOpenStreamIds?.()
      ? [...controller.getEngineOpenStreamIds()]
      : [];
    const reconstructAfter =
      controller.getReconstructCount?.() ?? baseline.initialReconstructCount;

    const sharedManager = controller.getSharedMediaStreamManager?.();
    const managedAfter = sharedManager?.listManagedStreams() ?? [];
    const orphanAfter = managedAfter.filter(
      (m) =>
        !m.active ||
        !isMediaStreamLive(m.stream) ||
        (m.consumers.size === 0 && !m.ownerActive) ||
        m.ownerRole === 'loopback-tester'
    );

    const testerConsumersRemaining = managedAfter.reduce((acc, m) => {
      const count = Array.from(m.consumers).filter((c) =>
        c.startsWith('loopback-tester:')
      ).length;
      return acc + count;
    }, 0);

    const unexpectedStreams = engineStreamIdsAfter.filter(
      (id) => !baseline.baselineEngineStreamIds.includes(id)
    );
    const missingEngineStreams = baseline.baselineEngineStreamIds.filter(
      (id) => !engineStreamIdsAfter.includes(id)
    );

    const sharedEntryAfter = baseline.baselineSharedEntry
      ? managedAfter.find((m) => m.streamId === baseline.baselineSharedEntry?.streamId)
      : undefined;

    const sharedTrackStillLive = baseline.baselineSharedEntry
      ? Boolean(sharedEntryAfter && isMediaStreamLive(sharedEntryAfter.stream))
      : true;

    const leaseCountOk =
      testerConsumersRemaining === 0 &&
      (baseline.baselineSharedEntry
        ? (sharedEntryAfter?.consumers.size ?? 0) <=
          baseline.baselineSharedEntry.consumerCount
        : true);

    const checks: IntegrityCheckItem[] = [
      {
        id: 'same-audiocontext-instance',
        label: 'Mismo AudioContext que al inicio',
        passed:
          Boolean(ctxAfter) &&
          ctxAfter === baseline.baselineCtx &&
          ctxAfterId === baseline.baselineCtxLogicalId &&
          reconstructAfter === baseline.initialReconstructCount,
        detail: `Inicio=${baseline.baselineCtxLogicalId}, fin=${ctxAfterId}, reconstructs=${reconstructAfter - baseline.initialReconstructCount}.`,
      },
      {
        id: 'audiocontext-not-closed',
        label: 'AudioContext no cerrado',
        passed: Boolean(ctxAfter && (ctxAfter.state as string) !== 'closed'),
        detail: `Estado actual del AudioContext: "${ctxStateAfter}".`,
      },
      {
        id: 'same-engine-stream-live',
        label: 'Mismo MediaStream principal en estado live',
        passed: missingEngineStreams.length === 0 && sharedTrackStillLive,
        detail:
          missingEngineStreams.length === 0 && sharedTrackStillLive
            ? `Todos los streams previos de AudioEngine (${baseline.baselineEngineStreamIds.length}) continúan live.`
            : `Faltan o cayeron streams del motor: ${missingEngineStreams.join(', ') || baseline.baselineSharedEntry?.streamId}.`,
      },
      {
        id: 'no-unexpected-streams',
        label: 'Ausencia de streams inesperados',
        passed: unexpectedStreams.length === 0,
        detail:
          unexpectedStreams.length === 0
            ? '0 streams nuevos inesperados en AudioEngine.'
            : `Streams inesperados detectados: ${unexpectedStreams.join(', ')}.`,
      },
      {
        id: 'tester-leases-released',
        label: 'Liberación total de leases del validador',
        passed: leaseCountOk,
        detail: `Consumidores residuales del validador: ${testerConsumersRemaining}.`,
      },
      {
        id: 'tester-nodes-disconnected',
        label: 'Desconexión de nodos temporales de prueba',
        passed: session ? session.isReleased() : true,
        detail:
          !session || session.isReleased()
            ? 'Generador, capturador y MediaStreamAudioSourceNode de prueba liberados.'
            : 'Los nodos temporales de prueba siguen conectados.',
      },
      {
        id: 'no-engine-tracks-stopped',
        label: 'Sin detención indebida de tracks de AudioEngine',
        passed: missingEngineStreams.length === 0 && sharedTrackStillLive,
        detail:
          missingEngineStreams.length === 0 && sharedTrackStillLive
            ? 'Ningún track de AudioEngine fue detenido.'
            : 'Se detuvo al menos un track de AudioEngine.',
      },
      {
        id: 'zero-orphan-streams',
        label: 'Ausencia de streams huérfanos',
        passed: orphanAfter.length === 0,
        detail:
          orphanAfter.length === 0
            ? '0 streams huérfanos en SharedMediaStreamManager.'
            : `Streams huérfanos detectados: ${orphanAfter.map((o) => o.streamId).join(', ')}.`,
      },
      {
        id: 'transport-in-stop',
        label: 'Transporte en STOP',
        passed:
          safetyAfter.transportState === 'STOP' &&
          !safetyAfter.recordingActive &&
          !safetyAfter.playbackActive,
        detail: `Estado transporte=${safetyAfter.transportState}, rec=${String(safetyAfter.recordingActive)}, play=${String(safetyAfter.playbackActive)}.`,
      },
      {
        id: 'routing-and-controls-preserved',
        label: 'Sin alteración de monitoreo, AUX loopback ni sampleRate',
        passed:
          safetyAfter.activeMonitorChannels.length === 0 &&
          !safetyAfter.auxLoopbackActive &&
          diagAfter.audioEngine.projectSampleRate === baseline.baselineSampleRate,
        detail: `MON activos=${safetyAfter.activeMonitorChannels.length}, AUX=${String(safetyAfter.auxLoopbackActive)}, sampleRate=${diagAfter.audioEngine.projectSampleRate} Hz.`,
      },
      {
        id: 'profile-restored',
        label: 'Perfil de rendimiento restaurado al inicial',
        passed: currentProfileAfter === baseline.baselineProfile,
        detail: `Inicial=${baseline.baselineProfile}, final=${currentProfileAfter}.`,
      },
    ];

    const passed = checks.every((c) => c.passed);
    return {
      passed,
      checks,
      audioContextLogicalIdAfter: ctxAfterId,
      audioContextStateAfter: ctxStateAfter,
      engineOpenStreamIdsAfter: engineStreamIdsAfter,
      managedStreamCountAfter: managedAfter.length,
      orphanStreamIdsAfter: orphanAfter.map((o) => o.streamId),
      testerConsumersRemaining,
      error: passed
        ? null
        : checks
            .filter((c) => !c.passed)
            .map((c) => `${c.label}: ${c.detail}`)
            .join(' | '),
    };
  }

  private buildEarlyFailureReport(args: {
    runId: string;
    startedAtIso: string;
    durationMs: number;
    executionStatus: 'ABORTADO' | 'FALLIDO';
    abortReason: string;
    independentStreamAuthorizedByUser: boolean;
    preparation: PreparationResult;
    calibration: SafetyCalibrationResult | null;
    diag: ConnectionDiagnosticsSnapshot;
    reinitStatus: ReturnType<HardwareValidationController['getControlledReinitStatus']>;
    ctx: AudioContext | null;
    integrity?: IntegrityValidationResult | null;
    warnings: string[];
    errors: string[];
  }): HardwareValidationReport {
    return this.buildCompleteReport({
      ...args,
      acquisitionModeUsed: 'unacquired',
      initialStreamId: args.preparation.baselineSharedEntry?.streamId ?? null,
      initialConsumerCount: args.preparation.baselineSharedEntry?.consumerCount ?? null,
      reuseTest: null,
      persistenceTest: null,
      postTestSummary: null,
      integrity: args.integrity ?? null,
    });
  }

  private buildCompleteReport(args: {
    runId: string;
    startedAtIso: string;
    durationMs: number;
    executionStatus: 'COMPLETADO' | 'ABORTADO' | 'FALLIDO';
    abortReason: string | null;
    acquisitionModeUsed: SharedMediaStreamAcquisitionMode | 'unacquired';
    independentStreamAuthorizedByUser: boolean;
    preparation: PreparationResult;
    calibration: SafetyCalibrationResult | null;
    diag: ConnectionDiagnosticsSnapshot;
    reinitStatus: ReturnType<HardwareValidationController['getControlledReinitStatus']>;
    ctx: AudioContext | null;
    initialStreamId: string | null;
    initialConsumerCount: number | null;
    reuseTest: MultiRoundPhaseSummary | null;
    persistenceTest: PersistenceTestResult | null;
    postTestSummary: MultiRoundPhaseSummary | null;
    integrity: IntegrityValidationResult | null;
    warnings: string[];
    errors: string[];
  }): HardwareValidationReport {
    let comparisonVsA: PostStabilityComparison | null = null;
    if (args.reuseTest && args.postTestSummary) {
      const aRounds = args.reuseTest.roundAveragesMs;
      const cRounds = args.postTestSummary.roundAveragesMs;
      const combinedStats = computeRoundStats([...aRounds, ...cRounds]);
      const aAvg = args.reuseTest.overallAverageMs;
      const cAvg = args.postTestSummary.overallAverageMs;
      const deltaMs = aAvg !== null && cAvg !== null ? cAvg - aAvg : null;
      const allCtx = Array.from(
        new Set([
          ...args.reuseTest.distinctAudioContextIds,
          ...args.postTestSummary.distinctAudioContextIds,
        ])
      );
      const allStreams = Array.from(
        new Set([
          ...args.reuseTest.distinctStreamIds,
          ...args.postTestSummary.distinctStreamIds,
        ])
      );
      const sameCtx =
        allCtx.length <= 1 &&
        args.reuseTest.sameAudioContextAcrossRounds &&
        args.postTestSummary.sameAudioContextAcrossRounds &&
        !args.reuseTest.unexpectedContextRebuildDetected &&
        !args.postTestSummary.unexpectedContextRebuildDetected;
      const sameStream =
        allStreams.length <= 1 &&
        args.reuseTest.sameStreamAcrossRounds &&
        args.postTestSummary.sameStreamAcrossRounds;

      comparisonVsA = {
        pruebaAAverageMs: aAvg,
        pruebaCAverageMs: cAvg,
        deltaMs,
        pruebaASpreadMs: args.reuseTest.interRoundSpreadMs,
        pruebaCSpreadMs: args.postTestSummary.interRoundSpreadMs,
        pruebaAStdDevMs: args.reuseTest.interRoundStdDevMs,
        pruebaCStdDevMs: args.postTestSummary.interRoundStdDevMs,
        combinedSpreadMs: combinedStats.interRoundSpreadMs,
        combinedStdDevMs: combinedStats.interRoundStdDevMs,
        sameAudioContextAcrossAAndC: sameCtx,
        sameStreamAcrossAAndC: sameStream,
        sameNodesAcrossAAndC:
          args.reuseTest.sameNodesAcrossRounds && args.postTestSummary.sameNodesAcrossRounds,
        sameProfileEffectivelyRunning: Boolean(args.persistenceTest?.zeroAudioContextRebuilds),
        comparisonNote:
          aAvg !== null && cAvg !== null && deltaMs !== null
            ? `Prueba A = ${aAvg.toFixed(2)} ms · Prueba C = ${cAvg.toFixed(2)} ms (Δ=${deltaMs >= 0 ? '+' : ''}${deltaMs.toFixed(2)} ms · dispersión combinada ${combinedStats.interRoundSpreadMs?.toFixed(2) ?? 'N/D'} ms sobre ${allCtx.length} AudioContext y ${allStreams.length} stream).`
            : 'Comparación A vs C incompleta porque faltan rondas válidas.',
      };
    }

    const reqUniqueCtx: RequirementConclusionItem = (() => {
      if (!args.reuseTest && !args.persistenceTest && !args.postTestSummary && !args.integrity) {
        return {
          id: 'unique-audiocontext',
          label: 'AudioContext único durante toda la sesión',
          verdict: 'NO VERIFICABLE',
          evidence: args.abortReason ?? 'La ejecución no alcanzó las fases de medición.',
        };
      }
      const okA = args.reuseTest ? args.reuseTest.sameAudioContextAcrossRounds : true;
      const okB = args.persistenceTest ? args.persistenceTest.zeroAudioContextRebuilds : true;
      const okC = args.postTestSummary ? args.postTestSummary.sameAudioContextAcrossRounds : true;
      const okComp = comparisonVsA ? comparisonVsA.sameAudioContextAcrossAAndC : true;
      const okInt = args.integrity
        ? Boolean(args.integrity.checks.find((c) => c.id === 'same-audiocontext-instance')?.passed)
        : true;
      const allRan = Boolean(args.reuseTest && args.persistenceTest && args.postTestSummary && args.integrity);
      const allPassed = okA && okB && okC && okComp && okInt;
      return {
        id: 'unique-audiocontext',
        label: 'AudioContext único durante toda la sesión',
        verdict: !allPassed ? 'FALLIDO' : allRan ? 'APROBADO' : 'NO VERIFICABLE',
        evidence: allPassed
          ? `Instancia única preservada (${args.preparation.audioContextLogicalId}) en Pruebas A, B, C e integridad posterior.`
          : 'Se detectó cambio de instancia o reconstrucción del AudioContext principal.',
      };
    })();

    const reqNoRebuildB: RequirementConclusionItem = !args.persistenceTest
      ? {
          id: 'no-rebuild-on-profile-change',
          label: 'Cero reconstrucciones indebidas por cambio de perfil',
          verdict: 'NO VERIFICABLE',
          evidence: 'No se ejecutó la Prueba B.',
        }
      : {
          id: 'no-rebuild-on-profile-change',
          label: 'Cero reconstrucciones indebidas por cambio de perfil',
          verdict: args.persistenceTest.zeroAudioContextRebuilds ? 'APROBADO' : 'FALLIDO',
          evidence: args.persistenceTest.zeroAudioContextRebuilds
            ? `0 reconstrucciones en ${args.persistenceTest.transitions.length} transiciones de perfil.`
            : args.persistenceTest.error ?? 'Se produjo reconstrucción durante Prueba B.',
        };

    const reqHonestHint: RequirementConclusionItem = !args.persistenceTest
      ? {
          id: 'honest-latency-hint',
          label: 'Política honesta de latencyHint y reinicialización pendiente',
          verdict: 'NO VERIFICABLE',
          evidence: 'No se ejecutó la Prueba B.',
        }
      : {
          id: 'honest-latency-hint',
          label: 'Política honesta de latencyHint y reinicialización pendiente',
          verdict: args.persistenceTest.honestLatencyHintPolicyVerified ? 'APROBADO' : 'FALLIDO',
          evidence: args.persistenceTest.honestLatencyHintPolicyVerified
            ? `appliedLatencyHint permaneció en "${args.persistenceTest.baselineAppliedLatencyHint ?? 'null'}" y requiresControlledReinit se actualizó correctamente sin prometer aplicación inmediata.`
            : 'El reporte de appliedLatencyHint o requiresControlledReinit no coincidió con la política.',
        };

    const reqSharedStream: RequirementConclusionItem = (() => {
      if (args.acquisitionModeUsed === 'unacquired') {
        return {
          id: 'shared-engine-stream-no-duplication',
          label: 'Reutilización segura del MediaStream sin duplicación',
          verdict: 'NO VERIFICABLE',
          evidence: args.abortReason ?? 'No se adquirió stream de medición.',
        };
      }
      if (args.acquisitionModeUsed === 'independent-diagnostic-stream') {
        const noDupB = args.persistenceTest ? args.persistenceTest.zeroNewStreamsOpened : true;
        const noDupAC =
          (args.reuseTest?.sameStreamAcrossRounds ?? true) &&
          (args.postTestSummary?.sameStreamAcrossRounds ?? true);
        if (!noDupB || !noDupAC) {
          return {
            id: 'shared-engine-stream-no-duplication',
            label: 'Reutilización segura del MediaStream sin duplicación',
            verdict: 'FALLIDO',
            evidence: 'Se detectaron reaperturas o streams adicionales durante las pruebas.',
          };
        }
        return {
          id: 'shared-engine-stream-no-duplication',
          label: 'Reutilización segura del MediaStream sin duplicación',
          verdict: 'NO VERIFICABLE',
          evidence: `Se utilizó stream independiente autorizado por el usuario (${args.preparation.incompatibilityDetail ?? 'sin stream compatible en AudioEngine'}); no se puede certificar compartición directa con stream de entrada del motor, aunque no hubo duplicación entre rondas.`,
        };
      }
      const reusedOk =
        Boolean(args.reuseTest?.sameStreamAcrossRounds) &&
        Boolean(args.postTestSummary?.sameStreamAcrossRounds) &&
        Boolean(comparisonVsA?.sameStreamAcrossAAndC) &&
        Boolean(args.persistenceTest?.zeroNewStreamsOpened);
      const incomplete = !args.reuseTest || !args.persistenceTest || !args.postTestSummary;
      return {
        id: 'shared-engine-stream-no-duplication',
        label: 'Reutilización segura del MediaStream sin duplicación',
        verdict: incomplete ? 'NO VERIFICABLE' : reusedOk ? 'APROBADO' : 'FALLIDO',
        evidence: reusedOk
          ? `Stream ${args.initialStreamId} compartido directamente con AudioEngine (0 llamadas a getUserMedia y 1 único stream en A, B y C).`
          : 'El stream compartido no se mantuvo único o hubo aperturas adicionales.',
      };
    })();

    const reqCleanDisposal: RequirementConclusionItem = !args.integrity
      ? {
          id: 'clean-resource-disposal',
          label: 'Limpieza de leases y desconexión de nodos temporales',
          verdict: 'NO VERIFICABLE',
          evidence: 'No se completó la validación posterior de integridad.',
        }
      : (() => {
          const leaseOk = args.integrity.checks.find((c) => c.id === 'tester-leases-released')?.passed;
          const nodesOk = args.integrity.checks.find((c) => c.id === 'tester-nodes-disconnected')?.passed;
          const orphanOk = args.integrity.checks.find((c) => c.id === 'zero-orphan-streams')?.passed;
          const tracksOk = args.integrity.checks.find((c) => c.id === 'no-engine-tracks-stopped')?.passed;
          const passed = Boolean(leaseOk && nodesOk && orphanOk && tracksOk);
          return {
            id: 'clean-resource-disposal',
            label: 'Limpieza de leases y desconexión de nodos temporales',
            verdict: passed ? 'APROBADO' : 'FALLIDO',
            evidence: passed
              ? `0 consumidores residuales, 0 huérfanos y tracks del motor preservados.`
              : args.integrity.error ?? 'Quedaron recursos sin liberar tras la prueba.',
          };
        })();

    const reqStability: RequirementConclusionItem = (() => {
      if (!args.reuseTest || !args.postTestSummary || !comparisonVsA) {
        return {
          id: 'inter-round-stability',
          label: 'Estabilidad inter-rondas y coherencia A vs C',
          verdict: 'NO VERIFICABLE',
          evidence: 'No se completaron las 6 rondas (Prueba A + Prueba C).',
        };
      }
      const bothComplete =
        args.reuseTest.completed &&
        args.postTestSummary.completed &&
        args.reuseTest.validRounds === args.reuseTest.requestedRounds &&
        args.postTestSummary.validRounds === args.postTestSummary.requestedRounds;
      return {
        id: 'inter-round-stability',
        label: 'Estabilidad inter-rondas y coherencia A vs C',
        verdict: bothComplete ? 'APROBADO' : 'FALLIDO',
        evidence: bothComplete
          ? comparisonVsA.comparisonNote
          : `Rondas válidas insuficientes (A: ${args.reuseTest.validRounds}/${args.reuseTest.requestedRounds}, C: ${args.postTestSummary.validRounds}/${args.postTestSummary.requestedRounds}).`,
      };
    })();

    const reqIntegrity: RequirementConclusionItem = !args.integrity
      ? {
          id: 'post-execution-integrity',
          label: 'Integridad general de C.A.S.E. al finalizar',
          verdict: 'NO VERIFICABLE',
          evidence: 'No se ejecutó la fase de integridad posterior.',
        }
      : {
          id: 'post-execution-integrity',
          label: 'Integridad general de C.A.S.E. al finalizar',
          verdict: args.integrity.passed ? 'APROBADO' : 'FALLIDO',
          evidence: args.integrity.passed
            ? `Las ${args.integrity.checks.length} verificaciones posteriores pasaron sin errores.`
            : args.integrity.error ?? 'Falló al menos una verificación de integridad posterior.',
        };

    const requirements: RequirementConclusionItem[] = [
      reqUniqueCtx,
      reqNoRebuildB,
      reqHonestHint,
      reqSharedStream,
      reqCleanDisposal,
      reqStability,
      reqIntegrity,
    ];

    const anyFailed =
      args.executionStatus === 'FALLIDO' ||
      requirements.some((r) => r.verdict === 'FALLIDO');
    const anyUnverifiable =
      args.executionStatus === 'ABORTADO' ||
      requirements.some((r) => r.verdict === 'NO VERIFICABLE');

    const overallStatus: ValidationRequirementVerdict = anyFailed
      ? 'FALLIDO'
      : anyUnverifiable
        ? 'NO VERIFICABLE'
        : 'APROBADO';

    const honestInterpretation =
      overallStatus === 'APROBADO'
        ? `Validación completada con éxito sobre AudioContext único (${args.preparation.audioContextLogicalId}). No se ejecutó reconstrucción del contexto durante Prueba B (appliedLatencyHint se mantuvo en '${args.reinitStatus.appliedLatencyHint ?? 'null'}'), por lo que los resultados de A (${comparisonVsA?.pruebaAAverageMs?.toFixed(2) ?? 'N/D'} ms) y C (${comparisonVsA?.pruebaCAverageMs?.toFixed(2) ?? 'N/D'} ms) evalúan estabilidad de ciclo de vida y NO constituyen ni afirman una reducción de latencia entre hints.`
        : overallStatus === 'FALLIDO'
          ? `Validación FALLIDA: al menos un requisito crítico de ciclo de vida, seguridad o integridad falló (${requirements
              .filter((r) => r.verdict === 'FALLIDO')
              .map((r) => r.label)
              .join('; ')}). Revisá los detalles y errores registrados.`
          : `Validación NO VERIFICABLE en su totalidad (${args.abortReason ?? requirements
              .filter((r) => r.verdict === 'NO VERIFICABLE')
              .map((r) => r.label)
              .join('; ')}). No se realizan afirmaciones de estabilidad o mejora fuera de los datos efectivamente verificados.`;

    return {
      schemaVersion: 'case-hardware-stability-validator-v1',
      runId: args.runId,
      startedAtIso: args.startedAtIso,
      completedAtIso: new Date().toISOString(),
      durationMs: args.durationMs,
      executionStatus: args.executionStatus,
      abortReason: args.abortReason,
      acquisitionModeUsed: args.acquisitionModeUsed,
      independentStreamAuthorizedByUser: args.independentStreamAuthorizedByUser,
      preparation: args.preparation,
      calibration: args.calibration,
      initialState: {
        audioContextLogicalId: getLogicalAudioContextId(args.ctx),
        audioContextState:
          (args.ctx?.state as AudioContextState | undefined) ??
          args.diag.audioEngine.contextState,
        audioBackend: args.diag.audioEngine.backend,
        deviceSampleRate: args.diag.audioEngine.deviceSampleRate,
        projectSampleRate: args.diag.audioEngine.projectSampleRate,
        performanceProfile: args.preparation.baselineProfile,
        requestedLatencyHint: args.reinitStatus.requestedLatencyHint,
        appliedLatencyHint: args.reinitStatus.appliedLatencyHint,
        requiresControlledReinit: args.reinitStatus.requiresControlledReinit,
        inputDeviceId: args.preparation.selectedInputDeviceId,
        inputDeviceLabel: args.preparation.selectedInputDeviceLabel,
        outputDeviceId: args.preparation.selectedOutputDeviceId,
        outputDeviceLabel: args.preparation.selectedOutputDeviceLabel,
        streamAcquisitionMode: args.acquisitionModeUsed,
        initialStreamId: args.initialStreamId,
        initialConsumerCount: args.initialConsumerCount,
        calibratedGeneratorGain: args.calibration?.calibratedGain ?? null,
      },
      reuseTest: args.reuseTest,
      persistenceTest: args.persistenceTest,
      postTest: {
        summary: args.postTestSummary,
        comparisonVsA,
      },
      integrity: args.integrity,
      conclusion: {
        overallStatus,
        latencyReductionClaimed: false,
        honestInterpretation,
        requirements,
      },
      warnings: Array.from(new Set(args.warnings)),
      errors: Array.from(new Set(args.errors)),
    };
  }
}

export function formatHardwareValidationSummary(report: HardwareValidationReport): string {
  const lines: string[] = [
    `C.A.S.E. — INFORME DE VALIDACIÓN AUTOMÁTICA DE HARDWARE Y ESTABILIDAD`,
    `ID Ejecución: ${report.runId} · Estado: ${report.executionStatus} · Veredicto: ${report.conclusion.overallStatus}`,
    `Inicio: ${report.startedAtIso} · Fin: ${report.completedAtIso} · Duración: ${(report.durationMs / 1000).toFixed(2)} s`,
    ``,
    `A. ESTADO INICIAL`,
    `- AudioContext: ${report.initialState.audioContextLogicalId} (${report.initialState.audioContextState}) · Backend: ${report.initialState.audioBackend}`,
    `- Frecuencia: Ctx/Hw ${report.initialState.deviceSampleRate} Hz · Sesión ${report.initialState.projectSampleRate} Hz`,
    `- Perfil inicial: ${report.initialState.performanceProfile} · appliedLatencyHint: ${report.initialState.appliedLatencyHint ?? 'null'}`,
    `- Entrada: ${report.initialState.inputDeviceLabel} (${report.initialState.inputDeviceId})`,
    `- Salida: ${report.initialState.outputDeviceLabel} (${report.initialState.outputDeviceId})`,
    `- Adquisición stream: ${report.acquisitionModeUsed} (streamId=${report.initialState.initialStreamId ?? 'N/D'}, consumidores iniciales=${report.initialState.initialConsumerCount ?? 'N/D'})`,
    `- Nivel calibrado generador: ${report.initialState.calibratedGeneratorGain ?? 'N/D'}`,
    ``,
    `B. PRUEBA A (REUTILIZACIÓN Y ESTABILIDAD BASE 3×5)`,
  ];

  if (report.reuseTest) {
    lines.push(
      `- Rondas válidas: ${report.reuseTest.validRounds}/${report.reuseTest.requestedRounds} · Promedio global: ${report.reuseTest.overallAverageMs?.toFixed(2) ?? 'N/D'} ms · Spread: ${report.reuseTest.interRoundSpreadMs?.toFixed(2) ?? 'N/D'} ms · σ: ${report.reuseTest.interRoundStdDevMs?.toFixed(2) ?? 'N/D'} ms`
    );
    for (const r of report.reuseTest.rounds) {
      lines.push(
        `  · ${r.roundCode}: RTL=${r.report.measurement?.averageRoundTripMs?.toFixed(2) ?? 'Inválida'} ms · Ctx=${r.audioContextLogicalId} · Stream=${r.streamId ?? 'N/D'} · Consumidores=${r.streamConsumerCountAtCapture ?? 'N/D'}`
      );
    }
  } else {
    lines.push(`- No ejecutada.`);
  }

  lines.push(``, `C. PRUEBA B (PERSISTENCIA ANTE CAMBIO DE PERFIL)`);
  if (report.persistenceTest) {
    lines.push(
      `- 0 reconstrucciones: ${report.persistenceTest.zeroAudioContextRebuilds ? 'SÍ' : 'NO'} · 0 nuevos streams: ${report.persistenceTest.zeroNewStreamsOpened ? 'SÍ' : 'NO'} · Política honesta latencyHint: ${report.persistenceTest.honestLatencyHintPolicyVerified ? 'SÍ' : 'NO'}`
    );
    for (const t of report.persistenceTest.transitions) {
      lines.push(
        `  · Paso ${t.stepIndex} (${t.actionLabel}): ${t.passed ? 'OK' : 'FALLO'} · ${t.note}`
      );
    }
  } else {
    lines.push(`- No ejecutada.`);
  }

  lines.push(``, `D. PRUEBA C (POST-CAMBIO DE PERFIL 3×5 Y COMPARACIÓN VS A)`);
  if (report.postTest.summary) {
    lines.push(
      `- Rondas válidas: ${report.postTest.summary.validRounds}/${report.postTest.summary.requestedRounds} · Promedio global: ${report.postTest.summary.overallAverageMs?.toFixed(2) ?? 'N/D'} ms · Spread: ${report.postTest.summary.interRoundSpreadMs?.toFixed(2) ?? 'N/D'} ms · σ: ${report.postTest.summary.interRoundStdDevMs?.toFixed(2) ?? 'N/D'} ms`
    );
    for (const r of report.postTest.summary.rounds) {
      lines.push(
        `  · ${r.roundCode}: RTL=${r.report.measurement?.averageRoundTripMs?.toFixed(2) ?? 'Inválida'} ms · Ctx=${r.audioContextLogicalId} · Stream=${r.streamId ?? 'N/D'} · Consumidores=${r.streamConsumerCountAtCapture ?? 'N/D'}`
      );
    }
    if (report.postTest.comparisonVsA) {
      lines.push(`- Comparación A vs C: ${report.postTest.comparisonVsA.comparisonNote}`);
    }
  } else {
    lines.push(`- No ejecutada.`);
  }

  lines.push(``, `E. INTEGRIDAD POSTERIOR`);
  if (report.integrity) {
    lines.push(`- Resultado: ${report.integrity.passed ? 'APROBADO' : 'FALLIDO'} (${report.integrity.checks.filter((c) => c.passed).length}/${report.integrity.checks.length})`);
    for (const c of report.integrity.checks) {
      lines.push(`  · [${c.passed ? 'OK' : 'FAIL'}] ${c.label}: ${c.detail}`);
    }
  } else {
    lines.push(`- No ejecutada.`);
  }

  lines.push(``, `F. CONCLUSIÓN FINAL (${report.conclusion.overallStatus})`);
  lines.push(report.conclusion.honestInterpretation);
  for (const req of report.conclusion.requirements) {
    lines.push(`- [${req.verdict}] ${req.label}: ${req.evidence}`);
  }

  if (report.warnings.length > 0) {
    lines.push(``, `ADVERTENCIAS:`);
    for (const w of report.warnings) lines.push(`- ${w}`);
  }
  if (report.errors.length > 0) {
    lines.push(``, `ERRORES:`);
    for (const e of report.errors) lines.push(`- ${e}`);
  }

  return lines.join('\n');
}
