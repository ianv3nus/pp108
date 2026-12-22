import type { MachineId } from '../Machine';
import type { EqualizerHardwareConfig, PreampHardwareConfig } from '../MachineHardwareConfig';
import { defaultRomRegistry } from '../rom/RomRegistry';
import type {
  InitialRomMachineId,
  MachineRomDefinition,
  Stage5CompatibilityStatus,
} from '../rom/RomTypes';

export type InterchangeableComponentKind = 'preamp' | 'equalizer';

export type EqConnectionMode = 'native-circuit-slot' | 'virtual-external-insert';

export type ComponentAvailabilityStatus = 'installed' | 'unavailable';

export type ComponentOriginSource = 'factory-rom' | 'extension';

export interface ComponentControlParameterSpec {
  readonly id: string;
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly defaultValue: number;
  readonly unit: string;
}

export interface ComponentElectricalRequirements {
  readonly nominalLineDbv: number;
  readonly nominalMicDbv?: number;
  readonly maxInputVolts: number;
  readonly inputImpedanceOhms?: number;
  readonly hasContinuousTrim?: boolean;
  readonly trimRangeDb?: number;
  readonly hasOverloadLed?: boolean;
  readonly bandCount?: number;
  readonly gainRangeDb?: number;
  readonly topology?: string;
}

export interface InterchangeableComponentDefinition {
  readonly componentId: string;
  readonly modelId: MachineId;
  readonly kind: InterchangeableComponentKind;
  readonly name: string;
  readonly shortName: string;
  readonly manufacturer: string;
  readonly releaseYear: number;
  readonly version: string;
  readonly source: ComponentOriginSource;
  readonly originMachineId?: InitialRomMachineId;
  readonly permittedChainPositions: readonly string[];
  readonly electricalRequirements: ComponentElectricalRequirements;
  readonly controlsAndParams: readonly ComponentControlParameterSpec[];
  readonly availability: ComponentAvailabilityStatus;
  readonly preampConfig?: PreampHardwareConfig;
  readonly equalizerConfig?: EqualizerHardwareConfig;
}

export interface RegisterInterchangeableComponentInput {
  readonly componentId: string;
  readonly modelId?: MachineId;
  readonly kind: InterchangeableComponentKind;
  readonly name: string;
  readonly shortName: string;
  readonly manufacturer: string;
  readonly releaseYear?: number;
  readonly version?: string;
  readonly source?: ComponentOriginSource;
  readonly originMachineId?: InitialRomMachineId;
  readonly permittedChainPositions?: readonly string[];
  readonly electricalRequirements?: Partial<ComponentElectricalRequirements>;
  readonly controlsAndParams?: readonly ComponentControlParameterSpec[];
  readonly availability?: ComponentAvailabilityStatus;
  readonly preampConfig?: PreampHardwareConfig;
  readonly equalizerConfig?: EqualizerHardwareConfig;
}

export interface ComponentCompatibilityDecision {
  readonly hostMachineId: InitialRomMachineId;
  readonly kind: InterchangeableComponentKind;
  readonly requestedId: string;
  readonly resolvedComponentId: string | null;
  readonly resolvedModelId: MachineId | null;
  readonly status: Stage5CompatibilityStatus;
  readonly compatible: boolean;
  readonly isFactoryOriginal: boolean;
  readonly isAvailable: boolean;
  readonly connectionMode: EqConnectionMode;
  readonly hasNativeSlot: boolean;
  readonly virtualExternalInsertUsed: boolean;
  readonly headsPreservedUnchanged: true;
  readonly reasons: readonly string[];
  readonly warnings: readonly string[];
}

export interface ActiveChannelComponentResolution<TConfig> {
  readonly kind: InterchangeableComponentKind;
  readonly hostMachineId: InitialRomMachineId;
  readonly requestedId: string;
  readonly resolvedComponentId: string;
  readonly resolvedModelId: MachineId;
  readonly definition: InterchangeableComponentDefinition;
  readonly config: TConfig;
  readonly isFactoryOriginal: boolean;
  readonly isAvailable: boolean;
  readonly preservedUnavailableId: string | null;
  readonly bypassed: boolean;
  readonly connectionMode: EqConnectionMode;
  readonly compatibility: ComponentCompatibilityDecision;
}

const RESERVED_NON_INTERCHANGEABLE_PREFIXES = [
  'head:',
  'heads:',
  'effect:',
  'fx:',
  'tape:',
  'cassette:',
  'universal:',
];

