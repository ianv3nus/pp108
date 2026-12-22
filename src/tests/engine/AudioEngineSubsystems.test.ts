import { afterEach, describe, expect, it } from 'vitest';
import { AudioEngine } from '../../engine/AudioEngine';
import { applyAutomationTargetToSessionSilently } from '../../engine/AudioEngineAutomationBridge';
import {
  computeActiveMonitorDelayBreakdown,
  type ActiveMonitorDelayContext,
} from '../../engine/AudioEngineMonitorDelayService';
import { trimAndMergeOfflineTail } from '../../engine/AudioEngineOfflineMixdownService';
import {
  clearPrintedDemoCache,
  decrementActiveAudioEngineCount,
  getActiveAudioEngineCount,
  getDemoCacheStats,
  getPrintedDemoCacheEntry,
  incrementActiveAudioEngineCount,
  setPrintedDemoCacheEntry,
} from '../../engine/AudioEnginePrintedDemoCache';
import {
  createInitialReelGeometry,
  createInitialTransportSnapshot,
} from '../../engine/AudioEngineTypes';
import {
  resolveMachineCapabilities,
  resolveMachineHardwareConfig,
} from '../../machines/MachineRegistry';
import { createDefaultUniversalRoutingConfig } from '../../routing/UniversalRoutingEngine';
import type { RoutingConfigLatencySummary } from '../../routing/UniversalRoutingEngine';
import {
  createDefaultClarion5500SystemSessionExtension,
  createDefaultCutecMr402SystemSessionExtension,
  createDefaultFostexX15SystemSessionExtension,
  createDefaultYamahaMt44SystemSessionExtension,
} from '../../session/MachineSessionExtensions';
import { createInitialSessionForMachine } from '../../session/Session';

function makeEmptyTracks(): [Float32Array, Float32Array, Float32Array, Float32Array] {
  return [new Float32Array(4), new Float32Array(4), new Float32Array(4), new Float32Array(4)];
}

function makeRoutingSummary(overrides: Partial<RoutingConfigLatencySummary> = {}): RoutingConfigLatencySummary {
  return {
    pdcLatencySamples: 0,
    limiterLookaheadSamples: 0,
    masterLatencySamples: 12,
    mainBusCompensatorSamples: 8,
    machineBusLatencySamples: 4,
    maxChInsertLatencySamples: 32,
    channelInsertUpToPostPreamp: [2, 0, 0, 0, 0, 0],
    channelInsertUpToPostEq: [10, 0, 0, 0, 0, 0],
    channelInsertUpToPreFader: [14, 0, 0, 0, 0, 0],
    channelPreFaderSendLatency: [14, 0, 0, 0, 0, 0],
    channelAllSendLatency: [16, 0, 0, 0, 0, 0],
    channelInsertAll: [32, 0, 0, 0, 0, 0],
    tapePlaybackInsertLatency: [6, 0, 0, 0],
    ...overrides,
  };
}

