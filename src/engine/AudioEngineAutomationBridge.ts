import type { PortastudioHardwareConfig } from '../machines/MachineHardwareConfig';
import type { UniversalRoutingGraphConfig } from '../routing/UniversalRoutingTypes';
import {
  type AutomationTargetKey,
  clampAutomationValue,
  isAutomationTargetSupportedForSession,
} from '../session/CaseAutomation';
import type { ChannelMixerState, Tascam244Session } from '../session/Session';

export interface AutomationSessionBridgeHost {
  readonly session: Tascam244Session;
  readonly hardwareConfig: PortastudioHardwareConfig;
  ensureUniversalRouting(): UniversalRoutingGraphConfig;
  getYamahaMt44Extension(): any;
  getClarion5500Extension(): any;
  getFostexX15Extension(): any;
  getCutecMr402Extension(): any;
  syncSessionMixerFromClarion5500Extension(
    ext: any,
    pushToKernel: boolean
  ): void;
  setAuxReturnGainState(value: number): void;
  setPhonesLevelState(value: number): void;
}

/**
 * Applies a single evaluated automation target value silently to the active session,
 * routing graph, and machine-specific extension state without triggering side-effect
 * notifications or kernel pushes (the caller handles batch syncing).
 */
export function applyAutomationTargetToSessionSilently(
  host: AutomationSessionBridgeHost,
  target: AutomationTargetKey,
  rawValue: number
): boolean {
  if (!Number.isFinite(rawValue)) return false;
  const routing = host.ensureUniversalRouting();
  if (!isAutomationTargetSupportedForSession(target, host.session, host.hardwareConfig)) {
    return false;
  }
  const machineId = host.hardwareConfig.identity.machineId;

  if (target.startsWith('ch:')) {
    const parts = target.split(':');
    if (parts.length !== 3) return false;
    const chIdx = Number(parts[1]) - 1;
    const param = parts[2];
    const ch = host.session.mixer.channels[chIdx];
    if (!Number.isInteger(chIdx) || chIdx < 0 || !ch) return false;

    const value = clampAutomationValue(
      target,
      rawValue,
      routing,
      host.hardwareConfig,
      ch.eqModelId ?? machineId,
      ch.preampModelId ?? machineId
    );

    if (param === 'fxSendA' || param === 'fxSendB') {
      const busId = param === 'fxSendA' ? 'fx-bus-1' : 'fx-bus-2';
      const conn = routing.connections.find(
        (c) =>
          c.type === 'send' &&
          c.sourceNodeId === `ch-${chIdx + 1}` &&
          c.destinationNodeId === busId
      );
      if (!conn) return false;
      conn.enabled = value > 1e-4;
      conn.params = { ...conn.params, gain: value };
      return true;
    }

    if (machineId === 'clarion-5500' && chIdx < 4) {
      const ext = host.getClarion5500Extension();
      const channels = ext.xa5500.channels.map((c: any, idx: number) => {
        if (idx !== chIdx) return c;
        if (param === 'xaEffectAssign') return { ...c, effectAssign: value >= 0.5 };
        if (param === 'monitorLevel') return { ...c, monitorLevel: value };
        if (param === 'fader') return { ...c, fader: value };
        if (param === 'pan') return { ...c, pan: value };
        if (param === 'mute') return { ...c, mute: value >= 0.5 };
        if (param === 'solo') return { ...c, solo: value >= 0.5 };
        if (param === 'trimDb') return { ...c, inputTrimDb: value };
        if (param === 'eqLowMidGainDb') return { ...c, bassDb: value };
        if (param === 'eqLowMidFreqHz') return { ...c, eqLowMidFreqHz: value };
        if (param === 'eqMidHighGainDb') return { ...c, trebleDb: value };
        if (param === 'eqMidHighFreqHz') return { ...c, eqMidHighFreqHz: value };
        return c;
      }) as any['xa5500']['channels'];
      const nextExt = ({} as any);
      host.session.machineExtensions = {
        ...(host.session.machineExtensions ?? {}),
        'clarion-5500': nextExt,
      };
      host.syncSessionMixerFromClarion5500Extension(nextExt, false);
      return true;
    }

    const next: ChannelMixerState = { ...ch };
    switch (param) {
      case 'fader':
        next.fader = value;
        break;
      case 'pan':
        next.pan = value;
        break;
      case 'mute':
        next.mute = value >= 0.5;
        break;
      case 'solo':
        next.solo = value >= 0.5;
        break;
      case 'trimDb':
        next.trimDb = value;
        break;
      case 'lineBGain':
        next.lineBGain = value;
        break;
      case 'auxGain':
        next.auxGain = value;
        break;
      case 'auxPan':
        next.auxPan = value;
        break;
      case 'auxMode':
        next.auxMode = value >= 1.5 ? 'post' : value >= 0.5 ? 'pre' : 'off';
        break;
      case 'aux2Gain':
        next.aux2Gain = value;
        break;
      case 'aux2Pan':
        next.aux2Pan = value;
        break;
      case 'aux2Mode':
        next.aux2Mode = value >= 1.5 ? 'post' : value >= 0.5 ? 'pre' : 'off';
        break;
      case 'eqLowMidGainDb':
        next.eqLowMidGainDb = value;
        break;
      case 'eqLowMidFreqHz':
        next.eqLowMidFreqHz = value;
        break;
      case 'eqMidHighGainDb':
        next.eqMidHighGainDb = value;
        break;
      case 'eqMidHighFreqHz':
        next.eqMidHighFreqHz = value;
        break;
      case 'eqHighGainDb':
        next.eqHighGainDb = value;
        break;
      case 'eqHighFreqHz':
        next.eqHighFreqHz = value;
        break;
      case 'tapeCueGain':
        next.tapeCueGain = value;
        break;
      case 'tapeCuePan':
        next.tapeCuePan = value;
        break;
      case 'monmixLevel':
        next.monmixLevel = value;
        break;
      case 'monitorLevel':
        next.monitorLevel = value;
        break;
      case 'busAssignGroup':
        next.busAssignGroup = value >= 1.5 ? '3-4' : value >= 0.5 ? '1-2' : 'off';
        break;
      case 'busLAssign':
        next.busLAssign = value >= 1.5 ? 3 : value >= 0.5 ? 1 : 'off';
        break;
      case 'busRAssign':
        next.busRAssign = value >= 1.5 ? 4 : value >= 0.5 ? 2 : 'off';
        break;
      case 'pgmAssign0':
      case 'pgmAssign1':
      case 'pgmAssign2':
      case 'pgmAssign3': {
        const b = Number(param.slice('pgmAssign'.length));
        const arr: [boolean, boolean, boolean, boolean] = [
          ...(next.pgmAssign ?? [false, false, false, false]),
        ] as [boolean, boolean, boolean, boolean];
        arr[b] = value >= 0.5;
        next.pgmAssign = arr;
        break;
      }
      default:
        return false;
    }
    host.session.mixer.channels[chIdx] = next;
    if (machineId === 'yamaha-mt44' && chIdx < 4) {
      const ext = host.getYamahaMt44Extension();
      const rawMm30 = (ext.mm30 as any | undefined) ?? ({} as any);
      const mmChannels = rawMm30.channels.map((mc: any, idx: number) =>
        idx === chIdx
          ? {
              ...mc,
              trimDb: next.trimDb,
              toneDb: Math.max(-12, Math.min(12, next.eqMidHighGainDb)),
              fader: next.fader,
              pan: next.pan,
              echoSend: next.auxGain,
              mute: Boolean(next.mute),
              eqLowMidFreqHz: next.eqLowMidFreqHz,
              eqLowMidGainDb: next.eqLowMidGainDb,
              eqMidHighFreqHz: next.eqMidHighFreqHz,
              eqMidHighGainDb: next.eqMidHighGainDb,
            }
          : mc
      ) as any['channels'];
      host.session.machineExtensions = {
        ...(host.session.machineExtensions ?? {}),
        'yamaha-mt44': ({} as any),
      };
    } else if (machineId === 'fostex-x15' && chIdx < 2) {
      const ext = host.getFostexX15Extension();
      const channels = ext.channels.map((xc: any, idx: number) =>
        idx === chIdx
          ? {
              ...xc,
              trimDb: next.trimDb,
              bassDb: next.eqLowMidGainDb,
              trebleDb: next.eqMidHighGainDb,
              fader: next.fader,
              eqLowMidFreqHz: next.eqLowMidFreqHz,
              eqMidHighFreqHz: next.eqMidHighFreqHz,
            }
          : xc
      ) as any['channels'];
      host.session.machineExtensions = {
        ...(host.session.machineExtensions ?? {}),
        'fostex-x15': ({} as any),
      };
    } else if (machineId === 'cutec-mr402' && chIdx < 4) {
      const ext = host.getCutecMr402Extension();
      const channels = ext.channels.map((cc: any, idx: number) =>
        idx === chIdx
          ? {
              ...cc,
              recordLevel: next.fader,
              outputLevel: next.tapeCueGain,
              pan: next.pan,
            }
          : cc
      ) as any['channels'];
      const normalized = ({} as any);
      host.session.machineExtensions = {
        ...(host.session.machineExtensions ?? {}),
        'cutec-mr402': { ...normalized, remotePunchActive: ext.remotePunchActive },
      };
    }
    return true;
  }

  const value = clampAutomationValue(target, rawValue, routing, host.hardwareConfig);

  if (target === 'master:fader') {
    host.session.mixer.masterFader = value;
    if (machineId === 'yamaha-mt44') {
      const ext = host.getYamahaMt44Extension();
      const rawMm30 = (ext.mm30 as any | undefined) ?? ({} as any);
      host.session.machineExtensions = {
        ...(host.session.machineExtensions ?? {}),
        'yamaha-mt44': ({} as any),
      };
    } else if (machineId === 'clarion-5500') {
      const ext = host.getClarion5500Extension();
      host.session.machineExtensions = {
        ...(host.session.machineExtensions ?? {}),
        'clarion-5500': ({} as any),
      };
    } else if (machineId === 'cutec-mr402') {
      const ext = host.getCutecMr402Extension();
      const normalized = ({} as any);
      host.session.machineExtensions = {
        ...(host.session.machineExtensions ?? {}),
        'cutec-mr402': { ...normalized, remotePunchActive: ext.remotePunchActive },
      };
    }
    return true;
  }
  if (target === 'auxReturn:gain') {
    host.setAuxReturnGainState(value);
    host.session.auxReturnGain = value;
    return true;
  }
  if (target === 'master:phonesLevel') {
    host.setPhonesLevelState(value);
    host.session.phonesLevel = value;
    if (machineId === 'cutec-mr402') {
      const ext = host.getCutecMr402Extension();
      const normalized = ({} as any);
      host.session.machineExtensions = {
        ...(host.session.machineExtensions ?? {}),
        'cutec-mr402': { ...normalized, remotePunchActive: ext.remotePunchActive },
      };
    }
    return true;
  }
  if (target === 'master:auxIn1Level') {
    host.session.mixer.auxIn1Level = value;
    return true;
  }
  if (target === 'master:auxIn2Level') {
    host.session.mixer.auxIn2Level = value;
    return true;
  }
  if (target === 'master:insertChainBypass') {
    const conn =
      routing.connections.find((c) => c.id === 'conn-insert-master') ??
      routing.connections.find(
        (c) => c.type === 'insert' && c.sourceNodeId === 'master:master-bus'
      );
    if (!conn) return false;
    conn.chainBypassed = value >= 0.5;
    return true;
  }
  if (target.startsWith('master:fxBusBypass:')) {
    const busId = target.slice('master:fxBusBypass:'.length);
    const bus = routing.buses.find((b) => b.id === busId);
    if (bus) bus.chainBypassed = value >= 0.5;
    return true;
  }
  if (machineId === 'yamaha-mt44') {
    if (
      target === 'master:mm30AuxInLevel' ||
      target === 'master:graphicEqEnabled' ||
      target.startsWith('master:graphicEqBand:') ||
      target === 'master:echoEnabled' ||
      target === 'master:echoTime' ||
      target === 'master:echoRepeat' ||
      target === 'master:echoLevel'
    ) {
      const ext = host.getYamahaMt44Extension();
      const mm30 = {
        ...((ext.mm30 as any | undefined) ?? ({} as any)),
      };
      if (target === 'master:mm30AuxInLevel') mm30.auxInLevel = value;
      else if (target === 'master:graphicEqEnabled') mm30.graphicEqEnabled = value >= 0.5;
      else if (target.startsWith('master:graphicEqBand:')) {
        const b = Math.max(
          0,
          Math.min(6, Math.round(Number(target.slice('master:graphicEqBand:'.length))))
        );
        const bands = [...mm30.graphicEqBandsDb] as any['graphicEqBandsDb'];
        bands[b] = value;
        mm30.graphicEqBandsDb = bands;
      } else if (target === 'master:echoEnabled') {
        mm30.echo = { ...mm30.echo, enabled: value >= 0.5 };
      } else if (target === 'master:echoTime') {
        mm30.echo = { ...mm30.echo, time: value };
      } else if (target === 'master:echoRepeat') {
        mm30.echo = { ...mm30.echo, repeat: value };
      } else if (target === 'master:echoLevel') {
        mm30.echo = { ...mm30.echo, level: value };
      }
      host.session.machineExtensions = {
        ...(host.session.machineExtensions ?? {}),
        'yamaha-mt44': ({} as any),
      };
      return true;
    }
  } else if (machineId === 'clarion-5500') {
    if (
      target === 'master:graphicEqEnabled' ||
      target.startsWith('master:graphicEqBand:') ||
      target === 'master:echoMode' ||
      target === 'master:echoDelayMs' ||
      target === 'master:echoRepeat' ||
      target === 'master:echoLevel'
    ) {
      const ext = host.getClarion5500Extension();
      const xa = { ...ext.xa5500 };
      if (target === 'master:graphicEqEnabled') xa.graphicEqEnabled = value >= 0.5;
      else if (target.startsWith('master:graphicEqBand:')) {
        const b = Math.max(
          0,
          Math.min(6, Math.round(Number(target.slice('master:graphicEqBand:'.length))))
        );
        const bands = [...xa.graphicEqBandsDb] as typeof xa.graphicEqBandsDb;
        bands[b] = value;
        xa.graphicEqBandsDb = bands;
      } else if (target === 'master:echoMode') {
        xa.echo = {
          ...xa.echo,
          mode: value >= 1.5 ? 'echo-2' : value >= 0.5 ? 'echo-1' : 'off',
        };
      } else if (target === 'master:echoDelayMs') {
        xa.echo = { ...xa.echo, delayMs: value };
      } else if (target === 'master:echoRepeat') {
        xa.echo = { ...xa.echo, repeat: value };
      } else if (target === 'master:echoLevel') {
        xa.echo = { ...xa.echo, level: value };
      }
      host.session.machineExtensions = {
        ...(host.session.machineExtensions ?? {}),
        'clarion-5500': ({} as any),
      };
      return true;
    }
  }
  if (target.startsWith('monmix:')) {
    const parts = target.split(':');
    const tr = Number(parts[1]) - 1;
    if (!Number.isInteger(tr) || tr < 0 || tr >= 4) return false;
    const ext = host.getFostexX15Extension();
    const monmix = ext.monmix.map((m: any, idx: number) =>
      idx !== tr
        ? m
        : parts[2] === 'pan'
        ? { ...m, pan: value }
        : { ...m, gain: value }
    ) as any['monmix'];
    host.session.machineExtensions = {
      ...(host.session.machineExtensions ?? {}),
      'fostex-x15': ({} as any),
    };
    return true;
  }
  if (target.startsWith('return:')) {
    const parts = target.split(':');
    const ret = routing.returns.find((r) => r.id === parts[1]);
    if (!ret) return false;
    if (parts[2] === 'volume') ret.volume = value;
    else if (parts[2] === 'pan') ret.pan = value;
    else if (parts[2] === 'mute') ret.mute = value >= 0.5;
    else if (parts[2] === 'solo') ret.solo = value >= 0.5;
    else if (parts[2] === 'chainBypassed') ret.chainBypassed = value >= 0.5;
    return true;
  }
  if (target.startsWith('bus:')) {
    const parts = target.split(':');
    const bus = routing.buses.find((b) => b.id === parts[1]);
    if (!bus) return false;
    if (parts[2] === 'gain') bus.gain = value;
    else if (parts[2] === 'pan') bus.pan = value;
    else if (parts[2] === 'muted') bus.muted = value >= 0.5;
    else if (parts[2] === 'chainBypassed') bus.chainBypassed = value >= 0.5;
    return true;
  }
  if (target.startsWith('fx:')) {
    const firstColon = target.indexOf(':');
    const secondColon = target.indexOf(':', firstColon + 1);
    if (secondColon <= firstColon + 1) return false;
    const slotId = target.slice(firstColon + 1, secondColon);
    const paramKey = target.slice(secondColon + 1);
    const slot = routing.processorSlots.find((s) => s.id === slotId);
    if (!slot) return false;
    if (paramKey === 'bypass') slot.bypassed = value >= 0.5;
    else slot.params = { ...slot.params, [paramKey]: value };
    return true;
  }
  if (target.startsWith('um:')) {
    const firstColon = target.indexOf(':');
    const lastColon = target.lastIndexOf(':');
    if (lastColon <= firstColon + 1) return false;
    const instanceId = target.slice(firstColon + 1, lastColon);
    const paramKey = target.slice(lastColon + 1);
    const idx = host.session.universalModules?.findIndex((m) => m.instanceId === instanceId) ?? -1;
    if (idx < 0 || !host.session.universalModules) return false;
    const rec = host.session.universalModules[idx];
    const value = clampAutomationValue(
      target,
      rawValue,
      routing,
      host.hardwareConfig,
      undefined,
      undefined,
      host.session
    );
    host.session.universalModules[idx] = {
      ...rec,
      params: { ...rec.params, [paramKey]: value },
    };
    return true;
  }
  return false;
}