function assertOnlyPreOrEq(kind: string, componentId: string): asserts kind is InterchangeableComponentKind {
  if (kind !== 'preamp' && kind !== 'equalizer') {
    throw new Error(
      `Stage 5 only supports 'preamp' and 'equalizer' interchangeable components; received kind "${kind}" for "${componentId}".`
    );
  }
  const lowerId = componentId.trim().toLowerCase();
  for (const prefix of RESERVED_NON_INTERCHANGEABLE_PREFIXES) {
    if (lowerId.startsWith(prefix)) {
      throw new Error(
        `Stage 5 prohibits registering "${componentId}": heads, effects, tapes and universal modules are not interchangeable Stage 5 PRE/EQ components.`
      );
    }
  }
}

function buildPreampControls(cfg: PreampHardwareConfig): ComponentControlParameterSpec[] {
  const controls: ComponentControlParameterSpec[] = [];
  if (cfg.topology !== 'cutec-mr402-mic-line') {
    controls.push({
      id: 'trimDb',
      label: 'TRIM',
      min: 0,
      max: cfg.trimRangeDb.value,
      defaultValue: 0,
      unit: 'dB',
    });
  }
  return controls;
}

function buildEqControls(cfg: EqualizerHardwareConfig): ComponentControlParameterSpec[] {
  if (cfg.topology === 'none') {
    return [];
  }
  const g = cfg.gainRangeDb.value;
  if (cfg.topology === 'single-band-high-shelf') {
    return [
      {
        id: 'eqMidHighGainDb',
        label: 'TONE',
        min: -g,
        max: g,
        defaultValue: 0,
        unit: 'dB',
      },
    ];
  }
  if (
    cfg.topology === 'two-band-shelving' ||
    cfg.topology === 'two-band-shelf-peak' ||
    cfg.topology === 'two-band-bass-treble'
  ) {
    return [
      { id: 'eqLowMidGainDb', label: 'LOW / BASS', min: -g, max: g, defaultValue: 0, unit: 'dB' },
      { id: 'eqMidHighGainDb', label: 'HIGH / TREBLE', min: -g, max: g, defaultValue: 0, unit: 'dB' },
    ];
  }
  return [
    {
      id: 'eqLowMidFreqHz',
      label: 'LOW FREQ',
      min: cfg.lowMidMinHz.value,
      max: cfg.lowMidMaxHz.value,
      defaultValue: Math.round((cfg.lowMidMinHz.value + cfg.lowMidMaxHz.value) * 0.5),
      unit: 'Hz',
    },
    { id: 'eqLowMidGainDb', label: 'LOW GAIN', min: -g, max: g, defaultValue: 0, unit: 'dB' },
    {
      id: 'eqMidHighFreqHz',
      label: 'HIGH FREQ',
      min: cfg.midHighMinHz.value,
      max: cfg.midHighMaxHz.value,
      defaultValue: Math.round((cfg.midHighMinHz.value + cfg.midHighMaxHz.value) * 0.5),
      unit: 'Hz',
    },
    { id: 'eqMidHighGainDb', label: 'HIGH GAIN', min: -g, max: g, defaultValue: 0, unit: 'dB' },
  ];
}

function buildFactoryPreampDefinition(rom: MachineRomDefinition): InterchangeableComponentDefinition {
  const contract = rom.preamp.stage5Compatibility;
  const cfg = rom.preamp.calibrations;
  return {
    componentId: rom.preamp.componentId,
    modelId: rom.identity.machineId,
    kind: 'preamp',
    name: `PRE ${rom.identity.displayName}`,
    shortName: `${rom.identity.shortName} PRE`,
    manufacturer: rom.identity.manufacturer,
    releaseYear: rom.identity.releaseYear,
    version: rom.romVersion,
    source: 'factory-rom',
    originMachineId: rom.identity.machineId,
    permittedChainPositions: [contract.chainPosition],
    electricalRequirements: {
      nominalLineDbv: contract.nominalLineDbv,
      nominalMicDbv:
        cfg.micNominalVolts.value > 0
          ? Number((20 * Math.log10(cfg.micNominalVolts.value)).toFixed(1))
          : undefined,
      maxInputVolts: cfg.maxInputVolts.value,
      inputImpedanceOhms: cfg.inputImpedanceOhms?.value ?? contract.inputImpedanceOhms ?? undefined,
      hasContinuousTrim: contract.hasContinuousTrim,
      trimRangeDb: cfg.trimRangeDb.value,
      hasOverloadLed: contract.hasOverloadLed,
      topology: cfg.topology ?? 'standard',
    },
    controlsAndParams: buildPreampControls(cfg),
    availability: 'installed',
    preampConfig: cfg,
  };
}

