import type { CassetteFormatId, CassetteLengthCode } from '../../cassette/CassetteFormat';
import type { TapeFormulationId } from '../../dsp/tape/TapeProfiles';
import type {
  AuxBusOwnership,
  AuxRoutingAvailability,
  CalibratedParam,
  MachineBusDescriptor,
  MachineCapabilityProfile,
  MachineId,
  MachineInsertionPointDescriptor,
  RecordingMode,
  SignalArchitectureSpec,
} from '../Machine';
import type {
  BiasHardwareConfig,
  EqualizerHardwareConfig,
  EqualizerTopology,
  HeadHardwareConfig,
  MachineImplementationStatus,
  NoiseReductionHardwareConfig,
  NoiseReductionSystemType,
  PhysicalControlsHardwareConfig,
  PortastudioHardwareConfig,
  PreampHardwareConfig,
  PreampTopology,
  TapeStageHardwareConfig,
  TransportHardwareConfig,
  ValidationTargetsHardwareConfig,
} from '../MachineHardwareConfig';

/**
 * Identificadores exclusivos de las 8 máquinas analógicas iniciales emuladas en C.A.S.E.
 * En la Etapa 4 no se incorporan modelos nuevos ni se eliminan modelos existentes.
 */
export const INITIAL_ROM_MACHINE_IDS = ['teac-144'] as const;

export type InitialRomMachineId = (typeof INITIAL_ROM_MACHINE_IDS)[number];

export type RomComponentOrigin = 'factory-original';

export type RomChainPosition =
  | 'channel-input-pre-insert'
  | 'channel-post-preamp-access-pre-eq'
  | 'channel-post-eq-pre-fader'
  | 'not-present-bypass'
  | 'master-post-bus-eq';

export type Stage5CompatibilityStatus =
  | 'compatible'
  | 'compatible-with-adapter-warning'
  | 'incompatible';

export interface RomIdentitySpec {
  readonly romId: `rom:${InitialRomMachineId}`;
  readonly machineId: InitialRomMachineId;
  readonly displayName: string;
  readonly shortName: string;
  readonly manufacturer: string;
  readonly releaseYear: number;
  readonly implementationStatus: MachineImplementationStatus;
  readonly architectureFamily: string;
  readonly moduleComposition: readonly string[];
  readonly historicalSources: readonly string[];
}

/**
 * Contrato de preparación (Etapa 4 -> Etapa 5) para evaluación futura de
 * intercambiabilidad de preamplificadores sin activar todavía el motor de intercambio.
 */
export interface RomStage5PreampCompatibilityContract {
  readonly origin: RomComponentOrigin;
  readonly interchangeableInStage5: true;
  readonly chainPosition: 'channel-input-pre-insert';
  readonly slotId: string;
  readonly nominalMicVolts: number;
  readonly nominalLineVolts: number;
  readonly nominalLineDbv: number;
  readonly maxInputVolts: number;
  readonly inputImpedanceOhms: number | null;
  readonly trimRangeDb: number;
  readonly hasContinuousTrim: boolean;
  readonly hasOverloadLed: boolean;
  readonly supplyRailClass: string;
  readonly nativeTopologiesSupported: readonly PreampTopology[];
  readonly notes: string;
}

