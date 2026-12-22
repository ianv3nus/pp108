import {
  clampManualTrimMs,
} from '../engine/AudioLatencyManager';
import {
  DEFAULT_EXPERIMENTAL_LAB_CONFIG,
  EXPERIMENTAL_TAPE_INVERSION_ENABLED,
  type ExperimentalLabConfig,
} from '../cassette/TapeCompatibility';
import { UniversalModuleRegistry } from './UniversalModuleRegistry';
import {
  CORE_UNIVERSAL_MODULE_API_VERSION,
  type UniversalModuleDefinition,
  type UniversalModuleRuntimeHandle,
} from './UniversalModuleTypes';

export const UNIVERSAL_MODULE_MIDI_CONTROL_BRIDGE = 'universal:midi-control-bridge' as const;
export const UNIVERSAL_MODULE_COMPATIBILITY_LAB = 'universal:compatibility-lab' as const;
export const UNIVERSAL_MODULE_LOOPBACK_CALIBRATOR = 'universal:physical-loopback-calibrator' as const;
export const UNIVERSAL_MODULE_TRANSPORT_AUTOLOCATOR = 'universal:transport-autolocator' as const;
export const UNIVERSAL_MODULE_CALIBRATION_OSCILLATOR = 'universal:calibration-oscillator' as const;

export const BUILTIN_UNIVERSAL_MODULE_IDS = [
  UNIVERSAL_MODULE_MIDI_CONTROL_BRIDGE,
  UNIVERSAL_MODULE_COMPATIBILITY_LAB,
  UNIVERSAL_MODULE_LOOPBACK_CALIBRATOR,
  UNIVERSAL_MODULE_TRANSPORT_AUTOLOCATOR,
  UNIVERSAL_MODULE_CALIBRATION_OSCILLATOR,
] as const;

export type BuiltinUniversalModuleId = (typeof BUILTIN_UNIVERSAL_MODULE_IDS)[number];

export const CALIBRATION_OSC_MIN_HZ = 20;
export const CALIBRATION_OSC_MAX_HZ = 18000;
export const CALIBRATION_OSC_MIN_DB = -40;
export const CALIBRATION_OSC_MAX_DB = -6;
export const CALIBRATION_OSC_DEFAULT_HZ = 1000;
export const CALIBRATION_OSC_DEFAULT_DB = -20; // 0 VU en C.A.S.E. (-20 dBFS = 0.1 lineal)

export function decodeCompatibilityLabParams(
  params: Readonly<Record<string, number>>
): Partial<ExperimentalLabConfig> {
  const eqCode = Math.round(params.playbackEqOverride ?? 0);
  const eqMicrosecondsOverride: number | null =
    eqCode === 1 ? 70 : eqCode === 2 ? 120 : null;
  const nrCode = Math.round(params.nrDecodeOverride ?? 0);
  const nrDecodeOverride: ExperimentalLabConfig['nrDecodeOverride'] =
    nrCode === 1
      ? 'bypass'
      : nrCode === 2
      ? 'dbx-type-ii'
      : nrCode === 3
      ? 'dolby-b'
      : nrCode === 4
      ? 'dolby-c'
      : 'machine-default';

  const rawHeadOffset = params.virtualHeadOffsetMm;
  const rawHeadWidth = params.virtualHeadWidthMm;
  return {
    virtualHeadOffsetMm:
      typeof rawHeadOffset === 'number' && Number.isFinite(rawHeadOffset)
        ? rawHeadOffset
        : DEFAULT_EXPERIMENTAL_LAB_CONFIG.virtualHeadOffsetMm,
    virtualHeadWidthMm:
      typeof rawHeadWidth === 'number' && Number.isFinite(rawHeadWidth) && rawHeadWidth >= 0
        ? rawHeadWidth
        : DEFAULT_EXPERIMENTAL_LAB_CONFIG.virtualHeadWidthMm,
    virtualAzimuthOffsetDeg: params.virtualAzimuthOffsetDeg ?? 0,
    speedOverrideRatio: params.speedOverrideRatio ?? 0,
    crossTrackSpilloverGain: params.crossTrackSpilloverGain ?? 0,
    eqMicrosecondsOverride,
    nrDecodeOverride,
    magneticResponseTrimDb: params.magneticResponseTrimDb ?? 0,
  };
}

