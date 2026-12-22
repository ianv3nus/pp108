import type {
  AudioBackendArchitectureSnapshot,
  AppliedCaptureConstraintDiagnostics,
} from '../audio/AudioBackendManager';
import type { AudioInputDeviceInfo as CatalogAudioInputDeviceInfo } from '../audio/AudioInputCatalog';
import type {
  AudioInterfaceConfidence,
  PhysicalInputDescriptor,
} from '../audio/AudioInterfaceRegistry';
import type {
  PhysicalChannelMappingSource,
  SeparatedChannelRouteResolution,
} from '../audio/PhysicalInputMapping';
import type { SessionSampleRate } from '../audio/AudioStandard';
import type { CassetteState } from '../cassette/Cassette';
import type { TrackSignalActivityTuple } from '../cassette/TapeActivity';
import type {
  ExperimentalLabConfig,
  TapeCompatibilityAnalysis,
  TransferProcedureAvailability,
} from '../cassette/TapeCompatibility';
import type { ReelGeometry } from '../cassette/TapePosition';
import type { UniversalProcessorType } from '../dsp/effects/UniversalProcessorCatalog';
import type { PhysicalHeadCouplerSnapshot } from '../dsp/heads/PhysicalTapeHeadCoupler';
import type { KernelTelemetrySnapshot } from '../dsp/tape/TapeCoreKernel';
import type {
  MachineCapabilityProfile,
  MachineId,
  MonitoringMode,
  SignalArchitectureSpec,
} from '../machines/Machine';
import type { PortastudioHardwareConfig } from '../machines/MachineHardwareConfig';
import type { UniversalModuleRuntimeStats } from '../modules/UniversalModuleHost';
import type {
  SessionUniversalModulesInspectionReport,
  UniversalModuleRuntimeInstance,
} from '../modules/UniversalModuleTypes';
import type { UniversalRoutingGraphConfig } from '../routing/UniversalRoutingTypes';
import type { CaseAutomationState } from '../session/CaseAutomation';
import type { MachineSessionExtensionMap } from '../session/MachineSessionExtensions';
import type {
  ChannelMixerState,
  LoopRangeState,
  MixerState,
  Tascam244Session,
  TransportSnapshot,
} from '../session/Session';
import type {
  AudioLatencyBreakdown,
  DeviceLatencyCalibrationEntry,
  LatencyCalibrationMethod,
} from './AudioLatencyManager';
import type { DspPerformanceStats } from './PerformanceInstrumentation';
import type { PerformanceProfileId } from './PerformanceProfile';
import type { TransportEngine } from './TransportEngine';

export type AudioRealtimeBackend = 'uninitialized' | 'audioworklet' | 'scriptprocessor-fallback';

export type AudioInputDeviceInfo = CatalogAudioInputDeviceInfo;

export interface MediaDevicesLike {
  enumerateDevices?: () => Promise<MediaDeviceInfo[]>;
  getUserMedia?: (constraints: MediaStreamConstraints) => Promise<MediaStream>;
  addEventListener?: (type: 'devicechange', listener: () => void) => void;
  removeEventListener?: (type: 'devicechange', listener: () => void) => void;
}

export interface LoopbackProbeCaptureRequest {
  probe: Float32Array;
  sampleRate: number;
  channelIndex: number;
  deviceId: string;
  timeoutMs: number;
}

export interface AudioEngineOptions {
  machineId?: MachineId;
  sampleRate?: SessionSampleRate | number;
  createAudioContext?: (options?: AudioContextOptions) => AudioContext;
  createWorkletNode?: (
    ctx: AudioContext,
    name: string,
    options?: AudioWorkletNodeOptions
  ) => AudioWorkletNode;
  workletModuleUrl?: string;
  mediaDevices?: MediaDevicesLike;
  performanceProfile?: PerformanceProfileId;
  performanceInstrumentationEnabled?: boolean;
  captureLoopbackProbe?: (req: LoopbackProbeCaptureRequest) => Promise<Float32Array | null>;
}

export interface RealtimeMixdownStatus {
  readonly recording: boolean;
  readonly durationSeconds: number;
  readonly sampleCount: number;
  readonly hasRecordedTake: boolean;
  readonly startedAtIso?: string | null;
  readonly startMeters?: number;
  readonly currentMeters?: number;
  readonly peakLinear?: number;
  readonly rmsDbfs?: number;
  readonly hasClipping?: boolean;
  readonly lastError?: string | null;
}

