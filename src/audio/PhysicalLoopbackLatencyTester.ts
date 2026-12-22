import {
  analyzeCaptureNoiseFloor,
  analyzePhysicalLoopbackTrial,
  buildPhysicalLoopbackProbe,
  type NoiseFloorAnalysis,
  type OutputTimestampTelemetry,
  type PhysicalLoopbackMeasurementSummary,
  type PhysicalLoopbackTrialResult,
  summarizePhysicalLoopbackRun,
} from './PhysicalLoopbackSignal';
import {
  LoopbackCaptureProcessorCore,
  type LoopbackCaptureInboundMessage,
  type LoopbackCaptureOutboundMessage,
  LoopbackGeneratorProcessorCore,
  type LoopbackGeneratorInboundMessage,
  type LoopbackGeneratorOutboundMessage,
} from './loopbackProbeCore';
import defaultLoopbackWorkletUrl from './loopbackProbeWorklet.ts?worker&url';
import type { PerformanceProfileId } from '../engine/PerformanceProfile';
import type { PassiveMediaStreamSourceNodeAudit } from '../engine/AudioEngine';
import {
  readGlobalNativeAudioBridge,
  type CaseNativeAudioBridgeGlobal,
} from './AudioBackendManager';
import {
  isMediaStreamLive,
  type SharedMediaStreamAcquisitionMode,
  type SharedMediaStreamManager,
  type SharedStreamAcquireResult,
  type SharedStreamIncompatibilityReason,
  type SharedStreamLease,
} from './SharedMediaStreamManager';

export type PhysicalLoopbackStatus =
  | 'SIN CONEXIÓN'
  | 'LISTO PARA MEDIR'
  | 'MIDIENDO'
  | 'MEDICIÓN COMPLETADA'
  | 'MEDICIÓN INVÁLIDA';

export type PhysicalLoopbackExecutionMode =
  | 'audioworklet'
  | 'scriptprocessor-fallback';

export type PhysicalLoopbackExperimentMode =
  | 'single'
  | 'profile-a'
  | 'profile-b'
  | 'mode-a-stable'
  | 'mode-b-reopen-stream'
  | 'mode-c-rebuild-context'
  | 'test-g-profile-comparison'
  | 'test-aa-rebuild-control'
  | 'test-aa-rebuild-control-isolated';

export type DiagnosticExperimentMode =
  | 'mode-a-stable'
  | 'mode-b-reopen-stream'
  | 'mode-c-rebuild-context';

export interface PhysicalLoopbackProgress {
  phase:
    | 'initializing'
    | 'stabilizing'
    | 'noise-check'
    | 'measuring'
    | 'inter-round-wait'
    | 'rebuilding-context'
    | 'completed'
    | 'invalid'
    | 'aborted';
  completedTrials: number;
  totalTrials: number;
  currentTrialIndex: number;
  roundIndex?: number;
  totalRounds?: number;
  stabilizationTargetMs?: number;
  discardedSamples?: number;
}

export interface BrowserApiLatencyEstimate {
  /** Reported AudioContext.baseLatency in ms (estimated by browser/OS, NOT measured RTL). */
  baseLatencyMs: number | null;
  baseLatencyUnavailableReason?: string | null;
  /** Reported AudioContext.outputLatency in ms or getOutputTimestamp estimate (NOT measured RTL). */
  outputLatencyMs: number | null;
  outputLatencySource: 'outputLatency' | 'getOutputTimestamp-fallback' | 'unavailable';
  outputLatencyUnavailableReason?: string | null;
  outputTimestamp?: OutputTimestampTelemetry;
  contextCurrentTimeSec?: number | null;
  currentTimeMinusOutputTimestampContextTimeMs?: number | null;
  currentTimeMinusOutputTimestampNote?: string;
  /** Reported MediaStreamTrack.getSettings().latency in ms (NOT measured RTL). */
  captureLatencyMs: number | null;
  reportedInputSampleRate: number | null;
  reportedAudioContextSampleRate: number | null;
  sampleRateMismatch: boolean;
  /** AudioContext.state at the exact moment this API estimate was sampled. */
  contextState?: AudioContextState | string | null;
  /** Monotonic performance.now() timestamp when this API estimate was sampled (null if unavailable). */
  timestampPerfMs?: number | null;
}

export interface TesterLifecycleTiming {
  testerSourceBoundPerfMs: number | null;
  testerSourceBoundUnavailableReason: string | null;
  testerWorkletReadyPerfMs: number | null;
  testerWorkletReadyUnavailableReason: string | null;
  testerGraphBoundPerfMs: number | null;
  testerGraphBoundUnavailableReason: string | null;
  stabilizationStartPerfMs: number | null;
  stabilizationDonePerfMs: number | null;
  stabilizationUnavailableReason: string | null;
  noiseCheckStartPerfMs: number | null;
  noiseCheckDonePerfMs: number | null;
  noiseCheckUnavailableReason: string | null;
  firstEmissionPerfMs: number | null;
  firstEmissionUnavailableReason: string | null;
}

export interface OutputDeviceDiagnosticInfo {
  requestedOutputDeviceId: string;
  requestedOutputDeviceLabel: string;
  availableOutputDevicesCount: number | null;
  usingDefaultSystemOutput: boolean;
  outputSinkApplied: boolean;
  outputSinkWarning: string | null;
}

export interface InputStreamDiagnosticInfo {
  selectedInputDeviceId: string;
  selectedInputDeviceLabel: string;
  inputChannelIndex: number;
  streamId: string | null;
  trackId: string | null;
  trackLabel: string | null;
  trackReadyState: MediaStreamTrackState | 'unknown';
  channelCount: number | null;
  reportedSampleRate: number | null;
  reportedLatencyMs: number | null;
}

export interface ConcurrentStreamsDiagnosticInfo {
  verifiableByBrowser: boolean;
  engineOpenStreamIds: string[];
  engineStreamsForSelectedDeviceCount: number;
  sameDeviceEngineStreamDetected: boolean;
  diagnosticStreamsOpen: number;
  totalObservableStreamsInTab: number;
  note: string;
}

export interface StabilizationDiagnosticInfo {
  requestedMs: number;
  effectiveElapsedMs: number;
  confirmed: boolean;
  audioContextState: AudioContextState | string;
  trackReadyState: MediaStreamTrackState | 'unknown';
  discardedSamples: number;
  blocksProcessed: number;
  hadInputSignalBus: boolean;
  inputChannelCount: number;
  firstTrialStartIso: string | null;
  firstEmissionAtIso?: string | null;
  firstEmissionPerfMs?: number | null;
  note: string | null;
}

export interface PhysicalLoopbackMeasureOptions {
  /**
   * Mandatory principal AudioContext owned by C.A.S.E. AudioEngine.
   * PhysicalLoopbackLatencyTester NEVER creates or closes an AudioContext.
   */
  audioContext: AudioContext;
  experimentMode?: PhysicalLoopbackExperimentMode;
  roundIndex?: number;
  performanceProfile?: PerformanceProfileId;
  requestedLatencyHint?: AudioContextLatencyCategory;
  appliedLatencyHint?: AudioContextLatencyCategory | null;
  audioBackend?: 'uninitialized' | 'audioworklet' | 'scriptprocessor-fallback';
  inputDeviceId?: string;
  inputDeviceLabel?: string;
  /** 0 = Physical Input 1 (e.g. AudioBox GO 1 Mic/Line), 1 = Physical Input 2. */
  inputChannelIndex?: number;
  outputDeviceId?: string;
  outputDeviceLabel?: string;
  availableOutputDevicesCount?: number | null;
  /** 0 = Left (e.g. AudioBox GO Main Out 1/L), 1 = Right. */
  outputChannelIndex?: number;
  /** Read-only sink metadata from AudioEngine (tester never calls setSinkId on principal AudioContext). */
  outputSinkApplied?: boolean;
  outputSinkWarning?: string | null;
  /** Read-only concurrent stream inventory from AudioEngine (tester never closes/stops engine streams). */
  engineOpenStreamIds?: readonly string[];
  engineStreamsForSelectedDeviceCount?: number;
  /** Optional live getter for open engine stream IDs (survives Mode C AudioContext rebuilds). */
  getEngineOpenStreamIds?: () => readonly string[];
  /** Shared stream lease acquirer from AudioEngine (Fase 4 reuse before getUserMedia). */
  acquireSharedInputStream?: (params: {
    consumerId: string;
    deviceId?: string;
    minChannels?: number;
    requiredSampleRate?: number | null;
    requireRawCaptureConstraints?: boolean;
  }) => SharedStreamAcquireResult;
  /** Optional shared MediaStream manager for stream reuse & lifecycle tracking. */
  sharedStreamManager?: SharedMediaStreamManager;
  /**
   * When false, the tester refuses to call navigator.mediaDevices.getUserMedia() automatically
   * if AudioEngine's stream cannot be shared safely, throwing SharedStreamConsentRequiredError instead.
   * Defaults to true to preserve existing manual diagnostic flows.
   */
  allowIndependentFallback?: boolean;
  trialCount?: number;
  /** Output burst amplitude (0.05..0.75, default 0.20..0.35 to protect preamps from clipping). */
  outputGain?: number;
  probeDurationMs?: number;
  captureWindowMs?: number;
  interTrialPauseMs?: number;
  /** Post-init/post-stream stabilization window in ms during which capture samples are explicitly discarded (default 500 ms). */
  stabilizationWindowMs?: number;
  /** Optional safety pre-check invoked before opening capture, during stabilization, and before emitting impulses. */
  safetyCheck?: () => { safe: boolean; reason?: string };
  /** Optional explicit worklet module URL (or override for testing). */
  workletModuleUrl?: string;
  /** Optional dependency injection for unit/integration testing without real audio hardware. */
  createWorkletNode?: (ctx: AudioContext, name: string, options?: AudioWorkletNodeOptions) => AudioWorkletNode;
  mediaDevices?: Pick<MediaDevices, 'getUserMedia'>;
  nativeBridge?: CaseNativeAudioBridgeGlobal;
  onProgress?: (progress: PhysicalLoopbackProgress) => void;
}

export interface DiagnosticModeOptions extends PhysicalLoopbackMeasureOptions {
  /** Inter-round wait in ms (default 1000 ms for Mode A, 400 ms for Mode B). */
  interRoundPauseMs?: number;
  /** Number of rounds for Mode A / Mode B (default 3). */
  roundCount?: number;
  /** Callback used exclusively in Mode C to request AudioEngine to rebuild the principal AudioContext for the target profile. */
  prepareAudioContextRebuild?: (
    targetProfile: 'balanced' | 'low-latency'
  ) => Promise<{
    audioContext: AudioContext | null;
    performanceProfile: PerformanceProfileId;
    requestedLatencyHint: AudioContextLatencyCategory;
    appliedLatencyHint: AudioContextLatencyCategory | null;
    audioBackend: 'uninitialized' | 'audioworklet' | 'scriptprocessor-fallback';
    latencyHintRebuildPending: boolean;
    outputDeviceId?: string;
    outputDeviceLabel?: string;
    availableOutputDevicesCount?: number | null;
    outputSinkApplied?: boolean;
    outputSinkWarning?: string | null;
    error?: string | null;
  }>;
}

export interface PhysicalLoopbackReport {
  reportId: string;
  status: PhysicalLoopbackStatus;
  measuredAtIso: string;
  experimentMode: PhysicalLoopbackExperimentMode;
  roundIndex?: number;
  audioContextOrigin: 'principal';
  usedTemporaryAudioContext: false;
  audioContextLogicalId: string;
  performanceProfile: PerformanceProfileId;
  requestedLatencyHint: AudioContextLatencyCategory;
  appliedLatencyHint: AudioContextLatencyCategory | null;
  audioBackend: 'uninitialized' | 'audioworklet' | 'scriptprocessor-fallback';
  workletQuantumFrames: number;
  contextState: AudioContextState | string;
  inputDeviceId: string;
  inputDeviceLabel: string;
  inputChannelIndex: number;
  outputDeviceId: string;
  outputDeviceLabel: string;
  outputChannelIndex: number;
  outputSinkApplied: boolean;
  outputSinkWarning: string | null;
  outputDeviceInfo: OutputDeviceDiagnosticInfo;
  inputStreamInfo: InputStreamDiagnosticInfo;
  streamAcquisitionMode: SharedMediaStreamAcquisitionMode;
  streamReuseFallbackReason: string | null;
  streamConsumerCountAtCapture?: number;
  concurrentStreams: ConcurrentStreamsDiagnosticInfo;
  stabilization: StabilizationDiagnosticInfo;
  sampleRate: number;
  executionMode: PhysicalLoopbackExecutionMode;
  averageCorrelation: number | null;
  apiEstimate: BrowserApiLatencyEstimate;
  preStabilizationApiEstimate?: BrowserApiLatencyEstimate;
  postStabilizationApiEstimate?: BrowserApiLatencyEstimate | null;
  postStabilizationApiEstimateUnavailableReason?: string | null;
  testerLifecycleTiming?: TesterLifecycleTiming;
  testerSourceNodeAudit?: PassiveMediaStreamSourceNodeAudit | null;
  testerBoundMediaStreamSourceCount?: number;
  measurement: PhysicalLoopbackMeasurementSummary | null;
  warnings: string[];
  error: string | null;
}

export interface DiagnosticRoundResult {
  roundIndex: number;
  label: string;
  audioContextLogicalId: string;
  contextState: AudioContextState | string;
  sampleRate: number;
  streamId: string | null;
  trackId: string | null;
  streamAcquisitionMode?: SharedMediaStreamAcquisitionMode;
  streamConsumerCountAtCapture?: number;
  reopenedStreamInRound: boolean;
  rebuiltAudioContextInRound: boolean;
  report: PhysicalLoopbackReport;
}

export interface DiagnosticExperimentReport {
  experimentId: string;
  mode: DiagnosticExperimentMode;
  title: string;
  startedAtIso: string;
  completedAtIso: string;
  status: 'COMPLETADO' | 'COMPLETADO CON LIMITACIÓN' | 'ABORTADO' | 'INVÁLIDO';
  rounds: DiagnosticRoundResult[];
  sameAudioContextAcrossRounds: boolean;
  sameStreamAcrossRounds: boolean;
  sameNodesAcrossRounds: boolean;
  distinctAudioContextIds: string[];
  distinctStreamIds: string[];
  roundAveragesMs: Array<number | null>;
  overallAverageMs: number | null;
  minRoundAverageMs: number | null;
  maxRoundAverageMs: number | null;
  interRoundSpreadMs: number | null;
  interRoundStdDevMs: number | null;
  validRounds: number;
  totalRounds: number;
  concurrentStreams: ConcurrentStreamsDiagnosticInfo;
  streamPreservedAcrossRebuild?: boolean;
  limitationDetected: boolean;
  limitationReason: string | null;
  alternativeMethodProposal: string | null;
  warnings: string[];
  error: string | null;
}

interface GeneratorBridge {
  post: (msg: LoopbackGeneratorInboundMessage) => void;
  setOnMessage: (handler: (msg: LoopbackGeneratorOutboundMessage) => void) => void;
  dispose: () => void;
}

interface CaptureBridge {
  post: (msg: LoopbackCaptureInboundMessage) => void;
  setOnMessage: (handler: (msg: LoopbackCaptureOutboundMessage) => void) => void;
  dispose: () => void;
}

interface BoundLoopbackGraph {
  ctx: AudioContext;
  sampleRate: number;
  executionMode: PhysicalLoopbackExecutionMode;
  workletQuantumFrames: number;
  generatorDetectorOffsetSamples: number;
  sourceNode: MediaStreamAudioSourceNode;
  silentSinkGain: GainNode | null;
  generatorBridge: GeneratorBridge;
  captureBridge: CaptureBridge;
  disposeNodesOnly: () => void;
  testerSourceLogicalId: string;
  testerSourceCreatedAtIso: string;
  testerSourceBoundPerfMs: number | null;
  testerWorkletReadyPerfMs: number | null;
  testerWorkletReadyUnavailableReason: string | null;
  testerGraphBoundPerfMs: number | null;
  testerKnownConnections: string[];
  streamId: string | null;
  deviceId: string | null;
}

interface SafeDiagnosticStreamHandle {
  stream: MediaStream;
  lease: SharedStreamLease | null;
  acquisitionMode: SharedMediaStreamAcquisitionMode;
  fallbackReason: string | null;
  ownsStream: boolean;
}

export class SharedStreamConsentRequiredError extends Error {
  public readonly reason: SharedStreamIncompatibilityReason | 'engine-policy';
  public readonly detail: string;

  constructor(
    reason: SharedStreamIncompatibilityReason | 'engine-policy',
    detail: string
  ) {
    super(detail);
    this.name = 'SharedStreamConsentRequiredError';
    this.reason = reason;
    this.detail = detail;
  }
}

export interface BoundLoopbackRoundOptions {
  experimentMode: PhysicalLoopbackExperimentMode;
  roundIndex: number;
  totalRounds: number;
  trialCount?: number;
  outputGain?: number;
  probeDurationMs?: number;
  captureWindowMs?: number;
  interTrialPauseMs?: number;
  runStabilizationDiscard?: boolean;
  stabilizationWindowMs?: number;
  inputChannelIndex?: number;
  outputChannelIndex?: number;
  performanceProfile?: PerformanceProfileId;
  requestedLatencyHint?: AudioContextLatencyCategory;
  appliedLatencyHint?: AudioContextLatencyCategory | null;
  audioBackend?: 'uninitialized' | 'audioworklet' | 'scriptprocessor-fallback';
  safetyCheck?: () => { safe: boolean; reason?: string };
  onProgress?: (progress: PhysicalLoopbackProgress) => void;
}

export interface BoundLoopbackSessionHandle {
  readonly ctx: AudioContext;
  readonly stream: MediaStream;
  readonly streamId: string | null;
  readonly trackId: string | null;
  readonly executionMode: PhysicalLoopbackExecutionMode;
  readonly workletQuantumFrames: number;
  readonly acquisitionMode: SharedMediaStreamAcquisitionMode;
  readonly fallbackReason: string | null;
  readonly diagnosticStreamsOpen: number;
  getConsumerCount: () => number | undefined;
  isStreamLive: () => boolean;
  isReleased: () => boolean;
  detachNodesForRebuild: () => void;
  rebindToAudioContext: (
    nextCtx: AudioContext,
    nextOptions?: Partial<PhysicalLoopbackMeasureOptions>
  ) => Promise<void>;
  runStabilizationAndNoiseCheck: (opts?: {
    stabilizationWindowMs?: number;
    inputChannelIndex?: number;
    onProgress?: (progress: PhysicalLoopbackProgress) => void;
  }) => Promise<{
    stabilization: StabilizationDiagnosticInfo;
    noiseFloor: NoiseFloorAnalysis;
    hadInputSignalBus: boolean;
    inputChannelCount: number;
  }>;
  emitSingleProbeCheck: (opts: {
    trialIndex?: number;
    outputGain: number;
    probeDurationMs?: number;
    captureWindowMs?: number;
    inputChannelIndex?: number;
    outputChannelIndex?: number;
    noiseFloor?: NoiseFloorAnalysis;
    safetyCheck?: () => { safe: boolean; reason?: string };
  }) => Promise<PhysicalLoopbackTrialResult>;
  runRound: (roundOptions: BoundLoopbackRoundOptions) => Promise<PhysicalLoopbackReport>;
  sleepCancellable: (ms: number) => Promise<void>;
  release: () => void;
}

const LOOPBACK_GENERATOR_PROCESSOR_NAME = 'case-loopback-generator-processor';
const LOOPBACK_CAPTURE_PROCESSOR_NAME = 'case-loopback-capture-processor';

const loadedWorkletModulesByContext = new WeakMap<AudioContext, Set<string>>();
const audioContextLogicalIds = new WeakMap<AudioContext, string>();
let nextAudioContextLogicalSeq = 1;
let nextReportSeq = 1;
let nextTrialSeq = 1;
let nextStreamConsumerSeq = 1;

