import { describe, expect, it, vi } from 'vitest';
import { AudioEngine } from '../../engine/AudioEngine';
import type { MachineId } from '../../machines/Machine';
import { BUILTIN_MACHINE_IDS, resolveMachineHardwareConfig } from '../../machines/MachineRegistry';
import {
  CaseMidiControllerBridge,
  type CaseMidiEngineActions,
} from '../../midi/MidiControllerBridge';
import {
  AUTOMATION_CONTRACT_VERSION,
  AUTOMATION_TOUCH_RETURN_MAX_SECONDS,
  AUTOMATION_TOUCH_RETURN_MIN_SECONDS,
  type AutomationMode,
  type AutomationTargetKey,
  type CaseAutomationState,
  clampTouchReturnSeconds,
  clearTransientAutomationCaptureState,
  createDefaultAutomationState,
  denormalizeAutomationValue,
  getEffectiveAutomationModeWithSource,
  normalizeAutomationValue,
  resolveAutomationInterpolation,
  resolveAutomationStateForOfflinePlayback,
} from '../../session/AutomationContract';
import {
  AutomationCurveEvaluator,
  describeAutomationTarget,
  isAutomationTargetSupportedForSession,
  isLaneReadingForMode,
  listAutomatableTargetsForSession,
  sanitizeCaseAutomationState,
  upsertAutomationPoint,
} from '../../session/CaseAutomation';
import { createInitialSessionForMachine, normalizeLoadedSession } from '../../session/Session';

function createMockAudioContext(): AudioContext {
  const makeNode = () => ({ connect: () => {}, disconnect: () => {} });
  return {
    sampleRate: 48000,
    currentTime: 0,
    state: 'running' as AudioContextState,
    destination: makeNode(),
    resume: async () => {},
    close: async () => {},
    createChannelMerger: () => ({ ...makeNode(), channelInterpretation: 'discrete' }),
    createGain: () => ({
      ...makeNode(),
      channelCount: 1,
      channelCountMode: 'explicit',
      channelInterpretation: 'discrete',
    }),
    createScriptProcessor: () => ({ ...makeNode(), onaudioprocess: null }),
  } as unknown as AudioContext;
}

function seedShortTone(engine: AudioEngine, durationSeconds = 2.0, freqHz = 440): void {
  const tape = engine.getTapeMedium();
  const sampleRate = engine.getSnapshot().session.sampleRate;
  const totalSamples = Math.floor(sampleRate * durationSeconds);
  for (let i = 0; i < totalSamples; i++) {
    const val = Math.sin((2 * Math.PI * freqHz * i) / sampleRate) * 0.35;
    tape.writeSample(0, i, val);
  }
  const endMeters = (totalSamples / sampleRate) * 0.047625;
  const sess = engine.getSnapshot().session;
  const ch1 = sess.mixer.channels[0];
  engine.updateChannel(0, { ...ch1, inputSelect: 'tape', fader: 0.85, pan: 0, mute: false });
  engine.setMasterFader(0.8);
  // Registrar región corta para acotar el rango del mixdown y mantener ejecución rápida
  sess.tracks[0].recordings.push({
    id: `rec-contract-${Date.now()}`,
    startPosition: 0,
    endPosition: endMeters,
    audioAssetId: `asset-contract-${Date.now()}`,
    generation: 1,
    sourceMachineId: sess.machineId,
    tapeProfileId: 'tdk-sa-90',
    recordingLevel: 0.85,
    speed: 1.875,
    dbxEnabled: false,
    eraseState: 'clean',
    recordedAtIso: new Date().toISOString(),
  });
}

