import { resolveSignalArchitecture } from '../MachineHardwareConfig';
import { TEAC_144_CONFIG, TEAC_144_HARDWARE_CONFIG } from '../teac144/Teac144Config';
import { TEAC_144_CAPABILITIES } from '../teac144/Teac144Profile';
import type {
  InitialRomMachineId,
  MachineRomDefinition,
  RomCommonEffectsManifest,
  RomSharedCoreBindings,
} from './RomTypes';

function deepFreeze<T>(value: T, seen = new WeakSet<object>()): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  const obj = value as unknown as object;
  if (seen.has(obj)) {
    return value;
  }
  seen.add(obj);

  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) {
      deepFreeze(obj[i], seen);
    }
  } else {
    const keys = Object.keys(obj) as Array<keyof typeof obj>;
    for (let i = 0; i < keys.length; i++) {
      deepFreeze(obj[keys[i]], seen);
    }
  }
  return Object.freeze(value);
}

const SHARED_CORE_BINDINGS: RomSharedCoreBindings = deepFreeze({
  audioEngine: 'AudioEngine',
  tapeCoreKernel: 'TapeCoreKernel',
  universalRoutingEngine: 'UniversalRoutingEngine',
  caseAutomation: 'CaseAutomation',
  transportEngine: 'TransportEngine',
  sessionPersistence: 'SessionPersistence',
  mixdownExporter: 'MixdownExporter',
  duplicatesSharedEngines: false as const,
});

function createExtensibleCommonEffectsManifest(
  baselineEffectTypes: readonly string[],
  notes: string
): RomCommonEffectsManifest {
  return {
    level: 1,
    classification: 'rom-common-effects',
    extensible: true,
    fixedFinalCount: false,
    distinctFromOriginalPreEq: true,
    distinctFromStage5Components: true,
    distinctFromInstallableEcosystem: true,
    baselineEffectTypes,
    notes,
  };
}

const BASE_COMMON_EFFECTS_FULL_ROUTING: readonly string[] = ['bypass'];

const BASE_COMMON_EFFECTS_NO_AUX: readonly string[] = ['bypass'];