export function encodeCompatibilityLabParams(
  lab: ExperimentalLabConfig
): Record<string, number> {
  const eqCode =
    lab.eqMicrosecondsOverride === 70 ? 1 : lab.eqMicrosecondsOverride === 120 ? 2 : 0;
  const nrCode =
    lab.nrDecodeOverride === 'bypass'
      ? 1
      : lab.nrDecodeOverride === 'dbx-type-ii'
      ? 2
      : lab.nrDecodeOverride === 'dolby-b'
      ? 3
      : lab.nrDecodeOverride === 'dolby-c'
      ? 4
      : 0;
  return {
    virtualHeadOffsetMm: lab.virtualHeadOffsetMm,
    virtualHeadWidthMm: lab.virtualHeadWidthMm,
    virtualAzimuthOffsetDeg: lab.virtualAzimuthOffsetDeg,
    speedOverrideRatio: lab.speedOverrideRatio,
    crossTrackSpilloverGain: lab.crossTrackSpilloverGain,
    playbackEqOverride: eqCode,
    nrDecodeOverride: nrCode,
    magneticResponseTrimDb: lab.magneticResponseTrimDb,
  };
}

const MIDI_BRIDGE_MODULE: UniversalModuleDefinition = {
  moduleId: UNIVERSAL_MODULE_MIDI_CONTROL_BRIDGE,
  name: 'Puente Bidireccional de Superficie MIDI',
  shortName: 'Control MIDI',
  description:
    'Adapta controladores externos MIDI (CC 7/14 bits, encoders relativos, PitchBend, MMC y feedback LED/motor) sobre los controles reales expuestos por la ROM anfitriona.',
  category: 'control-surface',
  version: '1.0.0',
  author: 'C.A.S.E. Core Architecture',
  minCoreApiVersion: CORE_UNIVERSAL_MODULE_API_VERSION,
  dependencies: [],
  conflictsWith: [],
  requirements: {
    requiresDsp: false,
    allocatesAudioBuffers: false,
    minChannels: 2,
    requiresWebMidiRuntime: true,
  },
  inputs: [
    {
      id: 'midi-in',
      label: 'Entrada de mensajes MIDI (CC/Note/PitchBend/MMC)',
      signalKind: 'midi',
      direction: 'input',
    },
  ],
  outputs: [
    {
      id: 'host-control-dispatch',
      label: 'Comandos adaptados al mezclador y transporte del host',
      signalKind: 'control',
      direction: 'output',
    },
    {
      id: 'midi-feedback-out',
      label: 'Retorno LED y faders motorizados hacia controlador',
      signalKind: 'midi',
      direction: 'output',
    },
  ],
  multiInstance: { policy: 'singleton', maxInstances: 1 },
  persistedInSession: true,
  automatable: false,
  sharedInfrastructureUsed: ['CaseMidiControllerBridge', 'CaseAutomation (solo mapeo de targets)'],
  parameters: [
    {
      key: 'feedbackEnabled',
      label: 'Feedback bidireccional',
      min: 0,
      max: 1,
      defaultValue: 1,
      step: 1,
      unit: '',
      type: 'boolean',
      valueLabels: ['OFF', 'ON'],
      automatable: false,
    },
    {
      key: 'takeoverMode',
      label: 'Modo Takeover',
      min: 0,
      max: 1,
      defaultValue: 1,
      step: 1,
      unit: '',
      type: 'discrete',
      valueLabels: ['Inmediato', 'Pickup'],
      automatable: false,
    },
    {
      key: 'bankSize',
      label: 'Canales por banco',
      min: 2,
      max: 8,
      defaultValue: 4,
      step: 1,
      unit: 'ch',
      type: 'discrete',
      automatable: false,
    },
    {
      key: 'autoMatchProfiles',
      label: 'Autodetección de perfil MIDI',
      min: 0,
      max: 1,
      defaultValue: 1,
      step: 1,
      unit: '',
      type: 'boolean',
      valueLabels: ['Manual', 'Automática'],
      automatable: false,
    },
  ],
  evaluateCustomCompatibility: ({ hardwareConfig }) => {
    const warnings: string[] = [];
    const mid = hardwareConfig.identity.machineId;
    if (mid === 'fostex-x15') {
      warnings.push(
        'En Fostex X-15 el mapeo MIDI queda restringido a 2 canales de entrada y MONMIX, sin envíos Aux ni Zero Return.'
      );
    } else if (mid === 'cutec-mr402') {
      warnings.push(
        'En Cutec MR402 el mapeo MIDI excluye EQ de canal, envíos Aux hardware, Mute/Solo y Zero Return al no existir en la máquina.'
      );
    } else if (mid === 'teac-144') {
      warnings.push(
        'TEAC 144 no posee Zero Return ni Solo físico; dichos targets MIDI se omiten automáticamente.'
      );
    }
    return {
      status: warnings.length > 0 ? 'compatible-with-constraints' : 'compatible',
      warnings,
    };
  },
  createRuntime: (): UniversalModuleRuntimeHandle => ({
    allocatedBufferBytes: 0,
    dispose: () => {
      // Puente de control sin asignación de buffers de audio.
    },
  }),
};

