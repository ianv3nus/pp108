// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionSampleRate } from '../../audio/AudioStandard';
import { SparseTapeMedium } from '../../cassette/Cassette';
import { getCassettePhysicalLengthMetersForFormat } from '../../cassette/CassetteFormat';
import { getDefaultParamsForProcessor } from '../../dsp/effects/UniversalProcessorCatalog';
import { Tascam244DspKernel } from '../../dsp/tape/TapeCoreKernel';
import { AudioEngine } from '../../engine/AudioEngine';
import {
  computeAudioLatencyPlan,
  LATENCY_CALIBRATION_STORAGE_KEY,
  type DeviceLatencyCalibrationEntry,
} from '../../engine/AudioLatencyManager';
import { resolvePerformanceProfile } from '../../engine/PerformanceProfile';
import { extractTransportControls, TransportEngine } from '../../engine/TransportEngine';
import {
  WorkletInboundMessage,
  WorkletProcessorCore,
} from '../../engine/WorkletProcessorCore';
import type { MachineId } from '../../machines/Machine';
import { resolveMachineHardwareConfig } from '../../machines/MachineRegistry';
import type { UniversalRoutingGraphConfig } from '../../routing/UniversalRoutingTypes';
import { createInitialSessionForMachine } from '../../session/Session';

const ALL_EIGHT_MODELS: MachineId[] = [
  'teac-144',
  'tascam-244',
  'tascam-246',
  'fostex-250',
  'yamaha-mt44',
  'clarion-5500',
  'fostex-x15',
  'cutec-mr402',
];

function createBurst(sampleRate: SessionSampleRate, len = 128, amp = 0.5): Float32Array {
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = amp * Math.sin((2 * Math.PI * 1000 * i) / sampleRate);
  }
  return out;
}

function findSignalPeakSample(
  tape: SparseTapeMedium,
  trackIdx: number,
  startSample: number,
  endSample: number
): { sampleIdx: number; peak: number } {
  let bestIdx = -1;
  let bestVal = 0;
  const s0 = Math.max(0, startSample);
  const s1 = Math.min(tape.totalSamplesPerTrack, endSample);
  for (let s = s0; s < s1; s++) {
    const v = Math.abs(tape.readSample(trackIdx, s));
    if (v > bestVal) {
      bestVal = v;
      bestIdx = s;
    }
  }
  return { sampleIdx: bestIdx, peak: bestVal };
}

function measureTrackEnvelopeOnsetLag(
  refSignal: Float32Array,
  dubbedSignal: Float32Array,
  maxLagSamples = 900
): { lagSamples: number; correlation: number } {
  const n = Math.min(refSignal.length, dubbedSignal.length);
  const smoothWin = 16;
  const envR = new Float32Array(n);
  const envD = new Float32Array(n);
  let sumR = 0;
  let sumD = 0;
  let maxD = 0;
  for (let i = 0; i < n; i++) {
    sumR += Math.abs(refSignal[i]);
    sumD += Math.abs(dubbedSignal[i]);
    if (i >= smoothWin) {
      sumR -= Math.abs(refSignal[i - smoothWin]);
      sumD -= Math.abs(dubbedSignal[i - smoothWin]);
    }
    envR[i] = sumR / smoothWin;
    envD[i] = sumD / smoothWin;
    if (envD[i] > maxD) maxD = envD[i];
  }
  const threshD = maxD * 0.12;
  let refEnergy = 0;
  let dubEnergy = 0;
  for (let i = 0; i < n; i++) {
    if (envD[i] < threshD) envD[i] = 0;
    refEnergy += envR[i] * envR[i];
    dubEnergy += envD[i] * envD[i];
  }
  if (refEnergy <= 1e-12 || dubEnergy <= 1e-12) {
    return { lagSamples: 99999, correlation: 0 };
  }
  let bestLag = 0;
  let bestCorr = -Infinity;
  for (let lag = -maxLagSamples; lag <= maxLagSamples; lag++) {
    let dot = 0;
    let eR = 0;
    let eD = 0;
    for (let i = 0; i < n; i++) {
      const j = i + lag;
      if (j < 0 || j >= n) continue;
      const r = envR[i];
      const d = envD[j];
      dot += r * d;
      eR += r * r;
      eD += d * d;
    }
    const corr = dot / Math.sqrt(Math.max(1e-12, eR * eD));
    if (corr > bestCorr) {
      bestCorr = corr;
      bestLag = lag;
    }
  }
  return { lagSamples: bestLag, correlation: bestCorr };
}

function cloneRoutingConfig(base: UniversalRoutingGraphConfig): UniversalRoutingGraphConfig {
  return {
    ...base,
    processorSlots: base.processorSlots.map((slot) => ({ ...slot, params: { ...slot.params } })),
    connections: base.connections.map((conn) => ({
      ...conn,
      ...(conn.processorSlotIds ? { processorSlotIds: [...conn.processorSlotIds] } : {}),
    })),
    buses: base.buses.map((bus) => ({ ...bus, insertSlotIds: [...bus.insertSlotIds] })),
    returns: base.returns.map((ret) => ({ ...ret, insertSlotIds: [...ret.insertSlotIds] })),
    ...(base.outputConfig ? { outputConfig: { ...base.outputConfig } } : {}),
  };
}

function withSlotConfigured(
  cfg: UniversalRoutingGraphConfig,
  slotId: string,
  processorType: UniversalRoutingGraphConfig['processorSlots'][number]['processorType'],
  bypassed = false,
  paramOverrides?: Record<string, number>
): UniversalRoutingGraphConfig {
  const next = cloneRoutingConfig(cfg);
  const slot = next.processorSlots.find((s) => s.id === slotId);
  if (!slot) throw new Error(`Slot not found: ${slotId}`);
  slot.processorType = processorType;
  slot.bypassed = bypassed;
  slot.params = { ...getDefaultParamsForProcessor(processorType), ...(paramOverrides ?? {}) };
  return next;
}

function withPointInsertConfigured(
  cfg: UniversalRoutingGraphConfig,
  pointId: string,
  slotId: string,
  processorType: UniversalRoutingGraphConfig['processorSlots'][number]['processorType'],
  paramOverrides?: Record<string, number>
): UniversalRoutingGraphConfig {
  const next = cloneRoutingConfig(cfg);
  const existing = next.processorSlots.find((s) => s.id === slotId);
  if (existing) {
    existing.processorType = processorType;
    existing.bypassed = false;
    existing.params = { ...getDefaultParamsForProcessor(processorType), ...(paramOverrides ?? {}) };
  } else {
    next.processorSlots.push({
      id: slotId,
      label: slotId,
      processorType,
      bypassed: false,
      params: { ...getDefaultParamsForProcessor(processorType), ...(paramOverrides ?? {}) },
    });
  }
  const existingConn = next.connections.find(
    (c) => c.type === 'insert' && c.sourceNodeId === pointId
  );
  if (existingConn) {
    existingConn.enabled = true;
    existingConn.chainBypassed = false;
    existingConn.processorSlotIds = [slotId];
  } else {
    next.connections.push({
      id: `conn-${slotId}`,
      type: 'insert',
      sourceNodeId: pointId,
      destinationNodeId: pointId,
      signalType: 'insert-chain',
      channelFormat: pointId.startsWith('master') ? 'stereo' : 'mono',
      conversionMode: 'auto',
      enabled: true,
      chainBypassed: false,
      virtualExternal: false,
      params: { gain: 1, pan: 0 },
      processorSlotIds: [slotId],
    });
  }
  return next;
}