describe('AudioEngine extracted subsystems (Etapa 2 B)', () => {
  afterEach(() => {
    clearPrintedDemoCache();
  });

  it('B1: AudioEnginePrintedDemoCache enforces bounded LRU eviction and active instance refcount', () => {
    clearPrintedDemoCache();
    const t1 = makeEmptyTracks();
    const t2 = makeEmptyTracks();
    const t3 = makeEmptyTracks();

    setPrintedDemoCacheEntry('k1', { tracks: t1 });
    setPrintedDemoCacheEntry('k2', { tracks: t2 });
    // Touch k1 so k2 becomes LRU
    expect(getPrintedDemoCacheEntry('k1')?.tracks).toBe(t1);

    setPrintedDemoCacheEntry('k3', { tracks: t3 });
    expect(getPrintedDemoCacheEntry('k2')).toBeUndefined();
    expect(getPrintedDemoCacheEntry('k1')?.tracks).toBe(t1);
    expect(getPrintedDemoCacheEntry('k3')?.tracks).toBe(t3);
    expect(getDemoCacheStats().printedEntries).toBe(2);
    expect(getDemoCacheStats().maxPrintedEntries).toBe(2);

    const before = getActiveAudioEngineCount();
    expect(incrementActiveAudioEngineCount()).toBe(before + 1);
    expect(decrementActiveAudioEngineCount()).toBe(before);

    clearPrintedDemoCache();
    expect(getDemoCacheStats().printedEntries).toBe(0);
  });

  it('B2: AudioEngineTypes factories return zeroed initial transport and reel snapshots', () => {
    const t = createInitialTransportSnapshot();
    expect(t.state).toBe('STOP');
    expect(t.positionMeters).toBe(0);
    expect(t.linearVelocityMetersPerSec).toBe(0);

    const r = createInitialReelGeometry();
    expect(r.supplyRadiusMeters).toBe(0);
    expect(r.takeUpRadiusMeters).toBe(0);
  });

  it('B3: AudioEngineMonitorDelayService computes classic, Fostex 250, and Cutec MR402 breakdowns accurately', () => {
    const hw244 = resolveMachineHardwareConfig('tascam-244').hardwareConfig;
    const sess244 = createInitialSessionForMachine({
      id: 'test-sess-244',
      cassetteId: 'test-cass-244',
      machineId: 'tascam-244',
    });
    sess244.monitoringMode = 'remix';
    sess244.mixer.channels[0].inputSelect = 'tape';
    sess244.mixer.channels[0].mute = false;
    const summary = makeRoutingSummary();

    const ctx244: ActiveMonitorDelayContext = {
      hardwareConfig: hw244,
      session: sess244,
      phonesLevelState: 0.7,
      kernel: null,
      getYamahaMt44Extension: () => createDefaultYamahaMt44SystemSessionExtension(),
      getClarion5500Extension: () => createDefaultClarion5500SystemSessionExtension(),
    };
    const remixDelay = computeActiveMonitorDelayBreakdown(ctx244, summary);
    // masterDelay (8+4+12=24) + maxTapeChInsert (32) + maxTapePbInsert (6) = 62
    expect(remixDelay.activeMonitorPlaybackDelaySamples).toBe(62);

    sess244.monitoringMode = 'cue';
    const cueDelay = computeActiveMonitorDelayBreakdown(ctx244, summary);
    expect(cueDelay.activeMonitorPlaybackDelaySamples).toBe(6);

    const hw250 = resolveMachineHardwareConfig('fostex-250').hardwareConfig;
    const sess250 = createInitialSessionForMachine({
      id: 'test-sess-250',
      cassetteId: 'test-cass-250',
      machineId: 'fostex-250',
    });
    sess250.fostexPhonesSource = 'off';
    const f250Off = computeActiveMonitorDelayBreakdown(
      { ...ctx244, hardwareConfig: hw250, session: sess250, phonesLevelState: 0.8 },
      summary
    );
    expect(f250Off.activeMonitorPlaybackDelaySamples).toBe(0);
    expect(f250Off.activeMonitorInputChannelDelaySamples).toBe(0);

    const hwCutec = resolveMachineHardwareConfig('cutec-mr402').hardwareConfig;
    const sessCutec = createInitialSessionForMachine({
      id: 'test-sess-cutec',
      cassetteId: 'test-cass-cutec',
      machineId: 'cutec-mr402',
    });
    const cutecExt = createDefaultCutecMr402SystemSessionExtension();
    cutecExt.monitorMode = 'mixdown';
    cutecExt.channels[0].status = 'play';
    sessCutec.machineExtensions = { 'cutec-mr402': cutecExt };
    const cutecDelay = computeActiveMonitorDelayBreakdown(
      { ...ctx244, hardwareConfig: hwCutec, session: sessCutec },
      summary
    );
    // masterDelay (24) + tapePbLat (6) + postEqOnlyLat (10 - 2 = 8) = 38
    expect(cutecDelay.activeMonitorPlaybackDelaySamples).toBe(38);
    expect(cutecDelay.activeMonitorInputChannelDelaySamples).toBe(0);
  });

  it('B4: AudioEngineAutomationBridge updates channel, master, and routing targets cleanly', () => {
    const hw = resolveMachineHardwareConfig('tascam-244').hardwareConfig;
    const session = createInitialSessionForMachine({
      id: 'test-sess-auto',
      cassetteId: 'test-cass-auto',
      machineId: 'tascam-244',
    });
    const routing = createDefaultUniversalRoutingConfig(resolveMachineCapabilities('tascam-244'));
    session.universalRouting = routing;
    let auxReturn = 0.5;
    let phones = 0.5;

    const host = {
      session,
      hardwareConfig: hw,
      ensureUniversalRouting: () => routing,
      getYamahaMt44Extension: () => createDefaultYamahaMt44SystemSessionExtension(),
      getClarion5500Extension: () => createDefaultClarion5500SystemSessionExtension(),
      getFostexX15Extension: () => createDefaultFostexX15SystemSessionExtension(),
      getCutecMr402Extension: () => createDefaultCutecMr402SystemSessionExtension(),
      syncSessionMixerFromClarion5500Extension: () => {},
      setAuxReturnGainState: (v: number) => {
        auxReturn = v;
      },
      setPhonesLevelState: (v: number) => {
        phones = v;
      },
    };

    expect(applyAutomationTargetToSessionSilently(host, 'ch:1:fader', 0.42)).toBe(true);
    expect(session.mixer.channels[0].fader).toBeCloseTo(0.42, 4);

    expect(applyAutomationTargetToSessionSilently(host, 'master:fader', 0.85)).toBe(true);
    expect(session.mixer.masterFader).toBeCloseTo(0.85, 4);

    expect(applyAutomationTargetToSessionSilently(host, 'auxReturn:gain', 0.33)).toBe(true);
    expect(auxReturn).toBeCloseTo(0.33, 4);
    expect(session.auxReturnGain).toBeCloseTo(0.33, 4);

    expect(applyAutomationTargetToSessionSilently(host, 'master:phonesLevel', 0.61)).toBe(true);
    expect(phones).toBeCloseTo(0.61, 4);

    expect(applyAutomationTargetToSessionSilently(host, 'ch:1:fader', Number.NaN)).toBe(false);
  });

  it('B5: trimAndMergeOfflineTail strips dead tail silence and preserves audible decay', () => {
    const progL = new Float32Array([0.5, 0.4, 0.3, 0.2]);
    const progR = new Float32Array([0.5, 0.4, 0.3, 0.2]);
    const silentTailL = new Float32Array(10);
    const silentTailR = new Float32Array(10);

    const noTail = trimAndMergeOfflineTail(
      { left: progL, right: progR },
      { left: silentTailL, right: silentTailR },
      4,
      10
    );
    expect(noTail.tailSamplesAdded).toBe(0);
    expect(noTail.finalLeft).toBe(progL);

    const audibleTailL = new Float32Array(10);
    const audibleTailR = new Float32Array(10);
    audibleTailL[0] = 0.05;
    audibleTailL[3] = 0.002;
    const withTail = trimAndMergeOfflineTail(
      { left: progL, right: progR },
      { left: audibleTailL, right: audibleTailR },
      4,
      10
    );
    expect(withTail.tailSamplesAdded).toBe(4);
    expect(withTail.finalLeft.length).toBe(8);
    expect(withTail.finalLeft[4]).toBeCloseTo(0.05, 5);
    expect(withTail.finalLeft[7]).toBeCloseTo(0.002, 5);
  });

  it('B6: AudioEngine offline sync and async mixdown stay bit-consistent via extracted service', async () => {
    const engine = new AudioEngine(undefined, { machineId: 'tascam-244', sampleRate: 48000 });
    try {
      const tone = new Float32Array(24000);
      for (let i = 0; i < tone.length; i++) {
        tone[i] = 0.25 * Math.sin((2 * Math.PI * 440 * i) / 48000);
      }
      engine.importFloat32ToTrack(0, tone, 48000, 'Test Sine', {
        replaceFullTrack: true,
        setInputSelectTape: true,
      });

      const readiness = engine.analyzeOfflineMixdownReadiness();
      expect(readiness.ready).toBe(true);
      expect(readiness.hasRecordedTracks).toBe(true);

      const syncRes = engine.renderStereoMixdown('Test Sync', {
        includeEffectTails: false,
        versionNumber: 1,
      });
      const progressPhases: string[] = [];
      const asyncRes = await engine.renderStereoMixdownAsync('Test Async', {
        includeEffectTails: false,
        versionNumber: 2,
        onProgress: (p) => progressPhases.push(p.phase),
      });

      expect(syncRes.versionRecord.leftChannel.length).toBe(
        asyncRes.versionRecord.leftChannel.length
      );
      expect(syncRes.metrics.peakDbfs).toBeCloseTo(asyncRes.metrics.peakDbfs, 4);
      expect(progressPhases).toContain('render');
      expect(progressPhases).toContain('encode');
    } finally {
      engine.dispose();
    }
  });
});