export interface RomPreampDefinition {
  readonly componentId: `preamp:${InitialRomMachineId}`;
  readonly origin: RomComponentOrigin;
  readonly chainPosition: 'channel-input-pre-insert';
  readonly topology: PreampTopology;
  readonly circuitModel: NonNullable<PreampHardwareConfig['circuitModel']>;
  readonly circuitArchitecture: string;
  readonly amplifierStages: readonly string[];
  readonly relevantComponents: readonly string[];
  readonly gainAndImpedances: {
    readonly micNominalVolts: CalibratedParam<number>;
    readonly lineNominalVolts: CalibratedParam<number>;
    readonly lineBNominalVolts?: CalibratedParam<number>;
    readonly maxInputVolts: CalibratedParam<number>;
    readonly trimRangeDb: CalibratedParam<number>;
    readonly inputImpedanceOhms?: CalibratedParam<number>;
    readonly lineBInputImpedanceOhms?: CalibratedParam<number>;
    readonly impedanceNotes: string;
  };
  readonly frequencyResponseSummary: string;
  readonly saturationAndDynamicBehavior: string;
  readonly colorationProfile: {
    readonly harmonicColor: CalibratedParam<number>;
    readonly electronicNoiseInternal?: CalibratedParam<number>;
    readonly inputReferredNoiseInternal?: CalibratedParam<number>;
    readonly characterSummary: string;
  };
  readonly controlsAndRanges: {
    readonly hasContinuousTrim: boolean;
    readonly hasPadSwitch: boolean;
    readonly padAttenuationDb?: number;
    readonly hasOverloadLed: boolean;
    readonly overloadLedAboveNominalDb: CalibratedParam<number>;
    readonly inputSelectors: readonly string[];
  };
  readonly calibrations: PreampHardwareConfig;
  readonly stage5Compatibility: RomStage5PreampCompatibilityContract;
}

export interface RomEqBandSpec {
  readonly bandName: string;
  readonly filterType: 'low-shelf' | 'high-shelf' | 'peaking' | 'parametric-wien' | 'coupled-baxandall';
  readonly minFreqHz: number;
  readonly maxFreqHz: number;
  readonly sweepable: boolean;
  readonly gainRangeDb: number;
  readonly defaultQ: number | null;
}

export interface RomMasterGraphicEqSpec {
  readonly present: boolean;
  readonly location: 'master-bus-stereo';
  readonly bandCount: number;
  readonly centerFrequenciesHz: readonly number[];
  readonly gainRangeDb: number;
  readonly stereoLinked: boolean;
  readonly circuitNotes: string;
}

/**
 * Contrato de preparación (Etapa 4 -> Etapa 5) para evaluación futura de
 * intercambiabilidad de ecualizadores sin uniformar diseños originales.
 */
export interface RomStage5EqCompatibilityContract {
  readonly origin: RomComponentOrigin;
  readonly hasCircuitSlot: boolean;
  readonly interchangeableInStage5: boolean;
  readonly chainPosition: 'channel-post-preamp-access-pre-eq' | 'not-present-bypass';
  readonly slotId: string;
  readonly nativeTopology: EqualizerTopology;
  readonly bandCount: 0 | 1 | 2;
  readonly nominalGainRangeDb: number;
  readonly requiresPhysicalBypassWhenAbsent: boolean;
  readonly notes: string;
}

export interface RomEqualizerDefinition {
  readonly componentId: string;
  readonly origin: RomComponentOrigin;
  readonly chainPosition: 'channel-post-preamp-access-pre-eq' | 'not-present-bypass';
  readonly hasChannelEq: boolean;
  readonly topology: EqualizerTopology;
  readonly circuitModel: NonNullable<EqualizerHardwareConfig['circuitModel']>;
  readonly circuitTopologyDescription: string;
  readonly bandCount: 0 | 1 | 2;
  readonly bands: readonly RomEqBandSpec[];
  readonly gainCutRangeDb: CalibratedParam<number>;
  readonly curvesAndSlopes: string;
  readonly bandInteraction: string;
  readonly circuitCharacteristics: string;
  readonly masterGraphicEq?: RomMasterGraphicEqSpec;
  readonly calibrations: EqualizerHardwareConfig;
  readonly stage5Compatibility: RomStage5EqCompatibilityContract;
}

/**
 * Definición física e inmutable de los cabezales magnéticos de una ROM.
 * NO son intercambiables y NO participan en el sistema de Etapa 5.
 */