describe('C.A.S.E. Etapa 3 — Contrato Común de Automatización', () => {
  it('formaliza precedencia exacta (Lane > Channel > Global) y transición determinista de los 5 modos', () => {
    let state: CaseAutomationState = {
      ...createDefaultAutomationState(),
      enabled: true,
      globalMode: 'read',
      channelConfigs: {
        '1': { enabled: true, mode: 'touch' },
        '2': { enabled: false, mode: 'write' },
      },
      touchedTargets: { 'ch:1:fader': true },
      latchedTargets: { 'ch:3:fader': true },
    };
    state = upsertAutomationPoint(state, 'ch:1:fader', 0, 0.4);
    state = upsertAutomationPoint(state, 'ch:1:pan', 0, 0.25);
    state = upsertAutomationPoint(state, 'ch:2:fader', 0, 0.7);
    state = upsertAutomationPoint(state, 'ch:3:fader', 0, 0.6);

    // Canal 1 con modo touch + tocado -> no lee curva; ch:1:pan sin tocar sí lee
    expect(getEffectiveAutomationModeWithSource(state, 'ch:1:fader')).toEqual({
      enabled: true,
      mode: 'touch',
      source: 'channel',
    });
    expect(
      isLaneReadingForMode(
        state.enabled,
        state.globalMode,
        state.lanes[0],
        true,
        state.channelConfigs,
        false
      )
    ).toBe(false);
    expect(
      isLaneReadingForMode(
        state.enabled,
        state.globalMode,
        state.lanes[1],
        false,
        state.channelConfigs,
        false
      )
    ).toBe(true);

    // Lane override ('read') prevalece sobre canal ('touch')
    const laneForcedRead = { ...state.lanes[0], mode: 'read' as const };
    expect(getEffectiveAutomationModeWithSource(state, 'ch:1:fader', laneForcedRead)).toEqual({
      enabled: true,
      mode: 'read',
      source: 'lane',
    });

    // Lane bypassed y canal deshabilitado cortan precedencia
    const laneBypassed = { ...state.lanes[0], bypassed: true };
    expect(getEffectiveAutomationModeWithSource(state, 'ch:1:fader', laneBypassed).source).toBe(
      'lane-bypassed'
    );
    expect(getEffectiveAutomationModeWithSource(state, 'ch:2:fader').source).toBe('channel-disabled');

    // Global off / disabled
    const globalOff = { ...state, globalMode: 'off' as const };
    expect(getEffectiveAutomationModeWithSource(globalOff, 'ch:3:fader')).toEqual({
      enabled: false,
      mode: 'off',
      source: 'global',
    });
    const globalDisabled = { ...state, enabled: false };
    expect(getEffectiveAutomationModeWithSource(globalDisabled, 'ch:1:fader', laneForcedRead)).toEqual(
      {
        enabled: false,
        mode: 'off',
        source: 'global-disabled',
      }
    );

    // Modo LATCH retenido suspende lectura solo para el parámetro latched
    const ch3Latch = { ...state.lanes[3], mode: 'latch' as const };
    expect(
      isLaneReadingForMode(true, 'read', ch3Latch, false, state.channelConfigs, true)
    ).toBe(false);
    expect(
      isLaneReadingForMode(true, 'read', ch3Latch, false, state.channelConfigs, false)
    ).toBe(true);
  });

  it('unifica límites touchReturnSeconds [0.02..4.0] y cierra LATCH/TOUCH al pausar, rebobinar o buscar', async () => {
    const engine = new AudioEngine(undefined, {
      machineId: 'tascam-244',
      createAudioContext: createMockAudioContext,
    });

    const low = engine.setAutomationTouchReturnSeconds(0.001);
    const high = engine.setAutomationTouchReturnSeconds(12.0);
    expect(low.touchReturnSeconds).toBe(AUTOMATION_TOUCH_RETURN_MIN_SECONDS);
    expect(high.touchReturnSeconds).toBe(AUTOMATION_TOUCH_RETURN_MAX_SECONDS);
    expect(clampTouchReturnSeconds(Number.NaN)).toBe(0.25);

    // Grabar LATCH en PLAY, hacer seek hacia adelante (retiene) y cerrar con pause()
    engine.setAutomationEnabled(true);
    engine.setAutomationMode('latch');
    await engine.play();
    engine.seekToMeters(0.4);
    const ch1 = engine.getSnapshot().session.mixer.channels[0];
    engine.updateChannel(0, { ...ch1, fader: 0.77 });
    expect(engine.getAutomationState().latchedTargets?.['ch:1:fader']).toBe(true);

    // Seek hacia adelante conserva retención activa
    engine.seekToMeters(0.9);
    expect(engine.getAutomationState().latchedTargets?.['ch:1:fader']).toBe(true);

    // pause() consolida el punto final en 0.9m y limpia estado transitorio
    engine.pause();
    const afterPause = engine.getAutomationState();
    expect(afterPause.latchedTargets).toEqual({});
    expect(afterPause.touchedTargets).toEqual({});
    expect(afterPause.touchReleaseGlides).toEqual({});
    const faderPts = afterPause.lanes.find((l) => l.target === 'ch:1:fader')?.points ?? [];
    expect(faderPts.some((p) => Math.abs(p.positionMeters - 0.9) < 0.02 && Math.abs(p.value - 0.77) < 0.01)).toBe(
      true
    );

    // Seek hacia atrás también cierra segmento LATCH previo en curPos
    await engine.play();
    engine.seekToMeters(1.4);
    engine.updateChannel(0, { ...ch1, fader: 0.33 });
    expect(engine.getAutomationState().latchedTargets?.['ch:1:fader']).toBe(true);
    engine.seekToMeters(0.2);
    expect(engine.getAutomationState().latchedTargets).toEqual({});

    // Rewind y FastForward también limpian estado TOUCH transitorio
    engine.setAutomationMode('touch');
    engine.setAutomationTouch('ch:1:fader', true);
    expect(engine.getAutomationState().touchedTargets?.['ch:1:fader']).toBe(true);
    engine.rewind();
    expect(engine.getAutomationState().touchedTargets).toEqual({});

    engine.dispose();
  });

  it('mantiene simetría total entre catálogo, soporte, despacho y evaluación para bus:* en todas las máquinas', () => {
    for (const machineId of BUILTIN_MACHINE_IDS as readonly MachineId[]) {
      const { hardwareConfig } = resolveMachineHardwareConfig(machineId);
      const sess = createInitialSessionForMachine({
        id: `contract-bus-${machineId}`,
        cassetteId: `cas-${machineId}`,
        machineId,
      });
      const listed = listAutomatableTargetsForSession(sess, hardwareConfig);
      const busTargets = listed.filter((item) => item.target.startsWith('bus:'));
      if (machineId === 'fostex-x15') {
        expect(busTargets.length).toBe(0);
        expect(isAutomationTargetSupportedForSession('bus:fx-bus-1:gain', sess, hardwareConfig)).toBe(
          false
        );
      } else {
        expect(busTargets.length).toBeGreaterThan(0);
        for (const item of busTargets) {
          expect(isAutomationTargetSupportedForSession(item.target, sess, hardwareConfig)).toBe(true);
        }
      }
    }

    // Despacho headless y actualización de estado sobre bus universal
    const engine = new AudioEngine(undefined, {
      machineId: 'tascam-246',
      createAudioContext: createMockAudioContext,
    });
    expect(engine.isAutomationTargetSupported('bus:fx-bus-1:gain')).toBe(true);
    expect(engine.setAutomationTargetValue('bus:fx-bus-1:gain', 0.64)).toBe(true);
    expect(engine.setAutomationTargetValue('bus:fx-bus-1:pan', -0.35)).toBe(true);
    expect(engine.getAutomationTargetValue('bus:fx-bus-1:gain')).toBeCloseTo(0.64, 4);
    expect(engine.getAutomationTargetValue('bus:fx-bus-1:pan')).toBeCloseTo(-0.35, 4);
    engine.dispose();
  });

  it('desacopla la línea de tiempo física (positionMeters) de cambios de velocidad nominal y pitch', async () => {
    const engine = new AudioEngine(undefined, {
      machineId: 'tascam-246',
      createAudioContext: createMockAudioContext,
    });
    seedShortTone(engine, 1.5, 330);
    const beforeSample1000 = engine.getTapeMedium().readSample(0, 1000);

    engine.setAutomationEnabled(true);
    engine.setAutomationMode('write');
    engine.setTapeSpeedIps(3.75);
    await engine.play();
    engine.seekToMeters(0.5);
    const ch1 = engine.getSnapshot().session.mixer.channels[0];
    engine.updateChannel(0, { ...ch1, fader: 0.42 });
    engine.stop();

    // Cambiar velocidad nominal a 1.875 ips y pitch +10% no desplaza positionMeters ni altera tape
    engine.setTapeSpeedIps(1.875);
    engine.setPitch(0.1);
    const lane = engine.getAutomationState().lanes.find((l) => l.target === 'ch:1:fader');
    expect(lane?.points[0].positionMeters).toBeCloseTo(0.5, 2);
    expect(engine.getTapeMedium().readSample(0, 1000)).toBe(beforeSample1000);

    const evWrite = new AutomationCurveEvaluator();
    evWrite.loadState(engine.getAutomationState());
    evWrite.evaluateAtPosition(0.5);
    expect(evWrite.activeMask[0]).toBe(0);

    engine.setAutomationMode('read');
    const ev = new AutomationCurveEvaluator();
    ev.loadState(engine.getAutomationState());
    ev.evaluateAtPosition(0.5);
    expect(ev.values[0]).toBeCloseTo(0.42, 4);
    engine.dispose();
  });

  it('unifica normalización lineal/logarítmica, pickup MIDI y protección anti-feedback', () => {
    const hzMeta = describeAutomationTarget('ch:1:eqLowMidFreqHz');
    expect(resolveAutomationInterpolation(hzMeta)).toBe('logarithmic');
    const normCenterHz = normalizeAutomationValue(hzMeta.min * Math.sqrt(hzMeta.max / hzMeta.min), hzMeta);
    expect(normCenterHz).toBeCloseTo(0.5, 3);
    expect(denormalizeAutomationValue(1, hzMeta)).toBeCloseTo(hzMeta.max, 3);
    expect(denormalizeAutomationValue(0.5, describeAutomationTarget('ch:1:pan'), { isExactCenter: true })).toBe(
      0
    );

    // Integración real con MidiControllerBridge usando acciones mínimas
    let ch1Fader = 0.2;
    let ch1EqFreq = 250;
    const sentMessages: number[][] = [];
    const actions: CaseMidiEngineActions = {
      getChannelCount: () => 4,
      getChannelState: (idx) =>
        idx === 0
          ? {
              fader: ch1Fader,
              pan: 0,
              mute: false,
              solo: false,
              auxGain: 0,
              aux2Gain: 0,
              trimDb: 0,
              eqLowMidGainDb: 0,
              eqMidHighGainDb: 0,
              recArmed: false,
            }
          : null,
      setChannelFader: (_idx, v) => {
        ch1Fader = v;
      },
      setChannelPan: () => {},
      setChannelMute: () => {},
      setChannelSolo: () => {},
      setChannelAux1: () => {},
      setChannelAux2: () => {},
      setChannelTrimDb: () => {},
      setChannelEqLowGainDb: () => {},
      setChannelEqHighGainDb: () => {},
      toggleChannelRecArm: () => {},
      setMasterFader: () => {},
      setAuxReturnGain: () => {},
      setPhonesLevel: () => {},
      setAutomationMode: () => {},
      getParameterValue: (target: AutomationTargetKey) =>
        target === 'ch:1:eqLowMidFreqHz' ? ch1EqFreq : ch1Fader,
      setParameterValue: (target: AutomationTargetKey, val: number) => {
        if (target === 'ch:1:eqLowMidFreqHz') {
          ch1EqFreq = val;
          return true;
        }
        if (target === 'ch:1:fader') {
          ch1Fader = val;
          return true;
        }
        return false;
      },
      listAutomatableTargets: () => [
        { target: 'ch:1:fader', meta: describeAutomationTarget('ch:1:fader') },
        { target: 'ch:1:eqLowMidFreqHz', meta: describeAutomationTarget('ch:1:eqLowMidFreqHz') },
      ],
      isAutomationTargetSupported: () => true,
      play: () => {},
      stop: () => {},
      pause: () => {},
      rewind: () => {},
      fastForward: () => {},
      zeroReturn: () => {},
      startRecord: () => {},
      togglePunch: () => {},
    };

    const bridge = new CaseMidiControllerBridge(actions);
    bridge.setDefaultTakeoverMode('pickup');
    bridge.setFeedbackEnabled(true);
    bridge.setMotorizedFeedbackHoldoffMs(150);

    const fakeInput = { id: 'in-1', name: 'Ctrl', manufacturer: 'C', onmidimessage: null as ((ev: { data: Uint8Array | null }) => void) | null };
    const fakeOutput = {
      id: 'out-1',
      name: 'Ctrl',
      manufacturer: 'C',
      send: vi.fn((data: number[] | Uint8Array) => {
        sentMessages.push(Array.from(data));
      }),
    };
    bridge.attachExternalPorts([fakeInput], [fakeOutput]);
    bridge.setSelectedInputPort('all');
    bridge.setSelectedOutputPort('all');
    bridge.upsertMapping({
      id: 'm-fader',
      target: 'ch:1:fader',
      label: 'CH1 Fader',
      channel: 0,
      cc: 71,
      mode: 'continuous',
      feedbackEnabled: true,
    });
    bridge.upsertMapping({
      id: 'm-freq',
      target: 'param:ch:1:eqLowMidFreqHz',
      label: 'CH1 LowMid Freq',
      channel: 0,
      cc: 72,
      ccLsb: 104,
      mode: 'continuous',
      calibration: { resolution: '14bit', takeoverMode: 'immediate' },
    });

    // Pickup impide salto brusco si el fader hardware está lejos (0.8 vs 0.2)
    expect(bridge.handleMidiMessage(new Uint8Array([0xb0, 71, 102]))).toBe(true);
    expect(ch1Fader).toBeCloseTo(0.2, 4);
    // Cruce por 0.2 toma control; luego una desviación externa (automatización) a 0.75 re-arma pickup
    bridge.handleMidiMessage(new Uint8Array([0xb0, 71, 25]));
    bridge.handleMidiMessage(new Uint8Array([0xb0, 71, 64]));
    expect(ch1Fader).toBeCloseTo(64 / 127, 3);
    ch1Fader = 0.75;
    bridge.syncFeedbackToController(true);
    expect(sentMessages.some((m) => m[0] === 0xb0 && m[1] === 71)).toBe(true);
    // El CC entrante lejos de 0.75 tras divergencia de automatización debe esperar pickup nuevamente
    bridge.handleMidiMessage(new Uint8Array([0xb0, 71, 10]));
    expect(ch1Fader).toBeCloseTo(0.75, 4);

    // 14-bit CC MSB+LSB sobre param:ch:1:eqLowMidFreqHz usa interpolación logarítmica compartida
    const curFreqNorm = bridge.resolveTargetCurrentNormalized('param:ch:1:eqLowMidFreqHz')!;
    expect(curFreqNorm).toBeGreaterThan(0);
    expect(curFreqNorm).toBeLessThan(1);
    bridge.handleMidiMessage(new Uint8Array([0xb0, 104, 127]));
    bridge.handleMidiMessage(new Uint8Array([0xb0, 72, 127]));
    expect(ch1EqFreq).toBeCloseTo(describeAutomationTarget('ch:1:eqLowMidFreqHz').max, 1);

    // Durante activeTouchTargets el holdoff protege contra bucles de feedback hacia el mismo control
    ch1Fader = 0.4;
    const countBeforeTouch = sentMessages.length;
    bridge.setTargetTouchState('ch:1:fader', true);
    bridge.syncFeedbackToController(false);
    const faderSentDuringTouch = sentMessages
      .slice(countBeforeTouch)
      .filter((m) => m[0] === 0xb0 && m[1] === 71);
    expect(faderSentDuringTouch.length).toBe(0);
  });

  it('garantiza paridad determinista entre tiempo real, mixdown offline y bounce aunque existan estados WRITE/TOUCH/LATCH', () => {
    const engine = new AudioEngine(undefined, {
      machineId: 'tascam-244',
      createAudioContext: createMockAudioContext,
    });
    seedShortTone(engine, 1.5, 440);

    // Caso A: curva explícita en READ
    engine.setAutomationEnabled(true);
    engine.setAutomationMode('read');
    engine.upsertAutomationPoint('ch:1:fader', 0, 0.9);
    engine.upsertAutomationPoint('ch:1:fader', 0.04, 0.1);
    const mixRead = engine.renderStereoMixdown('Ref READ');

    // Caso B: mismo estado contaminado por WRITE, TOUCH sostenido y LATCH retenido
    const dirtyState: CaseAutomationState = {
      ...engine.getAutomationState(),
      globalMode: 'write',
      touchedTargets: { 'ch:1:fader': true },
      latchedTargets: { 'ch:1:fader': true },
      touchReleaseGlides: {
        'ch:1:fader': { startMeters: 0, endMeters: 0.03, fromValue: 0.0 },
      },
      lanes: engine.getAutomationState().lanes.map((l) => ({
        ...l,
        mode: 'touch',
      })),
    };
    const resolvedOffline = resolveAutomationStateForOfflinePlayback(dirtyState);
    expect(resolvedOffline.globalMode).toBe('read');
    expect(resolvedOffline.lanes[0].mode).toBe('read');
    expect(resolvedOffline.touchedTargets).toEqual({});
    expect(resolvedOffline.latchedTargets).toEqual({});
    expect(resolvedOffline.touchReleaseGlides).toEqual({});

    engine.replaceAutomationState(dirtyState, false);
    const mixDirty = engine.renderStereoMixdown('Dirty WRITE/TOUCH/LATCH');

    expect(mixDirty.externalSupport.leftChannel.length).toBe(
      mixRead.externalSupport.leftChannel.length
    );
    let maxDiff = 0;
    for (let i = 0; i < mixRead.externalSupport.leftChannel.length; i++) {
      const diff = Math.abs(
        mixRead.externalSupport.leftChannel[i] - mixDirty.externalSupport.leftChannel[i]
      );
      if (diff > maxDiff) maxDiff = diff;
    }
    expect(maxDiff).toBeLessThan(1e-6);

    // Bounce magnético también completa limpiamente bajo modo write sin anular las pistas automatizadas
    const bounceRes = engine.bounceTracks([0], 1);
    expect(bounceRes.ok).toBe(true);
    engine.dispose();
  });

  it('migra sesiones legadas de forma retrocompatible y aísla workspaces al cambiar de máquina', () => {
    const legacyRawSession = createInitialSessionForMachine({
      id: 'legacy-auto',
      cassetteId: 'cas-legacy',
      machineId: 'tascam-246',
    });
    // Simular objeto de automatización previo a Etapa 3 (sin version, sin interpolation, con touches residuales)
    const legacyPayload = {
      ...legacyRawSession,
      automation: {
        enabled: true,
        globalMode: 'read',
        touchReturnSeconds: 99,
        touchedTargets: { 'ch:1:fader': true },
        latchedTargets: { 'ch:1:fader': true },
        touchReleaseGlides: {
          'ch:1:fader': { startMeters: 0.1, endMeters: 0.4, fromValue: 0.5 },
        },
        lanes: [
          {
            id: 'legacy-lane',
            target: 'ch:1:eqLowMidFreqHz',
            label: 'Old Label',
            min: 40,
            max: 1500,
            defaultValue: 250,
            unit: 'Hz',
            points: [
              { id: 'p1', positionMeters: -0.5, value: 100 },
              { id: 'p2', positionMeters: 0.3, value: 5000 },
            ],
          },
        ],
      },
    };

    const migrated = normalizeLoadedSession(
      legacyPayload as unknown as Parameters<typeof normalizeLoadedSession>[0]
    );
    expect(migrated.automation).toBeDefined();
    expect(migrated.automation?.version).toBe(AUTOMATION_CONTRACT_VERSION);
    expect(migrated.automation?.touchReturnSeconds).toBe(AUTOMATION_TOUCH_RETURN_MAX_SECONDS);
    expect(migrated.automation?.touchedTargets).toEqual({});
    expect(migrated.automation?.latchedTargets).toEqual({});
    expect(migrated.automation?.touchReleaseGlides).toEqual({});
    expect(migrated.automation?.lanes[0].interpolation).toBe('logarithmic');
    // El punto negativo fue descartado y el out-of-range quedó acotado al límite hardware
    expect(migrated.automation?.lanes[0].points.length).toBe(1);
    expect(migrated.automation?.lanes[0].points[0].value).toBeLessThanOrEqual(1500);

    // Sanitización directa + limpieza al cambiar de máquina en AudioEngine
    const cleaned = clearTransientAutomationCaptureState(
      sanitizeCaseAutomationState(legacyPayload.automation)
    );
    expect(cleaned.version).toBe(AUTOMATION_CONTRACT_VERSION);
    expect(cleaned.touchedTargets).toEqual({});

    const engine = new AudioEngine(undefined, {
      machineId: 'tascam-244',
      createAudioContext: createMockAudioContext,
    });
    engine.setAutomationEnabled(true);
    engine.upsertAutomationPoint('ch:1:fader', 0.25, 0.65);
    engine.setAutomationTouch('ch:1:fader', true);

    engine.selectMachine('yamaha-mt44');
    // Al cambiar de máquina, las pistas de 244 no contaminan MT44 y no hay touches activos
    expect(engine.getAutomationState().lanes.length).toBe(0);
    expect(engine.getAutomationState().touchedTargets).toEqual({});

    engine.selectMachine('tascam-244');
    // Al volver a 244, su curva se conserva pero sin residuos efímeros de touch
    expect(engine.getAutomationState().lanes[0]?.points[0]?.value).toBeCloseTo(0.65, 4);
    expect(engine.getAutomationState().touchedTargets).toEqual({});
    engine.dispose();
  });
});
