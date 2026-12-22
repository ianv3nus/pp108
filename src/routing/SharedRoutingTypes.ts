import type { ChannelMixerState } from '../session/Session';

export interface TrackRecordSource {
  trackIndex: 0 | 1 | 2 | 3; // physical tape track 1..4
  sourceType: 'bus-l' | 'bus-r' | 'direct';
  contributingChannels: number[]; // channel indices 0..3
}

export interface RoutingValidationResult {
  valid: boolean;
  error?: string;
  assignments: TrackRecordSource[];
  armedTrackIndices: Array<0 | 1 | 2 | 3>;
}

export function canAssignChannelToBus(
  channels: readonly ChannelMixerState[],
  channelIndex: number,
  bus: 'L' | 'R',
  targetTrack: 'off' | 1 | 2 | 3 | 4
): { allowed: boolean; reason?: string } {
  if (targetTrack === 'off') return { allowed: true };

  if (bus === 'L' && targetTrack !== 1 && targetTrack !== 3) {
    return { allowed: false, reason: 'BUS L solo puede asignarse a Pista 1 o Pista 3.' };
  }
  if (bus === 'R' && targetTrack !== 2 && targetTrack !== 4) {
    return { allowed: false, reason: 'BUS R solo puede asignarse a Pista 2 o Pista 4.' };
  }

  for (let i = 0; i < 4; i++) {
    if (i === channelIndex) continue;
    const other = channels[i];
    if (other.inputSelect === 'off' || other.recArmed === false) continue;
    if (bus === 'L' && other.busLAssign !== 'off' && other.busLAssign !== targetTrack) {
      return {
        allowed: false,
        reason: `Conflicto en BUS L: el Canal ${i + 1} ya asignó BUS L a Pista ${other.busLAssign}.`,
      };
    }
    if (bus === 'R' && other.busRAssign !== 'off' && other.busRAssign !== targetTrack) {
      return {
        allowed: false,
        reason: `Conflicto en BUS R: el Canal ${i + 1} ya asignó BUS R a Pista ${other.busRAssign}.`,
      };
    }
  }

  return { allowed: true };
}
