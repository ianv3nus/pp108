import type { Machine, MachineCapabilityProfile, MachineId, RecordingMode } from './Machine';
import type { PortastudioHardwareConfig, MachineImplementationStatus } from './MachineHardwareConfig';
import { defaultRomRegistry } from './rom/RomRegistry';
import type { MachineRomDefinition } from './rom/RomTypes';
import { TEAC_144_HARDWARE_CONFIG } from './teac144/Teac144Config';
import { TEAC_144_CAPABILITIES } from './teac144/Teac144Profile';

export const DEFAULT_MACHINE_ID: MachineId = 'teac-144';

export const BUILTIN_MACHINE_IDS: readonly MachineId[] = ['teac-144'] as const;

const BUILTIN_MACHINE_ID_SET = new Set<string>(BUILTIN_MACHINE_IDS);

export const EXPANSION_MACHINE_IDS: readonly MachineId[] = [] as const;

export interface RegisteredMachineEntry {
  readonly machineId: MachineId;
  readonly displayName: string;
  readonly shortName: string;
  readonly releaseYear: number;
  readonly implementationStatus: MachineImplementationStatus;
  readonly capabilities: MachineCapabilityProfile;
  readonly hardwareConfig?: PortastudioHardwareConfig;
  readonly isExpansion?: boolean;
}

export interface ResolvedMachineConfigResult {
  readonly requestedMachineId: string | undefined;
  readonly resolvedMachineId: MachineId;
  readonly usedFallback: boolean;
  readonly fallbackReason?: string;
  readonly hardwareConfig: PortastudioHardwareConfig;
  readonly entry: RegisteredMachineEntry;
  readonly machine: Machine;
}

class ConfiguredPortastudioMachine implements Machine {
  public readonly capabilities: MachineCapabilityProfile;
  public readonly hardwareConfig: PortastudioHardwareConfig;
  constructor(hardwareConfig: PortastudioHardwareConfig) {
    this.hardwareConfig = hardwareConfig;
    this.capabilities = hardwareConfig.capabilities;
  }
  public getMaxSimultaneousRecordings(mode: RecordingMode, availablePhysicalInputs: number): number {
    const machineCap = this.capabilities.maxSimultaneousRecordings[mode] ?? 0;
    return Math.max(0, Math.min(machineCap, Math.floor(availablePhysicalInputs)));
  }
}

const KNOWN_MENU_LABELS: Readonly<Partial<Record<MachineId, string>>> = {
  'teac-144': 'TEAC 144 Portastudio (1979)',
};

export class MachineRegistry {
  private readonly entries = new Map<MachineId, RegisteredMachineEntry>();
  private readonly expansionEntries = new Map<MachineId, RegisteredMachineEntry>();

  constructor() {
    this.entries.set('teac-144', {
      machineId: 'teac-144',
      displayName: TEAC_144_HARDWARE_CONFIG.identity.displayName,
      shortName: TEAC_144_HARDWARE_CONFIG.identity.shortName,
      releaseYear: TEAC_144_HARDWARE_CONFIG.identity.releaseYear,
      implementationStatus: 'full-dsp',
      capabilities: TEAC_144_CAPABILITIES,
      hardwareConfig: TEAC_144_HARDWARE_CONFIG,
    });
  }

  public registerHardwareConfig(hardwareConfig: PortastudioHardwareConfig): void { this.register(hardwareConfig); }
  public register(hardwareConfig: PortastudioHardwareConfig): void {
    const entry: RegisteredMachineEntry = {
      machineId: hardwareConfig.identity.machineId,
      displayName: hardwareConfig.identity.displayName,
      shortName: hardwareConfig.identity.shortName,
      releaseYear: hardwareConfig.identity.releaseYear,
      implementationStatus: hardwareConfig.identity.implementationStatus,
      capabilities: hardwareConfig.capabilities,
      hardwareConfig,
    };
    this.entries.set(entry.machineId, entry);
  }

  public unregister(machineId: MachineId): boolean {
    if (BUILTIN_MACHINE_ID_SET.has(machineId)) {
      return false;
    }
    return this.entries.delete(machineId);
  }

  public getEntry(machineId?: MachineId | null): RegisteredMachineEntry | undefined {
    if (!machineId) return this.entries.get(DEFAULT_MACHINE_ID);
    return this.entries.get(machineId) ?? this.expansionEntries.get(machineId);
  }

  public listAll(): RegisteredMachineEntry[] {
    return Array.from(this.entries.values());
  }

  public listAllWithExpansions(): RegisteredMachineEntry[] {
    return [...this.entries.values(), ...this.expansionEntries.values()];
  }

