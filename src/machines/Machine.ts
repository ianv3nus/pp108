export type ParameterCertainty =
  | 'VERIFIED'
  | 'MEASURED'
  | 'APPROXIMATION'
  | 'PENDING'
  | 'NOT_APPLICABLE';

export interface CalibratedParam<T> {
  readonly value: T;
  readonly certainty: ParameterCertainty;
  readonly source: string;
  readonly note?: string;
}

export function param<T>(
  value: T,
  certainty: ParameterCertainty,
  source: string,
  note?: string
): CalibratedParam<T> {
  return note ? { value, certainty, source, note } : { value, certainty, source, note: undefined };
}

export type MachineId =
  | 'tascam-244'
  | 'tascam-246'
  | 'teac-144'
  | 'fostex-250'
  | 'fostex-x15'
  | 'yamaha-mt44'
  | 'clarion-5500'
  | 'cutec-mr402'
  | (string & {});

export type RecordingMode = 'sync' | 'four-channel';

export type MonitoringMode = 'remix' | 'cue' | 'aux';

export type ChannelInputSelect = 'mic-line' | 'line' | 'line-b' | 'off' | 'tape';
export type ChannelMonitorSource = 'channel' | 'input';

export type ChannelBusAssignGroup = '1-2' | 'off' | '3-4';
export type TrackRecordState = 'safe' | 'record-ready' | 'record';
export type TrackRecordInputSource = 'bus' | 'direct-out';
export type FostexPhonesSource = 'monmix' | 'bus-1' | 'bus-2' | 'bus-3' | 'bus-4' | 'off';
export type FostexMeterMode = 'recorder' | 'mixer';

export function isExternalChannelInput(inputSelect: ChannelInputSelect): boolean {
  return inputSelect === 'mic-line' || inputSelect === 'line' || inputSelect === 'line-b';
}

export type InsertionPointLocation =
  | 'pre-preamp'
  | 'post-preamp'
  | 'pre-eq'
  | 'post-eq'
  | 'pre-fader'
  | 'post-fader'
  | 'pre-record-bus'
  | 'tape-playback'
  | 'mixer-channel'
  | 'aux-bus'
  | 'subgroup-bus'
  | 'fx-return'
  | 'master-bus';

export interface MachineInsertionPointDescriptor {
  readonly id: string;
  readonly location: InsertionPointLocation;
  readonly scope: 'channel' | 'tape-track' | 'machine-bus' | 'auxiliary-bus' | 'subgroup-bus' | 'fx-return' | 'master';
  readonly scopeIndex?: number; // e.g. channel/track 1..N
  readonly label: string;
  readonly signalPositionDescription: string;
  readonly channelFormat: 'mono' | 'stereo';
  /** True when the point is actually implemented in the machine's DSP signal path. */
  readonly availableInSignalPath: boolean;
  /** True if the physical vintage unit actually has hardware jacks here. */
  readonly physicalHardwareJack: boolean;
  /** True when patchable as a virtual external studio rack point without altering historical spec. */
  readonly virtualExternal: boolean;
}

export interface MachineBusDescriptor {
  readonly id: string;
  readonly label: string;
  readonly channelFormat: 'mono' | 'stereo';
  readonly recordAssignableTracks: readonly number[];
  readonly physicalHardwareBus: boolean;
}

export type AuxRoutingAvailability = 'general' | 'internal-closed' | 'none';
export type AuxBusOwnership = 'integrated' | 'external-mixer' | 'none';

export interface SignalArchitectureSpec {
  readonly mixerChannels: number;
  readonly recorderTracks: number;
  readonly playbackChannels: number;
  readonly masterOutputs: number;
  readonly auxSends: number;
  readonly auxReturns: number;
  /** Physical AUX send signal format (distinct from composite virtual bus format). */
  readonly auxSendFormat?: 'mono' | 'stereo';
  /** Composite virtual/internal AUX bus format used by insertion points/routing. */
  readonly auxCompositeBusFormat?: 'mono' | 'stereo';
  /** Declares whether AUX sends are generally routable in C.A.S.E., closed/internal, or absent. */
  readonly auxRoutingAvailability?: AuxRoutingAvailability;
  /** Declares which physical unit owns the AUX/Echo bus in modular recorder/mixer systems. */
  readonly auxBusOwnership?: AuxBusOwnership;
  readonly controlSyncTracks?: number;
  readonly architectureSummary?: string;
}

/**
 * Single source of truth for whether a machine exposes a general AUX send
 * in C.A.S.E.'s routing graph (distinct from documented internal/closed loops).
 */
export function hasAvailableGeneralAuxSend(profile: {
  readonly signalArchitecture?: SignalArchitectureSpec;
  readonly insertionPoints?: readonly MachineInsertionPointDescriptor[];
}): boolean {
  const arch = profile.signalArchitecture;
  if (!arch || arch.auxSends <= 0) return false;
  if (
    arch.auxRoutingAvailability === 'internal-closed' ||
    arch.auxRoutingAvailability === 'none'
  ) {
    return false;
  }
  const auxPoints = (profile.insertionPoints ?? []).filter((p) => p.location === 'aux-bus');
  if (auxPoints.length > 0 && !auxPoints.some((p) => p.availableInSignalPath)) {
    return false;
  }
  return true;
}

/**
 * Returns the physical AUX send format when explicitly declared, falling back
 * to the legacy `auxFormat` field during migration.
 */
export function getAuxSendFormat(
  arch: SignalArchitectureSpec | undefined,
  fallback: 'mono' | 'stereo'
): 'mono' | 'stereo' {
  return arch?.auxSendFormat ?? fallback;
}

export interface MachineCapabilityProfile {
  readonly machineId: MachineId;
  readonly displayName: string;
  readonly releaseYear: number;
  readonly channelCount: number;
  readonly trackCount: number;
  readonly signalArchitecture?: SignalArchitectureSpec;
  readonly supportedCassetteFormats: readonly string[];
  readonly maxSimultaneousRecordings: Readonly<Record<RecordingMode, number>>;
  readonly machineBuses: readonly MachineBusDescriptor[];
  readonly insertionPoints: readonly MachineInsertionPointDescriptor[];
}

export interface Machine {
  readonly capabilities: MachineCapabilityProfile;
  getMaxSimultaneousRecordings(mode: RecordingMode, availablePhysicalInputs: number): number;
}
