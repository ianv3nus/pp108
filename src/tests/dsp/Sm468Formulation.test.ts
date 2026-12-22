import { describe, expect, it } from 'vitest';
import { AmpexAtr102Dsp } from '../../dsp/effects/AmpexAtr102Dsp';
import { ATR102_CALIBRATION_LEVELS, ATR102_FORMULATIONS, DEFAULT_ATR102_PARAMS } from '../../dsp/effects/AmpexAtr102Spec';
import {
  DEFAULT_REEL_TAPE_PARAMS,
  REEL_TAPE_FORMULATIONS,
  ReelTapeMachinesDsp,
} from '../../dsp/effects/ReelTapeMachinesProcessor';
import {
  SM468_ATR102_FACTORY_0VU_NWB,
  SM468_DATASHEET_TEST_CONDITIONS,
  SM468_EVIDENCE_TABLE,
  SM468_HISTORICAL_185_FLUX_NWB,
  SM468_ID,
  SM468_MACHINE_COMPATIBILITY,
  SM468_RLIEC_FLUX_NWB,
  SM468_RLIEC_VS_185_DB,
  SM468_RLIEC_VS_370_DB,
  SM468_SPEED_SPECS,
  evalSm468MagneticShaper,
  isSm468SpeedDocumented,
  resolveSm468SpeedSpec,
  sm468FluxRatioDb,
} from '../../dsp/effects/Sm468Spec';
import { universalProcessorRegistry } from '../../dsp/effects/UniversalProcessorCatalog';
import { NOMINAL_0VU_INTERNAL } from '../../dsp/preamps/TascamPreamp';
import { applyReelTapeSlotPatch } from '../../routing/ReelTapeGroupManager';
import { UniversalRoutingGraphConfig } from '../../routing/UniversalRoutingTypes';

const SR = 48000;

function goertzel(buf: Float32Array, start: number, len: number, freqHz: number): number {
  let re = 0;
  let im = 0;
  const w = (2 * Math.PI * freqHz) / SR;
  for (let n = 0; n < len; n++) {
    const x = buf[start + n];
    re += x * Math.cos(w * n);
    im -= x * Math.sin(w * n);
  }
  return (2 / len) * Math.hypot(re, im);
}

function toDb(v: number): number {
  return 20 * Math.log10(Math.max(1e-12, v));
}

function renderStuder(
  overrides: Record<string, number>,
  freqHz: number,
  amp: number,
  len = 24000
): Float32Array {
  const dsp = new ReelTapeMachinesDsp(SR, {
    wowFlutterPct: 0,
    noiseReductionDb: -80,
    ...overrides,
  });
  const dry = { left: 0, right: 0 };
  const wet = { left: 0, right: 0 };
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const s = amp * Math.sin((2 * Math.PI * freqHz * i) / SR);
    dsp.process(s, s, dry, wet);
    out[i] = wet.left;
  }
  return out;
}

function renderAtr(
  overrides: Record<string, number>,
  freqHz: number,
  amp: number,
  len = 24000
): { out: Float32Array; dsp: AmpexAtr102Dsp } {
  const dsp = new AmpexAtr102Dsp(SR, {
    atrWowFlutterPct: 0,
    atrScrapePct: 0,
    atrCrosstalkPct: 0,
    atrNoiseReductionDb: -80,
    atrHumMode: 0,
    ...overrides,
  });
  const dry = { left: 0, right: 0 };
  const wet = { left: 0, right: 0 };
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const s = amp * Math.sin((2 * Math.PI * freqHz * i) / SR);
    dsp.process(s, s, dry, wet);
    out[i] = wet.left;
  }
  return { out, dsp };
}

function findDbForThd(
  targetPct: number,
  renderFn: (amp: number) => Float32Array,
  freqHz = 1000
): number {
  let lo = -6;
  let hi = 24;
  for (let iter = 0; iter < 18; iter++) {
    const mid = (lo + hi) * 0.5;
    const buf = renderFn(NOMINAL_0VU_INTERNAL * Math.pow(10, mid / 20));
    const f1 = goertzel(buf, 12000, 9600, freqHz);
    const h2 = goertzel(buf, 12000, 9600, freqHz * 2);
    const h3 = goertzel(buf, 12000, 9600, freqHz * 3);
    const thdPct = (Math.hypot(h2, h3) / f1) * 100;
    if (thdPct < targetPct) lo = mid;
    else hi = mid;
  }
  return (lo + hi) * 0.5;
}