function buildFactoryEqDefinition(rom: MachineRomDefinition): InterchangeableComponentDefinition {
  const contract = rom.equalizer.stage5Compatibility;
  const cfg = rom.equalizer.calibrations;
  return {
    componentId: rom.equalizer.componentId,
    modelId: rom.identity.machineId,
    kind: 'equalizer',
    name:
      cfg.topology === 'none'
        ? `Sin EQ nativo (${rom.identity.shortName})`
        : `EQ ${rom.identity.displayName}`,
    shortName:
      cfg.topology === 'none' ? `${rom.identity.shortName} (Directo)` : `${rom.identity.shortName} EQ`,
    manufacturer: rom.identity.manufacturer,
    releaseYear: rom.identity.releaseYear,
    version: rom.romVersion,
    source: 'factory-rom',
    originMachineId: rom.identity.machineId,
    permittedChainPositions: contract.hasCircuitSlot
      ? [contract.chainPosition, 'ch-X:virtual-external-insert']
      : [contract.chainPosition],
    electricalRequirements: {
      nominalLineDbv: rom.preamp.stage5Compatibility.nominalLineDbv,
      maxInputVolts: rom.preamp.calibrations.maxInputVolts.value,
      bandCount: contract.bandCount,
      gainRangeDb: contract.nominalGainRangeDb,
      topology: cfg.topology ?? 'two-band-parametric',
    },
    controlsAndParams: buildEqControls(cfg),
    availability: 'installed',
    equalizerConfig: cfg,
  };
}

/**
 * Registro desacoplado de componentes intercambiables de Etapa 5 (exclusivamente PRE y EQ).
 * Separa estrictamente la Definición del Componente del Estado de Ranura Activo en cada canal.
 * No duplica motores DSP compartidos ni permite registrar cabezales, efectos ni módulos universales.
 */
export class InterchangeableComponentRegistry {
  private readonly componentsById = new Map<string, InterchangeableComponentDefinition>();
  private readonly factoryPreampIdByMachine = new Map<InitialRomMachineId, string>();
  private readonly factoryEqIdByMachine = new Map<InitialRomMachineId, string>();

  constructor(seedFromInitialRoms = true) {
    if (seedFromInitialRoms) {
      for (const rom of defaultRomRegistry.listInitialRoms()) {
        const preDef = buildFactoryPreampDefinition(rom);
        const eqDef = buildFactoryEqDefinition(rom);
        this.componentsById.set(preDef.componentId, preDef);
        this.componentsById.set(eqDef.componentId, eqDef);
        this.factoryPreampIdByMachine.set(rom.identity.machineId, preDef.componentId);
        this.factoryEqIdByMachine.set(rom.identity.machineId, eqDef.componentId);
      }
    }
  }

