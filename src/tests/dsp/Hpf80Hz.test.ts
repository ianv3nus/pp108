import { describe, expect, it } from 'vitest';
import { SparseTapeMedium } from '../../cassette/Cassette';
import { getCassettePhysicalLengthMeters } from '../../cassette/CassetteFormat';
import {
  getDefaultParamsForProcessor,
  getProcessorDescriptor,
  UniversalDspProcessorInstance,
} from '../../dsp/effects/UniversalProcessorCatalog';
import {
  BiquadFilter,
  BUTTERWORTH_2_Q,
  BUTTERWORTH_4_Q1,
  BUTTERWORTH_4_Q2,
  ButterworthHighpassFilter,
  HPF_80HZ_DEFAULT_HZ,
  HPF_80HZ_MAX_HZ,
  HPF_80HZ_MIN_HZ,
} from '../../dsp/filters/BiquadFilter';
import { renderKernelOffline } from '../../engine/OfflineRenderer';
import { TransportEngine } from '../../engine/TransportEngine';
import { TASCAM_244_CAPABILITIES } from '../../machines/tascam244/Tascam244Config';
import { Tascam244DspKernel } from '../../dsp/tape/TapeCoreKernel';
import { MixerChannel } from '../../mixer/Channel';
import { createDefaultUniversalRoutingConfig } from '../../routing/UniversalRoutingEngine';
import { ChannelMixerState } from '../../session/Session';
import {
  exportPortableSessionPackage,
  parsePortableSessionPackage,
} from '../../session/SessionPersistence';

function evalBiquadFreqResponse(
  bq: BiquadFilter,
  freqHz: number,
  sampleRate: number
): { mag: number; magDb: number; phaseRad: number } {
  const b0 = bq.getRawB0();
  const b1 = bq.getRawB1();
  const b2 = bq.getRawB2();
  const a1 = bq.getRawA1();
  const a2 = bq.getRawA2();

  const w = (2 * Math.PI * freqHz) / sampleRate;
  const cosW = Math.cos(w);
  const sinW = Math.sin(w);
  const cos2W = Math.cos(2 * w);
  const sin2W = Math.sin(2 * w);

  const numRe = b0 + b1 * cosW + b2 * cos2W;
  const numIm = -(b1 * sinW + b2 * sin2W);
  const denRe = 1 + a1 * cosW + a2 * cos2W;
  const denIm = -(a1 * sinW + a2 * sin2W);

  const denMagSq = denRe * denRe + denIm * denIm;
  const re = (numRe * denRe + numIm * denIm) / denMagSq;
  const im = (numIm * denRe - numRe * denIm) / denMagSq;

  const mag = Math.hypot(re, im);
  return {
    mag,
    magDb: 20 * Math.log10(Math.max(mag, 1e-18)),
    phaseRad: Math.atan2(im, re),
  };
}

function evalHpfFreqResponse(
  hpf: ButterworthHighpassFilter,
  freqHz: number
): { mag: number; magDb: number; phaseRad: number } {
  const r1 = evalBiquadFreqResponse(hpf.getStage1(), freqHz, hpf.sampleRate);
  if (!hpf.isStage2Active() || !hpf.getStage2()) {
    return r1;
  }
  const r2 = evalBiquadFreqResponse(hpf.getStage2()!, freqHz, hpf.sampleRate);
  const mag = r1.mag * r2.mag;
  return {
    mag,
    magDb: r1.magDb + r2.magDb,
    phaseRad: r1.phaseRad + r2.phaseRad,
  };
}

function unwrapPhaseDelta(next: number, prev: number): number {
  let d = next - prev;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
}

function evalGroupDelaySamples(hpf: ButterworthHighpassFilter, freqHz: number): number {
  const df = Math.max(0.05, freqHz * 0.001);
  const pLo = evalHpfFreqResponse(hpf, Math.max(1, freqHz - df)).phaseRad;
  const pHi = evalHpfFreqResponse(hpf, Math.min(hpf.sampleRate * 0.49, freqHz + df)).phaseRad;
  const dPhi = unwrapPhaseDelta(pHi, pLo);
  const dW = (2 * Math.PI * (2 * df)) / hpf.sampleRate;
  return -dPhi / dW;
}

