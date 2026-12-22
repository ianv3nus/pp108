import {
  CassetteFormatId,
  CassetteFormatSpec,
  CassetteLengthCode,
  getMachineHeadGeometry,
  getPhysicalTapeGeometry,
  MachineHeadGeometrySpec,
  PhysicalTapeGeometrySpec,
} from '../cassette/CassetteFormat';
import {
  crosstalkDbToLinearGain,
  normalizeCrosstalkFloorDb,
} from '../dsp/heads/HeadStage';
import {
  Teac144HeadStageParams,
  Teac144RecordHeadStage,
} from '../dsp/heads/Teac144Head60574550';
import { DbxTypeIDecoder } from '../dsp/noise-reduction/DbxTypeI';
import { DbxTypeIIDecoder, DbxTypeIIEncoder } from '../dsp/noise-reduction/DbxTypeII';
import { DolbyBDecoder, DolbyBEncoder, FOSTEX_X15_DOLBY_B_CONFIG } from '../dsp/noise-reduction/DolbyB';
import { DolbyCDecoder, DolbyCEncoder } from '../dsp/noise-reduction/DolbyC';
import { MagneticTapeStage } from '../dsp/tape/MagneticTapeStage';
import type { TapeFormulationId } from '../dsp/tape/TapeProfiles';
import type { MachineId, SignalArchitectureSpec } from './Machine';
import {
  type NoiseReductionHardwareConfig,
  type NoiseReductionSystemType,
  type PortastudioHardwareConfig,
  resolveSignalArchitecture,
} from './MachineHardwareConfig';

export type MachineHeadModelId =
  | 'teac-144'
  | 'tascam-244'
  | 'fostex-250'
  | 'fostex-x15'
  | 'yamaha-mt44'
  | 'cutec-mr402'
  | 'clarion-5500'
  | 'aria-r504'
  | 'generic';

export type RecordHeadPlacement = 'pre-tape' | 'post-tape' | 'none';

export interface GenericPermalloyHeadStageParams {
  readonly nominalSpeedMetersPerSec: number;
  readonly effectiveGapMeters?: number | null;
  readonly headBumpFreqHz?: number;
  readonly headBumpGainDb?: number;
  readonly nominalAzimuthLossDb?: number;
  readonly azimuthSensitivityScale?: number;
}

/**
 * Consolidated Machine + Tape Core Contract unifying hardware configuration,
 * physical tape/head geometry, speed, crosstalk floor, NR defaults, and record
 * print-chain topology across all C.A.S.E. models.
 */
export interface MachineTapeCoreContract {
  readonly machineId: MachineId;
  readonly displayName: string;
  readonly shortName: string;
  readonly releaseYear: number;
  readonly signalArchitecture: SignalArchitectureSpec;
  readonly defaultFormatSpec: CassetteFormatSpec;
  readonly supportedFormats: readonly CassetteFormatId[];
  readonly supportedLengths: readonly CassetteLengthCode[];
  readonly defaultLengthCode: CassetteLengthCode;
  readonly recommendedFormulations: readonly TapeFormulationId[];
  readonly tapeGeometry: PhysicalTapeGeometrySpec;
  readonly headGeometry: MachineHeadGeometrySpec;
  readonly nominalSpeedIps: number;
  readonly nominalSpeedCmPerSec: number;
  readonly nominalSpeedMetersPerSec: number;
  readonly supportedSpeedsIps: readonly number[];
  readonly hasDualTapeSpeed: boolean;
  readonly hasSecondaryStereoDeck: boolean;
  readonly crosstalkFloorDb: number;
  readonly crosstalkLinearGain: number;
  readonly tapeEqMicroseconds: number;
  readonly recordTapeEqOverrideMicroseconds: 70 | 120 | undefined;
  readonly eraseToRecGapMeters: number;
  readonly headModelId: MachineHeadModelId;
  readonly recordHeadPlacement: RecordHeadPlacement;
  readonly usesDedicatedMt44TapeStage: boolean;
  readonly fixedRecordSpeedRatio: number;
  readonly noiseReduction: NoiseReductionHardwareConfig;
  readonly defaultRecordNrSystem: NoiseReductionSystemType;
}