export const TEAC_144_ROM: MachineRomDefinition = deepFreeze({
  romId: 'rom:teac-144',
  romVersion: '1.0.0',
  identity: {
    romId: 'rom:teac-144',
    machineId: 'teac-144',
    displayName: TEAC_144_HARDWARE_CONFIG.identity.displayName,
    shortName: TEAC_144_HARDWARE_CONFIG.identity.shortName,
    manufacturer: TEAC_144_HARDWARE_CONFIG.identity.manufacturer,
    releaseYear: 1979,
    implementationStatus: 'full-dsp',
    architectureFamily: 'TEAC / TASCAM Portastudio (1ª generación)',
    moduleComposition: ['Consola integrada de 4 canales + grabador cassette 4 pistas (máx. 2 pistas simultáneas en grabación)'],
    historicalSources: [
      'Manual de usuario TEAC 144 Portastudio (1979) Sec. 14 / Fig. 3',
      'Esquemático MIX AMP (U101 NJM4558DF, Q101 2SK68A, Q103 2SA970)',
    ],
  },
  hardwareConfig: TEAC_144_HARDWARE_CONFIG,
  capabilities: TEAC_144_CAPABILITIES,
  transport: TEAC_144_HARDWARE_CONFIG.transport,
  tapeStage: TEAC_144_HARDWARE_CONFIG.tapeStage,
  preamp: {
    componentId: 'preamp:teac-144',
    origin: 'factory-original',
    chainPosition: 'channel-input-pre-insert',
    topology: 'discrete-jfet-class-a',
    circuitModel: 'teac-144',
    circuitArchitecture: 'Preamplificador discreto Clase A JFET/BJT realimentado hacia etapa MIX AMP',
    amplifierStages: [
      'Etapa diferencial/entrada JFET Clase A (Q101 2SK68A)',
      'Etapa seguidora/driver PNP de bajo ruido (Q103 2SA970)',
      'Amplificador operacional MIX AMP acoplado (U101 NJM4558DF)',
    ],
    relevantComponents: ['Q101 (2SK68A JFET)', 'Q103 (2SA970 BJT)', 'U101 (NJM4558DF)', 'R131=10kΩ', 'R111=30Ω'],
    gainAndImpedances: {
      micNominalVolts: TEAC_144_HARDWARE_CONFIG.preamp.micNominalVolts,
      lineNominalVolts: TEAC_144_HARDWARE_CONFIG.preamp.lineNominalVolts,
      maxInputVolts: TEAC_144_HARDWARE_CONFIG.preamp.maxInputVolts,
      trimRangeDb: TEAC_144_HARDWARE_CONFIG.preamp.trimRangeDb,
      impedanceNotes: 'Entrada combo MIC/LINE desbalanceada; rango continuo TRIM 50 dB.',
    },
    frequencyResponseSummary: 'Acoplamiento AC discreto Clase A con caída suave subsónica y ancho de banda compatible con línea 40 Hz–20 kHz.',
    saturationAndDynamicBehavior: 'Techo máximo de +8 dBV (2,5 V RMS); asimetría progresiva Clase A JFET/BJT antes del recorte de riel.',
    colorationProfile: {
      harmonicColor: TEAC_144_HARDWARE_CONFIG.preamp.harmonicColor!,
      electronicNoiseInternal: TEAC_144_HARDWARE_CONFIG.preamp.electronicNoiseInternal,
      inputReferredNoiseInternal: TEAC_144_HARDWARE_CONFIG.preamp.inputReferredNoiseInternal,
      characterSummary: 'Armónicos pares suaves por polarización asimétrica Clase A Q101/Q103.',
    },
    controlsAndRanges: {
      hasContinuousTrim: true,
      hasPadSwitch: false,
      hasOverloadLed: false,
      overloadLedAboveNominalDb: TEAC_144_HARDWARE_CONFIG.preamp.overloadLedAboveNominalDb,
      inputSelectors: ['mic-line', 'off', 'tape'],
    },
    calibrations: TEAC_144_HARDWARE_CONFIG.preamp,
    stage5Compatibility: {
      origin: 'factory-original',
      interchangeableInStage5: true,
      chainPosition: 'channel-input-pre-insert',
      slotId: 'channel:preamp',
      nominalMicVolts: 0.001,
      nominalLineVolts: 0.3,
      nominalLineDbv: -10,
      maxInputVolts: 2.5,
      inputImpedanceOhms: null,
      trimRangeDb: 50,
      hasContinuousTrim: true,
      hasOverloadLed: false,
      supplyRailClass: 'bipolar-studio-lower-headroom (+8 dBV max)',
      nativeTopologiesSupported: ['discrete-jfet-class-a'],
      notes: 'PRE original de fábrica; sin LED OL por canal y headroom +8 dBV inferior al 244/246 (+15 dBV).',
    },
  },
  equalizer: {
    componentId: 'eq:teac-144',
    origin: 'factory-original',
    chainPosition: 'channel-post-preamp-access-pre-eq',
    hasChannelEq: true,
    topology: 'two-band-shelving',
    circuitModel: 'teac-144',
    circuitTopologyDescription: 'Red Baxandall activa acoplada de 4.º orden alrededor de U101 (NJM4558DF)',
    bandCount: 2,
    bands: [
      {
        bandName: 'Bass',
        filterType: 'coupled-baxandall',
        minFreqHz: 100,
        maxFreqHz: 100,
        sweepable: false,
        gainRangeDb: 10,
        defaultQ: 0.55,
      },
      {
        bandName: 'Treble',
        filterType: 'coupled-baxandall',
        minFreqHz: 10000,
        maxFreqHz: 10000,
        sweepable: false,
        gainRangeDb: 10,
        defaultQ: 0.55,
      },
    ],
    gainCutRangeDb: TEAC_144_HARDWARE_CONFIG.equalizer.gainRangeDb,
    curvesAndSlopes: 'Estantería Baxandall suave (±10 dB panel; ±10,75 dB Bass @ 100 Hz / ±10,02 dB Treble @ 10 kHz calculados).',
    bandInteraction: 'Malla nodal acoplada de 4.º orden: los extremos Bass y Treble interactúan levemente en medios.',
    circuitCharacteristics: 'Operacional U101 NJM4558DF con red RC R119..R126 y C109..C112.',
    calibrations: TEAC_144_HARDWARE_CONFIG.equalizer,
    stage5Compatibility: {
      origin: 'factory-original',
      hasCircuitSlot: true,
      interchangeableInStage5: true,
      chainPosition: 'channel-post-preamp-access-pre-eq',
      slotId: 'channel:equalizer',
      nativeTopology: 'two-band-shelving',
      bandCount: 2,
      nominalGainRangeDb: 10,
      requiresPhysicalBypassWhenAbsent: false,
      notes: 'EQ Baxandall original de fábrica; candidato intercambiable en Etapa 5.',
    },
  },
  heads: {
    componentId: 'heads:teac-144',
    boundToRomId: 'rom:teac-144',
    interchangeable: false,
    participatesInStage5: false,
    origin: 'factory-original',
    configurationAndGeometry: {
      headArchitecture: '2 cabezales (Borrado Ferrita 4-ch + R/P Permalloy P/N 60574550)',
      tapeWidthMm: 3.81,
      trackCount: 4,
      unidirectional: true,
      alignmentAndTrackLayout: '4 pistas unidireccionales en Compact Cassette especial a 3¾ ips',
    },
    trackWidthAndDisposition: '4 pistas transversales unidireccionales sobre ancho total de cinta 3,81 mm.',
    recordHead: {
      role: 'combined-rec-play',
      coreMaterial: TEAC_144_CONFIG.heads.recPlayMaterial,
      partNumber: TEAC_144_CONFIG.heads.partNumber,
      recordCoreLossCornerHz: TEAC_144_CONFIG.heads.recordCoreLossCornerHz,
    },
    playbackHead: {
      role: 'combined-rec-play',
      effectiveGapMeters: TEAC_144_CONFIG.heads.effectiveGapMeters,
      headBumpFreqHz: TEAC_144_CONFIG.heads.headBumpFreqHz,
      headBumpGainDb: TEAC_144_CONFIG.heads.headBumpGainDb,
      playbackCoreLossCornerHz: TEAC_144_CONFIG.heads.playbackCoreLossCornerHz,
      wallaceFilterQ: TEAC_144_CONFIG.heads.wallaceFilterQ,
    },
    eraseHead: {
      role: 'dedicated-erase',
      coreMaterial: TEAC_144_CONFIG.heads.eraseMaterial,
      eraseToRecGapMeters: TEAC_144_CONFIG.heads.eraseToRecGapMeters,
      erasurePerformanceNotes: 'Cabezal de borrado independiente de ferrita de 4 pistas accionado junto a teclas mecánicas.',
    },
    physicalSeparations: {
      eraseToRecGapMeters: TEAC_144_CONFIG.heads.eraseToRecGapMeters,
      crosstalkFloorDb: TEAC_144_CONFIG.heads.crosstalkFloorDb,
      nominalAzimuthLossDb: TEAC_144_CONFIG.heads.nominalAzimuthLossDb,
      azimuthSensitivityScale: TEAC_144_CONFIG.heads.azimuthSensitivityScale,
    },
    magneticCharacteristics: {
      coilInductanceHenries: TEAC_144_CONFIG.heads.coilInductanceHenries,
      dcResistanceOhms: TEAC_144_CONFIG.heads.dcResistanceOhms,
      parasiticSelfResonanceHz: TEAC_144_CONFIG.heads.parasiticSelfResonanceHz,
      corePermeabilityRelative: TEAC_144_CONFIG.heads.corePermeabilityRelative,
    },
    transferLimitations: 'Limitación de auto-borrado y caída HF progresiva sobre ~10–12 kHz en Permalloy 60574550; impedancia/inductancia física PENDING.',
    syncAndMonitoringParticularities: {
      simulSyncCapable: true,
      notes: 'Cabezal combinado permite lectura en pistas no armadas mientras se graban hasta 2 pistas en buses L/R.',
    },
    rawHardwareConfig: TEAC_144_HARDWARE_CONFIG.heads,
  },
  physicalArchitecture: {
    channelCount: 4,
    trackCount: 4,
    playbackChannels: 4,
    signalArchitecture: resolveSignalArchitecture(TEAC_144_HARDWARE_CONFIG),
    recordingArchitecture: {
      supportedModes: ['sync'],
      defaultMode: 'sync',
      maxSimultaneousRecordings: TEAC_144_CAPABILITIES.maxSimultaneousRecordings,
      maxBouncesPerSession: 3,
      requireFourChannelPreErase: false,
      description: 'Solo grabación vía buses L/R en modo Sync (máximo 2 pistas simultáneas; 2 encoders Dolby B).',
    },
    monoStereoArchitecture: '4 canales mono hacia buses L/R; monitoreo L/R y 4 retornos individuales TAPE OUT.',
    routingSummary: '4 canales (MIC/LINE/TAPE) -> buses L/R -> 2 encoders Dolby B -> 4 pistas físicas -> 4 decoders Dolby B.',
    buses: TEAC_144_CAPABILITIES.machineBuses,
    insertionPoints: TEAC_144_CAPABILITIES.insertionPoints,
    insertsDescription: 'Sin jacks físicos ACCESS por canal; puntos virtuales C.A.S.E. disponibles + TAPE OUT físico y AUX físico.',
    auxSends: 1,
    auxReturns: 1,
    auxFormat: 'mono',
    sendsAndReturnsDescription: '1 envío/retorno AUX mono físico compartido.',
    fadersAndControls: {
      controls: TEAC_144_HARDWARE_CONFIG.controls,
      summary: '4 faders lineales de canal, Pitch ±15 %, teclas mecánicas de transporte tipo piano, 4 vúmetros mecánicos.',
    },
    masterSection: {
      masterOutputs: 2,
      description: 'Fader Master estéreo LINE OUT L/R con vúmetros asignables.',
    },
    tapeSpeeds: {
      nominalSpeedIps: 3.75,
      nominalSpeedCmPerSec: 9.525,
      nominalSpeedMetersPerSec: 0.09525,
      availableSpeedsIps: [3.75],
      dualSpeedSwitchable: false,
      pitchRangeFraction: 0.15,
      hasPitchEnableSwitch: false,
    },
    cassetteFormats: {
      supportedFormats: TEAC_144_HARDWARE_CONFIG.cassette.supportedFormats,
      supportedLengths: TEAC_144_HARDWARE_CONFIG.cassette.supportedLengths,
      defaultLengthCode: TEAC_144_HARDWARE_CONFIG.cassette.defaultLengthCode,
      recommendedFormulations: TEAC_144_HARDWARE_CONFIG.cassette.recommendedFormulations,
    },
    bias: TEAC_144_HARDWARE_CONFIG.bias,
    tapeEqMicroseconds: 70,
    noiseReduction: {
      ...TEAC_144_HARDWARE_CONFIG.noiseReduction,
      particulars: 'Dolby B permanente (2 encoders en buses L/R de grabación, 4 decoders en reproducción) sin bypass frontal.',
    },
    hardwareLimitations: [
      'Máximo 2 pistas grabables simultáneamente (sin modo 4-CH simultáneo).',
      'Sin LED OL por canal ni jacks físicos ACCESS send/return.',
      'Sin función Zero Return automático ni DBX Type II.',
    ],
  },
  validationTargets: TEAC_144_HARDWARE_CONFIG.validationTargets,
  sharedCoreBindings: SHARED_CORE_BINDINGS,
  commonEffects: createExtensibleCommonEffectsManifest(
    BASE_COMMON_EFFECTS_FULL_ROUTING,
    'Conjunto base extensible de efectos comunes compatibles con TEAC 144 (AUX mono + inserts virtuales + Master).'
  ),
});

export const INITIAL_ROM_MAP: Readonly<Record<InitialRomMachineId, MachineRomDefinition>> = deepFreeze({
  'teac-144': TEAC_144_ROM,
});
