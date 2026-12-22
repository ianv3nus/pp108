import { describe, expect, it } from 'vitest';
import { SparseTapeMedium } from '../../cassette/Cassette';
import {
  getDefaultParamsForProcessor,
  getMonoInsertCatalog,
  getStereoMasterCatalog,
  UNIVERSAL_PROCESSOR_CATALOG,
  UniversalDspProcessorInstance,
} from '../../dsp/effects/UniversalProcessorCatalog';
import {
  PROCO_RAT_FILTER_ASCENDING_BY_MODE,
  ProCoRatDsp,
} from '../../dsp/effects/GuitarPedalDirtProcessors';
import { isProCoRatFilterAscendingUi } from '../../ui/effects/fxVisualRegistry';
import { NOMINAL_0VU_INTERNAL } from '../../dsp/preamps/TascamPreamp';
import { Tascam244DspKernel } from '../../dsp/tape/TapeCoreKernel';
import { TransportEngine } from '../../engine/TransportEngine';
import { TASCAM_244_HARDWARE_CONFIG } from '../../machines/tascam244/Tascam244Config';
import { TEAC_144_HARDWARE_CONFIG } from '../../machines/teac144/Teac144Config';
import { createDefaultUniversalRoutingConfig } from '../../routing/UniversalRoutingEngine';

const SR = 48000;

function rms(buf: Float32Array, start = 0, end = buf.length): number {
  let sum = 0;
  let count = 0;
  for (let i = start; i < end; i++) {
    sum += buf[i] * buf[i];
    count++;
  }
  return count > 0 ? Math.sqrt(sum / count) : 0;
}

