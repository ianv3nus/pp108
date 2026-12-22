import type { Machine, MachineId } from '../Machine';
import { INITIAL_ROM_MAP } from './RomCatalog';
import {
  INITIAL_ROM_MACHINE_IDS,
  type InitialRomMachineId,
  type MachineRomDefinition,
  type RomHeadsDefinition,
  type RomSharedCoreBindings,
  type Stage5CompatibilityStatus,
  type Stage5EqEvaluationResult,
  type Stage5PreampEvaluationResult,
} from './RomTypes';

const INITIAL_ROM_ID_SET: ReadonlySet<string> = new Set(INITIAL_ROM_MACHINE_IDS);

export type LoadedMachineSource =
  | MachineId
  | Machine
  | { readonly machineId?: MachineId | null }
  | { readonly romId?: string | null }
  | { readonly hardwareConfig?: { readonly identity?: { readonly machineId?: MachineId | null } } };

function isObjectFrozenDeeply(obj: unknown, seen = new WeakSet<object>()): boolean {
  if (obj === null || typeof obj !== 'object') {
    return true;
  }
  const target = obj as object;
  if (seen.has(target)) {
    return true;
  }
  seen.add(target);
  if (!Object.isFrozen(target)) {
    return false;
  }
  const keys = Object.keys(target) as Array<keyof typeof target>;
  for (let i = 0; i < keys.length; i++) {
    if (!isObjectFrozenDeeply(target[keys[i]], seen)) {
      return false;
    }
  }
  return true;
}

/**
 * Registro oficial de ROMs de C.A.S.E. (Etapa 4).
 *
 * En esta etapa representa exclusivamente las 8 máquinas iniciales:
 * teac-144, tascam-244, tascam-246, fostex-250, fostex-x15,
 * yamaha-mt44, clarion-5500 y cutec-mr402.
 *
 * - Impide agregar modelos nuevos o eliminar modelos iniciales en Etapa 4.
 * - Garantiza la inmutabilidad e imposibilidad de intercambio de los cabezales.
 * - Expone evaluación de compatibilidad Etapa 4 -> Etapa 5 para PRE y EQ
 *   sin implementar todavía el sistema completo de intercambio.
 */
export class RomRegistry {
  private readonly romsByMachineId = new Map<InitialRomMachineId, MachineRomDefinition>();
  private readonly romsByRomId = new Map<string, MachineRomDefinition>();

  constructor() {
    if (INITIAL_ROM_MACHINE_IDS.length !== 1) {
      throw new Error(
        `Stage 4 requires exactly 8 initial ROMs, got ${INITIAL_ROM_MACHINE_IDS.length}.`
      );
    }

    for (let i = 0; i < INITIAL_ROM_MACHINE_IDS.length; i++) {
      const machineId = INITIAL_ROM_MACHINE_IDS[i];
      const rom = INITIAL_ROM_MAP[machineId];
      if (!rom) {
        throw new Error(`Missing initial ROM definition for "${machineId}".`);
      }
      this.assertRomHeadsImmutable(rom);
      if (rom.sharedCoreBindings.duplicatesSharedEngines !== false) {
        throw new Error(`ROM "${rom.romId}" must not duplicate shared core engines.`);
      }
      this.romsByMachineId.set(machineId, rom);
      this.romsByRomId.set(rom.romId, rom);
    }
  }

  public getInitialRomMachineIds(): readonly InitialRomMachineId[] {
    return INITIAL_ROM_MACHINE_IDS;
  }

  public isInitialRomMachineId(machineId?: string | null): machineId is InitialRomMachineId {
    return typeof machineId === 'string' && INITIAL_ROM_ID_SET.has(machineId);
  }

  public listInitialRoms(): readonly MachineRomDefinition[] {
    return INITIAL_ROM_MACHINE_IDS.map((id) => this.romsByMachineId.get(id)!).sort(
      (a, b) =>
        a.identity.releaseYear - b.identity.releaseYear ||
        a.identity.displayName.localeCompare(b.identity.displayName)
    );
  }

