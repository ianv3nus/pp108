import type { PerformanceProfileId } from '../engine/PerformanceProfile';
import type {
  CaseAudioBackendKind,
  CaseNativeAudioBridgeGlobal,
  HostAudioPlatform,
  NativeAudioBridgeCapabilities,
  NativeAudioDeviceDescriptor,
  NativeAudioEngineStatus,
  NativeAudioLifecycleState,
  NativeAudioStartConfig,
  NativeAudioStartResult,
  NativeBackendSelectionMode,
  NativeBufferFramesOption,
  NativeLoopbackProbeRequest,
  NativeLoopbackProbeResponse,
} from './NativeAudioBridgeContract';

export type {
  CaseAudioBackendKind,
  CaseNativeAudioBridgeGlobal,
  HostAudioPlatform,
  NativeAudioBridgeCapabilities,
  NativeAudioDeviceDescriptor,
  NativeAudioEngineStatus,
  NativeAudioLifecycleState,
  NativeAudioStartConfig,
  NativeAudioStartResult,
  NativeBackendSelectionMode,
  NativeBufferFramesOption,
  NativeLoopbackProbeRequest,
  NativeLoopbackProbeResponse,
};

export interface WebAudioParameterLimitation {
  id:
    | 'hardware-buffer-size'
    | 'os-shared-mixer-bypass'
    | 'mediastream-capture-fifo'
    | 'decoupled-adc-dac-clocks'
    | 'driver-exclusive-access';
  parameter: string;
  controllableInWebAudio: false;
  webAudioBehavior: string;
  physicalImpactMsEstimate: string;
  requiredArchitecture: string;
}

export interface AppliedCaptureConstraintDiagnostics {
  deviceId: string;
  deviceLabel: string;
  requestedSampleRateHz: number;
  appliedSampleRateHz: number | null;
  requestedLatencySec: number;
  appliedLatencyMs: number | null;
  postAcquireLatencyConstraintApplied: boolean;
  capabilityLatencyMinMs: number | null;
  capabilityLatencyMaxMs: number | null;
  channelCount: number | null;
  echoCancellation: boolean | null;
  noiseSuppression: boolean | null;
  autoGainControl: boolean | null;
  fallbackWithoutLatencyConstraintUsed: boolean;
}

export interface PlatformBackendCompatibilityDescriptor {
  platform: Exclude<HostAudioPlatform, 'unknown'>;
  backends: readonly {
    backend: CaseAudioBackendKind;
    priorityOrder: number;
    implemented: boolean;
    note: string;
  }[];
}

export const PLATFORM_BACKEND_ROADMAP: readonly PlatformBackendCompatibilityDescriptor[] = [
  {
    platform: 'windows',
    backends: [
      {
        backend: 'native-asio-bridge',
        priorityOrder: 1,
        implemented: true,
        note: 'Prioridad 1 en Desktop Windows: driver ASIO nativo vía COM (HKLM\\SOFTWARE\\ASIO) y callback full-duplex directo.',
      },
      {
        backend: 'native-wasapi-exclusive',
        priorityOrder: 2,
        implemented: true,
        note: 'Prioridad 2 en Desktop Windows: WASAPI Exclusive Event-Driven (MMCSS Pro Audio, bypass mezclador SO).',
      },
      {
        backend: 'native-wasapi-shared',
        priorityOrder: 3,
        implemented: true,
        note: 'Prioridad 3 en Desktop Windows: WASAPI Shared de compatibilidad (IAudioClient3 baja latencia).',
      },
      {
        backend: 'web-audioworklet',
        priorityOrder: 4,
        implemented: true,
        note: 'Modo exclusivo de la versión Web / Preview sin componente nativo.',
      },
    ],
  },
  {
    platform: 'macos',
    backends: [
      {
        backend: 'native-coreaudio-hal',
        priorityOrder: 1,
        implemented: false,
        note: 'Contrato arquitectónico preparado; implementación nativa CoreAudio HAL pendiente de validación en macOS.',
      },
      {
        backend: 'web-audioworklet',
        priorityOrder: 2,
        implemented: true,
        note: 'Modo operativo actual en navegador web / Preview.',
      },
    ],
  },
  {
    platform: 'linux',
    backends: [
      {
        backend: 'native-jack-alsa',
        priorityOrder: 1,
        implemented: false,
        note: 'Contrato arquitectónico preparado; implementación nativa JACK/ALSA pendiente de validación en Linux.',
      },
      {
        backend: 'web-audioworklet',
        priorityOrder: 2,
        implemented: true,
        note: 'Modo operativo actual en navegador web / Preview.',
      },
    ],
  },
];

