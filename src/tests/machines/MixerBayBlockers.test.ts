import { describe, expect, it } from 'vitest';
import { ARIA_R504_HARDWARE_CONFIG, ARIA_R504_TAPE_CONFIG } from '../../machines/ariaR504/AriaR504Config';
import { AriaR504System } from '../../machines/ariaR504/AriaR504System';
import {
  ARIA_R504_MTR_642_CONNECTION_PROFILE,
  findConnectionProfile,
  resolveConnectionProfile,
  YAMAHA_MT44_MM30_CONNECTION_PROFILE,
  YAMAHA_MT44_MTR_642_CONNECTION_PROFILE,
  YAMAHA_PB44_MM30_CONNECTION_PROFILE,
} from '../../machines/modular/MixerConnectionProfiles';
import {
  isMixerAuthorizedForRecorder,
  isRegisteredMixerId,
  REGISTERED_MIXERS,
} from '../../machines/modular/MixerRegistry';
import {
  createDefaultMixerBayState,
  evaluateMixerExchangeSafety,
  normalizeMixerBayState,
  parseMixerBayState,
  selectMixerForRecorder,
  serializeMixerBayState,
} from '../../machines/modular/MixerBaySession';
import { Mtr642MixerUnit } from '../../machines/mtr642/Mtr642MixerUnit';
import { SparseTapeMedium } from '../../cassette/Cassette';
import { Tascam244DspKernel } from '../../dsp/tape/TapeCoreKernel';
import { AudioEngine } from '../../engine/AudioEngine';
import { TransportEngine } from '../../engine/TransportEngine';
import { WorkletProcessorCore } from '../../engine/WorkletProcessorCore';
import {
  createInitialSessionForMachine,
  normalizeLoadedSession,
} from '../../session/Session';
import { normalizeMixerBaySessionState } from '../../session/MachineSessionExtensions';

const SR = 48000;

function makeAriaTransport(): TransportEngine {
  return new TransportEngine({
    nominalSpeedMetersPerSec: ARIA_R504_TAPE_CONFIG.nominalSpeedCmPerSec.value / 100,
    totalLengthMeters: 85.725,
    capstanRampSeconds: 0.08,
    headActuationSeconds: 0.06,
    shuttleMaxSpeedMultiplier: 20,
    shuttleAccelMetersPerSec2: 0.85,
  });
}

