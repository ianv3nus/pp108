import type { MachineId, ParameterCertainty } from '../Machine';
import type { RegisteredMixerId } from './MixerRegistry';

export interface ConnectionLinkDescriptor {
  readonly id: string;
  readonly fromPort: string;
  readonly toPort: string;
  readonly signalType: string;
  readonly channelCount: number;
  readonly certainty: ParameterCertainty;
  readonly notes?: string;
}

export type ConnectionIntegrationStatus =
  | 'authorized-direct'
  | 'authorized-with-adapter'
  | 'documented-pending'
  | 'experimental';

export type ConnectionTargetRole = 'recorder' | 'accessory-patchbay';

export interface MixerConnectionProfile {
  readonly profileId: string;
  readonly mixerId: RegisteredMixerId;
  readonly targetId: MachineId;
  readonly targetRole: ConnectionTargetRole;
  readonly integrationStatus: ConnectionIntegrationStatus;
  readonly displayLabel: string;
  readonly shortLabel: string;
  readonly links: readonly ConnectionLinkDescriptor[];
  readonly notes: string;
}

export const MIXER_CONNECTION_PROFILES: readonly MixerConnectionProfile[] = Object.freeze([]);

export function findConnectionProfile(
  mixerId?: RegisteredMixerId | null,
  targetId?: MachineId | null
): MixerConnectionProfile | undefined {
  if (!mixerId || !targetId) return undefined;
  return MIXER_CONNECTION_PROFILES.find((p) => p.mixerId === mixerId && p.targetId === targetId);
}

export function resolveConnectionProfile(
  mixerId?: RegisteredMixerId | null,
  targetId?: MachineId | null
): MixerConnectionProfile | null {
  return findConnectionProfile(mixerId, targetId) ?? null;
}

export function listAuthorizedProfilesForRecorder(_recorderId: MachineId): readonly MixerConnectionProfile[] {
  return [];
}

export function listDocumentedProfilesForRecorder(_recorderId: MachineId): readonly MixerConnectionProfile[] {
  return [];
}
