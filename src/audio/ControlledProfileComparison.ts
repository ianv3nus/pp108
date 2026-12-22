import type {
  AudioContextConstructorOptionsRecord,
  AudioContextLifecycleTiming,
  ConnectionDiagnosticsSnapshot,
  PassiveMediaStreamSourceNodeAudit,
} from '../engine/AudioEngine';
import {
  resolvePerformanceProfile,
  type PerformanceProfileId,
} from '../engine/PerformanceProfile';
import type { HardwareValidationController } from './HardwareStabilityValidator';
import {
  getLogicalAudioContextId,
  PhysicalLoopbackLatencyTester,
  SharedStreamConsentRequiredError,
  type BoundLoopbackSessionHandle,
  type BrowserApiLatencyEstimate,
  type PhysicalLoopbackReport,
} from './PhysicalLoopbackLatencyTester';
import type {
  ChirpReferenceState,
  OutputTimestampTelemetry,
  PhysicalLoopbackTrialResult,
  TrialGateEvaluation,
  WaveformEnvelopeSummary,
} from './PhysicalLoopbackSignal';
import type { LoopbackRingBufferDiagnostics } from './loopbackProbeCore';
import {
  isMediaStreamLive,
  type SharedMediaStreamAcquisitionMode,
} from './SharedMediaStreamManager';

export type ComparisonTargetProfile = 'balanced' | 'low-latency';

export type ControlledComparisonExperimentMode =
  | 'profile-comparison'
  | 'aa-rebuild-control'
  | 'aa-rebuild-control-isolated';

export type ControlledComparisonPhaseId =
  | 'preparing'
  | 'safety-calibration'
  | 'rebuilding-context'
  | 'stabilizing'
  | 'measuring-block'
  | 'restoring'
  | 'integrity-check'
  | 'completed'
  | 'limitation'
  | 'aborted'
  | 'failed';

export type ControlledComparisonVerdict =
  | 'LOW_LATENCY_MEJORA'
  | 'BALANCED_MENOR_RTL'
  | 'INCONCLUSO'
  | 'AA_ESTABLE'
  | 'AA_VARIABILIDAD_ELEVADA'
  | 'EXPERIMENTAL_ESTABLE'
  | 'EXPERIMENTAL_VARIABILIDAD_ELEVADA'
  | 'EXPERIMENTAL_INVALIDO'
  | 'EXPERIMENTAL_LIMITACION'
  | 'EXPERIMENTAL_ABORTADO'
  | 'LIMITACIÓN'
  | 'INVÁLIDO'
  | 'ABORTADO';

export interface ControlledProfileTrialRecord {
  trialId: string;
  cycleIndex: number;
  blockId: string;
  trialIndex: number;
  timestampIso: string;
  audioContextLogicalId: string;
  streamId: string | null;
  requestedProfile: ComparisonTargetProfile;
  latencyHintPassedToConstructor: AudioContextLatencyCategory | null;
  appliedLatencyHint: AudioContextLatencyCategory | null;
  usedConstructorFallbackWithoutOptions: boolean;
  baseLatencyMs: number | null;
  baseLatencyUnavailableReason?: string | null;
  outputLatencyMs: number | null;
  outputLatencySource: 'outputLatency' | 'getOutputTimestamp-fallback' | 'unavailable';
  outputLatencyUnavailableReason?: string | null;
  outputTimestamp?: OutputTimestampTelemetry;
  contextCurrentTimeSec?: number | null;
  /** Diagnostic clock offset (ctx.currentTime - getOutputTimestamp().contextTime) in ms; NOT direct RTL. */
  currentTimeMinusOutputTimestampContextTimeMs?: number | null;
  currentTimeMinusOutputTimestampNote?: string;
  apiEstimateSnapshot?: ApiEstimateSnapshotRecord;
  contextSampleRate: number;
  trackSampleRate: number | null;
  correlation: number;
  integerLagSamples: number;
  fractionalLagSamples: number;
  fractionalLagSamplesFixed6: string;
  peakPosition: {
    integerLagSamples: number;
    fractionalLagSamples: number;
  };
  roundTripSamples: number;
  roundTripMs: number;
  emitStartFrame: number | null;
  captureStartFrame?: number | null;
  captureEndFrame?: number | null;
  noiseStartFrame?: number | null;
  noiseEndFrame?: number | null;
  validSampleCount?: number;
  discardedSamples?: number;
  stabilizationDiscardedSamples?: number;
  ringBufferDiagnostics?: LoopbackRingBufferDiagnostics | null;
  noiseFloorRms?: number | null;
  noiseFloorPeak?: number | null;
  preTrialNoiseRms?: number | null;
  preTrialNoisePeak?: number | null;
  preTrialNoiseSampleCount?: number | null;
  preTrialNoiseStartFrame?: number | null;
  preTrialNoiseEndFrame?: number | null;
  signalActiveRms?: number | null;
  snrDb?: number | null;
  activeSnrDb?: number | null;
  capturePeak: number;
  captureTruePeak?: number | null;
  captureMin?: number | null;
  captureMax?: number | null;
  captureRms: number;
  secondaryPeakCorrelation?: number | null;
  peakToSecondaryMargin?: number | null;
  rawDetectedRoundTripMs?: number | null;
  chirpReferenceState?: ChirpReferenceState | null;
  generatedSignalState?: string | null;
  failedGates?: string[];
  gateEvaluation?: TrialGateEvaluation | null;
  waveformSummary?: {
    reference: WaveformEnvelopeSummary;
    captured: WaveformEnvelopeSummary;
    alignedActiveWindow: WaveformEnvelopeSummary | null;
  } | null;
  valid: boolean;
  invalidReason: string | null;
  invalidDetail: string | null;
}

export interface PreBlockWaitTelemetry {
  requestedWaitMs: number;
  actualWaitMs: number | null;
  waitStartPerfMs: number | null;
  waitEndPerfMs: number | null;
  waitExecuted: boolean;
  waitSkippedReason: string | null;
  elapsedCalibrationToBlockRebuildStartMs: number | null;
  elapsedCalibrationToBlockRebuildUnavailableReason: string | null;
}

export interface ApiEstimateSnapshotRecord {
  stage: 'pre-stabilization' | 'post-stabilization' | 'trial';
  trialIndex?: number | null;
  baseLatencyMs: number | null;
  baseLatencyUnavailableReason: string | null;
  outputLatencyMs: number | null;
  outputLatencySource: 'outputLatency' | 'getOutputTimestamp-fallback' | 'unavailable';
  outputLatencyUnavailableReason: string | null;
  currentTimeSec: number | null;
  currentTimeUnavailableReason: string | null;
  outputTimestamp: OutputTimestampTelemetry;
  currentTimeMinusOutputTimestampContextTimeMs: number | null;
  currentTimeMinusOutputTimestampUnavailableReason: string | null;
  currentTimeMinusOutputTimestampNote: string;
  sampleRateHz: number | null;
  contextState: AudioContextState | string | null;
  timestampPerfMs: number | null;
  timestampPerfUnavailableReason: string | null;
}

export interface ReconstructionLifecycleTimestamps {
  previousCtxCloseStartPerfMs: number | null;
  previousCtxCloseDonePerfMs: number | null;
  newContextCreatedPerfMs: number | null;
  engineSourceBoundPerfMs: number | null;
  engineWorkletReadyPerfMs: number | null;
  resumeStartPerfMs: number | null;
  resumeDonePerfMs: number | null;
  setSinkIdStartPerfMs: number | null;
  setSinkIdDonePerfMs: number | null;
  testerSourceBoundPerfMs: number | null;
  testerWorkletReadyPerfMs: number | null;
  testerGraphBoundPerfMs: number | null;
  stabilizationStartPerfMs: number | null;
  stabilizationDonePerfMs: number | null;
  noiseCheckStartPerfMs: number | null;
  noiseCheckDonePerfMs: number | null;
  firstEmissionPerfMs: number | null;
}

export interface ReconstructionLifecycleDerivedDurations {
  previousCtxCloseDurationMs: number | null;
  closeDoneToNewContextCreatedMs: number | null;
  newContextToEngineSourceBoundMs: number | null;
  engineSourceToEngineWorkletReadyMs: number | null;
  newContextToEngineWorkletReadyMs: number | null;
  resumeDurationMs: number | null;
  setSinkIdDurationMs: number | null;
  engineReadyToTesterSourceBoundMs: number | null;
  testerSourceToTesterWorkletReadyMs: number | null;
  testerWorkletToTesterGraphBoundMs: number | null;
  testerGraphBoundToStabilizationStartMs: number | null;
  stabilizationDurationMs: number | null;
  noiseCheckDurationMs: number | null;
  noiseCheckDoneToFirstEmissionMs: number | null;
  /** Time from AudioContext constructor to tester graph fully wired (distinct from stabilization & physical RTL). */
  initializationDurationMs: number | null;
  /** Wall-clock elapsed time from AudioContext creation to first probe emission (distinct from physical RTL). */
  wallClockCreationToFirstEmissionMs: number | null;
}

export interface ReconstructionLifecycleTimeline {
  timestamps: ReconstructionLifecycleTimestamps;
  unavailableReasons: Partial<Record<keyof ReconstructionLifecycleTimestamps, string>>;
  derivedDurationsMs: ReconstructionLifecycleDerivedDurations;
  semanticSeparationNote: string;
}

export interface ContextCaptureNodeAudit {
  engineNode: PassiveMediaStreamSourceNodeAudit | null;
  engineNodeUnavailableReason: string | null;
  testerNode: PassiveMediaStreamSourceNodeAudit | null;
  testerNodeUnavailableReason: string | null;
  summaryNote: string;
}

export interface ControlledProfileContextRecord {
  blockId: string;
  cycleIndex: number;
  previousAudioContextLogicalId: string | null;
  audioContextLogicalId: string;
  rebuiltBeforeBlock: boolean;
  requestedProfile: ComparisonTargetProfile;
  appliedProfile: ComparisonTargetProfile;
  expectedLatencyHint: AudioContextLatencyCategory;
  latencyHintPassedToConstructor: AudioContextLatencyCategory | null;
  appliedLatencyHint: AudioContextLatencyCategory | null;
  sampleRateHz: number;
  trackSampleRateHz: number | null;
  baseLatencyMs: number | null;
  baseLatencyUnavailableReason: string | null;
  outputLatencyMs: number | null;
  outputLatencySource: 'outputLatency' | 'getOutputTimestamp-fallback' | 'unavailable';
  outputLatencyUnavailableReason: string | null;
  outputTimestamp: OutputTimestampTelemetry;
  contextCurrentTimeSec: number | null;
  currentTimeMinusOutputTimestampContextTimeMs: number | null;
  currentTimeMinusOutputTimestampNote: string;
  preStabilizationApiEstimate?: ApiEstimateSnapshotRecord;
  postStabilizationApiEstimate?: ApiEstimateSnapshotRecord | null;
  postStabilizationApiEstimateUnavailableReason?: string | null;
  apiEstimateDriftSummary?: {
    baseLatencyDeltaMs: number | null;
    outputLatencyDeltaMs: number | null;
    currentTimeMinusOutputTsDeltaMs: number | null;
    note: string;
  };
  preBlockWait?: PreBlockWaitTelemetry;
  lifecycleTimeline?: ReconstructionLifecycleTimeline;
  captureNodeAudit?: ContextCaptureNodeAudit;
  createdAtIso: string | null;
  createdPerfMs: number | null;
  resumedAtIso: string | null;
  resumedPerfMs: number | null;
  resumeUnavailableReason: string | null;
  setSinkIdCalled: boolean;
  setSinkIdApplied: boolean | null;
  setSinkIdAtIso: string | null;
  setSinkIdPerfMs: number | null;
  setSinkIdUnavailableReason: string | null;
  firstEmissionAtIso: string | null;
  firstEmissionPerfMs: number | null;
  elapsedCreationToFirstEmissionMs: number | null;
  elapsedCreationToFirstEmissionSource: 'perf-monotonic' | 'iso-wallclock' | 'unavailable';
  elapsedCreationToFirstEmissionUnavailableReason: string | null;
  sharedStreamId: string | null;
  streamPreservedAcrossRebuild: boolean;
  engineBoundMediaStreamSourceCount: number | null;
  testerBoundMediaStreamSourceCount: number;
  boundMediaStreamSourceCount: number | null;
  boundMediaStreamSourceUnavailableReason: string | null;
  engineSourceCreationDeferredForExperiment?: boolean;
  deferredPreservedStreamCount?: number;
  activeLeaseConsumerCount?: number | null;
  activeLeaseConsumerIds?: string[];
  graphStateBeforeRebuild?: EngineGraphStateSnapshot | null;
  graphStateDuringBlock?: EngineGraphStateSnapshot | null;
}

export interface EngineGraphStateSnapshot {
  stage: 'before-experiment' | 'before-rebuild' | 'during-experiment' | 'after-restoration';
  blockId?: string | null;
  audioContextLogicalId: string;
  audioContextState: AudioContextState | 'uninitialized' | string;
  audioBackend: string;
  engineBoundMediaStreamSourceCount: number | null;
  testerBoundMediaStreamSourceCount: number;
  totalBoundMediaStreamSourceCount: number | null;
  engineSourceCreationDeferredForExperiment: boolean;
  deferredPreservedStreamCount: number;
  sharedStreamId: string | null;
  sharedStreamLive: boolean;
  activeLeaseConsumerCount: number | null;
  activeLeaseConsumerIds: string[];
  engineNodeRoles: string[];
}

export interface SeparatedConditionStats {
  runId: string;
  experimentMode: ControlledComparisonExperimentMode;
  verdict: ControlledComparisonVerdict;
  blockCount: number;
  completedBlocks: number;
  validCaptures: number;
  meanMs: number | null;
  medianMs: number | null;
  betweenRebuildRangeMs: number | null;
  betweenRebuildStdDevMs: number | null;
  pooledWithinBlockStdDevMs: number | null;
  maxWithinBlockRangeMs: number | null;
  blockMeansMs: number[];
}

export interface AaIsolatedExperimentAnalysis {
  conditionLabel: string;
  variableIsolated: string;
  isolationMechanism: string;
  engineSourceCreationOmittedInAllBlocks: boolean;
  perBlockIsolationAudit: Array<{
    blockId: string;
    audioContextLogicalId: string;
    engineBoundMediaStreamSourceCount: number | null;
    testerBoundMediaStreamSourceCount: number;
    totalBoundMediaStreamSourceCount: number | null;
    engineSourceDeferredConfirmed: boolean;
    deferredPreservedStreamCount: number;
    sharedStreamId: string | null;
    sharedStreamPreserved: boolean;
    activeLeaseConsumerCount: number | null;
    activeLeaseConsumerIds: string[];
  }>;
  graphStateBeforeExperiment: EngineGraphStateSnapshot | null;
  graphStatesDuringExperiment: EngineGraphStateSnapshot[];
  graphStateAfterRestoration: EngineGraphStateSnapshot | null;
  engineGraphRestoredVerified: boolean;
  engineGraphRestorationDetail: string;
  controlVsExperimentalComparison: {
    available: boolean;
    statsStrictlySeparated: true;
    controlStats: SeparatedConditionStats | null;
    experimentalStats: SeparatedConditionStats;
    betweenRebuildRangeDeltaMs: number | null;
    betweenRebuildStdDevDeltaMs: number | null;
    meanRtlDeltaMs: number | null;
    interpretationNote: string;
  };
}

export interface ControlledProfileBlockRecord {
  blockId: string;
  cycleIndex: number;
  orderInCycle: number;
  cycleOrderLabel: 'B → L' | 'L → B' | 'BAL → BAL';
  isReturnReproducibilityCheck: boolean;
  profile: ComparisonTargetProfile;
  expectedLatencyHint: AudioContextLatencyCategory;
  constructorLatencyHintVerified: boolean;
  latencyHintPassedToConstructor: AudioContextLatencyCategory | null;
  appliedLatencyHint: AudioContextLatencyCategory | null;
  usedConstructorFallbackWithoutOptions: boolean;
  rebuiltBeforeBlock: boolean;
  previousAudioContextLogicalId: string | null;
  audioContextLogicalId: string;
  audioContextState: AudioContextState | string;
  audioBackend: string;
  streamId: string | null;
  streamPreservedAcrossRebuild: boolean;
  trackReadyState: string;
  contextSampleRate: number;
  trackSampleRate: number | null;
  baseLatencyMs: number | null;
  baseLatencyUnavailableReason?: string | null;
  outputLatencyMs: number | null;
  outputLatencySource: 'outputLatency' | 'getOutputTimestamp-fallback' | 'unavailable';
  outputLatencyUnavailableReason?: string | null;
  contextTiming?: ControlledProfileContextRecord | null;
  stabilizationRequestedMs: number;
  stabilizationDiscardedSamples: number;
  stabilizationConfirmed: boolean;
  blockNoiseFloorRms?: number | null;
  blockNoiseFloorPeak?: number | null;
  noiseStartFrame?: number | null;
  noiseEndFrame?: number | null;
  activeExternalPassthroughChannels?: number[];
  validTrialCount: number;
  requestedTrialCount: number;
  meanRtlMs: number | null;
  medianRtlMs: number | null;
  minRtlMs: number | null;
  maxRtlMs: number | null;
  stdDevRtlMs: number | null;
  rangeRtlMs: number | null;
  stdDevRtlMsFixed6?: string | null;
  rangeRtlMsFixed6?: string | null;
  distinctSubSampleValuesCount?: number;
  distinctIntegerLagCount?: number;
  preStabilizationApiEstimate?: ApiEstimateSnapshotRecord;
  postStabilizationApiEstimate?: ApiEstimateSnapshotRecord | null;
  preBlockWait?: PreBlockWaitTelemetry;
  trials: ControlledProfileTrialRecord[];
  warnings: string[];
  error: string | null;
}

export interface ProfileAggregateStats {
  profile: ComparisonTargetProfile;
  expectedLatencyHint: AudioContextLatencyCategory;
  blockCount: number;
  validTrialCount: number;
  totalTrialCount: number;
  meanMs: number | null;
  medianMs: number | null;
  minMs: number | null;
  maxMs: number | null;
  stdDevMs: number | null;
  rangeMs: number | null;
  blockMeansMs: number[];
  baseLatencyValuesMs: number[];
  outputLatencyValuesMs: number[];
}

export interface CycleComparisonRecord {
  cycleIndex: number;
  orderLabel: 'B → L' | 'L → B';
  balancedBlockId: string;
  lowLatencyBlockId: string;
  returnBalancedBlockId?: string | null;
  balancedMeanMs: number | null;
  lowLatencyMeanMs: number | null;
  returnBalancedMeanMs?: number | null;
  /** lowLatencyMeanMs - balancedMeanMs (negative = LOW LATENCY reduced RTL). */
  diffMs: number | null;
  percentDiff: number | null;
  returnReproducibilityDiffMs: number | null;
}

export interface BlockOutlierRecord {
  blockId: string;
  audioContextLogicalId: string;
  profile: ComparisonTargetProfile;
  meanRtlMs: number;
  medianBaselineMs: number;
  deviationFromMedianMs: number;
  madScore: number | null;
  reason: string;
}

export interface OutlierDetectionSummary {
  detected: boolean;
  method: string;
  evaluatedBlockCount: number;
  thresholdDeviationFloorMs: number;
  outliers: BlockOutlierRecord[];
}

export interface AaRebuildVariabilitySummary {
  source: 'measured-aa-run' | 'provided-aa-baseline' | 'balanced-blocks-in-comparison' | 'unavailable';
  blockIds: string[];
  blockMeansMs: number[];
  meanMs: number | null;
  medianMs: number | null;
  minMs: number | null;
  maxMs: number | null;
  stdDevMs: number | null;
  rangeMs: number | null;
  outlierBlockIds: string[];
  note: string;
}

export interface InstrumentResolutionAnalysis {
  sampleRateHz: number;
  singleSampleMs: number;
  parabolicSubSampleInterpolationSupported: boolean;
  observedWithinBlockStdDevMs: number | null;
  observedWithinBlockRangeMs: number | null;
  observedBetweenRebuildRangeMs: number | null;
  ratioWithinRangeToSingleSample: number | null;
  ratioRebuildRangeToSingleSample: number | null;
  explanation: string;
}

export interface AaControlSummary {
  sequenceLabel: string;
  blockCount: number;
  completedBlocks: number;
  distinctContextCount: number;
  allRebuildsDistinctContexts: boolean;
  sharedStreamPreserved: boolean;
  overallMeanMs: number | null;
  overallMedianMs: number | null;
  betweenRebuildRangeMs: number | null;
  betweenRebuildStdDevMs: number | null;
  pooledWithinBlockStdDevMs: number | null;
  pooledWithinBlockStdDevMsFixed6?: string | null;
  maxWithinBlockRangeMs?: number | null;
  maxWithinBlockRangeMsFixed6?: string | null;
  totalValidCaptures?: number;
  independentStatisticalUnitsCount?: number;
  symmetricPreBlockWaitRequestedMs?: number;
  symmetricPreBlockWaitVerified?: boolean;
  stableRebuildsThresholdMs: number;
  stableRebuildsConfirmed: boolean;
  outliersDetected: boolean;
}

export interface PerBlockPrecisionStats {
  blockId: string;
  audioContextLogicalId: string;
  validTrialCount: number;
  meanRtlMs: number | null;
  stdDevRtlMs: number | null;
  rangeRtlMs: number | null;
  stdDevRtlMsFixed6: string | null;
  rangeRtlMsFixed6: string | null;
  distinctSubSampleValuesCount: number;
  distinctIntegerLagCount: number;
}

export interface VarianceDecomposition {
  withinCycleVariability: {
    balancedMeanWithinStdDevMs: number | null;
    balancedMaxWithinRangeMs: number | null;
    lowLatencyMeanWithinStdDevMs: number | null;
    lowLatencyMaxWithinRangeMs: number | null;
    pooledWithinBlockStdDevMs: number | null;
    pooledWithinBlockStdDevMsFixed6?: string | null;
    maxWithinBlockRangeMs: number | null;
    maxWithinBlockRangeMsFixed6?: string | null;
    perBlockPrecisionStats?: PerBlockPrecisionStats[];
  };
  aaRebuildVariability: AaRebuildVariabilitySummary;
  betweenRebuildVariability: {
    balancedRebuildMeansMs: number[];
    balancedBetweenRebuildRangeMs: number | null;
    balancedBetweenRebuildStdDevMs: number | null;
    lowLatencyRebuildMeansMs: number[];
    lowLatencyBetweenRebuildRangeMs: number | null;
    lowLatencyBetweenRebuildStdDevMs: number | null;
    maxBetweenRebuildRangeMs: number | null;
  };
  betweenProfileDifference: {
    /** lowLatency.meanMs - balanced.meanMs */
    absoluteDiffMs: number | null;
    absMagnitudeMs: number | null;
    /** ((lowLatency.meanMs - balanced.meanMs) / balanced.meanMs) * 100 */
    percentDiff: number | null;
    medianDiffMs: number | null;
    interCycleDiffRangeMs: number | null;
    interCycleDiffStdDevMs: number | null;
    consistentDirectionAcrossCycles: boolean;
  };
  outliers: OutlierDetectionSummary;
  instrumentResolution: InstrumentResolutionAnalysis;
}

export interface ControlledComparisonIntegrityResult {
  passed: boolean;
  initialProfileRestored: boolean;
  finalProfile: PerformanceProfileId;
  finalAudioContextLogicalId: string;
  finalAudioContextState: AudioContextState | 'uninitialized';
  sharedStreamLive: boolean;
  sharedStreamId: string | null;
  unexpectedStreamsCount: number;
  testerConsumersRemaining: number;
  temporaryNodesDisconnected: boolean;
  transportStop: boolean;
  monitorsOff: boolean;
  auxLoopbackOff: boolean;
  sampleRatePreserved: boolean;
  noPendingRebuilds: boolean;
  engineGraphRestored?: boolean;
  checks: Array<{ id: string; label: string; passed: boolean; detail: string }>;
}

export interface ControlledComparisonProgress {
  phase: ControlledComparisonPhaseId;
  phaseLabel: string;
  cycleIndex: number;
  totalCycles: number;
  blockIndex: number;
  totalBlocks: number;
  activeProfile: ComparisonTargetProfile | null;
  trialIndex: number;
  totalTrials: number;
  audioContextLogicalId: string;
  latencyHintPassedToConstructor: AudioContextLatencyCategory | null;
  streamId: string | null;
  streamLive: boolean;
  elapsedMs: number;
  recentTrials: ControlledProfileTrialRecord[];
  warnings: string[];
}

export type CalibrationSuspectedCause =
  | 'none'
  | 'no-return-or-routing'
  | 'weak-signal-needs-safe-gain'
  | 'excessive-background-noise'
  | 'input-clipping'
  | 'feedback-or-mix-knob'
  | 'output-sink-default'
  | 'precondition-or-stream';

export interface CalibrationAttemptRecord {
  attemptIndex: number;
  requestedGain: number;
  appliedGain: number;
  valid: boolean;
  invalidReason: string | null;
  invalidDetail: string | null;
  signalRms: number;
  signalActiveRms: number | null;
  noiseFloorRms: number;
  noiseFloorPeak: number;
  peak: number;
  truePeak: number | null;
  minLevel: number | null;
  maxLevel: number | null;
  snrDb: number | null;
  activeSnrDb: number | null;
  requiredMinSnrDb: number;
  requiredPeakRatioVsNoise: number;
  requiredMinCorrelation: number;
  validSampleCount: number;
  discardedSamples: number;
  captureSampleRate: number;
  inputChannelIndex: number;
  inputChannelCount: number | null;
  outputChannelIndex: number;
  generatedSignalState: string;
  physicalOutputState: string;
  correlation: number;
  secondaryPeakCorrelation: number;
  peakToSecondaryMargin: number;
  clipped: boolean;
  rejectionReason: string | null;
}

export interface CalibrationRoutingVerification {
  generatorOutputChannel: number;
  generatorOutputLabel: string;
  outputDeviceId: string;
  outputDeviceLabel: string;
  effectiveSinkId: string;
  outputSinkApplied: boolean;
  usingDefaultSystemOutput: boolean;
  captureInputChannel: number;
  captureInputLabel: string;
  inputDeviceId: string;
  inputDeviceLabel: string;
  sharedStreamId: string | null;
  sharedStreamMatchesSelectedInput: boolean;
  inputChannelCount: number | null;
  hadInputSignalBus: boolean;
  trackSampleRate: number | null;
  contextSampleRate: number;
  digitalVsAnalogNote: string;
  verified: boolean;
  warnings: string[];
}

