import type { InsertionPointLocation } from '../../machines/Machine';
import { defaultRomRegistry } from '../../machines/rom/RomRegistry';
import type {
  InitialRomMachineId,
  MachineRomDefinition,
  RomCommonEffectsManifest,
} from '../../machines/rom/RomTypes';
import type {
  ProcessorRackSlotConfig,
  UniversalRoutingGraphConfig,
} from '../../routing/UniversalRoutingTypes';
import {
  DspProcessorRegistry,
  type ProcessorPluginDefinition,
  universalProcessorRegistry,
} from './ProcessorRegistry';

/**
 * Versión actual de la API del motor de efectos de C.A.S.E.
 * Utilizada para validar paquetes instalables de Nivel 3.
 */
export const CASE_EFFECT_ENGINE_API_VERSION = '1.0.0';

export type EffectArchitectureLevel = 1 | 2 | 3;

/* -------------------------------------------------------------------------- */
/* NIVEL 1 — EFECTOS COMUNES DE LA ROM (BASE EXTENSIBLE)                      */
/* -------------------------------------------------------------------------- */

export interface ExtendedRomCommonEffectsView {
  readonly machineId: InitialRomMachineId;
  readonly romId: MachineRomDefinition['romId'];
  readonly level: 1;
  readonly extensible: true;
  readonly fixedFinalCount: false;
  readonly baselineEffectTypes: readonly string[];
  readonly extendedEffectTypes: readonly string[];
}

export function getRomCommonEffectsPolicy(
  machineId: InitialRomMachineId
): RomCommonEffectsManifest {
  return defaultRomRegistry.getRom(machineId).commonEffects;
}

export function isRomCommonEffectBaseline(
  machineId: InitialRomMachineId,
  effectType: string
): boolean {
  return getRomCommonEffectsPolicy(machineId).baselineEffectTypes.includes(effectType);
}

/**
 * Demuestra extensibilidad explícita del Nivel 1 sin mutar la ROM congelada
 * ni confundir efectos comunes con PRE/EQ originales o Etapa 5.
 */
export function createExtendedCommonEffectsView(
  machineId: InitialRomMachineId,
  additionalCommonEffectTypes: readonly string[]
): ExtendedRomCommonEffectsView {
  const rom = defaultRomRegistry.getRom(machineId);
  const merged = Array.from(
    new Set([...rom.commonEffects.baselineEffectTypes, ...additionalCommonEffectTypes])
  );
  return {
    machineId,
    romId: rom.romId,
    level: 1,
    extensible: rom.commonEffects.extensible,
    fixedFinalCount: rom.commonEffects.fixedFinalCount,
    baselineEffectTypes: rom.commonEffects.baselineEffectTypes,
    extendedEffectTypes: merged,
  };
}

/* -------------------------------------------------------------------------- */
/* NIVEL 2 — EFECTOS MULTI-INSTANCIA                                          */
/* -------------------------------------------------------------------------- */

export interface MultiInstanceSlotUsage {
  readonly slotId: string;
  readonly label: string;
  readonly bypassed: boolean;
  readonly paramsDigest: string;
}

export interface MultiInstanceEffectGroup {
  readonly processorType: string;
  readonly instanceCount: number;
  readonly activeCount: number;
  readonly hasIndependentParameters: boolean;
  readonly slots: readonly MultiInstanceSlotUsage[];
}

/**
 * Inspecciona la presencia simultánea e independiente de múltiples instancias
 * de un mismo efecto a través de canales, inserts, envíos/retornos y master.
 * No impone límites artificiales por tipo de efecto.
 */