export interface MixdownSessionStateSnapshot {
  readonly machineId: MachineId;
  readonly mixerSnapshot: MixerState;
  readonly routingSnapshot: UniversalRoutingGraphConfig;
  readonly automationSnapshot: CaseAutomationState;
  readonly machineExtensionsSnapshot?: MachineSessionExtensionMap;
  readonly auxReturnGain: number;
  readonly auxLoopback: boolean;
}

export interface OfflineMixdownProgress {
  readonly phase: 'render' | 'tail' | 'encode';
  readonly fraction: number; // 0..1
}

export interface OfflineMixdownReadiness {
  readonly ready: boolean;
  readonly blockedReason?: string;
  readonly externalLiveWarnings: string[];
  readonly activeTailSecondsEstimate: number;
  readonly hasRecordedTracks: boolean;
}

export interface EngineUiSnapshot {
  session: Tascam244Session;
  cassette: CassetteState;
  secondaryCassette?: CassetteState | null;
  reelGeometry: ReelGeometry;
  trackSignalActivity: TrackSignalActivityTuple;
  telemetry: KernelTelemetrySnapshot;
  availablePhysicalInputs: number;
  externalSourceMode: 'microphone' | 'test-synth';
  micConnected: boolean;
  micPermissionState: 'granted' | 'prompt' | 'denied' | 'unknown';
  audioInputDevices: AudioInputDeviceInfo[];
  hasEnumeratedAudioDevices: boolean;
  pedalArmed: boolean;
  auxReturnGain: number;
  auxLoopback: boolean;
  phonesLevel: number;
  accessInserts: UniversalProcessorType[];
  universalRouting: UniversalRoutingGraphConfig;
  machineProfile: MachineCapabilityProfile;
  hardwareConfig: PortastudioHardwareConfig;
  signalArchitecture: SignalArchitectureSpec;
  cassetteCompatibility: TapeCompatibilityAnalysis;
  transferAvailability: TransferProcedureAvailability[];
  experimentalLabConfig: ExperimentalLabConfig;
  headCouplerSnapshot: PhysicalHeadCouplerSnapshot | null;
  automation: CaseAutomationState;
  realtimeMixdown: RealtimeMixdownStatus;
  audioBackend: AudioRealtimeBackend;
  deviceSampleRate: number;
  projectSampleRate: SessionSampleRate;
  srcActive: boolean;
  sampleRateMismatchWarning: string | null;
  pcmBitDepth: 24;
  workletError: string | null;
  audioInputError: string | null;
  loop: LoopRangeState;
  loopError: string | null;
  availableMaterialMeters: number;
  performanceProfile: PerformanceProfileId;
  performanceInstrumentationEnabled: boolean;
  performanceStats: DspPerformanceStats | null;
  universalModules?: {
    instances: UniversalModuleRuntimeInstance[];
    inspection: SessionUniversalModulesInspectionReport;
    runtimeStats: UniversalModuleRuntimeStats;
  };
}

export type DiagnosticSeverity = 'green' | 'yellow' | 'red';

export type AudioDiagnosticCategory =
  | 'none'
  | 'no-device'
  | 'permission-denied'
  | 'input-silent'
  | 'device-busy'
  | 'device-disconnected'
  | 'audio-engine-error';

export interface AudioOutputDeviceInfo {
  deviceId: string;
  label: string;
}

export type InputRoutingConnectionState =
  | 'connected-splitter'
  | 'connected-direct'
  | 'connected-test-synth'
  | 'disconnected-insufficient-channels'
  | 'disconnected-no-stream'
  | 'disconnected-no-context';

export interface ChannelInputRoutingAuditEntry {
  channelIndex: number;
  channelNumber: 1 | 2 | 3 | 4 | 5 | 6;
  configuredDeviceId: string;
  effectiveDeviceId: string;
  deviceSignature: string;
  resolvedViaFallbackOrMigration: boolean;
  detectedProfileId: string | null;
  detectedProfileName: string | null;
  detectedConfidence: AudioInterfaceConfidence;
  selectedInputChannel: number;
  selectedWebAudioChannelIndex: number | null;
  physicalInputNumber: number;
  physicalInputRole: string;
  mediaStreamChannelIndex: number | null;
  mappingSource: PhysicalChannelMappingSource;
  mappingSwapped: boolean;
  trackChannelCount: number | null;
  streamChannelCount: number;
  trackSettings: Record<string, unknown> | null;
  splitterOutputIndex: number | null;
  splitterNumberOfOutputs: number | null;
  mergerInputIndex: number;
  streamId: string | null;
  connectionState: InputRoutingConnectionState;
  separatedRoute: SeparatedChannelRouteResolution;
}

