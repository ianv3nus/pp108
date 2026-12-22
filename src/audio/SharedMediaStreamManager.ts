export type SharedMediaStreamOwnerRole =
  | 'audio-engine'
  | 'loopback-tester'
  | 'external';

export type SharedMediaStreamAcquisitionMode =
  | 'shared-engine-stream'
  | 'independent-diagnostic-stream';

export type SharedStreamIncompatibilityReason =
  | 'no-active-stream'
  | 'device-mismatch'
  | 'track-not-live'
  | 'insufficient-channels'
  | 'sample-rate-mismatch'
  | 'constraints-incompatible';

export interface SharedMediaStreamEntry {
  readonly streamId: string;
  readonly stream: MediaStream;
  readonly deviceId: string;
  readonly aliasDeviceIds: ReadonlySet<string>;
  readonly ownerConsumerId: string;
  readonly ownerRole: SharedMediaStreamOwnerRole;
  readonly permitsOwnerClose: boolean;
  readonly ownerActive: boolean;
  readonly channelCount: number;
  readonly sampleRate: number | null;
  readonly trackId: string | null;
  readonly trackLabel: string;
  readonly trackSettings: Readonly<Record<string, unknown>> | null;
  readonly echoCancellationDisabled: boolean | null;
  readonly active: boolean;
  readonly consumers: ReadonlySet<string>;
}

export interface SharedStreamReleaseResult {
  released: boolean;
  streamId: string;
  consumerId: string;
  remainingConsumers: number;
  tracksStopped: boolean;
  reason:
    | 'stopped-no-remaining-consumers'
    | 'kept-alive-other-consumers'
    | 'kept-alive-not-owner'
    | 'kept-alive-owner-disallows-close'
    | 'already-released';
}

export interface SharedStreamLease {
  readonly leaseId: string;
  readonly streamId: string;
  readonly stream: MediaStream;
  readonly deviceId: string;
  readonly ownerConsumerId: string;
  readonly ownerRole: SharedMediaStreamOwnerRole;
  readonly reused: boolean;
  readonly channelCount: number;
  readonly sampleRate: number | null;
  readonly trackId: string | null;
  readonly trackLabel: string;
  readonly getConsumerCount: () => number;
  readonly isReleased: () => boolean;
  readonly release: (options?: { allowCloseIfUnused?: boolean }) => SharedStreamReleaseResult;
}

export type SharedStreamAcquireResult =
  | {
      ok: true;
      lease: SharedStreamLease;
      reason: 'compatible-shared-stream';
    }
  | {
      ok: false;
      reason: SharedStreamIncompatibilityReason;
      detail: string;
    };

interface MutableManagedRecord {
  streamId: string;
  stream: MediaStream;
  deviceId: string;
  aliasDeviceIds: Set<string>;
  ownerConsumerId: string;
  ownerRole: SharedMediaStreamOwnerRole;
  permitsOwnerClose: boolean;
  ownerActive: boolean;
  channelCount: number;
  sampleRate: number | null;
  trackId: string | null;
  trackLabel: string;
  trackSettings: Record<string, unknown> | null;
  echoCancellationDisabled: boolean | null;
  active: boolean;
  consumers: Set<string>;
  cleanupListeners: (() => void) | null;
}

let nextLeaseSeq = 1;

export function isMediaStreamLive(stream: MediaStream | null | undefined): boolean {
  if (!stream) return false;
  const audioTracks = stream.getAudioTracks?.() ?? [];
  if (audioTracks.length > 0) {
    return audioTracks.some((t) => !t.readyState || t.readyState === 'live');
  }
  const allTracks = stream.getTracks?.() ?? [];
  if (allTracks.length > 0) {
    return allTracks.some((t) => !t.readyState || t.readyState === 'live');
  }
  return true;
}