  public listDspImplemented(): RegisteredMachineEntry[] {
    return this.listAll().filter(
      (e) => e.implementationStatus === 'full-dsp' && e.hardwareConfig !== undefined
    );
  }

  public isExpansionMachine(machineId?: MachineId | null): boolean {
    if (!machineId) return false;
    return this.expansionEntries.has(machineId);
  }

  public isDspImplemented(machineId?: MachineId | null): boolean {
    if (!machineId) return true;
    const entry = this.entries.get(machineId) ?? this.expansionEntries.get(machineId);
    return Boolean(entry && entry.implementationStatus === 'full-dsp' && entry.hardwareConfig);
  }

  public resolveMachineId(machineId?: MachineId | null): MachineId {
    if (!machineId || typeof machineId !== 'string' || machineId.trim().length === 0) {
      return DEFAULT_MACHINE_ID;
    }
    const entry = this.entries.get(machineId) ?? this.expansionEntries.get(machineId);
    if (!entry) return DEFAULT_MACHINE_ID;
    return entry.machineId;
  }

  public resolveHardwareConfig(machineId?: MachineId | null): ResolvedMachineConfigResult {
    const requested =
      typeof machineId === 'string' && machineId.trim().length > 0 ? machineId.trim() : undefined;
    const fallbackEntry = this.entries.get(DEFAULT_MACHINE_ID)!;

    if (!requested) {
      return {
        requestedMachineId: undefined,
        resolvedMachineId: DEFAULT_MACHINE_ID,
        usedFallback: false,
        hardwareConfig: fallbackEntry.hardwareConfig!,
        entry: fallbackEntry,
        machine: new ConfiguredPortastudioMachine(fallbackEntry.hardwareConfig!),
      };
    }

    const entry = this.entries.get(requested as MachineId) ?? this.expansionEntries.get(requested as MachineId);
    if (!entry || entry.implementationStatus !== 'full-dsp' || !entry.hardwareConfig) {
      return {
        requestedMachineId: requested,
        resolvedMachineId: DEFAULT_MACHINE_ID,
        usedFallback: true,
        fallbackReason: `Modelo "${requested}" no disponible en la extracción autónoma TEAC 144.`,
        hardwareConfig: fallbackEntry.hardwareConfig!,
        entry: fallbackEntry,
        machine: new ConfiguredPortastudioMachine(fallbackEntry.hardwareConfig!),
      };
    }

    return {
      requestedMachineId: requested,
      resolvedMachineId: entry.machineId,
      usedFallback: false,
      hardwareConfig: entry.hardwareConfig,
      entry,
      machine: new ConfiguredPortastudioMachine(entry.hardwareConfig),
    };
  }
}

export const defaultMachineRegistry = new MachineRegistry();

export function registerMachineHardwareConfig(hardwareConfig: PortastudioHardwareConfig): void {
  defaultMachineRegistry.register(hardwareConfig);
}

export function unregisterMachine(machineId: MachineId): boolean {
  return defaultMachineRegistry.unregister(machineId);
}

export function resolveMachineHardwareConfig(
  machineId?: MachineId | null
): ResolvedMachineConfigResult {
  return defaultMachineRegistry.resolveHardwareConfig(machineId);
}

export function resolveMachineCapabilities(machineId?: MachineId | null): MachineCapabilityProfile {
  const entry = defaultMachineRegistry.getEntry(machineId);
  return entry ? entry.capabilities : TEAC_144_CAPABILITIES;
}

export function listRegisteredMachines(): RegisteredMachineEntry[] {
  return defaultMachineRegistry.listAll();
}

export function listRegisteredMachinesWithExpansions(): RegisteredMachineEntry[] {
  return defaultMachineRegistry.listAllWithExpansions();
}

export function isMachineDspImplemented(machineId?: MachineId | null): boolean {
  return defaultMachineRegistry.isDspImplemented(machineId);
}

export function formatChronologicalMachineMenuLabel(entry: RegisteredMachineEntry): string {
  const known = KNOWN_MENU_LABELS[entry.machineId];
  if (known) return known;
  const yearLabel = entry.releaseYear > 0 ? String(entry.releaseYear) : '—';
  const shortName = entry.shortName?.trim();
  const rawDisplay = entry.displayName?.trim();
  return `${shortName || rawDisplay || entry.machineId} (${yearLabel})`;
}

export function isExpansionMachine(machineId?: MachineId | null): boolean {
  return defaultMachineRegistry.isExpansionMachine(machineId);
}

export function getMachineRom(machineId?: MachineId | null): MachineRomDefinition {
  const resolved = defaultMachineRegistry.resolveMachineId(machineId);
  return defaultRomRegistry.getRom(resolved) ?? defaultRomRegistry.getRom(DEFAULT_MACHINE_ID);
}