  public registerComponent(input: RegisterInterchangeableComponentInput): InterchangeableComponentDefinition {
    const cleanId = input.componentId.trim();
    if (!cleanId) {
      throw new Error('Stage 5 componentId must be a non-empty string.');
    }
    assertOnlyPreOrEq(input.kind, cleanId);

    if (input.kind === 'preamp' && !input.preampConfig) {
      throw new Error(`PRE component "${cleanId}" requires a preampConfig.`);
    }
    if (input.kind === 'equalizer' && !input.equalizerConfig) {
      throw new Error(`EQ component "${cleanId}" requires an equalizerConfig.`);
    }
    if (this.componentsById.has(cleanId)) {
      throw new Error(`Duplicate Stage 5 componentId "${cleanId}".`);
    }

    const modelId: MachineId = input.modelId ?? cleanId;
    if (input.kind === 'preamp' && input.preampConfig) {
      const cfg = input.preampConfig;
      const def: InterchangeableComponentDefinition = {
        componentId: cleanId,
        modelId,
        kind: 'preamp',
        name: input.name,
        shortName: input.shortName,
        manufacturer: input.manufacturer,
        releaseYear: input.releaseYear ?? 1984,
        version: input.version ?? '1.0.0',
        source: input.source ?? 'extension',
        originMachineId: input.originMachineId,
        permittedChainPositions: input.permittedChainPositions ?? ['preamp:channel-input'],
        electricalRequirements: {
          nominalLineDbv: input.electricalRequirements?.nominalLineDbv ?? -10,
          nominalMicDbv:
            input.electricalRequirements?.nominalMicDbv ??
            (cfg.micNominalVolts.value > 0
              ? Number((20 * Math.log10(cfg.micNominalVolts.value)).toFixed(1))
              : undefined),
          maxInputVolts: input.electricalRequirements?.maxInputVolts ?? cfg.maxInputVolts.value,
          inputImpedanceOhms:
            input.electricalRequirements?.inputImpedanceOhms ?? cfg.inputImpedanceOhms?.value,
          hasContinuousTrim:
            input.electricalRequirements?.hasContinuousTrim ??
            cfg.topology !== 'cutec-mr402-mic-line',
          trimRangeDb: input.electricalRequirements?.trimRangeDb ?? cfg.trimRangeDb.value,
          hasOverloadLed:
            input.electricalRequirements?.hasOverloadLed ?? cfg.hasOverloadLed !== false,
          topology: input.electricalRequirements?.topology ?? cfg.topology ?? 'custom-preamp',
        },
        controlsAndParams: input.controlsAndParams ?? buildPreampControls(cfg),
        availability: input.availability ?? 'installed',
        preampConfig: cfg,
      };
      this.componentsById.set(cleanId, def);
      return def;
    }

    const eqCfg = input.equalizerConfig!;
    const bandCount =
      input.electricalRequirements?.bandCount ??
      (eqCfg.topology === 'none'
        ? 0
        : eqCfg.topology === 'single-band-high-shelf'
        ? 1
        : 2);
    const def: InterchangeableComponentDefinition = {
      componentId: cleanId,
      modelId,
      kind: 'equalizer',
      name: input.name,
      shortName: input.shortName,
      manufacturer: input.manufacturer,
      releaseYear: input.releaseYear ?? 1984,
      version: input.version ?? '1.0.0',
      source: input.source ?? 'extension',
      originMachineId: input.originMachineId,
      permittedChainPositions: input.permittedChainPositions ?? [
        'eq:channel-strip',
        'ch-X:virtual-external-insert',
      ],
      electricalRequirements: {
        nominalLineDbv: input.electricalRequirements?.nominalLineDbv ?? -10,
        maxInputVolts: input.electricalRequirements?.maxInputVolts ?? 2.0,
        bandCount,
        gainRangeDb: input.electricalRequirements?.gainRangeDb ?? eqCfg.gainRangeDb.value,
        topology: input.electricalRequirements?.topology ?? eqCfg.topology ?? 'two-band-parametric',
      },
      controlsAndParams: input.controlsAndParams ?? buildEqControls(eqCfg),
      availability: input.availability ?? 'installed',
      equalizerConfig: eqCfg,
    };
    this.componentsById.set(cleanId, def);
    return def;
  }

  public unregisterComponent(componentId: string): boolean {
    const existing = this.componentsById.get(componentId);
    if (!existing) return false;
    if (existing.source === 'factory-rom') {
      throw new Error(
        `Factory ROM component "${componentId}" cannot be deleted; use setComponentAvailability() only for extensions.`
      );
    }
    return this.componentsById.delete(componentId);
  }

  public setComponentAvailability(
    componentId: string,
    availability: ComponentAvailabilityStatus
  ): InterchangeableComponentDefinition {
    const existing = this.componentsById.get(componentId);
    if (!existing) {
      throw new Error(`Unknown Stage 5 component "${componentId}".`);
    }
    const updated: InterchangeableComponentDefinition = {
      ...existing,
      availability,
    };
    this.componentsById.set(componentId, updated);
    return updated;
  }

  public hasComponent(componentId: string): boolean {
    return this.componentsById.has(componentId);
  }

  public getComponent(componentId: string): InterchangeableComponentDefinition | undefined {
    return this.componentsById.get(componentId);
  }

  public resolveByModelOrComponentId(
    kind: InterchangeableComponentKind,
    idOrModelId?: string | null
  ): InterchangeableComponentDefinition | undefined {
    if (!idOrModelId || !idOrModelId.trim()) return undefined;
    const clean = idOrModelId.trim();

    const direct = this.componentsById.get(clean);
    if (direct && direct.kind === kind) {
      return direct;
    }

    if (defaultRomRegistry.isInitialRomMachineId(clean)) {
      const factoryId =
        kind === 'preamp'
          ? this.factoryPreampIdByMachine.get(clean)
          : this.factoryEqIdByMachine.get(clean);
      if (factoryId) {
        return this.componentsById.get(factoryId);
      }
    }

    for (const def of this.componentsById.values()) {
      if (def.kind === kind && def.modelId === clean) {
        return def;
      }
    }
    return undefined;
  }