export interface RomHeadsDefinition {
  readonly componentId: `heads:${InitialRomMachineId}`;
  readonly boundToRomId: `rom:${InitialRomMachineId}`;
  readonly interchangeable: false;
  readonly participatesInStage5: false;
  readonly origin: RomComponentOrigin;
  readonly configurationAndGeometry: {
    readonly headArchitecture: string;
    readonly tapeWidthMm: number;
    readonly trackCount: number;
    readonly unidirectional: boolean;
    readonly alignmentAndTrackLayout: string;
  };
  readonly trackWidthAndDisposition: string;
  readonly recordHead: {
    readonly role: 'combined-rec-play';
    readonly coreMaterial: CalibratedParam<string>;
    readonly partNumber?: CalibratedParam<string>;
    readonly commercialReference?: CalibratedParam<string>;
    readonly recordCoreLossCornerHz?: CalibratedParam<number>;
  };
  readonly playbackHead: {
    readonly role: 'combined-rec-play';
    readonly effectiveGapMeters: CalibratedParam<number | null>;
    readonly prototypeGapMeters?: CalibratedParam<number>;
    readonly headBumpFreqHz?: CalibratedParam<number>;
    readonly headBumpGainDb?: CalibratedParam<number>;
    readonly playbackCoreLossCornerHz?: CalibratedParam<number>;
    readonly wallaceFilterQ?: CalibratedParam<number>;
  };
  readonly eraseHead: {
    readonly role: 'dedicated-erase';
    readonly coreMaterial: CalibratedParam<string>;
    readonly partNumber?: CalibratedParam<string>;
    readonly eraseToRecGapMeters: CalibratedParam<number>;
    readonly erasurePerformanceNotes: string;
  };
  readonly physicalSeparations: {
    readonly eraseToRecGapMeters: CalibratedParam<number>;
    readonly crosstalkFloorDb: CalibratedParam<number>;
    readonly nominalAzimuthLossDb?: CalibratedParam<number>;
    readonly azimuthSensitivityScale?: CalibratedParam<number>;
  };
  readonly magneticCharacteristics: {
    readonly coilInductanceHenries?: CalibratedParam<number | null>;
    readonly dcResistanceOhms?: CalibratedParam<number | null>;
    readonly impedanceOhms?: CalibratedParam<number | null>;
    readonly parasiticSelfResonanceHz?: CalibratedParam<number | null>;
    readonly corePermeabilityRelative?: CalibratedParam<number | null>;
    readonly coreLaminationGeometry?: CalibratedParam<string | null>;
  };
  readonly transferLimitations: string;
  readonly syncAndMonitoringParticularities: {
    readonly simulSyncCapable: boolean;
    readonly notes: string;
  };
  readonly rawHardwareConfig: HeadHardwareConfig;
}

export interface RomPhysicalArchitectureDefinition {
  readonly channelCount: number;
  readonly trackCount: number;
  readonly playbackChannels: number;
  readonly signalArchitecture: SignalArchitectureSpec;
  readonly recordingArchitecture: {
    readonly supportedModes: readonly RecordingMode[];
    readonly defaultMode: RecordingMode;
    readonly maxSimultaneousRecordings: Readonly<Record<RecordingMode, number>>;
    readonly maxBouncesPerSession: number;
    readonly requireFourChannelPreErase: boolean;
    readonly description: string;
  };
  readonly monoStereoArchitecture: string;
  readonly routingSummary: string;
  readonly buses: readonly MachineBusDescriptor[];
  readonly insertionPoints: readonly MachineInsertionPointDescriptor[];
  readonly insertsDescription: string;
  readonly auxSends: number;
  readonly auxReturns: number;
  readonly auxFormat: 'mono' | 'stereo';
  /** Additive typed physical AUX send format (distinct from composite bus format). */
  readonly auxSendFormat?: 'mono' | 'stereo';
  /** Additive typed composite virtual AUX bus format when distinct from physical send format. */
  readonly auxCompositeBusFormat?: 'mono' | 'stereo';
  /** Declares whether AUX sends are generally routable in C.A.S.E., internal/closed, or absent. */
  readonly auxRoutingAvailability?: AuxRoutingAvailability;
  /** Declares which physical unit owns the AUX/Echo bus in modular systems. */
  readonly auxBusOwnership?: AuxBusOwnership;
  readonly sendsAndReturnsDescription: string;
  readonly fadersAndControls: {
    readonly controls: PhysicalControlsHardwareConfig;
    readonly summary: string;
  };
  readonly masterSection: {
    readonly masterOutputs: number;
    readonly description: string;
  };
  readonly tapeSpeeds: {
    readonly nominalSpeedIps: number;
    readonly nominalSpeedCmPerSec: number;
    readonly nominalSpeedMetersPerSec: number;
    readonly availableSpeedsIps: readonly number[];
    readonly dualSpeedSwitchable: boolean;
    readonly pitchRangeFraction: number;
    readonly hasPitchEnableSwitch: boolean;
  };
  readonly cassetteFormats: {
    readonly supportedFormats: readonly CassetteFormatId[];
    readonly supportedLengths: readonly CassetteLengthCode[];
    readonly defaultLengthCode: CassetteLengthCode;
    readonly recommendedFormulations: readonly TapeFormulationId[];
  };
  readonly bias: BiasHardwareConfig;
  readonly tapeEqMicroseconds: number;
  readonly noiseReduction: NoiseReductionHardwareConfig & {
    readonly system: NoiseReductionSystemType;
    readonly particulars: string;
  };
  readonly secondaryDeck?: {
    readonly present: boolean;
    readonly modelName: string;
    readonly speedsIps: readonly number[];
    readonly pitchRangeFraction: number;
    readonly mpxFilterHz: number;
    readonly notes: string;
  };
  readonly hardwareLimitations: readonly string[];
}

