import type {
  WorkletInboundMessage,
  WorkletOutboundMessage,
} from '../engine/WorkletProcessorCore';

export type CaseAudioBackendKind =
  | 'web-audioworklet'
  | 'web-scriptprocessor-fallback'
  | 'native-asio-bridge'
  | 'native-wasapi-exclusive'
  | 'native-wasapi-shared'
  | 'native-coreaudio-hal'
  | 'native-jack-alsa';

export type HostAudioPlatform = 'windows' | 'macos' | 'linux' | 'unknown';

export type NativeBackendSelectionMode =
  | 'auto'
  | 'native-asio-bridge'
  | 'native-wasapi-exclusive'
  | 'native-wasapi-shared'
  | 'web-audioworklet';

export type NativeAudioLifecycleState =
  | 'uninitialized'
  | 'stopped'
  | 'starting'
  | 'running'
  | 'recovering'
  | 'disconnected'
  | 'error';

export type NativeBufferFramesOption = 32 | 64 | 128 | 256 | 512 | 1024;

export type NativeDspExecutionLocation =
  | 'dedicated-dsp-worker-thread'
  | 'electron-main-fallback'
  | 'web-audioworklet';

export interface NativeAudioDeviceDescriptor {
  id: string;
  name: string;
  backend: Exclude<
    CaseAudioBackendKind,
    'web-audioworklet' | 'web-scriptprocessor-fallback'
  >;
  driverName: string;
  manufacturerHint: string;
  maxInputChannels: number;
  maxOutputChannels: number;
  supportedSampleRatesHz: number[];
  supportedBufferFrames: NativeBufferFramesOption[];
  isDefault: boolean;
  isExclusiveCapable: boolean;
  available: boolean;
  unavailableReason?: string | null;
}

export interface NativeAudioBridgeCapabilities {
  backend: Exclude<
    CaseAudioBackendKind,
    'web-audioworklet' | 'web-scriptprocessor-fallback'
  >;
  driverName: string;
  deviceName: string;
  deviceId?: string;
  sampleRateHz: number;
  bufferFrames: NativeBufferFramesOption;
  exclusiveMode: boolean;
  synchronizedAdcDacCallback: boolean;
  reportedInputLatencyMs: number | null;
  reportedOutputLatencyMs: number | null;
}

export interface NativeAudioEngineStatus {
  connected: boolean;
  hostProcessRunning: boolean;
  platform: HostAudioPlatform;
  buildPlatformSupported: boolean;
  asioSdkCompiled: boolean;
  state: NativeAudioLifecycleState;
  selectionMode: NativeBackendSelectionMode;
  activeBackend: CaseAudioBackendKind;
  deviceId: string | null;
  deviceName: string | null;
  driverName: string | null;
  sampleRateHz: number;
  bufferFrames: NativeBufferFramesOption;
  exclusiveMode: boolean;
  synchronizedAdcDacCallback: boolean;
  reportedInputLatencyMs: number | null;
  reportedOutputLatencyMs: number | null;
  callbackAvgUs: number;
  callbackMaxUs: number;
  callbackP95Us?: number;
  callbackP99Us?: number;
  callbackJitterUs?: number;
  cpuLoadPercent: number;
  underruns: number;
  overruns: number;
  xrunRecoveryCount: number;
  deviceDisconnectCount: number;
  dspSynced: boolean;
  lastError: string | null;
  errorStage?: string | null;
  errorCode?: string | null;
  detectedDialogs?: string[];
  requestedSampleRateHz?: number;
  requestedBufferFrames?: number;
  diagnosticLogPath?: string | null;
  dspExecutionLocation?: NativeDspExecutionLocation;
  dspAvgUs?: number;
  dspP95Us?: number;
  dspP99Us?: number;
  dspMaxUs?: number;
  dspJitterUs?: number;
  ipcRoundtripAvgUs?: number;
  ipcRoundtripP95Us?: number;
  ipcRoundtripP99Us?: number;
  ipcRoundtripMaxUs?: number;
  ipcRoundtripJitterUs?: number;
  cppCaptureQueueAvgUs?: number;
  cppCaptureQueueMaxUs?: number;
  sabCaptureWaitAvgUs?: number;
  sabCaptureWaitP99Us?: number;
  sabCaptureWaitMaxUs?: number;
  sabRenderWaitAvgUs?: number;
  sabRenderWaitP99Us?: number;
  hostIpcRoundtripAvgUs?: number;
  hostIpcRoundtripP99Us?: number;
  hostIpcRoundtripMaxUs?: number;
  dacDeliveryDwellAvgUs?: number;
  dacDeliveryDwellMaxUs?: number;
  pipelineCaptureQueueFrames?: number;
  pipelineRenderQueueFrames?: number;
  renderQueueCapFrames?: number;
  startupPrimedFrames?: number;
  sabCaptureDepthSlots?: number;
  sabRenderDepthSlots?: number;
  renderOverflowDrops?: number;
  staleBlockDrops?: number;
  captureSabStaleDrops?: number;
  renderSabOverflowDrops?: number;
  workerDeadlineMisses?: number;
  workerSequenceGaps?: number;
  workerRecoveredBlocks?: number;
  duplexBlocksProcessed?: number;
  zeroAllocRtVerified?: boolean;
}