export interface InputRoutingAuditReport {
  machineId: MachineId;
  audioBackend: AudioRealtimeBackend;
  contextState: AudioContextState | 'uninitialized';
  distinctStreamIdsInUse: string[];
  allActiveExternalChannelsShareSameStream: boolean;
  channels: ChannelInputRoutingAuditEntry[];
}

export interface ActiveExternalInputChannelInfo {
  channelNumber: number;
  channelIndex: number;
  channelName: string;
  inputSelect: ChannelMixerState['inputSelect'];
  mute: boolean;
  fader: number;
}

export interface ChannelConnectionDiagnostic {
  channelIndex: number;
  channelNumber: 1 | 2 | 3 | 4 | 5 | 6;
  inputSelect: ChannelMixerState['inputSelect'];
  mute?: boolean;
  fader?: number;
  assignedDeviceId: string;
  assignedDeviceLabel: string;
  assignedInputChannel: number;
  assignedInputLabel?: string;
  streamConnected: boolean;
  availableDeviceChannels: number;
  liveSignalPeak: number;
  signalVerified: boolean;
  recArmed: boolean;
  armedTracks: Array<1 | 2 | 3 | 4>;
  monitorEnabled: boolean;
  monitorSource: 'channel' | 'input';
  monitorLevel: number;
  status: DiagnosticSeverity;
  statusText: string;
  routingAudit?: ChannelInputRoutingAuditEntry;
}

export type {
  AudioLatencyBreakdown,
  DeviceLatencyCalibrationEntry,
  LatencyCalibrationMethod,
};

export interface ConnectionDiagnosticsSnapshot {
  machineId: MachineId;
  machineName: string;
  overallStatus: DiagnosticSeverity;
  category: AudioDiagnosticCategory;
  summaryText: string;
  actionHint: string;
  environment: {
    secureContext: boolean;
    permissionsPolicyAllowed: boolean;
    mediaDevicesAvailable: boolean;
    permissionState: 'granted' | 'prompt' | 'denied' | 'unknown';
  };
  audioEngine: {
    backend: AudioRealtimeBackend;
    contextState: AudioContextState | 'uninitialized';
    deviceSampleRate: number;
    projectSampleRate: SessionSampleRate;
    srcActive: boolean;
    sampleRateMismatchWarning: string | null;
    pcmBitDepth: 24;
    error: string | null;
    status: DiagnosticSeverity;
    performanceProfile: PerformanceProfileId;
    performanceInstrumentationEnabled: boolean;
    performanceStats: DspPerformanceStats | null;
    latencyBreakdown: AudioLatencyBreakdown;
    transportState?: TransportSnapshot['state'];
    auxLoopbackActive?: boolean;
    selectedOutputDeviceId?: string;
    outputSinkApplied?: boolean;
    outputSinkWarning?: string | null;
    captureConstraintsApplied?: AppliedCaptureConstraintDiagnostics | null;
    backendArchitecture?: AudioBackendArchitectureSnapshot;
  };
  detectedInputs: AudioInputDeviceInfo[];
  detectedOutputs: AudioOutputDeviceInfo[];
  hasEnumeratedDevices: boolean;
  micConnected: boolean;
  availablePhysicalInputs: number;
  lastError: string | null;
  channels: ChannelConnectionDiagnostic[];
  inputRoutingAudit?: InputRoutingAuditReport;
  outputs: {
    masterFader: number;
    phonesLevel: number;
    auxReturnGain: number;
    monitoringMode: MonitoringMode;
    lineOutStatus: DiagnosticSeverity;
    lineOutNote: string;
    phonesStatus: DiagnosticSeverity;
    phonesNote: string;
    mixdownWavStatus: DiagnosticSeverity;
    mixdownWavNote: string;
  };
}

export interface EngineLiveTelemetry {
  telemetry: KernelTelemetrySnapshot;
  transport: ReturnType<TransportEngine['getSnapshot']>;
  reelGeometry: ReelGeometry;
}