export interface AutomationLiveDispatchHost {
  readonly session: Tascam244Session;
  readonly hardwareConfig: PortastudioHardwareConfig;
  ensureUniversalRouting(): UniversalRoutingGraphConfig;
  updateChannel(index: number, next: ChannelMixerState): void;
  setMasterFader(value: number): void;
  setAuxReturnGain(value: number): void;
  setPhonesLevel(value: number): void;
  setFostexAuxInLevels(auxIn1: number, auxIn2: number): void;
  updateUniversalConnectionParams(
    connId: string,
    patch: { enabled?: boolean; gain?: number; chainBypassed?: boolean }
  ): void;
  updateUniversalReturnState(
    retId: string,
    patch: {
      volume?: number;
      pan?: number;
      mute?: boolean;
      solo?: boolean;
      chainBypassed?: boolean;
    }
  ): void;
  updateUniversalBusState(
    busId: string,
    patch: {
      gain?: number;
      pan?: number;
      muted?: boolean;
      chainBypassed?: boolean;
    }
  ): void;
  updateUniversalSlotParams(
    slotId: string,
    params: Record<string, number>,
    bypassed?: boolean
  ): void;
  updateUniversalModuleParameters(
    instanceId: string,
    params: Record<string, number>
  ): void;
  updateClarion5500Extension(
    updater: (ext: any) => any
  ): void;
  updateYamahaMt44Extension(
    updater: (ext: any) => any
  ): void;
  updateFostexX15Extension(
    updater: (ext: any) => any
  ): void;
}