  public listComponents(kind?: InterchangeableComponentKind): readonly InterchangeableComponentDefinition[] {
    const items = Array.from(this.componentsById.values());
    const filtered = kind ? items.filter((item) => item.kind === kind) : items;
    return filtered.sort(
      (a, b) => a.releaseYear - b.releaseYear || a.shortName.localeCompare(b.shortName)
    );
  }

  public getFactoryPreampDefinition(hostMachineId: InitialRomMachineId): InterchangeableComponentDefinition {
    const factoryId = this.factoryPreampIdByMachine.get(hostMachineId);
    const def = factoryId ? this.componentsById.get(factoryId) : undefined;
    if (!def) {
      return buildFactoryPreampDefinition(defaultRomRegistry.getRom(hostMachineId));
    }
    return def;
  }

  public getFactoryEqDefinition(hostMachineId: InitialRomMachineId): InterchangeableComponentDefinition {
    const factoryId = this.factoryEqIdByMachine.get(hostMachineId);
    const def = factoryId ? this.componentsById.get(factoryId) : undefined;
    if (!def) {
      return buildFactoryEqDefinition(defaultRomRegistry.getRom(hostMachineId));
    }
    return def;
  }

  public evaluatePreampInstallation(
    hostMachineId: InitialRomMachineId,
    candidateIdOrModelId: string
  ): ComponentCompatibilityDecision {
    const hostRom = defaultRomRegistry.getRom(hostMachineId);
    defaultRomRegistry.assertRomHeadsImmutable(hostRom);

    const def = this.resolveByModelOrComponentId('preamp', candidateIdOrModelId);
    if (!def) {
      return {
        hostMachineId,
        kind: 'preamp',
        requestedId: candidateIdOrModelId,
        resolvedComponentId: null,
        resolvedModelId: null,
        status: 'incompatible',
        compatible: false,
        isFactoryOriginal: false,
        isAvailable: false,
        connectionMode: 'native-circuit-slot',
        hasNativeSlot: true,
        virtualExternalInsertUsed: false,
        headsPreservedUnchanged: true,
        reasons: [
          `El componente PRE "${candidateIdOrModelId}" no se encuentra registrado ni disponible en esta instalación.`,
        ],
        warnings: [],
      };
    }

    if (def.availability !== 'installed') {
      return {
        hostMachineId,
        kind: 'preamp',
        requestedId: candidateIdOrModelId,
        resolvedComponentId: def.componentId,
        resolvedModelId: def.modelId,
        status: 'incompatible',
        compatible: false,
        isFactoryOriginal: def.originMachineId === hostMachineId,
        isAvailable: false,
        connectionMode: 'native-circuit-slot',
        hasNativeSlot: true,
        virtualExternalInsertUsed: false,
        headsPreservedUnchanged: true,
        reasons: [`El componente PRE "${def.name}" (${def.componentId}) no está disponible actualmente.`],
        warnings: [],
      };
    }

    if (def.source === 'factory-rom' && def.originMachineId) {
      const romEval = defaultRomRegistry.evaluateStage5PreampCompatibility(
        hostMachineId,
        def.originMachineId
      );
      return {
        hostMachineId,
        kind: 'preamp',
        requestedId: candidateIdOrModelId,
        resolvedComponentId: def.componentId,
        resolvedModelId: def.modelId,
        status: romEval.status,
        compatible: romEval.compatible,
        isFactoryOriginal: romEval.isFactoryOriginal,
        isAvailable: true,
        connectionMode: 'native-circuit-slot',
        hasNativeSlot: true,
        virtualExternalInsertUsed: false,
        headsPreservedUnchanged: true,
        reasons: romEval.reasons,
        warnings: romEval.warnings,
      };
    }

    // Evaluación eléctrica para PRE extensible registrado dinámicamente
    const hostContract = hostRom.preamp.stage5Compatibility;
    const req = def.electricalRequirements;
    const warnings: string[] = [];
    const lineDiffDb = Math.abs(hostContract.nominalLineDbv - req.nominalLineDbv);
    if (lineDiffDb >= 6) {
      warnings.push(
        `Diferencia nominal de entrada de línea (${req.nominalLineDbv} dBV vs ${hostContract.nominalLineDbv} dBV): requiere adaptación de nivel.`
      );
    }
    if (!req.hasContinuousTrim && hostContract.hasContinuousTrim) {
      warnings.push(`El PRE "${def.shortName}" carece de TRIM continuo en panel.`);
    } else if (req.hasContinuousTrim && !hostContract.hasContinuousTrim) {
      warnings.push(
        `La máquina anfitriona "${hostRom.identity.shortName}" no tiene perilla TRIM física nativa; el control actúa por adaptador.`
      );
    }
    if (hostContract.hasOverloadLed && !req.hasOverloadLed) {
      warnings.push(`El PRE "${def.shortName}" no dispone de LED OL propio.`);
    }

    return {
      hostMachineId,
      kind: 'preamp',
      requestedId: candidateIdOrModelId,
      resolvedComponentId: def.componentId,
      resolvedModelId: def.modelId,
      status: warnings.length > 0 ? 'compatible-with-adapter-warning' : 'compatible',
      compatible: true,
      isFactoryOriginal: false,
      isAvailable: true,
      connectionMode: 'native-circuit-slot',
      hasNativeSlot: true,
      virtualExternalInsertUsed: false,
      headsPreservedUnchanged: true,
      reasons: [
        `PRE extensible "${def.name}" validado para ranura "${hostContract.slotId}" en ${hostContract.chainPosition}.`,
      ],
      warnings,
    };
  }

