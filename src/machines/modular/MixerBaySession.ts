import type { MachineId } from '../Machine';
import type { RegisteredMixerId } from './MixerRegistry';

export type MixerBayResolutionStatus =
  | 'resolved'
  | 'detached'
  | 'unresolved-mixer'
  | 'none-attached'
  | 'unauthorized-mixer'
  | 'missing-profile';

export interface MixerBaySessionState {
  readonly schemaVersion: 1;
  activeRecorderId: MachineId;
  activeMixerId: RegisteredMixerId | null;
  activeConnectionProfileId: string | null;
  unresolvedMixerId?: string | null;
  resolutionStatus?: MixerBayResolutionStatus;
  resolutionMessage?: string | null;
}

export type MixerExchangeTransportState =
  | 'STOP'
  | 'PLAY'
  | 'RECORD'
  | 'PAUSE'
  | 'REWIND'
  | 'FAST_FORWARD'
  | 'PUNCH'
  | (string & {});

export interface MixerExchangeGuardContext {
  readonly transportState: MixerExchangeTransportState;
  readonly punchActive?: boolean;
  readonly offlineMixdownActive?: boolean;
  readonly realtimeMixdownActive?: boolean;
  readonly pendingTransition?: boolean;
}

export type MixerExchangeGuardCode =
  | 'ALLOWED'
  | 'BLOCKED_PLAY'
  | 'BLOCKED_RECORD'
  | 'BLOCKED_PUNCH'
  | 'BLOCKED_OFFLINE_MIXDOWN'
  | 'BLOCKED_REALTIME_MIXDOWN'
  | 'BLOCKED_TRANSPORT_ACTIVE';

export interface MixerExchangeGuardResult {
  readonly allowed: boolean;
  readonly code: MixerExchangeGuardCode;
  readonly reason: string;
}

export function evaluateMixerExchangeSafety(
  ctx: MixerExchangeGuardContext
): MixerExchangeGuardResult {
  if (ctx.offlineMixdownActive) {
    return { allowed: false, code: 'BLOCKED_OFFLINE_MIXDOWN', reason: 'Mixdown offline en curso.' };
  }
  if (ctx.realtimeMixdownActive) {
    return { allowed: false, code: 'BLOCKED_REALTIME_MIXDOWN', reason: 'Mixdown en tiempo real en curso.' };
  }
  if (ctx.punchActive) {
    return { allowed: false, code: 'BLOCKED_PUNCH', reason: 'Punch activo.' };
  }
  if (ctx.transportState === 'RECORD') {
    return { allowed: false, code: 'BLOCKED_RECORD', reason: 'Grabación en curso.' };
  }
  if (ctx.transportState === 'PLAY') {
    return { allowed: false, code: 'BLOCKED_PLAY', reason: 'Reproducción en curso.' };
  }
  if (ctx.transportState !== 'STOP') {
    return { allowed: false, code: 'BLOCKED_TRANSPORT_ACTIVE', reason: 'Detenga el transporte primero.' };
  }
  return { allowed: true, code: 'ALLOWED', reason: 'Sin mezcladores externos en la extracción autónoma TEAC 144.' };
}

export function createDefaultMixerBayState(
  activeRecorderId: MachineId = 'teac-144'
): MixerBaySessionState {
  return {
    schemaVersion: 1,
    activeRecorderId,
    activeMixerId: null,
    activeConnectionProfileId: null,
    unresolvedMixerId: null,
    resolutionStatus: 'detached',
    resolutionMessage: null,
  };
}

export function normalizeMixerBayState(raw: unknown): MixerBaySessionState {
  if (raw && typeof raw === 'object') {
    const r = raw as Partial<MixerBaySessionState>;
    return {
      schemaVersion: 1,
      activeRecorderId: typeof r.activeRecorderId === 'string' ? (r.activeRecorderId as MachineId) : 'teac-144',
      activeMixerId: null,
      activeConnectionProfileId: null,
      unresolvedMixerId: null,
      resolutionStatus: 'detached',
      resolutionMessage: null,
    };
  }
  return createDefaultMixerBayState('teac-144');
}

export interface MixerSwitchResult {
  readonly accepted: boolean;
  readonly code:
    | MixerExchangeGuardCode
    | 'INVALID_PROFILE'
    | 'PENDING_INTEGRATION'
    | 'FIXED_SYSTEM_LOCKED';
  readonly reason: string;
  readonly state: MixerBaySessionState;
}

export function selectMixerForRecorder(
  current: MixerBaySessionState,
  _mixerId: RegisteredMixerId | null,
  _guardCtx?: MixerExchangeGuardContext
): MixerSwitchResult {
  return {
    accepted: false,
    code: 'FIXED_SYSTEM_LOCKED',
    reason: 'La extracción autónoma TEAC 144 utiliza únicamente su mezclador integrado.',
    state: {
      ...current,
      activeMixerId: null,
      activeConnectionProfileId: null,
      resolutionStatus: 'detached',
    },
  };
}

export function serializeMixerBayState(state: MixerBaySessionState): string {
  return JSON.stringify(state);
}

export function parseMixerBayState(json: string): MixerBaySessionState {
  try {
    return normalizeMixerBayState(JSON.parse(json));
  } catch {
    return createDefaultMixerBayState('teac-144');
  }
}