function withSendToSubgroup(
  cfg: UniversalRoutingGraphConfig,
  sourceNodeId: string,
  busId = 'subgroup-1',
  processorType?: UniversalRoutingGraphConfig['processorSlots'][number]['processorType'],
  gain = 0.85
): UniversalRoutingGraphConfig {
  let next = cloneRoutingConfig(cfg);
  if (processorType) {
    const bus = next.buses.find((b) => b.id === busId);
    if (!bus) throw new Error(`Bus not found: ${busId}`);
    const slotId = bus.insertSlotIds[0] ?? `slot-${busId}-1`;
    if (!bus.insertSlotIds.includes(slotId)) bus.insertSlotIds.push(slotId);
    next = withSlotConfigured(next, slotId, processorType, false);
  }
  next.connections.push({
    id: `conn-send-${sourceNodeId}-${busId}`,
    type: 'send',
    sourceNodeId,
    destinationNodeId: busId,
    signalType: 'aux-feed',
    channelFormat: 'stereo',
    conversionMode: 'auto',
    enabled: true,
    chainBypassed: false,
    virtualExternal: false,
    params: { gain, pan: 0, preFader: true },
    processorSlotIds: [],
  });
  return next;
}

function configureMachineForInternalBounce(
  machineId: MachineId,
  kernel: Tascam244DspKernel,
  sampleRate: SessionSampleRate,
  universalRouting?: UniversalRoutingGraphConfig
): { sourceTrack: number; targetTrack: 0 | 1 | 2 | 3 } {
  const sess = createInitialSessionForMachine({
    id: `ib-${machineId}-${sampleRate}`,
    cassetteId: `cas-ib-${machineId}-${sampleRate}`,
    machineId,
    sampleRate,
  });
  kernel.setDbxEnabled(false);
  kernel.setMonitoringMode('remix');
  kernel.setMasterFader(0.85, true);
  kernel.setPhonesLevel(0.75, true);
  if (universalRouting) {
    kernel.setUniversalRoutingConfig(universalRouting, true);
  }

  // Track 0 plays source signal internally, bounces to Track 1 (or Track 3 on Fostex 250 / Cutec)
  if (machineId === 'fostex-250') {
    kernel.setFostexTrackRecStates(['safe', 'record', 'safe', 'safe']);
    for (let i = 0; i < 4; i++) {
      kernel.setChannelState(
        i,
        {
          ...sess.mixer.channels[i],
          inputSelect: i === 0 ? 'tape' : 'off',
          recArmed: i === 1,
          busAssignGroup: i === 0 ? '1-2' : 'off',
          pan: 1, // Bus 2 -> Track 2 (index 1)
          fader: i === 0 ? 0.85 : 0,
        },
        true
      );
    }
    return { sourceTrack: 0, targetTrack: 1 };
  }

  if (machineId === 'yamaha-mt44') {
    const ext = JSON.parse(
      JSON.stringify(sess.machineExtensions!['yamaha-mt44']!)
    ) as NonNullable<NonNullable<typeof sess.machineExtensions>['yamaha-mt44']>;
    ext.mt44.tracks[0].mode = 'play';
    ext.mt44.tracks[1].mode = 'rec';
    ext.mt44.tracks[1].recLevel = 0.85;
    const mm30 = ext.mm30 as unknown as {
      masterFader: number;
      channels: Array<{ inputSource: string; fader: number; pan: number }>;
    };
    mm30.masterFader = 0.85;
    mm30.channels[0].inputSource = 'tape';
    mm30.channels[0].fader = 0.85;
    mm30.channels[0].pan = -1; // L bus
    mm30.channels[1].inputSource = 'off';
    const pb44 = ext.pb44 as unknown as {
      mixerOutSelectors: Array<'bus-l' | 'bus-r' | 'aux'>;
    };
    pb44.mixerOutSelectors[1] = 'bus-l';
    kernel.applyYamahaMt44Extension(ext);
    return { sourceTrack: 0, targetTrack: 1 };
  }

  if (machineId === 'clarion-5500') {
    const ext = JSON.parse(
      JSON.stringify(sess.machineExtensions!['clarion-5500']!)
    ) as NonNullable<NonNullable<typeof sess.machineExtensions>['clarion-5500']>;
    ext.xd5500.powerOn = true;
    ext.xd5500.channels[0].mode = 'play';
    ext.xd5500.channels[0].inputOutputLevel = 0.85;
    ext.xd5500.channels[1].mode = 'rec';
    ext.xd5500.channels[1].inputOutputLevel = 0.85;
    ext.xa5500.masterLevel = 0.85;
    ext.xa5500.channels[0].inputSource = 'xd-tape';
    ext.xa5500.channels[0].fader = 0.85;
    ext.xa5500.channels[0].pan = 1; // R -> masterOutR -> rcaR -> XD Track 2 (index 1)
    ext.xa5500.channels[1].inputSource = 'off';
    ext.xa5500.rhythm.running = false;
    ext.interconnect.xdTracksToXaChannels = true;
    ext.interconnect.xaMasterOutToXdRecord = true;
    kernel.applyClarion5500Extension(ext, true);
    return { sourceTrack: 0, targetTrack: 1 };
  }

  if (machineId === 'fostex-x15') {
    const ext = JSON.parse(
      JSON.stringify(sess.machineExtensions!['fostex-x15']!)
    ) as NonNullable<NonNullable<typeof sess.machineExtensions>['fostex-x15']>;
    // Channel B set to 'remix', recording MonMix track 0 -> Bus R -> Track 2 (index 1)
    ext.channels[0].inputSelect = 'off';
    ext.channels[0].recAssign = 'safe';
    ext.channels[0].fader = 0;
    ext.channels[1].inputSelect = 'remix';
    ext.channels[1].recAssign = 2;
    ext.channels[1].fader = 0.85;
    ext.monmix[0].gain = 0.85;
    ext.monmix[0].pan = 1; // Feed Bus R -> Channel B in REMIX -> Track 2 (recAssign = 2)
    ext.monmix[1].gain = 0;
    kernel.applyFostexX15Extension(ext, true);
    return { sourceTrack: 0, targetTrack: 1 };
  }

  if (machineId === 'cutec-mr402') {
    const ext = JSON.parse(
      JSON.stringify(sess.machineExtensions!['cutec-mr402']!)
    ) as NonNullable<NonNullable<typeof sess.machineExtensions>['cutec-mr402']>;
    ext.powerOn = true;
    ext.cassetteInserted = true;
    ext.masterFader = 0.85;
    ext.channels[0].status = 'send';
    ext.channels[0].outputLevel = 0.85;
    ext.channels[0].pan = 0;
    ext.channels[1].status = 'play';
    ext.channels[1].outputLevel = 0;
    ext.channels[2].status = 'play';
    ext.channels[2].outputLevel = 0;
    ext.channels[3].status = 'record';
    ext.channels[3].recordLevel = 0.85;
    ext.channels[3].inputSource = 'mic';
    kernel.applyCutecMr402Extension(ext, true);
    return { sourceTrack: 0, targetTrack: 3 };
  }

  // Classic TEAC 144, TASCAM 244, TASCAM 246
  kernel.setRecordingMode('sync');
  kernel.setChannelState(
    0,
    {
      ...sess.mixer.channels[0],
      inputSelect: 'tape',
      trimDb: 0,
      fader: 0.85,
      pan: 1,
      busLAssign: 'off',
      busRAssign: 2,
      ...(machineId === 'tascam-246' ? { pgmAssign: [false, true, false, false] } : {}),
      recArmed: true,
    },
    true
  );
  kernel.setChannelState(
    1,
    {
      ...sess.mixer.channels[1],
      inputSelect: 'off',
      fader: 0,
      busLAssign: 'off',
      busRAssign: 'off',
      ...(machineId === 'tascam-246' ? { pgmAssign: [false, false, false, false] } : {}),
      recArmed: false,
    },
    true
  );
  return { sourceTrack: 0, targetTrack: 1 };
}