  public evaluateEqInstallation(
    hostMachineId: InitialRomMachineId,
    candidateIdOrModelId: string,
    options?: { readonly connectionMode?: EqConnectionMode }
  ): ComponentCompatibilityDecision {
    const requestedMode: EqConnectionMode = options?.connectionMode ?? 'native-circuit-slot';
    const hostRom = defaultRomRegistry.getRom(hostMachineId);
    defaultRomRegistry.assertRomHeadsImmutable(hostRom);

    const def = this.resolveByModelOrComponentId('equalizer', candidateIdOrModelId);
    if (!def) {
      return {
        hostMachineId,
        kind: 'equalizer',
        requestedId: candidateIdOrModelId,
        resolvedComponentId: null,
        resolvedModelId: null,
        status: 'incompatible',
        compatible: false,
        isFactoryOriginal: false,
        isAvailable: false,
        connectionMode: requestedMode,
        hasNativeSlot: hostRom.equalizer.stage5Compatibility.hasCircuitSlot,
        virtualExternalInsertUsed: false,
        headsPreservedUnchanged: true,
        reasons: [
          `El componente EQ "${candidateIdOrModelId}" no se encuentra registrado ni disponible en esta instalación.`,
        ],
        warnings: [],
      };
    }

    if (def.availability !== 'installed') {
      return {
        hostMachineId,
        kind: 'equalizer',
        requestedId: candidateIdOrModelId,
        resolvedComponentId: def.componentId,
        resolvedModelId: def.modelId,
        status: 'incompatible',
        compatible: false,
        isFactoryOriginal: def.originMachineId === hostMachineId,
        isAvailable: false,
        connectionMode: requestedMode,
        hasNativeSlot: hostRom.equalizer.stage5Compatibility.hasCircuitSlot,
        virtualExternalInsertUsed: false,
        headsPreservedUnchanged: true,
        reasons: [`El componente EQ "${def.name}" (${def.componentId}) no está disponible actualmente.`],
        warnings: [],
      };
    }

    const hostContract = hostRom.equalizer.stage5Compatibility;
    const isFactoryOriginal = def.originMachineId === hostMachineId;

    if (isFactoryOriginal) {
      return {
        hostMachineId,
        kind: 'equalizer',
        requestedId: candidateIdOrModelId,
        resolvedComponentId: def.componentId,
        resolvedModelId: def.modelId,
        status: 'compatible',
        compatible: true,
        isFactoryOriginal: true,
        isAvailable: true,
        connectionMode: 'native-circuit-slot',
        hasNativeSlot: hostContract.hasCircuitSlot,
        virtualExternalInsertUsed: false,
        headsPreservedUnchanged: true,
        reasons: [
          hostContract.hasCircuitSlot
            ? `EQ original de fábrica (${def.componentId}) operando en ${hostContract.chainPosition}.`
            : `Configuración original sin EQ integrado (${def.componentId}, arquitectura fiel sin ranura EQ física).`,
        ],
        warnings: [],
      };
    }

    // Regla estricta Etapa 4 -> Etapa 5 para máquinas sin ranura física EQ (CUTEC MR402)
    if (!hostContract.hasCircuitSlot) {
      if (requestedMode !== 'virtual-external-insert') {
        return {
          hostMachineId,
          kind: 'equalizer',
          requestedId: candidateIdOrModelId,
          resolvedComponentId: def.componentId,
          resolvedModelId: def.modelId,
          status: 'incompatible',
          compatible: false,
          isFactoryOriginal: false,
          isAvailable: true,
          connectionMode: 'native-circuit-slot',
          hasNativeSlot: false,
          virtualExternalInsertUsed: false,
          headsPreservedUnchanged: true,
          reasons: [
            `La ROM "${hostRom.identity.shortName}" carece de ranura física EQ de canal (topology: ${hostRom.equalizer.topology}). No puede instalarse en circuito nativo sin inserción virtual externa explícita.`,
          ],
          warnings: [],
        };
      }

      const virtualInsertPoint = hostRom.physicalArchitecture.insertionPoints.find(
        (pt) => pt.availableInSignalPath && !pt.physicalHardwareJack && pt.scope === 'channel'
      );
      if (!virtualInsertPoint) {
        return {
          hostMachineId,
          kind: 'equalizer',
          requestedId: candidateIdOrModelId,
          resolvedComponentId: def.componentId,
          resolvedModelId: def.modelId,
          status: 'incompatible',
          compatible: false,
          isFactoryOriginal: false,
          isAvailable: true,
          connectionMode: 'virtual-external-insert',
          hasNativeSlot: false,
          virtualExternalInsertUsed: false,
          headsPreservedUnchanged: true,
          reasons: [
            `La ROM "${hostRom.identity.shortName}" no expone un punto de inserción virtual de canal válido para EQ externo.`,
          ],
          warnings: [],
        };
      }

      return {
        hostMachineId,
        kind: 'equalizer',
        requestedId: candidateIdOrModelId,
        resolvedComponentId: def.componentId,
        resolvedModelId: def.modelId,
        status: 'compatible-with-adapter-warning',
        compatible: true,
        isFactoryOriginal: false,
        isAvailable: true,
        connectionMode: 'virtual-external-insert',
        hasNativeSlot: false,
        virtualExternalInsertUsed: true,
        headsPreservedUnchanged: true,
        reasons: [
          `Conectado por ruta virtual externa explícita (${virtualInsertPoint.id}): "${hostRom.identity.shortName}" conserva su arquitectura original sin ranura EQ física.`,
        ],
        warnings: [
          `Modo inserción virtual externa activo en "${hostRom.identity.shortName}": no existe EQ físico nativo en este chasis.`,
        ],
      };
    }

    if (def.source === 'factory-rom' && def.originMachineId) {
      const romEval = defaultRomRegistry.evaluateStage5EqCompatibility(
        hostMachineId,
        def.originMachineId
      );
      return {
        hostMachineId,
        kind: 'equalizer',
        requestedId: candidateIdOrModelId,
        resolvedComponentId: def.componentId,
        resolvedModelId: def.modelId,
        status: romEval.status,
        compatible: romEval.compatible,
        isFactoryOriginal: romEval.isFactoryOriginal,
        isAvailable: true,
        connectionMode: requestedMode,
        hasNativeSlot: romEval.hasCircuitSlot,
        virtualExternalInsertUsed: requestedMode === 'virtual-external-insert',
        headsPreservedUnchanged: true,
        reasons: romEval.reasons,
        warnings: romEval.warnings,
      };
    }

    const req = def.electricalRequirements;
    const warnings: string[] = [];
    if ((req.bandCount ?? 0) !== hostContract.bandCount) {
      warnings.push(
        `Diferente número de bandas (${req.bandCount ?? 0} vs ${hostContract.bandCount} en anfitrión).`
      );
    }
    if ((req.gainRangeDb ?? 12) !== hostContract.nominalGainRangeDb) {
      warnings.push(
        `Rango de ganancia distinto (±${req.gainRangeDb ?? 12} dB vs ±${hostContract.nominalGainRangeDb} dB).`
      );
    }
    return {
      hostMachineId,
      kind: 'equalizer',
      requestedId: candidateIdOrModelId,
      resolvedComponentId: def.componentId,
      resolvedModelId: def.modelId,
      status: warnings.length > 0 ? 'compatible-with-adapter-warning' : 'compatible',
      compatible: true,
      isFactoryOriginal: false,
      isAvailable: true,
      connectionMode: requestedMode,
      hasNativeSlot: true,
      virtualExternalInsertUsed: requestedMode === 'virtual-external-insert',
      headsPreservedUnchanged: true,
      reasons: [
        `EQ extensible "${def.name}" validado en ranura "${hostContract.slotId}" (${hostContract.chainPosition}).`,
      ],
      warnings,
    };
  }