const COMPATIBILITY_LAB_MODULE: UniversalModuleDefinition = {
  moduleId: UNIVERSAL_MODULE_COMPATIBILITY_LAB,
  name: 'Laboratorio de Compatibilidad Cabeza/Cinta',
  shortName: 'Lab Cabeza/Cinta',
  description:
    'Acoplamiento experimental no destructivo de geometría de pistas, azimut, velocidad, diafonía y decodificación NR alternativa sobre el núcleo físico TapeCoreKernel, preservando los cabezales originales de la ROM.',
  category: 'tape-lab',
  version: '1.0.0',
  author: 'C.A.S.E. Core Architecture',
  minCoreApiVersion: CORE_UNIVERSAL_MODULE_API_VERSION,
  dependencies: [],
  conflictsWith: [],
  requirements: {
    requiresDsp: true,
    allocatesAudioBuffers: false, // Usa los decodificadores bajo demanda existentes en TapeCoreKernel sin duplicar memoria en reposo
    requiresHeadCoupler: true,
    minTracks: 2,
  },
  inputs: [
    {
      id: 'tape-tracks-coupling',
      label: 'Geometría física de pistas en SparseTapeMedium',
      signalKind: 'head-coupling',
      direction: 'input',
    },
  ],
  outputs: [
    {
      id: 'head-coupler-params',
      label: 'Parámetros de acoplamiento para PhysicalTapeHeadCoupler',
      signalKind: 'head-coupling',
      direction: 'output',
    },
  ],
  multiInstance: { policy: 'singleton', maxInstances: 1 },
  persistedInSession: true,
  automatable: false, // Evita reasignar dinámicamente decodificadores NR por muestra en el bucle de audio
  sharedInfrastructureUsed: [
    'TapeCoreKernel.configureHeadCoupling',
    'PhysicalTapeHeadCoupler',
    'WorkletProcessorCore',
    'AudioEngineOfflineMixdownService',
  ],
  parameters: [
    {
      key: 'virtualHeadOffsetMm',
      label: 'Desplazamiento cabezal virtual (0 = nativo)',
      min: -2.5,
      max: 2.5,
      defaultValue: DEFAULT_EXPERIMENTAL_LAB_CONFIG.virtualHeadOffsetMm,
      step: 0.01,
      unit: 'mm',
      type: 'continuous',
      automatable: false,
    },
    {
      key: 'virtualHeadWidthMm',
      label: 'Ancho de núcleo virtual (0 = nativo)',
      min: 0,
      max: 2.0,
      defaultValue: DEFAULT_EXPERIMENTAL_LAB_CONFIG.virtualHeadWidthMm,
      step: 0.01,
      unit: 'mm',
      type: 'continuous',
      automatable: false,
    },
    {
      key: 'virtualAzimuthOffsetDeg',
      label: 'Desalineación de azimut experimental',
      min: -3,
      max: 3,
      defaultValue: DEFAULT_EXPERIMENTAL_LAB_CONFIG.virtualAzimuthOffsetDeg,
      step: 0.1,
      unit: '°',
      type: 'continuous',
      automatable: false,
    },
    {
      key: 'speedOverrideRatio',
      label: 'Relación de velocidad experimental (0 = física)',
      min: 0,
      max: 2.0,
      defaultValue: DEFAULT_EXPERIMENTAL_LAB_CONFIG.speedOverrideRatio,
      step: 0.01,
      unit: 'x',
      type: 'continuous',
      automatable: false,
    },
    {
      key: 'crossTrackSpilloverGain',
      label: 'Diafonía entre pistas adyacentes',
      min: 0,
      max: 1,
      defaultValue: DEFAULT_EXPERIMENTAL_LAB_CONFIG.crossTrackSpilloverGain,
      step: 0.01,
      unit: '',
      type: 'continuous',
      automatable: false,
    },
    {
      key: 'playbackEqOverride',
      label: 'Override EQ de cinta',
      min: 0,
      max: 2,
      defaultValue: 0,
      step: 1,
      unit: '',
      type: 'discrete',
      valueLabels: ['Nativo ROM', '70 µs (CrO2)', '120 µs (Normal)'],
      automatable: false,
    },
    {
      key: 'nrDecodeOverride',
      label: 'Decodificador NR alternativo',
      min: 0,
      max: 4,
      defaultValue: 0,
      step: 1,
      unit: '',
      type: 'discrete',
      valueLabels: ['Nativo ROM', 'Bypass NR', 'dbx Type II', 'Dolby B', 'Dolby C'],
      automatable: false,
    },
    {
      key: 'magneticResponseTrimDb',
      label: 'Trim de respuesta magnética',
      min: -12,
      max: 12,
      defaultValue: DEFAULT_EXPERIMENTAL_LAB_CONFIG.magneticResponseTrimDb,
      step: 0.5,
      unit: 'dB',
      type: 'continuous',
      automatable: false,
    },
  ],
  evaluateCustomCompatibility: ({ hardwareConfig, requestedCapabilities }) => {
    const reasons: string[] = [];
    const warnings: string[] = [];
    if (requestedCapabilities?.experimentalTrackInversion && !EXPERIMENTAL_TAPE_INVERSION_ENABLED) {
      reasons.push(
        'La inversión de cara/pistas en lectura bidireccional está deshabilitada por seguridad magnética física en la arquitectura actual.'
      );
    }
    warnings.push(
      `Los cabezales físicos de ${hardwareConfig.identity.shortName} permanecen congelados; la compensación actúa únicamente sobre el acoplamiento no destructivo del núcleo.`
    );
    return {
      status: reasons.length > 0 ? 'incompatible' : 'compatible-with-constraints',
      reasons,
      warnings,
    };
  },
  createRuntime: (): UniversalModuleRuntimeHandle => ({
    allocatedBufferBytes: 0,
    dispose: () => {
      // El acoplamiento físico vive en TapeCoreKernel y libera sus decoders NR al desactivar.
    },
  }),
};