function configureMachineForExternalRecord(
  machineId: MachineId,
  kernel: Tascam244DspKernel,
  sampleRate: SessionSampleRate
): { targetTrack: 0 | 1 | 2 | 3 } {
  const sess = createInitialSessionForMachine({
    id: `ext-${machineId}-${sampleRate}`,
    cassetteId: `cas-ext-${machineId}-${sampleRate}`,
    machineId,
    sampleRate,
  });
  kernel.setDbxEnabled(false);
  kernel.setMonitoringMode('remix');
  kernel.setMasterFader(0.85, true);

  if (machineId === 'fostex-250') {
    kernel.setFostexTrackRecStates(['record', 'safe', 'safe', 'safe']);
    kernel.setChannelState(
      0,
      {
        ...sess.mixer.channels[0],
        inputSelect: 'mic-line',
        recArmed: true,
        busAssignGroup: '1-2',
        pan: -1,
        fader: 0.85,
      },
      true
    );
    return { targetTrack: 0 };
  }
  if (machineId === 'yamaha-mt44') {
    const ext = JSON.parse(
      JSON.stringify(sess.machineExtensions!['yamaha-mt44']!)
    ) as NonNullable<NonNullable<typeof sess.machineExtensions>['yamaha-mt44']>;
    ext.mt44.tracks[0].mode = 'rec';
    ext.mt44.tracks[0].recLevel = 0.85;
    const mm30 = ext.mm30 as unknown as {
      channels: Array<{ inputSource: string; fader: number }>;
    };
    mm30.channels[0].inputSource = 'mic-line';
    mm30.channels[0].fader = 0.85;
    kernel.applyYamahaMt44Extension(ext);
    return { targetTrack: 0 };
  }
  if (machineId === 'clarion-5500') {
    const ext = JSON.parse(
      JSON.stringify(sess.machineExtensions!['clarion-5500']!)
    ) as NonNullable<NonNullable<typeof sess.machineExtensions>['clarion-5500']>;
    ext.xd5500.powerOn = true;
    ext.xd5500.channels[0].mode = 'rec';
    ext.xd5500.channels[0].inputOutputLevel = 0.85;
    ext.xa5500.channels[0].inputSource = 'mic-line';
    ext.xa5500.channels[0].fader = 0.85;
    kernel.applyClarion5500Extension(ext, true);
    return { targetTrack: 0 };
  }
  if (machineId === 'fostex-x15') {
    const ext = JSON.parse(
      JSON.stringify(sess.machineExtensions!['fostex-x15']!)
    ) as NonNullable<NonNullable<typeof sess.machineExtensions>['fostex-x15']>;
    ext.channels[0].inputSelect = 'line';
    ext.channels[0].fader = 0.85;
    ext.channels[0].recAssign = 1;
    kernel.applyFostexX15Extension(ext, true);
    return { targetTrack: 0 };
  }
  if (machineId === 'cutec-mr402') {
    const ext = JSON.parse(
      JSON.stringify(sess.machineExtensions!['cutec-mr402']!)
    ) as NonNullable<NonNullable<typeof sess.machineExtensions>['cutec-mr402']>;
    ext.powerOn = true;
    ext.cassetteInserted = true;
    ext.channels[0].status = 'record';
    ext.channels[0].recordLevel = 0.85;
    ext.channels[0].inputSource = 'line';
    kernel.applyCutecMr402Extension(ext, true);
    return { targetTrack: 0 };
  }

  kernel.setRecordingMode('sync');
  kernel.setChannelState(
    0,
    {
      ...sess.mixer.channels[0],
      inputSelect: 'mic-line',
      trimDb: 0,
      fader: 0.85,
      pan: -1,
      busLAssign: 1,
      busRAssign: 'off',
      ...(machineId === 'tascam-246' ? { pgmAssign: [true, false, false, false] } : {}),
      recArmed: true,
    },
    true
  );
  return { targetTrack: 0 };
}

function buildWorkletInternalBounceInit(
  sampleRate: SessionSampleRate,
  recordCompensationSamples: number,
  universalRouting?: UniversalRoutingGraphConfig
): Extract<WorkletInboundMessage, { type: 'initState' }> {
  const sess = createInitialSessionForMachine({
    id: `wl-ib-${sampleRate}`,
    cassetteId: `cas-wl-ib-${sampleRate}`,
    machineId: 'tascam-244',
    sampleRate,
  });
  const hw = resolveMachineHardwareConfig('tascam-244').hardwareConfig;
  return {
    type: 'initState',
    machineId: 'tascam-244',
    sampleRate,
    totalLengthMeters: getCassettePhysicalLengthMetersForFormat(
      hw.cassette.defaultLengthCode,
      hw.cassette.defaultFormatSpec
    ),
    channels: sess.mixer.channels.map((c, idx) => ({
      ...c,
      inputSelect: idx === 0 ? 'tape' : 'off',
      trimDb: 0,
      fader: idx === 0 ? 0.85 : 0,
      pan: 1,
      busLAssign: 'off',
      busRAssign: idx === 0 ? (2 as const) : ('off' as const),
      recArmed: idx === 0,
    })),
    recordingMode: 'sync',
    monitoringMode: 'remix',
    dbxEnabled: false,
    masterFader: 0.85,
    auxReturnGain: 0,
    auxLoopback: false,
    phonesLevel: 0,
    availablePhysicalInputs: 4,
    cassetteProfile: {
      formulationId: 'tdk-sa',
      biasOffset: 0.5,
      coercivityRetention: 1,
      defects: [],
    },
    transportSnapshot: sess.transport,
    universalRouting: universalRouting ?? sess.universalRouting!,
    recordCompensationSamples,
    perInputDelaySamples: [0, 0, 0, 0, 0, 0],
  };
}