export interface MachineTapeContractValidation {
  readonly valid: boolean;
  readonly machineId: MachineId;
  readonly violations: readonly string[];
}

export interface RecordNrEncoderLike {
  processSample: (x: number) => number;
  processBlock?: (src: Float32Array, dst: Float32Array, count: number, scale?: number) => void;
}

export interface RecordNrDecoderLike {
  processSample: (x: number) => number;
}

export interface MachineTapePrintProfile {
  readonly formulationId: TapeFormulationId;
  readonly biasOffset?: number;
  readonly coercivityRetention?: number;
  readonly calibrationTrimDb?: number;
}

export interface MachineTapePrintChannel {
  readonly contract: MachineTapeCoreContract;
  processSample(encodedSample: number): number;
  processBlockWithEncoder(
    src: Float32Array,
    dst: Float32Array,
    length: number,
    encoder: RecordNrEncoderLike | null,
    inputScale: number
  ): void;
}

export const STANDARD_1875_IPS_METERS_PER_SEC = 0.047625;

export function resolveMachineHeadModelId(machineId: MachineId): MachineHeadModelId {
  switch (machineId) {
    case 'teac-144':
      return 'teac-144';
    case 'tascam-244':
      return 'tascam-244';
    case 'fostex-250':
      return 'fostex-250';
    case 'fostex-x15':
      return 'fostex-x15';
    case 'yamaha-mt44':
      return 'yamaha-mt44';
    case 'cutec-mr402':
      return 'cutec-mr402';
    case 'clarion-5500':
      return 'clarion-5500';
    case 'aria-r504':
      return 'aria-r504';
    default:
      return 'generic';
  }
}

export function resolveMachineRecordHeadPlacement(headModelId: MachineHeadModelId): RecordHeadPlacement {
  if (headModelId === 'clarion-5500') return 'pre-tape';
  if (headModelId === 'generic') return 'none';
  return 'post-tape';
}

export function resolveDefaultRecordNrForMachine(
  cfg: PortastudioHardwareConfig
): NoiseReductionSystemType {
  if (cfg.noiseReduction.system === 'dbx-type-ii' && cfg.noiseReduction.enabledByDefault) {
    return 'dbx-type-ii';
  }
  if (cfg.noiseReduction.system === 'dolby-c') {
    return 'dolby-c';
  }
  if (cfg.noiseReduction.system === 'dolby-b' && cfg.noiseReduction.enabledByDefault) {
    return 'dolby-b';
  }
  if (cfg.noiseReduction.system === 'dolby-b-c') {
    return 'dolby-b';
  }
  if (cfg.noiseReduction.system === 'aria-nr') {
    return 'aria-nr';
  }
  return 'none';
}

export function createRecordNrEncoderForSystem(
  sampleRate: number,
  cfg: PortastudioHardwareConfig,
  nrSystem: NoiseReductionSystemType
): RecordNrEncoderLike | null {
  
  if (nrSystem === 'dbx-type-ii') {
    return new DbxTypeIIEncoder(sampleRate);
  }
  if (nrSystem === 'dolby-c') {
    return new DolbyCEncoder(sampleRate);
  }
  if (nrSystem === 'dolby-b') {
    return new DolbyBEncoder(sampleRate);
  }
  return null;
}