function resolveStreamIdFromObject(stream: MediaStream, fallbackDeviceId: string): string {
  if (typeof stream.id === 'string' && stream.id.trim().length > 0) {
    return stream.id.trim();
  }
  const t = stream.getAudioTracks?.()?.[0];
  if (t && typeof t.id === 'string' && t.id.trim().length > 0) {
    return `${fallbackDeviceId}:${t.id.trim()}`;
  }
  return `${fallbackDeviceId}:stream-${nextLeaseSeq++}`;
}

export class SharedMediaStreamManager {
  private readonly recordsByStreamId = new Map<string, MutableManagedRecord>();
  private readonly releasedLeaseIds = new Set<string>();

  private toPublicEntry(rec: MutableManagedRecord): SharedMediaStreamEntry {
    return {
      streamId: rec.streamId,
      stream: rec.stream,
      deviceId: rec.deviceId,
      aliasDeviceIds: new Set(rec.aliasDeviceIds),
      ownerConsumerId: rec.ownerConsumerId,
      ownerRole: rec.ownerRole,
      permitsOwnerClose: rec.permitsOwnerClose,
      ownerActive: rec.ownerActive,
      channelCount: rec.channelCount,
      sampleRate: rec.sampleRate,
      trackId: rec.trackId,
      trackLabel: rec.trackLabel,
      trackSettings: rec.trackSettings ? { ...rec.trackSettings } : null,
      echoCancellationDisabled: rec.echoCancellationDisabled,
      active: rec.active && isMediaStreamLive(rec.stream),
      consumers: new Set(rec.consumers),
    };
  }

  private createLease(rec: MutableManagedRecord, consumerId: string, reused: boolean): SharedStreamLease {
    const leaseId = `lease-${nextLeaseSeq++}`;
    return {
      leaseId,
      streamId: rec.streamId,
      stream: rec.stream,
      deviceId: rec.deviceId,
      ownerConsumerId: rec.ownerConsumerId,
      ownerRole: rec.ownerRole,
      reused,
      channelCount: rec.channelCount,
      sampleRate: rec.sampleRate,
      trackId: rec.trackId,
      trackLabel: rec.trackLabel,
      getConsumerCount: () => this.getConsumerCount(rec.streamId),
      isReleased: () => this.releasedLeaseIds.has(leaseId) || !rec.consumers.has(consumerId),
      release: (options?: { allowCloseIfUnused?: boolean }) => {
        if (this.releasedLeaseIds.has(leaseId)) {
          return {
            released: false,
            streamId: rec.streamId,
            consumerId,
            remainingConsumers: this.getConsumerCount(rec.streamId),
            tracksStopped: false,
            reason: 'already-released',
          };
        }
        this.releasedLeaseIds.add(leaseId);
        return this.releaseConsumerLease(rec.streamId, consumerId, options);
      },
    };
  }

  private attachDeadTrackListeners(rec: MutableManagedRecord): void {
    if (rec.cleanupListeners) return;
    const cleanups: Array<() => void> = [];
    const tracks = rec.stream.getAudioTracks?.() ?? [];
    for (const track of tracks) {
      if (track && typeof track.addEventListener === 'function') {
        const onEnded = () => {
          if (!isMediaStreamLive(rec.stream)) {
            this.purgeDeadStream(rec.streamId);
          }
        };
        track.addEventListener('ended', onEnded);
        cleanups.push(() => {
          try {
            track.removeEventListener?.('ended', onEnded);
          } catch {
            // ignore
          }
        });
      }
    }
    if (typeof rec.stream.addEventListener === 'function') {
      const onRemoveTrack = () => {
        if (!isMediaStreamLive(rec.stream)) {
          this.purgeDeadStream(rec.streamId);
        }
      };
      rec.stream.addEventListener('removetrack', onRemoveTrack);
      cleanups.push(() => {
        try {
          rec.stream.removeEventListener?.('removetrack', onRemoveTrack);
        } catch {
          // ignore
        }
      });
    }
    rec.cleanupListeners = () => {
      for (const fn of cleanups) {
        fn();
      }
    };
  }

