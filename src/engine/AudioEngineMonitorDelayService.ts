import {
  hasActiveUniversalSourceSendToMaster,
  type RoutingConfigLatencySummary,
  SOURCE_IDX_CH_BASE,
  SOURCE_IDX_TAPE_BASE,
} from '../routing/UniversalRoutingEngine';
import type { PortastudioHardwareConfig } from '../machines/MachineHardwareConfig';
import type { Tascam244DspKernel } from '../dsp/tape/TapeCoreKernel';
import { isExternalChannelInput, type Tascam244Session } from '../session/Session';

export interface MonitorDelayBreakdown {
  readonly activeMonitorPlaybackDelaySamples: number;
  readonly activeMonitorInputChannelDelaySamples: number;
}

export interface ActiveMonitorDelayContext {
  readonly hardwareConfig: PortastudioHardwareConfig;
  readonly session: Tascam244Session;
  readonly phonesLevelState: number;
  readonly kernel: Tascam244DspKernel | null;
  readonly getYamahaMt44Extension: () => any;
  readonly getClarion5500Extension: () => any;
}

export function buildRoutingSummaryFromActiveKernel(
  kernel: Tascam244DspKernel,
  hardwareConfig: PortastudioHardwareConfig
): RoutingConfigLatencySummary {
  const chCount = hardwareConfig.controls.channelCount;
  const trkCount = hardwareConfig.controls.trackCount;
  const re = kernel.routingEngine;
  const lat = kernel.getLatencyBreakdownSamples();
  const chPre: number[] = [];
  const chEq: number[] = [];
  const chPreFader: number[] = [];
  const chPreFaderSendLat: number[] = [];
  const chAllSendLat: number[] = [];
  const chAll: number[] = [];
  let maxCh = 0;
  for (let ch = 1; ch <= chCount; ch++) {
    const pre = re.getChannelInsertLatencySamples(ch, 'post-preamp');
    const eq = re.getChannelInsertLatencySamples(ch, 'post-eq');
    const preFader = re.getChannelInsertLatencySamples(ch, 'pre-fader');
    const preFaderSend = re.getChannelPreFaderSendLatencySamples(ch);
    const allSend = re.getChannelSendToMasterLatencySamples(ch, true);
    const all = re.getChannelInsertLatencySamples(ch, 'all');
    chPre.push(pre);
    chEq.push(eq);
    chPreFader.push(preFader);
    chPreFaderSendLat.push(preFaderSend);
    chAllSendLat.push(allSend);
    chAll.push(all);
    if (all > maxCh) maxCh = all;
  }
  const tapeLat: number[] = [];
  for (let trk = 1; trk <= trkCount; trk++) {
    tapeLat.push(re.getTapePlaybackInsertLatencySamples(trk));
  }
  return {
    pdcLatencySamples: lat.pdcLatencySamples,
    limiterLookaheadSamples: lat.limiterLookaheadSamples,
    masterLatencySamples: lat.masterLatencySamples,
    mainBusCompensatorSamples: re.getMainBusCompensatorSamples(),
    machineBusLatencySamples: re.getMachineBusLatencySamples(),
    maxChInsertLatencySamples: maxCh,
    channelInsertUpToPostPreamp: chPre,
    channelInsertUpToPostEq: chEq,
    channelInsertUpToPreFader: chPreFader,
    channelPreFaderSendLatency: chPreFaderSendLat,
    channelAllSendLatency: chAllSendLat,
    channelInsertAll: chAll,
    tapePlaybackInsertLatency: tapeLat,
  };
}

export function computeYamahaExtensionMonitorDelayBreakdown(
  _ctx: ActiveMonitorDelayContext,
  _yamahaExt: any,
  _routingSummary: RoutingConfigLatencySummary
): MonitorDelayBreakdown {
  return { activeMonitorPlaybackDelaySamples: 0, activeMonitorInputChannelDelaySamples: 0 };
}

export function computeClarionExtensionMonitorDelayBreakdown(
  _ctx: ActiveMonitorDelayContext,
  _clarionExt: any,
  _routingSummary: RoutingConfigLatencySummary,
  _hostPhonesLevelOverride?: number
): MonitorDelayBreakdown {
  return { activeMonitorPlaybackDelaySamples: 0, activeMonitorInputChannelDelaySamples: 0 };
}