export function inspectRoutingMultiInstanceUsage(
  config: UniversalRoutingGraphConfig
): readonly MultiInstanceEffectGroup[] {
  const grouped = new Map<string, MultiInstanceSlotUsage[]>();

  for (let i = 0; i < config.processorSlots.length; i++) {
    const slot = config.processorSlots[i];
    if (slot.processorType === 'bypass') continue;
    const list = grouped.get(slot.processorType) ?? [];
    const sortedKeys = Object.keys(slot.params).sort();
    const digestEntries: string[] = new Array(sortedKeys.length);
    for (let k = 0; k < sortedKeys.length; k++) {
      const key = sortedKeys[k];
      digestEntries[k] = `${key}:${slot.params[key]}`;
    }
    list.push({
      slotId: slot.id,
      label: slot.label,
      bypassed: slot.bypassed,
      paramsDigest: digestEntries.join('|'),
    });
    grouped.set(slot.processorType, list);
  }

  const results: MultiInstanceEffectGroup[] = [];
  grouped.forEach((slots, processorType) => {
    const distinctDigests = new Set(slots.map((s) => s.paramsDigest));
    let activeCount = 0;
    for (let i = 0; i < slots.length; i++) {
      if (!slots[i].bypassed) activeCount++;
    }
    results.push({
      processorType,
      instanceCount: slots.length,
      activeCount,
      hasIndependentParameters: slots.length <= 1 || distinctDigests.size >= 1,
      slots,
    });
  });

  return results;
}

/* -------------------------------------------------------------------------- */
/* NIVEL 3 — ECOSISTEMA DE EFECTOS ADICIONALES INSTALABLES                    */
/* -------------------------------------------------------------------------- */

export interface InstallableEffectDependency {
  readonly packageId: string;
  readonly minVersion: string;
}

export interface InstallableEffectCompatibilitySpec {
  readonly channelFormats: readonly ('mono' | 'stereo')[];
  readonly allowedLocations?: readonly InsertionPointLocation[];
  readonly requiresAuxBus?: boolean;
  readonly minSampleRate?: number;
  readonly maxSampleRate?: number;
}

/**
 * Contrato formal de un paquete instalable de Nivel 3 en C.A.S.E.
 * Completamente desacoplado de las ROMs y del núcleo base de C.A.S.E.
 */
export interface InstallableEffectPackage {
  readonly level: 3;
  readonly packageId: string;
  readonly effectType: string;
  readonly name: string;
  readonly version: string;
  readonly author: string;
  readonly description: string;
  readonly minEngineApiVersion: string;
  readonly dependencies: readonly InstallableEffectDependency[];
  readonly conflictsWith: readonly string[];
  readonly compatibilityRequirements: InstallableEffectCompatibilitySpec;
  readonly plugin: ProcessorPluginDefinition;
}

export interface InstalledEffectRecord {
  readonly pkg: InstallableEffectPackage;
  readonly installedAtIso: string;
}

export interface EffectPackageInstallResult {
  readonly ok: boolean;
  readonly packageId: string;
  readonly effectType: string;
  readonly version: string;
  readonly errors: readonly string[];
}

export interface EffectPackageUninstallResult {
  readonly ok: boolean;
  readonly packageId: string;
  readonly effectType: string;
  readonly removedDependents: readonly string[];
  readonly errors: readonly string[];
}

export type SessionSlotResolutionStatus = 'active' | 'bypass' | 'uninstalled-missing';

export interface SessionSlotResolutionEntry {
  readonly slotId: string;
  readonly label: string;
  readonly processorType: string;
  readonly status: SessionSlotResolutionStatus;
  readonly fallbackMode: 'bypass' | 'none';
  readonly bypassedInSession: boolean;
  readonly preservedParams: Readonly<Record<string, number>>;
  readonly missingPackageReason?: string;
}

export interface SessionEffectResolutionReport {
  readonly hasUnresolvedEffects: boolean;
  readonly activeCount: number;
  readonly unresolvedCount: number;
  readonly entries: readonly SessionSlotResolutionEntry[];
  readonly unresolvedSlots: readonly SessionSlotResolutionEntry[];
}

const SEMVER_REGEX = /^(\d+)\.(\d+)\.(\d+)$/;