const LOOPBACK_CALIBRATOR_MODULE: UniversalModuleDefinition = {
  moduleId: UNIVERSAL_MODULE_LOOPBACK_CALIBRATOR,
  name: 'Calibrador Físico de Latencia RTL e I/O',
  shortName: 'Calibrador RTL',
  description:
    'Medición física de latencia Round-Trip (RTL) por correlación cruzada de sonda chirp sobre el AudioContext principal de C.A.S.E., con compensación diferencial por canal y trim manual.',
  category: 'diagnostic-calibration',
  version: '1.0.0',
  author: 'C.A.S.E. Core Architecture',
  minCoreApiVersion: CORE_UNIVERSAL_MODULE_API_VERSION,
  dependencies: [],
  conflictsWith: [UNIVERSAL_MODULE_CALIBRATION_OSCILLATOR],
  requirements: {
    requiresDsp: false,
    allocatesAudioBuffers: false, // Solo crea buffers efímeros durante una prueba activa bajo demanda y los libera inmediatamente
    requiresAudioContext: true,
    requiresRealtimeBackend: true,
    blocksDuringRecording: true,
  },
  inputs: [
    {
      id: 'physical-loopback-in',
      label: 'Captura física desde dispositivo seleccionado',
      signalKind: 'audio-stereo',
      direction: 'input',
    },
  ],
  outputs: [
    {
      id: 'rtl-probe-out',
      label: 'Sonda chirp de referencia hacia salida seleccionada',
      signalKind: 'audio-stereo',
      direction: 'output',
    },
    {
      id: 'latency-plan-calibration',
      label: 'Calibración persistida para AudioLatencyManager',
      signalKind: 'telemetry',
      direction: 'output',
    },
  ],
  multiInstance: { policy: 'singleton', maxInstances: 1 },
  persistedInSession: true,
  automatable: false,
  sharedInfrastructureUsed: ['AudioLatencyManager', 'PhysicalLoopbackLatencyTester'],
  parameters: [
    {
      key: 'outputGain',
      label: 'Nivel de sonda de prueba',
      min: 0.05,
      max: 0.75,
      defaultValue: 0.25,
      step: 0.05,
      unit: '',
      type: 'continuous',
      automatable: false,
    },
    {
      key: 'trialCount',
      label: 'Pulsos por medición',
      min: 1,
      max: 5,
      defaultValue: 3,
      step: 1,
      unit: 'pulsos',
      type: 'discrete',
      automatable: false,
    },
    {
      key: 'stabilizationWindowMs',
      label: 'Ventana de estabilización',
      min: 200,
      max: 1500,
      defaultValue: 500,
      step: 100,
      unit: 'ms',
      type: 'discrete',
      automatable: false,
    },
    {
      key: 'manualTrimMs',
      label: 'Trim manual de alineación',
      min: -250,
      max: 250,
      defaultValue: 0,
      step: 0.5,
      unit: 'ms',
      type: 'continuous',
      automatable: false,
    },
  ],
  evaluateCustomCompatibility: ({ hardwareConfig, audioBackend }) => {
    const warnings: string[] = [];
    if (audioBackend === 'scriptprocessor-fallback') {
      warnings.push(
        `Ejecutando en backend fallback ScriptProcessor en ${hardwareConfig.identity.shortName}; el bloque adicional afecta el RTL medido.`
      );
    }
    return {
      status: warnings.length > 0 ? 'compatible-with-constraints' : 'compatible',
      warnings,
    };
  },
  createRuntime: (ctx): UniversalModuleRuntimeHandle => {
    const normalizedTrim = clampManualTrimMs(ctx.params.manualTrimMs ?? 0);
    void normalizedTrim;
    return {
      allocatedBufferBytes: 0,
      dispose: () => {
        // Sin buffers persistentes en reposo.
      },
    };
  },
};