export function computeActiveMonitorDelayBreakdown(
  ctx: ActiveMonitorDelayContext,
  routingSummary: RoutingConfigLatencySummary
): MonitorDelayBreakdown {
  const masterDelay =
    routingSummary.mainBusCompensatorSamples +
    routingSummary.machineBusLatencySamples +
    routingSummary.masterLatencySamples;
  const machineId = ctx.hardwareConfig.identity.machineId;
  const chCount = Math.min(
    ctx.hardwareConfig.controls.channelCount,
    ctx.session.mixer.channels.length
  );

  let maxTapeChInsert = 0;
  let maxExtChInsertAll = 0;
  for (let i = 0; i < chCount; i++) {
    const ch = ctx.session.mixer.channels[i];
    if (!ch || ch.mute) continue;
    if (ch.inputSelect === 'tape') {
      const lat = routingSummary.channelInsertAll[i] ?? 0;
      if (lat > maxTapeChInsert) maxTapeChInsert = lat;
    } else if (isExternalChannelInput(ch.inputSelect)) {
      const lat = routingSummary.channelInsertAll[i] ?? 0;
      if (lat > maxExtChInsertAll) maxExtChInsertAll = lat;
    }
  }

  let maxTapePbInsert = 0;
  for (let trk = 0; trk < routingSummary.tapePlaybackInsertLatency.length; trk++) {
    const lat = routingSummary.tapePlaybackInsertLatency[trk] ?? 0;
    if (lat > maxTapePbInsert) maxTapePbInsert = lat;
  }

  const phonesOn = ctx.phonesLevelState > 0.005;

  if (machineId === 'fostex-250') {
    const phonesSource = ctx.session.fostexPhonesSource ?? 'monmix';
    if (phonesSource === 'off' || !phonesOn) {
      return {
        activeMonitorPlaybackDelaySamples: 0,
        activeMonitorInputChannelDelaySamples: 0,
      };
    }
    if (phonesSource === 'monmix') {
      const recStates = ctx.session.trackRecStates ?? ['safe', 'safe', 'safe', 'safe'];
      let maxRecChDelay = 0;
      for (let i = 0; i < chCount; i++) {
        const ch = ctx.session.mixer.channels[i];
        if (!ch || !isExternalChannelInput(ch.inputSelect)) continue;
        const busL = ch.busLAssign;
        const busR = ch.busRAssign;
        const armedViaBus =
          (busL !== 'off' && recStates[busL - 1] !== 'safe') ||
          (busR !== 'off' && recStates[busR - 1] !== 'safe') ||
          ch.recArmed;
        if (!armedViaBus) continue;
        const chLat = routingSummary.channelInsertAll[i] ?? 0;
        const busLat = ch.directOutToRecordIn ? 0 : routingSummary.machineBusLatencySamples;
        const total = chLat + busLat;
        if (total > maxRecChDelay) maxRecChDelay = total;
      }
      return {
        activeMonitorPlaybackDelaySamples: maxTapePbInsert,
        activeMonitorInputChannelDelaySamples: maxRecChDelay,
      };
    }
    // BUS 1-4 taps pre-Master
    return {
      activeMonitorPlaybackDelaySamples:
        maxTapeChInsert + maxTapePbInsert + routingSummary.machineBusLatencySamples,
      activeMonitorInputChannelDelaySamples:
        maxExtChInsertAll + routingSummary.machineBusLatencySamples,
    };
  }

  if (machineId === 'yamaha-mt44') {
    return computeYamahaExtensionMonitorDelayBreakdown(
      ctx,
      ctx.getYamahaMt44Extension(),
      routingSummary
    );
  }

  if (machineId === 'fostex-x15') {
    const fostexExt: any = (ctx.session.machineExtensions?.['fostex-x15'] as any);
    let x15TapeChInsert = 0;
    let x15ExtChInsert = 0;
    let hasExtInput = false;
    for (let i = 0; i < Math.min(2, chCount); i++) {
      const xCh = fostexExt?.channels?.[i];
      const sessCh = ctx.session.mixer.channels[i];
      if (sessCh?.mute) continue;
      const mode = xCh
        ? xCh.inputSelect
        : !sessCh || sessCh.inputSelect === 'off'
        ? 'off'
        : sessCh.inputSelect === 'tape'
        ? 'remix'
        : 'mic';
      const lat = routingSummary.channelInsertAll[i] ?? 0;
      if (mode === 'remix') {
        if (lat > x15TapeChInsert) x15TapeChInsert = lat;
      } else if (mode === 'mic' || mode === 'line') {
        hasExtInput = true;
        if (lat > x15ExtChInsert) x15ExtChInsert = lat;
      }
    }
    return {
      activeMonitorPlaybackDelaySamples: masterDelay + x15TapeChInsert + maxTapePbInsert,
      activeMonitorInputChannelDelaySamples: hasExtInput ? masterDelay + x15ExtChInsert : 0,
    };
  }

  if (machineId === 'cutec-mr402') {
    const cutecExt: any = (ctx.session.machineExtensions?.['cutec-mr402'] as any);
    const cutecMode = cutecExt?.monitorMode ?? 'mixdown';
    const monTracks = cutecExt?.monitorTracks;
    let anyMonitoredRecTrack = false;
    for (let i = 0; i < Math.min(4, chCount); i++) {
      const cCh = cutecExt?.channels?.[i];
      const status = cCh
        ? cCh.status
        : ctx.session.mixer.channels[i]?.recArmed
        ? 'record'
        : 'play';
      const monOn = monTracks ? monTracks[i] !== false : true;
      if (status === 'record' && monOn) {
        anyMonitoredRecTrack = true;
        break;
      }
    }

    let maxPlayDelay = 0;
    let maxRecChDelay = 0;
    for (let i = 0; i < Math.min(4, chCount); i++) {
      const cCh = cutecExt?.channels?.[i];
      const status = cCh
        ? cCh.status
        : ctx.session.mixer.channels[i]?.recArmed
        ? 'record'
        : 'play';
      const monOn = monTracks ? monTracks[i] !== false : true;
      const postPreLat = routingSummary.channelInsertUpToPostPreamp[i] ?? 0;
      const postEqUpToLat = routingSummary.channelInsertUpToPostEq[i] ?? 0;
      const postEqOnlyLat = Math.max(0, postEqUpToLat - postPreLat);
      const tapePbLat = routingSummary.tapePlaybackInsertLatency[i] ?? 0;

      if (cutecMode === 'mixdown') {
        if (status === 'play') {
          const pbDelay = tapePbLat + postEqOnlyLat;
          if (pbDelay > maxPlayDelay) maxPlayDelay = pbDelay;
        }
      } else {
        if (
          (status === 'play' && monOn) ||
          (status === 'send' && (monOn || anyMonitoredRecTrack))
        ) {
          const pbDelay = tapePbLat + postEqOnlyLat;
          if (pbDelay > maxPlayDelay) maxPlayDelay = pbDelay;
        }
        if (status === 'record' && monOn) {
          if (postEqUpToLat > maxRecChDelay) maxRecChDelay = postEqUpToLat;
        } else if (status === 'send' && anyMonitoredRecTrack) {
          if (postPreLat > maxRecChDelay) maxRecChDelay = postPreLat;
        }
      }
    }
    return {
      activeMonitorPlaybackDelaySamples:
        cutecMode === 'mixdown' ? masterDelay + maxPlayDelay : maxPlayDelay,
      activeMonitorInputChannelDelaySamples: cutecMode === 'monitor' ? maxRecChDelay : 0,
    };
  }

  if (machineId === 'clarion-5500') {
    return computeClarionExtensionMonitorDelayBreakdown(
      ctx,
      ctx.getClarion5500Extension(),
      routingSummary
    );
  }

  // Classic 4/6-ch Portastudios (teac-144, tascam-244, tascam-246)
  const mode = ctx.session.monitoringMode;
  let activeMonitorPlaybackDelaySamples = 0;
  if (mode === 'remix') {
    activeMonitorPlaybackDelaySamples = masterDelay + maxTapeChInsert + maxTapePbInsert;
  } else if (mode === 'cue') {
    activeMonitorPlaybackDelaySamples = maxTapePbInsert;
  }

  let activeMonitorInputChannelDelaySamples = 0;
  const extChannels = ctx.session.mixer.channels
    .slice(0, chCount)
    .map((c, idx) => ({ c, idx }))
    .filter(({ c }) => Boolean(c) && isExternalChannelInput(c.inputSelect));

  for (let k = 0; k < extChannels.length; k++) {
    const { c, idx } = extChannels[k];
    if (c.monitorEnabled) {
      if ((c.monitorLevel ?? 0) > 0.005) {
        const d =
          c.monitorSource === 'channel' ? (routingSummary.channelInsertUpToPostEq[idx] ?? 0) : 0;
        if (d > activeMonitorInputChannelDelaySamples) {
          activeMonitorInputChannelDelaySamples = d;
        }
      }
    } else if (mode === 'remix' && !c.mute) {
      const d = masterDelay + (routingSummary.channelInsertAll[idx] ?? 0);
      if (d > activeMonitorInputChannelDelaySamples) {
        activeMonitorInputChannelDelaySamples = d;
      }
    }
  }

  return {
    activeMonitorPlaybackDelaySamples,
    activeMonitorInputChannelDelaySamples,
  };
}