describe('MIXER BAY Blockers — Correcciones selectivas', () => {
  it('C1: matriz 2×2 autorizada conserva bloqueos FIXED_SYSTEM_LOCKED y mt-lvl-trim PENDING', () => {
    expect(resolveConnectionProfile('yamaha-mt44', 'mtr-642')?.profileId).toBe(
      YAMAHA_MT44_MTR_642_CONNECTION_PROFILE.profileId
    );
    expect(isMixerAuthorizedForRecorder('mtr-642', 'yamaha-mt44')).toBe(true);
    expect(REGISTERED_MIXERS['mtr-642'].compatibleRecorderIds).toEqual([
      'aria-r504',
      'yamaha-mt44',
    ]);
    expect(REGISTERED_MIXERS['mtr-642'].documentedRecorderIds).toContain('yamaha-mt44');

    const mtMtr = findConnectionProfile('yamaha-mt44', 'mtr-642');
    expect(mtMtr?.authorized).toBe(true);
    expect(mtMtr?.integrationStatus).toBe('ACTIVE');
    expect(mtMtr?.links.find((l) => l.id === 'mt-lvl-trim')?.status).toBe('PENDING');

    const mt44Bay = createDefaultMixerBayState('yamaha-mt44');
    expect(mt44Bay.activeMixerId).toBe('yamaha-mm30');
    expect(mt44Bay.activeConnectionProfileId).toBe(YAMAHA_MT44_MM30_CONNECTION_PROFILE.profileId);

    const mtrSwitch = selectMixerForRecorder(mt44Bay, 'mtr-642', {
      transportState: 'STOP',
    });
    expect(mtrSwitch.accepted).toBe(true);
    expect(mtrSwitch.state.activeMixerId).toBe('mtr-642');

    const detachAttempt = selectMixerForRecorder(mt44Bay, null, {
      transportState: 'STOP',
    });
    expect(detachAttempt.accepted).toBe(false);
    expect(detachAttempt.code).toBe('FIXED_SYSTEM_LOCKED');
    expect(detachAttempt.state.activeMixerId).toBe('yamaha-mm30');
  });

  it('C2: política de transporte bloquea PLAY, RECORD, PUNCH, mixdown offline y estados transitorios', () => {
    expect(evaluateMixerExchangeSafety({ transportState: 'STOP' }).allowed).toBe(true);
    expect(evaluateMixerExchangeSafety({ transportState: 'PLAY' }).code).toBe('BLOCKED_PLAY');
    expect(evaluateMixerExchangeSafety({ transportState: 'RECORD' }).code).toBe('BLOCKED_RECORD');
    expect(
      evaluateMixerExchangeSafety({ transportState: 'PLAY', punchActive: true }).code
    ).toBe('BLOCKED_PUNCH');
    expect(
      evaluateMixerExchangeSafety({ transportState: 'STOP', offlineMixdownActive: true }).code
    ).toBe('BLOCKED_OFFLINE_MIXDOWN');
    expect(
      evaluateMixerExchangeSafety({ transportState: 'STOP', realtimeMixdownActive: true }).code
    ).toBe('BLOCKED_REALTIME_MIXDOWN');
    expect(evaluateMixerExchangeSafety({ transportState: 'PAUSE' }).code).toBe(
      'BLOCKED_TRANSPORT_ACTIVE'
    );

    const bay = createDefaultMixerBayState('aria-r504');
    for (const ctx of [
      { transportState: 'PLAY' as const },
      { transportState: 'RECORD' as const },
      { transportState: 'PLAY' as const, punchActive: true },
      { transportState: 'STOP' as const, offlineMixdownActive: true },
    ]) {
      const blocked = selectMixerForRecorder(bay, null, ctx);
      expect(blocked.accepted).toBe(false);
      expect(blocked.state.activeMixerId).toBe('mtr-642');
    }

    const ok = selectMixerForRecorder(bay, null, { transportState: 'STOP' });
    expect(ok.accepted).toBe(true);
    expect(ok.state.activeMixerId).toBeNull();
  });

  it('C2: WorkletProcessorCore bloquea intercambio en PLAY y protege identidad de máquina', () => {
    const core = new WorkletProcessorCore(SR, () => undefined, 85.725, 'aria-r504', {
      projectSampleRate: SR,
    });
    const session = createInitialSessionForMachine({
      id: 'mb-worklet-test',
      cassetteId: 'mb-worklet-cas',
      machineId: 'aria-r504',
      sampleRate: SR,
    });
    const bayPaired = createDefaultMixerBayState('aria-r504');
    const bayDetached = selectMixerForRecorder(bayPaired, null, {
      transportState: 'STOP',
    }).state;

    core.handleMessage({
      type: 'initState',
      machineId: 'aria-r504',
      sampleRate: SR,
      totalLengthMeters: 85.725,
      channels: session.mixer.channels,
      masterFader: session.mixer.masterFader,
      dbxEnabled: false,
      monitoringMode: session.mixer.monitoringMode,
      recordingMode: session.mixer.recordingMode,
      auxReturnGain: 1,
      auxLoopback: false,
      phonesLevel: 0.7,
      availablePhysicalInputs: 2,
      cassetteProfile: {
        formulationId: 'tdk-sa',
        biasOffset: 0,
        coercivityRetention: 1,
        defects: [],
        calibrationTrimDb: 0,
        writeProtected: false,
      },
      transportSnapshot: {
        state: 'STOP',
        positionMeters: 0,
        linearVelocityMetersPerSec: 0,
        headEngagement: 0,
        pitchFraction: 0,
        zeroReferenceMeters: 0,
      },
      universalRouting: session.universalRouting!,
      ariaR504Extension: bayPaired.ariaR504State,
      ariaR504MixerBay: bayPaired,
    });

    // Durante PLAY, el worklet rechaza desconectar MTR
    core.handleMessage({ type: 'play' });
    core.handleMessage({ type: 'ariaR504MixerBay', mixerBay: bayDetached, immediate: true });
    expect(core.kernel.getAriaR504Mtr642Mixer()).not.toBeNull();

    // En STOP, permite desconectar y limpia overrides/MTR
    core.handleMessage({ type: 'stop' });
    core.handleMessage({ type: 'ariaR504MixerBay', mixerBay: bayDetached, immediate: true });
    expect(core.kernel.getAriaR504Mtr642Mixer()).toBeNull();

    // Si la máquina activa es otra, ignora ariaR504MixerBay
    const tascamSession = createInitialSessionForMachine({
      id: 'mb-tascam-test',
      cassetteId: 'mb-tascam-cas',
      machineId: 'tascam-244',
      sampleRate: SR,
    });
    core.handleMessage({
      type: 'initState',
      machineId: 'tascam-244',
      sampleRate: SR,
      totalLengthMeters: 85.725,
      channels: tascamSession.mixer.channels,
      masterFader: tascamSession.mixer.masterFader,
      dbxEnabled: true,
      monitoringMode: tascamSession.mixer.monitoringMode,
      recordingMode: tascamSession.mixer.recordingMode,
      auxReturnGain: 1,
      auxLoopback: false,
      phonesLevel: 0.7,
      availablePhysicalInputs: 2,
      cassetteProfile: {
        formulationId: 'tdk-sa',
        biasOffset: 0,
        coercivityRetention: 1,
        defects: [],
        calibrationTrimDb: 0,
        writeProtected: false,
      },
      transportSnapshot: {
        state: 'STOP',
        positionMeters: 0,
        linearVelocityMetersPerSec: 0,
        headEngagement: 0,
        pitchFraction: 0,
        zeroReferenceMeters: 0,
      },
      universalRouting: tascamSession.universalRouting!,
    });
    core.handleMessage({ type: 'ariaR504MixerBay', mixerBay: bayPaired, immediate: true });
    expect(core.kernel.getAriaR504Mtr642Mixer()).toBeNull();

    core.handleMessage({ type: 'dispose' });
  });

  it('C3: ausencia de fallback silencioso a mtr-642 y validación estricta de yamahaMm30State', () => {
    expect(isRegisteredMixerId('rm602')).toBe(false);

    const unknown = normalizeMixerBaySessionState({
      activeRecorderId: 'aria-r504',
      activeMixerId: 'rm602',
    });
    expect(unknown.activeMixerId).toBeNull();
    expect(unknown.activeConnectionProfileId).toBeNull();
    expect(unknown.unresolvedMixerId).toBe('rm602');
    expect(unknown.resolutionStatus).toBe('missing-mixer');

    const missingMixer = normalizeMixerBaySessionState({
      activeRecorderId: 'aria-r504',
    });
    expect(missingMixer.activeMixerId).toBeNull();
    expect(missingMixer.resolutionStatus).toBe('detached');

    const wrongProfile = normalizeMixerBaySessionState({
      activeRecorderId: 'aria-r504',
      activeMixerId: 'mtr-642',
      activeConnectionProfileId: 'INVALID_PROFILE',
    });
    expect(wrongProfile.activeMixerId).toBeNull();
    expect(wrongProfile.resolutionStatus).toBe('invalid-profile');

    const authorizedMt44Mtr = normalizeMixerBaySessionState({
      activeRecorderId: 'yamaha-mt44',
      activeMixerId: 'mtr-642',
    });
    expect(authorizedMt44Mtr.activeMixerId).toBe('mtr-642');
    expect(authorizedMt44Mtr.activeConnectionProfileId).toBe(
      YAMAHA_MT44_MTR_642_CONNECTION_PROFILE.profileId
    );
    expect(authorizedMt44Mtr.resolutionStatus).toBe('ok');

    const dirtyMm30 = parseMixerBayState(
      JSON.stringify({
        activeRecorderId: 'aria-r504',
        activeMixerId: 'mtr-642',
        yamahaMm30State: {
          auxInLevel: 99,
          masterFader: -5,
          graphicEqBandsDb: [25, -30, null, 3, 0, 0, 0],
          channels: [{ inputSource: 'bogus', trimDb: 200, toneDb: 50, fader: 2, pan: -9 }],
        },
        mtr642State: {
          channels: [{ insertStatus: 'ACTIVE' }],
        },
      })
    );
    expect(dirtyMm30.yamahaMm30State.auxInLevel).toBe(1);
    expect(dirtyMm30.yamahaMm30State.masterFader).toBe(0);
    expect(dirtyMm30.yamahaMm30State.graphicEqBandsDb[0]).toBe(12);
    expect(dirtyMm30.yamahaMm30State.graphicEqBandsDb[1]).toBe(-12);
    expect(dirtyMm30.yamahaMm30State.channels[0].inputSource).toBe('tape');
    expect(dirtyMm30.yamahaMm30State.channels[0].trimDb).toBe(50);
    expect(dirtyMm30.yamahaMm30State.channels[0].toneDb).toBe(12);
    expect(dirtyMm30.yamahaMm30State.channels[0].fader).toBe(1);
    expect(dirtyMm30.yamahaMm30State.channels[0].pan).toBe(-1);
    expect(dirtyMm30.mtr642State.channels.every((c) => c.insertStatus === 'PENDING')).toBe(true);

    // Sesión antigua R504 sin mixerBay no debe forzar mtr-642
    const legacy = createInitialSessionForMachine({
      id: 'legacy-r504',
      cassetteId: 'legacy-cas',
      machineId: 'aria-r504',
      sampleRate: SR,
    });
    delete legacy.machineExtensions!.mixerBay;
    const restored = normalizeLoadedSession(JSON.parse(JSON.stringify(legacy)));
    expect(restored.machineExtensions?.mixerBay?.activeMixerId).toBeNull();
    expect(restored.machineExtensions?.mixerBay?.resolutionStatus).toBe('detached');

    // Serialización round-trip limpia
    const rt = parseMixerBayState(serializeMixerBayState(dirtyMm30));
    expect(rt.activeConnectionProfileId).toBe(ARIA_R504_MTR_642_CONNECTION_PROFILE.profileId);
  });

  it('C4: Yamaha PB44 se clasifica como unidad complementaria y no como grabador independiente', () => {
    expect(REGISTERED_MIXERS['yamaha-mm30'].compatibleRecorderIds).toEqual([
      'yamaha-mt44',
      'aria-r504',
    ]);
    expect(REGISTERED_MIXERS['yamaha-mm30'].complementaryAccessoryIds).toContain('yamaha-pb44');
    expect(isMixerAuthorizedForRecorder('yamaha-mm30', 'yamaha-pb44')).toBe(false);
    expect(isMixerAuthorizedForRecorder('yamaha-mm30', 'yamaha-mt44')).toBe(true);
    expect(isMixerAuthorizedForRecorder('yamaha-mm30', 'aria-r504')).toBe(true);

    const pb44Profile = findConnectionProfile('yamaha-pb44', 'yamaha-mm30');
    expect(pb44Profile?.profileId).toBe(YAMAHA_PB44_MM30_CONNECTION_PROFILE.profileId);
    expect(pb44Profile?.unitRole).toBe('accessory-patchbay');
    expect(pb44Profile?.integrationStatus).toBe('ACCESSORY_PATCHBAY');
  });

  it('C5: AudioEngine memoiza getAriaR504MixerBayState y bloquea cambios inseguros / cruce de máquinas', async () => {
    const engine = new AudioEngine();
    expect(engine.selectMachine('tascam-244').ok).toBe(true);
    const refA = engine.getAriaR504MixerBayState();
    const refB = engine.getAriaR504MixerBayState();
    expect(refA).toBe(refB);

    // En aria-r504: permite en STOP, rechaza en PLAY, conserva MTR y estado R504
    expect(engine.selectMachine('aria-r504').ok).toBe(true);
    const paired = createDefaultMixerBayState('aria-r504');
    paired.ariaR504State.pitchFraction = 0.04;
    expect(engine.applyMixerBayChange(paired, true).accepted).toBe(true);

    await engine.play();
    const detachedDuringPlay = selectMixerForRecorder(engine.getAriaR504MixerBayState(), null);
    const rejected = engine.applyMixerBayChange(detachedDuringPlay.state, true);
    expect(rejected.accepted).toBe(false);
    expect(rejected.code).toBe('BLOCKED_PLAY');
    expect(engine.getAriaR504MixerBayState().activeMixerId).toBe('mtr-642');

    engine.stop();
    const acceptedStop = engine.applyMixerBayChange(detachedDuringPlay.state, true);
    expect(acceptedStop.accepted).toBe(true);
    expect(engine.getAriaR504MixerBayState().activeMixerId).toBeNull();
    expect(engine.getAriaR504Extension().pitchFraction).toBeCloseTo(0.04, 5);

    // Kernel valida que un perfil inválido no empareje MTR
    const tape = new SparseTapeMedium(85.725, ARIA_R504_TAPE_CONFIG.nominalSpeedCmPerSec.value / 100, SR);
    const kernel = new Tascam244DspKernel(SR, tape, makeAriaTransport(), ARIA_R504_HARDWARE_CONFIG);
    const badProfileBay = normalizeMixerBayState({
      activeRecorderId: 'aria-r504',
      activeMixerId: 'mtr-642',
    });
    badProfileBay.activeConnectionProfileId = 'INVALID_PROFILE';
    kernel.applyAriaR504MixerBayState(badProfileBay, true);
    expect(kernel.getAriaR504Mtr642Mixer()).toBeNull();

    // No regresión: Mtr642MixerUnit y AriaR504System conservan identidad independiente
    const mtr = new Mtr642MixerUnit({ sampleRate: SR });
    const r504 = new AriaR504System({ sampleRate: SR });
    expect(mtr.getState().channels.every((c) => c.insertStatus === 'PENDING')).toBe(true);
    expect(r504.getState().channels).toHaveLength(4);
    mtr.dispose();
    kernel.dispose();
  });
});