  public getRom(machineId: InitialRomMachineId | MachineId): MachineRomDefinition {
    if (!this.isInitialRomMachineId(machineId)) {
      throw new Error(
        `Unknown or unsupported ROM machineId "${machineId}". Stage 4 only defines the 8 initial ROMs.`
      );
    }
    return this.romsByMachineId.get(machineId)!;
  }

  public tryGetRom(machineId?: MachineId | null): MachineRomDefinition | undefined {
    if (!this.isInitialRomMachineId(machineId)) {
      return undefined;
    }
    return this.romsByMachineId.get(machineId);
  }

  public getRomById(romId: string): MachineRomDefinition {
    const found = this.romsByRomId.get(romId);
    if (!found) {
      throw new Error(`Unknown ROM identifier "${romId}".`);
    }
    return found;
  }

  /**
   * Permite identificar qué máquina/ROM está cargada en C.A.S.E. a partir de:
   * - un MachineId,
   * - una instancia Machine,
   * - una sesión o descriptor con machineId / romId.
   */
  public identifyLoadedRom(source: LoadedMachineSource): MachineRomDefinition {
    if (typeof source === 'string') {
      if (source.startsWith('rom:')) {
        return this.getRomById(source);
      }
      return this.getRom(source);
    }
    if ('romId' in source && typeof source.romId === 'string' && source.romId.length > 0) {
      return this.getRomById(source.romId);
    }
    if ('hardwareConfig' in source && source.hardwareConfig?.identity?.machineId) {
      return this.getRom(source.hardwareConfig.identity.machineId);
    }
    if ('capabilities' in source && source.capabilities?.machineId) {
      return this.getRom(source.capabilities.machineId);
    }
    if ('machineId' in source && typeof source.machineId === 'string') {
      return this.getRom(source.machineId);
    }
    throw new Error('Cannot identify loaded ROM from the supplied C.A.S.E. source.');
  }

  public getSharedCoreBindings(machineId: InitialRomMachineId): RomSharedCoreBindings {
    return this.getRom(machineId).sharedCoreBindings;
  }

  /**
   * Bloquea incorporaciones nuevas fuera de las 8 ROMs iniciales en Etapa 4.
   */
  public registerRom(_rom: MachineRomDefinition): never {
    throw new Error(
      'Stage 4 ROM catalog is locked to the 8 initial machines; adding new ROM models is disallowed in Stage 4.'
    );
  }

  /**
   * Bloquea eliminaciones de cualquiera de las 8 ROMs iniciales en Etapa 4.
   */
  public removeRom(machineId: MachineId): never {
    throw new Error(
      `Stage 4 prohibits removing initial ROM "${machineId}"; all 8 initial ROMs are mandatory.`
    );
  }

  /**
   * Los cabezales pertenecen permanentemente a la ROM y jamás son intercambiables.
   */
  public canExchangeRomHead(_machineId: InitialRomMachineId | MachineId): false {
    return false;
  }

  public getFixedHeads(machineId: InitialRomMachineId): RomHeadsDefinition {
    const rom = this.getRom(machineId);
    this.assertRomHeadsImmutable(rom);
    return rom.heads;
  }

  public assertRomHeadsImmutable(rom: MachineRomDefinition): void {
    const heads = rom.heads;
    if (heads.interchangeable !== false || heads.participatesInStage5 !== false) {
      throw new Error(
        `Integrity violation on ROM "${rom.romId}": magnetic heads must never be interchangeable or participate in Stage 5.`
      );
    }
    if (heads.boundToRomId !== rom.romId) {
      throw new Error(
        `Integrity violation on ROM "${rom.romId}": heads boundToRomId "${heads.boundToRomId}" mismatch.`
      );
    }
    if (!isObjectFrozenDeeply(heads)) {
      throw new Error(
        `Integrity violation on ROM "${rom.romId}": magnetic heads definition must remain deeply frozen.`
      );
    }
  }