export interface CalibrationDiagnosticReport {
  status: 'APROBADA' | 'RECHAZADA' | 'NO_EJECUTADA';
  signalReceived: boolean;
  signalRms: number | null;
  signalActiveRms: number | null;
  noiseFloorRms: number | null;
  noiseFloorPeak: number | null;
  peak: number | null;
  truePeak: number | null;
  minLevel: number | null;
  maxLevel: number | null;
  snrDb: number | null;
  activeSnrDb: number | null;
  requiredMinSnrDb: number;
  requiredMinPeakVsNoise: number | null;
  requiredMinCorrelation: number;
  requestedGain: number | null;
  appliedGain: number | null;
  validSampleCount: number;
  discardedSamples: number;
  actualCaptureSampleRate: number | null;
  inputChannelUsed: string;
  generatedSignalState: string;
  physicalOutputState: string;
  correlation: number | null;
  clipped: boolean;
  rejectionReason: string | null;
  suspectedCauseCategory: CalibrationSuspectedCause;
  suggestedSafeGain: number | null;
  actionableChecklist: string[];
  routingVerification: CalibrationRoutingVerification;
  attempts: CalibrationAttemptRecord[];
}

export interface ControlledProfileComparisonReport {
  runId: string;
  experimentMode: ControlledComparisonExperimentMode;
  title: string;
  startedAtIso: string;
  completedAtIso: string;
  durationMs: number;
  verdict: ControlledComparisonVerdict;
  conclusionHeadline: string;
  conclusionDetail: string;
  limitationDetected: boolean;
  limitationReason: string | null;
  abortedByUser: boolean;
  abortReason: string | null;
  hardwareContext: {
    inputDeviceId: string;
    inputDeviceLabel: string;
    outputDeviceId: string;
    outputDeviceLabel: string;
    audioBoxDetected: boolean;
    initialProfile: PerformanceProfileId;
    restoredProfile: PerformanceProfileId;
    initialAudioContextLogicalId: string;
    sampleRateHz: number;
    audioBackend: string;
    sharedStreamId: string | null;
    streamAcquisitionMode: SharedMediaStreamAcquisitionMode | 'unacquired';
    calibratedGain: number | null;
    totalRebuildsExecuted: number;
    distinctAudioContextIds: string[];
    distinctStreamIds: string[];
    sharedStreamPreservedAcrossAllRebuilds: boolean;
    extraStreamsOpenedDuringTest: number;
  };
  calibrationDiagnostic: CalibrationDiagnosticReport;
  contextRecords: ControlledProfileContextRecord[];
  blocks: ControlledProfileBlockRecord[];
  trials: ControlledProfileTrialRecord[];
  profileStats: {
    balanced: ProfileAggregateStats;
    lowLatency: ProfileAggregateStats;
  };
  cycles: CycleComparisonRecord[];
  aaControlAnalysis: AaControlSummary | null;
  isolatedExperimentAnalysis?: AaIsolatedExperimentAnalysis | null;
  varianceDecomposition: VarianceDecomposition;
  captureIndependenceAudit: {
    allTrialIdsUnique: boolean;
    totalRecordedTrials: number;
    distinctTrialIds: number;
    monotonicallyIncreasingFramesPerContext: boolean;
    identicalRoundTripMsAcrossTrials: boolean;
    distinctSubSampleValuesAcrossRun?: number;
    distinctSubSampleValuesPerBlock?: Array<{
      blockId: string;
      audioContextLogicalId: string;
      validTrialCount: number;
      distinctSubSampleValuesCount: number;
    }>;
    totalCapturesCount?: number;
    independentStatisticalUnitsCount?: number;
    statisticalUnitNote?: string;
    explanation: string;
  };
  integrity: ControlledComparisonIntegrityResult;
  warnings: string[];
  errors: string[];
}

export interface ControlledProfileComparisonOptions {
  mode?: ControlledComparisonExperimentMode;
  aaBlockCount?: number;
  aaBaselineReport?: ControlledProfileComparisonReport | null;
  inputDeviceId?: string;
  inputChannelIndex?: number;
  outputChannelIndex?: number;
  requireAudioBoxGo?: boolean;
  cycleCount?: number;
  trialsPerBlock?: number;
  stabilizationWindowMs?: number;
  interTrialPauseMs?: number;
  interBlockPauseMs?: number;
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
  onProgress?: (progress: ControlledComparisonProgress) => void;
}

const MIN_GAIN = 0.06;
const MAX_GAIN = 0.50;

function clampCalGain(g: number): number {
  return Math.max(MIN_GAIN, Math.min(MAX_GAIN, Number(g.toFixed(3))));
}

function computeStatsFromValues(values: readonly number[]): {
  mean: number | null;
  median: number | null;
  min: number | null;
  max: number | null;
  stdDev: number | null;
  range: number | null;
} {
  const valid = values.filter((v) => typeof v === 'number' && Number.isFinite(v));
  if (valid.length === 0) {
    return {
      mean: null,
      median: null,
      min: null,
      max: null,
      stdDev: null,
      range: null,
    };
  }
  const sorted = [...valid].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const mean = sum / sorted.length;
  const mid = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) * 0.5;
  const min = sorted[0];
  const max = sorted[sorted.length - 1];
  const variance = sorted.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) / sorted.length;
  return {
    mean,
    median,
    min,
    max,
    stdDev: Math.sqrt(variance),
    range: max - min,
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
  const fallback = physicalInputs.find((d) => d.deviceId !== 'default') ?? physicalInputs[0];
  return {
    deviceId: requestedDeviceId ?? fallback?.deviceId ?? 'default',
    label: fallback ? fallback.profileName ?? fallback.label : 'Sin entrada detectada',
    isAudioBox: Boolean(
      fallback && /audiobox|presonus/i.test(`${fallback.label} ${fallback.profileName ?? ''}`)
    ),
  };
}

function summarizeProfileAggregate(
  profile: ComparisonTargetProfile,
  blocks: readonly ControlledProfileBlockRecord[]
): ProfileAggregateStats {
  const matchingBlocks = blocks.filter((b) => b.profile === profile);
  const allTrials = matchingBlocks.flatMap((b) => b.trials);
  const validValues = allTrials
    .filter((t) => t.valid && Number.isFinite(t.roundTripMs))
    .map((t) => t.roundTripMs);
  const stats = computeStatsFromValues(validValues);
  const blockMeansMs = matchingBlocks
    .map((b) => b.meanRtlMs)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const baseLatencyValuesMs = matchingBlocks
    .map((b) => b.baseLatencyMs)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const outputLatencyValuesMs = matchingBlocks
    .map((b) => b.outputLatencyMs)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));

  return {
    profile,
    expectedLatencyHint: resolvePerformanceProfile(profile).audioContextLatencyHint,
    blockCount: matchingBlocks.length,
    validTrialCount: validValues.length,
    totalTrialCount: allTrials.length,
    meanMs: stats.mean,
    medianMs: stats.median,
    minMs: stats.min,
    maxMs: stats.max,
    stdDevMs: stats.stdDev,
    rangeMs: stats.range,
    blockMeansMs,
    baseLatencyValuesMs,
    outputLatencyValuesMs,
  };
}

function detectOutliersPerProfile(
  blocks: readonly ControlledProfileBlockRecord[]
): OutlierDetectionSummary {
  const thresholdFloorMs = 5.0;
  const groups: Array<ComparisonTargetProfile> = ['balanced', 'low-latency'];
  const outliers: BlockOutlierRecord[] = [];
  let evaluatedBlockCount = 0;

  for (const profile of groups) {
    const validBlocks = blocks.filter(
      (b) =>
        b.profile === profile &&
        typeof b.meanRtlMs === 'number' &&
        Number.isFinite(b.meanRtlMs)
    );
    if (validBlocks.length < 3) continue;
    evaluatedBlockCount += validBlocks.length;

    const means = validBlocks.map((b) => b.meanRtlMs!);
    const stats = computeStatsFromValues(means);
    const median = stats.median!;
    const absDevs = means.map((m) => Math.abs(m - median));
    const mad = computeStatsFromValues(absDevs).median ?? 0;
    const scaledMad = mad * 1.4826;
    const threshold = Math.max(thresholdFloorMs, scaledMad * 3);

    for (const blk of validBlocks) {
      const dev = blk.meanRtlMs! - median;
      const absDev = Math.abs(dev);
      if (absDev > threshold) {
        const madScore = scaledMad > 1e-6 ? absDev / scaledMad : null;
        outliers.push({
          blockId: blk.blockId,
          audioContextLogicalId: blk.audioContextLogicalId,
          profile,
          meanRtlMs: blk.meanRtlMs!,
          medianBaselineMs: median,
          deviationFromMedianMs: dev,
          madScore,
          reason: `${blk.blockId} (${blk.audioContextLogicalId}) registró ${blk.meanRtlMs!.toFixed(2)} ms (${dev >= 0 ? '+' : ''}${dev.toFixed(2)} ms respecto a mediana ${median.toFixed(2)} ms de ${profile}; umbral=${threshold.toFixed(2)} ms).`,
        });
      }
    }
  }

  return {
    detected: outliers.length > 0,
    method: 'MAD-por-perfil (umbral max(5.0 ms, 3 * 1.4826 * MAD))',
    evaluatedBlockCount,
    thresholdDeviationFloorMs: thresholdFloorMs,
    outliers,
  };
}

function buildVarianceDecomposition(args: {
  experimentMode: ControlledComparisonExperimentMode;
  sampleRateHz: number;
  blocks: readonly ControlledProfileBlockRecord[];
  cycles: readonly CycleComparisonRecord[];
  balancedStats: ProfileAggregateStats;
  lowLatencyStats: ProfileAggregateStats;
  aaBaselineReport?: ControlledProfileComparisonReport | null;
}): VarianceDecomposition {
  const balancedBlocks = args.blocks.filter((b) => b.profile === 'balanced');
  const lowBlocks = args.blocks.filter((b) => b.profile === 'low-latency');

  const bWithinStds = balancedBlocks
    .map((b) => b.stdDevRtlMs)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const bWithinRanges = balancedBlocks
    .map((b) => b.rangeRtlMs)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const lWithinStds = lowBlocks
    .map((b) => b.stdDevRtlMs)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const lWithinRanges = lowBlocks
    .map((b) => b.rangeRtlMs)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));

  const allWithinStds = [...bWithinStds, ...lWithinStds];
  const allWithinRanges = [...bWithinRanges, ...lWithinRanges];

  const pooledWithinBlockStdDevMs =
    allWithinStds.length > 0
      ? Math.sqrt(
          allWithinStds.reduce((acc, s) => acc + s * s, 0) / allWithinStds.length
        )
      : null;
  const maxWithinBlockRangeMs =
    allWithinRanges.length > 0 ? Math.max(...allWithinRanges) : null;

  const bRebuildStats = computeStatsFromValues(args.balancedStats.blockMeansMs);
  const lRebuildStats = computeStatsFromValues(args.lowLatencyStats.blockMeansMs);

  const rebuildRanges = [bRebuildStats.range, lRebuildStats.range].filter(
    (v): v is number => typeof v === 'number' && Number.isFinite(v)
  );
  const maxBetweenRebuildRangeMs =
    rebuildRanges.length > 0 ? Math.max(...rebuildRanges) : null;

  const outliers = detectOutliersPerProfile(args.blocks);

  const isAnyAaMode =
    args.experimentMode === 'aa-rebuild-control' ||
    args.experimentMode === 'aa-rebuild-control-isolated';

  let aaRebuildVariability: AaRebuildVariabilitySummary;
  if (isAnyAaMode) {
    const validBalanced = balancedBlocks.filter(
      (b) => typeof b.meanRtlMs === 'number' && Number.isFinite(b.meanRtlMs)
    );
    const aaMeans = validBalanced.map((b) => b.meanRtlMs!);
    const aaStats = computeStatsFromValues(aaMeans);
    const modeTag =
      args.experimentMode === 'aa-rebuild-control-isolated'
        ? 'A/A Experimental (sin MediaStreamAudioSourceNode de AudioEngine)'
        : 'A/A Control';
    aaRebuildVariability = {
      source: validBalanced.length >= 2 ? 'measured-aa-run' : 'unavailable',
      blockIds: validBalanced.map((b) => b.blockId),
      blockMeansMs: aaMeans,
      meanMs: aaStats.mean,
      medianMs: aaStats.median,
      minMs: aaStats.min,
      maxMs: aaStats.max,
      stdDevMs: validBalanced.length >= 2 ? aaStats.stdDev : null,
      rangeMs: validBalanced.length >= 2 ? aaStats.range : null,
      outlierBlockIds: outliers.outliers.map((o) => o.blockId),
      note:
        validBalanced.length >= 2
          ? `Medición directa ${modeTag} (${validBalanced.length} reconstrucciones BALANCED→BALANCED): rango=${aaStats.range!.toFixed(3)} ms, σ=${aaStats.stdDev!.toFixed(3)} ms.`
          : `No se obtuvieron suficientes bloques válidos en ${modeTag} para cuantificar variabilidad entre reconstrucciones.`,
    };
  } else if (
    args.aaBaselineReport &&
    args.aaBaselineReport.experimentMode === 'aa-rebuild-control' &&
    args.aaBaselineReport.varianceDecomposition.aaRebuildVariability.rangeMs !== null
  ) {
    const baseAa = args.aaBaselineReport.varianceDecomposition.aaRebuildVariability;
    aaRebuildVariability = {
      ...baseAa,
      source: 'provided-aa-baseline',
      note: `Referencia A/A previa (${args.aaBaselineReport.runId}): rango=${baseAa.rangeMs!.toFixed(3)} ms, σ=${baseAa.stdDevMs?.toFixed(3) ?? 'N/D'} ms.`,
    };
  } else {
    const validBalanced = balancedBlocks.filter(
      (b) => typeof b.meanRtlMs === 'number' && Number.isFinite(b.meanRtlMs)
    );
    const bMeans = validBalanced.map((b) => b.meanRtlMs!);
    aaRebuildVariability = {
      source: validBalanced.length >= 2 ? 'balanced-blocks-in-comparison' : 'unavailable',
      blockIds: validBalanced.map((b) => b.blockId),
      blockMeansMs: bMeans,
      meanMs: bRebuildStats.mean,
      medianMs: bRebuildStats.median,
      minMs: bRebuildStats.min,
      maxMs: bRebuildStats.max,
      stdDevMs: validBalanced.length >= 2 ? bRebuildStats.stdDev : null,
      rangeMs: validBalanced.length >= 2 ? bRebuildStats.range : null,
      outlierBlockIds: outliers.outliers
        .filter((o) => o.profile === 'balanced')
        .map((o) => o.blockId),
      note:
        validBalanced.length >= 2
          ? `Estimada desde bloques repetidos BALANCED dentro de Prueba G (sin corrida A/A separada adjunta): rango=${bRebuildStats.range!.toFixed(3)} ms.`
          : 'Se requiere ejecutar Control A/A o al menos 2 bloques BALANCED válidos.',
    };
  }

  const isAa = isAnyAaMode;
  const absoluteDiffMs =
    !isAa && args.balancedStats.meanMs !== null && args.lowLatencyStats.meanMs !== null
      ? args.lowLatencyStats.meanMs - args.balancedStats.meanMs
      : null;
  const absMagnitudeMs =
    absoluteDiffMs !== null ? Math.abs(absoluteDiffMs) : null;
  const percentDiff =
    absoluteDiffMs !== null &&
    args.balancedStats.meanMs !== null &&
    args.balancedStats.meanMs > 0
      ? (absoluteDiffMs / args.balancedStats.meanMs) * 100
      : null;
  const medianDiffMs =
    !isAa && args.balancedStats.medianMs !== null && args.lowLatencyStats.medianMs !== null
      ? args.lowLatencyStats.medianMs - args.balancedStats.medianMs
      : null;

  const cycleDiffs = isAa
    ? []
    : args.cycles
        .map((c) => c.diffMs)
        .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const cycleDiffStats = computeStatsFromValues(cycleDiffs);
  const consistentDirectionAcrossCycles =
    !isAa &&
    cycleDiffs.length >= 2 &&
    (cycleDiffs.every((d) => d < -0.05) || cycleDiffs.every((d) => d > 0.05));

  const safeSr = args.sampleRateHz > 0 ? args.sampleRateHz : 48000;
  const singleSampleMs = 1000 / safeSr;
  const effectiveRebuildRange =
    aaRebuildVariability.rangeMs ?? maxBetweenRebuildRangeMs ?? null;
  const ratioWithinRangeToSingleSample =
    maxWithinBlockRangeMs !== null ? maxWithinBlockRangeMs / singleSampleMs : null;
  const ratioRebuildRangeToSingleSample =
    effectiveRebuildRange !== null ? effectiveRebuildRange / singleSampleMs : null;

  const instrumentResolution: InstrumentResolutionAnalysis = {
    sampleRateHz: safeSr,
    singleSampleMs,
    parabolicSubSampleInterpolationSupported: true,
    observedWithinBlockStdDevMs: pooledWithinBlockStdDevMs,
    observedWithinBlockRangeMs: maxWithinBlockRangeMs,
    observedBetweenRebuildRangeMs: effectiveRebuildRange,
    ratioWithinRangeToSingleSample,
    ratioRebuildRangeToSingleSample,
    explanation:
      effectiveRebuildRange !== null
        ? `1 muestra @ ${safeSr} Hz = ${singleSampleMs.toFixed(6)} ms (con refinamiento parabólico sub-muestra). Variabilidad intra-bloque máx=${maxWithinBlockRangeMs !== null ? maxWithinBlockRangeMs.toFixed(4) : 'N/D'} ms (${ratioWithinRangeToSingleSample !== null ? ratioWithinRangeToSingleSample.toFixed(2) : 'N/D'}× muestra) frente a variación entre reconstrucciones=${effectiveRebuildRange.toFixed(4)} ms (${ratioRebuildRangeToSingleSample!.toFixed(1)}× muestra).`
        : `1 muestra @ ${safeSr} Hz = ${singleSampleMs.toFixed(6)} ms con interpolación parabólica sub-muestra.`,
  };

  const perBlockPrecisionStats: PerBlockPrecisionStats[] = args.blocks.map((b) => {
    const validRtls = b.trials
      .filter((t) => t.valid && Number.isFinite(t.roundTripMs))
      .map((t) => t.roundTripMs);
    const validIntLags = b.trials
      .filter((t) => t.valid && Number.isFinite(t.integerLagSamples))
      .map((t) => t.integerLagSamples);
    const distinctSubSample =
      typeof b.distinctSubSampleValuesCount === 'number'
        ? b.distinctSubSampleValuesCount
        : new Set(validRtls.map((v) => v.toFixed(6))).size;
    const distinctIntLag =
      typeof b.distinctIntegerLagCount === 'number'
        ? b.distinctIntegerLagCount
        : new Set(validIntLags).size;
    return {
      blockId: b.blockId,
      audioContextLogicalId: b.audioContextLogicalId,
      validTrialCount: b.validTrialCount,
      meanRtlMs: b.meanRtlMs,
      stdDevRtlMs: b.stdDevRtlMs,
      rangeRtlMs: b.rangeRtlMs,
      stdDevRtlMsFixed6:
        typeof b.stdDevRtlMs === 'number' && Number.isFinite(b.stdDevRtlMs)
          ? b.stdDevRtlMs.toFixed(6)
          : null,
      rangeRtlMsFixed6:
        typeof b.rangeRtlMs === 'number' && Number.isFinite(b.rangeRtlMs)
          ? b.rangeRtlMs.toFixed(6)
          : null,
      distinctSubSampleValuesCount: distinctSubSample,
      distinctIntegerLagCount: distinctIntLag,
    };
  });

  return {
    withinCycleVariability: {
      balancedMeanWithinStdDevMs:
        bWithinStds.length > 0
          ? bWithinStds.reduce((a, b) => a + b, 0) / bWithinStds.length
          : null,
      balancedMaxWithinRangeMs: bWithinRanges.length > 0 ? Math.max(...bWithinRanges) : null,
      lowLatencyMeanWithinStdDevMs:
        lWithinStds.length > 0
          ? lWithinStds.reduce((a, b) => a + b, 0) / lWithinStds.length
          : null,
      lowLatencyMaxWithinRangeMs: lWithinRanges.length > 0 ? Math.max(...lWithinRanges) : null,
      pooledWithinBlockStdDevMs,
      pooledWithinBlockStdDevMsFixed6:
        pooledWithinBlockStdDevMs !== null ? pooledWithinBlockStdDevMs.toFixed(6) : null,
      maxWithinBlockRangeMs,
      maxWithinBlockRangeMsFixed6:
        maxWithinBlockRangeMs !== null ? maxWithinBlockRangeMs.toFixed(6) : null,
      perBlockPrecisionStats,
    },
    aaRebuildVariability,
    betweenRebuildVariability: {
      balancedRebuildMeansMs: [...args.balancedStats.blockMeansMs],
      balancedBetweenRebuildRangeMs:
        args.balancedStats.blockMeansMs.length >= 2 ? bRebuildStats.range : null,
      balancedBetweenRebuildStdDevMs:
        args.balancedStats.blockMeansMs.length >= 2 ? bRebuildStats.stdDev : null,
      lowLatencyRebuildMeansMs: [...args.lowLatencyStats.blockMeansMs],
      lowLatencyBetweenRebuildRangeMs:
        args.lowLatencyStats.blockMeansMs.length >= 2 ? lRebuildStats.range : null,
      lowLatencyBetweenRebuildStdDevMs:
        args.lowLatencyStats.blockMeansMs.length >= 2 ? lRebuildStats.stdDev : null,
      maxBetweenRebuildRangeMs,
    },
    betweenProfileDifference: {
      absoluteDiffMs,
      absMagnitudeMs,
      percentDiff,
      medianDiffMs,
      interCycleDiffRangeMs: cycleDiffs.length >= 2 ? cycleDiffStats.range : null,
      interCycleDiffStdDevMs: cycleDiffs.length >= 2 ? cycleDiffStats.stdDev : null,
      consistentDirectionAcrossCycles,
    },
    outliers,
    instrumentResolution,
  };
}