export function parseSemver(version: string): [number, number, number] | null {
  const match = SEMVER_REGEX.exec(version.trim());
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) {
    throw new Error(`Invalid semantic version comparison: "${a}" vs "${b}".`);
  }
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) {
      return pa[i] - pb[i];
    }
  }
  return 0;
}

/**
 * Gestor del ecosistema de efectos adicionales instalables (Nivel 3).
 *
 * Reglas de arquitectura:
 * - No modifica las ROMs de máquinas ni forma parte de su identidad.
 * - Valida versión semántica, compatibilidad con API de motor, dependencias y conflictos.
 * - Permite instalar y desinstalar en tiempo de ejecución sin alterar el núcleo base.
 * - Mantiene comportamiento seguro y no destructivo cuando una sesión referencia
 *   un efecto desinstalado (conserva processorType y params en sesión, reproduce bypass).
 */
export class InstallableEffectRegistry {
  private readonly installedByPackageId = new Map<string, InstalledEffectRecord>();
  private readonly packageIdByEffectType = new Map<string, string>();
  private readonly knownMissingMetadata = new Map<string, { packageId: string; name: string }>();

  constructor(private readonly engineApiVersion = CASE_EFFECT_ENGINE_API_VERSION) {}

  public getEngineApiVersion(): string {
    return this.engineApiVersion;
  }

  public isInstalled(packageId: string): boolean {
    return this.installedByPackageId.has(packageId);
  }

  public isEffectTypeInstalled(effectType: string): boolean {
    return this.packageIdByEffectType.has(effectType);
  }

  public getInstalledPackage(packageId: string): InstalledEffectRecord | undefined {
    return this.installedByPackageId.get(packageId);
  }

  public getPackageByEffectType(effectType: string): InstallableEffectPackage | undefined {
    const pkgId = this.packageIdByEffectType.get(effectType);
    if (!pkgId) return undefined;
    return this.installedByPackageId.get(pkgId)?.pkg;
  }

  public listInstalledPackages(): readonly InstalledEffectRecord[] {
    return Array.from(this.installedByPackageId.values());
  }