export function createRecordNrDecoderForSystem(
  sampleRate: number,
  cfg: PortastudioHardwareConfig,
  nrSystem: NoiseReductionSystemType
): RecordNrDecoderLike | null {
  
  if (nrSystem === 'dbx-type-ii') {
    return new DbxTypeIIDecoder(sampleRate);
  }
  if (nrSystem === 'dbx-type-i') {
    return new DbxTypeIDecoder(sampleRate);
  }
  if (nrSystem === 'dolby-c') {
    return new DolbyCDecoder(sampleRate);
  }
  if (nrSystem === 'dolby-b') {
    return new DolbyBDecoder(sampleRate);
  }
  return null;
}

export function resolveActiveNominalSpeedMetersPerSec(
  cfg: PortastudioHardwareConfig,
  activeTapeSpeedIps?: number
): number {
  if (cfg.controls.hasDualTapeSpeed && activeTapeSpeedIps === 1.875) {
    return STANDARD_1875_IPS_METERS_PER_SEC;
  }
  return cfg.tapeSpeed.nominalSpeedMetersPerSec;
}

export function buildTeac144HeadStageParams(cfg: PortastudioHardwareConfig): Teac144HeadStageParams {
  return {
    nominalSpeedMetersPerSec: cfg.transport.nominalSpeedCmPerSec.value / 100,
    effectiveGapMeters: cfg.heads.effectiveGapMeters.value,
    headBumpFreqHz: cfg.heads.headBumpFreqHz?.value,
    headBumpGainDb: cfg.heads.headBumpGainDb?.value,
    headBumpQ: cfg.heads.headBumpQ?.value,
    nominalAzimuthLossDb: cfg.heads.nominalAzimuthLossDb?.value,
    azimuthSensitivityScale: cfg.heads.azimuthSensitivityScale?.value,
    recordCoreLossCornerHz: cfg.heads.recordCoreLossCornerHz?.value,
    playbackCoreLossCornerHz: cfg.heads.playbackCoreLossCornerHz?.value,
    wallaceFilterQ: cfg.heads.wallaceFilterQ?.value,
  };
}

export function buildGenericPermalloyHeadStageParams(
  cfg: PortastudioHardwareConfig
): GenericPermalloyHeadStageParams {
  return {
    nominalSpeedMetersPerSec: cfg.transport.nominalSpeedCmPerSec.value / 100,
    effectiveGapMeters: cfg.heads.effectiveGapMeters.value ?? cfg.heads.prototypeGapMeters?.value,
    headBumpFreqHz: cfg.heads.headBumpFreqHz?.value,
    headBumpGainDb: cfg.heads.headBumpGainDb?.value,
    nominalAzimuthLossDb: cfg.heads.nominalAzimuthLossDb?.value,
    azimuthSensitivityScale: cfg.heads.azimuthSensitivityScale?.value,
  };
}