function evaluateVerdict(args: {
  experimentMode: ControlledComparisonExperimentMode;
  abortedByUser: boolean;
  limitationDetected: boolean;
  limitationReason: string | null;
  calibrationDiagnostic: CalibrationDiagnosticReport;
  blocks: readonly ControlledProfileBlockRecord[];
  cycles: readonly CycleComparisonRecord[];
  balancedStats: ProfileAggregateStats;
  lowLatencyStats: ProfileAggregateStats;
  variance: VarianceDecomposition;
  isolatedChecks?: {
    engineSourceCreationOmittedInAllBlocks: boolean;
    engineGraphRestoredVerified: boolean;
    engineGraphRestorationDetail: string;
  } | null;
}): {
  verdict: ControlledComparisonVerdict;
  headline: string;
  detail: string;
  aaSummary: AaControlSummary | null;
} {
  const isIsolatedExp = args.experimentMode === 'aa-rebuild-control-isolated';

  if (args.abortedByUser) {
    return {
      verdict: isIsolatedExp ? 'EXPERIMENTAL_ABORTADO' : 'ABORTADO',
      headline: isIsolatedExp
        ? 'Control A/A Experimental cancelado por el usuario'
        : args.experimentMode === 'aa-rebuild-control'
          ? 'Control A/A cancelado por el usuario'
          : 'Comparación cancelada por el usuario',
      detail: isIsolatedExp
        ? 'El ensayo experimental fue interrumpido y el grafo completo de AudioEngine fue restaurado de forma segura.'
        : 'El ensayo fue interrumpido y el motor fue restaurado de forma segura.',
      aaSummary: null,
    };
  }
  if (args.limitationDetected) {
    return {
      verdict: isIsolatedExp ? 'EXPERIMENTAL_LIMITACION' : 'LIMITACIÓN',
      headline: isIsolatedExp
        ? 'Limitación técnica: no fue posible aislar el nodo de AudioEngine de forma segura'
        : 'No fue posible completar el ensayo controlado con stream preservado',
      detail:
        args.limitationReason ??
        (isIsolatedExp
          ? 'El entorno o controlador no permitió omitir la creación del MediaStreamAudioSourceNode de AudioEngine preservando el stream compartido y restaurando el grafo completo.'
          : 'El navegador o motor no permitió completar las reconstrucciones conservando el MediaStream compartido.'),
      aaSummary: null,
    };
  }

  if (args.calibrationDiagnostic.status === 'RECHAZADA') {
    return {
      verdict: isIsolatedExp ? 'EXPERIMENTAL_INVALIDO' : 'INVÁLIDO',
      headline: isIsolatedExp
        ? 'Calibración física rechazada antes de iniciar los bloques experimentales A/A'
        : 'Calibración física rechazada antes de iniciar los bloques controlados',
      detail:
        args.calibrationDiagnostic.rejectionReason ??
        'La señal de calibración no alcanzó los criterios mínimos de validez.',
      aaSummary: null,
    };
  }

  if (args.experimentMode === 'aa-rebuild-control' || isIsolatedExp) {
    const aaVar = args.variance.aaRebuildVariability;
    const validAaBlocks = args.blocks.filter(
      (b) => typeof b.meanRtlMs === 'number' && Number.isFinite(b.meanRtlMs)
    );
    const distinctCtxs = new Set(args.blocks.map((b) => b.audioContextLogicalId));
    const allDistinct = distinctCtxs.size === args.blocks.length && args.blocks.length >= 2;
    const sharedPreserved = args.blocks.every((b) => b.streamPreservedAcrossRebuild);
    const stableThresholdMs = isIsolatedExp
      ? 2.0
      : Math.max(
          2.0,
          (args.variance.withinCycleVariability.pooledWithinBlockStdDevMs ?? 0) * 3
        );

    const pooledStd = args.variance.withinCycleVariability.pooledWithinBlockStdDevMs;
    const maxWithinRange = args.variance.withinCycleVariability.maxWithinBlockRangeMs;
    const totalValidCaps = args.blocks.reduce((acc, b) => acc + b.validTrialCount, 0);
    const independentUnits = distinctCtxs.size;
    const preWaits = args.blocks
      .map((b) => b.preBlockWait)
      .filter((w): w is PreBlockWaitTelemetry => Boolean(w));
    const symmetricReqMs = preWaits.length > 0 ? preWaits[0].requestedWaitMs : 0;
    const symmetricVerified =
      args.blocks.length > 0 &&
      preWaits.length === args.blocks.length &&
      preWaits.every(
        (w) =>
          w.requestedWaitMs === symmetricReqMs &&
          (symmetricReqMs === 0 ? true : w.waitExecuted && w.actualWaitMs !== null)
      );

    if (validAaBlocks.length < 2 || aaVar.rangeMs === null || aaVar.meanMs === null) {
      return {
        verdict: isIsolatedExp ? 'EXPERIMENTAL_INVALIDO' : 'INVÁLIDO',
        headline: isIsolatedExp
          ? 'Datos insuficientes en Control A/A Experimental (Sin nodo AudioEngine)'
          : 'Datos insuficientes en Control A/A (BALANCED → BALANCED → BALANCED)',
        detail:
          args.calibrationDiagnostic.rejectionReason ??
          'No se obtuvieron al menos 2 bloques BALANCED válidos con reconstrucción controlada.',
        aaSummary: {
          sequenceLabel: args.blocks.map(() => 'BALANCED').join(' → ') || 'BALANCED → BALANCED → BALANCED',
          blockCount: args.blocks.length,
          completedBlocks: validAaBlocks.length,
          distinctContextCount: distinctCtxs.size,
          allRebuildsDistinctContexts: allDistinct,
          sharedStreamPreserved: sharedPreserved,
          overallMeanMs: aaVar.meanMs,
          overallMedianMs: aaVar.medianMs,
          betweenRebuildRangeMs: aaVar.rangeMs,
          betweenRebuildStdDevMs: aaVar.stdDevMs,
          pooledWithinBlockStdDevMs: pooledStd,
          pooledWithinBlockStdDevMsFixed6: pooledStd !== null ? pooledStd.toFixed(6) : null,
          maxWithinBlockRangeMs: maxWithinRange,
          maxWithinBlockRangeMsFixed6: maxWithinRange !== null ? maxWithinRange.toFixed(6) : null,
          totalValidCaptures: totalValidCaps,
          independentStatisticalUnitsCount: independentUnits,
          symmetricPreBlockWaitRequestedMs: symmetricReqMs,
          symmetricPreBlockWaitVerified: symmetricVerified,
          stableRebuildsThresholdMs: stableThresholdMs,
          stableRebuildsConfirmed: false,
          outliersDetected: args.variance.outliers.detected,
        },
      };
    }

    const highVariability =
      args.variance.outliers.detected || aaVar.rangeMs > stableThresholdMs;
    const aaSummary: AaControlSummary = {
      sequenceLabel: args.blocks.map(() => 'BALANCED').join(' → '),
      blockCount: args.blocks.length,
      completedBlocks: validAaBlocks.length,
      distinctContextCount: distinctCtxs.size,
      allRebuildsDistinctContexts: allDistinct,
      sharedStreamPreserved: sharedPreserved,
      overallMeanMs: aaVar.meanMs,
      overallMedianMs: aaVar.medianMs,
      betweenRebuildRangeMs: aaVar.rangeMs,
      betweenRebuildStdDevMs: aaVar.stdDevMs,
      pooledWithinBlockStdDevMs: pooledStd,
      pooledWithinBlockStdDevMsFixed6: pooledStd !== null ? pooledStd.toFixed(6) : null,
      maxWithinBlockRangeMs: maxWithinRange,
      maxWithinBlockRangeMsFixed6: maxWithinRange !== null ? maxWithinRange.toFixed(6) : null,
      totalValidCaptures: totalValidCaps,
      independentStatisticalUnitsCount: independentUnits,
      symmetricPreBlockWaitRequestedMs: symmetricReqMs,
      symmetricPreBlockWaitVerified: symmetricVerified,
      stableRebuildsThresholdMs: stableThresholdMs,
      stableRebuildsConfirmed:
        !highVariability &&
        (!isIsolatedExp ||
          Boolean(
            args.isolatedChecks?.engineSourceCreationOmittedInAllBlocks &&
              args.isolatedChecks?.engineGraphRestoredVerified
          )),
      outliersDetected: args.variance.outliers.detected,
    };

    if (isIsolatedExp) {
      if (
        !args.isolatedChecks?.engineSourceCreationOmittedInAllBlocks ||
        !args.isolatedChecks?.engineGraphRestoredVerified
      ) {
        return {
          verdict: 'EXPERIMENTAL_LIMITACION',
          headline:
            'A/A Experimental: no se confirmó aislamiento completo o restauración íntegra del grafo de AudioEngine',
          detail: !args.isolatedChecks?.engineSourceCreationOmittedInAllBlocks
            ? 'Al menos un bloque experimental no confirmó omisión completa del MediaStreamAudioSourceNode de AudioEngine (engineBoundMediaStreamSourceCount !== 0).'
            : `La restauración final del grafo de AudioEngine no se verificó íntegramente: ${args.isolatedChecks.engineGraphRestorationDetail}`,
          aaSummary,
        };
      }

      if (highVariability) {
        const outlierNote = args.variance.outliers.detected
          ? ` Atípicos detectados: ${args.variance.outliers.outliers.map((o) => `${o.blockId}=${o.meanRtlMs.toFixed(2)}ms`).join(', ')}.`
          : '';
        return {
          verdict: 'EXPERIMENTAL_VARIABILIDAD_ELEVADA',
          headline: `Control A/A Experimental (Sin nodo Engine): variabilidad elevada entre reconstrucciones (rango ${aaVar.rangeMs.toFixed(2)} ms · σ=${aaVar.stdDevMs?.toFixed(2) ?? 'N/D'} ms)`,
          detail: `Omitiendo exclusivamente la creación del MediaStreamAudioSourceNode de AudioEngine (solo 1 nodo del tester sobre el MediaStream compartido), las ${validAaBlocks.length} reconstrucciones BALANCED registraron medias [${aaVar.blockMeansMs.map((m) => m.toFixed(3)).join(', ')}] ms con rango ${aaVar.rangeMs.toFixed(3)} ms > ${stableThresholdMs.toFixed(2)} ms. Grafo de AudioEngine restaurado íntegramente al finalizar.${outlierNote}`,
          aaSummary,
        };
      }

      return {
        verdict: 'EXPERIMENTAL_ESTABLE',
        headline: `Control A/A Experimental (Sin nodo Engine): reconstrucciones estables (rango ${aaVar.rangeMs.toFixed(2)} ms · prom ${aaVar.meanMs.toFixed(2)} ms)`,
        detail: `Omitiendo exclusivamente la creación del MediaStreamAudioSourceNode de AudioEngine (solo 1 nodo del tester sobre el MediaStream compartido), las ${validAaBlocks.length} reconstrucciones BALANCED registraron medias [${aaVar.blockMeansMs.map((m) => m.toFixed(3)).join(', ')}] ms con rango ${aaVar.rangeMs.toFixed(3)} ms ≤ ${stableThresholdMs.toFixed(2)} ms (σ=${aaVar.stdDevMs?.toFixed(3) ?? '0.000'} ms), capturas válidas y restauración íntegra del grafo de AudioEngine.`,
        aaSummary,
      };
    }

    if (highVariability) {
      const outlierNote = args.variance.outliers.detected
        ? ` Atípicos detectados: ${args.variance.outliers.outliers.map((o) => `${o.blockId}=${o.meanRtlMs.toFixed(2)}ms`).join(', ')}.`
        : '';
      return {
        verdict: 'AA_VARIABILIDAD_ELEVADA',
        headline: `Control A/A: variabilidad elevada entre reconstrucciones BALANCED (rango ${aaVar.rangeMs.toFixed(2)} ms · σ=${aaVar.stdDevMs?.toFixed(2) ?? 'N/D'} ms)`,
        detail: `Sin cambiar latencyHint ("balanced"), reconstruir el AudioContext introdujo una dispersión de ${aaVar.rangeMs.toFixed(2)} ms entre bloques [${aaVar.blockMeansMs.map((m) => m.toFixed(2)).join(', ')}] ms, superando el criterio de estabilidad (${stableThresholdMs.toFixed(2)} ms).${outlierNote}`,
        aaSummary,
      };
    }

    return {
      verdict: 'AA_ESTABLE',
      headline: `Control A/A: reconstrucciones BALANCED estables (rango ${aaVar.rangeMs.toFixed(2)} ms · prom ${aaVar.meanMs.toFixed(2)} ms)`,
      detail: `Sin cambiar latencyHint ("balanced"), las ${validAaBlocks.length} reconstrucciones controladas produjeron una variación de ${aaVar.rangeMs.toFixed(2)} ms (σ=${aaVar.stdDevMs?.toFixed(3) ?? '0.000'} ms), sin valores atípicos, por debajo del umbral de estabilidad (${stableThresholdMs.toFixed(2)} ms).`,
      aaSummary,
    };
  }

  const bMean = args.balancedStats.meanMs;
  const lMean = args.lowLatencyStats.meanMs;
  const diff = args.variance.betweenProfileDifference.absoluteDiffMs;
  const absDiff = args.variance.betweenProfileDifference.absMagnitudeMs;
  const pct = args.variance.betweenProfileDifference.percentDiff;

  if (
    bMean === null ||
    lMean === null ||
    diff === null ||
    absDiff === null ||
    pct === null ||
    args.cycles.filter((c) => c.diffMs !== null).length < 2
  ) {
    return {
      verdict: 'INVÁLIDO',
      headline: 'Datos insuficientes o capturas inválidas para comparar perfiles',
      detail:
        args.calibrationDiagnostic.rejectionReason ??
        'No se reunieron suficientes capturas físicas válidas en ambos perfiles durante los ciclos comparativos.',
      aaSummary: null,
    };
  }

  const maxRebuildRange =
    args.variance.betweenRebuildVariability.maxBetweenRebuildRangeMs ?? 0;
  const aaRefRange = args.variance.aaRebuildVariability.rangeMs ?? 0;
  const maxWithinRange =
    args.variance.withinCycleVariability.maxWithinBlockRangeMs ?? 0;
  const pooledWithinStd =
    args.variance.withinCycleVariability.pooledWithinBlockStdDevMs ?? 0;
  const consistent =
    args.variance.betweenProfileDifference.consistentDirectionAcrossCycles;

  // Threshold requires difference to exceed noise floor (0.5 ms), within-cycle variability, between-rebuild variability, and A/A baseline
  const noiseFloorMs = Math.max(
    0.5,
    maxRebuildRange,
    aaRefRange,
    maxWithinRange,
    pooledWithinStd * 2
  );

  const absMedianDiff =
    args.variance.betweenProfileDifference.medianDiffMs !== null
      ? Math.abs(args.variance.betweenProfileDifference.medianDiffMs)
      : null;

  if (
    !consistent ||
    absDiff <= noiseFloorMs ||
    (absMedianDiff !== null && absMedianDiff <= noiseFloorMs)
  ) {
    return {
      verdict: 'INCONCLUSO',
      headline: `Diferencia no concluyente entre BALANCED y LOW LATENCY (${diff >= 0 ? '+' : ''}${diff.toFixed(2)} ms · ${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%)`,
      detail: !consistent
        ? `Los ciclos mostraron direcciones inconsistentes (${args.cycles.map((c) => (c.diffMs !== null ? `${c.diffMs >= 0 ? '+' : ''}${c.diffMs.toFixed(2)} ms` : 'N/D')).join(', ')}). No se puede afirmar que LOW LATENCY reduzca físicamente la RTL en este hardware.`
        : `La diferencia observada (media=${absDiff.toFixed(2)} ms, mediana=${absMedianDiff !== null ? absMedianDiff.toFixed(2) : 'N/D'} ms) es menor o comparable a la variabilidad experimental (entre reconstrucciones max=${maxRebuildRange.toFixed(2)} ms, A/A=${aaRefRange.toFixed(2)} ms, intra-ciclo max=${maxWithinRange.toFixed(2)} ms, 2σ=${(pooledWithinStd * 2).toFixed(2)} ms). Resultado honestamente INCONCLUSO.`,
      aaSummary: null,
    };
  }

  if (diff < 0) {
    return {
      verdict: 'LOW_LATENCY_MEJORA',
      headline: `LOW LATENCY redujo la RTL física en ${Math.abs(diff).toFixed(2)} ms (${Math.abs(pct).toFixed(2)}%)`,
      detail: `En los ${args.cycles.length} ciclos comparativos (incluyendo orden alternado), latencyHint="interactive" produjo consistentemente menor RTL promedio (${lMean.toFixed(2)} ms vs ${bMean.toFixed(2)} ms), superando la variabilidad intra-ciclo (${maxWithinRange.toFixed(2)} ms) y entre reconstrucciones (${maxRebuildRange.toFixed(2)} ms).`,
      aaSummary: null,
    };
  }

  return {
    verdict: 'BALANCED_MENOR_RTL',
    headline: `BALANCED obtuvo menor RTL física por ${diff.toFixed(2)} ms (${pct.toFixed(2)}%)`,
    detail: `En los ${args.cycles.length} ciclos comparativos, latencyHint="interactive" mostró mayor RTL promedio (${lMean.toFixed(2)} ms vs ${bMean.toFixed(2)} ms), superando el umbral de variabilidad (${noiseFloorMs.toFixed(2)} ms).`,
    aaSummary: null,
  };
}

interface BlockScheduleStep {
  blockId: string;
  cycleIndex: number;
  orderInCycle: number;
  cycleOrderLabel: 'B → L' | 'L → B' | 'BAL → BAL';
  isReturnReproducibilityCheck: boolean;
  targetProfile: ComparisonTargetProfile;
  requiresRebuild: boolean;
}

export class ControlledProfileComparisonRunner {
  private active = false;
  private aborted = false;
  private abortReason: string | null = null;
  private activeTester: PhysicalLoopbackLatencyTester | null = null;
  private activeSleepReject: ((err: Error) => void) | null = null;

  public isActive(): boolean {
    return this.active;
  }

  public abort(reason = 'Prueba G cancelada por el usuario.'): void {
    if (!this.active) return;
    this.aborted = true;
    this.abortReason = reason;
    this.activeSleepReject?.(new Error(reason));
    this.activeSleepReject = null;
    this.activeTester?.abort();
  }

  private assertNotAborted(): void {
    if (this.aborted) {
      throw new Error(this.abortReason ?? 'Prueba G cancelada por el usuario.');
    }
  }