  /**
   * Resuelve el PRE activo de un canal de forma segura:
   * si el ID persistido corresponde a un componente faltante o no disponible, conserva la identidad
   * `preservedUnavailableId` sin destruirla y entrega el PRE original de la máquina anfitriona como respaldo DSP.
   */
  public resolveChannelPreampSafe(
    hostMachineId: InitialRomMachineId,
    storedId?: string | null,
    bypassed = false
  ): ActiveChannelComponentResolution<PreampHardwareConfig> {
    const hostFactory = this.getFactoryPreampDefinition(hostMachineId);
    const requestedId =
      typeof storedId === 'string' && storedId.trim().length > 0
        ? storedId.trim()
        : hostFactory.modelId;

    const candidate = this.resolveByModelOrComponentId('preamp', requestedId);
    if (!candidate || candidate.availability !== 'installed' || !candidate.preampConfig) {
      const compat = this.evaluatePreampInstallation(hostMachineId, requestedId);
      return {
        kind: 'preamp',
        hostMachineId,
        requestedId,
        resolvedComponentId: hostFactory.componentId,
        resolvedModelId: hostFactory.modelId,
        definition: hostFactory,
        config: hostFactory.preampConfig!,
        isFactoryOriginal: true,
        isAvailable: false,
        preservedUnavailableId: requestedId,
        bypassed,
        connectionMode: 'native-circuit-slot',
        compatibility: {
          ...compat,
          warnings: [
            ...compat.warnings,
            `Respaldo seguro aplicado: operando temporalmente con PRE de fábrica "${hostFactory.shortName}" mientras "${requestedId}" no está disponible.`,
          ],
        },
      };
    }

    const compat = this.evaluatePreampInstallation(hostMachineId, candidate.componentId);
    return {
      kind: 'preamp',
      hostMachineId,
      requestedId,
      resolvedComponentId: candidate.componentId,
      resolvedModelId: candidate.modelId,
      definition: candidate,
      config: candidate.preampConfig,
      isFactoryOriginal: candidate.originMachineId === hostMachineId,
      isAvailable: true,
      preservedUnavailableId: null,
      bypassed,
      connectionMode: 'native-circuit-slot',
      compatibility: compat,
    };
  }