  public validatePackageForInstall(
    pkg: InstallableEffectPackage,
    targetRegistry: DspProcessorRegistry = universalProcessorRegistry
  ): readonly string[] {
    const errors: string[] = [];

    if (pkg.level !== 3) {
      errors.push(`Solo los paquetes de Nivel 3 son instalables; recibido nivel ${String(pkg.level)}.`);
    }
    if (!pkg.packageId || pkg.packageId.trim().length === 0) {
      errors.push('packageId obligatorio.');
    }
    if (!pkg.effectType || pkg.effectType.trim().length === 0) {
      errors.push('effectType obligatorio.');
    }
    if (pkg.effectType === 'bypass' || pkg.effectType.startsWith('preamp:') || pkg.effectType.startsWith('eq:')) {
      errors.push(`effectType "${pkg.effectType}" está reservado para el núcleo o componentes originales de ROM.`);
    }
    if (pkg.plugin?.descriptor?.type !== pkg.effectType) {
      errors.push(
        `Inconsistencia en descriptor del plugin: descriptor.type="${pkg.plugin?.descriptor?.type}" != effectType="${pkg.effectType}".`
      );
    }
    if (!parseSemver(pkg.version)) {
      errors.push(`Versión inválida "${pkg.version}": se requiere formato semántico X.Y.Z.`);
    }
    if (!parseSemver(pkg.minEngineApiVersion)) {
      errors.push(
        `minEngineApiVersion inválido "${pkg.minEngineApiVersion}": se requiere formato semántico X.Y.Z.`
      );
    } else if (compareSemver(this.engineApiVersion, pkg.minEngineApiVersion) < 0) {
      errors.push(
        `El paquete "${pkg.packageId}" requiere API de motor >= ${pkg.minEngineApiVersion} (actual: ${this.engineApiVersion}).`
      );
    }
    if (!pkg.compatibilityRequirements.channelFormats.length) {
      errors.push('compatibilityRequirements.channelFormats debe declarar al menos mono o stereo.');
    }

    const existingSameEffectPkgId = this.packageIdByEffectType.get(pkg.effectType);
    if (existingSameEffectPkgId && existingSameEffectPkgId !== pkg.packageId) {
      errors.push(
        `El effectType "${pkg.effectType}" ya pertenece al paquete instalado "${existingSameEffectPkgId}".`
      );
    } else if (!existingSameEffectPkgId && targetRegistry.has(pkg.effectType)) {
      errors.push(
        `El effectType "${pkg.effectType}" colisiona con un procesador ya registrado en el motor.`
      );
    }

    for (let i = 0; i < pkg.dependencies.length; i++) {
      const dep = pkg.dependencies[i];
      if (!parseSemver(dep.minVersion)) {
        errors.push(`Dependencia "${dep.packageId}" tiene versión mínima inválida "${dep.minVersion}".`);
        continue;
      }
      const installedDep = this.installedByPackageId.get(dep.packageId);
      if (!installedDep) {
        errors.push(`Falta dependencia requerida "${dep.packageId}" (>= ${dep.minVersion}).`);
      } else if (compareSemver(installedDep.pkg.version, dep.minVersion) < 0) {
        errors.push(
          `Dependencia "${dep.packageId}" versión ${installedDep.pkg.version} no satisface >= ${dep.minVersion}.`
        );
      }
    }

    for (let i = 0; i < pkg.conflictsWith.length; i++) {
      const conflictId = pkg.conflictsWith[i];
      if (this.installedByPackageId.has(conflictId) || this.packageIdByEffectType.has(conflictId)) {
        errors.push(`Conflicto declarado con paquete o efecto instalado "${conflictId}".`);
      }
    }

    this.installedByPackageId.forEach((record, installedId) => {
      if (installedId === pkg.packageId) return;
      if (
        record.pkg.conflictsWith.includes(pkg.packageId) ||
        record.pkg.conflictsWith.includes(pkg.effectType)
      ) {
        errors.push(
          `El paquete ya instalado "${installedId}" declara conflicto con "${pkg.packageId}" / "${pkg.effectType}".`
        );
      }
    });

    return errors;
  }

  public install(
    pkg: InstallableEffectPackage,
    targetRegistry: DspProcessorRegistry = universalProcessorRegistry
  ): EffectPackageInstallResult {
    const errors = this.validatePackageForInstall(pkg, targetRegistry);
    if (errors.length > 0) {
      return {
        ok: false,
        packageId: pkg.packageId,
        effectType: pkg.effectType,
        version: pkg.version,
        errors,
      };
    }

    targetRegistry.register(pkg.plugin, false);
    this.installedByPackageId.set(pkg.packageId, {
      pkg,
      installedAtIso: new Date().toISOString(),
    });
    this.packageIdByEffectType.set(pkg.effectType, pkg.packageId);
    this.knownMissingMetadata.delete(pkg.effectType);

    return {
      ok: true,
      packageId: pkg.packageId,
      effectType: pkg.effectType,
      version: pkg.version,
      errors: [],
    };
  }

