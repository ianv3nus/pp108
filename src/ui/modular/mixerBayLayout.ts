import type { MachineId } from '../../machines/Machine';
import type { RegisteredMixerDescriptor } from '../../machines/modular/MixerRegistry';
import type { MixerConnectionProfile } from '../../machines/modular/MixerConnectionProfiles';

export interface CompatibleMixerOption {
  readonly descriptor: RegisteredMixerDescriptor;
  readonly profile: MixerConnectionProfile | null;
  readonly authorized: boolean;
  readonly isPendingIntegration: boolean;
  readonly isFixedSystem: boolean;
  readonly badgeLabel: string;
}

export interface MixerSlotVisualLayout {
  readonly slotIndex: number;
  readonly widthPercent: number;
  readonly minWidthPx: number;
  readonly label: string;
}

export function listCompatibleMixersForRecorder(_recorderId: MachineId): readonly CompatibleMixerOption[] {
  return [];
}

export function resolveMixerSlotVisualLayout(
  _mixerId: string | null,
  _recorderId?: MachineId | null
): MixerSlotVisualLayout | null {
  return null;
}

export function describeMixerConnections(
  _mixerId: string | null,
  _recorderId?: MachineId | null
): readonly string[] {
  return [];
}

export function isFixedSystemRecorder(_recorderId: MachineId): boolean {
  return true;
}
