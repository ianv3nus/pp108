import { describe, expect, it, vi } from 'vitest';
import { PROJECT_SAMPLE_RATE } from '../../audio/AudioStandard';
import { SparseTapeMedium } from '../../cassette/Cassette';
import { isAudioBufferSilent } from '../../dsp/DspBufferUtils';
import { BaxandallEq144 } from '../../dsp/equalizers/BaxandallEq144';
import { createChannelEqualizer } from '../../dsp/equalizers/ChannelEqualizerFactory';
import { EqClarion5500 } from '../../dsp/equalizers/EqClarion5500';
import { EqFostex250 } from '../../dsp/equalizers/EqFostex250';
import { EqFostexX15 } from '../../dsp/equalizers/EqFostexX15';
import { EqNoneBypass } from '../../dsp/equalizers/EqNoneBypass';
import { EqYamahaMm30 } from '../../dsp/equalizers/EqYamahaMm30';
import { ParametricEq244 } from '../../dsp/equalizers/ParametricEq244';
import { ParametricEq246 } from '../../dsp/equalizers/ParametricEq246';
import {
  crosstalkAttenuationDb,
  crosstalkDbToLinearGain,
  normalizeCrosstalkFloorDb,
} from '../../dsp/heads/HeadStage';
import { applyMt44TrackCrosstalk } from '../../dsp/tape/Mt44MagneticTapeProcessor';
import { cubicHermiteRead } from '../../dsp/tape/TapeInterpolation';
import { CLARION_5500_CONFIG } from '../../machines/clarion5500/Clarion5500Config';
import { CUTEC_MR402_HARDWARE_CONFIG } from '../../machines/cutecMr402/CutecMr402Config';
import { listEqualizerHardwareModules } from '../../machines/HardwareModuleCatalog';
import type { MachineId } from '../../machines/Machine';
import { defaultMachineRegistry } from '../../machines/MachineRegistry';
import { applyDynamicRoutingAutomation } from '../../routing/DynamicRoutingAutomation';
import type { UniversalRoutingEngine } from '../../routing/UniversalRoutingEngine';
import type { AutomationCurveEvaluator } from '../../session/CaseAutomation';

