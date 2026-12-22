import type { MachineId, ParameterCertainty } from '../Machine';

export type RegisteredMixerId = string;

export interface RegisteredMixerDescriptor {
  readonly mixerId: RegisteredMixerId;
  readonly displayName: string;
  readonly shortName: string;
  readonly manufacturer: string;
  readonly releaseYear: number;
  readonly inputChannelCount: number;
  readonly groupBusCount: number;
  readonly stereoMainBusCount: number;
  readonly tapeReturnCount: number;
  readonly tapeLineOutCount: number;
  readonly auxSendCount: number;
  readonly auxReturnCount: number;
  readonly documentedInsertCount: number;
  readonly insertCertainty: ParameterCertainty;
  readonly preampSummary: string;
  readonly eqSummary: string;
  readonly builtInEffectsSummary: string;
  readonly compatibleRecorderIds: readonly MachineId[];
  readonly documentedRecorderIds?: readonly MachineId[];
  readonly complementaryAccessoryIds?: readonly MachineId[];
  readonly architectureSummary: string;
}

export const REGISTERED_MIXERS: Readonly<Record<string, RegisteredMixerDescriptor>> = Object.freeze({});

export function listRegisteredMixers(): readonly RegisteredMixerDescriptor[] {
  return [];
}

export function getRegisteredMixer(mixerId: RegisteredMixerId): RegisteredMixerDescriptor | undefined {
  return REGISTERED_MIXERS[mixerId];
}

export function isRegisteredMixerId(value: unknown): value is RegisteredMixerId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(REGISTERED_MIXERS, value);
}

export function isMixerAuthorizedForRecorder(
  mixerId: RegisteredMixerId,
  recorderId: MachineId
): boolean {
  const mixer = REGISTERED_MIXERS[mixerId];
  return mixer ? mixer.compatibleRecorderIds.includes(recorderId) : false;
}