export interface NativeAudioStartConfig {
  deviceId?: string;
  backendPreference?: NativeBackendSelectionMode;
  sampleRateHz: number;
  preferredBufferFrames: NativeBufferFramesOption;
  channelCount?: number;
}

export interface NativeAudioStartResult {
  ok: boolean;
  status: NativeAudioEngineStatus;
  error?: string;
  errorStage?: string;
  errorCode?: string;
  detectedDialogs?: string[];
}

export interface NativeLoopbackProbeRequest {
  inputChannelIndex: number;
  outputChannelIndex: number;
  probeSignal: Float32Array;
  sampleRateHz: number;
  preSilenceSamples: number;
  totalCaptureSamples: number;
}

export interface NativeLoopbackProbeResponse {
  ok: boolean;
  captured: Float32Array;
  sampleRateHz: number;
  bufferFrames: number;
  backend: CaseAudioBackendKind;
  driverName: string;
  deviceName: string;
  emitStartSampleIndex: number;
  underrunsDuringProbe: number;
  overrunsDuringProbe: number;
  activeCaptureQueueFrames?: number;
  activeRenderQueueFrames?: number;
  measurementScope?: string;
  error?: string;
}

export interface CaseNativeAudioBridgeGlobal {
  isConnected(): boolean;
  getCapabilities(): NativeAudioBridgeCapabilities | null;
  getStatus?(): NativeAudioEngineStatus;
  enumerateDevices?(
    preferredBackend?: NativeBackendSelectionMode
  ): Promise<NativeAudioDeviceDescriptor[]>;
  configureAndStart?(
    params: NativeAudioStartConfig
  ): Promise<NativeAudioStartResult>;
  stopStream?(): Promise<NativeAudioEngineStatus | void>;
  recoverDevice?(): Promise<NativeAudioStartResult>;
  requestLowLatencyConfiguration?(params: {
    deviceId?: string;
    sampleRateHz: number;
    preferredBufferFrames: NativeBufferFramesOption;
    exclusiveMode: boolean;
  }): Promise<NativeAudioBridgeCapabilities | null>;
  sendDspMessage?(msg: WorkletInboundMessage): void;
  onDspOutbound?(listener: (msg: WorkletOutboundMessage) => void): () => void;
  onStatusChange?(listener: (status: NativeAudioEngineStatus) => void): () => void;
  getHostInfo?(): Promise<{
    platform: HostAudioPlatform;
    arch: string;
    buildPlatformSupported: boolean;
    asioSdkCompiled: boolean;
    unavailableReason: string | null;
    candidateBufferSizes: number[];
  }>;
  openControlPanel?(): Promise<NativeAudioStartResult>;
  runNativeLoopbackProbe?(
    params: NativeLoopbackProbeRequest
  ): Promise<NativeLoopbackProbeResponse>;
  getDiagnosticLogInfo?(): Promise<{
    logFilePath: string;
    logsDir: string;
    exists: boolean;
    sizeBytes: number;
    recentLines: string[];
  }>;
  openDiagnosticLogFolder?(): Promise<{ ok: boolean; path: string; error: string | null }>;
  openDiagnosticLogFile?(): Promise<{ ok: boolean; path: string; error: string | null }>;
}
