import { describe, expect, it } from 'vitest';
import { PROJECT_SAMPLE_RATE } from '../../audio/AudioStandard';
import { AriaR504RecordHeadStage } from '../../dsp/heads/AriaR504HeadStage';
import { ClarionXd5500RecordHeadStage } from '../../dsp/heads/ClarionXd5500HeadStage';
import { CutecMr402RecordHeadStage } from '../../dsp/heads/CutecMr402HeadStage';
import { Fostex250RecordHeadStage } from '../../dsp/heads/Fostex250HeadStage';
import { FostexX15RecordHeadStage } from '../../dsp/heads/FostexX15HeadStage';
import { Tascam244RecordHeadStage } from '../../dsp/heads/Tascam244Head5600064600';
import { Teac144RecordHeadStage } from '../../dsp/heads/Teac144Head60574550';
import { YamahaMt44RecordHeadStage } from '../../dsp/heads/YamahaMt44HeadStage';
import { MagneticTapeStage } from '../../dsp/tape/MagneticTapeStage';
import { Mt44MagneticTapeChannel } from '../../dsp/tape/Mt44MagneticTapeProcessor';
import { BUILTIN_MACHINE_IDS, defaultMachineRegistry } from '../../machines/MachineRegistry';
import {
  buildAriaR504HeadStageParams,
  buildClarionXd5500HeadStageParams,
  buildCutecMr402HeadStageParams,
  buildFostex250HeadStageParams,
  buildFostexX15HeadStageParams,
  buildTascam244HeadStageParams,
  buildTeac144HeadStageParams,
  buildYamahaMt44HeadStageParams,
  createMachineTapePrintChannel,
  createRecordNrEncoderForSystem,
  resolveActiveNominalSpeedMetersPerSec,
  resolveDefaultRecordNrForMachine,
  resolveMachineTapeContract,
  STANDARD_1875_IPS_METERS_PER_SEC,
  validateMachineTapeContract,
} from '../../machines/MachineTapeContract';