export function getLogicalAudioContextId(ctx: AudioContext | null | undefined): string {
  if (!ctx) return 'ctx-unavailable';
  let id = audioContextLogicalIds.get(ctx);
  if (!id) {
    id = `main-ctx-#${nextAudioContextLogicalSeq++}`;
    audioContextLogicalIds.set(ctx, id);
  }
  return id;
}

function makeReportId(prefix: string): string {
  return `${prefix}-${Date.now()}-${nextReportSeq++}`;
}

async function ensureLoopbackWorkletModuleLoaded(ctx: AudioContext, moduleUrl: string): Promise<void> {
  let loadedSet = loadedWorkletModulesByContext.get(ctx);
  if (loadedSet?.has(moduleUrl)) {
    return;
  }
  await ctx.audioWorklet.addModule(moduleUrl);
  if (!loadedSet) {
    loadedSet = new Set<string>();
    loadedWorkletModulesByContext.set(ctx, loadedSet);
  }
  loadedSet.add(moduleUrl);
}

async function openDedicatedInputStream(
  mediaDevices: Pick<MediaDevices, 'getUserMedia'>,
  deviceId: string | undefined,
  idealSampleRate: number
): Promise<MediaStream> {
  const cleanId = deviceId && deviceId !== 'default' ? deviceId : undefined;
  const baseAudio: MediaTrackConstraints = {
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
  };
  const lowLatencyBaseAudio: MediaTrackConstraints & { latency?: ConstrainDouble } = {
    ...baseAudio,
    latency: { ideal: 0 },
  };
  const withRateAudio: MediaTrackConstraints & { latency?: ConstrainDouble } =
    idealSampleRate > 0
      ? { ...lowLatencyBaseAudio, sampleRate: { ideal: idealSampleRate } }
      : lowLatencyBaseAudio;
  const withRateOnlyAudio: MediaTrackConstraints =
    idealSampleRate > 0 ? { ...baseAudio, sampleRate: { ideal: idealSampleRate } } : baseAudio;

  const candidates: MediaStreamConstraints[] = cleanId
    ? [
        {
          audio: { ...withRateAudio, deviceId: { exact: cleanId }, channelCount: { ideal: 2 } },
          video: false,
        },
        {
          audio: { ...lowLatencyBaseAudio, deviceId: { exact: cleanId }, channelCount: { ideal: 2 } },
          video: false,
        },
        {
          audio: { ...withRateOnlyAudio, deviceId: { exact: cleanId }, channelCount: { ideal: 2 } },
          video: false,
        },
        {
          audio: { ...baseAudio, deviceId: { exact: cleanId }, channelCount: { ideal: 2 } },
          video: false,
        },
        {
          audio: { ...baseAudio, deviceId: { exact: cleanId } },
          video: false,
        },
        {
          audio: { ...baseAudio, deviceId: cleanId, channelCount: { ideal: 2 } },
          video: false,
        },
      ]
    : [
        {
          audio: { ...withRateAudio, channelCount: { ideal: 2 } },
          video: false,
        },
        {
          audio: { ...lowLatencyBaseAudio, channelCount: { ideal: 2 } },
          video: false,
        },
        {
          audio: { ...withRateOnlyAudio, channelCount: { ideal: 2 } },
          video: false,
        },
        {
          audio: { ...baseAudio, channelCount: { ideal: 2 } },
          video: false,
        },
        {
          audio: { ...baseAudio },
          video: false,
        },
      ];

  let lastError: unknown = null;
  let acquired: MediaStream | null = null;
  for (const constraints of candidates) {
    try {
      acquired = await mediaDevices.getUserMedia(constraints);
      break;
    } catch (err) {
      lastError = err;
      const errName = (err as { name?: string })?.name;
      if (errName === 'NotAllowedError' || errName === 'SecurityError') {
        throw err;
      }
    }
  }
  if (!acquired) {
    throw lastError instanceof Error
      ? lastError
      : new Error('No se pudo abrir la entrada de audio seleccionada.');
  }

  // Best-effort post-acquire latency minimization if driver capability exposes a lower floor
  const track = acquired.getAudioTracks?.()?.[0];
  if (track && typeof track.applyConstraints === 'function') {
    try {
      const caps = track.getCapabilities?.() as
        | (MediaTrackCapabilities & { latency?: { min?: number; max?: number } })
        | undefined;
      const settings = track.getSettings?.() as
        | (MediaTrackSettings & { latency?: number })
        | undefined;
      if (caps?.latency && typeof caps.latency.min === 'number' && Number.isFinite(caps.latency.min)) {
        const currentLat =
          typeof settings?.latency === 'number' && Number.isFinite(settings.latency)
            ? settings.latency
            : Number.POSITIVE_INFINITY;
        if (currentLat > caps.latency.min + 0.0002) {
          await track.applyConstraints({
            latency: { ideal: caps.latency.min },
          } as MediaTrackConstraints);
        }
      }
    } catch {
      // Ignore if track rejects post-acquire latency update
    }
  }

  return acquired;
}

const DIAGNOSTIC_OUTPUT_TIMESTAMP_NOTE =
  'Dato diagnóstico (ctx.currentTime - getOutputTimestamp().contextTime) derivado de relojes de API Web Audio; NO representa RTL físico directo.';

function readBrowserApiEstimates(
  ctx: AudioContext,
  track: MediaStreamTrack | undefined,
  sampleRate: number
): BrowserApiLatencyEstimate {
  const rawBase = (ctx as { baseLatency?: number }).baseLatency;
  let baseLatencyMs: number | null = null;
  let baseLatencyUnavailableReason: string | null = null;
  if (typeof rawBase === 'number' && Number.isFinite(rawBase) && rawBase >= 0) {
    baseLatencyMs = rawBase * 1000;
  } else {
    baseLatencyUnavailableReason =
      typeof rawBase === 'undefined'
        ? 'AudioContext.baseLatency no está expuesto por el navegador'
        : `AudioContext.baseLatency devolvió un valor no utilizable (${String(rawBase)})`;
  }

  const rawCurrentTime = ctx.currentTime;
  const contextCurrentTimeSec =
    typeof rawCurrentTime === 'number' && Number.isFinite(rawCurrentTime) && rawCurrentTime >= 0
      ? rawCurrentTime
      : null;

  let outputTimestamp: OutputTimestampTelemetry = {
    available: false,
    valid: false,
    contextTime: null,
    performanceTime: null,
    reason: 'AudioContext.getOutputTimestamp() no está disponible en este navegador',
  };
  let currentTimeMinusOutputTimestampContextTimeMs: number | null = null;

  if (typeof ctx.getOutputTimestamp === 'function') {
    try {
      const ts = ctx.getOutputTimestamp();
      if (
        ts &&
        typeof ts.contextTime === 'number' &&
        typeof ts.performanceTime === 'number' &&
        Number.isFinite(ts.contextTime) &&
        Number.isFinite(ts.performanceTime)
      ) {
        if (ts.contextTime === 0 && ts.performanceTime === 0) {
          outputTimestamp = {
            available: true,
            valid: false,
            contextTime: null,
            performanceTime: null,
            reason:
              'getOutputTimestamp() devolvió 0/0 (reloj de salida aún no disponible o no reportado por el backend)',
          };
        } else {
          outputTimestamp = {
            available: true,
            valid: true,
            contextTime: ts.contextTime,
            performanceTime: ts.performanceTime,
            reason: null,
          };
          if (contextCurrentTimeSec !== null) {
            const deltaMs = (contextCurrentTimeSec - ts.contextTime) * 1000;
            if (Number.isFinite(deltaMs)) {
              currentTimeMinusOutputTimestampContextTimeMs = deltaMs;
            }
          }
        }
      } else {
        outputTimestamp = {
          available: true,
          valid: false,
          contextTime: null,
          performanceTime: null,
          reason: 'getOutputTimestamp() devolvió valores no numéricos o no finitos',
        };
      }
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err ?? 'Error desconocido');
      outputTimestamp = {
        available: true,
        valid: false,
        contextTime: null,
        performanceTime: null,
        reason: `getOutputTimestamp() lanzó error: ${detail}`,
      };
    }
  }

  const rawOut = (ctx as { outputLatency?: number }).outputLatency;
  let outputLatencyMs: number | null = null;
  let outputLatencySource: BrowserApiLatencyEstimate['outputLatencySource'] = 'unavailable';
  let outputLatencyUnavailableReason: string | null = null;

  // Prefer AudioContext.outputLatency only when strictly > 0; when 0 or missing, fall back to getOutputTimestamp()
  if (typeof rawOut === 'number' && Number.isFinite(rawOut) && rawOut > 0) {
    outputLatencyMs = rawOut * 1000;
    outputLatencySource = 'outputLatency';
  } else if (
    outputTimestamp.valid &&
    currentTimeMinusOutputTimestampContextTimeMs !== null &&
    currentTimeMinusOutputTimestampContextTimeMs >= 0 &&
    currentTimeMinusOutputTimestampContextTimeMs < 1000
  ) {
    outputLatencyMs = currentTimeMinusOutputTimestampContextTimeMs;
    outputLatencySource = 'getOutputTimestamp-fallback';
  } else {
    outputLatencyUnavailableReason =
      typeof rawOut === 'undefined'
        ? 'AudioContext.outputLatency no está expuesto y getOutputTimestamp() no entregó un valor utilizable'
        : rawOut === 0
          ? 'AudioContext.outputLatency devolvió 0 (no informado por el backend) y getOutputTimestamp() no entregó un valor utilizable'
          : `AudioContext.outputLatency devolvió un valor no utilizable (${String(rawOut)}) y getOutputTimestamp() no entregó un valor utilizable`;
  }

  let captureLatencyMs: number | null = null;
  let reportedInputSampleRate: number | null = null;
  if (track && typeof track.getSettings === 'function') {
    try {
      const settings = track.getSettings() as MediaTrackSettings & { latency?: number };
      if (
        typeof settings.latency === 'number' &&
        Number.isFinite(settings.latency) &&
        settings.latency >= 0
      ) {
        captureLatencyMs = settings.latency * 1000;
      }
      if (typeof settings.sampleRate === 'number' && Number.isFinite(settings.sampleRate)) {
        reportedInputSampleRate = settings.sampleRate;
      }
    } catch {
      // ignore
    }
  }

  const sampleRateMismatch =
    reportedInputSampleRate !== null &&
    sampleRate > 0 &&
    Math.abs(reportedInputSampleRate - sampleRate) >= 1;

  const timestampPerfMs =
    typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : null;

  return {
    baseLatencyMs,
    baseLatencyUnavailableReason,
    outputLatencyMs,
    outputLatencySource,
    outputLatencyUnavailableReason,
    outputTimestamp,
    contextCurrentTimeSec,
    currentTimeMinusOutputTimestampContextTimeMs,
    currentTimeMinusOutputTimestampNote: DIAGNOSTIC_OUTPUT_TIMESTAMP_NOTE,
    captureLatencyMs,
    reportedInputSampleRate,
    reportedAudioContextSampleRate: sampleRate > 0 ? sampleRate : null,
    sampleRateMismatch,
    contextState: ctx?.state ?? null,
    timestampPerfMs,
  };
}

function readInputStreamInfo(
  stream: MediaStream | null,
  track: MediaStreamTrack | undefined,
  options: {
    inputDeviceId: string;
    inputDeviceLabel: string;
    inputChannelIndex: number;
  }
): InputStreamDiagnosticInfo {
  let channelCount: number | null = null;
  let reportedSampleRate: number | null = null;
  let reportedLatencyMs: number | null = null;
  if (track && typeof track.getSettings === 'function') {
    try {
      const settings = track.getSettings() as MediaTrackSettings & { latency?: number };
      if (typeof settings.channelCount === 'number' && Number.isFinite(settings.channelCount)) {
        channelCount = settings.channelCount;
      }
      if (typeof settings.sampleRate === 'number' && Number.isFinite(settings.sampleRate)) {
        reportedSampleRate = settings.sampleRate;
      }
      if (
        typeof settings.latency === 'number' &&
        Number.isFinite(settings.latency) &&
        settings.latency >= 0
      ) {
        reportedLatencyMs = settings.latency * 1000;
      }
    } catch {
      // ignore
    }
  }

  return {
    selectedInputDeviceId: options.inputDeviceId,
    selectedInputDeviceLabel: options.inputDeviceLabel,
    inputChannelIndex: options.inputChannelIndex,
    streamId: stream?.id ?? null,
    trackId: track?.id ?? null,
    trackLabel: track?.label ?? null,
    trackReadyState: track?.readyState ?? 'unknown',
    channelCount,
    reportedSampleRate,
    reportedLatencyMs,
  };
}

function buildConcurrentStreamsInfo(
  options: PhysicalLoopbackMeasureOptions,
  diagnosticStreamsOpen: number,
  acquisitionMode: SharedMediaStreamAcquisitionMode = 'independent-diagnostic-stream'
): ConcurrentStreamsDiagnosticInfo {
  const liveEngineIds = options.getEngineOpenStreamIds?.() ?? options.engineOpenStreamIds;
  const engineOpenStreamIds = liveEngineIds
    ? Array.from(new Set(liveEngineIds.filter(Boolean)))
    : [];
  const verifiableByBrowser =
    liveEngineIds !== undefined || acquisitionMode === 'shared-engine-stream';
  const engineForSelected =
    typeof options.engineStreamsForSelectedDeviceCount === 'number'
      ? Math.max(0, options.engineStreamsForSelectedDeviceCount)
      : acquisitionMode === 'shared-engine-stream'
        ? Math.max(1, engineOpenStreamIds.length)
        : engineOpenStreamIds.length;
  const sameDeviceEngineStreamDetected = engineForSelected > 0;
  const effectiveDiagOpen =
    acquisitionMode === 'shared-engine-stream' ? 0 : diagnosticStreamsOpen;
  const totalObservableStreamsInTab =
    acquisitionMode === 'shared-engine-stream'
      ? Math.max(1, engineOpenStreamIds.length)
      : engineOpenStreamIds.length + effectiveDiagOpen;

  let note: string;
  if (acquisitionMode === 'shared-engine-stream') {
    note = `Reutilizando stream activo de AudioEngine sin duplicar getUserMedia (0 streams diagnósticos independientes; total observable en esta pestaña: ${totalObservableStreamsInTab}). El medidor libera solo su referencia al terminar y nunca detiene tracks del motor.`;
  } else if (!verifiableByBrowser) {
    note =
      'No se recibió inventario de streams de AudioEngine; el navegador tampoco permite enumerar streams abiertos por otras pestañas u otros procesos del sistema.';
  } else if (sameDeviceEngineStreamDetected) {
    note = `Detectado(s) ${engineForSelected} stream(s) de AudioEngine potencialmente sobre el mismo dispositivo físico + ${effectiveDiagOpen} stream diagnóstico independiente (total observable en esta pestaña: ${totalObservableStreamsInTab}). El medidor nunca cierra streams de AudioEngine.`;
  } else {
    note = `0 streams de AudioEngine activos sobre este dispositivo (${engineOpenStreamIds.length} total en AudioEngine) + ${effectiveDiagOpen} stream diagnóstico independiente. Otros procesos del SO no son observables vía Web Audio.`;
  }

  return {
    verifiableByBrowser,
    engineOpenStreamIds,
    engineStreamsForSelectedDeviceCount: engineForSelected,
    sameDeviceEngineStreamDetected,
    diagnosticStreamsOpen: effectiveDiagOpen,
    totalObservableStreamsInTab,
    note,
  };
}

function buildReportWarnings(args: {
  apiEstimate: BrowserApiLatencyEstimate;
  outputDeviceInfo: OutputDeviceDiagnosticInfo;
  concurrentStreams: ConcurrentStreamsDiagnosticInfo;
  stabilization: StabilizationDiagnosticInfo;
  appliedLatencyHint: AudioContextLatencyCategory | null;
  requestedLatencyHint: AudioContextLatencyCategory;
}): string[] {
  const warnings: string[] = [];
  if (args.apiEstimate.sampleRateMismatch) {
    warnings.push(
      `Frecuencia distinta entre MediaStreamTrack (${args.apiEstimate.reportedInputSampleRate} Hz) y AudioContext (${args.apiEstimate.reportedAudioContextSampleRate} Hz): puede existir resampling (SRC) adicional del navegador/SO en captura.`
    );
  }
  if (
    args.concurrentStreams.sameDeviceEngineStreamDetected &&
    args.concurrentStreams.diagnosticStreamsOpen > 0
  ) {
    warnings.push(
      `Stream concurrente detectado en AudioEngine para este dispositivo (${args.concurrentStreams.engineStreamsForSelectedDeviceCount} stream(s) del motor + ${args.concurrentStreams.diagnosticStreamsOpen} stream diagnóstico).`
    );
  }
  if (args.outputDeviceInfo.outputSinkWarning) {
    warnings.push(args.outputDeviceInfo.outputSinkWarning);
  }
  if (!args.stabilization.confirmed && args.stabilization.requestedMs > 0) {
    warnings.push(
      `La estabilización previa de ${args.stabilization.requestedMs} ms no pudo confirmarse plenamente (${args.stabilization.note ?? 'estado incompleto'}).`
    );
  }
  if (args.appliedLatencyHint === 'interactive') {
    warnings.push(
      'Nota metodológica: appliedLatencyHint="interactive" registra el parámetro aceptado por el constructor de AudioContext; no demuestra por sí mismo que el sistema operativo haya reducido el buffering físico.'
    );
  }
  return warnings;
}

function computeAverageCorrelation(summary: PhysicalLoopbackMeasurementSummary | null): number | null {
  if (!summary || summary.trials.length === 0) return null;
  const valid = summary.trials.filter((t) => t.valid);
  const list = valid.length > 0 ? valid : summary.trials;
  let sum = 0;
  let count = 0;
  for (const t of list) {
    if (Number.isFinite(t.correlation) && t.correlation > 0) {
      sum += t.correlation;
      count += 1;
    }
  }
  return count > 0 ? sum / count : null;
}

function stopOwnedDiagnosticStream(
  stream: MediaStream | null,
  engineOpenStreamIds: readonly string[] | undefined
): void {
  if (!stream) return;
  // Absolute safeguard: NEVER stop a MediaStream whose ID matches an active AudioEngine stream
  if (engineOpenStreamIds && stream.id && engineOpenStreamIds.includes(stream.id)) {
    return;
  }
  try {
    for (const track of stream.getTracks()) {
      track.stop();
    }
  } catch {
    // ignore
  }
}

function computeInterRoundStats(roundAverages: Array<number | null>): {
  overallAverageMs: number | null;
  minRoundAverageMs: number | null;
  maxRoundAverageMs: number | null;
  interRoundSpreadMs: number | null;
  interRoundStdDevMs: number | null;
  validRounds: number;
} {
  const validValues = roundAverages.filter(
    (v): v is number => typeof v === 'number' && Number.isFinite(v)
  );
  if (validValues.length === 0) {
    return {
      overallAverageMs: null,
      minRoundAverageMs: null,
      maxRoundAverageMs: null,
      interRoundSpreadMs: null,
      interRoundStdDevMs: null,
      validRounds: 0,
    };
  }
  const sum = validValues.reduce((acc, v) => acc + v, 0);
  const mean = sum / validValues.length;
  const min = Math.min(...validValues);
  const max = Math.max(...validValues);
  const variance =
    validValues.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) / validValues.length;
  return {
    overallAverageMs: mean,
    minRoundAverageMs: min,
    maxRoundAverageMs: max,
    interRoundSpreadMs: max - min,
    interRoundStdDevMs: Math.sqrt(variance),
    validRounds: validValues.length,
  };
}

/**
 * Zero-feedback controller for physical loopback Round-Trip Latency (RTL) diagnostics
 * operating EXCLUSIVELY on C.A.S.E.'s principal AudioContext.
 *
 * Invariants:
 * - NEVER creates or closes an AudioContext (or OfflineAudioContext).
 * - NEVER calls setSinkId on the principal AudioContext.
 * - Uses strictly separated generator (0 inputs -> destination) and capture (input -> zero output -> Gain(0)) processors.
 * - Explicitly discards initial capture samples during stabilization before starting probe emissions.
 * - Releases only its own temporary nodes and diagnostic MediaStream without disturbing AudioEngine.
 */