export interface AudioBackendArchitectureSnapshot {
  platform: HostAudioPlatform;
  distributionMode: 'desktop-native-host' | 'web-browser';
  activeBackend: CaseAudioBackendKind;
  nativeBridgeDetected: boolean;
  nativeBridgeCapabilities: NativeAudioBridgeCapabilities | null;
  nativeEngineStatus: NativeAudioEngineStatus | null;
  recommendedNativeBackendForPlatform: Exclude<
    CaseAudioBackendKind,
    'web-audioworklet' | 'web-scriptprocessor-fallback'
  >;
  canControlHardwareBufferSize: boolean;
  canBypassOsSharedMixer: boolean;
  canInspectCaptureFifoDepth: boolean;
  canSynchronizeAdcDacCallbacks: boolean;
  canGuaranteeUnder20MsRtl: boolean;
  workletRenderQuantumFrames: number;
  appliedSampleRateHz: number;
  performanceProfile: PerformanceProfileId;
  requestedLatencyHint: AudioContextLatencyCategory;
  appliedLatencyHint: AudioContextLatencyCategory | null;
  captureConstraints: AppliedCaptureConstraintDiagnostics | null;
  webAudioLimitations: readonly WebAudioParameterLimitation[];
  platformCompatibilityRoadmap: readonly PlatformBackendCompatibilityDescriptor[];
  architecturalConclusion: string;
}

export const WEB_AUDIO_PARAMETER_LIMITATIONS: readonly WebAudioParameterLimitation[] = [
  {
    id: 'hardware-buffer-size',
    parameter: 'Buffer size de hardware (32 / 64 / 128 samples)',
    controllableInWebAudio: false,
    webAudioBehavior:
      'AudioWorklet siempre ejecuta bloques fijos de 128 samples y AudioContext solo acepta latencyHint ("interactive"/"balanced"/"playback" o segundos), sin permitir seleccionar tamaño de buffer del driver.',
    physicalImpactMsEstimate:
      'Fija el bloque mínimo del navegador (en Windows Chromium WASAPI Shared suele quedarse en 10 ms = 480 samples por callback de dispositivo).',
    requiredArchitecture:
      'Backend nativo con acceso directo a driver (ASIO / WASAPI Exclusive / CoreAudio HAL / JACK-ALSA).',
  },
  {
    id: 'os-shared-mixer-bypass',
    parameter: 'Bypass del mezclador compartido del SO (WASAPI Shared / Audio Engine)',
    controllableInWebAudio: false,
    webAudioBehavior:
      'Web Audio en navegador pasa obligatoriamente por el mezclador compartido del sistema operativo, que agrega colas de mezcla, buffering de seguridad y posible SRC del SO.',
    physicalImpactMsEstimate:
      '+20 a +45 ms en ruta combinada captura/salida bajo Windows WASAPI Shared.',
    requiredArchitecture:
      'WASAPI Exclusive Event-Driven o driver ASIO directo mediante proceso nativo integrado.',
  },
  {
    id: 'mediastream-capture-fifo',
    parameter: 'Profundidad inicial y FIFO de captura de MediaStreamAudioSourceNode',
    controllableInWebAudio: false,
    webAudioBehavior:
      'getUserMedia() acepta latency: { ideal: 0 } como preferencia no vinculante, pero el FIFO asíncrono + resampler de deriva entre captura OS y render Web Audio varía entre sesiones/reconstrucciones (~9.33 ms observados en Control A/A).',
    physicalImpactMsEstimate:
      '+25 a +45 ms de buffer de captura + varianza de ~9 ms entre reconstrucciones.',
    requiredArchitecture:
      'Lectura/escritura en callback único síncrono del mismo reloj hardware (ASIO/WASAPI Exclusive/CoreAudio/JACK).',
  },
  {
    id: 'decoupled-adc-dac-clocks',
    parameter: 'Sincronización única entrada ADC + salida DAC (Single Full-Duplex Callback)',
    controllableInWebAudio: false,
    webAudioBehavior:
      'Web Audio separa MediaStreamTrack de captura (hilo/dispositivo de entrada) y AudioDestinationNode (hilo de salida) en dos streams independientes sin acoplamiento por interrupción hardware.',
    physicalImpactMsEstimate:
      'Duplica colas de doble buffering y obliga a FIFO intermedio para absorber deriva.',
    requiredArchitecture:
      'Stream full-duplex unificado en backend nativo (ASIO / WASAPI Exclusive Event-Driven).',
  },
  {
    id: 'driver-exclusive-access',
    parameter: 'Selección de driver ASIO / CoreAudio HAL / ALSA-JACK sin sandbox',
    controllableInWebAudio: false,
    webAudioBehavior:
      'La especificación W3C Web Audio + MediaDevices no expone API para enumerar o abrir drivers ASIO en Windows ni ajustar quantum exclusivo.',
    physicalImpactMsEstimate:
      'Impide bajar determinísticamente de ~70–85 ms a ≤ 20 ms en Windows dentro de Chromium puro.',
    requiredArchitecture:
      'Motor nativo integrado exclusivamente en la distribución Desktop de C.A.S.E. (mientras la versión Web conserva AudioWorklet sin descargas nativas).',
  },
];

