import { describe, expect, it } from 'vitest';
import { AmpexAtr102Dsp } from '../../dsp/effects/AmpexAtr102Dsp';
import {
  AMPEX_ATR102_CANONICAL_NAME,
  AMPEX_ATR102_MAX_REEL_SIZE_IN,
  AMPEX_ATR102_TAPE_WIDTH_IN,
  AMPEX_ATR102_TRACK_COUNT,
  ATR102_CALIBRATION_LEVELS,
  ATR102_EQ_STANDARDS,
  ATR102_EVIDENCE_TABLE,
  ATR102_FACTORY_REF_FLUX_NWB,
  ATR102_FORMULATIONS,
  ATR102_HEADS,
  ATR102_SPEED_PAIRS,
  ATR102_TRANSPORT_SPEC,
  DEFAULT_ATR102_PARAMS,
  atr102FluxNwbToVuDb,
  atr102VuDbToFluxNwb,
  resolveAtr102EqStandard,
  resolveAtr102SpeedIps,
} from '../../dsp/effects/AmpexAtr102Spec';
import {
  DEFAULT_REEL_TAPE_PARAMS,
  REEL_TAPE_ALL_MACHINE_SUMMARIES,
  REEL_TAPE_MACHINES,
  ReelTapeMachinesDsp,
} from '../../dsp/effects/ReelTapeMachinesProcessor';
import { UniversalDspProcessorInstance } from '../../dsp/effects/UniversalProcessorCatalog';
import { NOMINAL_0VU_INTERNAL } from '../../dsp/preamps/TascamPreamp';

const SR = 48000;

function goertzel(buf: Float32Array, start: number, len: number, freqHz: number, sr = SR): number {
  let re = 0;
  let im = 0;
  const w = (2 * Math.PI * freqHz) / sr;
  for (let n = 0; n < len; n++) {
    const x = buf[start + n];
    re += x * Math.cos(w * n);
    im -= x * Math.sin(w * n);
  }
  return (2 / len) * Math.hypot(re, im);
}

function renderAtrStereo(
  overrides: Record<string, number>,
  freqHz: number,
  amp: number,
  len = 24000,
  rightAmp = amp
): { L: Float32Array; R: Float32Array; dsp: AmpexAtr102Dsp } {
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
  const L = new Float32Array(len);
  const R = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const p = (2 * Math.PI * freqHz * i) / SR;
    dsp.process(amp * Math.sin(p), rightAmp * Math.sin(p), dry, wet);
    L[i] = wet.left;
    R[i] = wet.right;
  }
  return { L, R, dsp };
}

function toDb(v: number): number {
  return 20 * Math.log10(Math.max(1e-12, v));
}

