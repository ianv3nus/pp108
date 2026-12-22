import { normalizeMixerBayState, type MixerBaySessionState } from '../machines/modular/MixerBaySession';

export interface MachineSessionExtensionMap {
  mixerBay?: MixerBaySessionState;
  [machineId: string]: unknown;
}

export function normalizeMixerBaySessionState(raw: unknown): MixerBaySessionState {
  return normalizeMixerBayState(raw);
}

export function normalizeMachineSessionExtensions(
  raw: unknown
): MachineSessionExtensionMap | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const out: MachineSessionExtensionMap = {};
  if ('mixerBay' in r && r.mixerBay) {
    out.mixerBay = normalizeMixerBayState(r.mixerBay);
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function getMachineSessionExtension<K extends keyof MachineSessionExtensionMap>(
  extensions: MachineSessionExtensionMap | undefined,
  key: K
): MachineSessionExtensionMap[K] {
  return extensions?.[key];
}

export function setMachineSessionExtension<K extends keyof MachineSessionExtensionMap>(
  extensions: MachineSessionExtensionMap | undefined,
  key: K,
  value: MachineSessionExtensionMap[K]
): MachineSessionExtensionMap {
  const next: MachineSessionExtensionMap = { ...(extensions ?? {}) };
  if (value === undefined) {
    delete next[key];
  } else {
    next[key] = value;
  }
  return next;
}