  /**
   * Resuelve el EQ activo de un canal de forma segura:
   * si el ID persistido falta o está marcado no disponible, conserva `preservedUnavailableId` sin sobrescribirlo
   * y entrega un respaldo DSP seguro (bypass/EQ de fábrica anfitriona).
   */
  public resolveChannelEqSafe(
    hostMachineId: InitialRomMachineId,
    storedId?: string | null,
    bypassed = false,
    connectionMode: EqConnectionMode = 'native-circuit-slot'
  ): ActiveChannelComponentResolution<EqualizerHardwareConfig> {
    const hostFactory = this.getFactoryEqDefinition(hostMachineId);
    const requestedId =
      typeof storedId === 'string' && storedId.trim().length > 0
        ? storedId.trim()
        : hostFactory.modelId;

    const candidate = this.resolveByModelOrComponentId('equalizer', requestedId);
    if (!candidate || candidate.availability !== 'installed' || !candidate.equalizerConfig) {
      const compat = this.evaluateEqInstallation(hostMachineId, requestedId, { connectionMode });
      return {
        kind: 'equalizer',
        hostMachineId,
        requestedId,
        resolvedComponentId: hostFactory.componentId,
        resolvedModelId: hostFactory.modelId,
        definition: hostFactory,
        config: hostFactory.equalizerConfig!,
        isFactoryOriginal: true,
        isAvailable: false,
        preservedUnavailableId: requestedId,
        bypassed,
        connectionMode,
        compatibility: {
          ...compat,
          warnings: [
            ...compat.warnings,
            `Respaldo seguro aplicado: operando con etapa EQ anfitriona (${hostFactory.shortName}) preservando identidad "${requestedId}".`,
          ],
        },
      };
    }

    const effectiveMode: EqConnectionMode =
      hostMachineId === ('cutec-mr402' as string) && candidate.originMachineId !== ('cutec-mr402' as string)
        ? 'virtual-external-insert'
        : connectionMode;

    const compat = this.evaluateEqInstallation(hostMachineId, candidate.componentId, {
      connectionMode: effectiveMode,
    });
    return {
      kind: 'equalizer',
      hostMachineId,
      requestedId,
      resolvedComponentId: candidate.componentId,
      resolvedModelId: candidate.modelId,
      definition: candidate,
      config: candidate.equalizerConfig,
      isFactoryOriginal: candidate.originMachineId === hostMachineId,
      isAvailable: true,
      preservedUnavailableId: null,
      bypassed,
      connectionMode: effectiveMode,
      compatibility: compat,
    };
  }
}

export const defaultComponentRegistry = new InterchangeableComponentRegistry(true);