function measureSteadyStateSineGainDb(
  proc: UniversalDspProcessorInstance,
  freqHz: number,
  sampleRate: number,
  settleSamples: number,
  measureSamples: number
): number {
  proc.reset();
  let sumInSq = 0;
  let sumOutSq = 0;
  const w = (2 * Math.PI * freqHz) / sampleRate;
  const total = settleSamples + measureSamples;
  for (let i = 0; i < total; i++) {
    const x = Math.sin(w * i);
    const y = proc.processMono(x);
    if (i >= settleSamples) {
      sumInSq += x * x;
      sumOutSq += y * y;
    }
  }
  const rmsIn = Math.sqrt(sumInSq / measureSamples);
  const rmsOut = Math.sqrt(sumOutSq / measureSamples);
  return 20 * Math.log10(Math.max(rmsOut / Math.max(rmsIn, 1e-18), 1e-18));
}

function makeChan(id: 1 | 2 | 3 | 4, overrides: Partial<ChannelMixerState> = {}): ChannelMixerState {
  return {
    id,
    inputSelect: 'tape',
    trimDb: 0,
    eqLowMidFreqHz: 250,
    eqLowMidGainDb: 0,
    eqMidHighFreqHz: 3000,
    eqMidHighGainDb: 0,
    auxMode: 'off',
    auxGain: 0,
    auxPan: 0,
    fader: 0.7,
    pan: 0,
    busLAssign: 'off',
    busRAssign: 'off',
    tapeCueGain: 0.7,
    tapeCuePan: 0,
    ...overrides,
  };
}

function rmsSlice(buf: Float32Array, start: number, end: number): number {
  let sum = 0;
  for (let i = start; i < end; i++) sum += buf[i] * buf[i];
  return Math.sqrt(sum / Math.max(1, end - start));
}