export function resolveMachineTapeContract(
  cfg: PortastudioHardwareConfig
): MachineTapeCoreContract {
  const machineId = cfg.identity.machineId;
  const signalArchitecture = resolveSignalArchitecture(cfg);
  const tapeGeometry = getPhysicalTapeGeometry(cfg.cassette.defaultFormatSpec.formatId);
  const headGeometry = getMachineHeadGeometry(cfg);
  const headModelId = resolveMachineHeadModelId(machineId);
  const recordHeadPlacement = resolveMachineRecordHeadPlacement(headModelId);
  const crosstalkFloorDb = normalizeCrosstalkFloorDb(cfg.heads.crosstalkFloorDb.value);
  const usesDedicatedMt44TapeStage = machineId === 'yamaha-mt44';
  const recordTapeEqOverrideMicroseconds =
    machineId === 'clarion-5500' ||
    machineId === 'fostex-x15' ||
    machineId === 'cutec-mr402' ||
    machineId === 'aria-r504'
      ? 70
      : undefined;
  const fixedRecordSpeedRatio = machineId === 'fostex-x15' ? 0.5 : 1;

  return {
    machineId,
    displayName: cfg.identity.displayName,
    shortName: cfg.identity.shortName,
    releaseYear: cfg.identity.releaseYear,
    signalArchitecture,
    defaultFormatSpec: cfg.cassette.defaultFormatSpec,
    supportedFormats: cfg.cassette.supportedFormats,
    supportedLengths: cfg.cassette.supportedLengths,
    defaultLengthCode: cfg.cassette.defaultLengthCode,
    recommendedFormulations: cfg.cassette.recommendedFormulations,
    tapeGeometry,
    headGeometry,
    nominalSpeedIps: cfg.tapeSpeed.nominalSpeedIps,
    nominalSpeedCmPerSec: cfg.tapeSpeed.nominalSpeedCmPerSec,
    nominalSpeedMetersPerSec: cfg.tapeSpeed.nominalSpeedMetersPerSec,
    supportedSpeedsIps: headGeometry.supportedSpeedsIps,
    hasDualTapeSpeed: Boolean(cfg.controls.hasDualTapeSpeed),
    hasSecondaryStereoDeck: Boolean(cfg.controls.hasSecondaryStereoDeck),
    crosstalkFloorDb,
    crosstalkLinearGain: crosstalkDbToLinearGain(crosstalkFloorDb),
    tapeEqMicroseconds: cfg.heads.tapeEqMicroseconds.value,
    recordTapeEqOverrideMicroseconds,
    eraseToRecGapMeters: cfg.heads.eraseToRecGapMeters.value,
    headModelId,
    recordHeadPlacement,
    usesDedicatedMt44TapeStage,
    fixedRecordSpeedRatio,
    noiseReduction: cfg.noiseReduction,
    defaultRecordNrSystem: resolveDefaultRecordNrForMachine(cfg),
  };
}

export function validateMachineTapeContract(
  cfg: PortastudioHardwareConfig
): MachineTapeContractValidation {
  const contract = resolveMachineTapeContract(cfg);
  const violations: string[] = [];

  if (cfg.heads.crosstalkFloorDb.value > 0) {
    violations.push(
      `heads.crosstalkFloorDb debe usar convención <= 0 dB (actual: ${cfg.heads.crosstalkFloorDb.value}).`
    );
  }
  const speedFromTransport = cfg.transport.nominalSpeedCmPerSec.value / 100;
  if (Math.abs(speedFromTransport - cfg.tapeSpeed.nominalSpeedMetersPerSec) > 0.001) {
    violations.push(
      `Velocidad inconsistente entre transport (${speedFromTransport}) y tapeSpeed (${cfg.tapeSpeed.nominalSpeedMetersPerSec}).`
    );
  }
  if (!cfg.cassette.supportedFormats.includes(cfg.cassette.defaultFormatSpec.formatId)) {
    violations.push(
      `defaultFormatSpec "${cfg.cassette.defaultFormatSpec.formatId}" no figura en cassette.supportedFormats.`
    );
  }
  if (!cfg.cassette.supportedLengths.includes(cfg.cassette.defaultLengthCode)) {
    violations.push(
      `defaultLengthCode "${cfg.cassette.defaultLengthCode}" no figura en cassette.supportedLengths.`
    );
  }
  if (cfg.capabilities.channelCount !== cfg.controls.channelCount) {
    violations.push(
      `capabilities.channelCount (${cfg.capabilities.channelCount}) difiere de controls.channelCount (${cfg.controls.channelCount}).`
    );
  }
  if (cfg.capabilities.trackCount !== cfg.controls.trackCount) {
    violations.push(
      `capabilities.trackCount (${cfg.capabilities.trackCount}) difiere de controls.trackCount (${cfg.controls.trackCount}).`
    );
  }
  if (contract.headGeometry.pickupTracks.length !== contract.signalArchitecture.recorderTracks) {
    violations.push(
      `headGeometry.pickupTracks (${contract.headGeometry.pickupTracks.length}) difiere de signalArchitecture.recorderTracks (${contract.signalArchitecture.recorderTracks}).`
    );
  }
  if (cfg.cassette.recommendedFormulations.length === 0) {
    violations.push('cassette.recommendedFormulations no puede estar vacío.');
  }

  return {
    valid: violations.length === 0,
    machineId: contract.machineId,
    violations,
  };
}