export class PhysicalLoopbackLatencyTester {
  private active = false;
  private aborted = false;
  private disposed = false;
  private activeCleanups: Array<() => void> = [];
  private rejectPendingWaiters: ((reason: Error) => void) | null = null;

  public isActive(): boolean {
    return this.active;
  }

  public abort(): void {
    if (!this.active) return;
    this.aborted = true;
    this.rejectPendingWaiters?.(new Error('Medición cancelada por el usuario.'));
    this.rejectPendingWaiters = null;
    this.runRegisteredCleanups();
  }

  public dispose(): void {
    this.disposed = true;
    this.abort();
  }

  private registerCleanup(fn: () => void): () => void {
    this.activeCleanups.push(fn);
    return () => {
      const idx = this.activeCleanups.indexOf(fn);
      if (idx >= 0) this.activeCleanups.splice(idx, 1);
      fn();
    };
  }

  private runRegisteredCleanups(): void {
    while (this.activeCleanups.length > 0) {
      const fn = this.activeCleanups.pop();
      try {
        fn?.();
      } catch {
        // ignore cleanup failures
      }
    }
  }

  private sleepCancellable(ms: number): Promise<void> {
    const safeMs = Math.max(0, ms);
    if (safeMs === 0) return Promise.resolve();
    return new Promise((resolve, reject) => {
      if (this.aborted || this.disposed) {
        reject(new Error('Medición cancelada por el usuario.'));
        return;
      }
      const timer = setTimeout(() => {
        this.rejectPendingWaiters = null;
        resolve();
      }, safeMs);
      this.rejectPendingWaiters = (reason: Error) => {
        clearTimeout(timer);
        this.rejectPendingWaiters = null;
        reject(reason);
      };
    });
  }