describe('hpf-80hz Universal Butterworth High-Pass Filter (12 / 24 dB/oct)', () => {
  it('preserves default constants, descriptor metadata, latency=0, and lazy stage-2 allocation', () => {
    const desc = getProcessorDescriptor('hpf-80hz');
    expect(desc).toBeDefined();
    expect(desc!.defaultLatencySamples).toBe(0);
    expect(desc!.channelCompatibility).toBe('mono-and-stereo');

    const cutoffParam = desc!.params.find((p) => p.key === 'cutoffHz');
    const slopeParam = desc!.params.find((p) => p.key === 'slope');
    const mixParam = desc!.params.find((p) => p.key === 'mix');

    expect(cutoffParam).toMatchObject({ min: HPF_80HZ_MIN_HZ, max: HPF_80HZ_MAX_HZ, defaultValue: HPF_80HZ_DEFAULT_HZ });
    expect(slopeParam).toMatchObject({
      min: 0,
      max: 1,
      step: 1,
      defaultValue: 0,
      valueLabels: ['12 dB/oct', '24 dB/oct'],
    });
    expect(mixParam).toMatchObject({ min: 0, max: 1, defaultValue: 1 });

    expect(BUTTERWORTH_2_Q).toBeCloseTo(0.70710678, 7);
    expect(BUTTERWORTH_4_Q1).toBeCloseTo(0.5411961, 6);
    expect(BUTTERWORTH_4_Q2).toBeCloseTo(1.306563, 6);

    const defaults = getDefaultParamsForProcessor('hpf-80hz');
    expect(defaults.cutoffHz).toBe(80);
    expect(defaults.slope).toBe(0);
    expect(defaults.mix).toBe(1);

    // Lazy stage-2: never allocated when staying in default 12 dB/oct
    const filter = new ButterworthHighpassFilter(48000);
    filter.setParameters(80, 0, true);
    expect(filter.getSlopeMode()).toBe(0);
    expect(filter.getStage2()).toBeNull();
    expect(filter.isStage2Active()).toBe(false);

    // Switching to 24 dB/oct allocates stage 2
    filter.setParameters(80, 1, true);
    expect(filter.getSlopeMode()).toBe(1);
    expect(filter.getStage2()).not.toBeNull();
    expect(filter.isStage2Active()).toBe(true);
  });

  it('matches exact Butterworth 2nd-order (12 dB/oct) and 4th-order (24 dB/oct) magnitude response at 44.1 and 48 kHz', () => {
    const sampleRates = [44100, 48000];
    const cutoffs = [30, 80, 100, 160, 280, 320];

    for (const sr of sampleRates) {
      const f12 = new ButterworthHighpassFilter(sr);
      const f24 = new ButterworthHighpassFilter(sr);

      for (const fc of cutoffs) {
        f12.setParameters(fc, 0, true);
        f24.setParameters(fc, 1, true);

        // -3.0103 dB at cutoff for both 12 dB/oct and 24 dB/oct Butterworth
        expect(evalHpfFreqResponse(f12, fc).magDb).toBeCloseTo(-3.0103, 2);
        expect(evalHpfFreqResponse(f24, fc).magDb).toBeCloseTo(-3.0103, 2);

        // 1 octave below cutoff: 2nd-order ~ -12.30 dB, 4th-order ~ -24.09 dB
        const r12Oct1 = evalHpfFreqResponse(f12, fc / 2).magDb;
        const r24Oct1 = evalHpfFreqResponse(f24, fc / 2).magDb;
        expect(r12Oct1).toBeCloseTo(-10 * Math.log10(1 + Math.pow(2, 4)), 1);
        expect(r24Oct1).toBeCloseTo(-10 * Math.log10(1 + Math.pow(2, 8)), 1);

        // 2 octaves below cutoff: 2nd-order ~ -24.08 dB, 4th-order ~ -48.16 dB
        if (fc / 4 >= 5) {
          const r12Oct2 = evalHpfFreqResponse(f12, fc / 4).magDb;
          const r24Oct2 = evalHpfFreqResponse(f24, fc / 4).magDb;
          expect(r12Oct2).toBeCloseTo(-10 * Math.log10(1 + Math.pow(4, 4)), 1);
          expect(r24Oct2).toBeCloseTo(-10 * Math.log10(1 + Math.pow(4, 8)), 1);
        }

        // High-frequency passband (4 kHz, 12 kHz) ~ 0 dB
        expect(Math.abs(evalHpfFreqResponse(f12, 4000).magDb)).toBeLessThan(0.05);
        expect(Math.abs(evalHpfFreqResponse(f24, 4000).magDb)).toBeLessThan(0.05);
        expect(Math.abs(evalHpfFreqResponse(f12, 12000).magDb)).toBeLessThan(0.02);
        expect(Math.abs(evalHpfFreqResponse(f24, 12000).magDb)).toBeLessThan(0.02);

        // Very low frequencies (10 Hz, 20 Hz) strongly attenuated at 80 Hz+
        if (fc >= 80) {
          expect(evalHpfFreqResponse(f24, 10).magDb).toBeLessThan(evalHpfFreqResponse(f12, 10).magDb - 30);
          expect(evalHpfFreqResponse(f24, 20).magDb).toBeLessThan(evalHpfFreqResponse(f12, 20).magDb - 20);
        }
      }
    }
  });

  it('matches steady-state sine DSP gain with analytical Butterworth response', () => {
    const sr = 48000;
    const p12 = new UniversalDspProcessorInstance(sr, 'hpf-80hz', { cutoffHz: 80, slope: 0, mix: 1 });
    const p24 = new UniversalDspProcessorInstance(sr, 'hpf-80hz', { cutoffHz: 80, slope: 1, mix: 1 });

    expect(measureSteadyStateSineGainDb(p12, 80, sr, 24000, 12000)).toBeCloseTo(-3.01, 1);
    expect(measureSteadyStateSineGainDb(p24, 80, sr, 24000, 12000)).toBeCloseTo(-3.01, 1);

    expect(measureSteadyStateSineGainDb(p12, 40, sr, 24000, 12000)).toBeCloseTo(-12.30, 1);
    expect(measureSteadyStateSineGainDb(p24, 40, sr, 24000, 12000)).toBeCloseTo(-24.09, 1);

    expect(measureSteadyStateSineGainDb(p12, 20, sr, 36000, 14400)).toBeCloseTo(-24.10, 1);
    expect(measureSteadyStateSineGainDb(p24, 20, sr, 36000, 14400)).toBeCloseTo(-48.16, 1);

    expect(measureSteadyStateSineGainDb(p12, 4000, sr, 4000, 4800)).toBeCloseTo(0, 1);
    expect(measureSteadyStateSineGainDb(p24, 4000, sr, 4000, 4800)).toBeCloseTo(0, 1);
  });

  it('exhibits expected minimum-phase response, higher group delay in 24 dB/oct, and genuine mix wiring', () => {
    const sr = 48000;
    const f12 = new ButterworthHighpassFilter(sr);
    const f24 = new ButterworthHighpassFilter(sr);
    f12.setParameters(80, 0, true);
    f24.setParameters(80, 1, true);

    // At cutoff, 2nd-order Butterworth HPF phase is +90° (pi/2), 4th-order is +180° (pi / -pi)
    const p12AtFc = evalHpfFreqResponse(f12, 80).phaseRad;
    expect(p12AtFc).toBeCloseTo(Math.PI / 2, 2);

    const p24AtFc = Math.abs(evalHpfFreqResponse(f24, 80).phaseRad);
    expect(p24AtFc).toBeCloseTo(Math.PI, 2);

    // 4th-order group delay at cutoff exceeds 2nd-order group delay
    const gd12 = evalGroupDelaySamples(f12, 80);
    const gd24 = evalGroupDelaySamples(f24, 80);
    expect(gd12).toBeGreaterThan(0);
    expect(gd24).toBeGreaterThan(gd12 * 1.5);

    // mix=0 is exact dry pass-through
    const pDry = new UniversalDspProcessorInstance(sr, 'hpf-80hz', { cutoffHz: 320, slope: 1, mix: 0 });
    for (const x of [0, 0.5, -0.75, 0.123456]) {
      expect(pDry.processMono(x)).toBe(x);
    }

    // mix=0.5 performs linear dry/wet parallel blend (and produces expected phase dip near cutoff in 24 dB/oct where wet ≈ -dry)
    const pFull24 = new UniversalDspProcessorInstance(sr, 'hpf-80hz', { cutoffHz: 80, slope: 1, mix: 1 });
    const pHalf24 = new UniversalDspProcessorInstance(sr, 'hpf-80hz', { cutoffHz: 80, slope: 1, mix: 0.5 });
    const pFull12 = new UniversalDspProcessorInstance(sr, 'hpf-80hz', { cutoffHz: 80, slope: 0, mix: 1 });
    const pHalf12 = new UniversalDspProcessorInstance(sr, 'hpf-80hz', { cutoffHz: 80, slope: 0, mix: 0.5 });

    const w = (2 * Math.PI * 80) / sr;
    for (let i = 0; i < 64; i++) {
      const x = Math.sin(w * i);
      const yFull = pFull12.processMono(x);
      const yHalf = pHalf12.processMono(x);
      expect(yHalf).toBeCloseTo(0.5 * x + 0.5 * yFull, 12);
    }

    // Confirm coherent parallel dip near 80 Hz in 24 dB/oct (180° phase shift between wet and dry cancels)
    const gainFull24 = measureSteadyStateSineGainDb(pFull24, 80, sr, 24000, 12000);
    const gainHalf24 = measureSteadyStateSineGainDb(pHalf24, 80, sr, 24000, 12000);
    expect(gainHalf24).toBeLessThan(gainFull24 - 10);
  });

  it('maintains Jury stability, finite outputs, and click-free smoothing under sweeps, abrupt jumps, and live slope switches', () => {
    for (const sr of [44100, 48000]) {
      const hpf = new ButterworthHighpassFilter(sr);
      hpf.setParameters(80, 0, true);

      const inputAmp = 0.5;
      let prevOut = 0;
      let maxDelta = 0;
      let maxAbs = 0;
      let unstableSamples = 0;

      // 1 kHz carrier to verify absence of abrupt click spikes relative to natural sine step
      const w = (2 * Math.PI * 1000) / sr;
      const total = 24000;
      for (let i = 0; i < total; i++) {
        // Gradual sweep, abrupt extreme jumps, repeated mid-transition updates, and live 12 <-> 24 switches
        if (i >= 1000 && i < 5000 && i % 64 === 0) {
          const t = (i - 1000) / 4000;
          hpf.setParameters(30 + t * 290, 0, false);
        } else if (i === 5000) {
          hpf.setParameters(320, 1, false);
        } else if (i === 5050) {
          hpf.setParameters(30, 1, false);
        } else if (i === 5100) {
          hpf.setParameters(280, 0, false);
        } else if (i === 7000) {
          hpf.setParameters(80, 1, false);
        } else if (i === 11000) {
          hpf.setParameters(160, 0, false);
        } else if (i === 15000) {
          hpf.setParameters(320, 1, false);
        } else if (i === 19000) {
          hpf.setParameters(30, 0, false);
        }

        const x = inputAmp * Math.sin(w * i);
        const y = hpf.processSample(x);

        expect(Number.isFinite(y)).toBe(true);
        if (!hpf.isStable()) unstableSamples++;
        if (i > 0) {
          const d = Math.abs(y - prevOut);
          if (d > maxDelta) maxDelta = d;
        }
        if (Math.abs(y) > maxAbs) maxAbs = Math.abs(y);
        prevOut = y;
      }

      expect(unstableSamples).toBe(0);
      expect(maxAbs).toBeLessThan(1.0);
      // Natural max step of 0.5*sin(1kHz) at 44.1kHz is ~0.071; allow modest margin for filter transient
      expect(maxDelta).toBeLessThan(0.2);

      // Once returned to 12 dB/oct and settled, stage 2 automatically drops out of active path
      expect(hpf.getSlopeMode()).toBe(0);
      expect(hpf.isSettled()).toBe(true);
      expect(hpf.isStage2Active()).toBe(false);
    }
  });

  it('guards against NaN, Infinity, and out-of-range parameters without poisoning filter state', () => {
    const hpf = new ButterworthHighpassFilter(48000);
    hpf.setParameters(80, 1, true);

    hpf.setParameters(Number.NaN, Number.NaN, true);
    expect(hpf.isStable()).toBe(true);
    expect(hpf.getSlopeMode()).toBe(0);

    hpf.setParameters(Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, true);
    expect(hpf.isStable()).toBe(true);
    expect(hpf.getSlopeMode()).toBe(0);

    hpf.setParameters(-99999, -5, true);
    expect(hpf.isStable()).toBe(true);
    expect(evalHpfFreqResponse(hpf, 30).magDb).toBeCloseTo(-3.0103, 2);

    hpf.setParameters(99999, 99, true);
    expect(hpf.isStable()).toBe(true);
    expect(evalHpfFreqResponse(hpf, 320).magDb).toBeCloseTo(-3.0103, 2);

    // Raw BiquadFilter rejects non-finite coeffs/params
    const bq = new BiquadFilter(48000);
    bq.setParameters('highpass', 100, BUTTERWORTH_2_Q, 0, true);
    const refB0 = bq.getRawB0();
    bq.setCoefficients(Number.NaN, 0, 0, 0, 0, true);
    expect(bq.getRawB0()).toBe(refB0);
    expect(bq.isCoefficientsStable()).toBe(true);

    const proc = new UniversalDspProcessorInstance(48000, 'hpf-80hz', {
      cutoffHz: Number.NaN,
      slope: Number.POSITIVE_INFINITY,
      mix: 5,
    });
    const y = proc.processMono(0.25);
    expect(Number.isFinite(y)).toBe(true);
  });

  it('maintains independent stereo L/R state, zero crosstalk, clean mono isolation, reset, bypass, and sample/block equivalence', () => {
    const sr = 48000;
    const proc = new UniversalDspProcessorInstance(sr, 'hpf-80hz', { cutoffHz: 120, slope: 1, mix: 1 });
    const out = { left: 0, right: 0 };

    // Impulse on Left only -> Right must remain strictly 0 (zero crosstalk)
    proc.processStereo(1.0, 0.0, out);
    expect(Math.abs(out.left)).toBeGreaterThan(0.9);
    expect(out.right).toBe(0);
    for (let i = 0; i < 64; i++) {
      proc.processStereo(0.0, 0.0, out);
      expect(out.right).toBe(0);
    }

    // Mono path must NOT touch or dirty Right filter state
    proc.reset();
    const monoImp = proc.processMono(1.0);
    expect(Math.abs(monoImp)).toBeGreaterThan(0.9);
    proc.processStereo(0.0, 0.0, out);
    expect(out.right).toBe(0);

    // Reset clears both channels cleanly
    proc.reset();
    proc.processStereo(0.0, 0.0, out);
    expect(out.left).toBe(0);
    expect(out.right).toBe(0);

    // Bypass & post-bypass recovery
    proc.configure('hpf-80hz', { cutoffHz: 80, slope: 1, mix: 1 }, true, true);
    proc.processStereo(0.75, -0.5, out);
    expect(out.left).toBe(0.75);
    expect(out.right).toBe(-0.5);
    proc.configure('hpf-80hz', { cutoffHz: 80, slope: 1, mix: 1 }, false, true);
    proc.processStereo(0.75, -0.5, out);
    expect(Number.isFinite(out.left)).toBe(true);
    expect(Number.isFinite(out.right)).toBe(true);

    // Sample-by-sample vs Block-in-place equivalence (Float32 & Float64, mix=1 & mix=0.5)
    for (const mix of [1, 0.5]) {
      const pSample = new UniversalDspProcessorInstance(sr, 'hpf-80hz', { cutoffHz: 100, slope: 1, mix });
      const pBlock = new UniversalDspProcessorInstance(sr, 'hpf-80hz', { cutoffHz: 100, slope: 1, mix });
      const n = 256;

      const sL64 = new Float64Array(n);
      const sR64 = new Float64Array(n);
      const bL64 = new Float64Array(n);
      const bR64 = new Float64Array(n);
      const bL32 = new Float32Array(n);
      const bR32 = new Float32Array(n);

      for (let i = 0; i < n; i++) {
        const l = Math.sin((2 * Math.PI * 55 * i) / sr) * 0.6 + Math.sin((2 * Math.PI * 1800 * i) / sr) * 0.3;
        const r = Math.cos((2 * Math.PI * 130 * i) / sr) * 0.5 - Math.sin((2 * Math.PI * 4200 * i) / sr) * 0.25;
        sL64[i] = l;
        sR64[i] = r;
        bL64[i] = l;
        bR64[i] = r;
        bL32[i] = l;
        bR32[i] = r;
      }

      for (let i = 0; i < n; i++) {
        pSample.processStereo(sL64[i], sR64[i], out);
        sL64[i] = out.left;
        sR64[i] = out.right;
      }
      pBlock.processStereoBlock(bL64, bR64, n);
      for (let i = 0; i < n; i++) {
        expect(bL64[i]).toBeCloseTo(sL64[i], 12);
        expect(bR64[i]).toBeCloseTo(sR64[i], 12);
      }

      const pBlock32 = new UniversalDspProcessorInstance(sr, 'hpf-80hz', { cutoffHz: 100, slope: 1, mix });
      pBlock32.processStereoBlock(bL32, bR32, n);
      for (let i = 0; i < n; i++) {
        expect(bL32[i]).toBeCloseTo(sL64[i], 5);
        expect(bR32[i]).toBeCloseTo(sR64[i], 5);
      }

      // Mono block equivalence
      const mSample = new UniversalDspProcessorInstance(sr, 'hpf-80hz', { cutoffHz: 100, slope: 1, mix });
      const mBlock = new UniversalDspProcessorInstance(sr, 'hpf-80hz', { cutoffHz: 100, slope: 1, mix });
      const ms = new Float64Array(n);
      const mb = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        const v = Math.sin((2 * Math.PI * 75 * i) / sr) * 0.4;
        ms[i] = mSample.processMono(v);
        mb[i] = v;
      }
      mBlock.processMonoBlock(mb, n);
      for (let i = 0; i < n; i++) {
        expect(mb[i]).toBeCloseTo(ms[i], 12);
      }
    }
  });

  it('handles impulse, step, low-frequency, and mixed transients without NaN/Inf or abnormal overshoot', () => {
    const sr = 48000;
    for (const slope of [0, 1]) {
      const p = new UniversalDspProcessorInstance(sr, 'hpf-80hz', { cutoffHz: 80, slope, mix: 1 });

      // Unit impulse decays cleanly to near zero
      let maxImp = 0;
      let last = 0;
      for (let i = 0; i < 8000; i++) {
        const y = p.processMono(i === 0 ? 1 : 0);
        expect(Number.isFinite(y)).toBe(true);
        if (Math.abs(y) > maxImp) maxImp = Math.abs(y);
        last = y;
      }
      expect(maxImp).toBeLessThan(1.05);
      expect(Math.abs(last)).toBeLessThan(1e-4);

      // Step response rejects DC to near zero
      p.reset();
      for (let i = 0; i < 8000; i++) {
        const y = p.processMono(1.0);
        expect(Number.isFinite(y)).toBe(true);
        last = y;
      }
      expect(Math.abs(last)).toBeLessThan(1e-3);

      // Mixed 40 Hz + 2 kHz: low removed, high preserved
      p.reset();
      let rmsLowRef = 0;
      let rmsOut = 0;
      const start = 12000;
      const end = 24000;
      for (let i = 0; i < end; i++) {
        const low = 0.5 * Math.sin((2 * Math.PI * 40 * i) / sr);
        const high = 0.5 * Math.sin((2 * Math.PI * 2000 * i) / sr);
        const y = p.processMono(low + high);
        expect(Number.isFinite(y)).toBe(true);
        if (i >= start) {
          rmsLowRef += high * high;
          rmsOut += y * y;
        }
      }
      const ratio = Math.sqrt(rmsOut / rmsLowRef);
      expect(ratio).toBeGreaterThan(0.95);
      expect(ratio).toBeLessThan(slope === 1 ? 1.02 : 1.08);
    }
  });

  it('preserves legacy configs without slope, persists slope=1, supports automation, matches Channel.ts insertHpf, and integrates with UniversalRoutingEngine', () => {
    const sr = 48000;

    // Old config omitting slope defaults cleanly to 12 dB/oct
    const pLegacy = new UniversalDspProcessorInstance(sr, 'hpf-80hz', { cutoffHz: 80, mix: 1 });
    const pRef12 = new UniversalDspProcessorInstance(sr, 'hpf-80hz', { cutoffHz: 80, slope: 0, mix: 1 });
    for (let i = 0; i < 256; i++) {
      const x = Math.sin((2 * Math.PI * 40 * i) / sr);
      expect(pLegacy.processMono(x)).toBeCloseTo(pRef12.processMono(x), 14);
    }

    // Legacy Channel.ts insertHpf parity with universal hpf-80hz (80 Hz, 12 dB/oct)
    const ch = new MixerChannel(sr, makeChan(1, { inputSelect: 'line' }));
    ch.setAccessInsert('hpf-80hz');
    const hpfChRef = new ButterworthHighpassFilter(sr);
    hpfChRef.setParameters(HPF_80HZ_DEFAULT_HZ, 0, true);
    // Access internal insertHpf via reset + identical known path check through sample impulse parity
    const chImpulse = (ch as unknown as { processLegacyAccessInsert: (x: number) => number }).processLegacyAccessInsert(1);
    const refImpulse = hpfChRef.processSample(1);
    expect(chImpulse).toBeCloseTo(refImpulse, 14);

    // Automation updates cutoffHz, slope, mix smoothly
    const pAuto = new UniversalDspProcessorInstance(sr, 'hpf-80hz', { cutoffHz: 80, slope: 0, mix: 1 });
    pAuto.applyAutomatedParam('cutoffHz', 160);
    pAuto.applyAutomatedParam('slope', 1);
    pAuto.applyAutomatedParam('mix', 0.8);
    for (let i = 0; i < 2000; i++) {
      const y = pAuto.processMono(Math.sin((2 * Math.PI * 60 * i) / sr));
      expect(Number.isFinite(y)).toBe(true);
    }

    // Session persistence round-trip preserves slope=1 and defaults omitted slope
    const routing = createDefaultUniversalRoutingConfig(TASCAM_244_CAPABILITIES);
    routing.processorSlots.push({
      id: 'slot-hpf-24',
      label: 'HPF 24',
      processorType: 'hpf-80hz',
      bypassed: false,
      params: { cutoffHz: 160, slope: 1, mix: 1 },
    });
    const pkg = exportPortableSessionPackage({
      sessionId: 'test-hpf-session',
      name: 'HPF Test',
      createdAt: 0,
      updatedAt: 0,
      cassetteLength: 'C-60',
      dbxEnabled: false,
      channels: [makeChan(1), makeChan(2), makeChan(3), makeChan(4)],
      masterVolume: 0.7,
      cueMix: 0,
      pitchRatio: 1,
      markers: [],
      universalRouting: routing,
    });
    const parsed = parsePortableSessionPackage(pkg);
    const slot = parsed.session.universalRouting?.processorSlots.find((s) => s.id === 'slot-hpf-24');
    expect(slot?.params.slope).toBe(1);
    expect(slot?.params.cutoffHz).toBe(160);

    // UniversalRoutingEngine offline render integration: 24 dB/oct attenuates 60 Hz substantially more than 12 dB/oct
    const totalSamples = 16384;
    const totalLen = getCassettePhysicalLengthMeters('C-60');
    const tape = new SparseTapeMedium(4, totalLen);
    const lineBuf = new Float32Array(totalSamples);
    const zeroBuf = new Float32Array(totalSamples);
    for (let i = 0; i < totalSamples; i++) {
      lineBuf[i] = 0.25 * Math.sin((2 * Math.PI * 60 * i) / sr);
    }

    const renderSlope = (slope: number | undefined) => {
      const tr = new TransportEngine(totalLen);
      const k = new Tascam244DspKernel(sr, tape, tr);
      k.setDbxEnabled(false);
      k.setChannelState(0, makeChan(1, { inputSelect: 'line', busLAssign: 'L', busRAssign: 'R' }), true);
      for (let c = 1; c < 4; c++) {
        k.setChannelState(c, makeChan((c + 1) as 2 | 3 | 4, { inputSelect: 'off' }), true);
      }
      const cfg = createDefaultUniversalRoutingConfig(TASCAM_244_CAPABILITIES);
      const params: Record<string, number> = { cutoffHz: 240, mix: 1 };
      if (slope !== undefined) params.slope = slope;
      cfg.processorSlots.push({
        id: 'slot-routing-hpf',
        label: 'HPF Routing',
        processorType: 'hpf-80hz',
        bypassed: false,
        params,
      });
      cfg.connections.push({
        id: 'conn-routing-hpf',
        type: 'insert',
        sourceNodeId: 'ch-1:post-eq',
        destinationNodeId: 'ch-1:post-eq',
        signalType: 'insert-chain',
        channelFormat: 'mono',
        conversionMode: 'auto',
        enabled: true,
        virtualExternal: true,
        params: { gain: 1, pan: 0 },
        processorSlotIds: ['slot-routing-hpf'],
      });
      k.setUniversalRoutingConfig(cfg, true);
      tr.pressPlay();
      return renderKernelOffline({
        kernel: k,
        totalSamples,
        blockSize: 256,
        inputs: [lineBuf, zeroBuf, zeroBuf, zeroBuf],
      });
    };

    const outDefault = renderSlope(undefined);
    const out12 = renderSlope(0);
    const out24 = renderSlope(1);

    const rmsDefault = rmsSlice(outDefault.left, 4000, totalSamples);
    const rms12 = rmsSlice(out12.left, 4000, totalSamples);
    const rms24 = rmsSlice(out24.left, 4000, totalSamples);

    expect(rms12).toBeGreaterThan(0.001);
    expect(rmsDefault).toBeCloseTo(rms12, 6);
    expect(rms24).toBeLessThan(rms12 * 0.35);
  });
});