  /**
   * Evaluación de preparación Etapa 4 -> Etapa 5 para PREAMPLIFICADORES.
   * No realiza intercambio ni modifica la ROM anfitriona ni sus cabezales.
   */
  public evaluateStage5PreampCompatibility(
    hostMachineId: InitialRomMachineId,
    candidatePreampModelId: MachineId
  ): Stage5PreampEvaluationResult {
    const hostRom = this.getRom(hostMachineId);
    this.assertRomHeadsImmutable(hostRom);

    if (!this.isInitialRomMachineId(candidatePreampModelId)) {
      return {
        hostMachineId,
        candidatePreampModelId,
        status: 'incompatible',
        compatible: false,
        isFactoryOriginal: false,
        headsPreservedUnchanged: true,
        reasons: [
          `El módulo PRE candidato "${candidatePreampModelId}" no pertenece a una definición registrada válida.`,
        ],
        warnings: [],
      };
    }

    const candidateRom = this.getRom(candidatePreampModelId);
    const hostContract = hostRom.preamp.stage5Compatibility;
    const candidateContract = candidateRom.preamp.stage5Compatibility;
    const isFactoryOriginal = hostMachineId === candidatePreampModelId;

    if (isFactoryOriginal) {
      return {
        hostMachineId,
        candidatePreampModelId,
        status: 'compatible',
        compatible: true,
        isFactoryOriginal: true,
        headsPreservedUnchanged: true,
        reasons: [
          `PRE original de fábrica (${hostRom.preamp.componentId}) operando en posición nativa ${hostContract.chainPosition}.`,
        ],
        warnings: [],
      };
    }

    const reasons: string[] = [
      `La ROM anfitriona "${hostRom.identity.shortName}" expone ranura PRE preparatoria "${hostContract.slotId}" en ${hostContract.chainPosition}.`,
    ];
    const warnings: string[] = [];

    const lineDiffDb = Math.abs(
      hostContract.nominalLineDbv - candidateContract.nominalLineDbv
    );
    if (lineDiffDb >= 6) {
      warnings.push(
        `Diferencia nominal de entrada de línea (${candidateContract.nominalLineDbv} dBV vs ${hostContract.nominalLineDbv} dBV): requerirá adaptación de nivel en Etapa 5.`
      );
    }

    if (!candidateContract.hasContinuousTrim && hostContract.hasContinuousTrim) {
      warnings.push(
        `El PRE candidato (${candidateRom.identity.shortName}) carece de potenciómetro TRIM continuo (ganancia escalonada MIC/LINE).`
      );
    } else if (candidateContract.hasContinuousTrim && !hostContract.hasContinuousTrim) {
      warnings.push(
        `La máquina anfitriona (${hostRom.identity.shortName}) no posee control físico TRIM continuo en su panel original; Etapa 5 requerirá mapeo virtual/adaptador.`
      );
    }

    if (hostContract.hasOverloadLed && !candidateContract.hasOverloadLed) {
      warnings.push(
        `El PRE candidato (${candidateRom.identity.shortName}) no reporta indicador OL propio.`
      );
    }

    const status: Stage5CompatibilityStatus =
      warnings.length > 0 ? 'compatible-with-adapter-warning' : 'compatible';

    return {
      hostMachineId,
      candidatePreampModelId,
      status,
      compatible: true,
      isFactoryOriginal: false,
      headsPreservedUnchanged: true,
      reasons,
      warnings,
    };
  }

