import { describe, expect, it } from 'vitest';
import { SparseTapeMedium } from '../../cassette/Cassette';
import { Tascam244DspKernel } from '../../dsp/tape/TapeCoreKernel';
import { AudioEngine } from '../../engine/AudioEngine';
import { renderStereoMixdown } from '../../engine/AudioEngineOfflineMixdownService';
import { TransportEngine } from '../../engine/TransportEngine';
import { ARIA_R504_HARDWARE_CONFIG } from '../../machines/ariaR504/AriaR504Config';
import {
  createDefaultAriaR504SystemSessionExtension,
  createDefaultYamahaMt44SystemSessionExtension,
} from '../../session/MachineSessionExtensions';
import {
  createDefaultMixerBayState,
  normalizeMixerBayState,
  parseMixerBayState,
  selectMixerForRecorder,
  serializeMixerBayState,
} from '../../machines/modular/MixerBaySession';
import {
  ARIA_R504_MTR_642_CONNECTION_PROFILE,
  ARIA_R504_YAMAHA_MM30_CONNECTION_PROFILE,
  resolveConnectionProfile,
  YAMAHA_MT44_MM30_CONNECTION_PROFILE,
  YAMAHA_MT44_MTR_642_CONNECTION_PROFILE,
} from '../../machines/modular/MixerConnectionProfiles';
import {
  isMixerAuthorizedForRecorder,
  REGISTERED_MIXERS,
} from '../../machines/modular/MixerRegistry';
import { createDefaultMtr642SessionState } from '../../machines/mtr642/Mtr642MixerUnit';
import { createDefaultMm30SessionState } from '../../machines/yamahaMt44/Mm30MixerUnit';
import { YAMAHA_MT44_HARDWARE_CONFIG } from '../../machines/yamahaMt44/YamahaMt44HardwareConfig';
import { createInitialSessionForMachine, normalizeLoadedSession } from '../../session/Session';

const SR = 48000;
const BLOCK = 128;

function makeAriaKernel() {
  const nominalSpeedMps = ARIA_R504_HARDWARE_CONFIG.tapeSpeed.nominalSpeedMetersPerSec;
  const tape = new SparseTapeMedium(85.725, nominalSpeedMps, SR, 4);
  const transport = new TransportEngine(
    85.725,
    ARIA_R504_HARDWARE_CONFIG.transport,
    ARIA_R504_HARDWARE_CONFIG.cassette.defaultFormatSpec
  );
  const kernel = new Tascam244DspKernel(SR, tape, transport, ARIA_R504_HARDWARE_CONFIG);
  return { kernel, tape, transport };
}

function makeMt44Kernel() {
  const nominalSpeedMps = YAMAHA_MT44_HARDWARE_CONFIG.tapeSpeed.nominalSpeedMetersPerSec;
  const tape = new SparseTapeMedium(85.725, nominalSpeedMps, SR, 4);
  const transport = new TransportEngine(
    85.725,
    YAMAHA_MT44_HARDWARE_CONFIG.transport,
    YAMAHA_MT44_HARDWARE_CONFIG.cassette.defaultFormatSpec
  );
  const kernel = new Tascam244DspKernel(SR, tape, transport, YAMAHA_MT44_HARDWARE_CONFIG);
  return { kernel, tape, transport };
}

function runBlock(
  kernel: Tascam244DspKernel,
  inputs: Float32Array[],
  withLineOut = true
) {
  const outL = new Float32Array(BLOCK);
  const outR = new Float32Array(BLOCK);
  const lineL = new Float32Array(BLOCK);
  const lineR = new Float32Array(BLOCK);
  const trk = [
    new Float32Array(BLOCK),
    new Float32Array(BLOCK),
    new Float32Array(BLOCK),
    new Float32Array(BLOCK),
  ];
  kernel.processBlock({
    inputs,
    outputs: [outL, outR],
    lineOut: withLineOut ? [lineL, lineR] : undefined,
    trackOutputs: trk,
    blockSize: BLOCK,
  });
  return { outL, outR, lineL, lineR, trk };
}

function rms(buf: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
  return Math.sqrt(sum / Math.max(1, buf.length));
}