  private awaitCaptureMessage<T extends LoopbackCaptureOutboundMessage['type']>(
    bridge: CaptureBridge,
    expectedType: T,
    timeoutMs: number,
    timeoutErrorMsg: string,
    trigger: () => void
  ): Promise<Extract<LoopbackCaptureOutboundMessage, { type: T }>> {
    return new Promise((resolve, reject) => {
      if (this.aborted || this.disposed) {
        reject(new Error('Medición cancelada por el usuario.'));
        return;
      }
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        this.rejectPendingWaiters = null;
        reject(new Error(timeoutErrorMsg));
      }, timeoutMs);

      this.rejectPendingWaiters = (reason: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.rejectPendingWaiters = null;
        reject(reason);
      };

      bridge.setOnMessage((msg) => {
        if (settled) return;
        if (msg.type === expectedType) {
          settled = true;
          clearTimeout(timer);
          this.rejectPendingWaiters = null;
          resolve(msg as Extract<LoopbackCaptureOutboundMessage, { type: T }>);
        }
      });

      trigger();
    });
  }

  private awaitGeneratorStarted(
    bridge: GeneratorBridge,
    trialIndex: number,
    timeoutMs: number,
    trigger: () => void
  ): Promise<Extract<LoopbackGeneratorOutboundMessage, { type: 'probeStarted' }>> {
    return new Promise((resolve, reject) => {
      if (this.aborted || this.disposed) {
        reject(new Error('Medición cancelada por el usuario.'));
        return;
      }
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        this.rejectPendingWaiters = null;
        reject(
          new Error(
            'Tiempo de espera agotado iniciando el generador de impulsos en el AudioContext principal.'
          )
        );
      }, timeoutMs);

      this.rejectPendingWaiters = (reason: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.rejectPendingWaiters = null;
        reject(reason);
      };

      bridge.setOnMessage((msg) => {
        if (settled) return;
        if (msg.type === 'probeStarted' && msg.trialIndex === trialIndex) {
          settled = true;
          clearTimeout(timer);
          this.rejectPendingWaiters = null;
          resolve(msg);
        }
      });

      trigger();
    });
  }

  private nextTesterSourceNodeSeq = 1;

  private readMonotonicPerfMs(): number | null {
    return typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : null;
  }

  private async attachGraphOnContext(
    ctx: AudioContext,
    stream: MediaStream,
    options: PhysicalLoopbackMeasureOptions
  ): Promise<BoundLoopbackGraph> {
    const actualSampleRate = ctx.sampleRate || 48000;
    const sourceNode = ctx.createMediaStreamSource(stream);
    const testerSourceCreatedAtIso = new Date().toISOString();
    const testerSourceBoundPerfMs = this.readMonotonicPerfMs();
    const testerSourceLogicalId = `ms-src-tester-${this.nextTesterSourceNodeSeq++}`;
    try {
      sourceNode.channelCountMode = 'max';
      sourceNode.channelInterpretation = 'discrete';
    } catch {
      // ignore readonly mock properties
    }

    let silentSinkGain: GainNode | null = null;
    if (typeof ctx.createGain === 'function') {
      silentSinkGain = ctx.createGain();
      try {
        silentSinkGain.gain.value = 0;
      } catch {
        // ignore readonly mock
      }
      silentSinkGain.connect(ctx.destination);
    }

    let executionMode: PhysicalLoopbackExecutionMode = 'audioworklet';
    let workletQuantumFrames = 128;
    let generatorDetectorOffsetSamples = 0;
    let generatorBridge: GeneratorBridge | null = null;
    let captureBridge: CaptureBridge | null = null;
    let testerWorkletReadyPerfMs: number | null = null;
    let testerWorkletReadyUnavailableReason: string | null = null;
    let testerGraphBoundPerfMs: number | null = null;
    let testerKnownConnections: string[] = [];

    if (
      (typeof options.createWorkletNode === 'function' ||
        typeof AudioWorkletNode !== 'undefined') &&
      ctx.audioWorklet &&
      typeof ctx.audioWorklet.addModule === 'function'
    ) {
      try {
        const moduleUrl = options.workletModuleUrl ?? defaultLoopbackWorkletUrl;
        await ensureLoopbackWorkletModuleLoaded(ctx, moduleUrl);

        const genNodeOptions: AudioWorkletNodeOptions = {
          numberOfInputs: 0,
          numberOfOutputs: 1,
          outputChannelCount: [2],
          channelCount: 2,
          channelCountMode: 'explicit',
          channelInterpretation: 'discrete',
        };
        const capNodeOptions: AudioWorkletNodeOptions = {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [2],
          channelCount: 2,
          channelCountMode: 'explicit',
          channelInterpretation: 'discrete',
        };

        const generatorNode = options.createWorkletNode
          ? options.createWorkletNode(ctx, LOOPBACK_GENERATOR_PROCESSOR_NAME, genNodeOptions)
          : new AudioWorkletNode(ctx, LOOPBACK_GENERATOR_PROCESSOR_NAME, genNodeOptions);
        const captureNode = options.createWorkletNode
          ? options.createWorkletNode(ctx, LOOPBACK_CAPTURE_PROCESSOR_NAME, capNodeOptions)
          : new AudioWorkletNode(ctx, LOOPBACK_CAPTURE_PROCESSOR_NAME, capNodeOptions);
        testerWorkletReadyPerfMs = this.readMonotonicPerfMs();
        testerWorkletReadyUnavailableReason = null;

        // Generator connects ONLY to principal ctx.destination; NEVER receives microphone input
        generatorNode.connect(ctx.destination);

        // Capture receives ONLY MediaStreamSource and outputs digital ZERO into Gain(0) -> destination
        sourceNode.connect(captureNode);
        if (silentSinkGain) {
          captureNode.connect(silentSinkGain);
          testerKnownConnections = [
            'MediaStreamAudioSourceNode -> AudioWorkletNode(case-loopback-capture-processor) -> silentSinkGain(gain=0) -> ctx.destination',
          ];
        } else {
          captureNode.connect(ctx.destination);
          testerKnownConnections = [
            'MediaStreamAudioSourceNode -> AudioWorkletNode(case-loopback-capture-processor) -> ctx.destination',
          ];
        }
        testerGraphBoundPerfMs = this.readMonotonicPerfMs();

        generatorBridge = {
          post: (msg) => generatorNode.port.postMessage(msg),
          setOnMessage: (handler) => {
            generatorNode.port.onmessage = (ev: MessageEvent<LoopbackGeneratorOutboundMessage>) => {
              if (ev?.data) handler(ev.data);
            };
          },
          dispose: () => {
            try {
              generatorNode.port.onmessage = null;
              generatorNode.disconnect();
            } catch {
              // ignore
            }
          },
        };

        captureBridge = {
          post: (msg) => captureNode.port.postMessage(msg),
          setOnMessage: (handler) => {
            captureNode.port.onmessage = (ev: MessageEvent<LoopbackCaptureOutboundMessage>) => {
              if (ev?.data) handler(ev.data);
            };
          },
          dispose: () => {
            try {
              captureNode.port.onmessage = null;
              captureNode.disconnect();
            } catch {
              // ignore
            }
          },
        };

        executionMode = 'audioworklet';
        workletQuantumFrames = 128;
        generatorDetectorOffsetSamples = 0;
      } catch {
        generatorBridge = null;
        captureBridge = null;
        testerWorkletReadyPerfMs = null;
        testerWorkletReadyUnavailableReason =
          'AudioWorklet del tester no disponible o falló (fallback a ScriptProcessorNode)';
      }
    } else {
      testerWorkletReadyPerfMs = null;
      testerWorkletReadyUnavailableReason =
        'AudioWorklet API no disponible en el AudioContext del tester (fallback a ScriptProcessorNode)';
    }

    if (!generatorBridge || !captureBridge) {
      if (typeof ctx.createScriptProcessor !== 'function') {
        try {
          sourceNode.disconnect();
        } catch {
          // ignore
        }
        try {
          silentSinkGain?.disconnect();
        } catch {
          // ignore
        }
        throw new Error(
          'No se pudo inicializar el par AudioWorklet ni ScriptProcessorNode en el AudioContext principal.'
        );
      }

      const blockSize = 256;
      let genScript: ScriptProcessorNode;
      try {
        genScript = ctx.createScriptProcessor(blockSize, 0, 2);
      } catch {
        genScript = ctx.createScriptProcessor(blockSize, 1, 2);
      }
      const capScript = ctx.createScriptProcessor(blockSize, 2, 2);

      let onGenOutbound: ((msg: LoopbackGeneratorOutboundMessage) => void) | null = null;
      let onCapOutbound: ((msg: LoopbackCaptureOutboundMessage) => void) | null = null;

      const genCore = new LoopbackGeneratorProcessorCore(actualSampleRate, (msg) => {
        onGenOutbound?.(msg);
      });
      const capCore = new LoopbackCaptureProcessorCore(actualSampleRate, (msg) => {
        onCapOutbound?.(msg);
      });

      let genFrameCursor = Math.round((ctx.currentTime || 0) * actualSampleRate);
      let capFrameCursor = genFrameCursor;

      genScript.onaudioprocess = (ev) => {
        const outBuf = ev.outputBuffer;
        const outBus: Float32Array[] = [];
        for (let c = 0; c < outBuf.numberOfChannels; c++) {
          outBus.push(outBuf.getChannelData(c));
        }
        const pbTime = (ev as { playbackTime?: number }).playbackTime;
        const frame =
          typeof pbTime === 'number' && Number.isFinite(pbTime)
            ? Math.round(pbTime * actualSampleRate)
            : genFrameCursor;
        genCore.process(outBus, outBuf.length, ctx.currentTime || 0, frame);
        genFrameCursor += outBuf.length;
      };

      capScript.onaudioprocess = (ev) => {
        const inBuf = ev.inputBuffer;
        const outBuf = ev.outputBuffer;
        const inBus: Float32Array[] = [];
        for (let c = 0; c < inBuf.numberOfChannels; c++) {
          inBus.push(inBuf.getChannelData(c));
        }
        const outBus: Float32Array[] = [];
        for (let c = 0; c < outBuf.numberOfChannels; c++) {
          outBus.push(outBuf.getChannelData(c));
        }
        const pbTime = (ev as { playbackTime?: number }).playbackTime;
        const frame =
          typeof pbTime === 'number' && Number.isFinite(pbTime)
            ? Math.round(pbTime * actualSampleRate)
            : capFrameCursor;
        capCore.process(inBus, outBus, outBuf.length, ctx.currentTime || 0, frame);
        capFrameCursor += outBuf.length;
      };

      genScript.connect(ctx.destination);
      sourceNode.connect(capScript);
      if (silentSinkGain) {
        capScript.connect(silentSinkGain);
        testerKnownConnections = [
          'MediaStreamAudioSourceNode -> ScriptProcessorNode(capture) -> silentSinkGain(gain=0) -> ctx.destination',
        ];
      } else {
        capScript.connect(ctx.destination);
        testerKnownConnections = [
          'MediaStreamAudioSourceNode -> ScriptProcessorNode(capture) -> ctx.destination',
        ];
      }
      testerGraphBoundPerfMs = this.readMonotonicPerfMs();

      executionMode = 'scriptprocessor-fallback';
      workletQuantumFrames = blockSize;
      generatorDetectorOffsetSamples = blockSize;

      generatorBridge = {
        post: (msg) => genCore.handleMessage(msg),
        setOnMessage: (handler) => {
          onGenOutbound = handler;
        },
        dispose: () => {
          try {
            genCore.handleMessage({ type: 'dispose' });
            genScript.onaudioprocess = null;
            genScript.disconnect();
          } catch {
            // ignore
          }
        },
      };

      captureBridge = {
        post: (msg) => capCore.handleMessage(msg),
        setOnMessage: (handler) => {
          onCapOutbound = handler;
        },
        dispose: () => {
          try {
            capCore.handleMessage({ type: 'dispose' });
            capScript.onaudioprocess = null;
            capScript.disconnect();
          } catch {
            // ignore
          }
        },
      };
    }

    let nodesDisposed = false;
    const activeGen = generatorBridge;
    const activeCap = captureBridge;

    const disposeNodesOnly = () => {
      if (nodesDisposed) return;
      nodesDisposed = true;
      try {
        activeGen.post({ type: 'abort' });
        activeGen.post({ type: 'dispose' });
      } catch {
        // ignore
      }
      try {
        activeCap.post({ type: 'abort' });
        activeCap.post({ type: 'dispose' });
      } catch {
        // ignore
      }
      activeGen.dispose();
      activeCap.dispose();
      try {
        sourceNode.disconnect();
      } catch {
        // ignore
      }
      try {
        silentSinkGain?.disconnect();
      } catch {
        // ignore
      }
    };

    return {
      ctx,
      sampleRate: actualSampleRate,
      executionMode,
      workletQuantumFrames,
      generatorDetectorOffsetSamples,
      sourceNode,
      silentSinkGain,
      generatorBridge: activeGen,
      captureBridge: activeCap,
      disposeNodesOnly,
      testerSourceLogicalId,
      testerSourceCreatedAtIso,
      testerSourceBoundPerfMs,
      testerWorkletReadyPerfMs,
      testerWorkletReadyUnavailableReason,
      testerGraphBoundPerfMs,
      testerKnownConnections,
      streamId: stream.id ?? null,
      deviceId: options.inputDeviceId ?? null,
    };
  }

  private resolveOutputDeviceInfo(
    ctx: AudioContext,
    options: PhysicalLoopbackMeasureOptions
  ): OutputDeviceDiagnosticInfo {
    const outputDeviceId = options.outputDeviceId ?? 'default';
    const outputDeviceLabel = options.outputDeviceLabel ?? 'Salida predeterminada del sistema';
    const sinkInfo = ctx as AudioContext & { sinkId?: unknown };
    const effectiveSinkId = typeof sinkInfo?.sinkId === 'string' ? sinkInfo.sinkId : null;
    const outputSinkApplied =
      options.outputSinkApplied ??
      (outputDeviceId === 'default' || effectiveSinkId === outputDeviceId);
    const outputSinkWarning =
      options.outputSinkWarning ??
      (!outputSinkApplied && outputDeviceId !== 'default'
        ? `El navegador mantiene la salida predeterminada del sistema porque AudioContext.setSinkId() no aplicó "${outputDeviceLabel}". Verificá que "${outputDeviceLabel}" sea el dispositivo predeterminado de Windows.`
        : null);
    const usingDefaultSystemOutput =
      outputDeviceId === 'default' || !outputSinkApplied;

    return {
      requestedOutputDeviceId: outputDeviceId,
      requestedOutputDeviceLabel: outputDeviceLabel,
      availableOutputDevicesCount:
        typeof options.availableOutputDevicesCount === 'number'
          ? options.availableOutputDevicesCount
          : null,
      usingDefaultSystemOutput,
      outputSinkApplied,
      outputSinkWarning,
    };
  }

  private buildFailureReport(args: {
    ctx: AudioContext | null | undefined;
    stream: MediaStream | null;
    options: PhysicalLoopbackMeasureOptions;
    experimentMode: PhysicalLoopbackExperimentMode;
    roundIndex?: number;
    diagnosticStreamsOpen: number;
    streamAcquisitionMode?: SharedMediaStreamAcquisitionMode;
    streamReuseFallbackReason?: string | null;
    streamConsumerCountAtCapture?: number;
    stabilization: StabilizationDiagnosticInfo;
    error: string;
    executionMode?: PhysicalLoopbackExecutionMode;
    workletQuantumFrames?: number;
    measurement?: PhysicalLoopbackMeasurementSummary | null;
  }): PhysicalLoopbackReport {
    const ctx = args.ctx ?? undefined;
    const actualSampleRate =
      ctx?.sampleRate && Number.isFinite(ctx.sampleRate) ? ctx.sampleRate : 0;
    const performanceProfile = args.options.performanceProfile ?? 'balanced';
    const requestedLatencyHint = args.options.requestedLatencyHint ?? 'balanced';
    const appliedLatencyHint = args.options.appliedLatencyHint ?? null;
    const audioBackend = args.options.audioBackend ?? 'audioworklet';
    const inputDeviceId = args.options.inputDeviceId ?? 'default';
    const inputDeviceLabel = args.options.inputDeviceLabel ?? 'Entrada seleccionada';
    const inputChannelIndex = Math.max(0, Math.floor(args.options.inputChannelIndex ?? 0));
    const outputChannelIndex = Math.max(0, Math.floor(args.options.outputChannelIndex ?? 0));
    const streamAcquisitionMode: SharedMediaStreamAcquisitionMode =
      args.streamAcquisitionMode ?? 'independent-diagnostic-stream';
    const outputDeviceInfo = ctx
      ? this.resolveOutputDeviceInfo(ctx, args.options)
      : {
          requestedOutputDeviceId: args.options.outputDeviceId ?? 'default',
          requestedOutputDeviceLabel:
            args.options.outputDeviceLabel ?? 'Salida predeterminada del sistema',
          availableOutputDevicesCount:
            typeof args.options.availableOutputDevicesCount === 'number'
              ? args.options.availableOutputDevicesCount
              : null,
          usingDefaultSystemOutput: true,
          outputSinkApplied: args.options.outputSinkApplied ?? false,
          outputSinkWarning: args.options.outputSinkWarning ?? null,
        };
    const track = args.stream?.getAudioTracks?.()[0];
    const apiEstimate = ctx
      ? readBrowserApiEstimates(ctx, track, actualSampleRate)
      : {
          baseLatencyMs: null,
          baseLatencyUnavailableReason: 'AudioContext no inicializado',
          outputLatencyMs: null,
          outputLatencySource: 'unavailable' as const,
          outputLatencyUnavailableReason: 'AudioContext no inicializado',
          outputTimestamp: {
            available: false,
            valid: false,
            contextTime: null,
            performanceTime: null,
            reason: 'AudioContext no inicializado',
          },
          contextCurrentTimeSec: null,
          currentTimeMinusOutputTimestampContextTimeMs: null,
          currentTimeMinusOutputTimestampNote: DIAGNOSTIC_OUTPUT_TIMESTAMP_NOTE,
          captureLatencyMs: null,
          reportedInputSampleRate: null,
          reportedAudioContextSampleRate: null,
          sampleRateMismatch: false,
        };
    const inputStreamInfo = readInputStreamInfo(args.stream, track, {
      inputDeviceId,
      inputDeviceLabel,
      inputChannelIndex,
    });
    const concurrentStreams = buildConcurrentStreamsInfo(
      args.options,
      args.diagnosticStreamsOpen,
      streamAcquisitionMode
    );
    const warnings = buildReportWarnings({
      apiEstimate,
      outputDeviceInfo,
      concurrentStreams,
      stabilization: args.stabilization,
      appliedLatencyHint,
      requestedLatencyHint,
    });

    return {
      reportId: makeReportId(args.experimentMode),
      status: 'MEDICIÓN INVÁLIDA',
      measuredAtIso: new Date().toISOString(),
      experimentMode: args.experimentMode,
      roundIndex: args.roundIndex,
      audioContextOrigin: 'principal',
      usedTemporaryAudioContext: false,
      audioContextLogicalId: getLogicalAudioContextId(ctx),
      performanceProfile,
      requestedLatencyHint,
      appliedLatencyHint,
      audioBackend,
      workletQuantumFrames:
        args.workletQuantumFrames ??
        (audioBackend === 'scriptprocessor-fallback' ? 256 : 128),
      contextState: ctx?.state ?? 'uninitialized',
      inputDeviceId,
      inputDeviceLabel,
      inputChannelIndex,
      outputDeviceId: outputDeviceInfo.requestedOutputDeviceId,
      outputDeviceLabel: outputDeviceInfo.requestedOutputDeviceLabel,
      outputChannelIndex,
      outputSinkApplied: outputDeviceInfo.outputSinkApplied,
      outputSinkWarning: outputDeviceInfo.outputSinkWarning,
      outputDeviceInfo,
      inputStreamInfo,
      streamAcquisitionMode,
      streamReuseFallbackReason: args.streamReuseFallbackReason ?? null,
      streamConsumerCountAtCapture: args.streamConsumerCountAtCapture,
      concurrentStreams,
      stabilization: args.stabilization,
      sampleRate: actualSampleRate,
      executionMode:
        args.executionMode ??
        (audioBackend === 'scriptprocessor-fallback'
          ? 'scriptprocessor-fallback'
          : 'audioworklet'),
      averageCorrelation: null,
      apiEstimate,
      testerBoundMediaStreamSourceCount: args.stream ? 1 : 0,
      measurement: args.measurement ?? null,
      warnings,
      error: args.error,
    };
  }

  private async runPassOnBoundGraph(args: {
    graph: BoundLoopbackGraph;
    stream: MediaStream;
    options: PhysicalLoopbackMeasureOptions;
    experimentMode: PhysicalLoopbackExperimentMode;
    roundIndex?: number;
    totalRounds?: number;
    runStabilizationDiscard: boolean;
    stabilizationWindowMs: number;
    diagnosticStreamsOpen: number;
    streamAcquisitionMode?: SharedMediaStreamAcquisitionMode;
    streamReuseFallbackReason?: string | null;
    streamConsumerCountAtCapture?: number;
  }): Promise<PhysicalLoopbackReport> {
    const {
      graph,
      stream,
      options,
      experimentMode,
      roundIndex,
      totalRounds,
      runStabilizationDiscard,
      stabilizationWindowMs,
    } = args;
    const streamAcquisitionMode: SharedMediaStreamAcquisitionMode =
      args.streamAcquisitionMode ?? 'independent-diagnostic-stream';
    const streamReuseFallbackReason = args.streamReuseFallbackReason ?? null;
    const streamConsumerCountAtCapture = args.streamConsumerCountAtCapture;
    const ctx = graph.ctx;
    const actualSampleRate = ctx.sampleRate || graph.sampleRate;
    const performanceProfile = options.performanceProfile ?? 'balanced';
    const requestedLatencyHint = options.requestedLatencyHint ?? 'balanced';
    const appliedLatencyHint = options.appliedLatencyHint ?? null;
    const audioBackend = options.audioBackend ?? 'audioworklet';
    const inputDeviceId = options.inputDeviceId ?? 'default';
    const inputDeviceLabel = options.inputDeviceLabel ?? 'Entrada seleccionada';
    const inputChannelIndex = Math.max(0, Math.floor(options.inputChannelIndex ?? 0));
    const outputChannelIndex = Math.max(0, Math.floor(options.outputChannelIndex ?? 0));
    const trialCount = Math.max(3, Math.min(8, Math.round(options.trialCount ?? 5)));
    const outputGain = Math.max(0.05, Math.min(0.75, options.outputGain ?? 0.35));
    const probeDurationMs = Math.max(20, Math.min(80, options.probeDurationMs ?? 45));
    const captureWindowMs = Math.max(220, Math.min(550, options.captureWindowMs ?? 360));
    const interTrialPauseMs = Math.max(10, Math.min(200, options.interTrialPauseMs ?? 55));

    const emitProgress = (progress: PhysicalLoopbackProgress) => {
      options.onProgress?.({
        ...progress,
        roundIndex,
        totalRounds,
      });
    };

    const outputDeviceInfo = this.resolveOutputDeviceInfo(ctx, options);
    const primaryTrack = stream.getAudioTracks()[0];
    const preStabilizationApiEstimate = readBrowserApiEstimates(ctx, primaryTrack, actualSampleRate);
    const apiEstimate = preStabilizationApiEstimate;
    const inputStreamInfo = readInputStreamInfo(stream, primaryTrack, {
      inputDeviceId,
      inputDeviceLabel,
      inputChannelIndex,
    });
    const concurrentStreams = buildConcurrentStreamsInfo(
      options,
      args.diagnosticStreamsOpen,
      streamAcquisitionMode
    );

    if (options.safetyCheck) {
      const safety = options.safetyCheck();
      if (!safety.safe) {
        throw new Error(
          safety.reason ?? 'Condiciones de seguridad del motor principal no cumplidas.'
        );
      }
    }

    // Step 1: Post-resume/post-connect stabilization & explicit initial-sample discard
    let stabilization: StabilizationDiagnosticInfo;
    let stabilizationStartPerfMs: number | null = null;
    let stabilizationDonePerfMs: number | null = null;
    let stabilizationUnavailableReason: string | null = null;
    if (runStabilizationDiscard) {
      emitProgress({
        phase: 'stabilizing',
        completedTrials: 0,
        totalTrials: trialCount,
        currentTrialIndex: 0,
        stabilizationTargetMs: stabilizationWindowMs,
        discardedSamples: 0,
      });

      const targetDiscardSamples =
        stabilizationWindowMs > 0
          ? Math.max(128, Math.round((stabilizationWindowMs / 1000) * actualSampleRate))
          : 0;

      const tStartMs =
        typeof performance !== 'undefined' && typeof performance.now === 'function'
          ? performance.now()
          : Date.now();
      stabilizationStartPerfMs = this.readMonotonicPerfMs();

      const stabilMsg = await this.awaitCaptureMessage(
        graph.captureBridge,
        'stabilizationComplete',
        Math.max(3000, stabilizationWindowMs + 2200),
        `El grafo de captura no entregó audio durante la ventana de estabilización de ${stabilizationWindowMs} ms. Verificá que el AudioContext esté en running y la entrada activa.`,
        () => {
          graph.captureBridge.post({
            type: 'startStabilization',
            sampleCount: targetDiscardSamples,
            inputChannelIndex,
          });
        }
      );

      const tEndMs =
        typeof performance !== 'undefined' && typeof performance.now === 'function'
          ? performance.now()
          : Date.now();
      stabilizationDonePerfMs = this.readMonotonicPerfMs();
      if (stabilizationStartPerfMs === null || stabilizationDonePerfMs === null) {
        stabilizationUnavailableReason = 'performance.now() no disponible en este entorno';
      }

      const elapsedMs = Math.max(0, tEndMs - tStartMs);
      const trackLive =
        !primaryTrack || !primaryTrack.readyState || primaryTrack.readyState === 'live';
      const ctxRunning = ctx.state === 'running';
      const busOk = stabilMsg.hadInputSignalBus && stabilMsg.inputChannelCount > 0;
      const samplesOk = stabilMsg.discardedSamples >= targetDiscardSamples;
      const confirmed = ctxRunning && trackLive && busOk && samplesOk;

      let note: string | null = null;
      if (!ctxRunning) {
        note = `AudioContext en estado "${ctx.state}" al completar la estabilización.`;
      } else if (!trackLive) {
        note = `MediaStreamTrack en estado "${primaryTrack?.readyState ?? 'unknown'}".`;
      } else if (!busOk) {
        note = 'El grafo de captura no entregó canales activos durante la estabilización.';
      } else if (!samplesOk) {
        note = `Solo se descartaron ${stabilMsg.discardedSamples} de ${targetDiscardSamples} muestras solicitadas.`;
      }

      stabilization = {
        requestedMs: stabilizationWindowMs,
        effectiveElapsedMs: elapsedMs,
        confirmed,
        audioContextState: ctx.state,
        trackReadyState: primaryTrack?.readyState ?? 'unknown',
        discardedSamples: stabilMsg.discardedSamples,
        blocksProcessed: stabilMsg.blocksProcessed,
        hadInputSignalBus: stabilMsg.hadInputSignalBus,
        inputChannelCount: stabilMsg.inputChannelCount,
        firstTrialStartIso: null,
        note,
      };

      if (!confirmed) {
        return this.buildFailureReport({
          ctx,
          stream,
          options,
          experimentMode,
          roundIndex,
          diagnosticStreamsOpen: args.diagnosticStreamsOpen,
          streamAcquisitionMode,
          streamReuseFallbackReason,
          streamConsumerCountAtCapture,
          stabilization,
          executionMode: graph.executionMode,
          workletQuantumFrames: graph.workletQuantumFrames,
          error:
            note ??
            'La ruta de audio no confirmó operación estable tras la ventana de estabilización.',
        });
      }
    } else {
      const trackLive =
        !primaryTrack || !primaryTrack.readyState || primaryTrack.readyState === 'live';
      stabilizationUnavailableReason =
        'Ventana de estabilización omitida (runStabilizationDiscard=false)';
      stabilization = {
        requestedMs: 0,
        effectiveElapsedMs: 0,
        confirmed: ctx.state === 'running' && trackLive,
        audioContextState: ctx.state,
        trackReadyState: primaryTrack?.readyState ?? 'unknown',
        discardedSamples: 0,
        blocksProcessed: 0,
        hadInputSignalBus: true,
        inputChannelCount: inputStreamInfo.channelCount ?? 0,
        firstTrialStartIso: null,
        note: 'Ronda continua sobre el mismo grafo ya estabilizado.',
      };
    }

    // Step 2: Pre-flight silent noise floor & stream channel verification
    emitProgress({
      phase: 'noise-check',
      completedTrials: 0,
      totalTrials: trialCount,
      currentTrialIndex: 0,
      stabilizationTargetMs: stabilization.requestedMs,
      discardedSamples: stabilization.discardedSamples,
    });

    const noiseSamples = Math.max(1024, Math.round(actualSampleRate * 0.14));
    const noiseCheckStartPerfMs = this.readMonotonicPerfMs();
    const noiseMsg = await this.awaitCaptureMessage(
      graph.captureBridge,
      'noiseCheckComplete',
      2000,
      'Tiempo de espera agotado verificando piso de ruido en el AudioContext principal.',
      () => {
        graph.captureBridge.post({
          type: 'startNoiseCheck',
          sampleCount: noiseSamples,
          inputChannelIndex,
        });
      }
    );
    const noiseCheckDonePerfMs = this.readMonotonicPerfMs();
    const noiseCheckUnavailableReason =
      noiseCheckStartPerfMs === null || noiseCheckDonePerfMs === null
        ? 'performance.now() no disponible en este entorno'
        : null;

    if (!noiseMsg.hadInputSignalBus || noiseMsg.inputChannelCount === 0) {
      throw new Error(
        'El stream de entrada no entregó canales de audio al grafo del AudioContext principal. Verificá permisos y que la AudioBox GO no esté ocupada en modo exclusivo.'
      );
    }

    if (inputChannelIndex >= noiseMsg.inputChannelCount) {
      throw new Error(
        `El canal físico seleccionado (canal ${inputChannelIndex + 1}) excede los canales entregados por el stream (${noiseMsg.inputChannelCount} ch).`
      );
    }

    // Read post-stabilization API estimate right after stabilization + noise check, before emitting Trial 1
    const postStabilizationApiEstimate = readBrowserApiEstimates(ctx, primaryTrack, actualSampleRate);

    const buildTesterSourceNodeAudit = (): PassiveMediaStreamSourceNodeAudit => {
      const confirmedActiveCapture = Boolean(
        (stabilization.blocksProcessed > 0 && stabilization.hadInputSignalBus) ||
          (noiseMsg.hadInputSignalBus && noiseMsg.inputChannelCount > 0)
      );
      return {
        role: 'loopback-tester',
        logicalNodeId: graph.testerSourceLogicalId,
        audioContextLogicalId: getLogicalAudioContextId(ctx),
        streamId: graph.streamId ?? stream.id ?? null,
        deviceId: graph.deviceId ?? inputDeviceId,
        createdAtIso: graph.testerSourceCreatedAtIso,
        createdPerfMs: graph.testerSourceBoundPerfMs,
        knownConnections: [...graph.testerKnownConnections],
        reachesDestination: true,
        reachesDestinationDetail: graph.silentSinkGain
          ? `Conectado a ${graph.executionMode === 'audioworklet' ? 'AudioWorkletNode(capture)' : 'ScriptProcessorNode(capture)'} -> silentSinkGain(gain=0) -> ctx.destination para traccionar el grafo de captura sin emitir audio.`
          : `Conectado a ${graph.executionMode === 'audioworklet' ? 'AudioWorkletNode(capture)' : 'ScriptProcessorNode(capture)'} -> ctx.destination.`,
        activeProcessingRouteDuringStopMonOffAuxOff: confirmedActiveCapture ? 'active' : 'unknown',
        activeProcessingRouteReason: confirmedActiveCapture
          ? `Rama de captura del tester verificada como activa durante STOP/MON OFF/AUX OFF (bloques procesados en estabilización=${stabilization.blocksProcessed}, hadInputSignalBus=${String(noiseMsg.hadInputSignalBus)}, canales=${noiseMsg.inputChannelCount}).`
          : 'El nodo está conectado hasta ctx.destination en el grafo del tester, pero no se confirmaron bloques procesados con señal de bus activa.',
        splitterHasActiveDownstream: 'not-applicable',
        splitterDownstreamDetail:
          'El grafo del tester no utiliza ChannelSplitterNode; conecta MediaStreamAudioSourceNode directamente al nodo de captura.',
        usedByGraph: 'loopback-tester',
        browserVerificationLimitation:
          'Aunque captureNode confirma recepción de quanta en el hilo de renderizado, Web Audio no expone la profundidad interna ni el nivel de llenado del FIFO/resampler del MediaStreamAudioSourceNode.',
      };
    };

    const noiseFloor: NoiseFloorAnalysis = {
      ...analyzeCaptureNoiseFloor(noiseMsg.captured),
      startFrame: noiseMsg.noiseStartFrame,
      endFrame: noiseMsg.noiseEndFrame,
    };
    if (noiseFloor.excessiveNoise) {
      const earlySummary = summarizePhysicalLoopbackRun({
        sampleRate: actualSampleRate,
        requestedTrials: trialCount,
        trials: [],
        noiseFloor,
        generatorDetectorOffsetSamples: graph.generatorDetectorOffsetSamples,
      });
      emitProgress({
        phase: 'invalid',
        completedTrials: 0,
        totalTrials: trialCount,
        currentTrialIndex: 0,
      });
      const warnings = buildReportWarnings({
        apiEstimate,
        outputDeviceInfo,
        concurrentStreams,
        stabilization,
        appliedLatencyHint,
        requestedLatencyHint,
      });
      return {
        reportId: makeReportId(experimentMode),
        status: 'MEDICIÓN INVÁLIDA',
        measuredAtIso: new Date().toISOString(),
        experimentMode,
        roundIndex,
        audioContextOrigin: 'principal',
        usedTemporaryAudioContext: false,
        audioContextLogicalId: getLogicalAudioContextId(ctx),
        performanceProfile,
        requestedLatencyHint,
        appliedLatencyHint,
        audioBackend,
        workletQuantumFrames: graph.workletQuantumFrames,
        contextState: ctx.state,
        inputDeviceId,
        inputDeviceLabel,
        inputChannelIndex,
        outputDeviceId: outputDeviceInfo.requestedOutputDeviceId,
        outputDeviceLabel: outputDeviceInfo.requestedOutputDeviceLabel,
        outputChannelIndex,
        outputSinkApplied: outputDeviceInfo.outputSinkApplied,
        outputSinkWarning: outputDeviceInfo.outputSinkWarning,
        outputDeviceInfo,
        inputStreamInfo,
        streamAcquisitionMode,
        streamReuseFallbackReason,
        streamConsumerCountAtCapture,
        concurrentStreams,
        stabilization,
        sampleRate: actualSampleRate,
        executionMode: graph.executionMode,
        averageCorrelation: null,
        apiEstimate,
        preStabilizationApiEstimate,
        postStabilizationApiEstimate,
        postStabilizationApiEstimateUnavailableReason: null,
        testerLifecycleTiming: {
          testerSourceBoundPerfMs: graph.testerSourceBoundPerfMs,
          testerSourceBoundUnavailableReason:
            graph.testerSourceBoundPerfMs === null
              ? 'performance.now() no disponible al crear MediaStreamAudioSourceNode del tester'
              : null,
          testerWorkletReadyPerfMs: graph.testerWorkletReadyPerfMs,
          testerWorkletReadyUnavailableReason: graph.testerWorkletReadyUnavailableReason,
          testerGraphBoundPerfMs: graph.testerGraphBoundPerfMs,
          testerGraphBoundUnavailableReason:
            graph.testerGraphBoundPerfMs === null
              ? 'performance.now() no disponible al conectar el grafo del tester'
              : null,
          stabilizationStartPerfMs,
          stabilizationDonePerfMs,
          stabilizationUnavailableReason,
          noiseCheckStartPerfMs,
          noiseCheckDonePerfMs,
          noiseCheckUnavailableReason,
          firstEmissionPerfMs: null,
          firstEmissionUnavailableReason:
            'No hubo emisión de chirp por ruido excesivo detectado en pre-check',
        },
        testerSourceNodeAudit: buildTesterSourceNodeAudit(),
        testerBoundMediaStreamSourceCount: graph.sourceNode ? 1 : 0,
        measurement: earlySummary,
        warnings,
        error: earlySummary.invalidDetail,
      };
    }

    // Final safety check right before emitting first impulse
    if (options.safetyCheck) {
      const beforeEmitSafety = options.safetyCheck();
      if (!beforeEmitSafety.safe) {
        throw new Error(
          beforeEmitSafety.reason ??
            'Medición abortada antes de emitir impulso por condición de seguridad.'
        );
      }
    }

    stabilization.firstTrialStartIso = new Date().toISOString();

    // Step 3: Emit & analyze consecutive isolated probes using the same principal AudioContext
    const probe = buildPhysicalLoopbackProbe(actualSampleRate, probeDurationMs);
    const captureTotalSamples = Math.max(
      probe.length + Math.round(actualSampleRate * 0.25),
      Math.round((captureWindowMs / 1000) * actualSampleRate)
    );

    const trials: PhysicalLoopbackTrialResult[] = [];
    for (let i = 0; i < trialCount; i++) {
      if (this.aborted || this.disposed) {
        throw new Error('Medición cancelada por el usuario.');
      }
      if (options.safetyCheck) {
        const trialSafety = options.safetyCheck();
        if (!trialSafety.safe) {
          throw new Error(
            trialSafety.reason ??
              'Medición abortada durante la ejecución por cambio de estado del motor.'
          );
        }
      }

      emitProgress({
        phase: 'measuring',
        completedTrials: i,
        totalTrials: trialCount,
        currentTrialIndex: i + 1,
        stabilizationTargetMs: stabilization.requestedMs,
        discardedSamples: stabilization.discardedSamples,
      });

      const startedMsg = await this.awaitGeneratorStarted(
        graph.generatorBridge,
        i + 1,
        1500,
        () => {
          graph.generatorBridge.post({
            type: 'emitProbe',
            trialIndex: i + 1,
            probe: probe.slice(),
            outputChannelIndex,
            gain: outputGain,
          });
        }
      );

      if (i === 0 && !stabilization.firstEmissionAtIso) {
        stabilization.firstEmissionAtIso = new Date().toISOString();
        stabilization.firstEmissionPerfMs =
          typeof performance !== 'undefined' && typeof performance.now === 'function'
            ? performance.now()
            : null;
      }

      const trialApiSnapshot = readBrowserApiEstimates(ctx, primaryTrack, actualSampleRate);

      const capturedMsg = await this.awaitCaptureMessage(
        graph.captureBridge,
        'trialCaptured',
        captureWindowMs + 1500,
        'Tiempo de espera agotado capturando audio en el AudioContext principal. Verificá que el navegador no haya silenciado la entrada.',
        () => {
          graph.captureBridge.post({
            type: 'captureWindow',
            trialIndex: i + 1,
            startFrame: startedMsg.emitStartFrame,
            sampleCount: captureTotalSamples,
            inputChannelIndex,
          });
        }
      );

      const baseResult = capturedMsg.windowAvailable
        ? analyzePhysicalLoopbackTrial({
            trialIndex: i + 1,
            probe,
            captured: capturedMsg.captured,
            sampleRate: actualSampleRate,
            noiseFloor,
            emitOffsetSamples: 0,
            generatorDetectorOffsetSamples: graph.generatorDetectorOffsetSamples,
            maxExpectedLatencyMs: Math.max(150, captureWindowMs - probeDurationMs - 10),
          })
        : analyzePhysicalLoopbackTrial({
            trialIndex: i + 1,
            probe,
            captured: new Float32Array(0),
            sampleRate: actualSampleRate,
            noiseFloor,
          });

      const result: PhysicalLoopbackTrialResult = {
        ...baseResult,
        trialId: `trial-${Date.now()}-${nextTrialSeq++}`,
        measuredAtIso: new Date().toISOString(),
        emitStartFrame: startedMsg.emitStartFrame,
        captureStartFrame: capturedMsg.startFrame,
        captureEndFrame:
          capturedMsg.endFrame ?? capturedMsg.startFrame + captureTotalSamples,
        noiseStartFrame: noiseFloor.startFrame ?? noiseMsg.noiseStartFrame ?? null,
        noiseEndFrame: noiseFloor.endFrame ?? noiseMsg.noiseEndFrame ?? null,
        preTrialNoiseRms: capturedMsg.preEmitNoiseFloor?.rms ?? null,
        preTrialNoisePeak: capturedMsg.preEmitNoiseFloor?.peak ?? null,
        preTrialNoiseSampleCount: capturedMsg.preEmitNoiseFloor?.sampleCount ?? null,
        preTrialNoiseStartFrame: capturedMsg.preEmitNoiseFloor?.startFrame ?? null,
        preTrialNoiseEndFrame: capturedMsg.preEmitNoiseFloor?.endFrame ?? null,
        ringBufferDiagnostics: capturedMsg.ringBufferDiagnostics ?? null,
        requestedGain: options.outputGain,
        appliedGain: outputGain,
        inputChannelIndex,
        inputChannelCount: capturedMsg.inputChannelCount,
        outputChannelIndex,
        discardedSamples: baseResult.discardedSamples ?? 0,
        stabilizationDiscardedSamples: stabilization.discardedSamples,
        apiSnapshot: {
          baseLatencyMs: trialApiSnapshot.baseLatencyMs,
          baseLatencyUnavailableReason: trialApiSnapshot.baseLatencyUnavailableReason ?? null,
          outputLatencyMs: trialApiSnapshot.outputLatencyMs,
          outputLatencySource: trialApiSnapshot.outputLatencySource,
          outputLatencyUnavailableReason: trialApiSnapshot.outputLatencyUnavailableReason ?? null,
          outputTimestamp: trialApiSnapshot.outputTimestamp,
          contextCurrentTimeSec: trialApiSnapshot.contextCurrentTimeSec ?? null,
          currentTimeMinusOutputTimestampContextTimeMs:
            trialApiSnapshot.currentTimeMinusOutputTimestampContextTimeMs ?? null,
          currentTimeMinusOutputTimestampNote:
            trialApiSnapshot.currentTimeMinusOutputTimestampNote,
          sampleRateHz: trialApiSnapshot.reportedAudioContextSampleRate ?? actualSampleRate,
          contextState: trialApiSnapshot.contextState ?? ctx.state,
          timestampPerfMs: trialApiSnapshot.timestampPerfMs ?? null,
        },
        generatedSignalState:
          startedMsg && Number.isFinite(startedMsg.emitStartFrame)
            ? `chirp-emitted(${probeDurationMs}ms@gain=${outputGain.toFixed(3)},chOut=${outputChannelIndex + 1})`
            : 'not-emitted',
      };

      trials.push(result);

      emitProgress({
        phase: 'measuring',
        completedTrials: i + 1,
        totalTrials: trialCount,
        currentTrialIndex: i + 1,
        stabilizationTargetMs: stabilization.requestedMs,
        discardedSamples: stabilization.discardedSamples,
      });

      if (i + 1 < trialCount) {
        await this.sleepCancellable(interTrialPauseMs);
      }
    }

    const summary = summarizePhysicalLoopbackRun({
      sampleRate: actualSampleRate,
      requestedTrials: trialCount,
      trials,
      noiseFloor,
      generatorDetectorOffsetSamples: graph.generatorDetectorOffsetSamples,
    });

    const status: PhysicalLoopbackStatus = summary.valid
      ? 'MEDICIÓN COMPLETADA'
      : 'MEDICIÓN INVÁLIDA';

    emitProgress({
      phase: summary.valid ? 'completed' : 'invalid',
      completedTrials: trialCount,
      totalTrials: trialCount,
      currentTrialIndex: trialCount,
      stabilizationTargetMs: stabilization.requestedMs,
      discardedSamples: stabilization.discardedSamples,
    });

    const warnings = buildReportWarnings({
      apiEstimate,
      outputDeviceInfo,
      concurrentStreams,
      stabilization,
      appliedLatencyHint,
      requestedLatencyHint,
    });

    return {
      reportId: makeReportId(experimentMode),
      status,
      measuredAtIso: new Date().toISOString(),
      experimentMode,
      roundIndex,
      audioContextOrigin: 'principal',
      usedTemporaryAudioContext: false,
      audioContextLogicalId: getLogicalAudioContextId(ctx),
      performanceProfile,
      requestedLatencyHint,
      appliedLatencyHint,
      audioBackend,
      workletQuantumFrames: graph.workletQuantumFrames,
      contextState: ctx.state,
      inputDeviceId,
      inputDeviceLabel,
      inputChannelIndex,
      outputDeviceId: outputDeviceInfo.requestedOutputDeviceId,
      outputDeviceLabel: outputDeviceInfo.requestedOutputDeviceLabel,
      outputChannelIndex,
      outputSinkApplied: outputDeviceInfo.outputSinkApplied,
      outputSinkWarning: outputDeviceInfo.outputSinkWarning,
      outputDeviceInfo,
      inputStreamInfo,
      streamAcquisitionMode,
      streamReuseFallbackReason,
      streamConsumerCountAtCapture,
      concurrentStreams,
      stabilization,
      sampleRate: actualSampleRate,
      executionMode: graph.executionMode,
      averageCorrelation: computeAverageCorrelation(summary),
      apiEstimate,
      preStabilizationApiEstimate,
      postStabilizationApiEstimate,
      postStabilizationApiEstimateUnavailableReason: null,
      testerLifecycleTiming: {
        testerSourceBoundPerfMs: graph.testerSourceBoundPerfMs,
        testerSourceBoundUnavailableReason:
          graph.testerSourceBoundPerfMs === null
            ? 'performance.now() no disponible al crear MediaStreamAudioSourceNode del tester'
            : null,
        testerWorkletReadyPerfMs: graph.testerWorkletReadyPerfMs,
        testerWorkletReadyUnavailableReason: graph.testerWorkletReadyUnavailableReason,
        testerGraphBoundPerfMs: graph.testerGraphBoundPerfMs,
        testerGraphBoundUnavailableReason:
          graph.testerGraphBoundPerfMs === null
            ? 'performance.now() no disponible al conectar el grafo del tester'
            : null,
        stabilizationStartPerfMs,
        stabilizationDonePerfMs,
        stabilizationUnavailableReason,
        noiseCheckStartPerfMs,
        noiseCheckDonePerfMs,
        noiseCheckUnavailableReason,
        firstEmissionPerfMs: stabilization.firstEmissionPerfMs ?? null,
        firstEmissionUnavailableReason:
          stabilization.firstEmissionPerfMs !== null &&
          stabilization.firstEmissionPerfMs !== undefined
            ? null
            : 'No se registró timestamp monotónico de primera emisión de chirp',
      },
      testerSourceNodeAudit: buildTesterSourceNodeAudit(),
      testerBoundMediaStreamSourceCount: graph.sourceNode ? 1 : 0,
      measurement: summary,
      warnings,
      error: summary.invalidDetail,
    };
  }

  private releaseAcquiredStreamHandle(
    handle: SafeDiagnosticStreamHandle | null,
    options: PhysicalLoopbackMeasureOptions
  ): void {
    if (!handle) return;
    if (handle.lease) {
      // If tester does NOT own the stream, never stop AudioEngine tracks.
      // Only when AudioEngine itself already dropped ownership (`ownerActive === false`) and 0 consumers remain
      // will SharedMediaStreamManager allow closing; while AudioEngine is active, remainingConsumers >= 1 keeps it alive.
      const res = handle.lease.release({ allowCloseIfUnused: true });
      if (handle.ownsStream && !res.tracksStopped) {
        const liveEngineIds = options.getEngineOpenStreamIds?.() ?? options.engineOpenStreamIds;
        if (!liveEngineIds || !liveEngineIds.includes(handle.stream.id)) {
          stopOwnedDiagnosticStream(handle.stream, liveEngineIds);
        }
      }
      return;
    }
    if (handle.ownsStream) {
      const liveEngineIds = options.getEngineOpenStreamIds?.() ?? options.engineOpenStreamIds;
      stopOwnedDiagnosticStream(handle.stream, liveEngineIds);
    }
  }

  private async openSafeDiagnosticStream(
    ctx: AudioContext,
    options: PhysicalLoopbackMeasureOptions,
    experimentMode: PhysicalLoopbackExperimentMode = 'single'
  ): Promise<SafeDiagnosticStreamHandle> {
    if (!ctx || (ctx.state as string) === 'closed') {
      throw new Error(
        'El AudioContext principal de C.A.S.E. no está inicializado o está cerrado. No se creará ningún AudioContext temporal.'
      );
    }
    const actualSampleRate = ctx.sampleRate && Number.isFinite(ctx.sampleRate) ? ctx.sampleRate : 0;
    if (!(actualSampleRate > 0)) {
      throw new Error('Frecuencia de muestreo efectiva del AudioContext principal inválida.');
    }
    if (options.safetyCheck) {
      const preSafety = options.safetyCheck();
      if (!preSafety.safe) {
        throw new Error(
          preSafety.reason ?? 'Condiciones de seguridad del motor principal no cumplidas.'
        );
      }
    }

    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      await ctx.resume();
    }
    if ((ctx.state as string) === 'closed') {
      throw new Error('El AudioContext principal se cerró antes de iniciar la medición.');
    }
    if (this.aborted || this.disposed) {
      throw new Error('Medición cancelada antes de abrir la captura.');
    }

    const consumerId = `loopback-tester:${experimentMode}:${Date.now()}:${nextStreamConsumerSeq++}`;
    const minChannels = Math.max(1, Math.floor(options.inputChannelIndex ?? 0) + 1);
    let fallbackReason: string | null = null;
    let incompatibilityCode: SharedStreamIncompatibilityReason | 'engine-policy' = 'no-active-stream';

    // Fase 4: Try reusing an active compatible MediaStream from AudioEngine first (NO getUserMedia call)
    if (experimentMode === 'mode-b-reopen-stream') {
      incompatibilityCode = 'engine-policy';
      fallbackReason =
        'Modo B solicita explícitamente reapertura aislada de MediaStream diagnóstico en cada ronda.';
    } else if (typeof options.acquireSharedInputStream === 'function' || options.sharedStreamManager) {
      const sharedResult = options.acquireSharedInputStream
        ? options.acquireSharedInputStream({
            consumerId,
            deviceId: options.inputDeviceId,
            minChannels,
            requiredSampleRate: actualSampleRate,
            requireRawCaptureConstraints: true,
          })
        : options.sharedStreamManager!.acquireLease({
            consumerId,
            deviceId: options.inputDeviceId,
            minChannels,
            requiredSampleRate: actualSampleRate,
            ownerRoleFilter: 'audio-engine',
            requireRawCaptureConstraints: true,
          });

      if (sharedResult.ok) {
        const lease = sharedResult.lease;
        if (!isMediaStreamLive(lease.stream)) {
          lease.release({ allowCloseIfUnused: true });
          incompatibilityCode = 'track-not-live';
          fallbackReason =
            'El MediaStream compartido de AudioEngine ya no tiene tracks en estado live.';
        } else if (this.aborted || this.disposed) {
          lease.release({ allowCloseIfUnused: true });
          throw new Error('Medición cancelada por el usuario.');
        } else if (options.safetyCheck && !options.safetyCheck().safe) {
          const reason = options.safetyCheck().reason;
          lease.release({ allowCloseIfUnused: true });
          throw new Error(reason ?? 'El estado del motor cambió y ya no es seguro medir.');
        } else {
          return {
            stream: lease.stream,
            lease,
            acquisitionMode: 'shared-engine-stream',
            fallbackReason: null,
            ownsStream: false,
          };
        }
      } else {
        incompatibilityCode = sharedResult.reason;
        fallbackReason = sharedResult.detail;
      }
    } else {
      incompatibilityCode = 'no-active-stream';
      fallbackReason =
        'No se recibió descriptor compartido de AudioEngine; no es posible compartir un MediaStream activo.';
    }

    if (options.allowIndependentFallback === false) {
      throw new SharedStreamConsentRequiredError(
        incompatibilityCode,
        fallbackReason ??
          'No es posible compartir de forma segura el MediaStream de AudioEngine.'
      );
    }

    const mediaDevices =
      options.mediaDevices ??
      (typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined);
    if (!mediaDevices || typeof mediaDevices.getUserMedia !== 'function') {
      throw new Error('getUserMedia no está disponible en este navegador o contexto.');
    }

    const stream = await openDedicatedInputStream(
      mediaDevices,
      options.inputDeviceId,
      actualSampleRate
    );

    const liveEngineIds = options.getEngineOpenStreamIds?.() ?? options.engineOpenStreamIds;
    if (liveEngineIds && stream.id && liveEngineIds.includes(stream.id)) {
      throw new Error(
        `El navegador devolvió el mismo MediaStream (${stream.id}) que ya utiliza AudioEngine. Se cancela la operación sin detener ese stream para proteger el motor principal.`
      );
    }

    if (this.aborted || this.disposed) {
      stopOwnedDiagnosticStream(stream, liveEngineIds);
      throw new Error('Medición cancelada por el usuario.');
    }

    if (options.safetyCheck) {
      const postStreamSafety = options.safetyCheck();
      if (!postStreamSafety.safe) {
        stopOwnedDiagnosticStream(stream, liveEngineIds);
        throw new Error(
          postStreamSafety.reason ?? 'El estado del motor cambió y ya no es seguro medir.'
        );
      }
    }

    const ownLease = options.sharedStreamManager
      ? options.sharedStreamManager.registerStream({
          stream,
          deviceId: options.inputDeviceId ?? 'default',
          ownerConsumerId: consumerId,
          ownerRole: 'loopback-tester',
          permitsOwnerClose: true,
          sampleRate: actualSampleRate,
        })
      : null;

    return {
      stream,
      lease: ownLease,
      acquisitionMode: 'independent-diagnostic-stream',
      fallbackReason,
      ownsStream: true,
    };
  }

  public async measure(options: PhysicalLoopbackMeasureOptions): Promise<PhysicalLoopbackReport> {
    if (this.disposed) {
      throw new Error('PhysicalLoopbackLatencyTester ya fue liberado.');
    }
    if (this.active) {
      throw new Error('Ya hay una medición física de latencia en curso.');
    }

    this.active = true;
    this.aborted = false;

    const ctx = options.audioContext;
    const experimentMode = options.experimentMode ?? 'single';
    const stabilizationWindowMs = Math.max(
      0,
      Math.min(3000, Math.round(options.stabilizationWindowMs ?? 500))
    );
    const trialCount = Math.max(3, Math.min(8, Math.round(options.trialCount ?? 5)));

    options.onProgress?.({
      phase: 'initializing',
      completedTrials: 0,
      totalTrials: trialCount,
      currentTrialIndex: 0,
      stabilizationTargetMs: stabilizationWindowMs,
    });

    let streamHandle: SafeDiagnosticStreamHandle | null = null;
    let graph: BoundLoopbackGraph | null = null;
    let unregisterCleanup: (() => void) | null = null;

    const releaseResources = () => {
      graph?.disposeNodesOnly();
      graph = null;
      this.releaseAcquiredStreamHandle(streamHandle, options);
      streamHandle = null;
    };

    unregisterCleanup = this.registerCleanup(releaseResources);

    try {
      const activeNativeBridge =
        experimentMode !== 'mode-c-rebuild-context'
          ? options.nativeBridge ?? readGlobalNativeAudioBridge()
          : null;
      const nativeCaps =
        activeNativeBridge &&
        activeNativeBridge.isConnected() &&
        typeof activeNativeBridge.runNativeLoopbackProbe === 'function'
          ? activeNativeBridge.getCapabilities()
          : null;
      if (activeNativeBridge && nativeCaps && nativeCaps.synchronizedAdcDacCallback) {
        return await this.measureViaNativeBridge({
          bridge: activeNativeBridge,
          ctx,
          options,
          experimentMode,
          trialCount,
          stabilizationWindowMs,
        });
      }

      streamHandle = await this.openSafeDiagnosticStream(ctx, options, experimentMode);
      graph = await this.attachGraphOnContext(ctx, streamHandle.stream, options);
      const diagnosticStreamsOpen =
        streamHandle.acquisitionMode === 'shared-engine-stream' ? 0 : 1;
      return await this.runPassOnBoundGraph({
        graph,
        stream: streamHandle.stream,
        options,
        experimentMode,
        roundIndex: options.roundIndex,
        runStabilizationDiscard: true,
        stabilizationWindowMs,
        diagnosticStreamsOpen,
        streamAcquisitionMode: streamHandle.acquisitionMode,
        streamReuseFallbackReason: streamHandle.fallbackReason,
        streamConsumerCountAtCapture: streamHandle.lease?.getConsumerCount(),
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : String(err ?? 'Error desconocido durante la medición física.');
      const aborted = this.aborted || this.disposed;
      options.onProgress?.({
        phase: aborted ? 'aborted' : 'invalid',
        completedTrials: 0,
        totalTrials: trialCount,
        currentTrialIndex: 0,
      });
      const diagOpen =
        streamHandle && streamHandle.acquisitionMode === 'independent-diagnostic-stream' ? 1 : 0;
      return this.buildFailureReport({
        ctx,
        stream: streamHandle?.stream ?? null,
        options,
        experimentMode,
        roundIndex: options.roundIndex,
        diagnosticStreamsOpen: diagOpen,
        streamAcquisitionMode: streamHandle?.acquisitionMode,
        streamReuseFallbackReason: streamHandle?.fallbackReason,
        streamConsumerCountAtCapture: streamHandle?.lease?.getConsumerCount(),
        stabilization: {
          requestedMs: stabilizationWindowMs,
          effectiveElapsedMs: 0,
          confirmed: false,
          audioContextState: ctx?.state ?? 'uninitialized',
          trackReadyState:
            streamHandle?.stream?.getAudioTracks?.()[0]?.readyState ?? 'unknown',
          discardedSamples: 0,
          blocksProcessed: 0,
          hadInputSignalBus: false,
          inputChannelCount: 0,
          firstTrialStartIso: null,
          note: msg,
        },
        executionMode: graph?.executionMode,
        workletQuantumFrames: graph?.workletQuantumFrames,
        error: msg,
      });
    } finally {
      this.rejectPendingWaiters = null;
      unregisterCleanup?.();
      this.active = false;
    }
  }

  private async measureViaNativeBridge(args: {
    bridge: CaseNativeAudioBridgeGlobal;
    ctx: AudioContext;
    options: PhysicalLoopbackMeasureOptions;
    experimentMode: PhysicalLoopbackExperimentMode;
    trialCount: number;
    stabilizationWindowMs: number;
  }): Promise<PhysicalLoopbackReport> {
    const { bridge, ctx, options, experimentMode, trialCount, stabilizationWindowMs } = args;
    const caps = bridge.getCapabilities()!;
    const sampleRate = caps.sampleRateHz || ctx?.sampleRate || 48000;
    const inputChannelIndex = Math.max(0, Math.floor(options.inputChannelIndex ?? 0));
    const outputChannelIndex = Math.max(0, Math.floor(options.outputChannelIndex ?? 0));
    const outputGain = Math.max(0.05, Math.min(0.75, options.outputGain ?? 0.25));
    const probeDurationMs = Math.max(25, Math.min(90, options.probeDurationMs ?? 45));
    const captureWindowMs = Math.max(120, Math.min(500, options.captureWindowMs ?? 180));
    const interTrialPauseMs = Math.max(40, Math.min(1000, options.interTrialPauseMs ?? 90));
    const preSilenceSamples = Math.max(caps.bufferFrames, Math.round(sampleRate * 0.01));
    const totalCaptureSamples = Math.max(
      preSilenceSamples + Math.round((captureWindowMs / 1000) * sampleRate),
      preSilenceSamples + Math.round(sampleRate * 0.15)
    );

    options.onProgress?.({
      phase: 'noise-check',
      completedTrials: 0,
      totalTrials: trialCount,
      currentTrialIndex: 0,
      stabilizationTargetMs: stabilizationWindowMs,
      discardedSamples: 0,
    });

    const silentProbe = new Float32Array(Math.round(sampleRate * 0.04));
    const noiseRes = await bridge.runNativeLoopbackProbe!({
      inputChannelIndex,
      outputChannelIndex,
      probeSignal: silentProbe,
      sampleRateHz: sampleRate,
      preSilenceSamples,
      totalCaptureSamples: Math.round(sampleRate * 0.08),
    });
    const noiseFloor = analyzeCaptureNoiseFloor(
      noiseRes.ok && noiseRes.captured.length > 0 ? noiseRes.captured : new Float32Array(256)
    );

    const rawProbe = buildPhysicalLoopbackProbe(sampleRate, probeDurationMs);
    const probe = new Float32Array(rawProbe.length);
    for (let i = 0; i < rawProbe.length; i++) {
      probe[i] = rawProbe[i] * outputGain;
    }

    const trials: PhysicalLoopbackTrialResult[] = [];
    let probeUnderruns = noiseRes.underrunsDuringProbe ?? 0;
    let probeOverruns = noiseRes.overrunsDuringProbe ?? 0;

    for (let i = 0; i < trialCount; i++) {
      if (this.aborted || this.disposed) {
        throw new Error('Medición cancelada por el usuario.');
      }
      options.onProgress?.({
        phase: 'measuring',
        completedTrials: i,
        totalTrials: trialCount,
        currentTrialIndex: i + 1,
        stabilizationTargetMs: stabilizationWindowMs,
        discardedSamples: preSilenceSamples,
      });

      const resp = await bridge.runNativeLoopbackProbe!({
        inputChannelIndex,
        outputChannelIndex,
        probeSignal: probe,
        sampleRateHz: sampleRate,
        preSilenceSamples,
        totalCaptureSamples,
      });
      probeUnderruns += resp.underrunsDuringProbe ?? 0;
      probeOverruns += resp.overrunsDuringProbe ?? 0;

      const evaluated = resp.ok
        ? analyzePhysicalLoopbackTrial({
            trialIndex: i + 1,
            probe,
            captured: resp.captured,
            sampleRate: resp.sampleRateHz || sampleRate,
            noiseFloor,
            emitOffsetSamples: resp.emitStartSampleIndex,
            generatorDetectorOffsetSamples: 0,
            maxExpectedLatencyMs: Math.max(150, captureWindowMs - probeDurationMs - 10),
          })
        : analyzePhysicalLoopbackTrial({
            trialIndex: i + 1,
            probe,
            captured: new Float32Array(0),
            sampleRate,
            noiseFloor,
          });

      trials.push({
        ...evaluated,
        trialId: `native-trial-${Date.now()}-${nextTrialSeq++}`,
        measuredAtIso: new Date().toISOString(),
        requestedGain: options.outputGain,
        appliedGain: outputGain,
        inputChannelIndex,
        outputChannelIndex,
      });

      options.onProgress?.({
        phase: 'measuring',
        completedTrials: i + 1,
        totalTrials: trialCount,
        currentTrialIndex: i + 1,
        stabilizationTargetMs: stabilizationWindowMs,
        discardedSamples: preSilenceSamples,
      });

      if (i + 1 < trialCount) {
        await this.sleepCancellable(interTrialPauseMs);
      }
    }

    const summary = summarizePhysicalLoopbackRun({
      sampleRate,
      requestedTrials: trialCount,
      trials,
      noiseFloor,
      generatorDetectorOffsetSamples: 0,
    });

    const warnings: string[] = [
      `Medición física ejecutada vía motor nativo ${caps.backend} (${caps.driverName} · ${caps.deviceName} · ${caps.bufferFrames} samples @ ${sampleRate} Hz · ${caps.exclusiveMode ? 'modo exclusivo sin mezclador SO' : 'modo compartido'}).`,
    ];
    if (probeUnderruns > 0 || probeOverruns > 0) {
      warnings.push(
        `Xruns detectados durante la sonda nativa: underruns=${probeUnderruns}, overruns=${probeOverruns}.`
      );
    }

    const status: PhysicalLoopbackStatus = summary.valid
      ? 'MEDICIÓN COMPLETADA'
      : 'MEDICIÓN INVÁLIDA';

    options.onProgress?.({
      phase: summary.valid ? 'completed' : 'invalid',
      completedTrials: trialCount,
      totalTrials: trialCount,
      currentTrialIndex: trialCount,
      stabilizationTargetMs: stabilizationWindowMs,
      discardedSamples: preSilenceSamples,
    });

    return {
      reportId: makeReportId(experimentMode),
      status,
      measuredAtIso: new Date().toISOString(),
      experimentMode,
      roundIndex: options.roundIndex,
      audioContextOrigin: 'principal',
      usedTemporaryAudioContext: false,
      audioContextLogicalId: `native-host-${caps.backend}`,
      performanceProfile: options.performanceProfile ?? 'low-latency',
      requestedLatencyHint: options.requestedLatencyHint ?? 'interactive',
      appliedLatencyHint: 'interactive',
      audioBackend: 'audioworklet',
      workletQuantumFrames: caps.bufferFrames,
      contextState: 'running',
      inputDeviceId: caps.deviceId ?? options.inputDeviceId ?? 'default',
      inputDeviceLabel: caps.deviceName,
      inputChannelIndex,
      outputDeviceId: caps.deviceId ?? options.outputDeviceId ?? 'default',
      outputDeviceLabel: caps.deviceName,
      outputChannelIndex,
      outputSinkApplied: true,
      outputSinkWarning: null,
      outputDeviceInfo: {
        requestedOutputDeviceId: caps.deviceId ?? 'default',
        requestedOutputDeviceLabel: caps.deviceName,
        availableOutputDevicesCount: 1,
        usingDefaultSystemOutput: false,
        outputSinkApplied: true,
        outputSinkWarning: null,
      },
      inputStreamInfo: {
        selectedInputDeviceId: caps.deviceId ?? 'default',
        selectedInputDeviceLabel: caps.deviceName,
        inputChannelIndex,
        streamId: `native:${caps.backend}`,
        trackId: null,
        trackLabel: `${caps.driverName} (${caps.bufferFrames} smp)`,
        trackReadyState: 'live',
        channelCount: 2,
        reportedSampleRate: sampleRate,
        reportedLatencyMs: caps.reportedInputLatencyMs,
      },
      streamAcquisitionMode: 'shared-engine-stream',
      streamReuseFallbackReason: null,
      streamConsumerCountAtCapture: 1,
      concurrentStreams: {
        verifiableByBrowser: false,
        engineOpenStreamIds: [],
        engineStreamsForSelectedDeviceCount: 1,
        sameDeviceEngineStreamDetected: false,
        diagnosticStreamsOpen: 0,
        totalObservableStreamsInTab: 1,
        note: `Sonda hardware nativa full-duplex ejecutada en ${caps.backend} (${caps.bufferFrames} samples @ ${sampleRate} Hz).`,
      },
      stabilization: {
        requestedMs: stabilizationWindowMs,
        effectiveElapsedMs: stabilizationWindowMs,
        confirmed: true,
        audioContextState: 'running',
        trackReadyState: 'live',
        discardedSamples: preSilenceSamples,
        blocksProcessed: Math.ceil(totalCaptureSamples / Math.max(1, caps.bufferFrames)),
        hadInputSignalBus: true,
        inputChannelCount: 2,
        firstTrialStartIso: new Date().toISOString(),
        note: `Stream nativo full-duplex sincronizado (${caps.backend}).`,
      },
      sampleRate,
      executionMode: 'audioworklet',
      averageCorrelation: computeAverageCorrelation(summary),
      apiEstimate: {
        baseLatencyMs: caps.reportedInputLatencyMs,
        outputLatencyMs: caps.reportedOutputLatencyMs,
        outputLatencySource:
          caps.reportedOutputLatencyMs !== null ? 'outputLatency' : 'unavailable',
        captureLatencyMs: caps.reportedInputLatencyMs,
        reportedInputSampleRate: sampleRate,
        reportedAudioContextSampleRate: sampleRate,
        sampleRateMismatch: false,
      },
      measurement: summary,
      warnings,
      error: summary.invalidDetail,
    };
  }

  /**
   * Opens a single persistent diagnostic session (stream lease + isolated generator/capture graph)
   * on the principal AudioContext so multi-phase validators can run calibration, Prueba A,
   * idle checks, and Prueba C without reopening MediaStream or recreating nodes, then cleanly
   * release all leases and nodes in one atomic `release()` call.
   */
  public async openBoundLoopbackSession(
    options: PhysicalLoopbackMeasureOptions
  ): Promise<BoundLoopbackSessionHandle> {
    if (this.disposed) {
      throw new Error('PhysicalLoopbackLatencyTester ya fue liberado.');
    }
    if (this.active) {
      throw new Error('Ya hay una medición física de latencia en curso.');
    }

    this.active = true;
    this.aborted = false;

    let currentCtx = options.audioContext;
    let currentOptions: PhysicalLoopbackMeasureOptions = { ...options };
    const experimentMode = options.experimentMode ?? 'single';
    let streamHandle: SafeDiagnosticStreamHandle | null = null;
    let activeGraph: BoundLoopbackGraph | null = null;
    let released = false;

    const releaseResources = () => {
      if (released) return;
      released = true;
      this.rejectPendingWaiters = null;
      activeGraph?.disposeNodesOnly();
      activeGraph = null;
      this.releaseAcquiredStreamHandle(streamHandle, currentOptions);
      streamHandle = null;
      this.active = false;
    };

    const unregisterCleanup = this.registerCleanup(releaseResources);

    try {
      streamHandle = await this.openSafeDiagnosticStream(currentCtx, currentOptions, experimentMode);
      const stream = streamHandle.stream;
      activeGraph = await this.attachGraphOnContext(currentCtx, stream, currentOptions);
      const activeStreamHandle = streamHandle;
      const track = stream.getAudioTracks?.()[0];
      const diagnosticStreamsOpen =
        activeStreamHandle.acquisitionMode === 'shared-engine-stream' ? 0 : 1;

      const handle: BoundLoopbackSessionHandle = {
        get ctx() {
          return currentCtx;
        },
        stream,
        streamId: stream.id ?? null,
        trackId: track?.id ?? null,
        get executionMode() {
          return activeGraph?.executionMode ?? 'audioworklet';
        },
        get workletQuantumFrames() {
          return activeGraph?.workletQuantumFrames ?? 128;
        },
        acquisitionMode: activeStreamHandle.acquisitionMode,
        fallbackReason: activeStreamHandle.fallbackReason,
        diagnosticStreamsOpen,
        getConsumerCount: () => activeStreamHandle.lease?.getConsumerCount(),
        isStreamLive: () => isMediaStreamLive(stream),
        isReleased: () => released,
        detachNodesForRebuild: () => {
          activeGraph?.disposeNodesOnly();
          activeGraph = null;
        },
        rebindToAudioContext: async (nextCtx, nextOptions) => {
          if (released || this.aborted || this.disposed) {
            throw new Error('Sesión de validación cancelada o liberada.');
          }
          if (activeGraph) {
            activeGraph.disposeNodesOnly();
            activeGraph = null;
          }
          currentCtx = nextCtx;
          if (nextOptions) {
            currentOptions = {
              ...currentOptions,
              ...nextOptions,
              audioContext: nextCtx,
            };
          } else {
            currentOptions = {
              ...currentOptions,
              audioContext: nextCtx,
            };
          }
          activeGraph = await this.attachGraphOnContext(currentCtx, stream, currentOptions);
        },
        runStabilizationAndNoiseCheck: async (opts) => {
          if (released || this.aborted || this.disposed) {
            throw new Error('Sesión de validación cancelada o liberada.');
          }
          if (!activeGraph) {
            throw new Error('No hay grafo de captura vinculado al AudioContext actual.');
          }
          const boundGraph = activeGraph;
          const actualSampleRate = currentCtx.sampleRate || boundGraph.sampleRate;
          const stabMs = Math.max(
            0,
            Math.min(
              3000,
              Math.round(opts?.stabilizationWindowMs ?? currentOptions.stabilizationWindowMs ?? 500)
            )
          );
          const inputChannelIndex = Math.max(
            0,
            Math.floor(opts?.inputChannelIndex ?? currentOptions.inputChannelIndex ?? 0)
          );
          opts?.onProgress?.({
            phase: 'stabilizing',
            completedTrials: 0,
            totalTrials: 1,
            currentTrialIndex: 0,
            stabilizationTargetMs: stabMs,
            discardedSamples: 0,
          });
          const targetDiscardSamples =
            stabMs > 0 ? Math.max(128, Math.round((stabMs / 1000) * actualSampleRate)) : 0;
          const tStart =
            typeof performance !== 'undefined' && typeof performance.now === 'function'
              ? performance.now()
              : Date.now();
          const stabilMsg = await this.awaitCaptureMessage(
            boundGraph.captureBridge,
            'stabilizationComplete',
            Math.max(3000, stabMs + 2200),
            `El grafo de captura no entregó audio durante la ventana de estabilización de ${stabMs} ms.`,
            () => {
              boundGraph.captureBridge.post({
                type: 'startStabilization',
                sampleCount: targetDiscardSamples,
                inputChannelIndex,
              });
            }
          );
          const tEnd =
            typeof performance !== 'undefined' && typeof performance.now === 'function'
              ? performance.now()
              : Date.now();
          const primaryTrack = stream.getAudioTracks?.()[0];
          const trackLive =
            !primaryTrack || !primaryTrack.readyState || primaryTrack.readyState === 'live';
          const ctxRunning = currentCtx.state === 'running';
          const busOk = stabilMsg.hadInputSignalBus && stabilMsg.inputChannelCount > 0;
          const samplesOk = stabilMsg.discardedSamples >= targetDiscardSamples;
          const stabilization: StabilizationDiagnosticInfo = {
            requestedMs: stabMs,
            effectiveElapsedMs: Math.max(0, tEnd - tStart),
            confirmed: ctxRunning && trackLive && busOk && samplesOk,
            audioContextState: currentCtx.state,
            trackReadyState: primaryTrack?.readyState ?? 'unknown',
            discardedSamples: stabilMsg.discardedSamples,
            blocksProcessed: stabilMsg.blocksProcessed,
            hadInputSignalBus: stabilMsg.hadInputSignalBus,
            inputChannelCount: stabilMsg.inputChannelCount,
            firstTrialStartIso: null,
            note: !ctxRunning
              ? `AudioContext en estado "${currentCtx.state}".`
              : !trackLive
                ? `MediaStreamTrack en estado "${primaryTrack?.readyState ?? 'unknown'}".`
                : !busOk
                  ? 'El grafo de captura no entregó canales activos.'
                  : !samplesOk
                    ? `Solo se descartaron ${stabilMsg.discardedSamples} de ${targetDiscardSamples} muestras.`
                    : null,
          };

          opts?.onProgress?.({
            phase: 'noise-check',
            completedTrials: 0,
            totalTrials: 1,
            currentTrialIndex: 0,
            stabilizationTargetMs: stabMs,
            discardedSamples: stabilization.discardedSamples,
          });
          const noiseSamples = Math.max(1024, Math.round(actualSampleRate * 0.14));
          const noiseMsg = await this.awaitCaptureMessage(
            boundGraph.captureBridge,
            'noiseCheckComplete',
            2000,
            'Tiempo de espera agotado verificando piso de ruido en el AudioContext principal.',
            () => {
              boundGraph.captureBridge.post({
                type: 'startNoiseCheck',
                sampleCount: noiseSamples,
                inputChannelIndex,
              });
            }
          );
          if (!noiseMsg.hadInputSignalBus || noiseMsg.inputChannelCount === 0) {
            throw new Error(
              'El stream de entrada no entregó canales de audio al grafo del AudioContext principal.'
            );
          }
          if (inputChannelIndex >= noiseMsg.inputChannelCount) {
            throw new Error(
              `El canal físico seleccionado (canal ${inputChannelIndex + 1}) excede los canales entregados por el stream (${noiseMsg.inputChannelCount} ch).`
            );
          }
          const noiseFloor: NoiseFloorAnalysis = {
            ...analyzeCaptureNoiseFloor(noiseMsg.captured),
            startFrame: noiseMsg.noiseStartFrame,
            endFrame: noiseMsg.noiseEndFrame,
          };
          return {
            stabilization,
            noiseFloor,
            hadInputSignalBus: noiseMsg.hadInputSignalBus,
            inputChannelCount: noiseMsg.inputChannelCount,
          };
        },
        emitSingleProbeCheck: async (probeOpts) => {
          if (released || this.aborted || this.disposed) {
            throw new Error('Sesión de validación cancelada o liberada.');
          }
          if (!activeGraph) {
            throw new Error('No hay grafo de captura vinculado al AudioContext actual.');
          }
          const boundGraph = activeGraph;
          const checkSafety = probeOpts.safetyCheck ?? currentOptions.safetyCheck;
          if (checkSafety) {
            const s = checkSafety();
            if (!s.safe) {
              throw new Error(s.reason ?? 'Condición de seguridad incumplida durante verificación.');
            }
          }
          const actualSampleRate = currentCtx.sampleRate || boundGraph.sampleRate;
          const probeDurationMs = Math.max(
            20,
            Math.min(80, probeOpts.probeDurationMs ?? currentOptions.probeDurationMs ?? 45)
          );
          const captureWindowMs = Math.max(
            220,
            Math.min(550, probeOpts.captureWindowMs ?? currentOptions.captureWindowMs ?? 360)
          );
          const inputChannelIndex = Math.max(
            0,
            Math.floor(probeOpts.inputChannelIndex ?? currentOptions.inputChannelIndex ?? 0)
          );
          const outputChannelIndex = Math.max(
            0,
            Math.floor(probeOpts.outputChannelIndex ?? currentOptions.outputChannelIndex ?? 0)
          );
          const trialIdx = Math.max(1, Math.round(probeOpts.trialIndex ?? 1));
          const gain = Math.max(0.05, Math.min(0.75, probeOpts.outputGain));
          const probe = buildPhysicalLoopbackProbe(actualSampleRate, probeDurationMs);
          const captureTotalSamples = Math.max(
            probe.length + Math.round(actualSampleRate * 0.25),
            Math.round((captureWindowMs / 1000) * actualSampleRate)
          );

          const startedMsg = await this.awaitGeneratorStarted(
            boundGraph.generatorBridge,
            trialIdx,
            1500,
            () => {
              boundGraph.generatorBridge.post({
                type: 'emitProbe',
                trialIndex: trialIdx,
                probe: probe.slice(),
                outputChannelIndex,
                gain,
              });
            }
          );

          const capturedMsg = await this.awaitCaptureMessage(
            boundGraph.captureBridge,
            'trialCaptured',
            captureWindowMs + 1500,
            'Tiempo de espera agotado capturando señal de calibración.',
            () => {
              boundGraph.captureBridge.post({
                type: 'captureWindow',
                trialIndex: trialIdx,
                startFrame: startedMsg.emitStartFrame,
                sampleCount: captureTotalSamples,
                inputChannelIndex,
              });
            }
          );

          const baseResult = capturedMsg.windowAvailable
            ? analyzePhysicalLoopbackTrial({
                trialIndex: trialIdx,
                probe,
                captured: capturedMsg.captured,
                sampleRate: actualSampleRate,
                noiseFloor: probeOpts.noiseFloor,
                emitOffsetSamples: 0,
                generatorDetectorOffsetSamples: boundGraph.generatorDetectorOffsetSamples,
                maxExpectedLatencyMs: Math.max(150, captureWindowMs - probeDurationMs - 10),
              })
            : analyzePhysicalLoopbackTrial({
                trialIndex: trialIdx,
                probe,
                captured: new Float32Array(0),
                sampleRate: actualSampleRate,
                noiseFloor: probeOpts.noiseFloor,
              });
          const singleApiSnapshot = readBrowserApiEstimates(
            currentCtx,
            stream.getAudioTracks?.()[0],
            actualSampleRate
          );
          return {
            ...baseResult,
            trialId: `trial-${Date.now()}-${nextTrialSeq++}`,
            measuredAtIso: new Date().toISOString(),
            emitStartFrame: startedMsg.emitStartFrame,
            captureStartFrame: capturedMsg.startFrame,
            captureEndFrame:
              capturedMsg.endFrame ?? capturedMsg.startFrame + captureTotalSamples,
            noiseStartFrame:
              probeOpts.noiseFloor?.startFrame ?? baseResult.noiseStartFrame ?? null,
            noiseEndFrame:
              probeOpts.noiseFloor?.endFrame ?? baseResult.noiseEndFrame ?? null,
            preTrialNoiseRms: capturedMsg.preEmitNoiseFloor?.rms ?? null,
            preTrialNoisePeak: capturedMsg.preEmitNoiseFloor?.peak ?? null,
            preTrialNoiseSampleCount: capturedMsg.preEmitNoiseFloor?.sampleCount ?? null,
            preTrialNoiseStartFrame: capturedMsg.preEmitNoiseFloor?.startFrame ?? null,
            preTrialNoiseEndFrame: capturedMsg.preEmitNoiseFloor?.endFrame ?? null,
            ringBufferDiagnostics: capturedMsg.ringBufferDiagnostics ?? null,
            requestedGain: probeOpts.outputGain,
            appliedGain: gain,
            inputChannelIndex,
            inputChannelCount: capturedMsg.inputChannelCount,
            outputChannelIndex,
            apiSnapshot: {
              baseLatencyMs: singleApiSnapshot.baseLatencyMs,
              baseLatencyUnavailableReason: singleApiSnapshot.baseLatencyUnavailableReason ?? null,
              outputLatencyMs: singleApiSnapshot.outputLatencyMs,
              outputLatencySource: singleApiSnapshot.outputLatencySource,
              outputLatencyUnavailableReason:
                singleApiSnapshot.outputLatencyUnavailableReason ?? null,
              outputTimestamp: singleApiSnapshot.outputTimestamp,
              contextCurrentTimeSec: singleApiSnapshot.contextCurrentTimeSec ?? null,
              currentTimeMinusOutputTimestampContextTimeMs:
                singleApiSnapshot.currentTimeMinusOutputTimestampContextTimeMs ?? null,
              currentTimeMinusOutputTimestampNote:
                singleApiSnapshot.currentTimeMinusOutputTimestampNote,
            },
            generatedSignalState:
              startedMsg && Number.isFinite(startedMsg.emitStartFrame)
                ? `chirp-emitted(${probeDurationMs}ms@gain=${gain.toFixed(3)},chOut=${outputChannelIndex + 1})`
                : 'not-emitted',
          };
        },
        runRound: async (roundOptions) => {
          if (released || this.aborted || this.disposed) {
            throw new Error('Sesión de validación cancelada o liberada.');
          }
          if (!activeGraph) {
            throw new Error('No hay grafo de captura vinculado al AudioContext actual.');
          }
          const mergedOptions: PhysicalLoopbackMeasureOptions = {
            ...currentOptions,
            trialCount: roundOptions.trialCount ?? currentOptions.trialCount ?? 5,
            outputGain: roundOptions.outputGain ?? currentOptions.outputGain ?? 0.2,
            probeDurationMs: roundOptions.probeDurationMs ?? currentOptions.probeDurationMs,
            captureWindowMs: roundOptions.captureWindowMs ?? currentOptions.captureWindowMs,
            interTrialPauseMs: roundOptions.interTrialPauseMs ?? currentOptions.interTrialPauseMs,
            inputChannelIndex: roundOptions.inputChannelIndex ?? currentOptions.inputChannelIndex,
            outputChannelIndex: roundOptions.outputChannelIndex ?? currentOptions.outputChannelIndex,
            performanceProfile: roundOptions.performanceProfile ?? currentOptions.performanceProfile,
            requestedLatencyHint: roundOptions.requestedLatencyHint ?? currentOptions.requestedLatencyHint,
            appliedLatencyHint:
              roundOptions.appliedLatencyHint !== undefined
                ? roundOptions.appliedLatencyHint
                : currentOptions.appliedLatencyHint,
            audioBackend: roundOptions.audioBackend ?? currentOptions.audioBackend,
            safetyCheck: roundOptions.safetyCheck ?? currentOptions.safetyCheck,
            onProgress: roundOptions.onProgress ?? currentOptions.onProgress,
          };
          return this.runPassOnBoundGraph({
            graph: activeGraph,
            stream,
            options: mergedOptions,
            experimentMode: roundOptions.experimentMode,
            roundIndex: roundOptions.roundIndex,
            totalRounds: roundOptions.totalRounds,
            runStabilizationDiscard: roundOptions.runStabilizationDiscard ?? false,
            stabilizationWindowMs:
              roundOptions.stabilizationWindowMs ?? currentOptions.stabilizationWindowMs ?? 500,
            diagnosticStreamsOpen,
            streamAcquisitionMode: activeStreamHandle.acquisitionMode,
            streamReuseFallbackReason: activeStreamHandle.fallbackReason,
            streamConsumerCountAtCapture: activeStreamHandle.lease?.getConsumerCount(),
          });
        },
        sleepCancellable: (ms: number) => this.sleepCancellable(ms),
        release: () => {
          unregisterCleanup();
        },
      };

      return handle;
    } catch (err) {
      unregisterCleanup();
      throw err;
    }
  }

  /**
   * MODO A — 3 consecutive rounds reusing the EXACT same principal AudioContext,
   * the same MediaStream (shared from AudioEngine when compatible, else diagnostic),
   * the same MediaStreamAudioSourceNode, and the same AudioWorklet generator/capture nodes
   * without rebuilding or changing gains/routing.
   */
  public async runModeAStableContextAndStream(
    options: DiagnosticModeOptions
  ): Promise<DiagnosticExperimentReport> {
    if (this.disposed) {
      throw new Error('PhysicalLoopbackLatencyTester ya fue liberado.');
    }
    if (this.active) {
      throw new Error('Ya hay una medición física de latencia en curso.');
    }

    this.active = true;
    this.aborted = false;

    const startedAtIso = new Date().toISOString();
    const ctx = options.audioContext;
    const roundCount = Math.max(2, Math.min(5, Math.round(options.roundCount ?? 3)));
    const interRoundPauseMs = Math.max(0, Math.min(5000, Math.round(options.interRoundPauseMs ?? 1000)));
    const stabilizationWindowMs = Math.max(
      0,
      Math.min(3000, Math.round(options.stabilizationWindowMs ?? 500))
    );
    const trialCount = Math.max(3, Math.min(8, Math.round(options.trialCount ?? 5)));

    let streamHandle: SafeDiagnosticStreamHandle | null = null;
    let graph: BoundLoopbackGraph | null = null;
    const rounds: DiagnosticRoundResult[] = [];

    const releaseResources = () => {
      graph?.disposeNodesOnly();
      graph = null;
      this.releaseAcquiredStreamHandle(streamHandle, options);
      streamHandle = null;
    };
    const unregisterCleanup = this.registerCleanup(releaseResources);

    try {
      options.onProgress?.({
        phase: 'initializing',
        completedTrials: 0,
        totalTrials: trialCount,
        currentTrialIndex: 0,
        roundIndex: 1,
        totalRounds: roundCount,
        stabilizationTargetMs: stabilizationWindowMs,
      });

      streamHandle = await this.openSafeDiagnosticStream(ctx, options, 'mode-a-stable');
      const stream = streamHandle.stream;
      graph = await this.attachGraphOnContext(ctx, stream, options);
      const track = stream.getAudioTracks()[0];
      const diagnosticStreamsOpen =
        streamHandle.acquisitionMode === 'shared-engine-stream' ? 0 : 1;

      for (let r = 1; r <= roundCount; r++) {
        if (this.aborted || this.disposed) {
          throw new Error('Medición Modo A cancelada por el usuario.');
        }

        const report = await this.runPassOnBoundGraph({
          graph,
          stream,
          options,
          experimentMode: 'mode-a-stable',
          roundIndex: r,
          totalRounds: roundCount,
          // Run full initial sample discard on Round 1 after node creation; rounds 2..N keep exact same nodes running
          runStabilizationDiscard: r === 1,
          stabilizationWindowMs,
          diagnosticStreamsOpen,
          streamAcquisitionMode: streamHandle.acquisitionMode,
          streamReuseFallbackReason: streamHandle.fallbackReason,
          streamConsumerCountAtCapture: streamHandle.lease?.getConsumerCount(),
        });

        rounds.push({
          roundIndex: r,
          label: `Ronda ${r} (mismo AudioContext + MediaStream + nodos)`,
          audioContextLogicalId: report.audioContextLogicalId,
          contextState: report.contextState,
          sampleRate: report.sampleRate,
          streamId: stream.id ?? report.inputStreamInfo.streamId,
          trackId: track?.id ?? report.inputStreamInfo.trackId,
          streamAcquisitionMode: streamHandle.acquisitionMode,
          streamConsumerCountAtCapture: streamHandle.lease?.getConsumerCount(),
          reopenedStreamInRound: r === 1 && streamHandle.ownsStream,
          rebuiltAudioContextInRound: false,
          report,
        });

        if (r < roundCount) {
          options.onProgress?.({
            phase: 'inter-round-wait',
            completedTrials: trialCount,
            totalTrials: trialCount,
            currentTrialIndex: trialCount,
            roundIndex: r,
            totalRounds: roundCount,
          });
          await this.sleepCancellable(interRoundPauseMs);
        }
      }

      const roundAveragesMs = rounds.map((r) =>
        r.report.status === 'MEDICIÓN COMPLETADA' && r.report.measurement?.valid
          ? r.report.measurement.averageRoundTripMs
          : null
      );
      const stats = computeInterRoundStats(roundAveragesMs);
      const distinctAudioContextIds = Array.from(
        new Set(rounds.map((r) => r.audioContextLogicalId))
      );
      const distinctStreamIds = Array.from(
        new Set(rounds.map((r) => r.streamId).filter((v): v is string => Boolean(v)))
      );
      const allWarnings = Array.from(new Set(rounds.flatMap((r) => r.report.warnings)));

      return {
        experimentId: makeReportId('mode-a'),
        mode: 'mode-a-stable',
        title: 'Modo A — Repetibilidad con AudioContext, MediaStream y nodos estables',
        startedAtIso,
        completedAtIso: new Date().toISOString(),
        status: stats.validRounds === roundCount ? 'COMPLETADO' : 'INVÁLIDO',
        rounds,
        sameAudioContextAcrossRounds: distinctAudioContextIds.length <= 1,
        sameStreamAcrossRounds: distinctStreamIds.length <= 1,
        sameNodesAcrossRounds: true,
        distinctAudioContextIds,
        distinctStreamIds,
        roundAveragesMs,
        ...stats,
        totalRounds: roundCount,
        concurrentStreams:
          rounds[0]?.report.concurrentStreams ??
          buildConcurrentStreamsInfo(options, diagnosticStreamsOpen, streamHandle.acquisitionMode),
        limitationDetected: false,
        limitationReason: null,
        alternativeMethodProposal: null,
        warnings: allWarnings,
        error:
          stats.validRounds === roundCount
            ? null
            : 'Al menos una ronda de Modo A resultó inválida.',
      };
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : String(err ?? 'Error en Modo A.');
      const aborted = this.aborted || this.disposed;
      const roundAveragesMs = rounds.map((r) =>
        r.report.status === 'MEDICIÓN COMPLETADA' && r.report.measurement?.valid
          ? r.report.measurement.averageRoundTripMs
          : null
      );
      const stats = computeInterRoundStats(roundAveragesMs);
      return {
        experimentId: makeReportId('mode-a'),
        mode: 'mode-a-stable',
        title: 'Modo A — Repetibilidad con AudioContext, MediaStream y nodos estables',
        startedAtIso,
        completedAtIso: new Date().toISOString(),
        status: aborted ? 'ABORTADO' : 'INVÁLIDO',
        rounds,
        sameAudioContextAcrossRounds: true,
        sameStreamAcrossRounds: true,
        sameNodesAcrossRounds: true,
        distinctAudioContextIds: Array.from(
          new Set(rounds.map((r) => r.audioContextLogicalId))
        ),
        distinctStreamIds: Array.from(
          new Set(rounds.map((r) => r.streamId).filter((v): v is string => Boolean(v)))
        ),
        roundAveragesMs,
        ...stats,
        totalRounds: roundCount,
        concurrentStreams:
          rounds[0]?.report.concurrentStreams ?? buildConcurrentStreamsInfo(options, 0),
        limitationDetected: false,
        limitationReason: null,
        alternativeMethodProposal: null,
        warnings: Array.from(new Set(rounds.flatMap((r) => r.report.warnings))),
        error: msg,
      };
    } finally {
      this.rejectPendingWaiters = null;
      unregisterCleanup();
      this.active = false;
    }
  }

  /**
   * MODO B — 3 rounds keeping the exact same principal AudioContext while closing ONLY
   * the diagnostic MediaStream and reopening getUserMedia + MediaStreamAudioSourceNode + capture nodes each round.
   * NEVER closes or stops AudioEngine streams and NEVER reconstructs AudioContext.
   */
  public async runModeBReopenMediaStream(
    options: DiagnosticModeOptions
  ): Promise<DiagnosticExperimentReport> {
    if (this.disposed) {
      throw new Error('PhysicalLoopbackLatencyTester ya fue liberado.');
    }
    if (this.active) {
      throw new Error('Ya hay una medición física de latencia en curso.');
    }

    this.active = true;
    this.aborted = false;

    const startedAtIso = new Date().toISOString();
    const ctx = options.audioContext;
    const roundCount = Math.max(2, Math.min(5, Math.round(options.roundCount ?? 3)));
    const interRoundPauseMs = Math.max(0, Math.min(5000, Math.round(options.interRoundPauseMs ?? 350)));
    const stabilizationWindowMs = Math.max(
      0,
      Math.min(3000, Math.round(options.stabilizationWindowMs ?? 500))
    );
    const trialCount = Math.max(3, Math.min(8, Math.round(options.trialCount ?? 5)));

    let activeStreamHandle: SafeDiagnosticStreamHandle | null = null;
    let activeGraph: BoundLoopbackGraph | null = null;
    const rounds: DiagnosticRoundResult[] = [];

    const releaseRoundResources = () => {
      activeGraph?.disposeNodesOnly();
      activeGraph = null;
      this.releaseAcquiredStreamHandle(activeStreamHandle, options);
      activeStreamHandle = null;
    };
    const unregisterCleanup = this.registerCleanup(releaseRoundResources);

    try {
      for (let r = 1; r <= roundCount; r++) {
        if (this.aborted || this.disposed) {
          throw new Error('Medición Modo B cancelada por el usuario.');
        }

        options.onProgress?.({
          phase: 'initializing',
          completedTrials: 0,
          totalTrials: trialCount,
          currentTrialIndex: 0,
          roundIndex: r,
          totalRounds: roundCount,
          stabilizationTargetMs: stabilizationWindowMs,
        });

        activeStreamHandle = await this.openSafeDiagnosticStream(
          ctx,
          options,
          'mode-b-reopen-stream'
        );
        const activeStream = activeStreamHandle.stream;
        activeGraph = await this.attachGraphOnContext(ctx, activeStream, options);
        const track = activeStream.getAudioTracks()[0];

        const report = await this.runPassOnBoundGraph({
          graph: activeGraph,
          stream: activeStream,
          options,
          experimentMode: 'mode-b-reopen-stream',
          roundIndex: r,
          totalRounds: roundCount,
          runStabilizationDiscard: true,
          stabilizationWindowMs,
          diagnosticStreamsOpen: 1,
          streamAcquisitionMode: activeStreamHandle.acquisitionMode,
          streamReuseFallbackReason: activeStreamHandle.fallbackReason,
          streamConsumerCountAtCapture: activeStreamHandle.lease?.getConsumerCount(),
        });

        rounds.push({
          roundIndex: r,
          label: `Ronda ${r} (nuevo getUserMedia + MediaStreamAudioSourceNode · mismo AudioContext)`,
          audioContextLogicalId: report.audioContextLogicalId,
          contextState: report.contextState,
          sampleRate: report.sampleRate,
          streamId: activeStream.id ?? report.inputStreamInfo.streamId,
          trackId: track?.id ?? report.inputStreamInfo.trackId,
          streamAcquisitionMode: activeStreamHandle.acquisitionMode,
          streamConsumerCountAtCapture: activeStreamHandle.lease?.getConsumerCount(),
          reopenedStreamInRound: true,
          rebuiltAudioContextInRound: false,
          report,
        });

        // Close ONLY the diagnostic MediaStream and capture/generator nodes before opening next round's stream
        releaseRoundResources();

        if (r < roundCount) {
          options.onProgress?.({
            phase: 'inter-round-wait',
            completedTrials: trialCount,
            totalTrials: trialCount,
            currentTrialIndex: trialCount,
            roundIndex: r,
            totalRounds: roundCount,
          });
          await this.sleepCancellable(interRoundPauseMs);
        }
      }

      const roundAveragesMs = rounds.map((r) =>
        r.report.status === 'MEDICIÓN COMPLETADA' && r.report.measurement?.valid
          ? r.report.measurement.averageRoundTripMs
          : null
      );
      const stats = computeInterRoundStats(roundAveragesMs);
      const distinctAudioContextIds = Array.from(
        new Set(rounds.map((r) => r.audioContextLogicalId))
      );
      const distinctStreamIds = Array.from(
        new Set(rounds.map((r) => r.streamId).filter((v): v is string => Boolean(v)))
      );
      const allWarnings = Array.from(new Set(rounds.flatMap((r) => r.report.warnings)));

      return {
        experimentId: makeReportId('mode-b'),
        mode: 'mode-b-reopen-stream',
        title: 'Modo B — Repetibilidad con reapertura exclusiva de MediaStream (AudioContext fijo)',
        startedAtIso,
        completedAtIso: new Date().toISOString(),
        status: stats.validRounds === roundCount ? 'COMPLETADO' : 'INVÁLIDO',
        rounds,
        sameAudioContextAcrossRounds: distinctAudioContextIds.length <= 1,
        sameStreamAcrossRounds: false,
        sameNodesAcrossRounds: false,
        distinctAudioContextIds,
        distinctStreamIds,
        roundAveragesMs,
        ...stats,
        totalRounds: roundCount,
        concurrentStreams:
          rounds[0]?.report.concurrentStreams ?? buildConcurrentStreamsInfo(options, 1),
        limitationDetected: false,
        limitationReason: null,
        alternativeMethodProposal: null,
        warnings: allWarnings,
        error:
          stats.validRounds === roundCount
            ? null
            : 'Al menos una ronda de Modo B resultó inválida.',
      };
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : String(err ?? 'Error en Modo B.');
      const aborted = this.aborted || this.disposed;
      const roundAveragesMs = rounds.map((r) =>
        r.report.status === 'MEDICIÓN COMPLETADA' && r.report.measurement?.valid
          ? r.report.measurement.averageRoundTripMs
          : null
      );
      const stats = computeInterRoundStats(roundAveragesMs);
      return {
        experimentId: makeReportId('mode-b'),
        mode: 'mode-b-reopen-stream',
        title: 'Modo B — Repetibilidad con reapertura exclusiva de MediaStream (AudioContext fijo)',
        startedAtIso,
        completedAtIso: new Date().toISOString(),
        status: aborted ? 'ABORTADO' : 'INVÁLIDO',
        rounds,
        sameAudioContextAcrossRounds:
          Array.from(new Set(rounds.map((r) => r.audioContextLogicalId))).length <= 1,
        sameStreamAcrossRounds: false,
        sameNodesAcrossRounds: false,
        distinctAudioContextIds: Array.from(
          new Set(rounds.map((r) => r.audioContextLogicalId))
        ),
        distinctStreamIds: Array.from(
          new Set(rounds.map((r) => r.streamId).filter((v): v is string => Boolean(v)))
        ),
        roundAveragesMs,
        ...stats,
        totalRounds: roundCount,
        concurrentStreams:
          rounds[0]?.report.concurrentStreams ?? buildConcurrentStreamsInfo(options, 0),
        limitationDetected: false,
        limitationReason: null,
        alternativeMethodProposal: null,
        warnings: Array.from(new Set(rounds.flatMap((r) => r.report.warnings))),
        error: msg,
      };
    } finally {
      this.rejectPendingWaiters = null;
      unregisterCleanup();
      this.active = false;
    }
  }

  /**
   * MODO C — Controlled test evaluating principal AudioContext reconstruction while preserving
   * the exact same MediaStream and track, if the browser/runtime permits it safely.
   * Never forces reopening a new MediaStream if preservation fails; records the browser limitation
   * and proposes an alternative isolation protocol.
   */
  public async runModeCRebuildAudioContextKeepStream(
    options: DiagnosticModeOptions
  ): Promise<DiagnosticExperimentReport> {
    if (this.disposed) {
      throw new Error('PhysicalLoopbackLatencyTester ya fue liberado.');
    }
    if (this.active) {
      throw new Error('Ya hay una medición física de latencia en curso.');
    }

    this.active = true;
    this.aborted = false;

    const startedAtIso = new Date().toISOString();
    const stabilizationWindowMs = Math.max(
      0,
      Math.min(3000, Math.round(options.stabilizationWindowMs ?? 500))
    );
    const trialCount = Math.max(3, Math.min(8, Math.round(options.trialCount ?? 5)));
    const rounds: DiagnosticRoundResult[] = [];
    let streamHandle: SafeDiagnosticStreamHandle | null = null;
    let activeGraph: BoundLoopbackGraph | null = null;

    const releaseResources = () => {
      activeGraph?.disposeNodesOnly();
      activeGraph = null;
      this.releaseAcquiredStreamHandle(streamHandle, options);
      streamHandle = null;
    };
    const unregisterCleanup = this.registerCleanup(releaseResources);

    const alternativeMethodText =
      'Método alternativo para separar variables cuando el navegador invalida o no permite reutilizar el MediaStream al cerrar AudioContext: (1) medir variabilidad base con Modo A (mismo contexto + mismo stream), (2) medir variabilidad por reapertura de captura con Modo B (mismo contexto + stream reabierto), y (3) comparar la varianza combinada de ensayos alternando perfiles BALANCED ↔ LOW LATENCY contra la dispersión observada en Modo B.';

    try {
      if (!options.prepareAudioContextRebuild) {
        return {
          experimentId: makeReportId('mode-c'),
          mode: 'mode-c-rebuild-context',
          title: 'Modo C — Reconstrucción de AudioContext principal conservando MediaStream',
          startedAtIso,
          completedAtIso: new Date().toISOString(),
          status: 'COMPLETADO CON LIMITACIÓN',
          rounds: [],
          sameAudioContextAcrossRounds: true,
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
          totalRounds: 2,
          concurrentStreams: buildConcurrentStreamsInfo(options, 0),
          streamPreservedAcrossRebuild: false,
          limitationDetected: true,
          limitationReason:
            'No está disponible el controlador de reconstrucción del AudioContext principal de AudioEngine.',
          alternativeMethodProposal: alternativeMethodText,
          warnings: [],
          error: null,
        };
      }

      const ctx1 = options.audioContext;
      const initialProfile: 'balanced' | 'low-latency' =
        options.performanceProfile === 'low-latency' ? 'low-latency' : 'balanced';
      const targetProfile: 'balanced' | 'low-latency' =
        initialProfile === 'balanced' ? 'low-latency' : 'balanced';

      options.onProgress?.({
        phase: 'initializing',
        completedTrials: 0,
        totalTrials: trialCount,
        currentTrialIndex: 0,
        roundIndex: 1,
        totalRounds: 2,
        stabilizationTargetMs: stabilizationWindowMs,
      });

      streamHandle = await this.openSafeDiagnosticStream(
        ctx1,
        options,
        'mode-c-rebuild-context'
      );
      const stream = streamHandle.stream;
      activeGraph = await this.attachGraphOnContext(ctx1, stream, options);
      const track = stream.getAudioTracks()[0];
      const diagnosticStreamsOpen =
        streamHandle.acquisitionMode === 'shared-engine-stream' ? 0 : 1;

      const round1Report = await this.runPassOnBoundGraph({
        graph: activeGraph,
        stream,
        options: {
          ...options,
          performanceProfile: initialProfile,
        },
        experimentMode: 'mode-c-rebuild-context',
        roundIndex: 1,
        totalRounds: 2,
        runStabilizationDiscard: true,
        stabilizationWindowMs,
        diagnosticStreamsOpen,
        streamAcquisitionMode: streamHandle.acquisitionMode,
        streamReuseFallbackReason: streamHandle.fallbackReason,
        streamConsumerCountAtCapture: streamHandle.lease?.getConsumerCount(),
      });

      rounds.push({
        roundIndex: 1,
        label: `Ronda 1 previa al rebuild (${initialProfile.toUpperCase()} · ${round1Report.audioContextLogicalId})`,
        audioContextLogicalId: round1Report.audioContextLogicalId,
        contextState: round1Report.contextState,
        sampleRate: round1Report.sampleRate,
        streamId: stream.id ?? round1Report.inputStreamInfo.streamId,
        trackId: track?.id ?? round1Report.inputStreamInfo.trackId,
        streamAcquisitionMode: streamHandle.acquisitionMode,
        streamConsumerCountAtCapture: streamHandle.lease?.getConsumerCount(),
        reopenedStreamInRound: streamHandle.ownsStream,
        rebuiltAudioContextInRound: false,
        report: round1Report,
      });

      // Detach ONLY AudioContext-1 bound diagnostic nodes, intentionally keeping `stream` open and active
      activeGraph.disposeNodesOnly();
      activeGraph = null;

      if (options.safetyCheck) {
        const preRebuildSafety = options.safetyCheck();
        if (!preRebuildSafety.safe) {
          throw new Error(
            preRebuildSafety.reason ??
              'Modo C abortado antes de reconstruir AudioContext por condición de seguridad.'
          );
        }
      }

      if (track && track.readyState && track.readyState !== 'live') {
        const reason = `El MediaStreamTrack de diagnóstico pasó a estado "${track.readyState}" antes de iniciar la reconstrucción del AudioContext.`;
        return {
          experimentId: makeReportId('mode-c'),
          mode: 'mode-c-rebuild-context',
          title: 'Modo C — Reconstrucción de AudioContext principal conservando MediaStream',
          startedAtIso,
          completedAtIso: new Date().toISOString(),
          status: 'COMPLETADO CON LIMITACIÓN',
          rounds,
          sameAudioContextAcrossRounds: true,
          sameStreamAcrossRounds: true,
          sameNodesAcrossRounds: false,
          distinctAudioContextIds: [round1Report.audioContextLogicalId],
          distinctStreamIds: stream.id ? [stream.id] : [],
          roundAveragesMs: [round1Report.measurement?.averageRoundTripMs ?? null],
          ...computeInterRoundStats([round1Report.measurement?.averageRoundTripMs ?? null]),
          totalRounds: 2,
          concurrentStreams: round1Report.concurrentStreams,
          streamPreservedAcrossRebuild: false,
          limitationDetected: true,
          limitationReason: reason,
          alternativeMethodProposal: alternativeMethodText,
          warnings: round1Report.warnings,
          error: null,
        };
      }

      options.onProgress?.({
        phase: 'rebuilding-context',
        completedTrials: 0,
        totalTrials: trialCount,
        currentTrialIndex: 0,
        roundIndex: 2,
        totalRounds: 2,
      });

      const rebuilt = await options.prepareAudioContextRebuild(targetProfile);
      if (this.aborted || this.disposed) {
        throw new Error('Modo C cancelado durante la reconstrucción del AudioContext principal.');
      }

      const ctx2 = rebuilt.audioContext;
      const trackStateAfterRebuild = track?.readyState ?? 'unknown';

      // Verify genuine rebuild + live MediaStream preservation (NO forced fallback to a new getUserMedia)
      let limitationReason: string | null = null;
      if (rebuilt.error) {
        limitationReason = `AudioEngine reportó error reconstruyendo AudioContext: ${rebuilt.error}`;
      } else if (!ctx2 || (ctx2.state as string) === 'closed') {
        limitationReason =
          'El AudioContext reconstruido no quedó disponible o está cerrado tras el cambio de perfil.';
      } else if (ctx2 === ctx1) {
        limitationReason =
          'AudioEngine devolvió exactamente la misma instancia de AudioContext tras cambiar el perfil; no hubo reconstrucción aislable del contexto.';
      } else if (rebuilt.latencyHintRebuildPending) {
        limitationReason =
          'La reconstrucción del AudioContext quedó pendiente en AudioEngine (no completada en reposo).';
      } else if (track && track.readyState && track.readyState !== 'live') {
        limitationReason = `Al cerrar el AudioContext anterior, el navegador terminó el MediaStreamTrack conservado (readyState="${trackStateAfterRebuild}"). No se fuerza una reapertura de getUserMedia para no mezclar variables.`;
      }

      if (limitationReason || !ctx2) {
        return {
          experimentId: makeReportId('mode-c'),
          mode: 'mode-c-rebuild-context',
          title: 'Modo C — Reconstrucción de AudioContext principal conservando MediaStream',
          startedAtIso,
          completedAtIso: new Date().toISOString(),
          status: 'COMPLETADO CON LIMITACIÓN',
          rounds,
          sameAudioContextAcrossRounds: ctx2 === ctx1,
          sameStreamAcrossRounds: true,
          sameNodesAcrossRounds: false,
          distinctAudioContextIds: Array.from(
            new Set([
              round1Report.audioContextLogicalId,
              ...(ctx2 ? [getLogicalAudioContextId(ctx2)] : []),
            ])
          ),
          distinctStreamIds: stream.id ? [stream.id] : [],
          roundAveragesMs: [round1Report.measurement?.averageRoundTripMs ?? null],
          ...computeInterRoundStats([round1Report.measurement?.averageRoundTripMs ?? null]),
          totalRounds: 2,
          concurrentStreams: round1Report.concurrentStreams,
          streamPreservedAcrossRebuild: false,
          limitationDetected: true,
          limitationReason:
            limitationReason ??
            'No fue posible validar la conservación segura del MediaStream tras reconstruir AudioContext.',
          alternativeMethodProposal: alternativeMethodText,
          warnings: round1Report.warnings,
          error: null,
        };
      }

      if (ctx2.state === 'suspended' && typeof ctx2.resume === 'function') {
        await ctx2.resume();
      }

      const round2Options: PhysicalLoopbackMeasureOptions = {
        ...options,
        audioContext: ctx2,
        performanceProfile: rebuilt.performanceProfile,
        requestedLatencyHint: rebuilt.requestedLatencyHint,
        appliedLatencyHint: rebuilt.appliedLatencyHint,
        audioBackend: rebuilt.audioBackend,
        outputDeviceId: rebuilt.outputDeviceId ?? options.outputDeviceId,
        outputDeviceLabel: rebuilt.outputDeviceLabel ?? options.outputDeviceLabel,
        availableOutputDevicesCount:
          rebuilt.availableOutputDevicesCount ?? options.availableOutputDevicesCount,
        outputSinkApplied: rebuilt.outputSinkApplied ?? options.outputSinkApplied,
        outputSinkWarning: rebuilt.outputSinkWarning ?? options.outputSinkWarning,
      };

      try {
        activeGraph = await this.attachGraphOnContext(ctx2, stream, round2Options);
      } catch (bindErr) {
        const bindMsg =
          bindErr instanceof Error ? bindErr.message : String(bindErr ?? 'Error');
        const reason = `El navegador rechazó crear MediaStreamAudioSourceNode con el MediaStream conservado en la nueva instancia de AudioContext (${bindMsg}). No se fuerza un nuevo getUserMedia.`;
        return {
          experimentId: makeReportId('mode-c'),
          mode: 'mode-c-rebuild-context',
          title: 'Modo C — Reconstrucción de AudioContext principal conservando MediaStream',
          startedAtIso,
          completedAtIso: new Date().toISOString(),
          status: 'COMPLETADO CON LIMITACIÓN',
          rounds,
          sameAudioContextAcrossRounds: false,
          sameStreamAcrossRounds: true,
          sameNodesAcrossRounds: false,
          distinctAudioContextIds: [
            round1Report.audioContextLogicalId,
            getLogicalAudioContextId(ctx2),
          ],
          distinctStreamIds: stream.id ? [stream.id] : [],
          roundAveragesMs: [round1Report.measurement?.averageRoundTripMs ?? null],
          ...computeInterRoundStats([round1Report.measurement?.averageRoundTripMs ?? null]),
          totalRounds: 2,
          concurrentStreams: round1Report.concurrentStreams,
          streamPreservedAcrossRebuild: false,
          limitationDetected: true,
          limitationReason: reason,
          alternativeMethodProposal: alternativeMethodText,
          warnings: round1Report.warnings,
          error: null,
        };
      }

      const round2Report = await this.runPassOnBoundGraph({
        graph: activeGraph,
        stream,
        options: round2Options,
        experimentMode: 'mode-c-rebuild-context',
        roundIndex: 2,
        totalRounds: 2,
        runStabilizationDiscard: true,
        stabilizationWindowMs,
        diagnosticStreamsOpen,
        streamAcquisitionMode: streamHandle.acquisitionMode,
        streamReuseFallbackReason: streamHandle.fallbackReason,
        streamConsumerCountAtCapture: streamHandle.lease?.getConsumerCount(),
      });

      rounds.push({
        roundIndex: 2,
        label: `Ronda 2 tras rebuild (${targetProfile.toUpperCase()} · ${round2Report.audioContextLogicalId} · mismo MediaStream)`,
        audioContextLogicalId: round2Report.audioContextLogicalId,
        contextState: round2Report.contextState,
        sampleRate: round2Report.sampleRate,
        streamId: stream.id ?? round2Report.inputStreamInfo.streamId,
        trackId: track?.id ?? round2Report.inputStreamInfo.trackId,
        streamAcquisitionMode: streamHandle.acquisitionMode,
        streamConsumerCountAtCapture: streamHandle.lease?.getConsumerCount(),
        reopenedStreamInRound: false,
        rebuiltAudioContextInRound: true,
        report: round2Report,
      });

      const roundAveragesMs = rounds.map((r) =>
        r.report.status === 'MEDICIÓN COMPLETADA' && r.report.measurement?.valid
          ? r.report.measurement.averageRoundTripMs
          : null
      );
      const stats = computeInterRoundStats(roundAveragesMs);
      const distinctAudioContextIds = Array.from(
        new Set(rounds.map((r) => r.audioContextLogicalId))
      );
      const distinctStreamIds = Array.from(
        new Set(rounds.map((r) => r.streamId).filter((v): v is string => Boolean(v)))
      );

      const round2Confirmed = round2Report.status === 'MEDICIÓN COMPLETADA' && round2Report.stabilization.confirmed;

      return {
        experimentId: makeReportId('mode-c'),
        mode: 'mode-c-rebuild-context',
        title: 'Modo C — Reconstrucción de AudioContext principal conservando MediaStream',
        startedAtIso,
        completedAtIso: new Date().toISOString(),
        status: round2Confirmed ? 'COMPLETADO' : 'COMPLETADO CON LIMITACIÓN',
        rounds,
        sameAudioContextAcrossRounds: distinctAudioContextIds.length <= 1,
        sameStreamAcrossRounds: distinctStreamIds.length <= 1,
        sameNodesAcrossRounds: false,
        distinctAudioContextIds,
        distinctStreamIds,
        roundAveragesMs,
        ...stats,
        totalRounds: 2,
        concurrentStreams: round2Report.concurrentStreams,
        streamPreservedAcrossRebuild: round2Confirmed,
        limitationDetected: !round2Confirmed,
        limitationReason: round2Confirmed
          ? null
          : round2Report.error ??
            'La captura con el MediaStream conservado no entregó señal estable tras reconstruir el AudioContext.',
        alternativeMethodProposal: round2Confirmed ? null : alternativeMethodText,
        warnings: Array.from(new Set(rounds.flatMap((r) => r.report.warnings))),
        error: round2Confirmed ? null : round2Report.error,
      };
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : String(err ?? 'Error en Modo C.');
      const aborted = this.aborted || this.disposed;
      const roundAveragesMs = rounds.map((r) =>
        r.report.status === 'MEDICIÓN COMPLETADA' && r.report.measurement?.valid
          ? r.report.measurement.averageRoundTripMs
          : null
      );
      const stats = computeInterRoundStats(roundAveragesMs);
      return {
        experimentId: makeReportId('mode-c'),
        mode: 'mode-c-rebuild-context',
        title: 'Modo C — Reconstrucción de AudioContext principal conservando MediaStream',
        startedAtIso,
        completedAtIso: new Date().toISOString(),
        status: aborted ? 'ABORTADO' : 'INVÁLIDO',
        rounds,
        sameAudioContextAcrossRounds:
          Array.from(new Set(rounds.map((r) => r.audioContextLogicalId))).length <= 1,
        sameStreamAcrossRounds: true,
        sameNodesAcrossRounds: false,
        distinctAudioContextIds: Array.from(
          new Set(rounds.map((r) => r.audioContextLogicalId))
        ),
        distinctStreamIds: Array.from(
          new Set(rounds.map((r) => r.streamId).filter((v): v is string => Boolean(v)))
        ),
        roundAveragesMs,
        ...stats,
        totalRounds: 2,
        concurrentStreams:
          rounds[0]?.report.concurrentStreams ?? buildConcurrentStreamsInfo(options, 0),
        streamPreservedAcrossRebuild: false,
        limitationDetected: !aborted,
        limitationReason: aborted ? null : msg,
        alternativeMethodProposal: aborted ? null : alternativeMethodText,
        warnings: Array.from(new Set(rounds.flatMap((r) => r.report.warnings))),
        error: msg,
      };
    } finally {
      this.rejectPendingWaiters = null;
      unregisterCleanup();
      this.active = false;
    }
  }
}