  /**
   * Evaluación de preparación Etapa 4 -> Etapa 5 para ECUALIZADORES.
   * No realiza intercambio ni modifica la ROM anfitriona ni sus cabezales.
   * Caso estricto: CUTEC MR402 no posee etapa/slot físico de EQ por canal.
   */
  public evaluateStage5EqCompatibility(
    hostMachineId: InitialRomMachineId,
    candidateEqModelId: MachineId
  ): Stage5EqEvaluationResult {
    const hostRom = this.getRom(hostMachineId);
    this.assertRomHeadsImmutable(hostRom);

    if (!this.isInitialRomMachineId(candidateEqModelId)) {
      return {
        hostMachineId,
        candidateEqModelId,
        status: 'incompatible',
        compatible: false,
        isFactoryOriginal: false,
        hasCircuitSlot: hostRom.equalizer.stage5Compatibility.hasCircuitSlot,
        headsPreservedUnchanged: true,
        reasons: [
          `El módulo EQ candidato "${candidateEqModelId}" no pertenece a una definición registrada válida.`,
        ],
        warnings: [],
      };
    }

    const candidateRom = this.getRom(candidateEqModelId);
    const hostContract = hostRom.equalizer.stage5Compatibility;
    const candidateContract = candidateRom.equalizer.stage5Compatibility;
    const isFactoryOriginal = hostMachineId === candidateEqModelId;

    if (isFactoryOriginal) {
      return {
        hostMachineId,
        candidateEqModelId,
        status: 'compatible',
        compatible: true,
        isFactoryOriginal: true,
        hasCircuitSlot: hostContract.hasCircuitSlot,
        headsPreservedUnchanged: true,
        reasons: [
          hostContract.hasCircuitSlot
            ? `EQ original de fábrica (${hostRom.equalizer.componentId}) en posición ${hostContract.chainPosition}.`
            : `Configuración original sin EQ de canal (${hostRom.equalizer.componentId}, bypass físico de fábrica).`,
        ],
        warnings: [],
      };
    }

    // Si la máquina anfitriona no tiene ranura física de EQ de canal (CUTEC MR402),
    // un módulo EQ activo externo no es compatible directamente en el circuito nativo.
    if (!hostContract.hasCircuitSlot) {
      return {
        hostMachineId,
        candidateEqModelId,
        status: 'incompatible',
        compatible: false,
        isFactoryOriginal: false,
        hasCircuitSlot: false,
        headsPreservedUnchanged: true,
        reasons: [
          `La ROM "${hostRom.identity.shortName}" no dispone de etapa ni ranura física de EQ por canal (topology: ${hostRom.equalizer.topology}, ${hostContract.chainPosition}).`,
        ],
        warnings: [],
      };
    }

    // Si el candidato tampoco tiene EQ (e.g. módulo 'none' de Cutec), equivale a bypass en la ranura EQ.
    if (!candidateContract.hasCircuitSlot) {
      return {
        hostMachineId,
        candidateEqModelId,
        status: 'compatible-with-adapter-warning',
        compatible: true,
        isFactoryOriginal: false,
        hasCircuitSlot: true,
        headsPreservedUnchanged: true,
        reasons: [
          `La ranura ${hostContract.slotId} de "${hostRom.identity.shortName}" acepta bypass directo correspondiente a la arquitectura sin EQ de "${candidateRom.identity.shortName}".`,
        ],
        warnings: [
          'El módulo seleccionado anula la etapa de ecualización por canal (bypass directo).',
        ],
      };
    }

    const reasons: string[] = [
      `La ROM anfitriona "${hostRom.identity.shortName}" dispone de ranura "${hostContract.slotId}" en ${hostContract.chainPosition}.`,
    ];
    const warnings: string[] = [];

    if (hostContract.bandCount !== candidateContract.bandCount) {
      warnings.push(
        `Diferente número de bandas (${candidateContract.bandCount} en candidato vs ${hostContract.bandCount} en panel anfitrión): Etapa 5 deberá adaptar controles.`
      );
    }

    if (hostContract.nominalGainRangeDb !== candidateContract.nominalGainRangeDb) {
      warnings.push(
        `Rango de ganancia distinto (±${candidateContract.nominalGainRangeDb} dB en candidato vs ±${hostContract.nominalGainRangeDb} dB en anfitrión).`
      );
    }

    const status: Stage5CompatibilityStatus =
      warnings.length > 0 ? 'compatible-with-adapter-warning' : 'compatible';

    return {
      hostMachineId,
      candidateEqModelId,
      status,
      compatible: true,
      isFactoryOriginal: false,
      hasCircuitSlot: true,
      headsPreservedUnchanged: true,
      reasons,
      warnings,
    };
  }
}

export const defaultRomRegistry = new RomRegistry();