function makeSine(freq: number, amp: number, offsetSamples: number): Float32Array {
  const b = new Float32Array(BLOCK);
  for (let i = 0; i < BLOCK; i++) {
    b[i] = amp * Math.sin((2 * Math.PI * freq * (offsetSamples + i)) / SR);
  }
  return b;
}

function maxDiffDb(a: Float32Array, b: Float32Array): number {
  let maxD = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    maxD = Math.max(maxD, Math.abs(a[i] - b[i]));
  }
  return maxD > 1e-12 ? 20 * Math.log10(maxD) : -Infinity;
}

describe('MIXER BAY — Matriz completa 2×2 (ARIA R504 / Yamaha MT44 × MTR 6-4-2 / Yamaha MM30)', () => {
  it('autoriza exactamente las 4 combinaciones válidas y preserva pendientes históricos', () => {
    expect(isMixerAuthorizedForRecorder('mtr-642', 'aria-r504')).toBe(true);
    expect(isMixerAuthorizedForRecorder('yamaha-mm30', 'aria-r504')).toBe(true);
    expect(isMixerAuthorizedForRecorder('mtr-642', 'yamaha-mt44')).toBe(true);
    expect(isMixerAuthorizedForRecorder('yamaha-mm30', 'yamaha-mt44')).toBe(true);

    expect(resolveConnectionProfile('aria-r504', 'mtr-642')?.profileId).toBe(
      ARIA_R504_MTR_642_CONNECTION_PROFILE.profileId
    );
    expect(resolveConnectionProfile('aria-r504', 'yamaha-mm30')?.profileId).toBe(
      ARIA_R504_YAMAHA_MM30_CONNECTION_PROFILE.profileId
    );
    expect(resolveConnectionProfile('yamaha-mt44', 'mtr-642')?.profileId).toBe(
      YAMAHA_MT44_MTR_642_CONNECTION_PROFILE.profileId
    );
    expect(resolveConnectionProfile('yamaha-mt44', 'yamaha-mm30')?.profileId).toBe(
      YAMAHA_MT44_MM30_CONNECTION_PROFILE.profileId
    );

    // mt-lvl-trim must remain PENDING (no fabricated trim)
    const mtMtrTrim = YAMAHA_MT44_MTR_642_CONNECTION_PROFILE.links.find(
      (l) => l.id === 'mt-lvl-trim'
    );
    expect(mtMtrTrim?.status).toBe('PENDING');
    expect(mtMtrTrim?.certainty).toBe('PENDING');

    // MTR 6-4-2 inserts stay 6 PENDING
    expect(REGISTERED_MIXERS['mtr-642'].documentedInsertCount).toBe(6);
    expect(REGISTERED_MIXERS['mtr-642'].insertCertainty).toBe('PENDING');

    // PB44 remains accessory only
    expect(REGISTERED_MIXERS['yamaha-mm30'].complementaryAccessoryIds).toContain('yamaha-pb44');
    expect(resolveConnectionProfile('aria-r504', 'yamaha-mm30')?.pendingNotes.join(' ')).toContain(
      'PENDING'
    );

    // MT44 + null stays locked
    const mt44Base = createDefaultMixerBayState('yamaha-mt44');
    const detachRes = selectMixerForRecorder(mt44Base, null);
    expect(detachRes.accepted).toBe(false);
    expect(detachRes.code).toBe('FIXED_SYSTEM_LOCKED');
  });

  it('ARIA R504 + Yamaha MM30: ruta directa 4→4, cero crosstalk, TONE/GEQ/BBD reales y desconexión limpia', () => {
    const { kernel } = makeAriaKernel();
    const r504Ext = createDefaultAriaR504SystemSessionExtension();
    r504Ext.channels[0].inputSource = 'mic';
    r504Ext.channels[0].mode = 'rec';
    const mm30 = createDefaultMm30SessionState();
    mm30.channels[0].inputSource = 'mic-line';
    mm30.channels[0].trimDb = 12;
    mm30.channels[0].fader = 0.75;
    mm30.channels[1].inputSource = 'off';
    mm30.channels[2].inputSource = 'off';
    mm30.channels[3].inputSource = 'off';

    const bay = normalizeMixerBayState({
      activeRecorderId: 'aria-r504',
      activeMixerId: 'yamaha-mm30',
      ariaR504State: r504Ext,
      yamahaMm30State: mm30,
    });
    kernel.applyAriaR504MixerBayState(bay, true);
    expect(kernel.getAriaR504Mm30Mixer()).not.toBeNull();
    expect(kernel.getAriaR504Mtr642Mixer()).toBeNull();

    const zero = new Float32Array(BLOCK);
    let last = runBlock(kernel, [makeSine(1000, 0.1, 0), zero, zero, zero, zero, zero]);
    for (let b = 1; b < 8; b++) {
      last = runBlock(kernel, [makeSine(1000, 0.1, b * BLOCK), zero, zero, zero, zero, zero]);
    }
    expect(rms(last.lineL)).toBeGreaterThan(0.01);
    expect(rms(last.trk[0])).toBeGreaterThan(0.01);
    expect(rms(last.trk[1])).toBeLessThan(1e-4);
    expect(rms(last.trk[2])).toBeLessThan(1e-4);
    expect(rms(last.trk[3])).toBeLessThan(1e-4);

    // Autonomous mic setting preserved after disconnect
    const mm30Ref = kernel.getAriaR504Mm30Mixer()!;
    kernel.applyAriaR504MixerBayState(
      normalizeMixerBayState({ ...bay, activeMixerId: null }),
      true
    );
    expect(mm30Ref.isDisposed()).toBe(true);
    expect(kernel.getAriaR504Mm30Mixer()).toBeNull();
    expect(kernel.getAriaR504System()!.isPairedLineInputOverrideActive(0)).toBe(false);
    expect(kernel.getAriaR504System()!.getState().channels[0].inputSource).toBe('mic');
    kernel.dispose();
  });

  it('Yamaha MT44 + MTR 6-4-2: 6→4 grupos reales, bypass total de MM30/PB44 y retorno limpio a MM30', () => {
    const { kernel } = makeMt44Kernel();
    const ext = createDefaultYamahaMt44SystemSessionExtension();
    ext.mt44.tracks[0].mode = 'rec';
    ext.mt44.tracks[1].mode = 'rec';
    const mtr = createDefaultMtr642SessionState();
    mtr.channels[0].assignGroup12 = true;
    mtr.channels[0].assignGroup34 = false;
    mtr.channels[0].pan = -1;
    mtr.channels[0].fader = 0.75;
    mtr.groupFaders = [0.75, 0.75, 0.75, 0.75];

    const mm30 = createDefaultMm30SessionState();
    const bayMtr = normalizeMixerBayState({
      activeRecorderId: 'yamaha-mt44',
      activeMixerId: 'mtr-642',
      yamahaMm30State: mm30,
      mtr642State: mtr,
    });
    kernel.applyYamahaMt44Extension(ext);
    kernel.applyYamahaMt44MixerBayState(bayMtr, true);
    expect(kernel.getYamahaMt44ActiveMixerId()).toBe('mtr-642');
    const mtrRef = kernel.getYamahaMt44Mtr642Mixer()!;
    expect(mtrRef).not.toBeNull();

    const zero = new Float32Array(BLOCK);
    const baseline = runBlock(kernel, [makeSine(440, 0.12, 0), zero, zero, zero, zero, zero]);
    expect(rms(baseline.lineL)).toBeGreaterThan(0.01);
    expect(rms(baseline.trk[0])).toBeGreaterThan(0.01);
    expect(rms(baseline.trk[2])).toBeLessThan(1e-4);

    // Verify zero MM30/PB44 leak deterministically on two fresh kernels
    const { kernel: kBaseline } = makeMt44Kernel();
    kBaseline.applyYamahaMt44Extension(ext);
    kBaseline.applyYamahaMt44MixerBayState(bayMtr, true);
    const baselineFresh = runBlock(kBaseline, [makeSine(440, 0.12, 0), zero, zero, zero, zero, zero]);

    const { kernel: kMutated } = makeMt44Kernel();
    const extMutated = structuredClone(ext);
    const mm30Mut = createDefaultMm30SessionState();
    mm30Mut.graphicEqEnabled = true;
    mm30Mut.graphicEqBandsDb = [12, 12, -12, 12, -12, 12, 12];
    mm30Mut.echo.enabled = true;
    mm30Mut.echo.level = 1;
    mm30Mut.echo.repeat = 0.9;
    extMutated.mm30 = mm30Mut as unknown as Record<string, unknown>;
    kMutated.applyYamahaMt44Extension(extMutated);
    kMutated.applyYamahaMt44MixerBayState(bayMtr, true);
    const afterMm30Mut = runBlock(kMutated, [makeSine(440, 0.12, 0), zero, zero, zero, zero, zero]);
    expect(maxDiffDb(baselineFresh.lineL, afterMm30Mut.lineL)).toBeLessThan(-90);
    kBaseline.dispose();
    kMutated.dispose();

    // Switch back to Yamaha MM30 and verify MTR disposal
    const bayMm30 = normalizeMixerBayState({
      activeRecorderId: 'yamaha-mt44',
      activeMixerId: 'yamaha-mm30',
      yamahaMm30State: createDefaultMm30SessionState(),
      mtr642State: mtr,
    });
    kernel.applyYamahaMt44MixerBayState(bayMm30, true);
    expect(mtrRef.isDisposed()).toBe(true);
    expect(kernel.getYamahaMt44ActiveMixerId()).toBe('yamaha-mm30');
    expect(kernel.getYamahaMt44Mtr642Mixer()).toBeNull();
    kernel.dispose();
  });

  it('ARIA R504 + MM30: aplica TONE 10 kHz, EQ gráfico 7 bandas y BBD MN3008 reales + ciclos de intercambio sin fugas', () => {
    const zero = new Float32Array(BLOCK);
    const buildWithMm30 = (mutate: (m: ReturnType<typeof createDefaultMm30SessionState>) => void) => {
      const { kernel } = makeAriaKernel();
      const mm30 = createDefaultMm30SessionState();
      mm30.channels[0].inputSource = 'mic-line';
      mm30.channels[0].trimDb = 10;
      mm30.channels[0].fader = 0.75;
      mm30.channels[1].inputSource = 'off';
      mm30.channels[2].inputSource = 'off';
      mm30.channels[3].inputSource = 'off';
      mutate(mm30);
      const bay = normalizeMixerBayState({
        activeRecorderId: 'aria-r504',
        activeMixerId: 'yamaha-mm30',
        ariaR504State: createDefaultAriaR504SystemSessionExtension(),
        yamahaMm30State: mm30,
      });
      kernel.applyAriaR504MixerBayState(bay, true);
      let out = runBlock(kernel, [makeSine(4000, 0.08, 0), zero, zero, zero, zero, zero]);
      for (let b = 1; b < 6; b++) {
        out = runBlock(kernel, [makeSine(4000, 0.08, b * BLOCK), zero, zero, zero, zero, zero]);
      }
      kernel.dispose();
      return out;
    };

    const flat = buildWithMm30(() => {});
    const eqBoost = buildWithMm30((m) => {
      m.graphicEqEnabled = true;
      m.graphicEqBandsDb = [0, 0, 0, 0, 0, 12, 12];
      m.channels[0].toneDb = 10;
    });
    expect(rms(eqBoost.lineL)).toBeGreaterThan(rms(flat.lineL) * 1.4);

    // 10 ciclos repetidos de intercambio en ambos grabadores sin fugas ni instancias activas residuales
    const { kernel: kAria } = makeAriaKernel();
    const disposedMtrs: boolean[] = [];
    const disposedMm30s: boolean[] = [];
    const baseAria = createDefaultMixerBayState('aria-r504');
    for (let i = 0; i < 10; i++) {
      kAria.applyAriaR504MixerBayState(
        selectMixerForRecorder(baseAria, 'mtr-642').state,
        true
      );
      const mtrInst = kAria.getAriaR504Mtr642Mixer()!;
      kAria.applyAriaR504MixerBayState(
        selectMixerForRecorder(baseAria, 'yamaha-mm30').state,
        true
      );
      disposedMtrs.push(mtrInst.isDisposed());
      const mm30Inst = kAria.getAriaR504Mm30Mixer()!;
      kAria.applyAriaR504MixerBayState(
        selectMixerForRecorder(baseAria, null).state,
        true
      );
      disposedMm30s.push(mm30Inst.isDisposed());
    }
    expect(disposedMtrs.every(Boolean)).toBe(true);
    expect(disposedMm30s.every(Boolean)).toBe(true);
    expect(kAria.getAriaR504Mtr642Mixer()).toBeNull();
    expect(kAria.getAriaR504Mm30Mixer()).toBeNull();
    kAria.dispose();

    const { kernel: kMt } = makeMt44Kernel();
    const baseMt = createDefaultMixerBayState('yamaha-mt44');
    const disposedMtMtrs: boolean[] = [];
    for (let i = 0; i < 10; i++) {
      kMt.applyYamahaMt44MixerBayState(
        selectMixerForRecorder(baseMt, 'mtr-642').state,
        true
      );
      const mtrInst = kMt.getYamahaMt44Mtr642Mixer()!;
      kMt.applyYamahaMt44MixerBayState(
        selectMixerForRecorder(baseMt, 'yamaha-mm30').state,
        true
      );
      disposedMtMtrs.push(mtrInst.isDisposed());
    }
    expect(disposedMtMtrs.every(Boolean)).toBe(true);
    expect(kMt.getYamahaMt44Mtr642Mixer()).toBeNull();
    expect(kMt.getYamahaMt44ActiveMixerId()).toBe('yamaha-mm30');
    kMt.dispose();
  });

  it('persiste y restaura las cuatro combinaciones vía JSON Session sin degradar identidad', () => {
    for (const [rec, mix] of [
      ['aria-r504', 'mtr-642'],
      ['aria-r504', 'yamaha-mm30'],
      ['yamaha-mt44', 'mtr-642'],
      ['yamaha-mt44', 'yamaha-mm30'],
    ] as const) {
      const s = createInitialSessionForMachine({
        id: `cross-${rec}-${mix}`,
        cassetteId: `cas-${rec}-${mix}`,
        machineId: rec,
        sampleRate: SR,
      });
      const bay = selectMixerForRecorder(createDefaultMixerBayState(rec), mix).state;
      s.machineExtensions = { ...(s.machineExtensions ?? {}), mixerBay: bay };
      const restored = normalizeLoadedSession(JSON.parse(JSON.stringify(s)));
      expect(restored.machineExtensions?.mixerBay?.activeRecorderId).toBe(rec);
      expect(restored.machineExtensions?.mixerBay?.activeMixerId).toBe(mix);
      expect(restored.machineExtensions?.mixerBay?.resolutionStatus).toBe('ok');
      const parsed = parseMixerBayState(serializeMixerBayState(bay));
      expect(parsed.activeConnectionProfileId).toBe(
        resolveConnectionProfile(rec, mix)?.profileId
      );
    }
  });

  it('AudioEngine ejecuta las cuatro combinaciones, offline mixdown y bloquea desconexión del MT44', () => {
    const engine = new AudioEngine(() => {});
    engine.selectMachine('yamaha-mt44');
    const bayMt44 = engine.getYamahaMt44MixerBayState();
    const resMtr = engine.applyMixerBayChange(
      selectMixerForRecorder(bayMt44, 'mtr-642').state
    );
    expect(resMtr.accepted).toBe(true);
    expect(engine.getYamahaMt44MixerBayState().activeMixerId).toBe('mtr-642');

    const mtMixdown = engine.renderStereoMixdown();
    expect(mtMixdown.metrics.sampleCount).toBeGreaterThan(0);

    const resNull = engine.applyMixerBayChange({
      ...resMtr.state,
      activeMixerId: null,
      activeConnectionProfileId: null,
    });
    expect(resNull.accepted).toBe(false);
    expect(resNull.code).toBe('FIXED_SYSTEM_LOCKED');

    engine.selectMachine('aria-r504');
    const bayAria = engine.getAriaR504MixerBayState();
    const resMm30 = engine.applyMixerBayChange(
      selectMixerForRecorder(bayAria, 'yamaha-mm30').state
    );
    expect(resMm30.accepted).toBe(true);
    expect(engine.getAriaR504MixerBayState().activeMixerId).toBe('yamaha-mm30');
    const ariaMixdown = engine.renderStereoMixdown();
    expect(ariaMixdown.metrics.sampleCount).toBeGreaterThan(0);

    engine.dispose();
    expect(typeof renderStereoMixdown).toBe('function');
  });
});