  public uninstall(
    packageId: string,
    options?: {
      targetRegistry?: DspProcessorRegistry;
      cascade?: boolean;
    }
  ): EffectPackageUninstallResult {
    const targetRegistry = options?.targetRegistry ?? universalProcessorRegistry;
    const record = this.installedByPackageId.get(packageId);
    if (!record) {
      return {
        ok: false,
        packageId,
        effectType: '',
        removedDependents: [],
        errors: [`El paquete instalable "${packageId}" no está instalado.`],
      };
    }

    const dependents: string[] = [];
    this.installedByPackageId.forEach((other, otherId) => {
      if (otherId === packageId) return;
      if (other.pkg.dependencies.some((d) => d.packageId === packageId)) {
        dependents.push(otherId);
      }
    });

    if (dependents.length > 0 && !options?.cascade) {
      return {
        ok: false,
        packageId,
        effectType: record.pkg.effectType,
        removedDependents: [],
        errors: [
          `No se puede desinstalar "${packageId}" porque es requerido por: ${dependents.join(', ')}.`,
        ],
      };
    }

    const removedDependents: string[] = [];
    if (options?.cascade) {
      for (let i = 0; i < dependents.length; i++) {
        const depRes = this.uninstall(dependents[i], {
          targetRegistry,
          cascade: true,
        });
        if (depRes.ok) {
          removedDependents.push(dependents[i], ...depRes.removedDependents);
        }
      }
    }

    targetRegistry.unregister(record.pkg.effectType);
    this.installedByPackageId.delete(packageId);
    this.packageIdByEffectType.delete(record.pkg.effectType);
    this.knownMissingMetadata.set(record.pkg.effectType, {
      packageId: record.pkg.packageId,
      name: record.pkg.name,
    });

    return {
      ok: true,
      packageId,
      effectType: record.pkg.effectType,
      removedDependents,
      errors: [],
    };
  }

  /**
   * Resuelve de forma NO destructiva todos los slots de efecto de una configuración
   * de enrutamiento/sesión. Si un efecto de Nivel 3 fue desinstalado:
   * - conserva intactos processorType y params en el slot original,
   * - informa estado 'uninstalled-missing' con fallback seguro a 'bypass',
   * - se recupera automáticamente cuando el paquete vuelve a instalarse.
   */
  public resolveSessionEffectSlots(
    config: Pick<UniversalRoutingGraphConfig, 'processorSlots'>,
    registry: DspProcessorRegistry = universalProcessorRegistry
  ): SessionEffectResolutionReport {
    const entries: SessionSlotResolutionEntry[] = [];
    const unresolvedSlots: SessionSlotResolutionEntry[] = [];
    let activeCount = 0;

    for (let i = 0; i < config.processorSlots.length; i++) {
      const slot: ProcessorRackSlotConfig = config.processorSlots[i];
      const preservedParams = { ...slot.params };

      if (slot.processorType === 'bypass') {
        entries.push({
          slotId: slot.id,
          label: slot.label,
          processorType: slot.processorType,
          status: 'bypass',
          fallbackMode: 'none',
          bypassedInSession: slot.bypassed,
          preservedParams,
        });
        continue;
      }

      if (registry.has(slot.processorType)) {
        if (!slot.bypassed) {
          activeCount++;
        }
        entries.push({
          slotId: slot.id,
          label: slot.label,
          processorType: slot.processorType,
          status: slot.bypassed ? 'bypass' : 'active',
          fallbackMode: 'none',
          bypassedInSession: slot.bypassed,
          preservedParams,
        });
        continue;
      }

      const previouslyKnown = this.knownMissingMetadata.get(slot.processorType);
      const entry: SessionSlotResolutionEntry = {
        slotId: slot.id,
        label: slot.label,
        processorType: slot.processorType,
        status: 'uninstalled-missing',
        fallbackMode: 'bypass',
        bypassedInSession: slot.bypassed,
        preservedParams,
        missingPackageReason: previouslyKnown
          ? `El efecto instalable "${previouslyKnown.name}" (${previouslyKnown.packageId}) fue desinstalado; se conserva la ranura y sus parámetros en modo seguro bypass.`
          : `El efecto "${slot.processorType}" no está instalado actualmente en el registro; se conserva la ranura y sus parámetros en modo seguro bypass.`,
      };
      entries.push(entry);
      unresolvedSlots.push(entry);
    }

    return {
      hasUnresolvedEffects: unresolvedSlots.length > 0,
      activeCount,
      unresolvedCount: unresolvedSlots.length,
      entries,
      unresolvedSlots,
    };
  }
}

export type EffectEcosystemManager = InstallableEffectRegistry;
export const defaultInstallableEffectRegistry = new InstallableEffectRegistry();