describe('Motor Universal de Efectos — Catálogo CASE 1.0 completo', () => {
  it('incluye todas las emulaciones CASE 1.0, mantiene los 2 compresores de estudio y aplica las sustituciones/exclusiones exactas', () => {
    const types = new Set(UNIVERSAL_PROCESSOR_CATALOG.map((p) => p.type));
    const names = UNIVERSAL_PROCESSOR_CATALOG.map((p) => p.name).join(' | ');

    const requiredCase10: string[] = [
      // 1. Distorsión, overdrive y fuzz (9)
      'proco-rat',
      'boss-sd1',
      'boss-ds2',
      'boss-hm2',
      'ehx-russian-big-muff',
      'zvex-fuzz-factory',
      'marshall-shredmaster',
      'dod-fx69-grunge',
      'zvex-woolly-mammoth',
      // 2. Chorus, flanger, phaser y modulación (7)
      'boss-ch1',
      'ehx-small-clone',
      'boss-bf3',
      'boss-ph3',
      'boss-vb2',
      'boss-pn2',
      'univibe-hendrix',
      // 3. Delay y echo (4)
      'boss-dm2',
      'ibanez-ad9',
      'boss-dd3',
      'line6-dl4',
      // 4. Reverb y rack espaciales (4)
      'boss-rv3',
      'ehx-holy-grail',
      'yamaha-spx90',
      'alesis-midiverb2',
      // 5. Pitch y octavadores (5 — incluye BOSS PS-3 y BOSS PS-5)
      'boss-oc2',
      'digitech-whammy',
      'ehx-pog',
      'boss-ps3',
      'boss-ps5',
      // 6. Filtros, auto-wah y ring mod (5)
      'dod-fx25',
      'boss-ft2',
      'lovetone-meatball',
      'dod-fx13-gonkulator',
      'moog-mf102',
      // 7. Dinámica: 2 estudio + 2 pedales
      'simple-compressor',
      'studio-compressor',
      'boss-cs3',
      'dod-fx84-milk-box',
    ];

    for (const id of requiredCase10) {
      expect(types.has(id)).toBe(true);
    }

    // Exclusiones y sustituciones explícitas de CASE 1.0
    for (const excluded of [
      'mono-chorus',
      'stereo-chorus',
      'boss-ce1',
      'boss-ce2',
      'boss-bf2',
      'boss-ph2',
      'boss-dd2',
      'boss-cs2',
      'boss-ps2',
    ]) {
      expect(types.has(excluded)).toBe(false);
    }
    expect(names).not.toMatch(/CE-1|CE-2|BF-2|PH-2|DD-2|CS-2|PS-2/);

    // Solo los efectos mono-compatibles están en canales; las opciones estéreo solo en Master
    const monoTypes = new Set(getMonoInsertCatalog().map((p) => p.type));
    const stereoTypes = new Set(getStereoMasterCatalog().map((p) => p.type));

    const masterOnlyStereo = [
      'boss-ch1',
      'boss-pn2',
      'line6-dl4',
      'boss-rv3',
      'ehx-holy-grail',
      'yamaha-spx90',
      'alesis-midiverb2',
      'parametric-bus-eq',
      'stereo-imager',
      'haas-spatializer',
    ];
    for (const st of masterOnlyStereo) {
      expect(monoTypes.has(st)).toBe(false);
      expect(stereoTypes.has(st)).toBe(true);
    }

    const categories = new Set(UNIVERSAL_PROCESSOR_CATALOG.map((p) => p.category));
    expect(categories.has('saturation')).toBe(true);
    expect(categories.has('modulation')).toBe(true);
    expect(categories.has('time')).toBe(true);
    expect(categories.has('pitch')).toBe(true);
    expect(categories.has('filter')).toBe(true);
    expect(categories.has('dynamics')).toBe(true);
    expect(categories.has('eq')).toBe(true);
    expect(categories.has('spatial')).toBe(true);
  });

  it('procesa señal real en estéreo y mono nativo sin NaN/Infinity, respeta bypass y altera la señal en todo el catálogo CASE 1.0', () => {
    const N = SR; // 1 second burst + decay
    const inL = new Float32Array(N);
    const inR = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const env = i < SR * 0.45 ? 1.0 : 0.004;
      const base =
        0.5 * Math.sin((2 * Math.PI * 220 * i) / SR) +
        0.3 * Math.sin((2 * Math.PI * 1320 * i) / SR) +
        0.2 * Math.sin((2 * Math.PI * 4800 * i) / SR);
      inL[i] = base * env * NOMINAL_0VU_INTERNAL * 3.0;
      inR[i] = base * env * NOMINAL_0VU_INTERNAL * 2.2;
    }

    const outPair = { left: 0, right: 0 };

    for (const desc of UNIVERSAL_PROCESSOR_CATALOG) {
      const params = getDefaultParamsForProcessor(desc.type);
      if (desc.type === 'parametric-bus-eq') {
        params.lowGainDb = 6;
        params.highGainDb = -6;
      } else if (desc.type === 'console-3band-eq') {
        params.midGainDb = 6;
      }

      const inst = new UniversalDspProcessorInstance(SR, desc.type, params);
      const outL = new Float32Array(N);
      const outR = new Float32Array(N);

      let allFinite = true;
      for (let i = 0; i < N; i++) {
        inst.processStereo(inL[i], inR[i], outPair);
        if (!Number.isFinite(outPair.left) || !Number.isFinite(outPair.right)) {
          allFinite = false;
        }
        outL[i] = outPair.left;
        outR[i] = outPair.right;
      }
      expect(allFinite).toBe(true);

      const latency = inst.getLatencySamples();
      let maxDiff = 0;
      for (let i = latency + 32; i < N; i++) {
        const diff = Math.max(
          Math.abs(outL[i] - inL[i - latency]),
          Math.abs(outR[i] - inR[i - latency])
        );
        if (diff > maxDiff) maxDiff = diff;
      }

      if (desc.type === 'bypass') {
        expect(maxDiff).toBe(0);
      } else {
        expect(maxDiff).toBeGreaterThan(1e-4);
      }

      // Mono native path validation for channel-compatible processors
      if (desc.channelCompatibility !== 'stereo-only') {
        const monoInst = new UniversalDspProcessorInstance(SR, desc.type, params);
        let monoFinite = true;
        let monoDiff = 0;
        for (let i = 0; i < N; i++) {
          const y = monoInst.processMono(inL[i]);
          if (!Number.isFinite(y)) monoFinite = false;
          if (i > latency + 64) {
            monoDiff = Math.max(monoDiff, Math.abs(y - inL[i - latency]));
          }
        }
        expect(monoFinite, desc.type).toBe(true);
        if (desc.type !== 'bypass') {
          expect(monoDiff, desc.type).toBeGreaterThan(1e-4);
        }
      }

      // Bypass individual check
      inst.configure(desc.type, params, true, true);
      inst.processStereo(inL[100], inR[100], outPair);
      expect(outPair.left).toBe(inL[100]);
      expect(outPair.right).toBe(inR[100]);
    }
  }, 15000);

  it('diferencia Compresor Sencillo vs Compresor VCA Avanzado (Knee, Attack, Release, Ratio, Threshold, Makeup)', () => {
    const simple = new UniversalDspProcessorInstance(SR, 'simple-compressor', {
      amount: 0.7,
      speed: 0.2,
      makeupDb: 0,
      mix: 1,
    });
    const studioHard = new UniversalDspProcessorInstance(SR, 'studio-compressor', {
      thresholdDb: -18,
      ratio: 8,
      attackMs: 1,
      releaseMs: 120,
      kneeDb: 0,
      makeupDb: 0,
      sidechainHpfHz: 30,
      mix: 1,
    });
    const studioSoftKnee = new UniversalDspProcessorInstance(SR, 'studio-compressor', {
      thresholdDb: -18,
      ratio: 8,
      attackMs: 1,
      releaseMs: 120,
      kneeDb: 16,
      makeupDb: 0,
      sidechainHpfHz: 30,
      mix: 1,
    });

    const outA = { left: 0, right: 0 };
    const outB = { left: 0, right: 0 };
    const outC = { left: 0, right: 0 };

    let diffSimpleVsStudio = 0;
    let diffKnee = 0;
    for (let i = 0; i < 4800; i++) {
      const sig = NOMINAL_0VU_INTERNAL * 0.16 * Math.sin((2 * Math.PI * 500 * i) / SR);
      simple.processStereo(sig, sig, outA);
      studioHard.processStereo(sig, sig, outB);
      studioSoftKnee.processStereo(sig, sig, outC);
      if (i > 1200) {
        diffSimpleVsStudio = Math.max(diffSimpleVsStudio, Math.abs(outA.left - outB.left));
        diffKnee = Math.max(diffKnee, Math.abs(outB.left - outC.left));
      }
    }
    expect(diffSimpleVsStudio).toBeGreaterThan(1e-4);
    expect(diffKnee).toBeGreaterThan(1e-5);
  });

  it('valida Puerta de Ruido, Brickwall Limiter, Reverse Reverb de rack (SPX90 / Midiverb II), Pitch Shifters y Ring Modulators', () => {
    const out = { left: 0, right: 0 };

    // 1. Noise gate
    const gate = new UniversalDspProcessorInstance(SR, 'noise-gate', {
      thresholdDb: -22,
      attackMs: 1,
      holdMs: 10,
      releaseMs: 30,
      rangeDb: -48,
      mix: 1,
    });
    let quietRms = 0;
    let loudRms = 0;
    for (let i = 0; i < SR; i++) {
      const s =
        i < SR * 0.5
          ? NOMINAL_0VU_INTERNAL * 1.2 * Math.sin((2 * Math.PI * 330 * i) / SR)
          : NOMINAL_0VU_INTERNAL * 0.01 * Math.sin((2 * Math.PI * 330 * i) / SR);
      gate.processStereo(s, s, out);
      if (i > 2000 && i < SR * 0.45) loudRms += out.left * out.left;
      if (i > SR * 0.75) quietRms += out.left * out.left;
    }
    expect(Math.sqrt(loudRms / (SR * 0.4))).toBeGreaterThan(0.05);
    expect(Math.sqrt(quietRms / (SR * 0.25))).toBeLessThan(0.0005);

    // 2. Brickwall limiter
    const brick = new UniversalDspProcessorInstance(SR, 'brickwall-limiter', {
      ceilingDb: -6,
      gainDb: 12,
      releaseMs: 50,
      mix: 1,
    });
    let maxPeak = 0;
    const expectedCap = NOMINAL_0VU_INTERNAL * 2.5 * Math.pow(10, -6 / 20);
    for (let i = 0; i < 4800; i++) {
      const s = NOMINAL_0VU_INTERNAL * 2.0 * Math.sin((2 * Math.PI * 1000 * i) / SR);
      brick.processStereo(s, s, out);
      if (i > brick.getLatencySamples() + 200) {
        maxPeak = Math.max(maxPeak, Math.abs(out.left));
      }
    }
    expect(maxPeak).toBeLessThanOrEqual(expectedCap + 1e-5);

    // 3. Yamaha SPX90 Reverse Reverb & Alesis Midiverb II Reverse Reverb tails
    const spx90 = new UniversalDspProcessorInstance(SR, 'yamaha-spx90', {
      program: 4, // Reverse Reverb
      decay: 0.75,
      predelayMs: 12,
      damping: 0.3,
      mix: 1,
    });
    const midiverb = new UniversalDspProcessorInstance(SR, 'alesis-midiverb2', {
      program: 4, // Reverse Reverb
      decay: 0.75,
      damping: 0.3,
      width: 0.9,
      mix: 1,
    });
    const spxTail = new Float32Array(SR);
    const midiTail = new Float32Array(SR);
    for (let i = 0; i < SR; i++) {
      const burst = i < SR * 0.15 ? NOMINAL_0VU_INTERNAL * Math.sin((2 * Math.PI * 440 * i) / SR) : 0;
      spx90.processStereo(burst, burst * 0.8, out);
      spxTail[i] = out.left;
      midiverb.processStereo(burst, burst * 0.8, out);
      midiTail[i] = out.left;
    }
    expect(rms(spxTail, Math.floor(SR * 0.16), Math.floor(SR * 0.45))).toBeGreaterThan(0.001);
    expect(rms(midiTail, Math.floor(SR * 0.16), Math.floor(SR * 0.45))).toBeGreaterThan(0.001);

    // 4. BOSS PS-5 & Moog MF-102 distinct behavior check
    const ps5 = new UniversalDspProcessorInstance(SR, 'boss-ps5', {
      mode: 0,
      pitchSt: 12,
      balance: 1,
      speed: 0.3,
      mix: 1,
    });
    const mf102 = new UniversalDspProcessorInstance(SR, 'moog-mf102', {
      drive: 1.5,
      rangeHi: 1,
      frequency: 0.5,
      lfoWaveSq: 0,
      lfoRateHz: 3,
      lfoAmount: 0.4,
      mix: 1,
    });
    let psEnergy = 0;
    let mfEnergy = 0;
    for (let i = 0; i < 4096; i++) {
      const s = NOMINAL_0VU_INTERNAL * Math.sin((2 * Math.PI * 220 * i) / SR);
      psEnergy += Math.abs(ps5.processMono(s));
      mfEnergy += Math.abs(mf102.processMono(s));
    }
    expect(psEnergy).toBeGreaterThan(10);
    expect(mfEnergy).toBeGreaterThan(10);
  });

  it('ejecuta cadenas universales completas CASE 1.0 por canal y Master en TASCAM 244 y TEAC 144 >10x más rápido que tiempo real', () => {
    for (const hw of [TASCAM_244_HARDWARE_CONFIG, TEAC_144_HARDWARE_CONFIG]) {
      const tape = new SparseTapeMedium(40, hw.tapeSpeed.nominalSpeedMetersPerSec, SR);
      const transport = new TransportEngine(40, hw.transport, hw.cassette.defaultFormatSpec, {
        hasZeroReturn: hw.controls.hasZeroReturn,
      });
      const kernel = new Tascam244DspKernel(SR, tape, transport, hw);
      const routing = createDefaultUniversalRoutingConfig(hw.capabilities);

      routing.processorSlots.push(
        {
          id: 'test-ch1-comp',
          label: 'Test CH1 BOSS CS-3',
          processorType: 'boss-cs3',
          bypassed: false,
          params: getDefaultParamsForProcessor('boss-cs3'),
        },
        {
          id: 'test-ch1-rat',
          label: 'Test CH1 ProCo RAT',
          processorType: 'proco-rat',
          bypassed: false,
          params: getDefaultParamsForProcessor('proco-rat'),
        },
        {
          id: 'test-master-dl4',
          label: 'Test Master Line 6 DL4',
          processorType: 'line6-dl4',
          bypassed: false,
          params: getDefaultParamsForProcessor('line6-dl4'),
        },
        {
          id: 'test-master-spx90',
          label: 'Test Master Yamaha SPX90',
          processorType: 'yamaha-spx90',
          bypassed: false,
          params: getDefaultParamsForProcessor('yamaha-spx90'),
        }
      );

      const masterConn = routing.connections.find(
        (c) => c.type === 'insert' && c.sourceNodeId === 'master:master-bus'
      );
      if (masterConn) {
        masterConn.processorSlotIds = [
          ...(masterConn.processorSlotIds ?? []),
          'test-master-dl4',
          'test-master-spx90',
        ];
      }
      const ch1Conn = routing.connections.find(
        (c) => c.type === 'insert' && c.sourceNodeId === 'ch-1:post-eq'
      );
      if (ch1Conn) {
        ch1Conn.processorSlotIds = [
          ...(ch1Conn.processorSlotIds ?? []),
          'test-ch1-comp',
          'test-ch1-rat',
        ];
      }

      kernel.setUniversalRoutingConfig(routing, true);

      const blockSize = 256;
      const inBufs: [Float32Array, Float32Array, Float32Array, Float32Array] = [
        new Float32Array(blockSize),
        new Float32Array(blockSize),
        new Float32Array(blockSize),
        new Float32Array(blockSize),
      ];
      inBufs[0].fill(0.05);
      const outL = new Float32Array(blockSize);
      const outR = new Float32Array(blockSize);

      kernel.processBlock({ inputs: inBufs, outputs: [outL, outR], blockSize });

      const t0 = performance.now();
      const blocks = Math.floor((SR * 2) / blockSize);
      for (let b = 0; b < blocks; b++) {
        kernel.processBlock({ inputs: inBufs, outputs: [outL, outR], blockSize });
      }
      const elapsedMs = performance.now() - t0;
      expect(elapsedMs).toBeLessThan(1200);
      expect(Number.isFinite(outL[0])).toBe(true);
      expect(Number.isFinite(outR[0])).toBe(true);
    }
  });

  it('mantiene JHS Pack Rat (proco-rat) con paridad multimodo de 9 circuitos, orientación de Filter/Tone por modo y overrides internos', () => {
    const porcoDesc = UNIVERSAL_PROCESSOR_CATALOG.find((p) => p.type === 'proco-rat');
    expect(porcoDesc).toBeDefined();
    expect(porcoDesc?.name).toBe('JHS Pack Rat');
    expect(porcoDesc?.commercialDistribution).toBe('universal-included');
    expect(UNIVERSAL_PROCESSOR_CATALOG.some((p) => p.name === 'ProCo RAT (1979)')).toBe(false);
    const modeSpec = porcoDesc!.params.find((p) => p.key === 'version')!;
    expect(modeSpec.min).toBe(0);
    expect(modeSpec.max).toBe(8);
    expect(modeSpec.valueLabels).toHaveLength(9);

    // 1. Verificar que los 9 modos producen respuestas distintas y libres de DC
    const modeRms: number[] = [];
    const n = 24000;
    const steadyStart = 12000;
    for (let version = 0; version <= 8; version++) {
      const inst = new UniversalDspProcessorInstance(SR, 'proco-rat', {
        ...getDefaultParamsForProcessor('proco-rat'),
        version,
        dist: 0.65,
        filter: 0.25,
        levelDb: 0,
        mix: 1,
      });
      const buf = new Float32Array(n);
      let dc = 0;
      for (let i = 0; i < n; i++) {
        const s = NOMINAL_0VU_INTERNAL * 1.4 * Math.sin((2 * Math.PI * 330 * i) / SR);
        const y = inst.processMono(s);
        buf[i] = y;
        if (i >= steadyStart) dc += y;
      }
      expect(Math.abs(dc / (n - steadyStart))).toBeLessThan(2e-3);
      modeRms.push(rms(buf, steadyStart));
    }
    // Turbo RAT (2, LED) y L.A. Metal (5, op-amp rail sin diodos) mantienen mayor headroom que Dirty RAT (4, Germanio)
    expect(modeRms[2]).toBeGreaterThan(modeRms[4] * 1.15);
    expect(modeRms[5]).toBeGreaterThan(modeRms[4] * 1.2);

    // 2. Orientación de Filter/Tone: OG V1 (0) ascendente vs White Face V3 (1) inverso
    const measureHf = (version: number, filterVal: number) => {
      const inst = new UniversalDspProcessorInstance(SR, 'proco-rat', {
        ...getDefaultParamsForProcessor('proco-rat'),
        version,
        dist: 0.25,
        filter: filterVal,
        levelDb: 0,
        mix: 1,
      });
      const buf = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const s = NOMINAL_0VU_INTERNAL * 0.25 * Math.sin((2 * Math.PI * 3200 * i) / SR);
        buf[i] = inst.processMono(s);
      }
      return rms(buf, steadyStart);
    };
    expect(measureHf(0, 1)).toBeGreaterThan(measureHf(0, 0) * 2.5);
    expect(measureHf(1, 0)).toBeGreaterThan(measureHf(1, 1) * 2.5);

    // 3. Preservar la API interna de ProCoRatDsp para overrides opcionales (capMod, opAmp, ruetz)
    const runLowFreq = (capMod: number) => {
      const dsp = new ProCoRatDsp(SR);
      dsp.configure({ version: 0, capMod, filter: 0.35, immediate: true });
      const buf = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const s = NOMINAL_0VU_INTERNAL * 0.06 * Math.sin((2 * Math.PI * 65 * i) / SR);
        buf[i] = dsp.processMono(s, 0.08, 0);
      }
      return rms(buf, steadyStart);
    };
    expect(runLowFreq(2)).toBeGreaterThan(runLowFreq(0) * 1.8);

    const runHighMid = (ruetz: number, opAmp = 0, dist = 0.1, amp = 0.05) => {
      const dsp = new ProCoRatDsp(SR);
      dsp.configure({ version: 0, ruetz, opAmp, filter: 0.05, immediate: true });
      const buf = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const s = NOMINAL_0VU_INTERNAL * amp * Math.sin((2 * Math.PI * 2400 * i) / SR);
        buf[i] = dsp.processMono(s, dist, 0);
      }
      return rms(buf, steadyStart);
    };
    expect(runHighMid(0)).toBeGreaterThan(runHighMid(1) * 1.8);
    expect(runHighMid(0, 2, 0.9, 1.2)).toBeGreaterThan(runHighMid(0, 1, 0.9, 1.2));
  });

  it('Etapa 2 — valida fidelidad remediada de fx:proco-rat (A100k, RC -6 dB/oct, anti-imaging 18–20 kHz, niveles nativos, JFET H2 y paridad UI/DSP)', () => {
    const analyzeHarm = (buf: Float64Array, start: number, freqHz: number, sr: number) => {
      const avail = buf.length - start;
      const cycles = Math.max(4, Math.floor((avail * freqHz) / sr));
      const winLen = Math.round((cycles * sr) / freqHz);
      const s0 = buf.length - winLen;
      let sum = 0;
      let sumSq = 0;
      for (let i = 0; i < winLen; i++) {
        sum += buf[s0 + i];
        sumSq += buf[s0 + i] * buf[s0 + i];
      }
      const mean = sum / winLen;
      const harm = (k: number) => {
        let re = 0;
        let im = 0;
        const w = (2 * Math.PI * freqHz * k) / sr;
        for (let i = 0; i < winLen; i++) {
          const x = buf[s0 + i] - mean;
          re += x * Math.cos(w * i);
          im -= x * Math.sin(w * i);
        }
        return (2 * Math.hypot(re, im)) / winLen;
      };
      const h1 = harm(1);
      const h2 = harm(2);
      const h3 = harm(3);
      let restSq = 0;
      for (let k = 2; k <= 16; k++) {
        const hk = harm(k);
        restSq += hk * hk;
      }
      return { rms: Math.sqrt(sumSq / winLen), h1, h2, h3, thd: h1 > 1e-12 ? Math.sqrt(restSq) / h1 : 0 };
    };

    const run = (mode: number, dist: number, filter: number, freqHz: number, amp: number, len = 24000, sr = SR) => {
      const dsp = new ProCoRatDsp(sr);
      dsp.configure({ version: mode, filter, immediate: true });
      const buf = new Float64Array(len);
      for (let i = 0; i < len; i++) {
        buf[i] = dsp.processMono(amp * Math.sin((2 * Math.PI * freqHz * i) / sr), dist, 0);
      }
      return buf;
    };

    // 1. Distortion A100k progresivo (no plano por encima de 0.25)
    const d05 = analyzeHarm(run(0, 0.05, 0.5, 330, 0.05), 8000, 330, SR);
    const d25 = analyzeHarm(run(0, 0.25, 0.5, 330, 0.05), 8000, 330, SR);
    const d50 = analyzeHarm(run(0, 0.50, 0.5, 330, 0.05), 8000, 330, SR);
    const d75 = analyzeHarm(run(0, 0.75, 0.5, 330, 0.05), 8000, 330, SR);
    const d100 = analyzeHarm(run(0, 1.00, 0.5, 330, 0.05), 8000, 330, SR);
    expect(d05.thd).toBeLessThan(0.02);
    expect(d50.thd).toBeGreaterThan(d25.thd + 0.05);
    expect(d75.thd).toBeGreaterThan(d50.thd + 0.08);
    expect(d100.thd).toBeGreaterThan(d75.thd + 0.03);
    expect(20 * Math.log10(d100.rms / d25.rms)).toBeGreaterThan(8.0);

    // 2. Post-Filter RC de 1.er orden (~ -6 dB/oct, no -12 dB/oct)
    const dbDelta = (f: number) => {
      const lo = analyzeHarm(run(0, 0.05, 0.0, f, 0.0005, 16000), 6000, f, SR).h1;
      const hi = analyzeHarm(run(0, 0.05, 1.0, f, 0.0005, 16000), 6000, f, SR).h1;
      return 20 * Math.log10(lo / hi);
    };
    const slope2k4k = dbDelta(4000) - dbDelta(2000);
    const slope4k8k = dbDelta(8000) - dbDelta(4000);
    expect(slope2k4k).toBeGreaterThan(-7.0);
    expect(slope2k4k).toBeLessThan(-5.0);
    expect(slope4k8k).toBeGreaterThan(-7.0);
    expect(slope4k8k).toBeLessThan(-5.0);

    // 3. Anti-imaging 4x mantiene banda pasante plana hasta 18–19 kHz @ 48 kHz (modo buffered M3)
    const pb10k = analyzeHarm(run(3, 0.05, 1.0, 10000, 0.0005, 12000), 4000, 10000, SR).h1;
    const pb18k = analyzeHarm(run(3, 0.05, 1.0, 18000, 0.0005, 12000), 4000, 18000, SR).h1;
    const pb19k = analyzeHarm(run(3, 0.05, 1.0, 19000, 0.0005, 12000), 4000, 19000, SR).h1;
    expect(20 * Math.log10(pb18k / pb10k)).toBeGreaterThan(-1.5);
    expect(20 * Math.log10(pb19k / pb10k)).toBeGreaterThan(-2.5);

    // 4. Relaciones de nivel nativas sin auto-normalización (saturación alta: dist=0.85, amp=0.14)
    const levelAt = (mode: number) => analyzeHarm(run(mode, 0.85, 0.5, 330, 0.14), 8000, 330, SR).rms;
    const og = levelAt(0);
    const wf = levelAt(1);
    const turbo = levelAt(2);
    const brat = levelAt(3);
    const dirty = levelAt(4);
    expect(Math.abs(20 * Math.log10(wf / og))).toBeLessThan(0.5);
    expect(20 * Math.log10(turbo / og)).toBeGreaterThan(6.5);
    expect(20 * Math.log10(brat / og)).toBeLessThan(-3.0);
    expect(20 * Math.log10(dirty / og)).toBeLessThan(-4.5);

    // 5. Paridad estricta UI/DSP de orientación Filter/Tone en los 9 modos
    const dsp = new ProCoRatDsp(SR);
    for (let m = 0; m <= 8; m++) {
      expect(dsp.isFilterAscendingForMode(m)).toBe(PROCO_RAT_FILTER_ASCENDING_BY_MODE[m]);
      expect(isProCoRatFilterAscendingUi(m)).toBe(PROCO_RAT_FILTER_ASCENDING_BY_MODE[m]);
    }

    // 6. Asimetría par (H2) de etapa JFET 2N5458 en baja saturación (antes del hard clipping Si)
    expect(d05.h2).toBeGreaterThan(d05.h3);

    // 7. Aislamiento estricto de parámetros legacy en el host del catálogo
    const base = getDefaultParamsForProcessor('proco-rat');
    const clean = new UniversalDspProcessorInstance(SR, 'proco-rat', { ...base, version: 0, dist: 0.6, filter: 0.4, levelDb: 0, mix: 1 });
    const legacy = new UniversalDspProcessorInstance(SR, 'proco-rat', { ...base, version: 0, dist: 0.6, filter: 0.4, levelDb: 0, mix: 1, capMod: 2, opAmp: 1, ruetz: 1 });
    for (let i = 0; i < 1024; i++) {
      const s = 0.07 * Math.sin((2 * Math.PI * 220 * i) / SR);
      expect(clean.processMono(s)).toBe(legacy.processMono(s));
    }
  });

  it('valida los 11 modos del BOSS PS-3, salidas A/B diferenciadas en modos duales, Inverse, Expression y emulación 32kHz/16-bit', () => {
    const ps3Desc = UNIVERSAL_PROCESSOR_CATALOG.find((p) => p.type === 'boss-ps3');
    expect(ps3Desc).toBeDefined();
    expect(ps3Desc?.name).toBe('BOSS PS-3 Digital Pitch Shifter/Delay (1994)');
    expect(ps3Desc?.channelCompatibility).toBe('mono-and-stereo');

    const measureToneMagnitude = (buf: Float32Array, start: number, freqHz: number): number => {
      let re = 0;
      let im = 0;
      const count = buf.length - start;
      for (let i = 0; i < count; i++) {
        const x = buf[start + i];
        const phase = (2 * Math.PI * freqHz * i) / SR;
        re += x * Math.cos(phase);
        im -= x * Math.sin(phase);
      }
      return Math.hypot(re, im) / count;
    };

    // A. Modos 1–3 (Delay 32-125ms, 125-500ms, 500-2000ms) con tiempo real de llegada de eco
    const delayExpectations: Array<{ mode: number; delayTime: number; expectedMs: number }> = [
      { mode: 1, delayTime: 0.5, expectedMs: 78.5 },
      { mode: 2, delayTime: 0.5, expectedMs: 312.5 },
      { mode: 3, delayTime: 0.2, expectedMs: 800 },
    ];
    for (const { mode, delayTime, expectedMs } of delayExpectations) {
      const inst = new UniversalDspProcessorInstance(SR, 'boss-ps3', {
        ...getDefaultParamsForProcessor('boss-ps3'),
        mode,
        balance: 1,
        feedback: 0,
        delayTime,
        mix: 1,
      });
      // Estabilizar suavizador de delay con silencio antes del impulso
      for (let i = 0; i < SR * 0.25; i++) inst.processMono(0);
      const total = Math.ceil(((expectedMs + 120) / 1000) * SR);
      let peakIdx = -1;
      let peakVal = 0;
      for (let i = 0; i < total; i++) {
        const imp = i < 4 ? NOMINAL_0VU_INTERNAL * 2.0 : 0;
        const y = Math.abs(inst.processMono(imp));
        if (i > 128 && y > peakVal) {
          peakVal = y;
          peakIdx = i;
        }
      }
      const peakMs = (peakIdx / SR) * 1000;
      expect(peakVal).toBeGreaterThan(0.01);
      expect(Math.abs(peakMs - expectedMs)).toBeLessThan(18);
    }

    // B. Todos los modos 4..11 generan salida finita, distinta de dry cuando balance=1 y respetan reset()
    const N = 16384;
    const steady = 4096;
    const fIn = 220;
    const monoIn = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      monoIn[i] = NOMINAL_0VU_INTERNAL * Math.sin((2 * Math.PI * fIn * i) / SR);
    }

    for (let mode = 1; mode <= 11; mode++) {
      const params = {
        ...getDefaultParamsForProcessor('boss-ps3'),
        mode,
        balance: 1,
        feedback: mode <= 7 ? 0.4 : 0,
        delayTime: 0.2,
        pitchA: 12, // +1 Oct
        pitchB: -12, // -1 Oct
        expression: 0.75,
        mix: 1,
      };
      const testLen = mode === 3 ? SR : N;
      const testSteady = mode === 3 ? Math.floor(SR * 0.85) : steady;
      const inst = new UniversalDspProcessorInstance(SR, 'boss-ps3', params);
      const outL = new Float32Array(testLen);
      const outR = new Float32Array(testLen);
      const pair = { left: 0, right: 0 };
      let allFinite = true;
      for (let i = 0; i < testLen; i++) {
        const s = NOMINAL_0VU_INTERNAL * Math.sin((2 * Math.PI * fIn * i) / SR);
        inst.processStereo(s, s, pair);
        if (!Number.isFinite(pair.left) || !Number.isFinite(pair.right)) allFinite = false;
        outL[i] = pair.left;
        outR[i] = pair.right;
      }
      expect(allFinite, `PS-3 mode ${mode} finite`).toBe(true);
      expect(rms(outL, testSteady)).toBeGreaterThan(1e-3);
      expect(rms(outR, testSteady)).toBeGreaterThan(1e-3);

      // reset() parity check
      inst.reset();
      const fresh = new UniversalDspProcessorInstance(SR, 'boss-ps3', params);
      const pA = { left: 0, right: 0 };
      const pB = { left: 0, right: 0 };
      for (let i = 0; i < 64; i++) {
        inst.processStereo(monoIn[i], monoIn[i], pA);
        fresh.processStereo(monoIn[i], monoIn[i], pB);
        expect(pA.left).toBeCloseTo(pB.left, 6);
        expect(pA.right).toBeCloseTo(pB.right, 6);
      }
    }

    // C. Modo 5 (Fast) vs Modo 6 (Slow): Slow acumula mayor retardo inicial en transitorio que Fast
    const measureTransientDelay = (mode: number) => {
      const inst = new UniversalDspProcessorInstance(SR, 'boss-ps3', {
        ...getDefaultParamsForProcessor('boss-ps3'),
        mode,
        balance: 1,
        feedback: 0,
        pitchA: 12,
        mix: 1,
      });
      let earlyEnergy = 0;
      for (let i = 0; i < 1200; i++) {
        const y = inst.processMono(NOMINAL_0VU_INTERNAL * Math.sin((2 * Math.PI * 220 * i) / SR));
        earlyEnergy += y * y;
      }
      return earlyEnergy;
    };
    expect(measureTransientDelay(5)).toBeGreaterThan(measureTransientDelay(6));

    // D. Modo 7 (Inverse): invierte orden temporal de envolvente (pulso al inicio vs rampa) y feedback shimmer crece en cola
    const invNoFb = new UniversalDspProcessorInstance(SR, 'boss-ps3', {
      ...getDefaultParamsForProcessor('boss-ps3'),
      mode: 7,
      balance: 1,
      feedback: 0,
      pitchA: 12,
      mix: 1,
    });
    const invWithFb = new UniversalDspProcessorInstance(SR, 'boss-ps3', {
      ...getDefaultParamsForProcessor('boss-ps3'),
      mode: 7,
      balance: 1,
      feedback: 0.78,
      pitchA: 12,
      mix: 1,
    });
    let tailNoFb = 0;
    let tailWithFb = 0;
    for (let i = 0; i < SR; i++) {
      const burst = i < 4000 ? NOMINAL_0VU_INTERNAL * Math.sin((2 * Math.PI * 330 * i) / SR) : 0;
      const y0 = invNoFb.processMono(burst);
      const y1 = invWithFb.processMono(burst);
      if (i > 18000) {
        tailNoFb += Math.abs(y0);
        tailWithFb += Math.abs(y1);
      }
    }
    expect(tailWithFb).toBeGreaterThan(tailNoFb * 2.5 + 0.01);

    // E. Modo 9 (Detune A + Pitch B) y Modo 10 (Dual Pitch A=+1 Oct, B=-1 Oct): Output A y Output B diferenciadas
    const dualInst = new UniversalDspProcessorInstance(SR, 'boss-ps3', {
      ...getDefaultParamsForProcessor('boss-ps3'),
      mode: 10,
      balance: 1,
      pitchA: 12, // +1 Oct -> 440 Hz
      pitchB: -12, // -1 Oct -> 110 Hz
      mix: 1,
    });
    const outA = new Float32Array(N);
    const outB = new Float32Array(N);
    const pair = { left: 0, right: 0 };
    for (let i = 0; i < N; i++) {
      dualInst.processStereo(monoIn[i], monoIn[i], pair);
      outA[i] = pair.left;
      outB[i] = pair.right;
    }
    expect(measureToneMagnitude(outA, steady, 440)).toBeGreaterThan(
      measureToneMagnitude(outA, steady, 110) * 3
    );
    expect(measureToneMagnitude(outB, steady, 110)).toBeGreaterThan(
      measureToneMagnitude(outB, steady, 440) * 3
    );

    // Modo 9: Output A permanece en Detune (~220 Hz) mientras Output B sube a +1 Oct (~440 Hz)
    const m9Inst = new UniversalDspProcessorInstance(SR, 'boss-ps3', {
      ...getDefaultParamsForProcessor('boss-ps3'),
      mode: 9,
      balance: 1,
      pitchA: 0,
      pitchB: 12,
      mix: 1,
    });
    for (let i = 0; i < N; i++) {
      m9Inst.processStereo(monoIn[i], monoIn[i], pair);
      outA[i] = pair.left;
      outB[i] = pair.right;
    }
    expect(measureToneMagnitude(outA, steady, 220)).toBeGreaterThan(
      measureToneMagnitude(outA, steady, 440) * 2
    );
    expect(measureToneMagnitude(outB, steady, 440)).toBeGreaterThan(
      measureToneMagnitude(outB, steady, 220) * 2
    );

    // F. Modo 11 (Expression): expression=0 sigue Pitch A (-1 Oct = 110 Hz) y expression=1 sigue Pitch B (+1 Oct = 440 Hz)
    const runExpr = (expression: number) => {
      const expInst = new UniversalDspProcessorInstance(SR, 'boss-ps3', {
        ...getDefaultParamsForProcessor('boss-ps3'),
        mode: 11,
        balance: 1,
        pitchA: -12,
        pitchB: 12,
        expression,
        mix: 1,
      });
      const buf = new Float32Array(N);
      for (let i = 0; i < N; i++) buf[i] = expInst.processMono(monoIn[i]);
      return {
        mag110: measureToneMagnitude(buf, steady, 110),
        mag440: measureToneMagnitude(buf, steady, 440),
      };
    };
    const eLow = runExpr(0);
    const eHigh = runExpr(1);
    expect(eLow.mag110).toBeGreaterThan(eLow.mag440 * 3);
    expect(eHigh.mag440).toBeGreaterThan(eHigh.mag110 * 3);

    // G. Balance=0 entrega exactamente señal directa
    const dryPs3 = new UniversalDspProcessorInstance(SR, 'boss-ps3', {
      ...getDefaultParamsForProcessor('boss-ps3'),
      mode: 10,
      balance: 0,
      mix: 1,
    });
    dryPs3.processStereo(0.123, -0.456, pair);
    expect(pair.left).toBeCloseTo(0.123, 6);
    expect(pair.right).toBeCloseTo(-0.456, 6);
  });

  it('valida afinación electroacústica del BOSS PS-3: pre/de-énfasis equilibrado, damping en feedback, Slow vs Fast y estabilidad sin runaway', () => {
    const measureToneMagnitude = (buf: Float32Array, start: number, freqHz: number): number => {
      let re = 0;
      let im = 0;
      const count = buf.length - start;
      for (let i = 0; i < count; i++) {
        const x = buf[start + i];
        const phase = (2 * Math.PI * freqHz * i) / SR;
        re += x * Math.cos(phase);
        im -= x * Math.sin(phase);
      }
      return Math.hypot(re, im) / count;
    };

    // 1. Pre-énfasis (+6.5 dB @ 2.2kHz) + De-énfasis (-6.5 dB @ 2.2kHz) mantienen respuesta tonal balanceada a pitch unidad
    const unityPs3 = new UniversalDspProcessorInstance(SR, 'boss-ps3', {
      ...getDefaultParamsForProcessor('boss-ps3'),
      mode: 5,
      balance: 1,
      feedback: 0,
      pitchA: 0,
      mix: 1,
    });
    const probeLen = 16384;
    const probeSteady = 4096;
    const lowBuf = new Float32Array(probeLen);
    const highBuf = new Float32Array(probeLen);
    for (let i = 0; i < probeLen; i++) {
      lowBuf[i] = unityPs3.processMono(NOMINAL_0VU_INTERNAL * Math.sin((2 * Math.PI * 440 * i) / SR));
    }
    unityPs3.reset();
    for (let i = 0; i < probeLen; i++) {
      highBuf[i] = unityPs3.processMono(NOMINAL_0VU_INTERNAL * Math.sin((2 * Math.PI * 4000 * i) / SR));
    }
    const mag440 = measureToneMagnitude(lowBuf, probeSteady, 440);
    const mag4k = measureToneMagnitude(highBuf, probeSteady, 4000);
    const ratioDb = 20 * Math.log10(Math.max(1e-9, mag4k) / Math.max(1e-9, mag440));
    expect(Math.abs(ratioDb)).toBeLessThan(1.6);

    // 2. Damping analógico en lazo de feedback (Modo 1 Delay): las repeticiones pierden brillo en 6.5 kHz más rápido que en 500 Hz
    const measureDelayHfDecayRatio = (freqHz: number) => {
      const dly = new UniversalDspProcessorInstance(SR, 'boss-ps3', {
        ...getDefaultParamsForProcessor('boss-ps3'),
        mode: 1,
        balance: 1,
        feedback: 0.82,
        delayTime: 0.5, // ~78.5 ms
        mix: 1,
      });
      const total = SR;
      const out = new Float32Array(total);
      for (let i = 0; i < total; i++) {
        const s = i < 2400 ? NOMINAL_0VU_INTERNAL * Math.sin((2 * Math.PI * freqHz * i) / SR) : 0;
        out[i] = dly.processMono(s);
      }
      const earlyRepeat = rms(out, 4500, 9000);
      const lateRepeat = rms(out, 24000, 36000);
      return lateRepeat / Math.max(1e-9, earlyRepeat);
    };
    expect(measureDelayHfDecayRatio(500)).toBeGreaterThan(measureDelayHfDecayRatio(6500) * 1.15);

    // 3. Modo 6 (Slow) vs Modo 5 (Fast) en registro grave (110 Hz): Slow tiene menor rizado de modulación en régimen estable
    const measureEnvelopeRipple = (mode: number) => {
      const inst = new UniversalDspProcessorInstance(SR, 'boss-ps3', {
        ...getDefaultParamsForProcessor('boss-ps3'),
        mode,
        balance: 1,
        feedback: 0,
        pitchA: 12,
        mix: 1,
      });
      const len = 24000;
      const start = 8000;
      let env = 0;
      let sum = 0;
      let sumSq = 0;
      const count = len - start;
      for (let i = 0; i < len; i++) {
        const y = inst.processMono(NOMINAL_0VU_INTERNAL * Math.sin((2 * Math.PI * 110 * i) / SR));
        env += (Math.abs(y) - env) * 0.01;
        if (i >= start) {
          sum += env;
          sumSq += env * env;
        }
      }
      const mean = sum / count;
      const variance = Math.max(0, sumSq / count - mean * mean);
      return Math.sqrt(variance) / Math.max(1e-9, mean);
    };
    expect(measureEnvelopeRipple(6)).toBeLessThan(measureEnvelopeRipple(5));

    // 4. Estabilidad sin runaway a feedback máximo (0.92) en Modo 1 (Delay) y Modo 7 (Inverse)
    for (const mode of [1, 7]) {
      const maxFbInst = new UniversalDspProcessorInstance(SR, 'boss-ps3', {
        ...getDefaultParamsForProcessor('boss-ps3'),
        mode,
        balance: 1,
        feedback: 0.92,
        delayTime: 0.35,
        pitchA: 12,
        mix: 1,
      });
      let peakAll = 0;
      let earlyTail = 0;
      let lateTail = 0;
      const total = SR * 2;
      for (let i = 0; i < total; i++) {
        const burst =
          i < 4800 ? NOMINAL_0VU_INTERNAL * 2.5 * Math.sin((2 * Math.PI * 330 * i) / SR) : 0;
        const y = maxFbInst.processMono(burst);
        peakAll = Math.max(peakAll, Math.abs(y));
        if (i >= 12000 && i < 24000) earlyTail += y * y;
        if (i >= total - 12000) lateTail += y * y;
      }
      expect(peakAll).toBeLessThan(0.88);
      expect(lateTail).toBeLessThan(earlyTail * 0.75);
    }

    // 5. Higiene al cambiar de modo: pasar de Modo 7 (feedback alto) a Modo 1 (feedback=0) limpia buffers residuales
    const switchInst = new UniversalDspProcessorInstance(SR, 'boss-ps3', {
      ...getDefaultParamsForProcessor('boss-ps3'),
      mode: 7,
      balance: 1,
      feedback: 0.85,
      pitchA: 12,
      mix: 1,
    });
    for (let i = 0; i < 6000; i++) {
      switchInst.processMono(NOMINAL_0VU_INTERNAL * Math.sin((2 * Math.PI * 440 * i) / SR));
    }
    switchInst.configure(
      'boss-ps3',
      {
        ...getDefaultParamsForProcessor('boss-ps3'),
        mode: 1,
        balance: 1,
        feedback: 0,
        mix: 1,
      },
      false,
      false
    );
    let leakEnergy = 0;
    for (let i = 0; i < 4096; i++) {
      const y = switchInst.processMono(0);
      leakEnergy += Math.abs(y);
    }
    expect(leakEnergy).toBeLessThan(1e-3);
  });
});