/**
 * Despacha en vivo un cambio sobre cualquier `AutomationTargetKey` hacia los setters del motor
 * (sincronizando sesión, kernel DSP, Worklet, extensiones de máquina y grabación armada).
 */
export function dispatchAutomationTargetToEngine(
  host: AutomationLiveDispatchHost,
  target: AutomationTargetKey,
  rawValue: number
): boolean {
  if (!Number.isFinite(rawValue)) return false;
  const routing = host.ensureUniversalRouting();
  if (!isAutomationTargetSupportedForSession(target, host.session, host.hardwareConfig)) {
    return false;
  }
  const machineId = host.hardwareConfig.identity.machineId;

  if (target.startsWith('ch:')) {
    const parts = target.split(':');
    if (parts.length !== 3) return false;
    const chIdx = Number(parts[1]) - 1;
    const param = parts[2];
    const ch = host.session.mixer.channels[chIdx];
    if (!Number.isInteger(chIdx) || chIdx < 0 || !ch) return false;

    const value = clampAutomationValue(
      target,
      rawValue,
      routing,
      host.hardwareConfig,
      ch.eqModelId ?? machineId,
      ch.preampModelId ?? machineId
    );

    if (param === 'fxSendA' || param === 'fxSendB') {
      const busId = param === 'fxSendA' ? 'fx-bus-1' : 'fx-bus-2';
      const ensured = host.ensureUniversalRouting();
      const conn = ensured.connections.find(
        (c) =>
          c.type === 'send' &&
          c.sourceNodeId === `ch-${chIdx + 1}` &&
          c.destinationNodeId === busId
      );
      if (!conn) return false;
      host.updateUniversalConnectionParams(conn.id, {
        enabled: value > 1e-4,
        gain: value,
      });
      return true;
    }

    if (machineId === 'clarion-5500' && chIdx < 4) {
      if (param === 'xaEffectAssign') {
        host.updateClarion5500Extension((ext) => {
          const channels = ext.xa5500.channels.map((c: any, idx: number) =>
            idx === chIdx ? { ...c, effectAssign: value >= 0.5 } : c
          ) as any['xa5500']['channels'];
          return { ...ext, xa5500: { ...ext.xa5500, channels } };
        });
        return true;
      }
      if (param === 'monitorLevel') {
        host.updateClarion5500Extension((ext) => {
          const channels = ext.xa5500.channels.map((c: any, idx: number) =>
            idx === chIdx ? { ...c, monitorLevel: value } : c
          ) as any['xa5500']['channels'];
          return { ...ext, xa5500: { ...ext.xa5500, channels } };
        });
        return true;
      }
      if (
        param === 'fader' ||
        param === 'pan' ||
        param === 'mute' ||
        param === 'solo' ||
        param === 'trimDb' ||
        param === 'eqLowMidGainDb' ||
        param === 'eqLowMidFreqHz' ||
        param === 'eqMidHighGainDb' ||
        param === 'eqMidHighFreqHz'
      ) {
        host.updateClarion5500Extension((ext) => {
          const channels = ext.xa5500.channels.map((c: any, idx: number) => {
            if (idx !== chIdx) return c;
            if (param === 'fader') return { ...c, fader: value };
            if (param === 'pan') return { ...c, pan: value };
            if (param === 'mute') return { ...c, mute: value >= 0.5 };
            if (param === 'solo') return { ...c, solo: value >= 0.5 };
            if (param === 'trimDb') return { ...c, inputTrimDb: value };
            if (param === 'eqLowMidGainDb') return { ...c, bassDb: value };
            if (param === 'eqLowMidFreqHz') return { ...c, eqLowMidFreqHz: value };
            if (param === 'eqMidHighGainDb') return { ...c, trebleDb: value };
            return { ...c, eqMidHighFreqHz: value };
          }) as any['xa5500']['channels'];
          return { ...ext, xa5500: { ...ext.xa5500, channels } };
        });
        return true;
      }
    }

    const next: ChannelMixerState = { ...ch };
    switch (param) {
      case 'fader':
        next.fader = value;
        break;
      case 'pan':
        next.pan = value;
        break;
      case 'mute':
        next.mute = value >= 0.5;
        break;
      case 'solo':
        next.solo = value >= 0.5;
        break;
      case 'trimDb':
        next.trimDb = value;
        break;
      case 'lineBGain':
        next.lineBGain = value;
        break;
      case 'auxGain':
        next.auxGain = value;
        break;
      case 'auxPan':
        next.auxPan = value;
        break;
      case 'auxMode':
        next.auxMode = value >= 1.5 ? 'post' : value >= 0.5 ? 'pre' : 'off';
        break;
      case 'aux2Gain':
        next.aux2Gain = value;
        break;
      case 'aux2Pan':
        next.aux2Pan = value;
        break;
      case 'aux2Mode':
        next.aux2Mode = value >= 1.5 ? 'post' : value >= 0.5 ? 'pre' : 'off';
        break;
      case 'eqLowMidGainDb':
        next.eqLowMidGainDb = value;
        break;
      case 'eqLowMidFreqHz':
        next.eqLowMidFreqHz = value;
        break;
      case 'eqMidHighGainDb':
        next.eqMidHighGainDb = value;
        break;
      case 'eqMidHighFreqHz':
        next.eqMidHighFreqHz = value;
        break;
      case 'eqHighGainDb':
        next.eqHighGainDb = value;
        break;
      case 'eqHighFreqHz':
        next.eqHighFreqHz = value;
        break;
      case 'tapeCueGain':
        next.tapeCueGain = value;
        break;
      case 'tapeCuePan':
        next.tapeCuePan = value;
        break;
      case 'monmixLevel':
        next.monmixLevel = value;
        break;
      case 'monitorLevel':
        next.monitorLevel = value;
        break;
      case 'busAssignGroup':
        next.busAssignGroup = value >= 1.5 ? '3-4' : value >= 0.5 ? '1-2' : 'off';
        break;
      case 'busLAssign':
        next.busLAssign = value >= 1.5 ? 3 : value >= 0.5 ? 1 : 'off';
        break;
      case 'busRAssign':
        next.busRAssign = value >= 1.5 ? 4 : value >= 0.5 ? 2 : 'off';
        break;
      case 'pgmAssign0':
      case 'pgmAssign1':
      case 'pgmAssign2':
      case 'pgmAssign3': {
        const b = Number(param.slice('pgmAssign'.length));
        const arr: [boolean, boolean, boolean, boolean] = [
          ...(next.pgmAssign ?? [false, false, false, false]),
        ] as [boolean, boolean, boolean, boolean];
        arr[b] = value >= 0.5;
        next.pgmAssign = arr;
        break;
      }
      default:
        return false;
    }
    host.updateChannel(chIdx, next);
    return true;
  }

  const value = clampAutomationValue(target, rawValue, routing, host.hardwareConfig);

  if (target === 'master:fader') {
    host.setMasterFader(value);
    return true;
  }
  if (target === 'auxReturn:gain') {
    host.setAuxReturnGain(value);
    return true;
  }
  if (target === 'master:phonesLevel') {
    host.setPhonesLevel(value);
    return true;
  }
  if (target === 'master:auxIn1Level') {
    host.setFostexAuxInLevels(value, host.session.mixer.auxIn2Level ?? 1);
    return true;
  }
  if (target === 'master:auxIn2Level') {
    host.setFostexAuxInLevels(host.session.mixer.auxIn1Level ?? 1, value);
    return true;
  }
  if (target === 'master:insertChainBypass') {
    const ensured = host.ensureUniversalRouting();
    const conn =
      ensured.connections.find((c) => c.id === 'conn-insert-master') ??
      ensured.connections.find(
        (c) => c.type === 'insert' && c.sourceNodeId === 'master:master-bus'
      );
    if (!conn) return false;
    host.updateUniversalConnectionParams(conn.id, { chainBypassed: value >= 0.5 });
    return true;
  }
  if (target.startsWith('master:fxBusBypass:')) {
    const busId = target.slice('master:fxBusBypass:'.length);
    host.updateUniversalReturnState(busId, { chainBypassed: value >= 0.5 });
    return true;
  }

  if (machineId === 'yamaha-mt44') {
    if (
      target === 'master:mm30AuxInLevel' ||
      target === 'master:graphicEqEnabled' ||
      target.startsWith('master:graphicEqBand:') ||
      target === 'master:echoEnabled' ||
      target === 'master:echoTime' ||
      target === 'master:echoRepeat' ||
      target === 'master:echoLevel'
    ) {
      host.updateYamahaMt44Extension((ext) => {
        const mm30 = {
          ...((ext.mm30 as any | undefined) ?? ({} as any)),
        };
        if (target === 'master:mm30AuxInLevel') {
          mm30.auxInLevel = value;
        } else if (target === 'master:graphicEqEnabled') {
          mm30.graphicEqEnabled = value >= 0.5;
        } else if (target.startsWith('master:graphicEqBand:')) {
          const b = Math.max(
            0,
            Math.min(6, Math.round(Number(target.slice('master:graphicEqBand:'.length))))
          );
          const bands = [...mm30.graphicEqBandsDb] as any['graphicEqBandsDb'];
          bands[b] = value;
          mm30.graphicEqBandsDb = bands;
        } else if (target === 'master:echoEnabled') {
          mm30.echo = { ...mm30.echo, enabled: value >= 0.5 };
        } else if (target === 'master:echoTime') {
          mm30.echo = { ...mm30.echo, time: value };
        } else if (target === 'master:echoRepeat') {
          mm30.echo = { ...mm30.echo, repeat: value };
        } else if (target === 'master:echoLevel') {
          mm30.echo = { ...mm30.echo, level: value };
        }
        return { ...ext, mm30: mm30 as unknown as Record<string, unknown> };
      });
      return true;
    }
  } else if (machineId === 'clarion-5500') {
    if (
      target === 'master:graphicEqEnabled' ||
      target.startsWith('master:graphicEqBand:') ||
      target === 'master:echoMode' ||
      target === 'master:echoDelayMs' ||
      target === 'master:echoRepeat' ||
      target === 'master:echoLevel'
    ) {
      host.updateClarion5500Extension((ext) => {
        const xa = { ...ext.xa5500 };
        if (target === 'master:graphicEqEnabled') {
          xa.graphicEqEnabled = value >= 0.5;
        } else if (target.startsWith('master:graphicEqBand:')) {
          const b = Math.max(
            0,
            Math.min(6, Math.round(Number(target.slice('master:graphicEqBand:'.length))))
          );
          const bands = [...xa.graphicEqBandsDb] as typeof xa.graphicEqBandsDb;
          bands[b] = value;
          xa.graphicEqBandsDb = bands;
        } else if (target === 'master:echoMode') {
          xa.echo = {
            ...xa.echo,
            mode: value >= 1.5 ? 'echo-2' : value >= 0.5 ? 'echo-1' : 'off',
          };
        } else if (target === 'master:echoDelayMs') {
          xa.echo = { ...xa.echo, delayMs: value };
        } else if (target === 'master:echoRepeat') {
          xa.echo = { ...xa.echo, repeat: value };
        } else if (target === 'master:echoLevel') {
          xa.echo = { ...xa.echo, level: value };
        }
        return { ...ext, xa5500: xa };
      });
      return true;
    }
  }

  if (target.startsWith('monmix:')) {
    const parts = target.split(':');
    const tr = Number(parts[1]) - 1;
    if (!Number.isInteger(tr) || tr < 0 || tr >= 4) return false;
    host.updateFostexX15Extension((ext) => {
      const monmix = ext.monmix.map((m: any, idx: number) =>
        idx !== tr
          ? m
          : parts[2] === 'pan'
          ? { ...m, pan: value }
          : { ...m, gain: value }
      ) as any['monmix'];
      return { ...ext, monmix };
    });
    return true;
  }

  if (target.startsWith('return:')) {
    const parts = target.split(':');
    if (parts.length !== 3) return false;
    const retId = parts[1];
    const param = parts[2];
    if (param === 'volume') host.updateUniversalReturnState(retId, { volume: value });
    else if (param === 'pan') host.updateUniversalReturnState(retId, { pan: value });
    else if (param === 'mute') host.updateUniversalReturnState(retId, { mute: value >= 0.5 });
    else if (param === 'solo') host.updateUniversalReturnState(retId, { solo: value >= 0.5 });
    else if (param === 'chainBypassed') {
      host.updateUniversalReturnState(retId, { chainBypassed: value >= 0.5 });
    } else return false;
    return true;
  }

  if (target.startsWith('bus:')) {
    const parts = target.split(':');
    if (parts.length !== 3) return false;
    const busId = parts[1];
    const param = parts[2];
    if (param === 'gain') host.updateUniversalBusState(busId, { gain: value });
    else if (param === 'pan') host.updateUniversalBusState(busId, { pan: value });
    else if (param === 'muted') host.updateUniversalBusState(busId, { muted: value >= 0.5 });
    else if (param === 'chainBypassed') {
      host.updateUniversalBusState(busId, { chainBypassed: value >= 0.5 });
    } else return false;
    return true;
  }

  if (target.startsWith('fx:')) {
    const firstColon = target.indexOf(':');
    const secondColon = target.indexOf(':', firstColon + 1);
    if (secondColon <= firstColon + 1) return false;
    const slotId = target.slice(firstColon + 1, secondColon);
    const paramKey = target.slice(secondColon + 1);
    if (!slotId || !paramKey) return false;
    if (paramKey === 'bypass') {
      host.updateUniversalSlotParams(slotId, {}, value >= 0.5);
    } else {
      host.updateUniversalSlotParams(slotId, { [paramKey]: value });
    }
    return true;
  }

  if (target.startsWith('um:')) {
    const firstColon = target.indexOf(':');
    const lastColon = target.lastIndexOf(':');
    if (lastColon <= firstColon + 1) return false;
    const instanceId = target.slice(firstColon + 1, lastColon);
    const paramKey = target.slice(lastColon + 1);
    if (!instanceId || !paramKey) return false;
    const umValue = clampAutomationValue(
      target,
      rawValue,
      routing,
      host.hardwareConfig,
      undefined,
      undefined,
      host.session
    );
    host.updateUniversalModuleParameters(instanceId, { [paramKey]: umValue });
    return true;
  }

  return false;
}