const TRANSPORT_AUTOLOCATOR_MODULE: UniversalModuleDefinition = {
  moduleId: UNIVERSAL_MODULE_TRANSPORT_AUTOLOCATOR,
  name: 'Autolocalizador A-B y Marcadores de Estudio',
  shortName: 'Autolocalizador A-B',
  description:
    'Utilidad multi-instancia de marcadores de memoria A-B sobre TransportEngine. Permite guardar tramos de ensayo o punch sin alterar las especificaciones mecánicas de la ROM anfitriona.',
  category: 'transport-utility',
  version: '1.0.0',
  author: 'C.A.S.E. Core Architecture',
  minCoreApiVersion: CORE_UNIVERSAL_MODULE_API_VERSION,
  dependencies: [],
  conflictsWith: [],
  requirements: {
    requiresDsp: false,
    allocatesAudioBuffers: false,
    requiresSeekableTransport: true,
    minTracks: 2,
  },
  inputs: [
    {
      id: 'transport-position-meters',
      label: 'Posición longitudinal y estado del transporte',
      signalKind: 'telemetry',
      direction: 'input',
    },
  ],
  outputs: [
    {
      id: 'transport-loop-commands',
      label: 'Rango A-B y comandos de posicionamiento hacia TransportEngine',
      signalKind: 'control',
      direction: 'output',
    },
  ],
  multiInstance: { policy: 'multi', maxInstances: 4 },
  persistedInSession: true,
  automatable: false,
  sharedInfrastructureUsed: ['TransportEngine', 'CaseSession.loop'],
  parameters: [
    {
      key: 'inMeters',
      label: 'Punto A (inicio)',
      min: 0,
      max: 120,
      defaultValue: 0,
      step: 0.1,
      unit: 'm',
      type: 'continuous',
      automatable: false,
    },
    {
      key: 'outMeters',
      label: 'Punto B (fin)',
      min: 0,
      max: 120,
      defaultValue: 8,
      step: 0.1,
      unit: 'm',
      type: 'continuous',
      automatable: false,
    },
    {
      key: 'loopEnabled',
      label: 'Bucle A-B activo en transporte',
      min: 0,
      max: 1,
      defaultValue: 0,
      step: 1,
      unit: '',
      type: 'boolean',
      valueLabels: ['OFF', 'LOOP'],
      automatable: false,
    },
  ],
  evaluateCustomCompatibility: ({ hardwareConfig }) => {
    const hasNativeLocator =
      Boolean(hardwareConfig.controls.hasMemorySearch) ||
      Boolean(hardwareConfig.controls.hasRehearsalRepeat);
    if (!hasNativeLocator) {
      return {
        status: 'compatible-with-constraints',
        warnings: [
          `Extensión digital de estudio: ${hardwareConfig.identity.shortName} no incorpora Memory Search ni Rehearsal físicos en su panel original.`,
        ],
      };
    }
    return { status: 'compatible' };
  },
  createRuntime: (): UniversalModuleRuntimeHandle => ({
    allocatedBufferBytes: 0,
    dispose: () => {
      // Utilidad de transporte sin coste de memoria DSP.
    },
  }),
};