  private purgeDeadStream(streamId: string): void {
    const rec = this.recordsByStreamId.get(streamId);
    if (!rec) return;
    rec.active = false;
    rec.ownerActive = false;
    rec.consumers.clear();
    try {
      rec.cleanupListeners?.();
    } catch {
      // ignore
    }
    rec.cleanupListeners = null;
    this.recordsByStreamId.delete(streamId);
  }

  private stopStreamTracks(rec: MutableManagedRecord): void {
    try {
      rec.cleanupListeners?.();
    } catch {
      // ignore
    }
    rec.cleanupListeners = null;
    const uniqueTracks = new Set<MediaStreamTrack>([
      ...(rec.stream.getAudioTracks?.() ?? []),
      ...(rec.stream.getTracks?.() ?? []),
    ]);
    uniqueTracks.forEach((t) => {
      try {
        t.stop();
      } catch {
        // ignore
      }
    });
    rec.active = false;
    rec.ownerActive = false;
    this.recordsByStreamId.delete(rec.streamId);
  }

  public registerStream(params: {
    stream: MediaStream;
    deviceId: string;
    aliasDeviceIds?: readonly string[];
    ownerConsumerId: string;
    ownerRole: SharedMediaStreamOwnerRole;
    permitsOwnerClose?: boolean;
    channelCount?: number;
    sampleRate?: number | null;
    trackLabel?: string;
    trackSettings?: Record<string, unknown> | null;
  }): SharedStreamLease {
    const streamId = resolveStreamIdFromObject(params.stream, params.deviceId);
    const existing = this.recordsByStreamId.get(streamId);
    const track = params.stream.getAudioTracks?.()?.[0];
    const settings =
      params.trackSettings ??
      (track?.getSettings ? (track.getSettings() as Record<string, unknown>) : null);
    const rawSampleRate =
      typeof params.sampleRate === 'number' && Number.isFinite(params.sampleRate) && params.sampleRate > 0
        ? params.sampleRate
        : typeof settings?.sampleRate === 'number' &&
            Number.isFinite(settings.sampleRate) &&
            settings.sampleRate > 0
          ? settings.sampleRate
          : null;
    const rawChannelCount =
      typeof params.channelCount === 'number' && params.channelCount > 0
        ? Math.floor(params.channelCount)
        : typeof settings?.channelCount === 'number' && settings.channelCount > 0
          ? Math.floor(settings.channelCount)
          : 2;
    const echoDisabled =
      typeof settings?.echoCancellation === 'boolean' ? !settings.echoCancellation : null;

    if (existing && existing.stream === params.stream && existing.active && isMediaStreamLive(existing.stream)) {
      existing.consumers.add(params.ownerConsumerId);
      existing.aliasDeviceIds.add(params.deviceId);
      for (const alias of params.aliasDeviceIds ?? []) {
        if (alias && alias.trim().length > 0) existing.aliasDeviceIds.add(alias.trim());
      }
      if (params.ownerConsumerId === existing.ownerConsumerId) {
        existing.ownerActive = true;
      }
      return this.createLease(existing, params.ownerConsumerId, true);
    }

    if (existing) {
      this.purgeDeadStream(streamId);
    }

    const aliases = new Set<string>([params.deviceId]);
    if (typeof settings?.deviceId === 'string' && settings.deviceId.trim().length > 0) {
      aliases.add(settings.deviceId.trim());
    }
    for (const alias of params.aliasDeviceIds ?? []) {
      if (alias && alias.trim().length > 0) {
        aliases.add(alias.trim());
      }
    }

    const rec: MutableManagedRecord = {
      streamId,
      stream: params.stream,
      deviceId: params.deviceId,
      aliasDeviceIds: aliases,
      ownerConsumerId: params.ownerConsumerId,
      ownerRole: params.ownerRole,
      permitsOwnerClose: params.permitsOwnerClose ?? true,
      ownerActive: true,
      channelCount: rawChannelCount,
      sampleRate: rawSampleRate,
      trackId: track?.id ?? null,
      trackLabel: params.trackLabel ?? track?.label ?? '',
      trackSettings: settings ? { ...settings } : null,
      echoCancellationDisabled: echoDisabled,
      active: isMediaStreamLive(params.stream),
      consumers: new Set([params.ownerConsumerId]),
      cleanupListeners: null,
    };

    this.recordsByStreamId.set(streamId, rec);
    this.attachDeadTrackListeners(rec);
    return this.createLease(rec, params.ownerConsumerId, false);
  }