  private sleepCancellable(ms: number): Promise<void> {
    const safeMs = Math.max(0, ms);
    if (safeMs === 0) return Promise.resolve();
    return new Promise((resolve, reject) => {
      if (this.aborted) {
        reject(new Error(this.abortReason ?? 'Prueba G cancelada por el usuario.'));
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

  public async runAaControl(
    controller: HardwareValidationController,
    options: Omit<ControlledProfileComparisonOptions, 'mode'> = {}
  ): Promise<ControlledProfileComparisonReport> {
    return this.run(controller, {
      ...options,
      mode: 'aa-rebuild-control',
    });
  }

  public async runAaIsolatedExperiment(
    controller: HardwareValidationController,
    options: Omit<ControlledProfileComparisonOptions, 'mode'> = {}
  ): Promise<ControlledProfileComparisonReport> {
    return this.run(controller, {
      ...options,
      mode: 'aa-rebuild-control-isolated',
    });
  }

  public async run(
    controller: HardwareValidationController,
    options: ControlledProfileComparisonOptions = {}
  ): Promise<ControlledProfileComparisonReport> {
    const experimentMode: ControlledComparisonExperimentMode =
      options.mode ?? 'profile-comparison';
    const isIsolatedAaMode = experimentMode === 'aa-rebuild-control-isolated';
    const isAnyAaMode = experimentMode === 'aa-rebuild-control' || isIsolatedAaMode;
    if (this.active) {
      throw new Error(
        isIsolatedAaMode
          ? 'Ya hay un ensayo físico controlado (Control A/A Experimental / Prueba G) en curso.'
          : experimentMode === 'aa-rebuild-control'
            ? 'Ya hay un ensayo físico controlado (Control A/A / Prueba G) en curso.'
            : 'Ya hay una comparación física controlada (Prueba G) en curso.'
      );
    }

    this.active = true;
    this.aborted = false;
    this.abortReason = null;

    const runId = isIsolatedAaMode
      ? `test-aa-exp-${Date.now()}`
      : experimentMode === 'aa-rebuild-control'
        ? `test-aa-${Date.now()}`
        : `test-g-${Date.now()}`;
    const startedMs = Date.now();
    const startedAtIso = new Date(startedMs).toISOString();

    const aaBlockCount = Math.max(2, Math.min(5, Math.round(options.aaBlockCount ?? 3)));
    const cycleCount = isAnyAaMode
      ? aaBlockCount
      : Math.max(1, Math.min(5, Math.round(options.cycleCount ?? 3)));
    const trialsPerBlock = Math.max(3, Math.min(8, Math.round(options.trialsPerBlock ?? 5)));
    const stabilizationWindowMs = Math.max(
      0,
      Math.min(3000, Math.round(options.stabilizationWindowMs ?? 500))
    );
    const interBlockPauseMs = Math.max(
      0,
      Math.min(3000, Math.round(options.interBlockPauseMs ?? 150))
    );
    const inputChannelIndex = Math.max(0, Math.floor(options.inputChannelIndex ?? 0));
    const outputChannelIndex = Math.max(0, Math.floor(options.outputChannelIndex ?? 0));
    const requireAudioBoxGo = options.requireAudioBoxGo ?? true;

    const warnings: string[] = [];
    const errors: string[] = [];
    const contextRecords: ControlledProfileContextRecord[] = [];
    const blocks: ControlledProfileBlockRecord[] = [];
    const allTrials: ControlledProfileTrialRecord[] = [];
    const pushWarning = (w: string) => {
      if (w && !warnings.includes(w)) warnings.push(w);
    };
    const pushError = (e: string) => {
      if (e && !errors.includes(e)) errors.push(e);
    };

    const schedule: BlockScheduleStep[] = [];
    if (isAnyAaMode) {
      for (let b = 1; b <= aaBlockCount; b++) {
        schedule.push({
          blockId: isIsolatedAaMode ? `AA-EXP-B${b}` : `AA-B${b}`,
          cycleIndex: b,
          orderInCycle: 1,
          cycleOrderLabel: 'BAL → BAL',
          isReturnReproducibilityCheck: false,
          targetProfile: 'balanced',
          requiresRebuild: true,
        });
      }
    } else {
      for (let c = 1; c <= cycleCount; c++) {
        if (c === 1) {
          schedule.push(
            {
              blockId: 'C1-B1',
              cycleIndex: 1,
              orderInCycle: 1,
              cycleOrderLabel: 'B → L',
              isReturnReproducibilityCheck: false,
              targetProfile: 'balanced',
              requiresRebuild: true, // symmetric controlled BALANCED rebuild (Intervención 13)
            },
            {
              blockId: 'C1-L1',
              cycleIndex: 1,
              orderInCycle: 2,
              cycleOrderLabel: 'B → L',
              isReturnReproducibilityCheck: false,
              targetProfile: 'low-latency',
              requiresRebuild: true,
            },
            {
              blockId: 'C1-B2',
              cycleIndex: 1,
              orderInCycle: 3,
              cycleOrderLabel: 'B → L',
              isReturnReproducibilityCheck: true,
              targetProfile: 'balanced',
              requiresRebuild: true,
            }
          );
        } else if (c % 2 === 0) {
          // Alternating order: L -> B
          schedule.push(
            {
              blockId: `C${c}-L1`,
              cycleIndex: c,
              orderInCycle: 1,
              cycleOrderLabel: 'L → B',
              isReturnReproducibilityCheck: false,
              targetProfile: 'low-latency',
              requiresRebuild: true,
            },
            {
              blockId: `C${c}-B1`,
              cycleIndex: c,
              orderInCycle: 2,
              cycleOrderLabel: 'L → B',
              isReturnReproducibilityCheck: false,
              targetProfile: 'balanced',
              requiresRebuild: true,
            }
          );
        } else {
          // Order: B -> L (symmetric controlled rebuild for every block)
          schedule.push(
            {
              blockId: `C${c}-B1`,
              cycleIndex: c,
              orderInCycle: 1,
              cycleOrderLabel: 'B → L',
              isReturnReproducibilityCheck: false,
              targetProfile: 'balanced',
              requiresRebuild: true,
            },
            {
              blockId: `C${c}-L1`,
              cycleIndex: c,
              orderInCycle: 2,
              cycleOrderLabel: 'B → L',
              isReturnReproducibilityCheck: false,
              targetProfile: 'low-latency',
              requiresRebuild: true,
            }
          );
        }
      }
    }

    let initialProfile: PerformanceProfileId = controller.getPerformanceProfile();
    let initialCtx: AudioContext | null = null;
    let initialCtxLogicalId = 'ctx-unavailable';
    let initialSampleRate = 48000;
    let initialBackend = 'uninitialized';
    let initialStreamId: string | null = null;
    let selectedIn = { deviceId: 'default', label: 'Entrada seleccionada', isAudioBox: false };
    let selectedOutId = 'default';
    let selectedOutLabel = 'Salida predeterminada del sistema';
    let audioBoxAvailable = false;
    let acquisitionMode: SharedMediaStreamAcquisitionMode | 'unacquired' = 'unacquired';
    let calibratedGain: number | null = null;
    let totalRebuildsExecuted = 0;
    let limitationDetected = false;
    let limitationReason: string | null = null;
    let baselineEngineStreamIds: string[] = [];
    let currentCtxLogicalId = 'ctx-unavailable';
    let currentHintPassed: AudioContextLatencyCategory | null = null;
    let currentStreamId: string | null = null;
    let currentStreamLive = false;
    let boundSession: BoundLoopbackSessionHandle | null = null;
    let tester: PhysicalLoopbackLatencyTester | null = null;
    let activePhase: ControlledComparisonPhaseId = 'preparing';
    let currentCycleIndex = 0;
    let currentBlockIndex = 0;
    let currentProfileInRun: ComparisonTargetProfile | null = null;
    let trialSeqInRun = 1;

    // Calibration & Routing Instrumentation (preserved even when Test G aborts early)
    const calibrationAttempts: CalibrationAttemptRecord[] = [];
    let calStatus: 'APROBADA' | 'RECHAZADA' | 'NO_EJECUTADA' = 'NO_EJECUTADA';
    let calSuspectedCause: CalibrationSuspectedCause = 'none';
    let calRejectionReason: string | null = null;
    let calSuggestedSafeGain: number | null = null;
    let calNoiseFloorRms: number | null = null;
    let calNoiseFloorPeak: number | null = null;
    let calNoiseFloorMin: number | null = null;
    let calNoiseFloorMax: number | null = null;
    let calNoiseSampleCount = 0;
    let calStabilDiscardedSamples = 0;
    let calHadInputSignalBus = false;
    let calInputChannelCount: number | null = null;
    let calTrackSampleRate: number | null = null;
    let calEffectiveSinkId = 'default';
    let calOutputSinkApplied = false;
    let calSharedStreamMatchesInput = false;
    let calChecklist: string[] = [];

    // Isolated A/A experiment tracking (accessible in finally & post-run integrity/report)
    let deferredEngineSourceDuringRun = false;
    let graphStateBeforeExperiment: EngineGraphStateSnapshot | null = null;
    const graphStatesDuringExperiment: EngineGraphStateSnapshot[] = [];

    const emitProgress = (override?: Partial<ControlledComparisonProgress>) => {
      options.onProgress?.({
        phase: override?.phase ?? activePhase,
        phaseLabel: override?.phaseLabel ?? 'Comparación física controlada (Prueba G)',
        cycleIndex: override?.cycleIndex ?? currentCycleIndex,
        totalCycles: cycleCount,
        blockIndex: override?.blockIndex ?? currentBlockIndex,
        totalBlocks: schedule.length,
        activeProfile: override?.activeProfile !== undefined ? override.activeProfile : currentProfileInRun,
        trialIndex: override?.trialIndex ?? 0,
        totalTrials: override?.totalTrials ?? trialsPerBlock,
        audioContextLogicalId: override?.audioContextLogicalId ?? currentCtxLogicalId,
        latencyHintPassedToConstructor:
          override?.latencyHintPassedToConstructor !== undefined
            ? override.latencyHintPassedToConstructor
            : currentHintPassed,
        streamId: override?.streamId !== undefined ? override.streamId : currentStreamId,
        streamLive: override?.streamLive ?? currentStreamLive,
        elapsedMs: Math.max(0, Date.now() - startedMs),
        recentTrials: allTrials.slice(-10),
        warnings: [...warnings],
      });
    };

    try {
      // ============================================================
      // 1. PRE-FLIGHT PREPARATION & SHARED STREAM VERIFICATION
      // ============================================================
      emitProgress({
        phase: 'preparing',
        phaseLabel: 'Verificando seguridad, frecuencia 48 kHz y stream compartido',
      });

      const safetyBefore = controller.checkSafety();
      const diagBefore = controller.getDiagnostics();
      initialBackend = diagBefore.audioEngine.backend;
      const reinitBefore = controller.getControlledReinitStatus();
      initialProfile = controller.getPerformanceProfile();

      initialCtx = await controller.getMainAudioContext();
      this.assertNotAborted();

      if (initialCtx && initialCtx.state === 'suspended' && typeof initialCtx.resume === 'function') {
        try {
          await initialCtx.resume();
        } catch {
          // verified below
        }
      }

      const diag = controller.getDiagnostics();
      initialCtxLogicalId = getLogicalAudioContextId(initialCtx);
      currentCtxLogicalId = initialCtxLogicalId;
      initialSampleRate = initialCtx?.sampleRate || diag.audioEngine.deviceSampleRate || 48000;
      currentHintPassed =
        reinitBefore.lastConstructorOptions?.passedLatencyHint ??
        reinitBefore.appliedLatencyHint ??
        null;

      selectedIn = pickSelectedInput(diag, options.inputDeviceId);
      selectedOutId = diag.audioEngine.selectedOutputDeviceId ?? 'default';
      const outObj = diag.detectedOutputs.find((d) => d.deviceId === selectedOutId);
      selectedOutLabel =
        outObj?.label ??
        (selectedOutId !== 'default' ? selectedOutId : 'Salida predeterminada del sistema');
      audioBoxAvailable = diag.detectedInputs.some(
        (d) => !d.isVirtual && /audiobox|presonus/i.test(`${d.label} ${d.profileName ?? ''}`)
      );
      calEffectiveSinkId =
        ((initialCtx as (AudioContext & { sinkId?: string }) | null)?.sinkId ||
          selectedOutId ||
          'default');
      calOutputSinkApplied = Boolean(diag.audioEngine.outputSinkApplied);

      baselineEngineStreamIds = controller.getEngineOpenStreamIds?.()
        ? [...controller.getEngineOpenStreamIds()]
        : [];
      const sharedManager = controller.getSharedMediaStreamManager?.();

      const blockers: string[] = [];
      if (!safetyBefore.safe) {
        blockers.push(...safetyBefore.reasons);
      }
      if (!initialCtx || initialCtx.state !== 'running') {
        blockers.push(
          `AudioContext principal debe estar en estado running (actual: "${initialCtx?.state ?? 'uninitialized'}").`
        );
      }
      if (diag.audioEngine.backend !== 'audioworklet') {
        blockers.push(
          `Backend requerido AudioWorklet (actual: "${diag.audioEngine.backend}").`
        );
      }
      if (
        initialSampleRate <= 0 ||
        Math.abs(initialSampleRate - diag.audioEngine.deviceSampleRate) > 1
      ) {
        blockers.push(
          `Frecuencia inconsistente entre contexto (${initialSampleRate} Hz) y dispositivo (${diag.audioEngine.deviceSampleRate} Hz).`
        );
      }
      if (initialSampleRate !== 48000) {
        pushWarning(
          `La frecuencia activa es ${initialSampleRate} Hz (se esperaba 48.000 Hz para referencia AudioBox GO). Se mantiene exactamente la misma frecuencia en ambos perfiles.`
        );
      }
      if (requireAudioBoxGo && !audioBoxAvailable) {
        blockers.push('No se detectó PreSonus AudioBox GO entre los dispositivos de entrada.');
      }
      if (typeof controller.reconstructAudioContextControlled !== 'function') {
        limitationDetected = true;
        limitationReason =
          'El controlador de reconstrucción controlada del AudioContext (reconstructAudioContextControlled) no está conectado en este entorno.';
      }
      if (reinitBefore.requiresControlledReinit) {
        pushWarning(
          'Existía una reinicialización de perfil pendiente; la Prueba G inicializará explícitamente BALANCED antes del Ciclo 1.'
        );
      }

      const extOpenChannelsAtStart = (diag.channels ?? [])
        .filter((c) => c.inputSelect === 'mic-line' || c.inputSelect === 'line' || c.inputSelect === 'line-b')
        .map((c) => c.channelNumber);
      if (
        extOpenChannelsAtStart.length > 0 &&
        (diag.outputs?.monitoringMode ?? 'remix') === 'remix'
      ) {
        pushWarning(
          `Canal(es) CH ${extOpenChannelsAtStart.join(', ')} tienen entrada externa (${diag.channels.find((c) => c.channelNumber === extOpenChannelsAtStart[0])?.inputSelect}) en modo REMIX: la señal externa ingresada al motor puede retornar hacia Main Out incluso en STOP/MON OFF.`
        );
      }

      if (blockers.length > 0) {
        calStatus = 'RECHAZADA';
        calSuspectedCause = 'precondition-or-stream';
        calRejectionReason = blockers.join(' | ');
        calChecklist = [
          'Verificá que el motor esté en STOP, sin reproducción ni grabación activa, MON OFF y AUX loopback apagado.',
          'Confirmá AudioContext en running con PreSonus AudioBox GO conectada a 48.000 Hz.',
        ];
        throw new Error(calRejectionReason);
      }

      const sharedCompat = controller.inspectSharedStreamCompatibility
        ? controller.inspectSharedStreamCompatibility({
            deviceId: selectedIn.deviceId,
            minChannels: inputChannelIndex + 1,
            requiredSampleRate: initialSampleRate,
            requireRawCaptureConstraints: true,
          })
        : sharedManager
          ? sharedManager.inspectCompatibility({
              deviceId: selectedIn.deviceId,
              minChannels: inputChannelIndex + 1,
              requiredSampleRate: initialSampleRate,
              ownerRoleFilter: 'audio-engine',
              requireRawCaptureConstraints: true,
            })
          : {
              compatible: false,
              entry: null,
              reason: 'no-active-stream' as const,
              detail: 'Inspección de streams compartidos no disponible.',
            };

      calSharedStreamMatchesInput = Boolean(
        sharedCompat.compatible &&
          sharedCompat.entry &&
          (!sharedCompat.entry.deviceId ||
            selectedIn.deviceId === 'default' ||
            sharedCompat.entry.deviceId === selectedIn.deviceId)
      );
      if (sharedCompat.entry?.stream) {
        const entryTrack = sharedCompat.entry.stream.getAudioTracks?.()[0];
        const entrySettings = entryTrack?.getSettings?.();
        calTrackSampleRate =
          typeof entrySettings?.sampleRate === 'number' && Number.isFinite(entrySettings.sampleRate)
            ? entrySettings.sampleRate
            : null;
        calInputChannelCount =
          typeof entrySettings?.channelCount === 'number' && Number.isFinite(entrySettings.channelCount)
            ? entrySettings.channelCount
            : sharedCompat.entry.channelCount ?? null;
      }

      if (!sharedCompat.compatible || !sharedCompat.entry || !isMediaStreamLive(sharedCompat.entry.stream)) {
        limitationDetected = true;
        limitationReason = `No hay un MediaStream compartido vivo y compatible en AudioEngine para conservar durante reconstrucciones (${sharedCompat.detail}). La Prueba G NO abre streams independientes silenciosamente.`;
        calStatus = 'NO_EJECUTADA';
        calSuspectedCause = 'precondition-or-stream';
        calRejectionReason = limitationReason;
        pushWarning(limitationReason);
      }

      if (!limitationDetected && initialCtx) {
        tester = options.testerFactory
          ? options.testerFactory()
          : new PhysicalLoopbackLatencyTester();
        this.activeTester = tester;

        try {
          boundSession = await tester.openBoundLoopbackSession({
            audioContext: initialCtx,
            experimentMode:
              experimentMode === 'aa-rebuild-control-isolated'
                ? 'test-aa-rebuild-control-isolated'
                : experimentMode === 'aa-rebuild-control'
                  ? 'test-aa-rebuild-control'
                  : 'test-g-profile-comparison',
            performanceProfile: diag.audioEngine.performanceProfile,
            requestedLatencyHint: diag.audioEngine.latencyBreakdown.requestedLatencyHint,
            appliedLatencyHint: diag.audioEngine.latencyBreakdown.appliedLatencyHint,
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
            engineStreamsForSelectedDeviceCount: baselineEngineStreamIds.length,
            getEngineOpenStreamIds: controller.getEngineOpenStreamIds,
            acquireSharedInputStream: controller.acquireSharedInputStream,
            sharedStreamManager: sharedManager,
            // CRITICAL (Req 2): Never silently fall back to independent getUserMedia
            allowIndependentFallback: false,
            trialCount: trialsPerBlock,
            outputGain: clampCalGain(options.initialProbeGain ?? 0.12),
            probeDurationMs: options.probeDurationMs,
            captureWindowMs: options.captureWindowMs,
            interTrialPauseMs: options.interTrialPauseMs,
            stabilizationWindowMs,
            safetyCheck: () => {
              const s = controller.checkSafety();
              return s.safe ? { safe: true } : { safe: false, reason: s.reasons[0] };
            },
            createWorkletNode: options.createWorkletNode,
            mediaDevices: options.mediaDevices,
            workletModuleUrl: options.workletModuleUrl,
          });
        } catch (openErr) {
          if (openErr instanceof SharedStreamConsentRequiredError) {
            limitationDetected = true;
            limitationReason = `No se pudo adquirir el stream compartido de AudioEngine (${openErr.detail}). La Prueba G se detiene sin abrir streams independientes.`;
            pushWarning(limitationReason);
          } else {
            throw openErr;
          }
        }
      }

      const captureGraphStateSnapshot = (args: {
        stage: EngineGraphStateSnapshot['stage'];
        blockId?: string | null;
        ctx: AudioContext | null;
        testerSourceCount: number;
        streamId: string | null;
        streamLive: boolean;
      }): EngineGraphStateSnapshot => {
        const snapReinit = controller.getControlledReinitStatus();
        const snapDiag = controller.getDiagnostics();
        const snapLifecycle = snapReinit.lastContextLifecycle ?? null;
        const engCount =
          snapLifecycle && typeof snapLifecycle.boundMediaStreamSourceCount === 'number'
            ? snapLifecycle.boundMediaStreamSourceCount
            : null;
        const engDeferred = Boolean(
          snapReinit.engineSourceCreationDeferredForExperiment ??
            snapLifecycle?.engineSourceCreationDeferredForExperiment ??
            false
        );
        const deferredCount =
          snapReinit.deferredPreservedStreamCount ??
          snapLifecycle?.deferredPreservedStreamCount ??
          0;
        const mgr = controller.getSharedMediaStreamManager?.();
        const managedList = mgr?.listManagedStreams() ?? [];
        const matchedManaged = args.streamId
          ? managedList.find((m) => m.streamId === args.streamId)
          : undefined;
        const leaseConsumerIds = matchedManaged ? Array.from(matchedManaged.consumers.keys()) : [];
        const engineNodeRoles = (snapLifecycle?.engineCaptureNodesAudit ?? []).map(
          (n) => `${n.role}:${n.logicalNodeId}`
        );
        return {
          stage: args.stage,
          blockId: args.blockId ?? null,
          audioContextLogicalId: getLogicalAudioContextId(args.ctx),
          audioContextState: (args.ctx?.state as AudioContextState | undefined) ?? 'uninitialized',
          audioBackend: snapDiag.audioEngine.backend,
          engineBoundMediaStreamSourceCount: engCount,
          testerBoundMediaStreamSourceCount: args.testerSourceCount,
          totalBoundMediaStreamSourceCount:
            engCount !== null ? engCount + args.testerSourceCount : null,
          engineSourceCreationDeferredForExperiment: engDeferred,
          deferredPreservedStreamCount: deferredCount,
          sharedStreamId: args.streamId,
          sharedStreamLive: args.streamLive,
          activeLeaseConsumerCount: matchedManaged ? leaseConsumerIds.length : null,
          activeLeaseConsumerIds: leaseConsumerIds,
          engineNodeRoles,
        };
      };

      if (!limitationDetected && boundSession && initialCtx) {
        initialStreamId = boundSession.streamId;
        currentStreamId = boundSession.streamId;
        currentStreamLive = boundSession.isStreamLive();
        acquisitionMode = boundSession.acquisitionMode;

        // Helper for controlled AudioContext rebuild while strictly preserving the same shared stream
        const rebuildAndRebind = async (
          targetProfile: ComparisonTargetProfile,
          reasonText: string,
          rebuildOpts?: { deferEngineMediaStreamSourceCreation?: boolean }
        ): Promise<{
          ok: boolean;
          previousCtxId: string;
          nextCtx: AudioContext | null;
          nextCtxId: string;
          passedLatencyHint: AudioContextLatencyCategory | null;
          appliedLatencyHint: AudioContextLatencyCategory | null;
          usedFallbackWithoutOptions: boolean;
          backend: string;
          lifecycleTiming: AudioContextLifecycleTiming | null;
          engineSourceDeferredConfirmed: boolean;
          deferredPreservedStreamCount: number;
          outputDeviceId?: string;
          outputDeviceLabel?: string;
          outputSinkApplied?: boolean;
          outputSinkWarning?: string | null;
          limitationMsg: string | null;
        }> => {
          const prevCtx = boundSession!.ctx;
          const prevCtxId = getLogicalAudioContextId(prevCtx);
          const requestDeferEngineSource = Boolean(
            rebuildOpts?.deferEngineMediaStreamSourceCreation
          );
          if (requestDeferEngineSource) {
            deferredEngineSourceDuringRun = true;
          }
          activePhase = 'rebuilding-context';
          emitProgress({
            phase: 'rebuilding-context',
            phaseLabel: reasonText,
            activeProfile: targetProfile,
          });

          // Detach ONLY bound tester graph nodes; keep SharedStreamLease open & stream live
          boundSession!.detachNodesForRebuild();

          if (!boundSession!.isStreamLive()) {
            return {
              ok: false,
              previousCtxId: prevCtxId,
              nextCtx: null,
              nextCtxId: 'ctx-unavailable',
              passedLatencyHint: null,
              appliedLatencyHint: null,
              usedFallbackWithoutOptions: false,
              backend: 'uninitialized',
              lifecycleTiming: null,
              engineSourceDeferredConfirmed: false,
              deferredPreservedStreamCount: 0,
              limitationMsg:
                'El MediaStream compartido dejó de estar en estado live antes de reconstruir AudioContext.',
            };
          }

          const transition = await controller.reconstructAudioContextControlled!({
            reason: 'profile-latency-hint',
            targetProfile,
            ...(requestDeferEngineSource
              ? { deferEngineMediaStreamSourceCreation: true }
              : {}),
          });
          totalRebuildsExecuted += transition.rebuilt ? 1 : 0;
          this.assertNotAborted();

          const freshDiag = controller.getDiagnostics();
          const freshReinit = controller.getControlledReinitStatus();
          const nextCtx = transition.audioContext ?? (await controller.getMainAudioContext());
          const nextCtxId = getLogicalAudioContextId(nextCtx);
          const expectedHint = resolvePerformanceProfile(targetProfile).audioContextLatencyHint;

          const ctorRecord: AudioContextConstructorOptionsRecord | null =
            transition.constructorOptionsPassed ?? freshReinit.lastConstructorOptions ?? null;
          const baseLifecycle: AudioContextLifecycleTiming | null =
            transition.contextLifecycle ?? freshReinit.lastContextLifecycle ?? null;
          const engineSourceDeferredConfirmed = Boolean(
            transition.engineSourceCreationDeferredForExperiment ??
              freshReinit.engineSourceCreationDeferredForExperiment ??
              baseLifecycle?.engineSourceCreationDeferredForExperiment ??
              false
          );
          const deferredPreservedStreamCount =
            transition.deferredPreservedStreamCount ??
            freshReinit.deferredPreservedStreamCount ??
            baseLifecycle?.deferredPreservedStreamCount ??
            0;
          const passedHint: AudioContextLatencyCategory | null = ctorRecord
            ? ctorRecord.passedLatencyHint
            : transition.appliedLatencyHint ?? freshReinit.appliedLatencyHint;
          const usedFallback = ctorRecord?.usedFallbackWithoutOptions ?? false;

          currentCtxLogicalId = nextCtxId;
          currentHintPassed = passedHint;
          currentStreamLive = boundSession!.isStreamLive();

          if (!transition.ok || !nextCtx || (nextCtx.state as string) === 'closed') {
            return {
              ok: false,
              previousCtxId: prevCtxId,
              nextCtx,
              nextCtxId,
              passedLatencyHint: passedHint,
              appliedLatencyHint: transition.appliedLatencyHint,
              usedFallbackWithoutOptions: usedFallback,
              backend: transition.backend,
              lifecycleTiming: baseLifecycle,
              engineSourceDeferredConfirmed,
              deferredPreservedStreamCount,
              limitationMsg: `AudioEngine no pudo reconstruir AudioContext para ${targetProfile}: ${transition.error ?? 'contexto no disponible'}.`,
            };
          }

          if (nextCtx === prevCtx) {
            return {
              ok: false,
              previousCtxId: prevCtxId,
              nextCtx,
              nextCtxId,
              passedLatencyHint: passedHint,
              appliedLatencyHint: transition.appliedLatencyHint,
              usedFallbackWithoutOptions: usedFallback,
              backend: transition.backend,
              lifecycleTiming: baseLifecycle,
              engineSourceDeferredConfirmed,
              deferredPreservedStreamCount,
              limitationMsg:
                'AudioEngine devolvió exactamente la misma instancia de AudioContext tras reconstructAudioContextControlled(); no hubo reconstrucción real.',
            };
          }

          if (requestDeferEngineSource) {
            const engBoundAfter =
              baseLifecycle && typeof baseLifecycle.boundMediaStreamSourceCount === 'number'
                ? baseLifecycle.boundMediaStreamSourceCount
                : null;
            if (!engineSourceDeferredConfirmed || engBoundAfter !== 0) {
              return {
                ok: false,
                previousCtxId: prevCtxId,
                nextCtx,
                nextCtxId,
                passedLatencyHint: passedHint,
                appliedLatencyHint: transition.appliedLatencyHint,
                usedFallbackWithoutOptions: usedFallback,
                backend: transition.backend,
                lifecycleTiming: baseLifecycle,
                engineSourceDeferredConfirmed,
                deferredPreservedStreamCount,
                limitationMsg: `El controlador no confirmó la omisión del MediaStreamAudioSourceNode de AudioEngine durante el experimento A/A (deferredConfirmed=${String(engineSourceDeferredConfirmed)}, engineBoundCount=${String(engBoundAfter)}).`,
              };
            }
          }

          let resumedIsoOverride: string | null = baseLifecycle?.resumedAtIso ?? null;
          let resumeStartPerfOverride: number | null = baseLifecycle?.resumeStartPerfMs ?? null;
          let resumedPerfOverride: number | null =
            baseLifecycle?.resumeDonePerfMs ?? baseLifecycle?.resumedPerfMs ?? null;
          let resumeReasonOverride: string | null = baseLifecycle?.resumeUnavailableReason ?? null;

          if (nextCtx.state === 'suspended' && typeof nextCtx.resume === 'function') {
            try {
              resumeStartPerfOverride =
                typeof performance !== 'undefined' && typeof performance.now === 'function'
                  ? performance.now()
                  : null;
              await nextCtx.resume();
              resumedIsoOverride = new Date().toISOString();
              resumedPerfOverride =
                typeof performance !== 'undefined' && typeof performance.now === 'function'
                  ? performance.now()
                  : null;
              resumeReasonOverride = null;
            } catch {
              // checked below
            }
          }
          if (nextCtx.state !== 'running') {
            return {
              ok: false,
              previousCtxId: prevCtxId,
              nextCtx,
              nextCtxId,
              passedLatencyHint: passedHint,
              appliedLatencyHint: transition.appliedLatencyHint,
              usedFallbackWithoutOptions: usedFallback,
              backend: transition.backend,
              lifecycleTiming: baseLifecycle,
              engineSourceDeferredConfirmed,
              deferredPreservedStreamCount,
              limitationMsg: `El nuevo AudioContext (${nextCtxId}) no quedó en estado running (estado="${nextCtx.state}").`,
            };
          }

          if (passedHint !== expectedHint || usedFallback) {
            return {
              ok: false,
              previousCtxId: prevCtxId,
              nextCtx,
              nextCtxId,
              passedLatencyHint: passedHint,
              appliedLatencyHint: transition.appliedLatencyHint,
              usedFallbackWithoutOptions: usedFallback,
              backend: transition.backend,
              lifecycleTiming: baseLifecycle,
              engineSourceDeferredConfirmed,
              deferredPreservedStreamCount,
              limitationMsg: `El constructor de ${nextCtxId} NO recibió el latencyHint esperado "${expectedHint}" (recibido="${passedHint ?? 'null'}", fallbackSinOpciones=${String(usedFallback)}).`,
            };
          }

          if (!boundSession!.isStreamLive()) {
            return {
              ok: false,
              previousCtxId: prevCtxId,
              nextCtx,
              nextCtxId,
              passedLatencyHint: passedHint,
              appliedLatencyHint: transition.appliedLatencyHint,
              usedFallbackWithoutOptions: usedFallback,
              backend: transition.backend,
              lifecycleTiming: baseLifecycle,
              engineSourceDeferredConfirmed,
              deferredPreservedStreamCount,
              limitationMsg:
                'Al cerrar el AudioContext anterior, el navegador terminó el MediaStream compartido (readyState != "live"). El ensayo se detiene sin abrir un stream independiente.',
            };
          }

          if (transition.backend !== 'audioworklet') {
            return {
              ok: false,
              previousCtxId: prevCtxId,
              nextCtx,
              nextCtxId,
              passedLatencyHint: passedHint,
              appliedLatencyHint: transition.appliedLatencyHint,
              usedFallbackWithoutOptions: usedFallback,
              backend: transition.backend,
              lifecycleTiming: baseLifecycle,
              engineSourceDeferredConfirmed,
              deferredPreservedStreamCount,
              limitationMsg: `El nuevo AudioContext (${nextCtxId}) cayó a backend "${transition.backend}" en lugar de AudioWorklet.`,
            };
          }

          if (Math.abs((nextCtx.sampleRate || 0) - initialSampleRate) > 1) {
            return {
              ok: false,
              previousCtxId: prevCtxId,
              nextCtx,
              nextCtxId,
              passedLatencyHint: passedHint,
              appliedLatencyHint: transition.appliedLatencyHint,
              usedFallbackWithoutOptions: usedFallback,
              backend: transition.backend,
              lifecycleTiming: baseLifecycle,
              engineSourceDeferredConfirmed,
              deferredPreservedStreamCount,
              limitationMsg: `Cambio inesperado de frecuencia tras reconstruir (${initialSampleRate} Hz → ${nextCtx.sampleRate} Hz).`,
            };
          }

          const outDevId = freshDiag.audioEngine.selectedOutputDeviceId ?? selectedOutId;
          const matchedOut = freshDiag.detectedOutputs.find((d) => d.deviceId === outDevId);

          try {
            await boundSession!.rebindToAudioContext(nextCtx, {
              performanceProfile: targetProfile,
              requestedLatencyHint: expectedHint,
              appliedLatencyHint: freshReinit.appliedLatencyHint,
              audioBackend: freshDiag.audioEngine.backend,
              outputDeviceId: outDevId,
              outputDeviceLabel: matchedOut?.label ?? selectedOutLabel,
              availableOutputDevicesCount: freshDiag.detectedOutputs.length,
              outputSinkApplied: freshDiag.audioEngine.outputSinkApplied,
              outputSinkWarning: freshDiag.audioEngine.outputSinkWarning,
            });
          } catch (bindErr) {
            const bindMsg = bindErr instanceof Error ? bindErr.message : String(bindErr ?? '');
            return {
              ok: false,
              previousCtxId: prevCtxId,
              nextCtx,
              nextCtxId,
              passedLatencyHint: passedHint,
              appliedLatencyHint: transition.appliedLatencyHint,
              usedFallbackWithoutOptions: usedFallback,
              backend: transition.backend,
              lifecycleTiming: baseLifecycle,
              engineSourceDeferredConfirmed,
              deferredPreservedStreamCount,
              limitationMsg: `El navegador rechazó reconectar el MediaStream compartido en el nuevo AudioContext (${nextCtxId}): ${bindMsg}. No se abre un stream independiente.`,
            };
          }

          const postRebindReinit = controller.getControlledReinitStatus();
          const finalLifecycle =
            postRebindReinit.lastContextLifecycle ?? baseLifecycle;
          const resolvedLifecycle: AudioContextLifecycleTiming | null = finalLifecycle
            ? {
                ...finalLifecycle,
                resumeStartPerfMs: finalLifecycle.resumeStartPerfMs ?? resumeStartPerfOverride,
                resumeDonePerfMs:
                  finalLifecycle.resumeDonePerfMs ??
                  finalLifecycle.resumedPerfMs ??
                  resumedPerfOverride,
                resumedAtIso: finalLifecycle.resumedAtIso ?? resumedIsoOverride,
                resumedPerfMs: finalLifecycle.resumedPerfMs ?? resumedPerfOverride,
                resumeUnavailableReason:
                  finalLifecycle.resumedAtIso || resumedIsoOverride
                    ? null
                    : finalLifecycle.resumeUnavailableReason ?? resumeReasonOverride,
              }
            : ctorRecord
              ? {
                  createdAtIso: ctorRecord.createdAtIso ?? null,
                  createdPerfMs: null,
                  previousCtxCloseStartPerfMs: null,
                  previousCtxCloseDonePerfMs: null,
                  previousCtxCloseUnavailableReason:
                    'lastContextLifecycle no proporcionado por el controlador',
                  newContextCreatedPerfMs: null,
                  engineSourceBoundPerfMs: null,
                  engineSourceBoundUnavailableReason:
                    'lastContextLifecycle no proporcionado por el controlador',
                  engineWorkletReadyPerfMs: null,
                  engineWorkletReadyUnavailableReason:
                    'lastContextLifecycle no proporcionado por el controlador',
                  resumeStartPerfMs: resumeStartPerfOverride,
                  resumeDonePerfMs: resumedPerfOverride,
                  resumedAtIso: resumedIsoOverride,
                  resumedPerfMs: resumedPerfOverride,
                  resumeUnavailableReason:
                    resumedIsoOverride
                      ? null
                      : 'lastContextLifecycle no proporcionado por el controlador',
                  setSinkIdCalled: false,
                  setSinkIdApplied: null,
                  setSinkIdStartPerfMs: null,
                  setSinkIdDonePerfMs: null,
                  setSinkIdAtIso: null,
                  setSinkIdPerfMs: null,
                  setSinkIdUnavailableReason:
                    'lastContextLifecycle no proporcionado por el controlador',
                  boundMediaStreamSourceCount: 0,
                }
              : null;

          return {
            ok: true,
            previousCtxId: prevCtxId,
            nextCtx,
            nextCtxId,
            passedLatencyHint: passedHint,
            appliedLatencyHint: transition.appliedLatencyHint,
            usedFallbackWithoutOptions: usedFallback,
            backend: freshDiag.audioEngine.backend,
            lifecycleTiming: resolvedLifecycle,
            engineSourceDeferredConfirmed,
            deferredPreservedStreamCount,
            outputDeviceId: outDevId,
            outputDeviceLabel: matchedOut?.label ?? selectedOutLabel,
            outputSinkApplied: freshDiag.audioEngine.outputSinkApplied,
            outputSinkWarning: freshDiag.audioEngine.outputSinkWarning,
            limitationMsg: null,
          };
        };

        // Ensure starting AudioContext before Calibration & C1-B1 is genuinely BALANCED ('balanced')
        const currentInitReinit = controller.getControlledReinitStatus();
        const initPassedHint =
          currentInitReinit.lastConstructorOptions?.passedLatencyHint ??
          currentInitReinit.appliedLatencyHint;
        if (
          controller.getPerformanceProfile() !== 'balanced' ||
          initPassedHint !== 'balanced' ||
          currentInitReinit.requiresControlledReinit
        ) {
          const prepBalanced = await rebuildAndRebind(
            'balanced',
            'Inicializando AudioContext controlado en perfil BALANCED antes del Ciclo 1'
          );
          if (!prepBalanced.ok) {
            limitationDetected = true;
            limitationReason = prepBalanced.limitationMsg;
            pushWarning(limitationReason ?? 'Fallo inicializando BALANCED');
          }
        }

        // ============================================================
        // 2. ONE-TIME SAFE CALIBRATION (FIXED GAIN FOR ALL CYCLES)
        // ============================================================
        if (!limitationDetected) {
          activePhase = 'safety-calibration';
          currentProfileInRun = 'balanced';
          emitProgress({
            phase: 'safety-calibration',
            phaseLabel: 'Calibración única de nivel seguro (ganancia fija para todo el ensayo)',
          });

          const activeCalDiag = controller.getDiagnostics();
          const activeCalCtx = boundSession.ctx;
          calEffectiveSinkId =
            ((activeCalCtx as AudioContext & { sinkId?: string }).sinkId ||
              activeCalDiag.audioEngine.selectedOutputDeviceId ||
              selectedOutId ||
              'default');
          calOutputSinkApplied = Boolean(activeCalDiag.audioEngine.outputSinkApplied);
          const preTrack = boundSession.stream.getAudioTracks?.()[0];
          const preSettings = preTrack?.getSettings?.();
          calTrackSampleRate =
            typeof preSettings?.sampleRate === 'number' && Number.isFinite(preSettings.sampleRate)
              ? preSettings.sampleRate
              : calTrackSampleRate;

          const preflight = await boundSession.runStabilizationAndNoiseCheck({
            stabilizationWindowMs,
            inputChannelIndex,
          });
          this.assertNotAborted();

          calStabilDiscardedSamples = preflight.stabilization.discardedSamples;
          calHadInputSignalBus = preflight.hadInputSignalBus;
          calInputChannelCount = preflight.inputChannelCount || calInputChannelCount;
          calNoiseFloorRms = preflight.noiseFloor.rms;
          calNoiseFloorPeak = preflight.noiseFloor.peak;
          calNoiseFloorMin = preflight.noiseFloor.min ?? -preflight.noiseFloor.peak;
          calNoiseFloorMax = preflight.noiseFloor.max ?? preflight.noiseFloor.peak;
          calNoiseSampleCount = preflight.noiseFloor.sampleCount ?? 0;

          if (!preflight.stabilization.confirmed) {
            calStatus = 'RECHAZADA';
            calSuspectedCause = 'precondition-or-stream';
            calRejectionReason =
              preflight.stabilization.note ??
              'La ruta de loopback no confirmó flujo estable durante la calibración inicial.';
            calChecklist = [
              'Verificá que AudioContext siga running y el track de entrada en estado live.',
              `Muestras descartadas en estabilización: ${preflight.stabilization.discardedSamples}.`,
            ];
            throw new Error(calRejectionReason);
          }
          if (preflight.noiseFloor.clipped || preflight.noiseFloor.excessiveNoise) {
            calStatus = 'RECHAZADA';
            calSuspectedCause = preflight.noiseFloor.clipped
              ? 'input-clipping'
              : 'excessive-background-noise';
            calRejectionReason = preflight.noiseFloor.clipped
              ? `Clipping detectado antes de emitir señal (RMS=${preflight.noiseFloor.rms.toFixed(4)}, pico=${preflight.noiseFloor.peak.toFixed(4)}). Bajá ganancia de entrada / Main Out.`
              : `Ruido ambiente o realimentación excesiva antes de emitir el impulso de prueba (RMS=${preflight.noiseFloor.rms.toFixed(4)}, pico=${preflight.noiseFloor.peak.toFixed(4)}).`;
            calChecklist = preflight.noiseFloor.clipped
              ? [
                  'Bajá la ganancia de entrada (Mic/Line 1) y el nivel Main Out hasta eliminar picos >= 0.985.',
                ]
              : [
                  'Colocá la perilla MIXER de la AudioBox GO en Playback (hacia la derecha) para evitar bucle directo analógico.',
                  'Verificá que MON esté en OFF y no haya micrófonos abiertos captando monitores.',
                ];
            throw new Error(calRejectionReason);
          }

          let calGain = clampCalGain(options.initialProbeGain ?? 0.12);
          let calibrationAccepted = false;
          let calFailReason: string | null = null;
          const outputStateDesc = `${selectedOutLabel} · chOut=${outputChannelIndex + 1} (Main Out 1/L) · sink=${calEffectiveSinkId} · aplicado=${String(calOutputSinkApplied)}`;

          for (let attempt = 1; attempt <= 5; attempt++) {
            this.assertNotAborted();
            const calTrial: PhysicalLoopbackTrialResult = await boundSession.emitSingleProbeCheck({
              trialIndex: attempt,
              outputGain: calGain,
              probeDurationMs: options.probeDurationMs,
              captureWindowMs: options.captureWindowMs,
              inputChannelIndex,
              outputChannelIndex,
              noiseFloor: preflight.noiseFloor,
            });

            const attemptRecord: CalibrationAttemptRecord = {
              attemptIndex: attempt,
              requestedGain: calTrial.requestedGain ?? calGain,
              appliedGain: calTrial.appliedGain ?? calGain,
              valid: calTrial.valid,
              invalidReason: calTrial.invalidReason,
              invalidDetail: calTrial.invalidDetail,
              signalRms: calTrial.captureRms,
              signalActiveRms: calTrial.signalActiveRms ?? calTrial.captureRms,
              noiseFloorRms: calTrial.noiseFloorRms ?? preflight.noiseFloor.rms,
              noiseFloorPeak: calTrial.noiseFloorPeak ?? preflight.noiseFloor.peak,
              peak: calTrial.capturePeak,
              truePeak: calTrial.captureTruePeak ?? calTrial.capturePeak,
              minLevel: calTrial.captureMin ?? null,
              maxLevel: calTrial.captureMax ?? null,
              snrDb: calTrial.snrDb,
              activeSnrDb: calTrial.activeSnrDb ?? calTrial.snrDb,
              requiredMinSnrDb: calTrial.thresholds?.minActiveSnrDb ?? 6.0,
              requiredPeakRatioVsNoise: calTrial.thresholds?.noisePeakMultiplier ?? 1.8,
              requiredMinCorrelation: calTrial.thresholds?.minCorrelation ?? 0.55,
              validSampleCount: calTrial.validSampleCount ?? 0,
              discardedSamples: calTrial.discardedSamples ?? 0,
              captureSampleRate: calTrial.sampleRate ?? initialSampleRate,
              inputChannelIndex,
              inputChannelCount: calTrial.inputChannelCount ?? calInputChannelCount,
              outputChannelIndex,
              generatedSignalState:
                calTrial.generatedSignalState ?? `chirp@gain=${calGain.toFixed(3)},chOut=${outputChannelIndex + 1}`,
              physicalOutputState: outputStateDesc,
              correlation: calTrial.correlation,
              secondaryPeakCorrelation: calTrial.secondaryPeakCorrelation,
              peakToSecondaryMargin: calTrial.peakToSecondaryMargin,
              clipped: calTrial.clipped,
              rejectionReason: calTrial.valid ? null : calTrial.invalidDetail,
            };
            calibrationAttempts.push(attemptRecord);

            if (calTrial.invalidReason === 'insufficient-capture') {
              calSuspectedCause = 'precondition-or-stream';
              calFailReason =
                calTrial.invalidDetail ??
                'Ventana de captura insuficiente o muestras no válidas durante calibración.';
              break;
            }

            if (calTrial.invalidReason === 'ambiguous-peak') {
              calSuspectedCause = 'feedback-or-mix-knob';
              calFailReason =
                calTrial.invalidDetail ??
                'Riesgo de realimentación o picos ambiguos en calibración inicial. Verificá MON OFF y MIX en Playback.';
              break;
            }

            if (calTrial.clipped || calTrial.capturePeak >= 0.88) {
              const nextG = clampCalGain(calGain * 0.55);
              if (nextG >= calGain - 0.002) {
                calSuspectedCause = 'input-clipping';
                calFailReason = `Clipping persistente al nivel mínimo del generador (${calGain.toFixed(3)}, pico=${calTrial.capturePeak.toFixed(3)}, truePeak=${(calTrial.captureTruePeak ?? calTrial.capturePeak).toFixed(3)}).`;
                break;
              }
              calGain = nextG;
              continue;
            }

            if (calTrial.valid && calTrial.capturePeak >= 0.03) {
              calibrationAccepted = true;
              break;
            }

            // Signal either failed a non-clipping check ('no-signal', 'excessive-noise', 'low-correlation', 'out-of-range')
            // or was a valid but ultra-low peak (< 0.03). Safely step up digital probe gain toward MAX_GAIN (0.50).
            const nextG = clampCalGain(calGain * 1.65);
            if (nextG > calGain + 0.002 && attempt < 5) {
              calGain = nextG;
              continue;
            }

            // Could not converge within safe digital generator range: produce detailed root-cause diagnosis
            const bestCorr = Math.max(...calibrationAttempts.map((a) => a.correlation), 0);
            const bestPeak = Math.max(...calibrationAttempts.map((a) => a.peak), 0);
            const lastAttempt = calibrationAttempts[calibrationAttempts.length - 1];

            if (bestCorr >= 0.55 && bestPeak >= 0.008) {
              calSuspectedCause = 'weak-signal-needs-safe-gain';
              calSuggestedSafeGain = Math.min(0.65, Number((calGain * 1.35).toFixed(2)));
              calFailReason = `El impulso sí llega (r máx=${bestCorr.toFixed(3)}, pico máx=${bestPeak.toFixed(4)}), pero su amplitud/SNR activa (${lastAttempt?.activeSnrDb?.toFixed(1) ?? 'N/D'} dB) resulta insuficiente incluso con ganancia digital ${calGain.toFixed(3)}.`;
            } else if (!calOutputSinkApplied || selectedOutId === 'default') {
              calSuspectedCause = 'output-sink-default';
              calFailReason = `Sin retorno correlacionado (r máx=${bestCorr.toFixed(3)}, pico máx=${bestPeak.toFixed(4)}). Salida actual "${selectedOutLabel}" (sink="${calEffectiveSinkId}", sinkAplicado=${String(calOutputSinkApplied)}): la señal puede estar saliendo por otro dispositivo.`;
            } else if (preflight.noiseFloor.rms >= 0.003) {
              calSuspectedCause = 'excessive-background-noise';
              calFailReason = `Ruido ambiente/eléctrico elevado frente al retorno medido (RMS ruido=${preflight.noiseFloor.rms.toFixed(4)}, SNR activa=${lastAttempt?.activeSnrDb?.toFixed(1) ?? 'N/D'} dB, r=${bestCorr.toFixed(3)}).`;
            } else {
              calSuspectedCause = 'no-return-or-routing';
              calFailReason =
                calTrial.invalidDetail ??
                `No se detectó retorno físico válido en Entrada ${inputChannelIndex + 1} desde Main Out ${outputChannelIndex + 1}/L (pico=${bestPeak.toFixed(4)}, SNR activa=${lastAttempt?.activeSnrDb?.toFixed(1) ?? 'N/D'} dB, r=${bestCorr.toFixed(3)}).`;
            }
            break;
          }

          if (!calibrationAccepted) {
            calStatus = 'RECHAZADA';
            calRejectionReason = calFailReason ?? 'La calibración inicial no convergió.';
            calChecklist = buildCalibrationChecklist(calSuspectedCause, {
              inputChannelIndex,
              outputChannelIndex,
              selectedInLabel: selectedIn.label,
              selectedOutLabel,
              lastAttempt: calibrationAttempts[calibrationAttempts.length - 1] ?? null,
            });
            throw new Error(calRejectionReason);
          }

          calStatus = 'APROBADA';
          calSuspectedCause = 'none';
          calRejectionReason = null;
          calibratedGain = calGain;
        }

        const readMonotonicNow = (): number | null =>
          typeof performance !== 'undefined' && typeof performance.now === 'function'
            ? performance.now()
            : null;
        const calibrationCompletedPerfMs = readMonotonicNow();

        if (!limitationDetected && isIsolatedAaMode) {
          graphStateBeforeExperiment = captureGraphStateSnapshot({
            stage: 'before-experiment',
            ctx: boundSession.ctx,
            testerSourceCount: 1,
            streamId: boundSession.streamId,
            streamLive: boundSession.isStreamLive(),
          });
        }

        // ============================================================
        // 3. EXECUTE CONTROLLED BLOCKS (ALL WITH SYMMETRIC REBUILD)
        // ============================================================
        for (let bIdx = 0; bIdx < schedule.length && !limitationDetected; bIdx++) {
          this.assertNotAborted();
          const step = schedule[bIdx];
          currentCycleIndex = step.cycleIndex;
          currentBlockIndex = bIdx + 1;
          currentProfileInRun = step.targetProfile;

          const graphStateBeforeBlockRebuild = captureGraphStateSnapshot({
            stage: 'before-rebuild',
            blockId: step.blockId,
            ctx: boundSession.ctx,
            testerSourceCount: 1,
            streamId: boundSession.streamId,
            streamLive: boundSession.isStreamLive(),
          });

          // Intervención 15 & 16: Symmetric pre-block wait for ALL Control A/A & Isolated A/A blocks
          let preBlockWait: PreBlockWaitTelemetry;
          if (isAnyAaMode) {
            if (interBlockPauseMs > 0) {
              const waitStartPerfMs = readMonotonicNow();
              await this.sleepCancellable(interBlockPauseMs);
              const waitEndPerfMs = readMonotonicNow();
              const actualWaitMs =
                waitStartPerfMs !== null && waitEndPerfMs !== null
                  ? Math.max(0, waitEndPerfMs - waitStartPerfMs)
                  : null;
              const rebuildStartPerfMs = readMonotonicNow();
              const elapsedCalToRebuild =
                calibrationCompletedPerfMs !== null && rebuildStartPerfMs !== null
                  ? Math.max(0, rebuildStartPerfMs - calibrationCompletedPerfMs)
                  : null;
              preBlockWait = {
                requestedWaitMs: interBlockPauseMs,
                actualWaitMs,
                waitStartPerfMs,
                waitEndPerfMs,
                waitExecuted: true,
                waitSkippedReason: null,
                elapsedCalibrationToBlockRebuildStartMs: elapsedCalToRebuild,
                elapsedCalibrationToBlockRebuildUnavailableReason:
                  elapsedCalToRebuild === null
                    ? 'performance.now() no disponible para medir tiempo desde calibración hasta reconstrucción'
                    : null,
              };
            } else {
              const rebuildStartPerfMs = readMonotonicNow();
              const elapsedCalToRebuild =
                calibrationCompletedPerfMs !== null && rebuildStartPerfMs !== null
                  ? Math.max(0, rebuildStartPerfMs - calibrationCompletedPerfMs)
                  : null;
              preBlockWait = {
                requestedWaitMs: 0,
                actualWaitMs: null,
                waitStartPerfMs: null,
                waitEndPerfMs: null,
                waitExecuted: false,
                waitSkippedReason: 'interBlockPauseMs configurado en 0 ms',
                elapsedCalibrationToBlockRebuildStartMs: elapsedCalToRebuild,
                elapsedCalibrationToBlockRebuildUnavailableReason:
                  elapsedCalToRebuild === null
                    ? 'performance.now() no disponible para medir tiempo desde calibración hasta reconstrucción'
                    : null,
              };
            }
          } else {
            const rebuildStartPerfMs = readMonotonicNow();
            const elapsedCalToRebuild =
              calibrationCompletedPerfMs !== null && rebuildStartPerfMs !== null
                ? Math.max(0, rebuildStartPerfMs - calibrationCompletedPerfMs)
                : null;
            preBlockWait = {
              requestedWaitMs: bIdx === 0 ? 0 : interBlockPauseMs,
              actualWaitMs: null,
              waitStartPerfMs: null,
              waitEndPerfMs: null,
              waitExecuted: false,
              waitSkippedReason:
                bIdx === 0
                  ? 'Prueba G no modifica su pausa inicial (la espera simétrica pre-bloque aplica exclusivamente a Control A/A)'
                  : 'Prueba G ejecuta interBlockPauseMs al finalizar el bloque anterior',
              elapsedCalibrationToBlockRebuildStartMs: elapsedCalToRebuild,
              elapsedCalibrationToBlockRebuildUnavailableReason:
                elapsedCalToRebuild === null
                  ? 'performance.now() no disponible para medir tiempo desde calibración hasta reconstrucción'
                  : null,
            };
          }

          let prevCtxIdForBlock: string | null = getLogicalAudioContextId(boundSession.ctx);
          let lifecycleForBlock: AudioContextLifecycleTiming | null = null;
          let blockEngineSourceDeferredConfirmed = false;
          let blockDeferredPreservedStreamCount = 0;
          if (step.requiresRebuild) {
            const rebuildRes = await rebuildAndRebind(
              step.targetProfile,
              isIsolatedAaMode
                ? `Bloque ${step.blockId} (${bIdx + 1}/${schedule.length}) · Reconstruyendo AudioContext BALANCED sin nodo Engine (aislamiento experimental)`
                : experimentMode === 'aa-rebuild-control'
                  ? `Bloque ${step.blockId} (${bIdx + 1}/${schedule.length}) · Reconstruyendo AudioContext BALANCED conservando stream`
                  : `Ciclo ${step.cycleIndex}/${cycleCount} · ${step.blockId} · Reconstruyendo AudioContext para ${step.targetProfile.toUpperCase()} conservando stream`,
              isIsolatedAaMode
                ? { deferEngineMediaStreamSourceCreation: true }
                : undefined
            );
            if (!rebuildRes.ok) {
              limitationDetected = true;
              limitationReason = rebuildRes.limitationMsg;
              pushWarning(limitationReason ?? 'Limitación detectada durante reconstrucción');
              break;
            }
            prevCtxIdForBlock = rebuildRes.previousCtxId;
            lifecycleForBlock = rebuildRes.lifecycleTiming;
            blockEngineSourceDeferredConfirmed = rebuildRes.engineSourceDeferredConfirmed;
            blockDeferredPreservedStreamCount = rebuildRes.deferredPreservedStreamCount;
          } else {
            prevCtxIdForBlock = null;
            lifecycleForBlock =
              controller.getControlledReinitStatus().lastContextLifecycle ?? null;
          }

          this.assertNotAborted();

          // Inspect constructor latencyHint & live state of the bound context BEFORE capturing
          const activeCtx = boundSession.ctx;
          const activeCtxId = getLogicalAudioContextId(activeCtx);
          const reinitNow = controller.getControlledReinitStatus();
          const expectedHint = resolvePerformanceProfile(step.targetProfile).audioContextLatencyHint;
          const ctorHint =
            reinitNow.lastConstructorOptions?.passedLatencyHint ?? reinitNow.appliedLatencyHint;
          const usedCtorFallback =
            reinitNow.lastConstructorOptions?.usedFallbackWithoutOptions ?? false;
          const ctorHintVerified = ctorHint === expectedHint && !usedCtorFallback;

          currentCtxLogicalId = activeCtxId;
          currentHintPassed = ctorHint;
          currentStreamLive = boundSession.isStreamLive();

          if (!ctorHintVerified) {
            limitationDetected = true;
            limitationReason = `Bloque ${step.blockId}: no se pudo confirmar que AudioContext recibiera latencyHint="${expectedHint}" (registrado="${ctorHint ?? 'null'}").`;
            pushWarning(limitationReason);
            break;
          }

          const graphStateDuringBlock = captureGraphStateSnapshot({
            stage: 'during-experiment',
            blockId: step.blockId,
            ctx: activeCtx,
            testerSourceCount: 1,
            streamId: boundSession.streamId,
            streamLive: boundSession.isStreamLive(),
          });
          if (isIsolatedAaMode) {
            graphStatesDuringExperiment.push(graphStateDuringBlock);
          }

          activePhase = 'stabilizing';
          emitProgress({
            phase: 'stabilizing',
            phaseLabel: isIsolatedAaMode
              ? `Control A/A Experimental · ${step.blockId} (BALANCED · sin nodo Engine) · estabilización ${stabilizationWindowMs} ms y ${trialsPerBlock} capturas`
              : experimentMode === 'aa-rebuild-control'
                ? `Control A/A · ${step.blockId} (BALANCED) · estabilización ${stabilizationWindowMs} ms y ${trialsPerBlock} capturas`
                : `Ciclo ${step.cycleIndex} · ${step.blockId} (${step.targetProfile.toUpperCase()}) · estabilización ${stabilizationWindowMs} ms y ${trialsPerBlock} capturas`,
          });

          const blockReport: PhysicalLoopbackReport = await boundSession.runRound({
            experimentMode: isIsolatedAaMode
              ? 'test-aa-rebuild-control-isolated'
              : experimentMode === 'aa-rebuild-control'
                ? 'test-aa-rebuild-control'
                : 'test-g-profile-comparison',
            roundIndex: bIdx + 1,
            totalRounds: schedule.length,
            trialCount: trialsPerBlock,
            outputGain: calibratedGain!,
            probeDurationMs: options.probeDurationMs,
            captureWindowMs: options.captureWindowMs,
            interTrialPauseMs: options.interTrialPauseMs,
            runStabilizationDiscard: true,
            stabilizationWindowMs,
            inputChannelIndex,
            outputChannelIndex,
            performanceProfile: step.targetProfile,
            requestedLatencyHint: expectedHint,
            appliedLatencyHint: reinitNow.appliedLatencyHint,
            audioBackend: controller.getDiagnostics().audioEngine.backend,
            safetyCheck: () => {
              const s = controller.checkSafety();
              return s.safe ? { safe: true } : { safe: false, reason: s.reasons[0] };
            },
            onProgress: (p) => {
              if (p.phase === 'measuring') {
                activePhase = 'measuring-block';
                emitProgress({
                  phase: 'measuring-block',
                  phaseLabel: isIsolatedAaMode
                    ? `Control A/A Experimental · ${step.blockId} (BALANCED · sin nodo Engine) · toma ${Math.min(p.totalTrials, Math.max(1, p.currentTrialIndex))}/${p.totalTrials}`
                    : experimentMode === 'aa-rebuild-control'
                      ? `Control A/A · ${step.blockId} (BALANCED) · toma ${Math.min(p.totalTrials, Math.max(1, p.currentTrialIndex))}/${p.totalTrials}`
                      : `Ciclo ${step.cycleIndex} · ${step.blockId} (${step.targetProfile.toUpperCase()}) · toma ${Math.min(p.totalTrials, Math.max(1, p.currentTrialIndex))}/${p.totalTrials}`,
                  trialIndex: p.currentTrialIndex,
                  totalTrials: p.totalTrials,
                });
              }
            },
          });

          const freshBlockDiag = controller.getDiagnostics();
          const activeExtChs = (freshBlockDiag.channels ?? [])
            .filter(
              (c) =>
                c.inputSelect === 'mic-line' ||
                c.inputSelect === 'line' ||
                c.inputSelect === 'line-b'
            )
            .map((c) => c.channelNumber);

          const rawTrack = boundSession.stream.getAudioTracks?.()[0];
          const trackSettings = rawTrack?.getSettings?.();
          const liveTrackSampleRate =
            typeof trackSettings?.sampleRate === 'number' && Number.isFinite(trackSettings.sampleRate)
              ? trackSettings.sampleRate
              : blockReport.apiEstimate.reportedInputSampleRate;
          const streamPreserved =
            Boolean(boundSession.streamId) &&
            boundSession.streamId === initialStreamId &&
            boundSession.isStreamLive();

          const createdAtIso =
            lifecycleForBlock?.createdAtIso ??
            reinitNow.lastConstructorOptions?.createdAtIso ??
            null;
          const createdPerfMs = lifecycleForBlock?.createdPerfMs ?? null;
          const firstEmissionAtIso = blockReport.stabilization.firstEmissionAtIso ?? null;
          const firstEmissionPerfMs = blockReport.stabilization.firstEmissionPerfMs ?? null;

          let elapsedCreationToFirstEmissionMs: number | null = null;
          let elapsedCreationToFirstEmissionSource: ControlledProfileContextRecord['elapsedCreationToFirstEmissionSource'] =
            'unavailable';
          let elapsedCreationToFirstEmissionUnavailableReason: string | null = null;

          if (createdPerfMs !== null && firstEmissionPerfMs !== null) {
            elapsedCreationToFirstEmissionMs = Math.max(0, firstEmissionPerfMs - createdPerfMs);
            elapsedCreationToFirstEmissionSource = 'perf-monotonic';
          } else if (createdAtIso !== null && firstEmissionAtIso !== null) {
            const parsedCreated = Date.parse(createdAtIso);
            const parsedFirst = Date.parse(firstEmissionAtIso);
            if (Number.isFinite(parsedCreated) && Number.isFinite(parsedFirst)) {
              elapsedCreationToFirstEmissionMs = Math.max(0, parsedFirst - parsedCreated);
              elapsedCreationToFirstEmissionSource = 'iso-wallclock';
            } else {
              elapsedCreationToFirstEmissionUnavailableReason =
                'Timestamps ISO de creación o primera emisión no válidos';
            }
          } else {
            elapsedCreationToFirstEmissionUnavailableReason =
              firstEmissionAtIso === null
                ? 'No hubo emisión de chirp en este bloque (ej. ruido excesivo en pre-check)'
                : 'Timestamp de creación de AudioContext no disponible';
          }

          const engineBoundCount =
            lifecycleForBlock !== null &&
            typeof lifecycleForBlock.boundMediaStreamSourceCount === 'number'
              ? lifecycleForBlock.boundMediaStreamSourceCount
              : null;
          const testerBoundCount = blockReport.testerBoundMediaStreamSourceCount ?? 1;
          const totalBoundMediaStreamSourceCount =
            engineBoundCount !== null ? engineBoundCount + testerBoundCount : null;
          const boundMediaStreamSourceUnavailableReason =
            totalBoundMediaStreamSourceCount === null
              ? 'El controlador no reportó el contador de MediaStreamAudioSourceNode internos de AudioEngine (tester aportó 1 nodo propio)'
              : null;

          const defaultTimestampNote =
            'Dato diagnóstico (ctx.currentTime - getOutputTimestamp().contextTime) derivado de relojes de API Web Audio; NO representa RTL físico directo.';

          const buildApiSnapshotRecord = (
            stage: ApiEstimateSnapshotRecord['stage'],
            src: BrowserApiLatencyEstimate | NonNullable<PhysicalLoopbackTrialResult['apiSnapshot']>,
            opts?: { trialIndex?: number | null; fallbackSampleRate?: number; fallbackContextState?: string }
          ): ApiEstimateSnapshotRecord => {
            const rawOutTs: OutputTimestampTelemetry = src.outputTimestamp ?? {
              available: false,
              valid: false,
              contextTime: null,
              performanceTime: null,
              reason: 'getOutputTimestamp() no capturado',
            };
            const curSec = src.contextCurrentTimeSec ?? null;
            const deltaMs = src.currentTimeMinusOutputTimestampContextTimeMs ?? null;
            const sr =
              'reportedAudioContextSampleRate' in src
                ? src.reportedAudioContextSampleRate
                : src.sampleRateHz ?? null;
            const resolvedSr = sr ?? opts?.fallbackSampleRate ?? null;
            const resolvedState =
              'contextState' in src && src.contextState !== undefined
                ? src.contextState
                : opts?.fallbackContextState ?? null;
            const tsPerf =
              'timestampPerfMs' in src && typeof src.timestampPerfMs === 'number'
                ? src.timestampPerfMs
                : null;
            return {
              stage,
              trialIndex: opts?.trialIndex ?? null,
              baseLatencyMs: src.baseLatencyMs,
              baseLatencyUnavailableReason:
                src.baseLatencyUnavailableReason ??
                (src.baseLatencyMs === null ? 'AudioContext.baseLatency no disponible' : null),
              outputLatencyMs: src.outputLatencyMs,
              outputLatencySource: src.outputLatencySource,
              outputLatencyUnavailableReason:
                src.outputLatencyUnavailableReason ??
                (src.outputLatencyMs === null ? 'AudioContext.outputLatency no disponible' : null),
              currentTimeSec: curSec,
              currentTimeUnavailableReason:
                curSec === null ? 'AudioContext.currentTime no disponible' : null,
              outputTimestamp: rawOutTs,
              currentTimeMinusOutputTimestampContextTimeMs: deltaMs,
              currentTimeMinusOutputTimestampUnavailableReason:
                deltaMs === null
                  ? rawOutTs.reason ??
                    'No se pudo calcular ctx.currentTime - outputTimestamp.contextTime'
                  : null,
              currentTimeMinusOutputTimestampNote:
                src.currentTimeMinusOutputTimestampNote ?? defaultTimestampNote,
              sampleRateHz: resolvedSr,
              contextState: resolvedState,
              timestampPerfMs: tsPerf,
              timestampPerfUnavailableReason:
                tsPerf === null
                  ? 'performance.now() no disponible al muestrear estimación de API'
                  : null,
            };
          };

          const rawPreApi = blockReport.preStabilizationApiEstimate ?? blockReport.apiEstimate;
          const preStabilizationApiEstimate = buildApiSnapshotRecord('pre-stabilization', rawPreApi, {
            fallbackSampleRate: blockReport.sampleRate,
            fallbackContextState: String(blockReport.contextState),
          });
          const postStabilizationApiEstimate = blockReport.postStabilizationApiEstimate
            ? buildApiSnapshotRecord('post-stabilization', blockReport.postStabilizationApiEstimate, {
                fallbackSampleRate: blockReport.sampleRate,
                fallbackContextState: String(blockReport.contextState),
              })
            : null;
          const postStabilizationApiEstimateUnavailableReason =
            postStabilizationApiEstimate === null
              ? blockReport.postStabilizationApiEstimateUnavailableReason ??
                'El bloque no completó estabilización + noise check para muestrear postStabilizationApiEstimate'
              : null;

          const baseLatencyDeltaMs =
            preStabilizationApiEstimate.baseLatencyMs !== null &&
            postStabilizationApiEstimate?.baseLatencyMs !== null &&
            postStabilizationApiEstimate?.baseLatencyMs !== undefined
              ? postStabilizationApiEstimate.baseLatencyMs - preStabilizationApiEstimate.baseLatencyMs
              : null;
          const outputLatencyDeltaMs =
            preStabilizationApiEstimate.outputLatencyMs !== null &&
            postStabilizationApiEstimate?.outputLatencyMs !== null &&
            postStabilizationApiEstimate?.outputLatencyMs !== undefined
              ? postStabilizationApiEstimate.outputLatencyMs - preStabilizationApiEstimate.outputLatencyMs
              : null;
          const currentTimeMinusOutputTsDeltaMs =
            preStabilizationApiEstimate.currentTimeMinusOutputTimestampContextTimeMs !== null &&
            postStabilizationApiEstimate?.currentTimeMinusOutputTimestampContextTimeMs !== null &&
            postStabilizationApiEstimate?.currentTimeMinusOutputTimestampContextTimeMs !== undefined
              ? postStabilizationApiEstimate.currentTimeMinusOutputTimestampContextTimeMs -
                preStabilizationApiEstimate.currentTimeMinusOutputTimestampContextTimeMs
              : null;
          const apiEstimateDriftSummary = {
            baseLatencyDeltaMs,
            outputLatencyDeltaMs,
            currentTimeMinusOutputTsDeltaMs,
            note:
              postStabilizationApiEstimate === null
                ? 'Sin lectura post-estabilización disponible para comparar contra la lectura pre-estabilización.'
                : `Δ(post - pre): base=${baseLatencyDeltaMs !== null ? `${baseLatencyDeltaMs >= 0 ? '+' : ''}${baseLatencyDeltaMs.toFixed(3)}ms` : 'null'}, output=${outputLatencyDeltaMs !== null ? `${outputLatencyDeltaMs >= 0 ? '+' : ''}${outputLatencyDeltaMs.toFixed(3)}ms` : 'null'}, ctxTime-outTs=${currentTimeMinusOutputTsDeltaMs !== null ? `${currentTimeMinusOutputTsDeltaMs >= 0 ? '+' : ''}${currentTimeMinusOutputTsDeltaMs.toFixed(3)}ms` : 'null'}. (Estimaciones de navegador; NO son RTL física.)`,
          };

          // Build 17-milestone intermediate lifecycle timeline (never fabricate 0 for missing timestamps)
          const testerTiming = blockReport.testerLifecycleTiming ?? null;
          const tlTimestamps: ReconstructionLifecycleTimestamps = {
            previousCtxCloseStartPerfMs: lifecycleForBlock?.previousCtxCloseStartPerfMs ?? null,
            previousCtxCloseDonePerfMs: lifecycleForBlock?.previousCtxCloseDonePerfMs ?? null,
            newContextCreatedPerfMs:
              lifecycleForBlock?.newContextCreatedPerfMs ?? createdPerfMs ?? null,
            engineSourceBoundPerfMs: lifecycleForBlock?.engineSourceBoundPerfMs ?? null,
            engineWorkletReadyPerfMs: lifecycleForBlock?.engineWorkletReadyPerfMs ?? null,
            resumeStartPerfMs: lifecycleForBlock?.resumeStartPerfMs ?? null,
            resumeDonePerfMs:
              lifecycleForBlock?.resumeDonePerfMs ?? lifecycleForBlock?.resumedPerfMs ?? null,
            setSinkIdStartPerfMs: lifecycleForBlock?.setSinkIdStartPerfMs ?? null,
            setSinkIdDonePerfMs:
              lifecycleForBlock?.setSinkIdDonePerfMs ?? lifecycleForBlock?.setSinkIdPerfMs ?? null,
            testerSourceBoundPerfMs: testerTiming?.testerSourceBoundPerfMs ?? null,
            testerWorkletReadyPerfMs: testerTiming?.testerWorkletReadyPerfMs ?? null,
            testerGraphBoundPerfMs: testerTiming?.testerGraphBoundPerfMs ?? null,
            stabilizationStartPerfMs: testerTiming?.stabilizationStartPerfMs ?? null,
            stabilizationDonePerfMs: testerTiming?.stabilizationDonePerfMs ?? null,
            noiseCheckStartPerfMs: testerTiming?.noiseCheckStartPerfMs ?? null,
            noiseCheckDonePerfMs: testerTiming?.noiseCheckDonePerfMs ?? null,
            firstEmissionPerfMs: testerTiming?.firstEmissionPerfMs ?? firstEmissionPerfMs ?? null,
          };

          const tlReasons: Partial<Record<keyof ReconstructionLifecycleTimestamps, string>> = {};
          if (tlTimestamps.previousCtxCloseStartPerfMs === null) {
            tlReasons.previousCtxCloseStartPerfMs =
              lifecycleForBlock?.previousCtxCloseUnavailableReason ??
              'No se registró inicio de cierre del AudioContext previo';
          }
          if (tlTimestamps.previousCtxCloseDonePerfMs === null) {
            tlReasons.previousCtxCloseDonePerfMs =
              lifecycleForBlock?.previousCtxCloseUnavailableReason ??
              'No se registró fin de cierre del AudioContext previo';
          }
          if (tlTimestamps.newContextCreatedPerfMs === null) {
            tlReasons.newContextCreatedPerfMs =
              'Timestamp monotónico de creación de AudioContext no disponible';
          }
          if (tlTimestamps.engineSourceBoundPerfMs === null) {
            tlReasons.engineSourceBoundPerfMs =
              lifecycleForBlock?.engineSourceBoundUnavailableReason ??
              'AudioEngine no reportó vinculación de MediaStreamAudioSourceNode en este contexto';
          }
          if (tlTimestamps.engineWorkletReadyPerfMs === null) {
            tlReasons.engineWorkletReadyPerfMs =
              lifecycleForBlock?.engineWorkletReadyUnavailableReason ??
              'AudioEngine no reportó timestamp de AudioWorklet principal listo';
          }
          if (tlTimestamps.resumeStartPerfMs === null) {
            tlReasons.resumeStartPerfMs =
              lifecycleForBlock?.resumeUnavailableReason ??
              'resume() no se invocó o no registró timestamp de inicio';
          }
          if (tlTimestamps.resumeDonePerfMs === null) {
            tlReasons.resumeDonePerfMs =
              lifecycleForBlock?.resumeUnavailableReason ??
              'resume() no se invocó o no registró timestamp de finalización';
          }
          if (tlTimestamps.setSinkIdStartPerfMs === null) {
            tlReasons.setSinkIdStartPerfMs =
              lifecycleForBlock?.setSinkIdUnavailableReason ??
              'setSinkId() no se invocó en este contexto';
          }
          if (tlTimestamps.setSinkIdDonePerfMs === null) {
            tlReasons.setSinkIdDonePerfMs =
              lifecycleForBlock?.setSinkIdUnavailableReason ??
              'setSinkId() no se invocó en este contexto';
          }
          if (tlTimestamps.testerSourceBoundPerfMs === null) {
            tlReasons.testerSourceBoundPerfMs =
              testerTiming?.testerSourceBoundUnavailableReason ??
              'Tester no reportó timestamp de creación de MediaStreamAudioSourceNode';
          }
          if (tlTimestamps.testerWorkletReadyPerfMs === null) {
            tlReasons.testerWorkletReadyPerfMs =
              testerTiming?.testerWorkletReadyUnavailableReason ??
              'Tester no reportó timestamp de AudioWorklet listo';
          }
          if (tlTimestamps.testerGraphBoundPerfMs === null) {
            tlReasons.testerGraphBoundPerfMs =
              testerTiming?.testerGraphBoundUnavailableReason ??
              'Tester no reportó timestamp de grafo conectado';
          }
          if (tlTimestamps.stabilizationStartPerfMs === null) {
            tlReasons.stabilizationStartPerfMs =
              testerTiming?.stabilizationUnavailableReason ??
              'Timestamp de inicio de estabilización no disponible';
          }
          if (tlTimestamps.stabilizationDonePerfMs === null) {
            tlReasons.stabilizationDonePerfMs =
              testerTiming?.stabilizationUnavailableReason ??
              'Timestamp de fin de estabilización no disponible';
          }
          if (tlTimestamps.noiseCheckStartPerfMs === null) {
            tlReasons.noiseCheckStartPerfMs =
              testerTiming?.noiseCheckUnavailableReason ??
              'Timestamp de inicio de noise check no disponible';
          }
          if (tlTimestamps.noiseCheckDonePerfMs === null) {
            tlReasons.noiseCheckDonePerfMs =
              testerTiming?.noiseCheckUnavailableReason ??
              'Timestamp de fin de noise check no disponible';
          }
          if (tlTimestamps.firstEmissionPerfMs === null) {
            tlReasons.firstEmissionPerfMs =
              testerTiming?.firstEmissionUnavailableReason ??
              'No hubo emisión de chirp en este bloque';
          }

          const diffPerf = (start: number | null, end: number | null): number | null =>
            start !== null && end !== null && Number.isFinite(start) && Number.isFinite(end)
              ? Math.max(0, end - start)
              : null;

          const engineReadyAnchor =
            tlTimestamps.setSinkIdDonePerfMs ??
            tlTimestamps.resumeDonePerfMs ??
            tlTimestamps.engineWorkletReadyPerfMs;

          const lifecycleTimeline: ReconstructionLifecycleTimeline = {
            timestamps: tlTimestamps,
            unavailableReasons: tlReasons,
            derivedDurationsMs: {
              previousCtxCloseDurationMs: diffPerf(
                tlTimestamps.previousCtxCloseStartPerfMs,
                tlTimestamps.previousCtxCloseDonePerfMs
              ),
              closeDoneToNewContextCreatedMs: diffPerf(
                tlTimestamps.previousCtxCloseDonePerfMs,
                tlTimestamps.newContextCreatedPerfMs
              ),
              newContextToEngineSourceBoundMs: diffPerf(
                tlTimestamps.newContextCreatedPerfMs,
                tlTimestamps.engineSourceBoundPerfMs
              ),
              engineSourceToEngineWorkletReadyMs: diffPerf(
                tlTimestamps.engineSourceBoundPerfMs,
                tlTimestamps.engineWorkletReadyPerfMs
              ),
              newContextToEngineWorkletReadyMs: diffPerf(
                tlTimestamps.newContextCreatedPerfMs,
                tlTimestamps.engineWorkletReadyPerfMs
              ),
              resumeDurationMs: diffPerf(
                tlTimestamps.resumeStartPerfMs,
                tlTimestamps.resumeDonePerfMs
              ),
              setSinkIdDurationMs: diffPerf(
                tlTimestamps.setSinkIdStartPerfMs,
                tlTimestamps.setSinkIdDonePerfMs
              ),
              engineReadyToTesterSourceBoundMs: diffPerf(
                engineReadyAnchor,
                tlTimestamps.testerSourceBoundPerfMs
              ),
              testerSourceToTesterWorkletReadyMs: diffPerf(
                tlTimestamps.testerSourceBoundPerfMs,
                tlTimestamps.testerWorkletReadyPerfMs
              ),
              testerWorkletToTesterGraphBoundMs: diffPerf(
                tlTimestamps.testerWorkletReadyPerfMs,
                tlTimestamps.testerGraphBoundPerfMs
              ),
              testerGraphBoundToStabilizationStartMs: diffPerf(
                tlTimestamps.testerGraphBoundPerfMs,
                tlTimestamps.stabilizationStartPerfMs
              ),
              stabilizationDurationMs: diffPerf(
                tlTimestamps.stabilizationStartPerfMs,
                tlTimestamps.stabilizationDonePerfMs
              ),
              noiseCheckDurationMs: diffPerf(
                tlTimestamps.noiseCheckStartPerfMs,
                tlTimestamps.noiseCheckDonePerfMs
              ),
              noiseCheckDoneToFirstEmissionMs: diffPerf(
                tlTimestamps.noiseCheckDonePerfMs,
                tlTimestamps.firstEmissionPerfMs
              ),
              initializationDurationMs: diffPerf(
                tlTimestamps.newContextCreatedPerfMs,
                tlTimestamps.testerGraphBoundPerfMs
              ),
              wallClockCreationToFirstEmissionMs: diffPerf(
                tlTimestamps.newContextCreatedPerfMs,
                tlTimestamps.firstEmissionPerfMs
              ),
            },
            semanticSeparationNote:
              'Separación obligatoria: initializationDurationMs (creación -> grafo tester listo), stabilizationDurationMs (descarte inicial), wallClockCreationToFirstEmissionMs (tiempo de pared creación -> primera emisión) y RTL física (correlación acústica/eléctrica de ida y vuelta) son magnitudes independientes y NO equivalentes.',
          };

          // Passive audit of both MediaStreamAudioSourceNodes (Engine A & Tester B)
          const rawEngineAudits = lifecycleForBlock?.engineCaptureNodesAudit ?? [];
          const matchedEngineAudit =
            rawEngineAudits.find(
              (a) =>
                (boundSession?.streamId && a.streamId === boundSession.streamId) ||
                a.deviceId === selectedIn.deviceId
            ) ??
            rawEngineAudits[0] ??
            null;
          const engineNodeAudit: PassiveMediaStreamSourceNodeAudit | null = matchedEngineAudit
            ? {
                ...matchedEngineAudit,
                audioContextLogicalId: activeCtxId,
              }
            : null;
          const testerNodeAudit: PassiveMediaStreamSourceNodeAudit | null =
            blockReport.testerSourceNodeAudit
              ? {
                  ...blockReport.testerSourceNodeAudit,
                  audioContextLogicalId: activeCtxId,
                }
              : null;

          const captureNodeAudit: ContextCaptureNodeAudit = {
            engineNode: engineNodeAudit,
            engineNodeUnavailableReason:
              engineNodeAudit === null
                ? blockEngineSourceDeferredConfirmed
                  ? 'Aislamiento experimental A/A: creación del MediaStreamAudioSourceNode de AudioEngine omitida intencionalmente en este contexto (0 nodos de AudioEngine)'
                  : 'AudioEngine no reportó auditoría pasiva de MediaStreamAudioSourceNode para este contexto'
                : null,
            testerNode: testerNodeAudit,
            testerNodeUnavailableReason:
              testerNodeAudit === null
                ? 'El tester no reportó auditoría pasiva de su MediaStreamAudioSourceNode'
                : null,
            summaryNote: `Engine(${engineNodeAudit ? `reachesDest=${String(engineNodeAudit.reachesDestination)}, splitterDownstream=${String(engineNodeAudit.splitterHasActiveDownstream)}, route=${engineNodeAudit.activeProcessingRouteDuringStopMonOffAuxOff}` : blockEngineSourceDeferredConfirmed ? 'OMITIDO_EXPERIMENTAL(0)' : 'unavailable'}) · Tester(${testerNodeAudit ? `reachesDest=${String(testerNodeAudit.reachesDestination)}, route=${testerNodeAudit.activeProcessingRouteDuringStopMonOffAuxOff}` : 'unavailable'}).`,
          };

          const contextRecord: ControlledProfileContextRecord = {
            blockId: step.blockId,
            cycleIndex: step.cycleIndex,
            previousAudioContextLogicalId: prevCtxIdForBlock,
            audioContextLogicalId: activeCtxId,
            rebuiltBeforeBlock: step.requiresRebuild,
            requestedProfile: step.targetProfile,
            appliedProfile: blockReport.performanceProfile as ComparisonTargetProfile,
            expectedLatencyHint: expectedHint,
            latencyHintPassedToConstructor: ctorHint,
            appliedLatencyHint: reinitNow.appliedLatencyHint,
            sampleRateHz: blockReport.sampleRate,
            trackSampleRateHz: liveTrackSampleRate,
            baseLatencyMs: preStabilizationApiEstimate.baseLatencyMs,
            baseLatencyUnavailableReason: preStabilizationApiEstimate.baseLatencyUnavailableReason,
            outputLatencyMs: preStabilizationApiEstimate.outputLatencyMs,
            outputLatencySource: preStabilizationApiEstimate.outputLatencySource,
            outputLatencyUnavailableReason: preStabilizationApiEstimate.outputLatencyUnavailableReason,
            outputTimestamp: preStabilizationApiEstimate.outputTimestamp,
            contextCurrentTimeSec: preStabilizationApiEstimate.currentTimeSec,
            currentTimeMinusOutputTimestampContextTimeMs:
              preStabilizationApiEstimate.currentTimeMinusOutputTimestampContextTimeMs,
            currentTimeMinusOutputTimestampNote:
              preStabilizationApiEstimate.currentTimeMinusOutputTimestampNote,
            preStabilizationApiEstimate,
            postStabilizationApiEstimate,
            postStabilizationApiEstimateUnavailableReason,
            apiEstimateDriftSummary,
            preBlockWait,
            lifecycleTimeline,
            captureNodeAudit,
            createdAtIso,
            createdPerfMs,
            resumedAtIso: lifecycleForBlock?.resumedAtIso ?? null,
            resumedPerfMs: lifecycleForBlock?.resumedPerfMs ?? null,
            resumeUnavailableReason:
              lifecycleForBlock?.resumeUnavailableReason ??
              (lifecycleForBlock?.resumedAtIso ? null : 'Información de resume() no disponible'),
            setSinkIdCalled: lifecycleForBlock?.setSinkIdCalled ?? false,
            setSinkIdApplied: lifecycleForBlock?.setSinkIdApplied ?? null,
            setSinkIdAtIso: lifecycleForBlock?.setSinkIdAtIso ?? null,
            setSinkIdPerfMs: lifecycleForBlock?.setSinkIdPerfMs ?? null,
            setSinkIdUnavailableReason:
              lifecycleForBlock?.setSinkIdUnavailableReason ??
              (lifecycleForBlock?.setSinkIdAtIso ? null : 'Información de setSinkId() no disponible'),
            firstEmissionAtIso,
            firstEmissionPerfMs,
            elapsedCreationToFirstEmissionMs,
            elapsedCreationToFirstEmissionSource,
            elapsedCreationToFirstEmissionUnavailableReason,
            sharedStreamId: boundSession.streamId,
            streamPreservedAcrossRebuild: streamPreserved,
            engineBoundMediaStreamSourceCount: engineBoundCount,
            testerBoundMediaStreamSourceCount: testerBoundCount,
            boundMediaStreamSourceCount: totalBoundMediaStreamSourceCount,
            boundMediaStreamSourceUnavailableReason,
            engineSourceCreationDeferredForExperiment: blockEngineSourceDeferredConfirmed,
            deferredPreservedStreamCount: blockDeferredPreservedStreamCount,
            activeLeaseConsumerCount: graphStateDuringBlock.activeLeaseConsumerCount,
            activeLeaseConsumerIds: graphStateDuringBlock.activeLeaseConsumerIds,
            graphStateBeforeRebuild: graphStateBeforeBlockRebuild,
            graphStateDuringBlock,
          };
          contextRecords.push(contextRecord);

          const trialRecords: ControlledProfileTrialRecord[] = (
            blockReport.measurement?.trials ?? []
          ).map((t) => {
            const uniqueTrialId = `${step.blockId}-T${t.trialIndex}-${trialSeqInRun++}`;
            const fracLag = t.fractionalLagSamples;
            const fracLagFixed6 = Number.isFinite(fracLag) ? fracLag.toFixed(6) : '0.000000';
            const trialApi = t.apiSnapshot ?? null;
            const trialApiRecord = buildApiSnapshotRecord(
              'trial',
              trialApi ?? rawPreApi,
              {
                trialIndex: t.trialIndex,
                fallbackSampleRate: blockReport.sampleRate,
                fallbackContextState: String(blockReport.contextState),
              }
            );
            return {
              trialId: t.trialId ?? uniqueTrialId,
              cycleIndex: step.cycleIndex,
              blockId: step.blockId,
              trialIndex: t.trialIndex,
              timestampIso: t.measuredAtIso ?? blockReport.measuredAtIso,
              audioContextLogicalId: activeCtxId,
              streamId: boundSession?.streamId ?? blockReport.inputStreamInfo.streamId,
              requestedProfile: step.targetProfile,
              latencyHintPassedToConstructor: ctorHint,
              appliedLatencyHint: reinitNow.appliedLatencyHint,
              usedConstructorFallbackWithoutOptions: usedCtorFallback,
              baseLatencyMs: trialApiRecord.baseLatencyMs,
              baseLatencyUnavailableReason: trialApiRecord.baseLatencyUnavailableReason,
              outputLatencyMs: trialApiRecord.outputLatencyMs,
              outputLatencySource: trialApiRecord.outputLatencySource,
              outputLatencyUnavailableReason: trialApiRecord.outputLatencyUnavailableReason,
              outputTimestamp: trialApiRecord.outputTimestamp,
              contextCurrentTimeSec: trialApiRecord.currentTimeSec,
              currentTimeMinusOutputTimestampContextTimeMs:
                trialApiRecord.currentTimeMinusOutputTimestampContextTimeMs,
              currentTimeMinusOutputTimestampNote:
                trialApiRecord.currentTimeMinusOutputTimestampNote,
              apiEstimateSnapshot: trialApiRecord,
              contextSampleRate: blockReport.sampleRate,
              trackSampleRate: liveTrackSampleRate,
              correlation: t.correlation,
              integerLagSamples: t.integerLagSamples,
              fractionalLagSamples: fracLag,
              fractionalLagSamplesFixed6: fracLagFixed6,
              peakPosition: {
                integerLagSamples: t.integerLagSamples,
                fractionalLagSamples: fracLag,
              },
              roundTripSamples: t.roundTripSamples,
              roundTripMs: t.roundTripMs,
              rawDetectedRoundTripMs: t.rawDetectedRoundTripMs ?? null,
              emitStartFrame: t.emitStartFrame ?? null,
              captureStartFrame: t.captureStartFrame ?? t.emitStartFrame ?? null,
              captureEndFrame: t.captureEndFrame ?? null,
              noiseStartFrame:
                t.noiseStartFrame ?? blockReport.measurement?.noiseStartFrame ?? null,
              noiseEndFrame:
                t.noiseEndFrame ?? blockReport.measurement?.noiseEndFrame ?? null,
              validSampleCount: t.validSampleCount ?? 0,
              discardedSamples: t.discardedSamples ?? 0,
              stabilizationDiscardedSamples:
                t.stabilizationDiscardedSamples ?? blockReport.stabilization.discardedSamples,
              ringBufferDiagnostics: t.ringBufferDiagnostics ?? null,
              noiseFloorRms:
                t.noiseFloorRms ?? blockReport.measurement?.noiseFloorRms ?? null,
              noiseFloorPeak:
                t.noiseFloorPeak ?? blockReport.measurement?.noiseFloorPeak ?? null,
              preTrialNoiseRms: t.preTrialNoiseRms ?? null,
              preTrialNoisePeak: t.preTrialNoisePeak ?? null,
              preTrialNoiseSampleCount: t.preTrialNoiseSampleCount ?? null,
              preTrialNoiseStartFrame: t.preTrialNoiseStartFrame ?? null,
              preTrialNoiseEndFrame: t.preTrialNoiseEndFrame ?? null,
              signalActiveRms: t.signalActiveRms ?? null,
              snrDb: t.snrDb ?? null,
              activeSnrDb: t.activeSnrDb ?? null,
              capturePeak: t.capturePeak,
              captureTruePeak: t.captureTruePeak ?? t.capturePeak,
              captureMin: t.captureMin ?? null,
              captureMax: t.captureMax ?? null,
              captureRms: t.captureRms,
              secondaryPeakCorrelation: t.secondaryPeakCorrelation,
              peakToSecondaryMargin: t.peakToSecondaryMargin,
              chirpReferenceState: t.chirpReferenceState ?? null,
              generatedSignalState: t.generatedSignalState ?? null,
              failedGates: t.gateEvaluation?.failedGates ?? [],
              gateEvaluation: t.gateEvaluation ?? null,
              waveformSummary: t.waveformSummary ?? null,
              valid: t.valid,
              invalidReason: t.invalidReason,
              invalidDetail: t.invalidDetail,
            };
          });

          allTrials.push(...trialRecords);

          const validTrialRecords = trialRecords.filter(
            (t) => t.valid && Number.isFinite(t.roundTripMs)
          );
          const validTrialValues = validTrialRecords.map((t) => t.roundTripMs);
          const blockStats = computeStatsFromValues(validTrialValues);
          const distinctSubSampleInBlock = new Set(validTrialValues.map((v) => v.toFixed(6))).size;
          const distinctIntegerLagsInBlock = new Set(
            validTrialRecords.map((t) => t.integerLagSamples)
          ).size;

          const blockRecord: ControlledProfileBlockRecord = {
            blockId: step.blockId,
            cycleIndex: step.cycleIndex,
            orderInCycle: step.orderInCycle,
            cycleOrderLabel: step.cycleOrderLabel,
            isReturnReproducibilityCheck: step.isReturnReproducibilityCheck,
            profile: step.targetProfile,
            expectedLatencyHint: expectedHint,
            constructorLatencyHintVerified: ctorHintVerified,
            latencyHintPassedToConstructor: ctorHint,
            appliedLatencyHint: reinitNow.appliedLatencyHint,
            usedConstructorFallbackWithoutOptions: usedCtorFallback,
            rebuiltBeforeBlock: step.requiresRebuild,
            previousAudioContextLogicalId: prevCtxIdForBlock,
            audioContextLogicalId: activeCtxId,
            audioContextState: blockReport.contextState,
            audioBackend: blockReport.audioBackend,
            streamId: boundSession.streamId,
            streamPreservedAcrossRebuild: streamPreserved,
            trackReadyState: rawTrack?.readyState ?? blockReport.inputStreamInfo.trackReadyState,
            contextSampleRate: blockReport.sampleRate,
            trackSampleRate: liveTrackSampleRate,
            baseLatencyMs: preStabilizationApiEstimate.baseLatencyMs,
            baseLatencyUnavailableReason: preStabilizationApiEstimate.baseLatencyUnavailableReason,
            outputLatencyMs: preStabilizationApiEstimate.outputLatencyMs,
            outputLatencySource: preStabilizationApiEstimate.outputLatencySource,
            outputLatencyUnavailableReason: preStabilizationApiEstimate.outputLatencyUnavailableReason,
            preStabilizationApiEstimate,
            postStabilizationApiEstimate,
            preBlockWait,
            contextTiming: contextRecord,
            stabilizationRequestedMs: blockReport.stabilization.requestedMs,
            stabilizationDiscardedSamples: blockReport.stabilization.discardedSamples,
            stabilizationConfirmed: blockReport.stabilization.confirmed,
            blockNoiseFloorRms: blockReport.measurement?.noiseFloorRms ?? null,
            blockNoiseFloorPeak: blockReport.measurement?.noiseFloorPeak ?? null,
            noiseStartFrame: blockReport.measurement?.noiseStartFrame ?? null,
            noiseEndFrame: blockReport.measurement?.noiseEndFrame ?? null,
            activeExternalPassthroughChannels: activeExtChs,
            validTrialCount: validTrialValues.length,
            requestedTrialCount: trialsPerBlock,
            meanRtlMs: blockStats.mean,
            medianRtlMs: blockStats.median,
            minRtlMs: blockStats.min,
            maxRtlMs: blockStats.max,
            stdDevRtlMs: blockStats.stdDev,
            rangeRtlMs: blockStats.range,
            stdDevRtlMsFixed6:
              blockStats.stdDev !== null ? blockStats.stdDev.toFixed(6) : null,
            rangeRtlMsFixed6:
              blockStats.range !== null ? blockStats.range.toFixed(6) : null,
            distinctSubSampleValuesCount: distinctSubSampleInBlock,
            distinctIntegerLagCount: distinctIntegerLagsInBlock,
            trials: trialRecords,
            warnings: [...blockReport.warnings],
            error: blockReport.error,
          };

          blocks.push(blockRecord);
          for (const bw of blockReport.warnings) pushWarning(bw);
          if (blockReport.error) {
            pushWarning(`${step.blockId}: ${blockReport.error}`);
          }

          if (
            !isAnyAaMode &&
            bIdx + 1 < schedule.length &&
            interBlockPauseMs > 0
          ) {
            await this.sleepCancellable(interBlockPauseMs);
          }
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err ?? 'Error en Prueba G.');
      if (!this.aborted) {
        pushError(msg);
      }
    } finally {
      // ============================================================
      // 4. GUARANTEED RESTORATION & INTEGRITY CHECK (ALWAYS RUNS)
      // ============================================================
      this.activeTester = null;
      this.activeSleepReject = null;

      if (boundSession && !boundSession.isReleased()) {
        boundSession.release();
      }
      tester?.dispose();
      tester = null;

      activePhase = 'restoring';
      try {
        emitProgress({
          phase: 'restoring',
          phaseLabel: isIsolatedAaMode
            ? `Restaurando grafo completo de AudioEngine y perfil inicial (${initialProfile.toUpperCase()})`
            : `Restaurando perfil inicial (${initialProfile.toUpperCase()}) y verificando integridad`,
        });
      } catch {
        // ignore progress listener errors during cleanup
      }

      const preRestoreReinit = controller.getControlledReinitStatus();
      const expectedInitialHint =
        resolvePerformanceProfile(initialProfile).audioContextLatencyHint;
      const engineSourceStillDeferred = Boolean(
        deferredEngineSourceDuringRun ||
          preRestoreReinit.engineSourceCreationDeferredForExperiment ||
          (preRestoreReinit.deferredPreservedStreamCount ?? 0) > 0
      );
      const needsRestoreRebuild =
        typeof controller.reconstructAudioContextControlled === 'function' &&
        (engineSourceStillDeferred ||
          controller.getPerformanceProfile() !== initialProfile ||
          preRestoreReinit.appliedLatencyHint !== expectedInitialHint ||
          preRestoreReinit.requiresControlledReinit);

      if (needsRestoreRebuild) {
        try {
          const safetyNow = controller.checkSafety();
          if (safetyNow.transportState === 'STOP' && !safetyNow.recordingActive) {
            const restoreRes = await controller.reconstructAudioContextControlled!({
              reason: 'profile-latency-hint',
              targetProfile: initialProfile,
              deferEngineMediaStreamSourceCreation: false,
            });
            totalRebuildsExecuted += restoreRes.rebuilt ? 1 : 0;
          } else {
            await controller.setPerformanceProfile(initialProfile);
          }
        } catch (restoreErr) {
          pushError(
            `Error restaurando perfil inicial (${initialProfile}): ${restoreErr instanceof Error ? restoreErr.message : String(restoreErr)}`
          );
        }
      } else if (controller.getPerformanceProfile() !== initialProfile) {
        try {
          await controller.setPerformanceProfile(initialProfile);
        } catch {
          // ignore
        }
      }

      this.active = false;
    }

    // Integrity check
    activePhase = 'integrity-check';
    const finalCtx = await controller.getMainAudioContext();
    const finalCtxId = getLogicalAudioContextId(finalCtx);
    const finalCtxState: AudioContextState | 'uninitialized' =
      (finalCtx?.state as AudioContextState | undefined) ?? 'uninitialized';
    const finalDiag = controller.getDiagnostics();
    const finalSafety = controller.checkSafety();
    const finalReinit = controller.getControlledReinitStatus();
    const finalProfile = controller.getPerformanceProfile();
    const sharedMgr = controller.getSharedMediaStreamManager?.();
    const managedStreams = sharedMgr?.listManagedStreams() ?? [];
    const testerConsumersRemaining = managedStreams.reduce((sum, entry) => {
      let c = 0;
      for (const cid of entry.consumers.keys()) {
        if (cid.includes('loopback-tester')) c += 1;
      }
      return sum + c;
    }, 0);
    const afterStreamIds = controller.getEngineOpenStreamIds?.()
      ? [...controller.getEngineOpenStreamIds()]
      : [];
    const unexpectedStreamsCount = Math.max(
      0,
      afterStreamIds.filter((id) => !baselineEngineStreamIds.includes(id)).length +
        managedStreams.filter((m) => m.ownerRole === 'loopback-tester').length
    );

    const trackedSharedEntry = initialStreamId
      ? managedStreams.find((m) => m.streamId === initialStreamId)
      : undefined;
    const sharedStreamLive = trackedSharedEntry
      ? isMediaStreamLive(trackedSharedEntry.stream)
      : initialStreamId !== null
        ? afterStreamIds.includes(initialStreamId)
        : managedStreams.some((m) => m.ownerRole === 'audio-engine' && isMediaStreamLive(m.stream));

    const initialProfileRestored = finalProfile === initialProfile;
    const noPendingRebuilds =
      !finalReinit.requiresControlledReinit &&
      !finalDiag.audioEngine.latencyBreakdown.latencyHintRebuildPending;
    const sampleRatePreserved =
      Math.abs((finalCtx?.sampleRate ?? finalDiag.audioEngine.deviceSampleRate) - initialSampleRate) <= 1;
    const temporaryNodesDisconnected = boundSession ? boundSession.isReleased() : true;

    const finalEngineSourceDeferred = Boolean(
      finalReinit.engineSourceCreationDeferredForExperiment ??
        finalReinit.lastContextLifecycle?.engineSourceCreationDeferredForExperiment ??
        false
    );
    const finalDeferredPreservedCount =
      finalReinit.deferredPreservedStreamCount ??
      finalReinit.lastContextLifecycle?.deferredPreservedStreamCount ??
      0;
    const finalEngineBoundSourceCount =
      finalReinit.lastContextLifecycle &&
      typeof finalReinit.lastContextLifecycle.boundMediaStreamSourceCount === 'number'
        ? finalReinit.lastContextLifecycle.boundMediaStreamSourceCount
        : null;
    const expectedEngineSourcesAfterRestore =
      (graphStateBeforeExperiment?.engineBoundMediaStreamSourceCount ?? 0) > 0 ||
      (initialStreamId !== null && baselineEngineStreamIds.includes(initialStreamId));
    const engineGraphRestoredVerified =
      !finalEngineSourceDeferred &&
      finalDeferredPreservedCount === 0 &&
      (!expectedEngineSourcesAfterRestore ||
        finalEngineBoundSourceCount === null ||
        finalEngineBoundSourceCount >= 1) &&
      Boolean(finalCtx && finalCtxState === 'running');
    const engineGraphRestorationDetail = engineGraphRestoredVerified
      ? `Grafo de AudioEngine restaurado íntegramente en ${finalCtxId} (deferred=${String(finalEngineSourceDeferred)}, deferredStreams=${finalDeferredPreservedCount}, engineSources=${String(finalEngineBoundSourceCount)}, estado="${finalCtxState}").`
      : `Fallo en restauración de grafo de AudioEngine: deferred=${String(finalEngineSourceDeferred)}, deferredStreams=${finalDeferredPreservedCount}, engineSources=${String(finalEngineBoundSourceCount)}, estado="${finalCtxState}".`;

    const graphStateAfterRestoration: EngineGraphStateSnapshot | null = isIsolatedAaMode
      ? {
          stage: 'after-restoration',
          blockId: null,
          audioContextLogicalId: finalCtxId,
          audioContextState: finalCtxState,
          audioBackend: finalDiag.audioEngine.backend,
          engineBoundMediaStreamSourceCount: finalEngineBoundSourceCount,
          testerBoundMediaStreamSourceCount: testerConsumersRemaining,
          totalBoundMediaStreamSourceCount:
            finalEngineBoundSourceCount !== null
              ? finalEngineBoundSourceCount + testerConsumersRemaining
              : null,
          engineSourceCreationDeferredForExperiment: finalEngineSourceDeferred,
          deferredPreservedStreamCount: finalDeferredPreservedCount,
          sharedStreamId: initialStreamId,
          sharedStreamLive,
          activeLeaseConsumerCount: trackedSharedEntry ? trackedSharedEntry.consumers.size : null,
          activeLeaseConsumerIds: trackedSharedEntry
            ? Array.from(trackedSharedEntry.consumers.keys())
            : [],
          engineNodeRoles: (finalReinit.lastContextLifecycle?.engineCaptureNodesAudit ?? []).map(
            (n) => `${n.role}:${n.logicalNodeId}`
          ),
        }
      : null;

    const integrityChecks = [
      {
        id: 'ctx-running',
        label: 'AudioContext principal running',
        passed: Boolean(finalCtx && finalCtxState === 'running'),
        detail: `${finalCtxId} estado="${finalCtxState}"`,
      },
      {
        id: 'stream-live',
        label: 'MediaStream compartido live',
        passed: initialStreamId ? sharedStreamLive : true,
        detail: initialStreamId
          ? `Stream ${initialStreamId} live=${String(sharedStreamLive)}`
          : 'Sin stream compartido abierto en esta corrida.',
      },
      {
        id: 'no-extra-streams',
        label: 'Cero streams inesperados',
        passed: unexpectedStreamsCount === 0,
        detail: `Streams extra/huérfanos detectados=${unexpectedStreamsCount}`,
      },
      {
        id: 'zero-tester-consumers',
        label: 'Cero consumidores residuales del tester',
        passed: testerConsumersRemaining === 0,
        detail: `Consumidores tester restantes=${testerConsumersRemaining}`,
      },
      {
        id: 'nodes-disconnected',
        label: 'Nodos temporales desconectados',
        passed: temporaryNodesDisconnected,
        detail: temporaryNodesDisconnected
          ? 'Sesión de nodos temporales liberada.'
          : 'Nodos temporales no confirmaron liberación.',
      },
      {
        id: 'safety-state',
        label: 'Transporte STOP / MON OFF / AUX OFF',
        passed:
          finalSafety.transportState === 'STOP' &&
          finalSafety.activeMonitorChannels.length === 0 &&
          !finalSafety.auxLoopbackActive,
        detail: `Transporte=${finalSafety.transportState}, MON activos=${finalSafety.activeMonitorChannels.length}, AUX=${String(finalSafety.auxLoopbackActive)}`,
      },
      {
        id: 'sample-rate-preserved',
        label: 'Sample rate conservado',
        passed: sampleRatePreserved,
        detail: `Inicial ${initialSampleRate} Hz → Final ${finalCtx?.sampleRate ?? finalDiag.audioEngine.deviceSampleRate} Hz`,
      },
      {
        id: 'profile-restored',
        label: 'Perfil inicial restaurado y sin rebuild pendiente',
        passed: initialProfileRestored && noPendingRebuilds,
        detail: `Inicial=${initialProfile} → Final=${finalProfile} (hint=${finalReinit.appliedLatencyHint ?? 'null'}, pending=${String(!noPendingRebuilds)})`,
      },
      ...(isIsolatedAaMode
        ? [
            {
              id: 'engine-graph-restored',
              label: 'Grafo completo de AudioEngine restaurado',
              passed: engineGraphRestoredVerified,
              detail: engineGraphRestorationDetail,
            },
          ]
        : []),
    ];

    const integrity: ControlledComparisonIntegrityResult = {
      passed: integrityChecks.every((c) => c.passed),
      initialProfileRestored,
      finalProfile,
      finalAudioContextLogicalId: finalCtxId,
      finalAudioContextState: finalCtxState,
      sharedStreamLive,
      sharedStreamId: initialStreamId,
      unexpectedStreamsCount,
      testerConsumersRemaining,
      temporaryNodesDisconnected,
      transportStop: finalSafety.transportState === 'STOP',
      monitorsOff: finalSafety.activeMonitorChannels.length === 0,
      auxLoopbackOff: !finalSafety.auxLoopbackActive,
      sampleRatePreserved,
      noPendingRebuilds,
      ...(isIsolatedAaMode ? { engineGraphRestored: engineGraphRestoredVerified } : {}),
      checks: integrityChecks,
    };

    // Build per-cycle comparative pairings (only in profile-comparison mode)
    const cycles: CycleComparisonRecord[] = [];
    if (experimentMode === 'profile-comparison') {
      for (let c = 1; c <= cycleCount; c++) {
        const cBlocks = blocks.filter((b) => b.cycleIndex === c);
        const bMain = cBlocks.find((b) => b.profile === 'balanced' && !b.isReturnReproducibilityCheck);
        const lMain = cBlocks.find((b) => b.profile === 'low-latency');
        const bReturn = cBlocks.find((b) => b.profile === 'balanced' && b.isReturnReproducibilityCheck);
        if (!bMain && !lMain) continue;

        const bMean = bMain?.meanRtlMs ?? null;
        const lMean = lMain?.meanRtlMs ?? null;
        const diffMs = bMean !== null && lMean !== null ? lMean - bMean : null;
        const percentDiff =
          diffMs !== null && bMean !== null && bMean > 0 ? (diffMs / bMean) * 100 : null;
        const returnReproducibilityDiffMs =
          bReturn?.meanRtlMs !== null &&
          bReturn?.meanRtlMs !== undefined &&
          bMean !== null
            ? bReturn.meanRtlMs - bMean
            : null;
        const rawOrder = bMain?.cycleOrderLabel ?? lMain?.cycleOrderLabel ?? 'B → L';
        const orderLabel: 'B → L' | 'L → B' = rawOrder === 'L → B' ? 'L → B' : 'B → L';

        cycles.push({
          cycleIndex: c,
          orderLabel,
          balancedBlockId: bMain?.blockId ?? `C${c}-B`,
          lowLatencyBlockId: lMain?.blockId ?? `C${c}-L`,
          returnBalancedBlockId: bReturn?.blockId ?? null,
          balancedMeanMs: bMean,
          lowLatencyMeanMs: lMean,
          returnBalancedMeanMs: bReturn?.meanRtlMs ?? null,
          diffMs,
          percentDiff,
          returnReproducibilityDiffMs,
        });
      }
    }

    const balancedStats = summarizeProfileAggregate('balanced', blocks);
    const lowLatencyStats = summarizeProfileAggregate('low-latency', blocks);
    const varianceDecomposition = buildVarianceDecomposition({
      experimentMode,
      sampleRateHz: initialSampleRate,
      blocks,
      cycles,
      balancedStats,
      lowLatencyStats,
      aaBaselineReport: options.aaBaselineReport ?? null,
    });

    const lastCalAttempt =
      calibrationAttempts.length > 0
        ? calibrationAttempts[calibrationAttempts.length - 1]
        : null;
    const bestCalAttempt =
      calibrationAttempts.find((a) => a.valid) ?? lastCalAttempt;

    const routingWarnings: string[] = [];
    if (selectedOutId === 'default' || !calOutputSinkApplied) {
      routingWarnings.push(
        `La salida de audio usa "${selectedOutLabel}" (sink="${calEffectiveSinkId}", outputSinkApplied=${String(calOutputSinkApplied)}); si AudioBox GO no es el dispositivo predeterminado del SO, la señal no llegará al loopback.`
      );
    }
    if (!calSharedStreamMatchesInput) {
      routingWarnings.push(
        `El stream compartido no pudo emparejarse estrictamente con "${selectedIn.label}" (deviceId=${selectedIn.deviceId}).`
      );
    }
    if (!calHadInputSignalBus && calibrationAttempts.length > 0) {
      routingWarnings.push('El procesador de captura reportó ausencia de bus de entrada activo.');
    }

    const routingVerification: CalibrationRoutingVerification = {
      generatorOutputChannel: outputChannelIndex + 1,
      generatorOutputLabel:
        outputChannelIndex === 0 ? 'Main Out 1/L (ch 1)' : `Salida física ch ${outputChannelIndex + 1}`,
      outputDeviceId: selectedOutId,
      outputDeviceLabel: selectedOutLabel,
      effectiveSinkId: calEffectiveSinkId,
      outputSinkApplied: calOutputSinkApplied,
      usingDefaultSystemOutput: selectedOutId === 'default' || !calOutputSinkApplied,
      captureInputChannel: inputChannelIndex + 1,
      captureInputLabel:
        inputChannelIndex === 0 ? 'Entrada 1 Mic/Line (ch 1)' : `Entrada ch ${inputChannelIndex + 1}`,
      inputDeviceId: selectedIn.deviceId,
      inputDeviceLabel: selectedIn.label,
      sharedStreamId: initialStreamId,
      sharedStreamMatchesSelectedInput: calSharedStreamMatchesInput,
      inputChannelCount: calInputChannelCount,
      hadInputSignalBus: calHadInputSignalBus,
      trackSampleRate: calTrackSampleRate,
      contextSampleRate: initialSampleRate,
      digitalVsAnalogNote:
        'La ganancia del generador (0.06–0.50) controla solo el nivel digital enviado al DAC; el nivel analógico recibido depende además de la perilla Main Out, la perilla Mix y el preamplificador de la Entrada 1 en la AudioBox GO.',
      verified:
        calStatus === 'APROBADA' ||
        (calHadInputSignalBus && calSharedStreamMatchesInput && outputChannelIndex === 0),
      warnings: routingWarnings,
    };

    const calibrationDiagnostic: CalibrationDiagnosticReport = {
      status: calStatus,
      signalReceived: bestCalAttempt ? bestCalAttempt.peak >= 0.008 : false,
      signalRms: bestCalAttempt ? bestCalAttempt.signalRms : null,
      signalActiveRms: bestCalAttempt ? bestCalAttempt.signalActiveRms : null,
      noiseFloorRms: calNoiseFloorRms,
      noiseFloorPeak: calNoiseFloorPeak,
      peak: bestCalAttempt ? bestCalAttempt.peak : calNoiseFloorPeak,
      truePeak: bestCalAttempt ? bestCalAttempt.truePeak : calNoiseFloorPeak,
      minLevel: bestCalAttempt ? bestCalAttempt.minLevel : calNoiseFloorMin,
      maxLevel: bestCalAttempt ? bestCalAttempt.maxLevel : calNoiseFloorMax,
      snrDb: bestCalAttempt ? bestCalAttempt.snrDb : null,
      activeSnrDb: bestCalAttempt ? bestCalAttempt.activeSnrDb : null,
      requiredMinSnrDb: bestCalAttempt?.requiredMinSnrDb ?? 6.0,
      requiredMinPeakVsNoise:
        calNoiseFloorPeak !== null && calNoiseFloorPeak > 0.002
          ? Number((calNoiseFloorPeak * 1.8).toFixed(4))
          : 0.008,
      requiredMinCorrelation: bestCalAttempt?.requiredMinCorrelation ?? 0.55,
      requestedGain: bestCalAttempt ? bestCalAttempt.requestedGain : null,
      appliedGain: calibratedGain ?? bestCalAttempt?.appliedGain ?? null,
      validSampleCount: bestCalAttempt?.validSampleCount ?? calNoiseSampleCount,
      discardedSamples: calStabilDiscardedSamples,
      actualCaptureSampleRate: bestCalAttempt?.captureSampleRate ?? calTrackSampleRate ?? initialSampleRate,
      inputChannelUsed: `ch ${inputChannelIndex + 1} (${selectedIn.label})`,
      generatedSignalState:
        bestCalAttempt?.generatedSignalState ??
        (calStatus === 'NO_EJECUTADA' ? 'not-emitted' : 'emitted-preflight-aborted'),
      physicalOutputState: `${selectedOutLabel} · Main Out ${outputChannelIndex + 1}/L · sink=${calEffectiveSinkId} (${calOutputSinkApplied ? 'aplicado' : 'predeterminado/no aplicado'})`,
      correlation: bestCalAttempt ? bestCalAttempt.correlation : null,
      clipped: calibrationAttempts.some((a) => a.clipped),
      rejectionReason: calRejectionReason ?? (errors[0] ?? null),
      suspectedCauseCategory: calSuspectedCause,
      suggestedSafeGain: calSuggestedSafeGain,
      actionableChecklist: calChecklist,
      routingVerification,
      attempts: calibrationAttempts,
    };

    const perBlockIsolationAudit = isIsolatedAaMode
      ? contextRecords.map((cr) => ({
          blockId: cr.blockId,
          audioContextLogicalId: cr.audioContextLogicalId,
          engineBoundMediaStreamSourceCount: cr.engineBoundMediaStreamSourceCount,
          testerBoundMediaStreamSourceCount: cr.testerBoundMediaStreamSourceCount,
          totalBoundMediaStreamSourceCount: cr.boundMediaStreamSourceCount,
          engineSourceDeferredConfirmed: Boolean(cr.engineSourceCreationDeferredForExperiment),
          deferredPreservedStreamCount: cr.deferredPreservedStreamCount ?? 0,
          sharedStreamId: cr.sharedStreamId,
          sharedStreamPreserved: cr.streamPreservedAcrossRebuild,
          activeLeaseConsumerCount: cr.activeLeaseConsumerCount ?? null,
          activeLeaseConsumerIds: cr.activeLeaseConsumerIds ?? [],
        }))
      : [];
    const engineSourceCreationOmittedInAllBlocks =
      isIsolatedAaMode &&
      perBlockIsolationAudit.length > 0 &&
      perBlockIsolationAudit.every(
        (a) =>
          a.engineSourceDeferredConfirmed &&
          a.engineBoundMediaStreamSourceCount === 0 &&
          a.testerBoundMediaStreamSourceCount === 1
      );

    const evalOutcome = evaluateVerdict({
      experimentMode,
      abortedByUser: this.aborted,
      limitationDetected,
      limitationReason,
      calibrationDiagnostic,
      blocks,
      cycles,
      balancedStats,
      lowLatencyStats,
      variance: varianceDecomposition,
      isolatedChecks: isIsolatedAaMode
        ? {
            engineSourceCreationOmittedInAllBlocks,
            engineGraphRestoredVerified,
            engineGraphRestorationDetail,
          }
        : null,
    });

    const isolatedExperimentAnalysis: AaIsolatedExperimentAnalysis | null = isIsolatedAaMode
      ? (() => {
          const validExpBlocks = blocks.filter(
            (b) => typeof b.meanRtlMs === 'number' && Number.isFinite(b.meanRtlMs)
          );
          const expStats: SeparatedConditionStats = {
            runId,
            experimentMode: 'aa-rebuild-control-isolated',
            verdict: evalOutcome.verdict,
            blockCount: blocks.length,
            completedBlocks: validExpBlocks.length,
            validCaptures: allTrials.filter((t) => t.valid).length,
            meanMs: varianceDecomposition.aaRebuildVariability.meanMs,
            medianMs: varianceDecomposition.aaRebuildVariability.medianMs,
            betweenRebuildRangeMs: varianceDecomposition.aaRebuildVariability.rangeMs,
            betweenRebuildStdDevMs: varianceDecomposition.aaRebuildVariability.stdDevMs,
            pooledWithinBlockStdDevMs:
              varianceDecomposition.withinCycleVariability.pooledWithinBlockStdDevMs,
            maxWithinBlockRangeMs:
              varianceDecomposition.withinCycleVariability.maxWithinBlockRangeMs,
            blockMeansMs: [...varianceDecomposition.aaRebuildVariability.blockMeansMs],
          };

          const baseReport =
            options.aaBaselineReport &&
            options.aaBaselineReport.experimentMode === 'aa-rebuild-control'
              ? options.aaBaselineReport
              : null;
          const ctrlStats: SeparatedConditionStats | null = baseReport
            ? {
                runId: baseReport.runId,
                experimentMode: 'aa-rebuild-control',
                verdict: baseReport.verdict,
                blockCount: baseReport.blocks.length,
                completedBlocks: baseReport.blocks.filter(
                  (b) => typeof b.meanRtlMs === 'number' && Number.isFinite(b.meanRtlMs)
                ).length,
                validCaptures: baseReport.trials.filter((t) => t.valid).length,
                meanMs: baseReport.varianceDecomposition.aaRebuildVariability.meanMs,
                medianMs: baseReport.varianceDecomposition.aaRebuildVariability.medianMs,
                betweenRebuildRangeMs:
                  baseReport.varianceDecomposition.aaRebuildVariability.rangeMs,
                betweenRebuildStdDevMs:
                  baseReport.varianceDecomposition.aaRebuildVariability.stdDevMs,
                pooledWithinBlockStdDevMs:
                  baseReport.varianceDecomposition.withinCycleVariability.pooledWithinBlockStdDevMs,
                maxWithinBlockRangeMs:
                  baseReport.varianceDecomposition.withinCycleVariability.maxWithinBlockRangeMs,
                blockMeansMs: [
                  ...baseReport.varianceDecomposition.aaRebuildVariability.blockMeansMs,
                ],
              }
            : null;

          const rangeDelta =
            ctrlStats &&
            ctrlStats.betweenRebuildRangeMs !== null &&
            expStats.betweenRebuildRangeMs !== null
              ? expStats.betweenRebuildRangeMs - ctrlStats.betweenRebuildRangeMs
              : null;
          const stdDelta =
            ctrlStats &&
            ctrlStats.betweenRebuildStdDevMs !== null &&
            expStats.betweenRebuildStdDevMs !== null
              ? expStats.betweenRebuildStdDevMs - ctrlStats.betweenRebuildStdDevMs
              : null;
          const meanDelta =
            ctrlStats && ctrlStats.meanMs !== null && expStats.meanMs !== null
              ? expStats.meanMs - ctrlStats.meanMs
              : null;

          const interpretationNote = ctrlStats
            ? `Estadísticas estrictamente separadas (nunca mezcladas): Control A/A (${ctrlStats.runId}) rango=${ctrlStats.betweenRebuildRangeMs !== null ? `${ctrlStats.betweenRebuildRangeMs.toFixed(6)} ms` : 'N/D'} vs Experimental A/A (${expStats.runId}) rango=${expStats.betweenRebuildRangeMs !== null ? `${expStats.betweenRebuildRangeMs.toFixed(6)} ms` : 'N/D'} (Δ rango exp - ctrl = ${rangeDelta !== null ? `${rangeDelta >= 0 ? '+' : ''}${rangeDelta.toFixed(6)} ms` : 'N/D'}). Una única corrida observacional no prueba causalidad definitiva por sí sola; se requiere replicación física controlada.`
            : 'No se adjuntó una corrida previa de Control A/A en esta sesión. Ejecutá Control A/A (BALANCED ×3) y Control A/A Experimental para comparar ambas condiciones por separado sin mezclar capturas.';

          return {
            conditionLabel:
              'Condición Experimental — Control A/A omitiendo exclusivamente la creación del MediaStreamAudioSourceNode de AudioEngine',
            variableIsolated:
              'Creación de ctx.createMediaStreamSource() dentro de AudioEngine.rebindPreservedStreamsToContext() durante reconstrucciones BALANCED',
            isolationMechanism:
              'Opción diagnóstica deferEngineMediaStreamSourceCreation=true (exclusiva de Control A/A Experimental): mantiene los MediaStreams y SharedStreamLeases en preservedStreamsForContextRecovery sin invocar createMediaStreamSource() en AudioEngine, preservando AudioWorklet/resume/setSinkId idénticos y restaurando el grafo completo al finalizar.',
            engineSourceCreationOmittedInAllBlocks,
            perBlockIsolationAudit,
            graphStateBeforeExperiment,
            graphStatesDuringExperiment,
            graphStateAfterRestoration,
            engineGraphRestoredVerified,
            engineGraphRestorationDetail,
            controlVsExperimentalComparison: {
              available: Boolean(ctrlStats),
              statsStrictlySeparated: true,
              controlStats: ctrlStats,
              experimentalStats: expStats,
              betweenRebuildRangeDeltaMs: rangeDelta,
              betweenRebuildStdDevDeltaMs: stdDelta,
              meanRtlDeltaMs: meanDelta,
              interpretationNote,
            },
          };
        })()
      : null;

    // Audit capture independence (Requirement 3)
    const distinctIds = new Set(allTrials.map((t) => t.trialId));
    let monotonicFrames = true;
    const lastFrameByCtx = new Map<string, number>();
    for (const t of allTrials) {
      if (t.emitStartFrame !== null) {
        const prev = lastFrameByCtx.get(t.audioContextLogicalId);
        if (prev !== undefined && t.emitStartFrame <= prev) {
          monotonicFrames = false;
          break;
        }
        lastFrameByCtx.set(t.audioContextLogicalId, t.emitStartFrame);
      }
    }
    const validRtls = allTrials.filter((t) => t.valid).map((t) => t.roundTripMs);
    const distinctFullFloats = new Set(validRtls.map((v) => v.toFixed(6)));
    const identicalRoundTripMsAcrossTrials =
      validRtls.length >= 2 && distinctFullFloats.size === 1;

    const distinctAudioContextIds = Array.from(
      new Set([
        initialCtxLogicalId,
        ...blocks.map((b) => b.audioContextLogicalId),
        finalCtxId,
      ])
    );
    const distinctStreamIds = Array.from(
      new Set(
        blocks
          .map((b) => b.streamId)
          .filter((s): s is string => typeof s === 'string' && s.length > 0)
      )
    );

    const distinctSubSampleValuesPerBlock = blocks.map((b) => ({
      blockId: b.blockId,
      audioContextLogicalId: b.audioContextLogicalId,
      validTrialCount: b.validTrialCount,
      distinctSubSampleValuesCount:
        typeof b.distinctSubSampleValuesCount === 'number'
          ? b.distinctSubSampleValuesCount
          : new Set(
              b.trials.filter((t) => t.valid && Number.isFinite(t.roundTripMs)).map((t) => t.roundTripMs.toFixed(6))
            ).size,
    }));
    const independentStatisticalUnitsCount = new Set(
      blocks.filter((b) => b.validTrialCount > 0).map((b) => b.audioContextLogicalId)
    ).size;

    const captureIndependenceAudit = {
      allTrialIdsUnique: distinctIds.size === allTrials.length,
      totalRecordedTrials: allTrials.length,
      distinctTrialIds: distinctIds.size,
      monotonicallyIncreasingFramesPerContext: monotonicFrames,
      identicalRoundTripMsAcrossTrials,
      distinctSubSampleValuesAcrossRun: distinctFullFloats.size,
      distinctSubSampleValuesPerBlock,
      totalCapturesCount: validRtls.length,
      independentStatisticalUnitsCount,
      statisticalUnitNote: `${validRtls.length} capturas válidas agrupadas en ${independentStatisticalUnitsCount} unidad(es) estadística(s) independiente(s) (AudioContext reconstruidos). Las tomas dentro de un mismo bloque son mediciones repetidas anidadas sobre el mismo contexto, NO reconstrucciones independientes.`,
      explanation: identicalRoundTripMsAcrossTrials
        ? `Todas las ${validRtls.length} tomas válidas registraron ${validRtls[0]?.toFixed(6)} ms con frames de emisión estrictamente crecientes (${monotonicFrames ? 'verificado' : 'no verificado'}). En hardware USB/WASAPI sin deriva entre bloques, el retardo entero del ring buffer permanece bloqueado a la fase del reloj.`
        : `Se observaron ${distinctFullFloats.size} valores sub-muestra distintos (a 6 decimales) en el conjunto de ${validRtls.length} capturas válidas distribuidas en ${independentStatisticalUnitsCount} AudioContext(s) independiente(s) (${distinctSubSampleValuesPerBlock.map((b) => `${b.blockId}=${b.distinctSubSampleValuesCount}`).join(', ')}), cada una en un startFrame independiente (${monotonicFrames ? 'estrictamente creciente por AudioContext' : 'revisar frames'}).`,
    };

    const completedPhase: ControlledComparisonPhaseId = this.aborted
      ? 'aborted'
      : limitationDetected || evalOutcome.verdict === 'EXPERIMENTAL_LIMITACION'
        ? 'limitation'
        : errors.length > 0 &&
            (evalOutcome.verdict === 'INVÁLIDO' || evalOutcome.verdict === 'EXPERIMENTAL_INVALIDO')
          ? 'failed'
          : 'completed';
    activePhase = completedPhase;
    emitProgress({
      phase: completedPhase,
      phaseLabel: evalOutcome.headline,
    });

    return {
      runId,
      experimentMode,
      title: isIsolatedAaMode
        ? 'CONTROL A/A EXPERIMENTAL — AISLAMIENTO SIN MediaStreamAudioSourceNode DE AudioEngine (BALANCED ×3)'
        : experimentMode === 'aa-rebuild-control'
          ? 'CONTROL A/A — VARIABILIDAD DE RECONSTRUCCIONES SIN CAMBIO DE PERFIL (BALANCED → BALANCED → BALANCED)'
          : 'G. COMPARACIÓN FÍSICA CONTROLADA DE PERFILES (BALANCED vs LOW LATENCY)',
      startedAtIso,
      completedAtIso: new Date().toISOString(),
      durationMs: Math.max(0, Date.now() - startedMs),
      verdict: evalOutcome.verdict,
      conclusionHeadline: evalOutcome.headline,
      conclusionDetail: evalOutcome.detail,
      limitationDetected,
      limitationReason,
      abortedByUser: this.aborted,
      abortReason: this.aborted ? this.abortReason : null,
      hardwareContext: {
        inputDeviceId: selectedIn.deviceId,
        inputDeviceLabel: selectedIn.label,
        outputDeviceId: selectedOutId,
        outputDeviceLabel: selectedOutLabel,
        audioBoxDetected: audioBoxAvailable,
        initialProfile,
        restoredProfile: finalProfile,
        initialAudioContextLogicalId: initialCtxLogicalId,
        sampleRateHz: initialSampleRate,
        audioBackend: initialBackend,
        sharedStreamId: initialStreamId,
        streamAcquisitionMode: acquisitionMode,
        calibratedGain,
        totalRebuildsExecuted,
        distinctAudioContextIds,
        distinctStreamIds,
        sharedStreamPreservedAcrossAllRebuilds:
          distinctStreamIds.length <= 1 && (!limitationDetected || sharedStreamLive),
        extraStreamsOpenedDuringTest: unexpectedStreamsCount,
      },
      calibrationDiagnostic,
      contextRecords,
      blocks,
      trials: allTrials,
      profileStats: {
        balanced: balancedStats,
        lowLatency: lowLatencyStats,
      },
      cycles,
      aaControlAnalysis: evalOutcome.aaSummary,
      ...(isIsolatedAaMode ? { isolatedExperimentAnalysis } : {}),
      varianceDecomposition,
      captureIndependenceAudit,
      integrity,
      warnings,
      errors,
    };
  }
}

function buildCalibrationChecklist(
  cause: CalibrationSuspectedCause,
  ctx: {
    inputChannelIndex: number;
    outputChannelIndex: number;
    selectedInLabel: string;
    selectedOutLabel: string;
    lastAttempt: CalibrationAttemptRecord | null;
  }
): string[] {
  const chIn = ctx.inputChannelIndex + 1;
  const chOut = ctx.outputChannelIndex + 1;
  switch (cause) {
    case 'weak-signal-needs-safe-gain':
      return [
        `El impulso de prueba llegó correlacionado (r=${ctx.lastAttempt?.correlation.toFixed(3) ?? 'N/D'}), pero con amplitud baja (pico=${ctx.lastAttempt?.peak.toFixed(4) ?? 'N/D'}).`,
        `Subí moderadamente la perilla Main Out o la ganancia de Entrada ${chIn} en la AudioBox GO (sin encender LED rojo de clip).`,
        'Mantené la perilla Mixer en Playback y MON en OFF.',
      ];
    case 'output-sink-default':
      return [
        `Verificá que la salida seleccionada en Windows / navegador sea "Speakers (PreSonus AudioBox GO)" (actual: ${ctx.selectedOutLabel}).`,
        `Confirmá que el cable TRS/TS esté conectado desde Main Out ${chOut}/L hacia Entrada ${chIn} Mic/Line.`,
      ];
    case 'excessive-background-noise':
      return [
        `El piso de ruido (${ctx.lastAttempt?.noiseFloorRms.toFixed(4) ?? 'N/D'}) impide superar el umbral SNR mínimo (${ctx.lastAttempt?.requiredMinSnrDb.toFixed(1) ?? '6.0'} dB).`,
        'Girando la perilla Mixer hacia Playback evitás ruido/bucle del micrófono de sala; mantené la ganancia de entrada moderada (9–11 hs).',
      ];
    case 'input-clipping':
      return [
        'Se detectó saturación (>= 0.985) en la captura incluso al nivel mínimo del generador.',
        `Bajá la ganancia de Entrada ${chIn} y/o la perilla Main Out en la AudioBox GO.`,
      ];
    case 'feedback-or-mix-knob':
      return [
        'Se detectaron múltiples picos de correlación (posible bucle directo o tono periódico).',
        'Confirmá MON OFF, AUX loopback desactivado y perilla Mixer en Playback.',
      ];
    case 'precondition-or-stream':
      return [
        'Confirmá AudioContext en estado running, transporte en STOP y stream compartido vivo en AudioEngine.',
      ];
    case 'no-return-or-routing':
    default:
      return [
        `Verificá el cable físico TRS/TS entre Main Out ${chOut}/L y Entrada ${chIn} de "${ctx.selectedInLabel}".`,
        `Confirmá que la perilla Main Out no esté al mínimo, la ganancia de Entrada ${chIn} esté abierta (~10–12 hs) y salida en "${ctx.selectedOutLabel}".`,
        'Verificá botón 48V apagado y perilla Mixer en Playback.',
      ];
  }
}

export function formatControlledProfileComparisonSummary(
  report: ControlledProfileComparisonReport
): string {
  const b = report.profileStats.balanced;
  const l = report.profileStats.lowLatency;
  const diff = report.varianceDecomposition.betweenProfileDifference;
  const wv = report.varianceDecomposition.withinCycleVariability;
  const rv = report.varianceDecomposition.betweenRebuildVariability;
  const aaV = report.varianceDecomposition.aaRebuildVariability;
  const outInfo = report.varianceDecomposition.outliers;
  const resInfo = report.varianceDecomposition.instrumentResolution;
  const cd = report.calibrationDiagnostic;

  const fmt = (v: number | null | undefined, digits = 2) =>
    typeof v === 'number' && Number.isFinite(v) ? `${v.toFixed(digits)} ms` : 'N/D';
  const fmtNum = (v: number | null | undefined, digits = 4) =>
    typeof v === 'number' && Number.isFinite(v) ? v.toFixed(digits) : 'N/D';

  const lines: string[] = [
    `=== ${report.title} ===`,
    `Modo: ${report.experimentMode}`,
    `Veredicto: ${report.verdict} — ${report.conclusionHeadline}`,
    `Detalle: ${report.conclusionDetail}`,
    `Hardware: ${report.hardwareContext.inputDeviceLabel} -> ${report.hardwareContext.outputDeviceLabel} @ ${report.hardwareContext.sampleRateHz} Hz (${report.hardwareContext.audioBackend})`,
    `Stream compartido: ${report.hardwareContext.sharedStreamId ?? 'N/D'} (${report.hardwareContext.streamAcquisitionMode}) · Preservado=${String(report.hardwareContext.sharedStreamPreservedAcrossAllRebuilds)} · Reconstrucciones=${report.hardwareContext.totalRebuildsExecuted}`,
    '',
    '--- Diagnóstico de Señal de Loopback (Calibración) ---',
    `Estado: ${cd?.status ?? 'N/D'} · Señal recibida: ${cd?.signalReceived ? 'SÍ' : 'NO'} · Clipping: ${cd?.clipped ? 'SÍ' : 'NO'} · Intentos: ${cd?.attempts.length ?? 0}`,
    `Nivel señal: RMS=${fmtNum(cd?.signalRms)} · RMS activa=${fmtNum(cd?.signalActiveRms)} · Pico=${fmtNum(cd?.peak)} · TruePeak=${fmtNum(cd?.truePeak)} · Min/Max=[${fmtNum(cd?.minLevel)}, ${fmtNum(cd?.maxLevel)}]`,
    `Ruido de fondo: RMS=${fmtNum(cd?.noiseFloorRms)} · Pico=${fmtNum(cd?.noiseFloorPeak)} · SNR activa=${cd?.activeSnrDb !== null && cd?.activeSnrDb !== undefined ? `${cd.activeSnrDb.toFixed(2)} dB` : 'N/D'} (req >= ${cd?.requiredMinSnrDb?.toFixed(1) ?? '6.0'} dB) · r=${cd?.correlation !== null && cd?.correlation !== undefined ? cd.correlation.toFixed(3) : 'N/D'}`,
    `Ruteo: ${cd?.routingVerification.generatorOutputLabel ?? 'Main Out 1/L'} (sink=${cd?.routingVerification.effectiveSinkId ?? 'default'}) -> ${cd?.inputChannelUsed ?? 'ch 1'} @ ${cd?.actualCaptureSampleRate ?? report.hardwareContext.sampleRateHz} Hz · Muestras válidas=${cd?.validSampleCount ?? 0} (descartadas=${cd?.discardedSamples ?? 0})`,
    ...(cd?.rejectionReason ? [`Motivo rechazo: ${cd.rejectionReason}`] : []),
    '',
    ...(report.experimentMode === 'aa-rebuild-control-isolated'
      ? [
          '--- Control A/A Experimental (Sin MediaStreamAudioSourceNode de AudioEngine · BALANCED ×3) ---',
          `BALANCED experimental (latencyHint="balanced", engineSource=0, testerSource=1): prom=${fmt(b.meanMs)}, med=${fmt(b.medianMs)}, min=${fmt(b.minMs)}, max=${fmt(b.maxMs)}, σ=${fmt(b.stdDevMs, 3)}, rango=${fmt(b.rangeMs, 3)}, tomas válidas=${b.validTrialCount}/${b.totalTrialCount}`,
          ...(report.isolatedExperimentAnalysis
            ? [
                `Aislamiento verificado en todos los bloques: ${String(report.isolatedExperimentAnalysis.engineSourceCreationOmittedInAllBlocks)} · Restauración grafo AudioEngine: ${String(report.isolatedExperimentAnalysis.engineGraphRestoredVerified)} (${report.isolatedExperimentAnalysis.engineGraphRestorationDetail})`,
                ...(report.isolatedExperimentAnalysis.controlVsExperimentalComparison.available &&
                report.isolatedExperimentAnalysis.controlVsExperimentalComparison.controlStats
                  ? [
                      `Comparación separada (sin mezclar capturas): Control A/A rango=${fmt(report.isolatedExperimentAnalysis.controlVsExperimentalComparison.controlStats.betweenRebuildRangeMs, 6)} vs Experimental A/A rango=${fmt(report.isolatedExperimentAnalysis.controlVsExperimentalComparison.experimentalStats.betweenRebuildRangeMs, 6)} (Δ=${report.isolatedExperimentAnalysis.controlVsExperimentalComparison.betweenRebuildRangeDeltaMs !== null ? `${report.isolatedExperimentAnalysis.controlVsExperimentalComparison.betweenRebuildRangeDeltaMs >= 0 ? '+' : ''}${report.isolatedExperimentAnalysis.controlVsExperimentalComparison.betweenRebuildRangeDeltaMs.toFixed(6)} ms` : 'N/D'})`,
                    ]
                  : []),
              ]
            : []),
        ]
      : report.experimentMode === 'aa-rebuild-control'
        ? [
            '--- Control A/A (BALANCED → BALANCED → BALANCED) ---',
            `BALANCED (latencyHint="balanced"): prom=${fmt(b.meanMs)}, med=${fmt(b.medianMs)}, min=${fmt(b.minMs)}, max=${fmt(b.maxMs)}, σ=${fmt(b.stdDevMs, 3)}, rango=${fmt(b.rangeMs, 3)}, tomas válidas=${b.validTrialCount}/${b.totalTrialCount}`,
          ]
        : [
            '--- Estadísticas por perfil (RTL física completa, nunca dividida por 2) ---',
            `BALANCED (latencyHint="balanced"): prom=${fmt(b.meanMs)}, med=${fmt(b.medianMs)}, min=${fmt(b.minMs)}, max=${fmt(b.maxMs)}, σ=${fmt(b.stdDevMs, 3)}, rango=${fmt(b.rangeMs, 3)}, tomas válidas=${b.validTrialCount}/${b.totalTrialCount}`,
            `LOW LATENCY (latencyHint="interactive"): prom=${fmt(l.meanMs)}, med=${fmt(l.medianMs)}, min=${fmt(l.minMs)}, max=${fmt(l.maxMs)}, σ=${fmt(l.stdDevMs, 3)}, rango=${fmt(l.rangeMs, 3)}, tomas válidas=${l.validTrialCount}/${l.totalTrialCount}`,
            `Diferencia (LOW - BALANCED): ${diff.absoluteDiffMs !== null ? `${diff.absoluteDiffMs >= 0 ? '+' : ''}${diff.absoluteDiffMs.toFixed(3)} ms` : 'N/D'} (${diff.percentDiff !== null ? `${diff.percentDiff >= 0 ? '+' : ''}${diff.percentDiff.toFixed(2)}%` : 'N/D'})`,
          ]),
    '',
    '--- Separación de Variabilidad (precisión completa: 6 decimales intra-bloque) ---',
    `1) Intra-ciclo / Intra-bloque (dentro de un contexto): σ combinada=${fmt(wv.pooledWithinBlockStdDevMs, 6)}, rango máx=${fmt(wv.maxWithinBlockRangeMs, 6)} · Capturas=${report.captureIndependenceAudit.totalCapturesCount ?? report.trials.filter((t) => t.valid).length} · Unidades estadísticas independientes (contextos)=${report.captureIndependenceAudit.independentStatisticalUnitsCount ?? report.blocks.length}`,
    `2) Entre reconstrucciones / contextos (${aaV.source}): rango=${fmt(aaV.rangeMs, 6)}, σ=${fmt(aaV.stdDevMs, 6)} · BAL rango=${fmt(rv.balancedBetweenRebuildRangeMs, 6)} · LOW rango=${fmt(rv.lowLatencyBetweenRebuildRangeMs, 6)}`,
    `3) Entre perfiles: magnitud=${fmt(diff.absMagnitudeMs, 3)}, consistente en todos los ciclos=${String(diff.consistentDirectionAcrossCycles)}`,
    `4) Valores atípicos (outliers): ${outInfo.detected ? outInfo.outliers.map((o) => `${o.blockId}=${o.meanRtlMs.toFixed(2)}ms`).join(', ') : 'Ninguno'}`,
    `5) Resolución del instrumento: ${resInfo.explanation}`,
    '',
    ...(report.cycles.length > 0
      ? [
          '--- Ciclos ---',
          ...report.cycles.map(
            (c) =>
              `Ciclo ${c.cycleIndex} (${c.orderLabel}): BAL=${fmt(c.balancedMeanMs)} vs LOW=${fmt(c.lowLatencyMeanMs)} · Δ=${c.diffMs !== null ? `${c.diffMs >= 0 ? '+' : ''}${c.diffMs.toFixed(3)} ms` : 'N/D'}${c.returnBalancedMeanMs !== null && c.returnBalancedMeanMs !== undefined ? ` · Retorno BAL=${fmt(c.returnBalancedMeanMs)} (Δret=${c.returnReproducibilityDiffMs !== null ? `${c.returnReproducibilityDiffMs >= 0 ? '+' : ''}${c.returnReproducibilityDiffMs.toFixed(3)} ms` : 'N/D'})` : ''}`
          ),
          '',
        ]
      : []),
    ...(report.contextRecords.length > 0
      ? [
          '--- Telemetría Temporal Forense por Contexto (Estimaciones de API ≠ RTL física) ---',
          ...report.contextRecords.map((cr) => {
            const pre = cr.preStabilizationApiEstimate;
            const post = cr.postStabilizationApiEstimate;
            const preOut = pre?.outputLatencyMs ?? cr.outputLatencyMs;
            const postOut = post?.outputLatencyMs ?? null;
            const waitStr = cr.preBlockWait
              ? `waitPre=${cr.preBlockWait.requestedWaitMs}ms(real=${cr.preBlockWait.actualWaitMs !== null ? `${cr.preBlockWait.actualWaitMs.toFixed(1)}ms` : 'null'})`
              : 'waitPre=N/D';
            const initDur = cr.lifecycleTimeline?.derivedDurationsMs.initializationDurationMs ?? null;
            const stabDur = cr.lifecycleTimeline?.derivedDurationsMs.stabilizationDurationMs ?? null;
            const nodeNote = cr.captureNodeAudit ? ` · ${cr.captureNodeAudit.summaryNote}` : '';
            return `${cr.blockId}: prev=${cr.previousAudioContextLogicalId ?? 'N/D'} -> ${cr.audioContextLogicalId} · ${waitStr} · hint=${cr.latencyHintPassedToConstructor ?? 'null'} (req=${cr.expectedLatencyHint}) · init=${initDur !== null ? `${initDur.toFixed(2)}ms` : 'null'} · stab=${stabDur !== null ? `${stabDur.toFixed(2)}ms` : 'null'} · wallCreateToFirstEmit=${cr.elapsedCreationToFirstEmissionMs !== null ? `${cr.elapsedCreationToFirstEmissionMs.toFixed(2)}ms` : 'N/D'} · MediaStreamSources=${cr.boundMediaStreamSourceCount ?? 'N/D'} (engine=${cr.engineBoundMediaStreamSourceCount ?? 'N/D'}, tester=${cr.testerBoundMediaStreamSourceCount}) · API pre(base=${cr.baseLatencyMs !== null ? cr.baseLatencyMs.toFixed(2) : 'null'}, out=${preOut !== null ? preOut.toFixed(2) : 'null'}) vs post(out=${postOut !== null ? postOut.toFixed(2) : 'null'})${nodeNote}`;
          }),
          '',
        ]
      : []),
    '--- Diagnóstico por Bloque / Toma (Ruido, SNR, Picos y Gates) ---',
    ...report.blocks.flatMap((blk) => {
      const extNote =
        blk.activeExternalPassthroughChannels && blk.activeExternalPassthroughChannels.length > 0
          ? ` extCh=[${blk.activeExternalPassthroughChannels.join(',')}]`
          : '';
      const head = `${blk.blockId} (${blk.profile}, ${blk.audioContextLogicalId}, rebuild=${String(blk.rebuiltBeforeBlock)}): válidas=${blk.validTrialCount}/${blk.requestedTrialCount} · prom=${fmt(blk.meanRtlMs)} · noiseBlk=${fmtNum(blk.blockNoiseFloorRms)} (pk=${fmtNum(blk.blockNoiseFloorPeak)}) frames=[${blk.noiseStartFrame ?? 'N/D'}..${blk.noiseEndFrame ?? 'N/D'}]${extNote}`;
      const trialLines = blk.trials.map((t) => {
        const gates =
          t.failedGates && t.failedGates.length > 0 ? ` gates=[${t.failedGates.join(',')}]` : '';
        return `  #T${t.trialIndex}: ${t.valid ? `OK(${t.roundTripMs.toFixed(4)}ms)` : `FAIL(${t.invalidReason ?? 'error'})`} fracLag=${t.fractionalLagSamplesFixed6} r=${t.correlation.toFixed(3)} secR=${t.secondaryPeakCorrelation !== null && t.secondaryPeakCorrelation !== undefined ? t.secondaryPeakCorrelation.toFixed(3) : 'N/D'} pk=${fmtNum(t.capturePeak)} tpk=${fmtNum(t.captureTruePeak)} actRms=${fmtNum(t.signalActiveRms)} snrAct=${t.activeSnrDb !== null && t.activeSnrDb !== undefined ? `${t.activeSnrDb.toFixed(1)}dB` : 'N/D'} preNoise=${fmtNum(t.preTrialNoiseRms)} emit=${t.emitStartFrame ?? 'N/D'}${gates}`;
      });
      return [head, ...trialLines];
    }),
    '',
    `Integridad final: ${report.integrity.passed ? 'OK' : 'FALLO'} · Perfil restaurado=${report.integrity.finalProfile} · Streams extra=${report.integrity.unexpectedStreamsCount} · Consumidores tester=${report.integrity.testerConsumersRemaining}`,
  ];

  return lines.join('\n');
}