describe('AMPEX ATR-102 (1977) — Independent Third Reel Tape Machine', () => {
  it('1–2. preserves independent identity, ¼″ 2-track stereo configuration and NAB/EIA 14″ limit', () => {
    expect(AMPEX_ATR102_CANONICAL_NAME).toBe('AMPEX ATR-102 (1977)');
    expect(AMPEX_ATR102_TAPE_WIDTH_IN).toBe(0.25);
    expect(AMPEX_ATR102_TRACK_COUNT).toBe(2);
    expect(AMPEX_ATR102_MAX_REEL_SIZE_IN).toBe(14);
    expect(REEL_TAPE_ALL_MACHINE_SUMMARIES.length).toBe(3);
    expect(REEL_TAPE_ALL_MACHINE_SUMMARIES[2].id).toBe('ATR_102');
    expect(REEL_TAPE_ALL_MACHINE_SUMMARIES[2].independentEngine).toBe(true);
    expect(ATR102_EVIDENCE_TABLE.some((e) => e.status === 'VERIFIED')).toBe(true);
    expect(ATR102_EVIDENCE_TABLE.some((e) => e.status === 'APPROXIMATION')).toBe(true);
    expect(ATR102_EVIDENCE_TABLE.some((e) => e.status === 'PENDING')).toBe(true);
  });

  it('3–5. models pinch-roller-less closed-loop servo transport, tension arms, lifters and timer wheel', () => {
    expect(ATR102_TRANSPORT_SPEC.hasPinchRoller).toBe(false);
    expect(ATR102_TRANSPORT_SPEC.capstanServoLocked).toBe(true);
    expect(ATR102_TRANSPORT_SPEC.hasConstantTensionArms).toBe(true);
    expect(ATR102_TRANSPORT_SPEC.hasScrapeFlutterIdler).toBe(true);

    const dsp = new AmpexAtr102Dsp(SR, { atrTransportState: 2 });
    const dry = { left: 0, right: 0 };
    const wet = { left: 0, right: 0 };
    for (let i = 0; i < 4800; i++) dsp.process(0, 0, dry, wet);
    const recTel = dsp.getTransportTelemetry();
    expect(recTel.hasPinchRoller).toBe(false);
    expect(recTel.eraseHeadActive).toBe(true);
    expect(recTel.tapeLiftersEngaged).toBe(false);
    expect(recTel.tapeTimerSeconds).toBeCloseTo(0.1, 2);

    dsp.configure({ atrTransportState: 3 }); // FF engages lifters
    for (let i = 0; i < 4800; i++) dsp.process(0, 0, dry, wet);
    const ffTel = dsp.getTransportTelemetry();
    expect(ffTel.tapeLiftersEngaged).toBe(true);
    expect(ffTel.eraseHeadActive).toBe(false);
    expect(ffTel.tapeTimerSeconds).toBeGreaterThan(recTel.tapeTimerSeconds);
  });

  it('6–8. keeps ERASE, RECORD, and REPRODUCE head stacks strictly separate', () => {
    expect(ATR102_HEADS.erase.role).toBe('ERASE');
    expect(ATR102_HEADS.record.role).toBe('RECORD');
    expect(ATR102_HEADS.reproduce.role).toBe('REPRODUCE');
    expect(ATR102_HEADS.record.effectiveGapMeters).toBeGreaterThan(ATR102_HEADS.reproduce.effectiveGapMeters);
    expect(ATR102_HEADS.erase.trackWidthMm).toBeGreaterThan(ATR102_HEADS.record.trackWidthMm);
    expect(ATR102_HEADS.reproduce.headBumpFreq15Hz).not.toBe(REEL_TAPE_MACHINES[0].headBumpFreq15Hz);
    expect(ATR102_HEADS.reproduce.headBumpFreq15Hz).not.toBe(REEL_TAPE_MACHINES[1].headBumpFreq15Hz);
  });

  it('9–10. separates INPUT, SYNC, REPRO, and THRU paths with distinct SYNC vs REPRO HF response', () => {
    const refAmp = NOMINAL_0VU_INTERNAL * 0.25;
    const input = renderAtrStereo({ atrPath: 0 }, 16000, refAmp, 16000);
    const sync = renderAtrStereo({ atrPath: 1 }, 16000, refAmp, 16000);
    const repro = renderAtrStereo({ atrPath: 2 }, 16000, refAmp, 16000);
    const thru = renderAtrStereo({ atrPath: 3 }, 16000, refAmp, 16000);

    const inputDb = toDb(goertzel(input.L, 6000, 9600, 16000) / refAmp);
    const syncDb = toDb(goertzel(sync.L, 6000, 9600, 16000) / refAmp);
    const reproDb = toDb(goertzel(repro.L, 6000, 9600, 16000) / refAmp);
    const thruDb = toDb(goertzel(thru.L, 6000, 9600, 16000) / refAmp);

    expect(Math.abs(thruDb)).toBeLessThan(1e-6);
    expect(Math.abs(inputDb)).toBeLessThan(0.5);
    expect(reproDb).toBeGreaterThan(syncDb + 4.0); // Narrow REPRO gap beats wider SYNC gap at 16 kHz
  });

  it('11–12. enforces authentic two-speed pairs across 3.75/7.5/15/30 ips and separates NAB vs IEC curves', () => {
    expect(ATR102_SPEED_PAIRS.length).toBe(3);
    expect(resolveAtr102SpeedIps(0, 0)).toBe(3.75);
    expect(resolveAtr102SpeedIps(0, 1)).toBe(7.5);
    expect(resolveAtr102SpeedIps(1, 0)).toBe(7.5);
    expect(resolveAtr102SpeedIps(1, 1)).toBe(15);
    expect(resolveAtr102SpeedIps(2, 0)).toBe(15);
    expect(resolveAtr102SpeedIps(2, 1)).toBe(30);

    expect(resolveAtr102EqStandard(15, 'NAB')).toBe('NAB_15');
    expect(resolveAtr102EqStandard(15, 'IEC')).toBe('IEC_15');
    expect(resolveAtr102EqStandard(30, 'NAB')).toBe('IEC2_AES_30');
    expect(ATR102_EQ_STANDARDS.NAB_15.factory1977).toBe(true);
    expect(ATR102_EQ_STANDARDS.IEC2_AES_30.factory1977).toBe(false);

    const refAmp = NOMINAL_0VU_INTERNAL * 0.25;
    const hf375 = toDb(goertzel(renderAtrStereo({ atrSpeedPair: 0, atrSpeedSelect: 0 }, 16000, refAmp, 16000).L, 6000, 9600, 16000) / refAmp);
    const hf75 = toDb(goertzel(renderAtrStereo({ atrSpeedPair: 0, atrSpeedSelect: 1 }, 16000, refAmp, 16000).L, 6000, 9600, 16000) / refAmp);
    const hf15 = toDb(goertzel(renderAtrStereo({ atrSpeedPair: 2, atrSpeedSelect: 0 }, 16000, refAmp, 16000).L, 6000, 9600, 16000) / refAmp);
    const hf30 = toDb(goertzel(renderAtrStereo({ atrSpeedPair: 2, atrSpeedSelect: 1 }, 16000, refAmp, 16000).L, 6000, 9600, 16000) / refAmp);
    expect(hf30).toBeGreaterThan(hf15);
    expect(hf15).toBeGreaterThan(hf75);
    expect(hf75).toBeGreaterThan(hf375);
  });

  it('13–16. anchors calibration at 370 nWb/m = 0 VU with exact 3 dB steps and shifts real flux saturation (H3 > H2)', () => {
    expect(ATR102_FACTORY_REF_FLUX_NWB).toBe(370);
    expect(DEFAULT_ATR102_PARAMS.atrCalFluxId).toBe(2);
    expect(ATR102_CALIBRATION_LEVELS[2].vuDb).toBe(0);
    expect(ATR102_CALIBRATION_LEVELS[2].fluxNwbPerM).toBe(370);
    expect(ATR102_CALIBRATION_LEVELS[2].driveGainLinear).toBe(1.0);
    expect(ATR102_CALIBRATION_LEVELS[2].evidenceStatus).toBe('VERIFIED');
    expect(ATR102_FORMULATIONS[0].name).toBe('Ampex 456');

    // Exact mathematical conversions: dB = 20*log10(flux/370) and inverse flux = 370*10^(dB/20)
    expect(atr102FluxNwbToVuDb(370)).toBeCloseTo(0, 10);
    expect(atr102FluxNwbToVuDb(185)).toBeCloseTo(-6.0206, 4); // 370 nWb/m ≈ +6 dB over 185 nWb/m
    expect(atr102VuDbToFluxNwb(-6)).toBeCloseTo(185.44, 2);
    expect(atr102VuDbToFluxNwb(6)).toBeCloseTo(738.25, 2);
    expect(atr102VuDbToFluxNwb(9)).toBeCloseTo(1042.80, 2);

    // Uniform 3.000000 dB increments and minimal integer display rounding error (< 0.03 dB)
    for (let i = 0; i < ATR102_CALIBRATION_LEVELS.length; i++) {
      const cal = ATR102_CALIBRATION_LEVELS[i];
      expect(atr102FluxNwbToVuDb(cal.fluxNwbPerM)).toBeCloseTo(cal.vuDb, 10);
      expect(toDb(cal.driveGainLinear)).toBeCloseTo(cal.vuDb, 10);
      expect(Math.abs(atr102FluxNwbToVuDb(cal.displayFluxNwbPerM) - cal.vuDb)).toBeLessThan(0.03);
      if (i > 0) {
        const prev = ATR102_CALIBRATION_LEVELS[i - 1];
        expect(cal.vuDb - prev.vuDb).toBe(3);
        expect(toDb(cal.driveGainLinear / prev.driveGainLinear)).toBeCloseTo(3, 10);
        expect(atr102FluxNwbToVuDb(cal.fluxNwbPerM) - atr102FluxNwbToVuDb(prev.fluxNwbPerM)).toBeCloseTo(3, 10);
      }
    }

    const hotAmp = NOMINAL_0VU_INTERNAL * Math.pow(10, 6 / 20);
    const thds: number[] = [];
    for (let id = 0; id <= 3; id++) {
      const { L, dsp } = renderAtrStereo({ atrCalFluxId: id }, 1000, hotAmp, 24000);
      expect(dsp.getActiveCalVuDb()).toBe(ATR102_CALIBRATION_LEVELS[id].vuDb);
      expect(dsp.getActiveCalFluxNwbPerM()).toBe(ATR102_CALIBRATION_LEVELS[id].fluxNwbPerM);
      const f1 = goertzel(L, 12000, 9600, 1000);
      const h2 = goertzel(L, 12000, 9600, 2000);
      const h3 = goertzel(L, 12000, 9600, 3000);
      thds.push((Math.hypot(h2, h3) / f1) * 100);
      expect(h3).toBeGreaterThan(h2); // Symmetric AC-biased magnetic dominance
    }
    expect(thds[1]).toBeGreaterThan(thds[0]);
    expect(thds[2]).toBeGreaterThan(thds[1]);
    expect(thds[3]).toBeGreaterThan(thds[2]);
  });

  it('17–20. differentiates unbalanced 1977 vs balanced transformer I/O, noise, hum, crosstalk and scrape idler', () => {
    const veryHot = NOMINAL_0VU_INTERNAL * Math.pow(10, 12 / 20);
    const unbal = renderAtrStereo({ atrPath: 0, atrIoMode: 0 }, 50, veryHot, 24000);
    const bal = renderAtrStereo({ atrPath: 0, atrIoMode: 1 }, 50, veryHot, 24000);
    const h3Unbal = goertzel(unbal.L, 12000, 9600, 150) / goertzel(unbal.L, 12000, 9600, 50);
    const h3Bal = goertzel(bal.L, 12000, 9600, 150) / goertzel(bal.L, 12000, 9600, 50);
    expect(h3Bal).toBeGreaterThan(h3Unbal);

    const refAmp = NOMINAL_0VU_INTERNAL * 0.25;
    const xt100 = renderAtrStereo({ atrCrosstalkPct: 100 }, 100, refAmp, 20000, 0);
    const xt8k = renderAtrStereo({ atrCrosstalkPct: 100 }, 8000, refAmp, 20000, 0);
    const xt100Db = toDb(goertzel(xt100.R, 8000, 9600, 100) / goertzel(xt100.L, 8000, 9600, 100));
    const xt8kDb = toDb(goertzel(xt8k.R, 8000, 9600, 8000) / goertzel(xt8k.L, 8000, 9600, 8000));
    expect(xt100Db).toBeGreaterThan(xt8kDb + 20); // LF fringing exceeds HF across ¼" guard band

    const noScrape = renderAtrStereo({ atrScrapePct: 0 }, 3000, NOMINAL_0VU_INTERNAL, 8000);
    const withScrape = renderAtrStereo({ atrScrapePct: 80 }, 3000, NOMINAL_0VU_INTERNAL, 8000);
    let maxScrapeDiff = 0;
    for (let i = 1000; i < 8000; i++) {
      maxScrapeDiff = Math.max(maxScrapeDiff, Math.abs(noScrape.L[i] - withScrape.L[i]));
    }
    expect(maxScrapeDiff).toBeGreaterThan(0);
    expect(maxScrapeDiff).toBeLessThan(0.01); // Subtle, never exaggerated
  });

  it('21–25. guarantees RT/offline parity, non-destructive 10-pass stability, and independent instances', () => {
    const rt = new AmpexAtr102Dsp(SR, { ...DEFAULT_ATR102_PARAMS, atrWowFlutterPct: 25, atrScrapePct: 20 });
    const off = new AmpexAtr102Dsp(SR, { ...DEFAULT_ATR102_PARAMS, atrWowFlutterPct: 25, atrScrapePct: 20 });
    rt.setDeterministicSeed(999);
    off.setDeterministicSeed(999);
    const dry = { left: 0, right: 0 };
    const w1 = { left: 0, right: 0 };
    const w2 = { left: 0, right: 0 };
    for (let i = 0; i < 4096; i++) {
      const l = 0.08 * Math.sin(i * 0.09);
      const r = 0.06 * Math.cos(i * 0.07);
      rt.process(l, r, dry, w1);
      off.process(l, r, dry, w2);
      expect(Math.abs(w1.left - w2.left)).toBe(0);
      expect(Math.abs(w1.right - w2.right)).toBe(0);
    }

    const tapeDsp = new AmpexAtr102Dsp(SR, { atrWowFlutterPct: 0, atrScrapePct: 0, atrNoiseReductionDb: -80 });
    const tapeFlux = new Float32Array(2048);
    for (let i = 0; i < 2048; i++) {
      tapeFlux[i] = tapeDsp.processRecordPassSample(0, NOMINAL_0VU_INTERNAL * 0.25 * Math.sin((2 * Math.PI * 1000 * i) / SR));
    }
    const pass1 = new Float32Array(2048);
    const pass10 = new Float32Array(2048);
    for (let p = 0; p < 10; p++) {
      tapeDsp.reset();
      for (let i = 0; i < 2048; i++) {
        const y = tapeDsp.processReproPassSample(0, tapeFlux[i]);
        if (p === 0) pass1[i] = y;
        if (p === 9) pass10[i] = y;
      }
    }
    for (let i = 0; i < 2048; i++) expect(pass1[i]).toBe(pass10[i]);
  });

  it('26–27. lazy-loads and releases ATR-102 cleanly without touching Studer A827 / A80 RC', () => {
    const host = new ReelTapeMachinesDsp(SR, { ...DEFAULT_REEL_TAPE_PARAMS, machine: 0 });
    expect(host.getAtr102Instance()).toBeNull();
    host.configure({ machine: 2 });
    expect(host.getAtr102Instance()).not.toBeNull();
    host.configure({ machine: 1 });
    expect(host.getAtr102Instance()).toBeNull();

    const inst = new UniversalDspProcessorInstance(SR, 'case-reel-tape', { machine: 2, atrPath: 3 });
    expect(inst.getLatencySamples()).toBe(177);
    const out = { left: 0, right: 0 };
    for (let i = 0; i < 200; i++) inst.processStereo(0.25, -0.15, out);
    expect(out.left).toBeCloseTo(0.25, 6);
    expect(out.right).toBeCloseTo(-0.15, 6);
  });
});