describe('Etapa 2 A — Consolidación de contratos máquina/cinta', () => {
  it('A1. Todos los modelos integrados satisfacen validateMachineTapeContract y coinciden con BUILTIN_MACHINE_IDS', () => {
    const entries = defaultMachineRegistry.listAll();
    expect(entries.length).toBe(BUILTIN_MACHINE_IDS.length);

    for (const id of BUILTIN_MACHINE_IDS) {
      expect(defaultMachineRegistry.isDspImplemented(id)).toBe(true);
      expect(defaultMachineRegistry.unregister(id)).toBe(false);
    }

    for (const entry of entries) {
      const cfg = entry.hardwareConfig!;
      const validation = validateMachineTapeContract(cfg);
      expect(validation.valid, `${entry.machineId}: ${validation.violations.join('; ')}`).toBe(true);
      expect(validation.violations).toEqual([]);

      const contract = resolveMachineTapeContract(cfg);
      expect(contract.machineId).toBe(entry.machineId);
      expect(contract.crosstalkFloorDb).toBeLessThan(0);
      expect(contract.crosstalkLinearGain).toBeCloseTo(
        Math.pow(10, contract.crosstalkFloorDb / 20),
        12
      );
      expect(contract.headGeometry.pickupTracks.length).toBe(
        contract.signalArchitecture.recorderTracks
      );
      expect(contract.supportedFormats).toContain(contract.defaultFormatSpec.formatId);
      expect(contract.supportedLengths).toContain(contract.defaultLengthCode);
    }
  });

  it('A2. resolveActiveNominalSpeedMetersPerSec respeta velocidad dual (TASCAM 246) y velocidad fija en el resto', () => {
    const cfg246 = defaultMachineRegistry.resolveHardwareConfig('tascam-246').hardwareConfig;
    const cfg244 = defaultMachineRegistry.resolveHardwareConfig('tascam-244').hardwareConfig;
    const cfgX15 = defaultMachineRegistry.resolveHardwareConfig('fostex-x15').hardwareConfig;

    expect(resolveActiveNominalSpeedMetersPerSec(cfg246, 3.75)).toBeCloseTo(0.09525, 6);
    expect(resolveActiveNominalSpeedMetersPerSec(cfg246, 1.875)).toBe(
      STANDARD_1875_IPS_METERS_PER_SEC
    );
    expect(resolveActiveNominalSpeedMetersPerSec(cfg244, 1.875)).toBeCloseTo(0.09525, 6);
    expect(resolveActiveNominalSpeedMetersPerSec(cfgX15, 1.875)).toBeCloseTo(0.047625, 6);
  });

  it('A3. createMachineTapePrintChannel produce salidas bit-a-bit idénticas al pipeline directo en los 9 modelos', () => {
    const sampleRate = PROJECT_SAMPLE_RATE;
    const input = new Float32Array(256);
    for (let i = 0; i < input.length; i++) {
      input[i] =
        0.18 * Math.sin((2 * Math.PI * 220 * i) / sampleRate) +
        0.11 * Math.sin((2 * Math.PI * 4200 * i) / sampleRate);
    }

    for (const entry of defaultMachineRegistry.listAll()) {
      const cfg = entry.hardwareConfig!;
      const id = entry.machineId;
      const unified = createMachineTapePrintChannel(sampleRate, cfg, 0, {
        formulationId: 'tdk-sa',
        biasOffset: 0.5,
        coercivityRetention: 1.0,
      });

      const isYamaha = id === 'yamaha-mt44';
      const isClarion = id === 'clarion-5500';
      const isX15 = id === 'fostex-x15';
      const isCutec = id === 'cutec-mr402';
      const isAria = id === 'aria-r504';

      const mtTape = isYamaha ? new Mt44MagneticTapeChannel(sampleRate, 0) : null;
      mtTape?.configureCassetteProfile('tdk-sa', 0.5, 1.0);
      const tapeStage = isYamaha ? null : new MagneticTapeStage(sampleRate, cfg.tapeStage, 0);
      tapeStage?.configure('tdk-sa', 0.5, 1.0, isClarion || isX15 || isCutec || isAria ? 70 : undefined);
      if (isX15) {
        tapeStage?.setTapeSpeedRatio(0.5);
      }

      const teacHead =
        id === 'teac-144'
          ? new Teac144RecordHeadStage(sampleRate, buildTeac144HeadStageParams(cfg))
          : null;
      const t244Head =
        id === 'tascam-244'
          ? new Tascam244RecordHeadStage(sampleRate, buildTascam244HeadStageParams(cfg))
          : null;
      const f250Head =
        id === 'fostex-250'
          ? new Fostex250RecordHeadStage(sampleRate, buildFostex250HeadStageParams(cfg))
          : null;
      const fx15Head =
        id === 'fostex-x15'
          ? new FostexX15RecordHeadStage(sampleRate, buildFostexX15HeadStageParams(cfg))
          : null;
      const ymHead =
        id === 'yamaha-mt44'
          ? new YamahaMt44RecordHeadStage(sampleRate, buildYamahaMt44HeadStageParams(cfg))
          : null;
      const cutecHead =
        id === 'cutec-mr402'
          ? new CutecMr402RecordHeadStage(sampleRate, buildCutecMr402HeadStageParams(cfg))
          : null;
      const clarionHead =
        id === 'clarion-5500'
          ? new ClarionXd5500RecordHeadStage(sampleRate, buildClarionXd5500HeadStageParams(cfg))
          : null;
      const ariaHead =
        id === 'aria-r504'
          ? new AriaR504RecordHeadStage(sampleRate, 0, buildAriaR504HeadStageParams(cfg))
          : null;

      for (let i = 0; i < input.length; i++) {
        const uSample = unified.processSample(input[i]);
        const pre = clarionHead ? clarionHead.processRecordSample(input[i]) : input[i];
        const mag = mtTape ? mtTape.processRecordSample(pre, false) : tapeStage!.processRecordSample(pre);
        const direct = teacHead
          ? teacHead.processRecordSample(mag)
          : t244Head
          ? t244Head.processRecordSample(mag)
          : f250Head
          ? f250Head.processRecordSample(mag)
          : fx15Head
          ? fx15Head.processRecordSample(mag)
          : ymHead
          ? ymHead.processRecordSample(mag)
          : cutecHead
          ? cutecHead.processRecordSample(mag)
          : ariaHead
          ? ariaHead.processRecordSample(mag)
          : mag;
        expect(uSample).toBe(direct);
      }
    }
  });

  it('A4. resolveDefaultRecordNrForMachine y createRecordNrEncoderForSystem resuelven coherentemente cada modelo', () => {
    const expectedNr: Record<string, string> = {
      'teac-144': 'dolby-b',
      'fostex-250': 'dolby-c',
      'tascam-244': 'dbx-type-ii',
      'tascam-246': 'dbx-type-ii',
      'yamaha-mt44': 'dolby-b',
      'clarion-5500': 'dolby-b',
      'fostex-x15': 'dolby-b',
      'cutec-mr402': 'none',
    };

    for (const [id, nr] of Object.entries(expectedNr)) {
      const cfg = defaultMachineRegistry.resolveHardwareConfig(id).hardwareConfig;
      expect(resolveDefaultRecordNrForMachine(cfg)).toBe(nr);
      const enc = createRecordNrEncoderForSystem(PROJECT_SAMPLE_RATE, cfg, resolveDefaultRecordNrForMachine(cfg));
      if (nr === 'none') {
        expect(enc).toBeNull();
      } else {
        expect(enc).not.toBeNull();
        expect(Number.isFinite(enc!.processSample(0.1))).toBe(true);
      }
    }
  });
});