export function detectHostAudioPlatform(
  userAgent?: string,
  platformStr?: string
): HostAudioPlatform {
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  const ua = (userAgent ?? nav?.userAgent ?? '').toLowerCase();
  const plat = (platformStr ?? nav?.platform ?? '').toLowerCase();
  const combined = `${plat} ${ua}`;
  if (combined.includes('win')) return 'windows';
  if (combined.includes('mac') || combined.includes('darwin')) return 'macos';
  if (combined.includes('linux') || combined.includes('x11')) return 'linux';
  return 'unknown';
}

export function getRecommendedNativeBackend(
  platform: HostAudioPlatform
): Exclude<
  CaseAudioBackendKind,
  'web-audioworklet' | 'web-scriptprocessor-fallback'
> {
  switch (platform) {
    case 'windows':
      return 'native-asio-bridge';
    case 'macos':
      return 'native-coreaudio-hal';
    case 'linux':
      return 'native-jack-alsa';
    default:
      return 'native-wasapi-exclusive';
  }
}

export function readGlobalNativeAudioBridge(): CaseNativeAudioBridgeGlobal | null {
  if (typeof globalThis === 'undefined') return null;
  const bridge = (
    globalThis as unknown as {
      __CASE_NATIVE_AUDIO_BRIDGE__?: CaseNativeAudioBridgeGlobal;
    }
  ).__CASE_NATIVE_AUDIO_BRIDGE__;
  if (
    !bridge ||
    typeof bridge.isConnected !== 'function' ||
    typeof bridge.getCapabilities !== 'function'
  ) {
    return null;
  }
  return bridge;
}