export type AudioContextTransitionReason =
  | 'profile-latency-hint'
  | 'session-sample-rate'
  | 'device-recovery'
  | 'diagnostic-mode-c'
  | 'explicit-reinit';

export interface AudioContextConstructorOptionsRecord {
  requestedLatencyHint: AudioContextLatencyCategory;
  passedLatencyHint: AudioContextLatencyCategory | null;
  requestedSampleRate: number;
  passedSampleRate: number | null;
  usedFallbackWithoutOptions: boolean;
  createdAtIso: string;
}

export type PassiveProcessingRouteStatus = 'active' | 'inactive' | 'unknown';

export interface PassiveMediaStreamSourceNodeAudit {
  role: 'audio-engine' | 'loopback-tester';
  logicalNodeId: string;
  audioContextLogicalId: string | null;
  streamId: string | null;
  deviceId: string | null;
  createdAtIso: string | null;
  createdPerfMs: number | null;
  knownConnections: string[];
  reachesDestination: boolean | 'unknown';
  reachesDestinationDetail: string;
  activeProcessingRouteDuringStopMonOffAuxOff: PassiveProcessingRouteStatus;
  activeProcessingRouteReason: string;
  splitterHasActiveDownstream: boolean | 'not-applicable' | 'unknown';
  splitterDownstreamDetail: string;
  usedByGraph: 'production-engine' | 'loopback-tester' | 'none';
  browserVerificationLimitation: string;
}

export interface AudioContextLifecycleTiming {
  createdAtIso: string | null;
  createdPerfMs: number | null;
  previousCtxCloseStartPerfMs?: number | null;
  previousCtxCloseDonePerfMs?: number | null;
  previousCtxCloseUnavailableReason?: string | null;
  newContextCreatedPerfMs?: number | null;
  engineSourceBoundPerfMs?: number | null;
  engineSourceBoundUnavailableReason?: string | null;
  engineWorkletReadyPerfMs?: number | null;
  engineWorkletReadyUnavailableReason?: string | null;
  resumeStartPerfMs?: number | null;
  resumeDonePerfMs?: number | null;
  resumedAtIso: string | null;
  resumedPerfMs: number | null;
  resumeUnavailableReason: string | null;
  setSinkIdCalled: boolean;
  setSinkIdApplied: boolean | null;
  setSinkIdStartPerfMs?: number | null;
  setSinkIdDonePerfMs?: number | null;
  setSinkIdAtIso: string | null;
  setSinkIdPerfMs: number | null;
  setSinkIdUnavailableReason: string | null;
  boundMediaStreamSourceCount?: number | null;
  engineCaptureNodesAudit?: PassiveMediaStreamSourceNodeAudit[];
  /** Diagnostic-only: true exclusively during isolated A/A experiment rebuilds that omit AudioEngine MediaStreamAudioSourceNode creation. */
  engineSourceCreationDeferredForExperiment?: boolean;
  /** Number of live MediaStreams preserved in recovery buffer while AudioEngine MediaStreamAudioSourceNode creation is deferred. */
  deferredPreservedStreamCount?: number;
}

export interface AudioContextTransitionResult {
  ok: boolean;
  rebuilt: boolean;
  audioContext: AudioContext | null;
  previousAudioContext: AudioContext | null;
  backend: AudioRealtimeBackend;
  sampleRate: number;
  appliedLatencyHint: AudioContextLatencyCategory | null;
  requestedLatencyHint: AudioContextLatencyCategory;
  constructorOptionsPassed?: AudioContextConstructorOptionsRecord | null;
  contextLifecycle?: AudioContextLifecycleTiming | null;
  preservedStreamCount: number;
  reboundStreamCount: number;
  droppedDeadStreamIds: string[];
  engineSourceCreationDeferredForExperiment?: boolean;
  deferredPreservedStreamCount?: number;
  error?: string;
}

export function createInitialTransportSnapshot(): TransportSnapshot {
  return {
    state: 'STOP',
    positionMeters: 0,
    linearVelocityMetersPerSec: 0,
    headEngagement: 0,
    pitchFraction: 0,
    zeroReferenceMeters: 0,
  };
}

export function createInitialReelGeometry(): ReelGeometry {
  return {
    supplyRadiusMeters: 0,
    takeUpRadiusMeters: 0,
    supplyAngularVelocityRadPerSec: 0,
    takeUpAngularVelocityRadPerSec: 0,
  };
}