interface RecordHeadStageLike {
  processRecordSample(x: number): number;
  processRecordBlockInPlace(buffer: Float32Array, count: number): void;
  processRecordBlock?(src: Float32Array, dst: Float32Array, count: number): void;
}

function createRecordHeadStageForContract(
  sampleRate: number,
  cfg: PortastudioHardwareConfig,
  headModelId: MachineHeadModelId
): RecordHeadStageLike | null {
  switch (headModelId) {
    case 'teac-144':
      return new Teac144RecordHeadStage(sampleRate, buildTeac144HeadStageParams(cfg));
    default:
      return null;
  }
}

/**
 * Creates a unified, per-track tape record print channel (head + magnetic tape stage)
 * strictly matching each model's physical signal order and calibration.
 */
export function createMachineTapePrintChannel(
  sampleRate: number,
  cfg: PortastudioHardwareConfig,
  trackIndex: number,
  profile: MachineTapePrintProfile
): MachineTapePrintChannel {
  const contract = resolveMachineTapeContract(cfg);
  const biasOffset = profile.biasOffset ?? 0.5;
  const coercivityRetention = profile.coercivityRetention ?? 1.0;
  const calTrimDb = profile.calibrationTrimDb;

  const tapeStage = new MagneticTapeStage(sampleRate, cfg.tapeStage, trackIndex);
  if (tapeStage) {
    if (calTrimDb !== undefined) {
      tapeStage.configure(
        profile.formulationId,
        biasOffset,
        coercivityRetention,
        contract.recordTapeEqOverrideMicroseconds,
        calTrimDb
      );
    } else {
      tapeStage.configure(
        profile.formulationId,
        biasOffset,
        coercivityRetention,
        contract.recordTapeEqOverrideMicroseconds
      );
    }
    if (contract.fixedRecordSpeedRatio !== 1) {
      tapeStage.setTapeSpeedRatio(contract.fixedRecordSpeedRatio);
    }
  }

  const recHead = createRecordHeadStageForContract(sampleRate, cfg, contract.headModelId);
  const preTapeHead = contract.recordHeadPlacement === 'pre-tape' ? recHead : null;
  const postTapeHead = contract.recordHeadPlacement === 'post-tape' ? recHead : null;

  const processSample = (encodedSample: number): number => {
    const recTransfer = preTapeHead ? preTapeHead.processRecordSample(encodedSample) : encodedSample;
    const magnetized = tapeStage.processRecordSample(recTransfer);
    return postTapeHead ? postTapeHead.processRecordSample(magnetized) : magnetized;
  };

  const processBlockWithEncoder = (
    src: Float32Array,
    dst: Float32Array,
    length: number,
    encoder: RecordNrEncoderLike | null,
    inputScale: number
  ): void => {
    if (encoder?.processBlock) {
      encoder.processBlock(src, dst, length, inputScale);
      preTapeHead?.processRecordBlockInPlace(dst, length);
      tapeStage.processRecordBlock(dst, dst, length, 1);
      postTapeHead?.processRecordBlockInPlace(dst, length);
      return;
    }

    if (!encoder) {
      if (preTapeHead?.processRecordBlock) {
        preTapeHead.processRecordBlock(src, dst, length);
        tapeStage!.processRecordBlock(dst, dst, length, inputScale);
      } else {
        tapeStage!.processRecordBlock(src, dst, length, inputScale);
        postTapeHead?.processRecordBlockInPlace(dst, length);
      }
      return;
    }

    for (let i = 0; i < length; i++) {
      const encoded = encoder.processSample(src[i] * inputScale);
      dst[i] = processSample(encoded);
    }
  };

  return {
    contract,
    processSample,
    processBlockWithEncoder,
  };
}