export function inspectAudioBackendArchitecture(input: {
  runtimeBackend: 'uninitialized' | 'audioworklet' | 'scriptprocessor-fallback';
  sampleRateHz: number;
  performanceProfile: PerformanceProfileId;
  requestedLatencyHint: AudioContextLatencyCategory;
  appliedLatencyHint: AudioContextLatencyCategory | null;
  captureConstraints: AppliedCaptureConstraintDiagnostics | null;
  userAgent?: string;
  platformStr?: string;
}): AudioBackendArchitectureSnapshot {
  const platform = detectHostAudioPlatform(input.userAgent, input.platformStr);
  const recommendedNativeBackend = getRecommendedNativeBackend(platform);
  const bridge = readGlobalNativeAudioBridge();
  const bridgeConnected = Boolean(bridge && bridge.isConnected());
  const nativeCaps = bridgeConnected ? bridge!.getCapabilities() : null;
  const nativeStatus =
    bridge && typeof bridge.getStatus === 'function' ? bridge.getStatus() : null;

  const nativeStreamActive = Boolean(
    bridgeConnected &&
      nativeCaps &&
      nativeCaps.synchronizedAdcDacCallback &&
      (!nativeStatus || nativeStatus.state === 'running' || nativeStatus.activeBackend !== 'web-audioworklet')
  );

  const activeBackend: CaseAudioBackendKind = nativeStreamActive
    ? nativeCaps!.backend
    : input.runtimeBackend === 'scriptprocessor-fallback'
      ? 'web-scriptprocessor-fallback'
      : 'web-audioworklet';

  const canControlHardwareBufferSize = Boolean(nativeStreamActive);
  const canBypassOsSharedMixer = Boolean(nativeStreamActive && nativeCaps?.exclusiveMode);
  const canInspectCaptureFifoDepth = Boolean(nativeStreamActive);
  const canSynchronizeAdcDacCallbacks = Boolean(
    nativeStreamActive && nativeCaps?.synchronizedAdcDacCallback
  );
  const canGuaranteeUnder20MsRtl = Boolean(
    nativeStreamActive &&
      nativeCaps &&
      nativeCaps.exclusiveMode &&
      nativeCaps.bufferFrames <= 128 &&
      nativeCaps.sampleRateHz >= 44100 &&
      nativeCaps.synchronizedAdcDacCallback
  );

  const architecturalConclusion = nativeStreamActive
    ? `Backend nativo activo (${nativeCaps!.backend} · ${nativeCaps!.driverName} · ${nativeCaps!.deviceName} · ${nativeCaps!.bufferFrames} samples @ ${nativeCaps!.sampleRateHz} Hz · ${nativeCaps!.exclusiveMode ? 'exclusivo/sin mezclador SO' : 'modo compartido'}). Apto para validar RTL física ≤ 20 ms mediante loopback real.`
    : bridge
      ? `Entorno Desktop detectado con bridge nativo (${nativeStatus?.state ?? 'en espera'}). Seleccioná tu interfaz de audio en modo ASIO o WASAPI Exclusive para operar el motor nativo de baja latencia.`
      : platform === 'windows'
        ? 'Versión Web / Preview ejecutando exclusivamente sobre Web Audio / AudioWorklet en Windows (WASAPI Shared). C.A.S.E. solicita latency: 0, latencyHint="interactive", 48 kHz nativo y 128 samples (2.67 ms), pero Chromium + WASAPI Shared imponen un piso físico fuera del control del navegador. Para RTL ≤ 20 ms en Windows usar la distribución Desktop con motor nativo ASIO / WASAPI Exclusive.'
        : 'Versión Web / Preview ejecutando exclusivamente sobre Web Audio / AudioWorklet del navegador sin dependencias nativas.';

  return {
    platform,
    distributionMode: bridge ? 'desktop-native-host' : 'web-browser',
    activeBackend,
    nativeBridgeDetected: nativeStreamActive,
    nativeBridgeCapabilities: nativeCaps,
    nativeEngineStatus: nativeStatus,
    recommendedNativeBackendForPlatform: recommendedNativeBackend,
    canControlHardwareBufferSize,
    canBypassOsSharedMixer,
    canInspectCaptureFifoDepth,
    canSynchronizeAdcDacCallbacks,
    canGuaranteeUnder20MsRtl,
    workletRenderQuantumFrames: nativeStreamActive ? nativeCaps!.bufferFrames : 128,
    appliedSampleRateHz: nativeStreamActive ? nativeCaps!.sampleRateHz : input.sampleRateHz,
    performanceProfile: input.performanceProfile,
    requestedLatencyHint: input.requestedLatencyHint,
    appliedLatencyHint: input.appliedLatencyHint,
    captureConstraints: input.captureConstraints,
    webAudioLimitations: WEB_AUDIO_PARAMETER_LIMITATIONS,
    platformCompatibilityRoadmap: PLATFORM_BACKEND_ROADMAP,
    architecturalConclusion,
  };
}