describe('Auditoría y Corrección: Compensación de E/S externa en bounce interno', () => {
  beforeEach(() => {
    window.localStorage.removeItem(LATENCY_CALIBRATION_STORAGE_KEY);
  });

  afterEach(() => {
    window.localStorage.removeItem(LATENCY_CALIBRATION_STORAGE_KEY);
  });

  it('1 y 2. Bounce interno con latencia física, residual de loopback, calibración manual y SRC configurados: compensación externa = 0 a 44,1 kHz y 48 kHz', async () => {
    const cases: Array<{ projectRate: SessionSampleRate; deviceRate: number }> = [
      { projectRate: 44100, deviceRate: 44100 },
      { projectRate: 48000, deviceRate: 48000 },
      { projectRate: 44100, deviceRate: 48000 },
      { projectRate: 48000, deviceRate: 44100 },
    ];

    for (const { projectRate, deviceRate } of cases) {
      const mockCtx = {
        state: 'running' as AudioContextState,
        sampleRate: deviceRate,
        baseLatency: 0.008, // 8 ms
        outputLatency: 0.012, // 12 ms
      } as unknown as AudioContext;

      const calMap = new Map<string, DeviceLatencyCalibrationEntry>([
        [
          'usb-dev',
          {
            deviceId: 'usb-dev',
            deviceLabel: 'USB Interface',
            residualIoOffsetMs: 14.5,
            manualTrimMs: 5.5,
            calibrationMethod: 'loopback',
            measuredRoundTripMs: 39.5,
            measuredAtSampleRate: deviceRate,
            updatedAtIso: '2026-12-16T00:00:00.000Z',
          },
        ],
      ]);

      const plan = computeAudioLatencyPlan({
        ctx: mockCtx,
        backend: 'audioworklet',
        deviceSampleRate: deviceRate,
        sessionSampleRate: projectRate,
        profileSpec: resolvePerformanceProfile('low-latency'),
        pdcLatencySamples: 0,
        limiterLookaheadSamples: 0,
        activeMonitorPlaybackDelaySamples: 0,
        connectedStreams: [
          { channelIndex: 0, deviceId: 'usb-dev', reportedLatencySec: 0.005 },
        ],
        calibrations: calMap,
      });

      // Verify significant physical + residual + manual + SRC compensation is active (~45 ms > 1900 samples)
      expect(plan.recordCompensationSamples).toBeGreaterThan(
        Math.round(0.035 * projectRate)
      );

      const hw = resolveMachineHardwareConfig('tascam-244').hardwareConfig;
      const lenMeters = getCassettePhysicalLengthMetersForFormat(
        hw.cassette.defaultLengthCode,
        hw.cassette.defaultFormatSpec
      );
      const core = new WorkletProcessorCore(
        deviceRate,
        () => {},
        lenMeters,
        'tascam-244',
        { projectSampleRate: projectRate }
      );
      core.handleMessage(
        buildWorkletInternalBounceInit(projectRate, plan.recordCompensationSamples)
      );

      const burstStart = Math.round(0.25 * projectRate);
      const burst = createBurst(projectRate, 192, 0.5);
      const tape = core.getTape();
      tape.writeBlock(0, burstStart, burst, burst.length);

      core.handleMessage({ type: 'record' });
      const bs = 128;
      const zero = new Float32Array(bs);
      const outL = new Float32Array(bs);
      const outR = new Float32Array(bs);
      const blocks = Math.ceil((0.55 * deviceRate) / bs);
      for (let b = 0; b < blocks; b++) {
        core.process([zero, zero], outL, outR, bs);
      }
      core.handleMessage({ type: 'stop' });

      const sliceStart = burstStart - 300;
      const sliceLen = 2800;
      const srcSlice = new Float32Array(sliceLen);
      const dstSlice = new Float32Array(sliceLen);
      tape.readBlock(0, sliceStart, srcSlice, sliceLen);
      tape.readBlock(1, sliceStart, dstSlice, sliceLen);

      const sync = measureTrackEnvelopeOnsetLag(srcSlice, dstSlice, 2200);
      expect(sync.correlation, `${deviceRate}->${projectRate}`).toBeGreaterThan(0.75);
      // Internal magnetic bounce only has tiny analog/head group delay (<= 8 samples),
      // NEVER shifted early by recordCompensationSamples (~1900+ samples).
      expect(Math.abs(sync.lagSamples), `${deviceRate}->${projectRate} lag`).toBeLessThanOrEqual(8);
    }

    // Verify AudioEngine does NOT pull unassigned deviceStreams capture/calibration latency
    // when all mixer channels are set to internal ('tape' / 'off').
    const eng = new AudioEngine(undefined, { machineId: 'tascam-244', sampleRate: 48000 });
    try {
      const sessCh = eng.getSnapshot().session.mixer.channels;
      eng.updateChannel(0, { ...sessCh[0], inputSelect: 'tape', audioInputDeviceId: 'usb-ext-dev' });
      eng.updateChannel(1, { ...sessCh[1], inputSelect: 'off' });

      const devStreamsMap = (
        eng as unknown as {
          deviceStreams: Map<string, Record<string, unknown>>;
        }
      ).deviceStreams;
      devStreamsMap.set('usb-ext-dev', {
        deviceId: 'usb-ext-dev',
        trackLabel: 'USB Ext Studio',
        trackSettings: { latency: 0.015, deviceId: 'usb-ext-dev', channelCount: 2 },
        channelCount: 2,
        stream: { getTracks: () => [] },
        source: { connect() {}, disconnect() {} },
        splitter: { connect() {}, disconnect() {} },
      });
      eng.setDeviceLatencyManualTrim('usb-ext-dev', 6.5, 'USB Ext Studio');

      const bouncePlan = eng.recomputeAndPushLatencyCompensation(true);
      expect(bouncePlan.breakdown.reportedCaptureLatencyMs).toBe(0);
      expect(bouncePlan.breakdown.manualTrimMs).toBe(0);

      // Switching Ch 0 back to external mic-line immediately picks up usb-ext-dev latency + trim
      eng.updateChannel(0, { ...sessCh[0], inputSelect: 'mic-line', audioInputDeviceId: 'usb-ext-dev' });
      const extPlan = eng.recomputeAndPushLatencyCompensation(true);
      expect(extPlan.breakdown.reportedCaptureLatencyMs).toBeCloseTo(15, 2);
      expect(extPlan.breakdown.manualTrimMs).toBeCloseTo(6.5, 2);

      // Even after explicitly binding usb-ext-dev via setChannelAudioInput, arming an internal bounce
      // (all channels tape/off + track armed) drops external capture latency and trim back to 0.
      await eng.setChannelAudioInput(0, 'usb-ext-dev', 1);
      eng.updateChannel(0, { ...sessCh[0], inputSelect: 'tape', audioInputDeviceId: 'usb-ext-dev', recArmed: true, busRAssign: 2 });
      const armedBouncePlan = eng.recomputeAndPushLatencyCompensation(true);
      expect(armedBouncePlan.breakdown.reportedCaptureLatencyMs).toBe(0);
      expect(armedBouncePlan.breakdown.manualTrimMs).toBe(0);
    } finally {
      eng.dispose();
    }
  });

  it('3 y 4. Bounce interno conserva PDC, inserts atravesados y lookahead (brickwall-limiter y soft-limiter) a 44,1 kHz y 48 kHz', () => {
    const sampleRates: SessionSampleRate[] = [44100, 48000];
    const hw = resolveMachineHardwareConfig('tascam-244').hardwareConfig;
    const lenMeters = getCassettePhysicalLengthMetersForFormat(
      hw.cassette.defaultLengthCode,
      hw.cassette.defaultFormatSpec
    );

    for (const sr of sampleRates) {
      const externalComp = Math.round(0.025 * sr); // 25 ms external comp MUST be ignored
      const expectedBrickwallLookahead = Math.max(8, Math.round(sr * 0.002)); // 88 @ 44.1k, 96 @ 48k
      const expectedSoftLookahead = Math.round(sr * 0.003); // 3 ms -> 132 @ 44.1k, 144 @ 48k

      // 4A) Traversed inserts + lookahead (brickwall-limiter at tape-1:tape-playback + soft-limiter lookahead at ch-1:post-eq)
      {
        const sess = createInitialSessionForMachine({
          id: `ib-ins-${sr}`,
          cassetteId: `cas-ib-ins-${sr}`,
          machineId: 'tascam-244',
          sampleRate: sr,
        });
        let cfg = withPointInsertConfigured(
          sess.universalRouting!,
          'tape-1:tape-playback',
          'slot-tp1-brick',
          'brickwall-limiter'
        );
        cfg = withSlotConfigured(
          cfg,
          'slot-ch1-posteq-1',
          'soft-limiter',
          false,
          { lookaheadMs: 3 }
        );

        const tape = new SparseTapeMedium(
          lenMeters,
          hw.tapeSpeed.nominalSpeedMetersPerSec,
          sr,
          4
        );
        const transport = new TransportEngine(
          lenMeters,
          hw.transport,
          hw.cassette.defaultFormatSpec,
          extractTransportControls(hw.controls)
        );
        const kernel = new Tascam244DspKernel(sr, tape, transport, hw);
        configureMachineForInternalBounce('tascam-244', kernel, sr, cfg);
        kernel.setRecordCompensationSamples(externalComp);

        const pulseIdx = Math.round(0.25 * sr);
        // Short low-level impulse (0.04) traverses lookahead & insert buffers linearly without compression skewing centroid
        const shortImp = createBurst(sr, 24, 0.04);
        tape.writeBlock(0, pulseIdx, shortImp, shortImp.length);

        transport.pressRecord();
        const zero = new Float32Array(128);
        const outL = new Float32Array(128);
        const outR = new Float32Array(128);
        const blocks = Math.ceil((0.5 * sr) / 128);
        for (let b = 0; b < blocks; b++) {
          kernel.processBlock({ inputs: [zero, zero], outputs: [outL, outR], blockSize: 128 });
        }

        const srcPeak = findSignalPeakSample(tape, 0, pulseIdx - 20, pulseIdx + 40);
        const dstPeak = findSignalPeakSample(tape, 1, pulseIdx - 1200, pulseIdx + 600);
        const expectedDelay = expectedBrickwallLookahead + expectedSoftLookahead;
        expect(srcPeak.peak).toBeGreaterThan(0.01);
        expect(dstPeak.peak).toBeGreaterThan(0.005);
        // Peak shifts forward by exact lookahead delay (+220 @ 44.1k, +240 @ 48k), NEVER negative!
        expect(Math.abs(dstPeak.sampleIdx - srcPeak.sampleIdx - expectedDelay)).toBeLessThanOrEqual(24);
        kernel.dispose();
      }

      // 4B) Subgroup PDC preserved during internal bounce:
      // - LineOut/Mixdown output shifts by mainBusCompensatorSamples (expectedBrickwallLookahead)
      // - Clarion XA Master -> XD tape bounce traverses mainBusCompensator + Master and preserves PDC on tape with 0 external comp!
      {
        const sess = createInitialSessionForMachine({
          id: `ib-pdc-${sr}`,
          cassetteId: `cas-ib-pdc-${sr}`,
          machineId: 'tascam-244',
          sampleRate: sr,
        });
        const cfgWithPdc = withSendToSubgroup(
          sess.universalRouting!,
          'channel-1',
          'subgroup-1',
          'brickwall-limiter',
          0.01
        );

        const tape = new SparseTapeMedium(
          lenMeters,
          hw.tapeSpeed.nominalSpeedMetersPerSec,
          sr,
          4
        );
        const transport = new TransportEngine(
          lenMeters,
          hw.transport,
          hw.cassette.defaultFormatSpec,
          extractTransportControls(hw.controls)
        );
        const kernel = new Tascam244DspKernel(sr, tape, transport, hw);
        configureMachineForInternalBounce('tascam-244', kernel, sr, cfgWithPdc);
        kernel.setRecordCompensationSamples(externalComp);

        expect(kernel.routingEngine.getMainBusCompensatorSamples()).toBe(
          expectedBrickwallLookahead
        );

        const pulseIdx = Math.round(0.25 * sr);
        const shortImp = createBurst(sr, 24, 0.04);
        tape.writeBlock(0, pulseIdx, shortImp, shortImp.length);

        transport.pressRecord();
        const zero = new Float32Array(128);
        const outL = new Float32Array(128);
        const outR = new Float32Array(128);
        const lineL = new Float32Array(128);
        const lineR = new Float32Array(128);
        const blocks = Math.ceil((0.5 * sr) / 128);
        const lineCaptureR = new Float32Array(blocks * 128);
        for (let b = 0; b < blocks; b++) {
          kernel.processBlock({
            inputs: [zero, zero],
            outputs: [outL, outR],
            lineOut: [lineL, lineR],
            blockSize: 128,
          });
          lineCaptureR.set(lineR, b * 128);
        }

        const srcPeak = findSignalPeakSample(tape, 0, pulseIdx - 20, pulseIdx + 40);
        let linePeakIdx = -1;
        let linePeakVal = 0;
        for (let s = Math.max(0, pulseIdx - 200); s < Math.min(lineCaptureR.length, pulseIdx + 400); s++) {
          const av = Math.abs(lineCaptureR[s]);
          if (av > linePeakVal) {
            linePeakVal = av;
            linePeakIdx = s;
          }
        }
        expect(srcPeak.peak).toBeGreaterThan(0.01);
        expect(linePeakVal).toBeGreaterThan(0.005);
        expect(
          Math.abs(linePeakIdx - srcPeak.sampleIdx - expectedBrickwallLookahead)
        ).toBeLessThanOrEqual(24);
        kernel.dispose();

        // Also test Clarion XA Master -> XD tape bounce preserving subgroup PDC on the bounced tape track itself!
        const cHw = resolveMachineHardwareConfig('clarion-5500').hardwareConfig;
        const cLen = getCassettePhysicalLengthMetersForFormat(
          cHw.cassette.defaultLengthCode,
          cHw.cassette.defaultFormatSpec
        );
        const cSess = createInitialSessionForMachine({
          id: `ib-pdc-clarion-${sr}`,
          cassetteId: `cas-ib-pdc-clarion-${sr}`,
          machineId: 'clarion-5500',
          sampleRate: sr,
        });
        const cCfgPdc = withSendToSubgroup(
          cSess.universalRouting!,
          'channel-1',
          'subgroup-1',
          'brickwall-limiter',
          0.01
        );
        const cTape = new SparseTapeMedium(
          cLen,
          cHw.tapeSpeed.nominalSpeedMetersPerSec,
          sr,
          4
        );
        const cTransport = new TransportEngine(
          cLen,
          cHw.transport,
          cHw.cassette.defaultFormatSpec,
          extractTransportControls(cHw.controls)
        );
        const cKernel = new Tascam244DspKernel(sr, cTape, cTransport, cHw);
        configureMachineForInternalBounce('clarion-5500', cKernel, sr, cCfgPdc);
        cKernel.setRecordCompensationSamples(externalComp);
        cTape.writeBlock(0, pulseIdx, shortImp, shortImp.length);
        cTransport.pressRecord();
        const cOutL = new Float32Array(128);
        const cOutR = new Float32Array(128);
        for (let b = 0; b < blocks; b++) {
          cKernel.processBlock({
            inputs: [zero, zero, zero, zero],
            outputs: [cOutL, cOutR],
            blockSize: 128,
          });
        }
        const cSrcPeak = findSignalPeakSample(cTape, 0, pulseIdx - 20, pulseIdx + 40);
        const cDstPeak = findSignalPeakSample(cTape, 1, pulseIdx - 1200, pulseIdx + 500);
        expect(cSrcPeak.peak).toBeGreaterThan(0.01);
        expect(cDstPeak.peak).toBeGreaterThan(0.005);
        expect(
          Math.abs(cDstPeak.sampleIdx - cSrcPeak.sampleIdx - expectedBrickwallLookahead)
        ).toBeLessThanOrEqual(32);
        cKernel.dispose();
      }
    }
  });

  it('5, 6 y 7. Grabación externa, monitorización, overdub, punch-in/out y activeTakeLockedRecordCompSamples se mantienen intactos; bounce híbrido respeta pista externa vs interna', () => {
    const sampleRate: SessionSampleRate = 48000;
    const hw = resolveMachineHardwareConfig('tascam-244').hardwareConfig;
    const lenMeters = getCassettePhysicalLengthMetersForFormat(
      hw.cassette.defaultLengthCode,
      hw.cassette.defaultFormatSpec
    );

    // 7A) Live external take freezes activeTakeLockedRecordCompSamples on AudioEngine
    let workletCore: WorkletProcessorCore | null = null;
    const postedMsgs: WorkletInboundMessage[] = [];
    const mockCtx = {
      state: 'running' as AudioContextState,
      sampleRate,
      baseLatency: 0.005,
      outputLatency: 0.005,
      currentTime: 1.0,
      destination: { connect() {}, disconnect() {} },
      audioWorklet: { addModule: async () => {} },
      resume: async () => {},
      close: async () => {},
      createChannelMerger: () => ({ connect() {}, disconnect() {} }),
      createGain: () => ({ gain: { value: 1 }, connect() {}, disconnect() {} }),
      createAnalyser: () => ({ fftSize: 256, getFloatTimeDomainData() {}, connect() {}, disconnect() {} }),
    } as unknown as AudioContext;

    const engine = new AudioEngine(undefined, {
      machineId: 'tascam-244',
      sampleRate,
      createAudioContext: () => mockCtx,
      createWorkletNode: () => {
        const port = {
          onmessage: null,
          postMessage: (m: WorkletInboundMessage) => {
            postedMsgs.push(m);
            workletCore?.handleMessage(m);
          },
        };
        workletCore = new WorkletProcessorCore(sampleRate, () => {}, lenMeters, 'tascam-244', {
          projectSampleRate: sampleRate,
        });
        return { port, onprocessorerror: null, connect() {}, disconnect() {} } as unknown as AudioWorkletNode;
      },
    });

    const lockSyncPromise = (async () => {
      await engine.ensureAudioContext();
      const sess = engine.getSnapshot().session;
      // Add master brickwall-limiter to verify monitoring calculation stays intact
      const cfgWithMasterLim = withSlotConfigured(
        sess.universalRouting!,
        'slot-master-3',
        'brickwall-limiter'
      );
      engine.updateUniversalRouting(cfgWithMasterLim);
      engine.updateChannel(0, {
        ...sess.mixer.channels[0],
        inputSelect: 'mic-line',
        busLAssign: 1,
        recArmed: true,
      });
      engine.setMonitoringMode('remix');
      const diagBefore = engine.getConnectionDiagnostics().audioEngine.latencyBreakdown;
      expect(diagBefore.limiterLookaheadSamples).toBe(96);
      expect(diagBefore.activeMonitorPlaybackDelaySamples).toBe(96);
      expect(diagBefore.monitoringOneWayMs).toBeGreaterThan(0);

      await engine.startOrPunchInRecord(true);
      const lockedSamples = (
        engine as unknown as { activeTakeLockedRecordCompSamples: number | null }
      ).activeTakeLockedRecordCompSamples;
      expect(lockedSamples).not.toBeNull();
      expect(lockedSamples!).toBeGreaterThan(0);

      // Mutate manual calibration mid-take -> frozen lock MUST NOT change mid-take
      engine.setDeviceLatencyManualTrim('default', 25, 'USB Slow');
      const lockedAfterTrim = (
        engine as unknown as { activeTakeLockedRecordCompSamples: number | null }
      ).activeTakeLockedRecordCompSamples;
      expect(lockedAfterTrim).toBe(lockedSamples);
      await engine.stop();
    })();

    return lockSyncPromise.then(() => {
      engine.dispose();

      // 7B) Kernel-level Hybrid Bounce + Punch-in guard + Overdub check
      const tape = new SparseTapeMedium(
        lenMeters,
        hw.tapeSpeed.nominalSpeedMetersPerSec,
        sampleRate,
        4
      );
      const transport = new TransportEngine(
        lenMeters,
        hw.transport,
        hw.cassette.defaultFormatSpec,
        extractTransportControls(hw.controls)
      );
      const kernel = new Tascam244DspKernel(sampleRate, tape, transport, hw);
      const compSamples = 800;
      const sess = createInitialSessionForMachine({
        id: 'hybrid-sync',
        cassetteId: 'cas-hybrid-sync',
        machineId: 'tascam-244',
        sampleRate,
      });

      // Pre-record marker prior to punch-in at 0.20s (9600 samples)
      const punchIdx = Math.round(0.2 * sampleRate);
      for (let s = punchIdx - 1200; s < punchIdx + 200; s++) {
        tape.writeSample(1, s, 0.31);
        tape.writeSample(2, s, 0.31);
      }
      // Track 0 has internal bounce pulse at 0.30s (14400)
      const pulseIdx = Math.round(0.3 * sampleRate);
      const burst = createBurst(sampleRate, 128, 0.5);
      tape.writeBlock(0, pulseIdx, burst, burst.length);

      // Track 1 (Bus R=2) receives PURE internal tape CH1 ('tape'), while Track 2 (Bus L=3) receives EXTERNAL live CH3 ('mic-line')
      kernel.setMonitoringMode('remix');
      kernel.setRecordingMode('sync');
      kernel.setChannelState(
        0,
        {
          ...sess.mixer.channels[0],
          inputSelect: 'tape',
          fader: 0.85,
          pan: 1,
          busLAssign: 'off',
          busRAssign: 2,
          recArmed: true,
        },
        true
      );
      kernel.setChannelState(
        2,
        {
          ...sess.mixer.channels[2],
          inputSelect: 'mic-line',
          fader: 0.85,
          pan: -1,
          busLAssign: 3,
          busRAssign: 'off',
          recArmed: true,
        },
        true
      );
      kernel.setRecordCompensationSamples(compSamples);

      transport.seekToMeters(0.2 * hw.tapeSpeed.nominalSpeedMetersPerSec);
      transport.pressRecord();

      const bs = 128;
      const zero = new Float32Array(bs);
      const in2 = new Float32Array(bs);
      const outL = new Float32Array(bs);
      const outR = new Float32Array(bs);
      const nomSpeed = hw.tapeSpeed.nominalSpeedMetersPerSec;
      const arrivalIdx = pulseIdx + compSamples;

      for (let b = 0; b < 140; b++) {
        const startPos = Math.round((transport.getSnapshot().positionMeters / nomSpeed) * sampleRate);
        in2.fill(0);
        for (let i = 0; i < bs; i++) {
          const curIdx = startPos + i;
          const k = curIdx - arrivalIdx;
          if (k >= 0 && k < burst.length) {
            in2[i] = burst[k];
          }
        }
        kernel.processBlock({
          inputs: [zero, zero, in2, zero],
          outputs: [outL, outR],
          blockSize: bs,
        });
      }

      // Punch-in guard: pre-punch audio before 0.20s untouched on BOTH tracks
      for (let s = punchIdx - 1000; s < punchIdx - 10; s++) {
        expect(tape.readSample(1, s)).toBeCloseTo(0.31, 5);
        expect(tape.readSample(2, s)).toBeCloseTo(0.31, 5);
      }

      // Track 1 (internal bounce) lands at pulseIdx (ZERO external comp)
      const peakInternal = findSignalPeakSample(tape, 1, pulseIdx - 80, pulseIdx + 80);
      expect(peakInternal.peak).toBeGreaterThan(0.02);
      expect(Math.abs(peakInternal.sampleIdx - pulseIdx)).toBeLessThanOrEqual(70);

      // Track 2 (external overdub arriving at pulseIdx + compSamples) ALSO lands at pulseIdx (external comp ACTIVE!)
      const peakExternal = findSignalPeakSample(tape, 2, pulseIdx - 80, pulseIdx + 80);
      expect(peakExternal.peak).toBeGreaterThan(0.02);
      expect(Math.abs(peakExternal.sampleIdx - pulseIdx)).toBeLessThanOrEqual(70);
      kernel.dispose();
    });
  });

  it('8. Paridad entre AudioWorklet, ScriptProcessor fallback y AudioEngine.bounceTracks en bounce interno (44,1 kHz y 48 kHz)', async () => {
    const sampleRates: SessionSampleRate[] = [44100, 48000];

    for (const sr of sampleRates) {
      const compSamples = Math.round(0.022 * sr); // ~22 ms external comp
      const pulseIdx = Math.round(0.25 * sr);
      const burst = createBurst(sr, 128, 0.5);

      // A) AudioWorklet (WorkletProcessorCore)
      const hw = resolveMachineHardwareConfig('tascam-244').hardwareConfig;
      const lenMeters = getCassettePhysicalLengthMetersForFormat(
        hw.cassette.defaultLengthCode,
        hw.cassette.defaultFormatSpec
      );
      const wlCore = new WorkletProcessorCore(sr, () => {}, lenMeters, 'tascam-244', {
        projectSampleRate: sr,
      });
      wlCore.handleMessage(buildWorkletInternalBounceInit(sr, compSamples));
      wlCore.getTape().writeBlock(0, pulseIdx, burst, burst.length);
      wlCore.handleMessage({ type: 'record' });
      const zero = new Float32Array(128);
      const outL = new Float32Array(128);
      const outR = new Float32Array(128);
      const wlBlocks = Math.ceil((0.5 * sr) / 128);
      for (let b = 0; b < wlBlocks; b++) {
        wlCore.process([zero, zero], outL, outR, 128);
      }
      const wlSliceStart = pulseIdx - 256;
      const wlSrc = new Float32Array(1536);
      const wlDst = new Float32Array(1536);
      wlCore.getTape().readBlock(0, wlSliceStart, wlSrc, 1536);
      wlCore.getTape().readBlock(1, wlSliceStart, wlDst, 1536);
      const wlSync = measureTrackEnvelopeOnsetLag(wlSrc, wlDst, 1200);

      // B) ScriptProcessor fallback inside AudioEngine (addModule rejects -> attachScriptProcessorFallback executes onaudioprocess)
      let capturedScriptProc: {
        onaudioprocess: ((ev: {
          inputBuffer: { numberOfChannels: number; getChannelData: (c: number) => Float32Array };
          outputBuffer: { getChannelData: (c: number) => Float32Array };
        }) => void) | null;
      } | null = null;
      const fallbackCtx = {
        sampleRate: sr,
        state: 'running' as AudioContextState,
        baseLatency: 0.01,
        outputLatency: 0.012,
        currentTime: 1.0,
        destination: { connect() {}, disconnect() {} },
        audioWorklet: {
          addModule: async () => {
            throw new Error('Force ScriptProcessor fallback');
          },
        },
        resume: async () => {},
        close: async () => {},
        createChannelMerger: () => ({ connect() {}, disconnect() {} }),
        createGain: () => ({ gain: { value: 1 }, connect() {}, disconnect() {} }),
        createAnalyser: () => ({ fftSize: 256, getFloatTimeDomainData() {}, connect() {}, disconnect() {} }),
        createScriptProcessor: vi.fn(() => {
          const sp = {
            connect() {},
            disconnect() {},
            channelCount: 6,
            channelCountMode: 'explicit',
            channelInterpretation: 'discrete',
            onaudioprocess: null,
          };
          capturedScriptProc = sp;
          return sp;
        }),
      } as unknown as AudioContext;

      const fbEngine = new AudioEngine(undefined, {
        machineId: 'tascam-244',
        sampleRate: sr,
        createAudioContext: () => fallbackCtx,
      });

      try {
        await fbEngine.ensureAudioContext();
        expect(fbEngine.getConnectionDiagnostics().audioEngine.backend).toBe(
          'scriptprocessor-fallback'
        );
        expect(capturedScriptProc).not.toBeNull();

        // Write source burst onto Track 0, configure Track 0 ('tape' -> Bus R 2) -> Track 1 bounce
        const fbTape = fbEngine.getTapeMedium();
        fbTape.writeBlock(0, pulseIdx, burst, burst.length);
        const sess = fbEngine.getSnapshot().session;
        fbEngine.updateChannel(0, {
          ...sess.mixer.channels[0],
          inputSelect: 'tape',
          fader: 0.85,
          pan: 1,
          busLAssign: 'off',
          busRAssign: 2,
          recArmed: true,
        });
        fbEngine.updateChannel(1, {
          ...sess.mixer.channels[1],
          inputSelect: 'off',
          fader: 0,
          busLAssign: 'off',
          busRAssign: 'off',
          recArmed: false,
        });
        // Add manual trim so fallback plan has large external recordCompensationSamples
        fbEngine.setDeviceLatencyManualTrim('default', 15, 'Fallback Slow');

        const startRes = await fbEngine.startOrPunchInRecord(true);
        expect(startRes.ok).toBe(true);
        expect(
          fbEngine.getConnectionDiagnostics().audioEngine.latencyBreakdown
            .appliedRecordCompensationSamples
        ).toBeGreaterThan(Math.round(0.02 * sr));

        const fbBlock = resolvePerformanceProfile('balanced').fallbackBufferSize;
        const inEmpty = new Float32Array(fbBlock);
        const fbOutL = new Float32Array(fbBlock);
        const fbOutR = new Float32Array(fbBlock);
        const fakeEv = {
          inputBuffer: {
            numberOfChannels: 2,
            getChannelData: () => inEmpty,
          },
          outputBuffer: {
            getChannelData: (c: number) => (c === 0 ? fbOutL : fbOutR),
          },
        };
        const fbBlocks = Math.ceil((0.5 * sr) / fbBlock);
        for (let b = 0; b < fbBlocks; b++) {
          capturedScriptProc!.onaudioprocess!(fakeEv);
        }

        const fbSrc = new Float32Array(1536);
        const fbDst = new Float32Array(1536);
        fbTape.readBlock(0, wlSliceStart, fbSrc, 1536);
        fbTape.readBlock(1, wlSliceStart, fbDst, 1536);
        const fbSync = measureTrackEnvelopeOnsetLag(fbSrc, fbDst, 1200);

        // C) Offline AudioEngine.bounceTracks
        const offEngine = new AudioEngine(undefined, { machineId: 'tascam-244', sampleRate: sr });
        try {
          const offTape = offEngine.getTapeMedium();
          offTape.writeBlock(0, pulseIdx, burst, burst.length);
          offEngine.setDeviceLatencyManualTrim('default', 25, 'Offline Ignored');
          const offSess = offEngine.getSnapshot().session;
          offSess.tracks[0].recordings.push({
            id: 'off-r1',
            audioAssetId: 'off-a1',
            sourceMachineId: 'tascam-244',
            tapeProfileId: 'tdk-sa',
            speed: 3.75,
            startPosition: 0.1 * hw.tapeSpeed.nominalSpeedMetersPerSec,
            endPosition: 0.5 * hw.tapeSpeed.nominalSpeedMetersPerSec,
            generation: 1,
            recordingLevel: 0,
            dbxEnabled: false,
            eraseState: 'clean',
            recordedAtIso: new Date().toISOString(),
          });
          offEngine.updateChannel(0, {
            ...offSess.mixer.channels[0],
            inputSelect: 'tape',
            fader: 0.85,
            busLAssign: 'off',
            busRAssign: 2,
          });
          const bRes = offEngine.bounceTracks([0], 1);
          expect(bRes.ok).toBe(true);
          const offSrc = new Float32Array(1536);
          const offDst = new Float32Array(1536);
          offTape.readBlock(0, wlSliceStart, offSrc, 1536);
          offTape.readBlock(1, wlSliceStart, offDst, 1536);
          const offSync = measureTrackEnvelopeOnsetLag(offSrc, offDst, 1200);

          expect(wlSync.correlation).toBeGreaterThan(0.75);
          expect(fbSync.correlation).toBeGreaterThan(0.75);
          expect(offSync.correlation).toBeGreaterThan(0.75);
          expect(Math.abs(wlSync.lagSamples)).toBeLessThanOrEqual(8);
          expect(Math.abs(fbSync.lagSamples)).toBeLessThanOrEqual(8);
          expect(Math.abs(offSync.lagSamples)).toBeLessThanOrEqual(8);
          // Strict parity across all three paths
          expect(Math.abs(wlSync.lagSamples - fbSync.lagSamples)).toBeLessThanOrEqual(3);
          expect(Math.abs(wlSync.lagSamples - offSync.lagSamples)).toBeLessThanOrEqual(4);
        } finally {
          await offEngine.dispose();
        }
      } finally {
        await fbEngine.dispose();
      }
    }
  });

  it(
    '9 y 10. Todos los 8 modelos (44,1 kHz y 48 kHz): bounce interno ignora compensación externa mientras grabación externa la aplica normalmente',
    { timeout: 25000 },
    () => {
    const sampleRates: SessionSampleRate[] = [44100, 48000];

    for (const sr of sampleRates) {
      const compSamples = Math.round(0.02 * sr); // 20 ms (~882 @ 44.1k, 960 @ 48k)
      const pulseIdx = Math.round(0.25 * sr);
      const burst = createBurst(sr, 32, 0.5);

      for (const machineId of ALL_EIGHT_MODELS) {
        const hw = resolveMachineHardwareConfig(machineId).hardwareConfig;
        const lenMeters = getCassettePhysicalLengthMetersForFormat(
          hw.cassette.defaultLengthCode,
          hw.cassette.defaultFormatSpec
        );

        // 10A) Internal bounce with compSamples > 0 -> impulse MUST align around pulseIdx, NOT pulseIdx - compSamples
        {
          const tape = new SparseTapeMedium(
            lenMeters,
            hw.tapeSpeed.nominalSpeedMetersPerSec,
            sr,
            4
          );
          const transport = new TransportEngine(
            lenMeters,
            hw.transport,
            hw.cassette.defaultFormatSpec,
            extractTransportControls(hw.controls)
          );
          const kernel = new Tascam244DspKernel(sr, tape, transport, hw);
          const { sourceTrack, targetTrack } = configureMachineForInternalBounce(
            machineId,
            kernel,
            sr
          );
          tape.writeBlock(sourceTrack, pulseIdx, burst, burst.length);
          kernel.setRecordCompensationSamples(compSamples);
          transport.pressRecord();

          const zero = new Float32Array(128);
          const outL = new Float32Array(128);
          const outR = new Float32Array(128);
          const blocks = Math.ceil((0.45 * sr) / 128);
          for (let b = 0; b < blocks; b++) {
            kernel.processBlock({
              inputs: [zero, zero, zero, zero],
              outputs: [outL, outR],
              blockSize: 128,
            });
          }

          // Check nothing was pre-shifted to pulseIdx - compSamples!
          const earlyShifted = findSignalPeakSample(
            tape,
            targetTrack,
            pulseIdx - compSamples - 100,
            pulseIdx - Math.floor(compSamples / 2)
          );
          expect(
            earlyShifted.peak,
            `${machineId}@${sr} internal bounce must NOT pre-shift by external comp`
          ).toBeLessThan(0.005);

          // Check bounced signal landed around pulseIdx (unshifted modulo minor analog group delay)
          const bounced = findSignalPeakSample(
            tape,
            targetTrack,
            pulseIdx - 120,
            pulseIdx + 240
          );
          expect(
            bounced.peak,
            `${machineId}@${sr} internal bounce peak on target track ${targetTrack}`
          ).toBeGreaterThan(0.01);
          expect(
            Math.abs(bounced.sampleIdx - pulseIdx),
            `${machineId}@${sr} internal bounce alignment`
          ).toBeLessThanOrEqual(110);

          kernel.dispose();
        }

        // 10B) External recording with compSamples > 0 -> ADC arrival at pulseIdx + compSamples lands at pulseIdx
        {
          const tape = new SparseTapeMedium(
            lenMeters,
            hw.tapeSpeed.nominalSpeedMetersPerSec,
            sr,
            4
          );
          const transport = new TransportEngine(
            lenMeters,
            hw.transport,
            hw.cassette.defaultFormatSpec,
            extractTransportControls(hw.controls)
          );
          const kernel = new Tascam244DspKernel(sr, tape, transport, hw);
          const { targetTrack } = configureMachineForExternalRecord(machineId, kernel, sr);
          kernel.setRecordCompensationSamples(compSamples);
          transport.pressRecord();

          const in0 = new Float32Array(128);
          const outL = new Float32Array(128);
          const outR = new Float32Array(128);
          const nomSpeed = hw.tapeSpeed.nominalSpeedMetersPerSec;
          const arrivalIdx = pulseIdx + compSamples;
          const blocks = Math.ceil((0.48 * sr) / 128);
          for (let b = 0; b < blocks; b++) {
            const startPos = Math.round(
              (transport.getSnapshot().positionMeters / nomSpeed) * sr
            );
            in0.fill(0);
            for (let i = 0; i < 128; i++) {
              const curIdx = startPos + i;
              const k = curIdx - arrivalIdx;
              if (k >= 0 && k < burst.length) {
                in0[i] = burst[k];
              }
            }
            kernel.processBlock({
              inputs: [in0],
              outputs: [outL, outR],
              blockSize: 128,
            });
          }

          const recorded = findSignalPeakSample(
            tape,
            targetTrack,
            pulseIdx - 120,
            pulseIdx + 240
          );
          expect(
            recorded.peak,
            `${machineId}@${sr} external rec peak`
          ).toBeGreaterThan(0.01);
          expect(
            Math.abs(recorded.sampleIdx - pulseIdx),
            `${machineId}@${sr} external rec alignment`
          ).toBeLessThanOrEqual(80);
          kernel.dispose();
        }
      }
    }
  });
});