  public addAliases(streamId: string, aliases: readonly string[]): void {
    const rec = this.recordsByStreamId.get(streamId);
    if (!rec) return;
    for (const alias of aliases) {
      if (alias && alias.trim().length > 0) {
        rec.aliasDeviceIds.add(alias.trim());
      }
    }
  }

  public inspectCompatibility(criteria: {
    deviceId?: string;
    aliasDeviceIds?: readonly string[];
    streamId?: string;
    minChannels?: number;
    requiredSampleRate?: number | null;
    sampleRateToleranceHz?: number;
    ownerRoleFilter?: SharedMediaStreamOwnerRole;
    requireRawCaptureConstraints?: boolean;
  }): {
    compatible: boolean;
    entry: SharedMediaStreamEntry | null;
    reason: SharedStreamIncompatibilityReason | 'compatible-shared-stream';
    detail: string;
  } {
    // Purge dead/ended records first so stale entries are never kept around
    for (const [id, rec] of Array.from(this.recordsByStreamId.entries())) {
      if (!rec.active || !isMediaStreamLive(rec.stream)) {
        this.purgeDeadStream(id);
      }
    }

    const allEntries = Array.from(this.recordsByStreamId.values()).filter((rec) =>
      criteria.ownerRoleFilter ? rec.ownerRole === criteria.ownerRoleFilter : true
    );
    if (allEntries.length === 0) {
      return {
        compatible: false,
        entry: null,
        reason: 'no-active-stream',
        detail: 'No existe ningún MediaStream activo disponible en el administrador compartido.',
      };
    }

    let deviceCandidates: MutableManagedRecord[] = [];
    if (criteria.streamId) {
      deviceCandidates = allEntries.filter((r) => r.streamId === criteria.streamId);
    } else {
      const requestedKeys = new Set<string>();
      if (criteria.deviceId && criteria.deviceId.trim().length > 0) {
        requestedKeys.add(criteria.deviceId.trim());
      }
      for (const alias of criteria.aliasDeviceIds ?? []) {
        if (alias && alias.trim().length > 0) {
          requestedKeys.add(alias.trim());
        }
      }

      if (requestedKeys.size === 0 || (requestedKeys.size === 1 && requestedKeys.has('default'))) {
        deviceCandidates = allEntries.filter(
          (r) =>
            r.deviceId === 'default' ||
            r.aliasDeviceIds.has('default') ||
            allEntries.length === 1
        );
      } else {
        deviceCandidates = allEntries.filter((r) => {
          for (const key of requestedKeys) {
            if (r.deviceId === key || r.aliasDeviceIds.has(key)) return true;
          }
          return false;
        });
      }
    }

    if (deviceCandidates.length === 0) {
      return {
        compatible: false,
        entry: null,
        reason: 'device-mismatch',
        detail: `Ningún MediaStream abierto coincide con el dispositivo solicitado (${criteria.deviceId ?? 'default'}).`,
      };
    }

    const minChannels = Math.max(1, Math.floor(criteria.minChannels ?? 1));
    const toleranceHz = criteria.sampleRateToleranceHz ?? 1;
    let lastRejectReason: SharedStreamIncompatibilityReason = 'no-active-stream';
    let lastRejectDetail = '';

    for (const rec of deviceCandidates) {
      if (!rec.active || !isMediaStreamLive(rec.stream)) {
        this.purgeDeadStream(rec.streamId);
        lastRejectReason = 'track-not-live';
        lastRejectDetail = `El MediaStream ${rec.streamId} ya no tiene pistas en estado 'live'.`;
        continue;
      }
      if (rec.channelCount < minChannels) {
        lastRejectReason = 'insufficient-channels';
        lastRejectDetail = `El MediaStream abierto solo expone ${rec.channelCount} canal(es), pero se requieren al menos ${minChannels}.`;
        continue;
      }
      if (
        typeof criteria.requiredSampleRate === 'number' &&
        Number.isFinite(criteria.requiredSampleRate) &&
        criteria.requiredSampleRate > 0 &&
        rec.sampleRate !== null &&
        Math.abs(rec.sampleRate - criteria.requiredSampleRate) > toleranceHz
      ) {
        lastRejectReason = 'sample-rate-mismatch';
        lastRejectDetail = `La frecuencia del MediaStream (${rec.sampleRate} Hz) difiere de la requerida (${criteria.requiredSampleRate} Hz).`;
        continue;
      }
      if (criteria.requireRawCaptureConstraints && rec.echoCancellationDisabled === false) {
        lastRejectReason = 'constraints-incompatible';
        lastRejectDetail =
          'El MediaStream activo tiene echoCancellation=true y no es apto para medición limpia.';
        continue;
      }
      return {
        compatible: true,
        entry: this.toPublicEntry(rec),
        reason: 'compatible-shared-stream',
        detail: `MediaStream compartido compatible (${rec.streamId}, ${rec.channelCount} ch).`,
      };
    }

    return {
      compatible: false,
      entry: null,
      reason: lastRejectReason,
      detail: lastRejectDetail || 'El MediaStream abierto no cumple los requisitos técnicos.',
    };
  }