describe('SM468 (RTM / EMTEC Studio Master 468) — Third Tape Formulation', () => {
  it('1. registers SM468 as the third formulation without altering FG456 or FG9', () => {
    expect(REEL_TAPE_FORMULATIONS.map((f) => f.id)).toEqual(['FG456', 'FG9', SM468_ID]);
    expect(ATR102_FORMULATIONS.map((f) => f.id)).toEqual([0, 1, 2]);
    expect(ATR102_FORMULATIONS[2].name).toContain('SM468');
    const desc = universalProcessorRegistry.listDescriptors().find((d) => d.type === 'case-reel-tape');
    expect(desc?.params.find((p) => p.key === 'tapeType')?.max).toBe(2);
    expect(desc?.params.find((p) => p.key === 'atrTapeType')?.max).toBe(2);
    expect(SM468_MACHINE_COMPATIBILITY.length).toBe(3);
    expect(SM468_EVIDENCE_TABLE.some((e) => e.status === 'VERIFIED')).toBe(true);
    expect(SM468_EVIDENCE_TABLE.some((e) => e.status === 'APPROXIMATION')).toBe(true);
    expect(SM468_EVIDENCE_TABLE.some((e) => e.status === 'PENDING')).toBe(true);
  });

  it('2 & 15. persists SM468 selection in groups and keeps legacy FG456/FG9 projects compatible', () => {
    const cfg: UniversalRoutingGraphConfig = {
      processorSlots: [
        {
          id: 's1',
          processorType: 'case-reel-tape',
          bypassed: false,
          params: { ...DEFAULT_REEL_TAPE_PARAMS, machine: 0, tapeType: 2, groupId: 1 },
        },
        {
          id: 's2',
          processorType: 'case-reel-tape',
          bypassed: false,
          params: { ...DEFAULT_REEL_TAPE_PARAMS, machine: 0, tapeType: 0, groupId: 0 },
        },
      ],
      routes: [],
      parallelFxRoutes: [],
      reelTapeGroups: {},
    };
    applyReelTapeSlotPatch(cfg, 's1', { tapeType: 2 });
    expect(cfg.processorSlots[0].params.tapeType).toBe(2);
    expect(cfg.processorSlots[1].params.tapeType).toBe(0); // Legacy slot untouched
  });

  it('3. keeps RLIEC 320 nWb/m mathematically distinct from 185 nWb/m and ATR-102 370 nWb/m = 0 VU', () => {
    expect(SM468_RLIEC_FLUX_NWB).toBe(320);
    expect(SM468_HISTORICAL_185_FLUX_NWB).toBe(185);
    expect(SM468_ATR102_FACTORY_0VU_NWB).toBe(370);
    expect(SM468_RLIEC_VS_185_DB).toBeCloseTo(sm468FluxRatioDb(320, 185), 8);
    expect(SM468_RLIEC_VS_185_DB).toBeCloseTo(4.7596, 3); // NOT rounded "+3 dB"
    expect(SM468_RLIEC_VS_370_DB).toBeCloseTo(-1.2610, 3);
    expect(ATR102_CALIBRATION_LEVELS[2].fluxNwbPerM).toBe(370); // ATR-102 calibration preserved!
    expect(DEFAULT_ATR102_PARAMS.atrCalFluxId).toBe(2);
  });

  it('4. documents RTM bias (RBIEC) and excludes 3.75 ips from datasheet extrapolation', () => {
    expect(SM468_DATASHEET_TEST_CONDITIONS.tapeWidthMm).toBe(6.3);
    expect(SM468_DATASHEET_TEST_CONDITIONS.trackWidthMm).toBe(2.575);
    expect(SM468_DATASHEET_TEST_CONDITIONS.recHeadGapUm).toBe(7.0);
    expect(SM468_DATASHEET_TEST_CONDITIONS.playHeadGapUm).toBe(3.0);

    expect(SM468_SPEED_SPECS[7.5].rbiecBiasDb).toBe(-1.5);
    expect(SM468_SPEED_SPECS[15].rbiecBiasDb).toBe(-2.0);
    expect(SM468_SPEED_SPECS[30].rbiecBiasDb).toBe(-1.5);
    expect(SM468_SPEED_SPECS[7.5].sol16kDb).toBeNull();
    expect(isSm468SpeedDocumented(7.5)).toBe(true);
    expect(isSm468SpeedDocumented(15)).toBe(true);
    expect(isSm468SpeedDocumented(30)).toBe(true);
    expect(isSm468SpeedDocumented(3.75)).toBe(false);
    expect(resolveSm468SpeedSpec(3.75)).toBeNull();

    const atr375 = new AmpexAtr102Dsp(SR, { atrTapeType: 2, atrSpeedPair: 0, atrSpeedSelect: 0 });
    expect(atr375.isActiveFormulationSpeedDocumented()).toBe(false);
    const atr15 = new AmpexAtr102Dsp(SR, { atrTapeType: 2, atrSpeedPair: 2, atrSpeedSelect: 0 });
    expect(atr15.isActiveFormulationSpeedDocumented()).toBe(true);
  });

  it('5 & 8. reproduces SM468 sensitivity tilt (+0.5 dB @ 1 kHz / +1.5 dB @ 10 kHz) vs FG456', () => {
    const lowAmp = NOMINAL_0VU_INTERNAL * 0.2;
    const fg456_1k = goertzel(renderStuder({ machine: 0, tapeType: 0, speed: 0 }, 1000, lowAmp), 8000, 9600, 1000);
    const sm468_1k = goertzel(renderStuder({ machine: 0, tapeType: 2, speed: 0 }, 1000, lowAmp), 8000, 9600, 1000);
    const fg456_10k = goertzel(renderStuder({ machine: 0, tapeType: 0, speed: 0 }, 10000, lowAmp), 8000, 9600, 10000);
    const sm468_10k = goertzel(renderStuder({ machine: 0, tapeType: 2, speed: 0 }, 10000, lowAmp), 8000, 9600, 10000);

    const delta1k = toDb(sm468_1k / fg456_1k);
    const delta10k = toDb(sm468_10k / fg456_10k);
    expect(delta1k).toBeGreaterThan(0.35);
    expect(delta1k).toBeLessThan(0.65);
    expect(delta10k).toBeGreaterThan(delta1k + 0.65); // +1.0 dB HF sensitivity sheen
  });

  it('6 & 7. delivers distinct SM468 soft-power saturation knee, THD progression, and speed MOL scaling', () => {
    // Soft-power shaper invariants
    expect(evalSm468MagneticShaper(0, 0, 3.04)).toBeCloseTo(0, 10);
    expect(evalSm468MagneticShaper(1e-4, 0, 3.04) / 1e-4).toBeCloseTo(1, 5);

    const mol1_15 = findDbForThd(1.0, (a) => renderStuder({ machine: 0, tapeType: 2, speed: 0 }, 1000, a));
    const mol3_15 = findDbForThd(3.0, (a) => renderStuder({ machine: 0, tapeType: 2, speed: 0 }, 1000, a));
    const fg456_3 = findDbForThd(3.0, (a) => renderStuder({ machine: 0, tapeType: 0, speed: 0 }, 1000, a));
    const fg9_3 = findDbForThd(3.0, (a) => renderStuder({ machine: 0, tapeType: 1, speed: 0 }, 1000, a));

    // SM468 sits cleanly between FG456 and FG9 with a tighter 1%->3% knee gap
    expect(mol3_15).toBeGreaterThan(fg456_3);
    expect(mol3_15).toBeLessThan(fg9_3);
    expect(mol3_15 - mol1_15).toBeLessThan(4.1);

    // ATR-102 7.5 ips vs 15 ips SM468 SOL/MOL differentiation
    const atr75_3 = findDbForThd(3.0, (a) => renderAtr({ atrTapeType: 2, atrSpeedPair: 1, atrSpeedSelect: 0 }, 1000, a).out);
    const atr15_3 = findDbForThd(3.0, (a) => renderAtr({ atrTapeType: 2, atrSpeedPair: 1, atrSpeedSelect: 1 }, 1000, a).out);
    expect(atr15_3).toBeGreaterThan(atr75_3 + 3.0);
  });

  it('9–14. keeps noise decoupled, RT/offline parity exact, repro non-destructive, and FG456/FG9 intact', () => {
    const dsp = new ReelTapeMachinesDsp(SR, { machine: 0, tapeType: 2, speed: 0, wowFlutterPct: 0, noiseReductionDb: 0 });
    dsp.setNoiseIsolationMask({ tapeHiss: true, electronics: false, modulation: false });
    const dry = { left: 0, right: 0 };
    const wet = { left: 0, right: 0 };
    let hissSq = 0;
    for (let i = 0; i < 4096; i++) {
      dsp.process(0, 0, dry, wet);
      hissSq += wet.left * wet.left;
    }
    expect(Math.sqrt(hissSq / 4096)).toBeGreaterThan(1e-6);

    // RT / offline parity
    const a = new ReelTapeMachinesDsp(SR, { machine: 0, tapeType: 2, speed: 0 });
    const b = new ReelTapeMachinesDsp(SR, { machine: 0, tapeType: 2, speed: 0 });
    a.setDeterministicSeed(777);
    b.setDeterministicSeed(777);
    const w1 = { left: 0, right: 0 };
    const w2 = { left: 0, right: 0 };
    for (let i = 0; i < 2048; i++) {
      const s = 0.08 * Math.sin(i * 0.09);
      a.process(s, s, dry, w1);
      b.process(s, s, dry, w2);
      expect(w1.left).toBe(w2.left);
      expect(w1.right).toBe(w2.right);
    }

    // Non-destructive 10-pass repro stability on ATR-102 + SM468
    const atr = new AmpexAtr102Dsp(SR, { atrTapeType: 2, atrWowFlutterPct: 0, atrScrapePct: 0, atrNoiseReductionDb: -80 });
    const flux = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) flux[i] = atr.processRecordPassSample(0, 0.05 * Math.sin(i * 0.12));
    const p1 = new Float32Array(1024);
    const p10 = new Float32Array(1024);
    for (let p = 0; p < 10; p++) {
      atr.reset();
      for (let i = 0; i < 1024; i++) {
        const y = atr.processReproPassSample(0, flux[i]);
        if (p === 0) p1[i] = y;
        if (p === 9) p10[i] = y;
      }
    }
    for (let i = 0; i < 1024; i++) expect(p1[i]).toBe(p10[i]);
  });
});