const CALIBRATION_OSCILLATOR_MODULE: UniversalModuleDefinition = {
  moduleId: UNIVERSAL_MODULE_CALIBRATION_OSCILLATOR,
  name: 'Generador de Referencia y Calibración de Estudio',
  shortName: 'Oscilador Cal.',
  description:
    'Oscilador de precisión sin asignación de memoria en tiempo real acoplado al bus Aux/Return del núcleo DSP (0 VU = −20 dBFS, 20 Hz–18 kHz), compatible con tiempo real, AudioWorklet, render offline y automatización Etapa 3.',
  category: 'diagnostic-calibration',
  version: '1.0.0',
  author: 'C.A.S.E. Core Architecture',
  minCoreApiVersion: CORE_UNIVERSAL_MODULE_API_VERSION,
  dependencies: [],
  conflictsWith: [UNIVERSAL_MODULE_LOOPBACK_CALIBRATOR],
  requirements: {
    requiresDsp: true,
    allocatesAudioBuffers: false, // Acumulador de fase escalar sin arreglos intermedios en TapeCoreKernel
    minChannels: 2,
    minAuxSends: 1,
    minMasterOutputs: 2,
  },
  inputs: [
    {
      id: 'automation-control-in',
      label: 'Curvas de automatización Etapa 3 (frecuencia y nivel)',
      signalKind: 'control',
      direction: 'input',
    },
  ],
  outputs: [
    {
      id: 'calibration-bus-out',
      label: 'Tono de referencia inyectado en bus de mezcla (tiempo real y offline)',
      signalKind: 'audio-stereo',
      direction: 'output',
    },
  ],
  multiInstance: { policy: 'singleton', maxInstances: 1 },
  persistedInSession: true,
  automatable: true,
  sharedInfrastructureUsed: [
    'TapeCoreKernel',
    'WorkletProcessorCore',
    'AudioEngineOfflineMixdownService',
    'CaseAutomation',
  ],
  parameters: [
    {
      key: 'frequencyHz',
      label: 'Frecuencia de referencia',
      min: CALIBRATION_OSC_MIN_HZ,
      max: CALIBRATION_OSC_MAX_HZ,
      defaultValue: CALIBRATION_OSC_DEFAULT_HZ,
      step: 1,
      unit: 'Hz',
      type: 'continuous',
      interpolation: 'logarithmic',
      automatable: true,
    },
    {
      key: 'levelDb',
      label: 'Nivel calibrado (−20 dBFS = 0 VU)',
      min: CALIBRATION_OSC_MIN_DB,
      max: CALIBRATION_OSC_MAX_DB,
      defaultValue: CALIBRATION_OSC_DEFAULT_DB,
      step: 0.5,
      unit: 'dBFS',
      type: 'continuous',
      interpolation: 'linear',
      automatable: true,
    },
    {
      key: 'waveform',
      label: 'Forma de onda',
      min: 0,
      max: 1,
      defaultValue: 0,
      step: 1,
      unit: '',
      type: 'discrete',
      valueLabels: ['Senoidal pura', 'Triangular armónica'],
      automatable: false,
    },
  ],
  evaluateCustomCompatibility: ({ hardwareConfig }) => {
    if (hardwareConfig.identity.machineId === 'yamaha-mt44') {
      return {
        status: 'compatible-with-constraints',
        warnings: [
          'En Yamaha MT44/MM30 el oscilador inyecta directamente en la salida estéreo calibrada para verificar niveles 0 VU / GEQ sin ocupar las 4 entradas de canal.',
        ],
      };
    }
    return { status: 'compatible' };
  },
  createRuntime: (): UniversalModuleRuntimeHandle => ({
    allocatedBufferBytes: 0,
    dispose: () => {
      // Estado DSP manejado de forma zero-allocation por el kernel cuando está activo.
    },
  }),
};

export const BUILTIN_UNIVERSAL_MODULES: readonly UniversalModuleDefinition[] = [
  MIDI_BRIDGE_MODULE,
  COMPATIBILITY_LAB_MODULE,
  LOOPBACK_CALIBRATOR_MODULE,
  TRANSPORT_AUTOLOCATOR_MODULE,
  CALIBRATION_OSCILLATOR_MODULE,
];

export function registerBuiltinUniversalModules(registry: UniversalModuleRegistry): void {
  for (const def of BUILTIN_UNIVERSAL_MODULES) {
    registry.registerModule(def, { replaceExisting: true });
  }
}

export const defaultUniversalModuleRegistry = new UniversalModuleRegistry();
registerBuiltinUniversalModules(defaultUniversalModuleRegistry);