  public acquireLease(params: {
    consumerId: string;
    deviceId?: string;
    aliasDeviceIds?: readonly string[];
    streamId?: string;
    minChannels?: number;
    requiredSampleRate?: number | null;
    sampleRateToleranceHz?: number;
    ownerRoleFilter?: SharedMediaStreamOwnerRole;
    requireRawCaptureConstraints?: boolean;
  }): SharedStreamAcquireResult {
    const check = this.inspectCompatibility(params);
    if (!check.compatible || !check.entry) {
      return {
        ok: false,
        reason: check.reason === 'compatible-shared-stream' ? 'no-active-stream' : check.reason,
        detail: check.detail,
      };
    }
    const rec = this.recordsByStreamId.get(check.entry.streamId);
    if (!rec || !rec.active || !isMediaStreamLive(rec.stream)) {
      return {
        ok: false,
        reason: 'track-not-live',
        detail: 'El MediaStream dejó de estar activo antes de asignar la referencia.',
      };
    }
    rec.consumers.add(params.consumerId);
    if (params.consumerId === rec.ownerConsumerId) {
      rec.ownerActive = true;
    }
    return {
      ok: true,
      lease: this.createLease(rec, params.consumerId, true),
      reason: 'compatible-shared-stream',
    };
  }

  public releaseConsumerLease(
    streamId: string,
    consumerId: string,
    options?: { allowCloseIfUnused?: boolean }
  ): SharedStreamReleaseResult {
    const rec = this.recordsByStreamId.get(streamId);
    if (!rec) {
      return {
        released: false,
        streamId,
        consumerId,
        remainingConsumers: 0,
        tracksStopped: false,
        reason: 'already-released',
      };
    }

    const hadConsumer = rec.consumers.delete(consumerId);
    const isOwner = consumerId === rec.ownerConsumerId;
    if (isOwner) {
      rec.ownerActive = false;
    }
    const remaining = rec.consumers.size;

    if (remaining > 0) {
      return {
        released: hadConsumer,
        streamId,
        consumerId,
        remainingConsumers: remaining,
        tracksStopped: false,
        reason: 'kept-alive-other-consumers',
      };
    }

    const allowClose = options?.allowCloseIfUnused ?? true;
    // A non-owner consumer can NEVER stop a stream while owner still claims ownership,
    // and only triggers close once the owner itself has released its ownership hold and permits closing.
    const canClose =
      rec.permitsOwnerClose &&
      allowClose &&
      (isOwner || !rec.ownerActive);

    if (!canClose) {
      return {
        released: hadConsumer,
        streamId,
        consumerId,
        remainingConsumers: 0,
        tracksStopped: false,
        reason: !rec.permitsOwnerClose
          ? 'kept-alive-owner-disallows-close'
          : 'kept-alive-not-owner',
      };
    }

    this.stopStreamTracks(rec);
    return {
      released: hadConsumer,
      streamId,
      consumerId,
      remainingConsumers: 0,
      tracksStopped: true,
      reason: 'stopped-no-remaining-consumers',
    };
  }