describe('Etapa 2 (C + F) — Infraestructura DSP compartida y convención crosstalkFloorDb', () => {
  it('C1. createChannelEqualizer produce salidas bit-a-bit idénticas a los constructores directos en los 8 modelos', () => {
    const sampleRate = PROJECT_SAMPLE_RATE;
    const modules = listEqualizerHardwareModules();
    expect(modules.length).toBe(7);

    const impulse = new Float32Array(256);
    for (let i = 0; i < impulse.length; i++) {
      impulse[i] =
        (i === 0 ? 0.5 : 0) +
        0.2 * Math.sin((2 * Math.PI * 180 * i) / sampleRate) +
        0.15 * Math.sin((2 * Math.PI * 6400 * i) / sampleRate);
    }

    const expectedByModel: Record<MachineId, (cfg: typeof modules[number]['config']) => ReturnType<typeof createChannelEqualizer>> = {
      'teac-144': (cfg) => new BaxandallEq144(sampleRate, cfg),
      'fostex-250': (cfg) => new EqFostex250(sampleRate, cfg),
      'tascam-244': (cfg) => new ParametricEq244(sampleRate, cfg),
      'tascam-246': (cfg) => new ParametricEq246(sampleRate, cfg),
      'yamaha-mt44': (cfg) => new EqYamahaMm30(sampleRate, cfg),
      'clarion-5500': (cfg) => new EqClarion5500(sampleRate, cfg),
      'fostex-x15': (cfg) => new EqFostexX15(sampleRate, cfg),
      'cutec-mr402': () => new EqNoneBypass(),
    };

    const allConfigs: Array<{ modelId: MachineId; config: typeof modules[number]['config'] }> = [
      ...modules,
      { modelId: 'cutec-mr402', config: CUTEC_MR402_HARDWARE_CONFIG.equalizer },
    ];

    for (const mod of allConfigs) {
      const viaFactory = createChannelEqualizer(sampleRate, mod.config);
      const viaDirect = expectedByModel[mod.modelId](mod.config);

      expect(viaFactory.topology).toBe(viaDirect.topology);
      viaFactory.update(200, 6.5, 5000, -4.5, true, { highShelfGainDb: 3.0, highShelfFreqHz: 9500 });
      viaDirect.update(200, 6.5, 5000, -4.5, true, { highShelfGainDb: 3.0, highShelfFreqHz: 9500 });

      for (let i = 0; i < impulse.length; i++) {
        expect(viaFactory.processSample(impulse[i])).toBe(viaDirect.processSample(impulse[i]));
      }
    }
  });

  it('C2. cubicHermiteRead interpola idénticamente a Catmull-Rom en límites y fracciones', () => {
    const medium = new SparseTapeMedium(2, 0.09525, PROJECT_SAMPLE_RATE);
    for (let i = 0; i < 32; i++) {
      medium.writeSample(0, i, Math.sin(i * 0.37) * 0.4);
    }

    const legacyHermite = (track: number, pos: number): number => {
      const i1 = Math.floor(pos);
      const t = pos - i1;
      const y0 = medium.readSample(track, i1 - 1);
      const y1 = medium.readSample(track, i1);
      const y2 = medium.readSample(track, i1 + 1);
      const y3 = medium.readSample(track, i1 + 2);
      const c0 = y1;
      const c1 = 0.5 * (y2 - y0);
      const c2 = y0 - 2.5 * y1 + 2.0 * y2 - 0.5 * y3;
      const c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2);
      return ((c3 * t + c2) * t + c1) * t + c0;
    };

    const testPositions = [-0.5, 0, 0.25, 3.7, 15.125, 30.8, 31.5, 32.25];
    for (const pos of testPositions) {
      expect(cubicHermiteRead(medium, 0, pos)).toBe(legacyHermite(0, pos));
    }
  });

  it('C3. isAudioBufferSilent y applyDynamicRoutingAutomation mantienen semántica exacta sin asignaciones', () => {
    expect(isAudioBufferSilent(null, 64)).toBe(true);
    expect(isAudioBufferSilent(new Float32Array(64), 64)).toBe(true);
    expect(isAudioBufferSilent(new Float32Array([1e-13, -1e-13, 0]), 3)).toBe(true);
    expect(isAudioBufferSilent(new Float32Array([0, 1e-6, 0]), 3)).toBe(false);

    const routing = {
      applyAutomatedChannelFxSend: vi.fn(),
      applyAutomatedReturnScalar: vi.fn(),
      applyAutomatedMasterInsertChainBypass: vi.fn(),
      applyAutomatedBusScalar: vi.fn(),
      applyAutomatedSlotBypass: vi.fn(),
      applyAutomatedSlotParam: vi.fn(),
    } as unknown as UniversalRoutingEngine;

    const v1 = Math.fround(0.75);
    const v2 = Math.fround(0.5);
    const v3 = Math.fround(1);
    const v4 = Math.fround(0.4);
    const v5 = Math.fround(0.8);
    const v6 = Math.fround(1);
    const v7 = Math.fround(0.33);

    const evaluator = {
      dynamicLaneCount: 7,
      dynamicKinds: new Uint8Array([1, 3, 4, 4, 5, 6, 7]),
      dynamicActiveMask: new Uint8Array([1, 1, 1, 1, 1, 1, 1]),
      dynamicValues: new Float32Array([v1, v2, v3, v4, v5, v6, v7]),
      dynamicArg0: new Int32Array([2, 1, 13, 14, 2, 0, 0]),
      dynamicArg1: new Int32Array([24, 0, 0, 0, 0, 0, 0]),
      dynamicStr0: ['', 'fx-a', '', 'fx-b', 'bus-a', 'slot-1', 'slot-2'],
      dynamicStr1: ['', '', '', '', '', '', 'mix'],
    } as unknown as AutomationCurveEvaluator;

    applyDynamicRoutingAutomation(evaluator, routing, true);
    expect(routing.applyAutomatedChannelFxSend).toHaveBeenCalledWith(3, 2, v1);
    expect(routing.applyAutomatedReturnScalar).toHaveBeenCalledWith('fx-a', 1, v2);
    expect(routing.applyAutomatedMasterInsertChainBypass).toHaveBeenCalledWith(true);
    expect(routing.applyAutomatedReturnScalar).toHaveBeenCalledWith('fx-b', 4, v4);
    expect(routing.applyAutomatedBusScalar).toHaveBeenCalledWith('bus-a', 2, v5);
    expect(routing.applyAutomatedSlotBypass).toHaveBeenCalledWith('slot-1', true);
    expect(routing.applyAutomatedSlotParam).toHaveBeenCalledWith('slot-2', 'mix', v7);
  });

  it('F1. Todos los modelos usan convención uniforme <= 0 en heads.crosstalkFloorDb con equivalencia lineal exacta', () => {
    const expectedDbByModel: Record<MachineId, number> = {
      'teac-144': -65,
      'fostex-250': -45,
      'tascam-244': -70,
      'tascam-246': -78,
      'clarion-5500': -68,
      'cutec-mr402': -44,
      'fostex-x15': -40,
      'yamaha-mt44': -54,
    };

    const records = defaultMachineRegistry.listAll();
    expect(records.length).toBe(8);

    for (const rec of records) {
      const id = rec.machineId;
      const declared = rec.hardwareConfig!.heads.crosstalkFloorDb.value;
      expect(declared).toBe(expectedDbByModel[id]);
      expect(declared).toBeLessThan(0);

      // Equivalencia lineal invariante de signo
      expect(crosstalkDbToLinearGain(declared)).toBe(
        crosstalkDbToLinearGain(Math.abs(declared))
      );
      expect(crosstalkDbToLinearGain(declared)).toBeCloseTo(
        Math.pow(10, -Math.abs(expectedDbByModel[id]) / 20),
        12
      );
      expect(crosstalkAttenuationDb(declared)).toBe(Math.abs(expectedDbByModel[id]));
      expect(normalizeCrosstalkFloorDb(Math.abs(declared))).toBe(expectedDbByModel[id]);
    }

    // Clarion XD-5500 también coincide con -68 dB
    expect(CLARION_5500_CONFIG.xd5500.heads.crosstalkFloorDb.value).toBe(-68);

    // applyMt44TrackCrosstalk produce salida idéntica con +54 y -54
    const outNeg: [number, number, number, number] = [0, 0, 0, 0];
    const outPos: [number, number, number, number] = [0, 0, 0, 0];
    applyMt44TrackCrosstalk([1, 0, 0, 0], outNeg, -54);
    applyMt44TrackCrosstalk([1, 0, 0, 0], outPos, 54);
    expect(outNeg).toEqual(outPos);
    expect(outNeg[1]).toBeCloseTo(Math.pow(10, -54 / 20), 12);
  });
});