export interface RomSharedCoreBindings {
  readonly audioEngine: 'AudioEngine';
  readonly tapeCoreKernel: 'TapeCoreKernel';
  readonly universalRoutingEngine: 'UniversalRoutingEngine';
  readonly caseAutomation: 'CaseAutomation';
  readonly transportEngine: 'TransportEngine';
  readonly sessionPersistence: 'SessionPersistence';
  readonly mixdownExporter: 'MixdownExporter';
  readonly duplicatesSharedEngines: false;
}

/**
 * Nivel 1 de la arquitectura de efectos: efectos comunes base declarados como referencia
 * de ROM. Estructura explícitamente extensible (sin número final cerrado ni catálogo fijo).
 */
export interface RomCommonEffectsManifest {
  readonly level: 1;
  readonly classification: 'rom-common-effects';
  readonly extensible: true;
  readonly fixedFinalCount: false;
  readonly distinctFromOriginalPreEq: true;
  readonly distinctFromStage5Components: true;
  readonly distinctFromInstallableEcosystem: true;
  readonly baselineEffectTypes: readonly string[];
  readonly notes: string;
}

/**
 * Contrato formal de una ROM completa de máquina analógica en C.A.S.E. (Etapa 4).
 */
export interface MachineRomDefinition {
  readonly romId: `rom:${InitialRomMachineId}`;
  readonly romVersion: string;
  readonly identity: RomIdentitySpec;
  readonly hardwareConfig: PortastudioHardwareConfig;
  readonly capabilities: MachineCapabilityProfile;
  readonly transport: TransportHardwareConfig;
  readonly tapeStage?: TapeStageHardwareConfig;
  readonly preamp: RomPreampDefinition;
  readonly equalizer: RomEqualizerDefinition;
  readonly heads: RomHeadsDefinition;
  readonly physicalArchitecture: RomPhysicalArchitectureDefinition;
  readonly validationTargets: ValidationTargetsHardwareConfig;
  readonly sharedCoreBindings: RomSharedCoreBindings;
  readonly commonEffects: RomCommonEffectsManifest;
}

export interface Stage5PreampEvaluationResult {
  readonly hostMachineId: InitialRomMachineId;
  readonly candidatePreampModelId: MachineId;
  readonly status: Stage5CompatibilityStatus;
  readonly compatible: boolean;
  readonly isFactoryOriginal: boolean;
  readonly headsPreservedUnchanged: true;
  readonly reasons: readonly string[];
  readonly warnings: readonly string[];
}

export interface Stage5EqEvaluationResult {
  readonly hostMachineId: InitialRomMachineId;
  readonly candidateEqModelId: MachineId;
  readonly status: Stage5CompatibilityStatus;
  readonly compatible: boolean;
  readonly isFactoryOriginal: boolean;
  readonly hasCircuitSlot: boolean;
  readonly headsPreservedUnchanged: true;
  readonly reasons: readonly string[];
  readonly warnings: readonly string[];
}