  public getConsumerCount(streamId: string): number {
    return this.recordsByStreamId.get(streamId)?.consumers.size ?? 0;
  }

  public getConsumers(streamId: string): string[] {
    return Array.from(this.recordsByStreamId.get(streamId)?.consumers ?? []);
  }

  public hasOtherConsumers(streamId: string, excludingConsumerId: string): boolean {
    const rec = this.recordsByStreamId.get(streamId);
    if (!rec) return false;
    for (const c of rec.consumers) {
      if (c !== excludingConsumerId) return true;
    }
    return false;
  }

  public listManagedStreams(): SharedMediaStreamEntry[] {
    for (const [id, rec] of Array.from(this.recordsByStreamId.entries())) {
      if (!rec.active || !isMediaStreamLive(rec.stream)) {
        this.purgeDeadStream(id);
      }
    }
    return Array.from(this.recordsByStreamId.values()).map((r) => this.toPublicEntry(r));
  }

  public disposeAllOwnedBy(ownerConsumerPrefixOrRole: {
    ownerRole?: SharedMediaStreamOwnerRole;
    consumerPrefix?: string;
    forceCloseAll?: boolean;
  }): { releasedCount: number; stoppedStreamIds: string[]; keptStreamIds: string[] } {
    let releasedCount = 0;
    const stoppedStreamIds: string[] = [];
    const keptStreamIds: string[] = [];

    for (const rec of Array.from(this.recordsByStreamId.values())) {
      if (ownerConsumerPrefixOrRole.ownerRole && rec.ownerRole !== ownerConsumerPrefixOrRole.ownerRole) {
        continue;
      }
      const matchingConsumers = Array.from(rec.consumers).filter((c) =>
        ownerConsumerPrefixOrRole.consumerPrefix
          ? c.startsWith(ownerConsumerPrefixOrRole.consumerPrefix)
          : c === rec.ownerConsumerId
      );
      if (ownerConsumerPrefixOrRole.forceCloseAll) {
        rec.consumers.clear();
        rec.ownerActive = false;
        this.stopStreamTracks(rec);
        stoppedStreamIds.push(rec.streamId);
        releasedCount += Math.max(1, matchingConsumers.length);
        continue;
      }
      for (const cid of matchingConsumers) {
        const res = this.releaseConsumerLease(rec.streamId, cid, { allowCloseIfUnused: true });
        if (res.released) releasedCount += 1;
        if (res.tracksStopped) stoppedStreamIds.push(rec.streamId);
      }
      if (this.recordsByStreamId.has(rec.streamId)) {
        keptStreamIds.push(rec.streamId);
      }
    }

    return { releasedCount, stoppedStreamIds, keptStreamIds };
  }

  public sweepOrphanedStreams(): string[] {
    const cleanedIds: string[] = [];
    for (const rec of Array.from(this.recordsByStreamId.values())) {
      if (!rec.active || !isMediaStreamLive(rec.stream)) {
        this.purgeDeadStream(rec.streamId);
        cleanedIds.push(rec.streamId);
        continue;
      }
      if (rec.consumers.size === 0 && !rec.ownerActive && rec.permitsOwnerClose) {
        this.stopStreamTracks(rec);
        cleanedIds.push(rec.streamId);
      }
    }
    return cleanedIds;
  }
}
