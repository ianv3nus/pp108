/**
 * Standalone signal generation, pre-flight noise analysis, normalized cross-correlation
 * impulse detection (with parabolic sub-sample refinement), and multi-trial statistics
 * for physical loopback Round-Trip Latency (RTL) diagnostics.
 *
 * Strictly independent from C.A.S.E.'s DSP, TapeCoreKernel, PDC, and recording compensation.
 */

import type { LoopbackRingBufferDiagnostics } from './loopbackProbeCore';

export type PhysicalLoopbackTrialInvalidReason =
  | 'clipped'
  | 'no-signal'
  | 'excessive-noise'
  | 'low-correlation'
  | 'ambiguous-peak'
  | 'out-of-range'
  | 'insufficient-capture';

export interface OutputTimestampTelemetry {
  available: boolean;
  valid: boolean;
  contextTime: number | null;
  performanceTime: number | null;
  reason: string | null;
}

export interface WaveformEnvelopeSummary {
  sampleCount: number;
  sampleRate: number;
  dcMean: number;
  rms: number;
  peak: number;
  truePeak: number;
  min: number;
  max: number;
  peakSampleIndex: number;
  firstOver10PctPeakIndex: number | null;
  segmentCount: number;
  segmentRms: number[];
  segmentPeak: number[];
}

export interface ChirpReferenceState {
  sampleCount: number;
  durationMs: number;
  sampleRate: number;
  dcMean: number;
  rms: number;
  peak: number;
  peakSampleIndex: number;
}

export interface TrialGateEvaluation {
  clippedPassed: boolean;
  minCapturePeakPassed: boolean;
  noiseFloorNotExcessivePassed: boolean;
  activeSnrPassed: boolean;
  peakRatioVsNoisePassed: boolean;
  correlationPassed: boolean;
  ambiguityPassed: boolean;
  rangePassed: boolean;
  failedGates: string[];
}

export interface NoiseFloorAnalysis {
  rms: number;
  peak: number;
  min?: number;
  max?: number;
  dcOffset: number;
  sampleCount?: number;
  startFrame?: number;
  endFrame?: number;
  excessiveNoise: boolean;
  clipped: boolean;
}

export interface PhysicalLoopbackTrialThresholds {
  clipThreshold: number;
  minCapturePeak: number;
  noisePeakMultiplier: number;
  minActiveSnrDb: number;
  minCorrelation: number;
  ambiguousSecondaryCorrelation: number;
  minPeakToSecondaryMargin: number;
}

export interface PhysicalLoopbackTrialInput {
  trialIndex: number;
  probe: Float32Array;
  captured: Float32Array;
  sampleRate: number;
  /** Baseline noise metrics measured silently prior to probe emission. */
  noiseFloor?: NoiseFloorAnalysis;
  /** Sample index inside `captured` where emission started (0 when emitted/captured in lockstep). */
  emitOffsetSamples?: number;
  /** Algorithmic delay introduced by generator/detector itself (0 for lockstep AudioWorklet). */
  generatorDetectorOffsetSamples?: number;
  /** Minimum plausible RTL in milliseconds (default 0). */
  minExpectedLatencyMs?: number;
  /** Maximum plausible RTL in milliseconds (default 350). */
  maxExpectedLatencyMs?: number;
  /** Peak absolute sample amplitude considered clipping/saturation (default 0.985). */
  clipThreshold?: number;
}

export interface PhysicalLoopbackTrialResult {
  trialIndex: number;
  trialId?: string;
  measuredAtIso?: string;
  emitStartFrame?: number;
  captureStartFrame?: number | null;
  captureEndFrame?: number | null;
  noiseStartFrame?: number | null;
  noiseEndFrame?: number | null;
  valid: boolean;
  invalidReason: PhysicalLoopbackTrialInvalidReason | null;
  invalidDetail: string | null;
  roundTripSamples: number;
  roundTripMs: number;
  rawDetectedRoundTripMs?: number;
  integerLagSamples: number;
  fractionalLagSamples: number;
  correlation: number;
  secondaryPeakCorrelation: number;
  peakToSecondaryMargin: number;
  capturePeak: number;
  captureTruePeak?: number;
  captureRms: number;
  captureMin?: number;
  captureMax?: number;
  signalActiveRms?: number;
  activeSnrDb?: number | null;
  noiseFloorRms?: number;
  noiseFloorPeak?: number;
  preTrialNoiseRms?: number | null;
  preTrialNoisePeak?: number | null;
  preTrialNoiseSampleCount?: number | null;
  preTrialNoiseStartFrame?: number | null;
  preTrialNoiseEndFrame?: number | null;
  validSampleCount?: number;
  discardedSamples?: number;
  stabilizationDiscardedSamples?: number;
  ringBufferDiagnostics?: LoopbackRingBufferDiagnostics | null;
  sampleRate?: number;
  requestedGain?: number;
  appliedGain?: number;
  inputChannelIndex?: number;
  inputChannelCount?: number;
  outputChannelIndex?: number;
  generatedSignalState?: string;
  chirpReferenceState?: ChirpReferenceState | null;
  gateEvaluation?: TrialGateEvaluation | null;
  waveformSummary?: {
    reference: WaveformEnvelopeSummary;
    captured: WaveformEnvelopeSummary;
    alignedActiveWindow: WaveformEnvelopeSummary | null;
  } | null;
  thresholds?: PhysicalLoopbackTrialThresholds;
  apiSnapshot?: {
    baseLatencyMs: number | null;
    baseLatencyUnavailableReason?: string | null;
    outputLatencyMs: number | null;
    outputLatencySource: 'outputLatency' | 'getOutputTimestamp-fallback' | 'unavailable';
    outputLatencyUnavailableReason?: string | null;
    outputTimestamp?: OutputTimestampTelemetry;
    contextCurrentTimeSec?: number | null;
    currentTimeMinusOutputTimestampContextTimeMs?: number | null;
    currentTimeMinusOutputTimestampNote?: string;
    sampleRateHz?: number | null;
    contextState?: AudioContextState | string | null;
    timestampPerfMs?: number | null;
  } | null;
  clipped: boolean;
  snrDb: number | null;
}

export type PhysicalLoopbackRunInvalidReason =
  | 'excessive-noise'
  | 'insufficient-valid-trials'
  | 'no-signal'
  | 'clipped'
  | 'excessive-variability';

export interface PhysicalLoopbackMeasurementSummary {
  valid: boolean;
  invalidReason: PhysicalLoopbackRunInvalidReason | null;
  invalidDetail: string | null;
  sampleRate: number;
  requestedTrials: number;
  completedTrials: number;
  validTrials: number;
  averageRoundTripMs: number | null;
  averageRoundTripSamples: number | null;
  minRoundTripMs: number | null;
  maxRoundTripMs: number | null;
  variabilitySpreadMs: number | null;
  variabilityStdDevMs: number | null;
  /** Explicit optional symmetric estimate (RTL / 2); NEVER presented as separately measured one-way latency. */
  symmetricOneWayEstimateMs: number | null;
  generatorDetectorOffsetSamples: number;
  generatorDetectorOffsetMs: number;
  noiseFloorRms: number;
  noiseFloorPeak: number;
  noiseStartFrame?: number | null;
  noiseEndFrame?: number | null;
  trials: PhysicalLoopbackTrialResult[];
}

/**
 * Generates a deterministic, zero-DC, bandwidth-limited transient + linear chirp impulse
 * optimized for analog TRS/TS loopback detection (e.g. PreSonus AudioBox GO Main Out 1/L -> 1 Mic/Line).
 */
export function buildPhysicalLoopbackProbe(
  sampleRate: number,
  durationMs = 45
): Float32Array {
  const safeRate = Math.max(8000, Math.round(sampleRate));
  const len = Math.max(256, Math.round((durationMs / 1000) * safeRate));
  const out = new Float32Array(len);

  const onsetMargin = Math.min(24, Math.floor(len * 0.04));
  const activeLen = Math.max(128, len - onsetMargin * 2);
  const f0 = 550;
  const f1 = Math.min(8400, safeRate * 0.36);

  for (let i = 0; i < activeLen; i++) {
    const t = i / safeRate;
    const dur = activeLen / safeRate;
    // Asymmetric fast-attack Hann taper preserves crisp onset while preventing DAC clicks
    const phasePos = i / Math.max(1, activeLen - 1);
    const attack = Math.min(1, i / Math.max(1, Math.round(safeRate * 0.0015)));
    const release = phasePos > 0.85 ? 0.5 * (1 + Math.cos(Math.PI * ((phasePos - 0.85) / 0.15))) : 1;
    const win = attack * release;
    const phase = 2 * Math.PI * (f0 * t + ((f1 - f0) / (2 * dur)) * t * t);
    out[onsetMargin + i] = 0.65 * win * Math.sin(phase);
  }

  // Sharp band-limited onset marker (symmetric bipolar doublet -> zero DC)
  if (onsetMargin >= 2 && onsetMargin + 2 < len) {
    out[onsetMargin] += 0.3;
    out[onsetMargin + 1] -= 0.15;
  }

  // Remove exact residual DC mean and normalize peak to 0.95
  let mean = 0;
  for (let i = 0; i < len; i++) mean += out[i];
  mean /= len;
  let peak = 0;
  for (let i = 0; i < len; i++) {
    out[i] -= mean;
    const a = Math.abs(out[i]);
    if (a > peak) peak = a;
  }
  if (peak > 1e-6) {
    const scale = 0.95 / peak;
    for (let i = 0; i < len; i++) {
      out[i] *= scale;
    }
  }
  return out;
}

export function analyzeCaptureNoiseFloor(
  silentSamples: Float32Array,
  options?: { maxAllowedRms?: number; maxAllowedPeak?: number; clipThreshold?: number }
): NoiseFloorAnalysis {
  const n = silentSamples.length;
  if (n === 0) {
    return {
      rms: 0,
      peak: 0,
      min: 0,
      max: 0,
      dcOffset: 0,
      sampleCount: 0,
      excessiveNoise: false,
      clipped: false,
    };
  }
  let sum = 0;
  let minVal = Infinity;
  let maxVal = -Infinity;
  for (let i = 0; i < n; i++) {
    const v = silentSamples[i];
    sum += v;
    if (v < minVal) minVal = v;
    if (v > maxVal) maxVal = v;
  }
  const dcOffset = sum / n;
  let sq = 0;
  let peak = 0;
  const clipThresh = options?.clipThreshold ?? 0.985;
  let clipCount = 0;
  for (let i = 0; i < n; i++) {
    const rawAbs = Math.abs(silentSamples[i]);
    if (rawAbs >= clipThresh) clipCount += 1;
    const ac = silentSamples[i] - dcOffset;
    const acAbs = Math.abs(ac);
    if (acAbs > peak) peak = acAbs;
    sq += ac * ac;
  }
  const rms = Math.sqrt(sq / n);
  const maxRms = options?.maxAllowedRms ?? 0.08;
  const maxPeak = options?.maxAllowedPeak ?? 0.45;
  const clipped = clipCount >= 2;
  const excessiveNoise = clipped || rms > maxRms || peak > maxPeak;
  return {
    rms,
    peak,
    min: Number.isFinite(minVal) ? minVal : 0,
    max: Number.isFinite(maxVal) ? maxVal : 0,
    dcOffset,
    sampleCount: n,
    excessiveNoise,
    clipped,
  };
}

function computeTruePeak4x(samples: Float32Array, dcMean = 0): number {
  const n = samples.length;
  if (n === 0) return 0;
  let peak = 0;
  for (let i = 0; i < n; i++) {
    const a = Math.abs(samples[i] - dcMean);
    if (a > peak) peak = a;
  }
  if (n < 4) return peak;
  for (let i = 1; i < n - 2; i++) {
    const y0 = samples[i - 1] - dcMean;
    const y1 = samples[i] - dcMean;
    const y2 = samples[i + 1] - dcMean;
    const y3 = samples[i + 2] - dcMean;
    // Fast skip for intervals well below current peak
    if (
      Math.max(Math.abs(y1), Math.abs(y2)) < peak * 0.65
    ) {
      continue;
    }
    const a0 = -0.5 * y0 + 1.5 * y1 - 1.5 * y2 + 0.5 * y3;
    const a1 = y0 - 2.5 * y1 + 2.0 * y2 - 0.5 * y3;
    const a2 = -0.5 * y0 + 0.5 * y2;
    const a3 = y1;
    for (let s = 1; s <= 3; s++) {
      const t = s * 0.25;
      const interp = ((a0 * t + a1) * t + a2) * t + a3;
      const absInterp = Math.abs(interp);
      if (absInterp > peak) peak = absInterp;
    }
  }
  return peak;
}

function round5(v: number): number {
  return Number.isFinite(v) ? Math.round(v * 100000) / 100000 : 0;
}

export function summarizeWaveformEnvelope(
  samples: Float32Array,
  sampleRate: number,
  maxSegments = 24
): WaveformEnvelopeSummary {
  const n = samples.length;
  const safeRate = Math.max(8000, Math.round(sampleRate));
  if (n === 0) {
    return {
      sampleCount: 0,
      sampleRate: safeRate,
      dcMean: 0,
      rms: 0,
      peak: 0,
      truePeak: 0,
      min: 0,
      max: 0,
      peakSampleIndex: 0,
      firstOver10PctPeakIndex: null,
      segmentCount: 0,
      segmentRms: [],
      segmentPeak: [],
    };
  }
  let sum = 0;
  let minVal = Infinity;
  let maxVal = -Infinity;
  let finiteCount = 0;
  for (let i = 0; i < n; i++) {
    const v = samples[i];
    if (!Number.isFinite(v)) continue;
    sum += v;
    finiteCount += 1;
    if (v < minVal) minVal = v;
    if (v > maxVal) maxVal = v;
  }
  if (finiteCount === 0) {
    return {
      sampleCount: n,
      sampleRate: safeRate,
      dcMean: 0,
      rms: 0,
      peak: 0,
      truePeak: 0,
      min: 0,
      max: 0,
      peakSampleIndex: 0,
      firstOver10PctPeakIndex: null,
      segmentCount: 0,
      segmentRms: [],
      segmentPeak: [],
    };
  }
  const dcMean = sum / finiteCount;
  let sq = 0;
  let peak = 0;
  let peakIdx = 0;
  for (let i = 0; i < n; i++) {
    const raw = samples[i];
    if (!Number.isFinite(raw)) continue;
    const ac = raw - dcMean;
    const abs = ac < 0 ? -ac : ac;
    if (abs > peak) {
      peak = abs;
      peakIdx = i;
    }
    sq += ac * ac;
  }
  const rms = Math.sqrt(sq / finiteCount);
  const truePeak = finiteCount === n ? computeTruePeak4x(samples, dcMean) : peak;
  let firstOver10PctPeakIndex: number | null = null;
  if (peak >= 1e-6) {
    const thresh10 = peak * 0.1;
    for (let i = 0; i < n; i++) {
      const raw = samples[i];
      if (!Number.isFinite(raw)) continue;
      if (Math.abs(raw - dcMean) >= thresh10) {
        firstOver10PctPeakIndex = i;
        break;
      }
    }
  }
  const segmentCount = Math.max(1, Math.min(Math.max(1, Math.round(maxSegments)), n));
  const segmentRms: number[] = [];
  const segmentPeak: number[] = [];
  for (let s = 0; s < segmentCount; s++) {
    const start = Math.floor((s * n) / segmentCount);
    const end = Math.max(start + 1, Math.floor(((s + 1) * n) / segmentCount));
    let segSq = 0;
    let segPk = 0;
    let segCnt = 0;
    for (let i = start; i < end; i++) {
      const raw = samples[i];
      if (!Number.isFinite(raw)) continue;
      const ac = raw - dcMean;
      const a = ac < 0 ? -ac : ac;
      if (a > segPk) segPk = a;
      segSq += ac * ac;
      segCnt += 1;
    }
    segmentRms.push(segCnt > 0 ? round5(Math.sqrt(segSq / segCnt)) : 0);
    segmentPeak.push(round5(segPk));
  }
  return {
    sampleCount: n,
    sampleRate: safeRate,
    dcMean: round5(dcMean),
    rms: round5(rms),
    peak: round5(peak),
    truePeak: round5(truePeak),
    min: Number.isFinite(minVal) ? round5(minVal) : 0,
    max: Number.isFinite(maxVal) ? round5(maxVal) : 0,
    peakSampleIndex: peakIdx,
    firstOver10PctPeakIndex,
    segmentCount,
    segmentRms,
    segmentPeak,
  };
}

export function analyzePhysicalLoopbackTrial(
  input: PhysicalLoopbackTrialInput
): PhysicalLoopbackTrialResult {
  const { probe, captured, trialIndex } = input;
  const sampleRate = Math.max(8000, input.sampleRate);
  const emitOffset = Math.max(0, Math.round(input.emitOffsetSamples ?? 0));
  const genDetOffset = Math.max(0, Math.round(input.generatorDetectorOffsetSamples ?? 0));
  const minMs = Math.max(0, input.minExpectedLatencyMs ?? 0);
  const maxMs = Math.max(minMs + 10, input.maxExpectedLatencyMs ?? 350);
  const clipThreshold = input.clipThreshold ?? 0.985;
  const noiseFloor = input.noiseFloor;

  const refSummary = summarizeWaveformEnvelope(probe, sampleRate, 16);
  const chirpReferenceState: ChirpReferenceState = {
    sampleCount: probe.length,
    durationMs: (probe.length / sampleRate) * 1000,
    sampleRate,
    dcMean: refSummary.dcMean,
    rms: refSummary.rms,
    peak: refSummary.peak,
    peakSampleIndex: refSummary.peakSampleIndex,
  };

  const thresholds: PhysicalLoopbackTrialThresholds = {
    clipThreshold,
    minCapturePeak: 0.008,
    noisePeakMultiplier: 1.8,
    minActiveSnrDb: 6.0,
    minCorrelation: 0.55,
    ambiguousSecondaryCorrelation: 0.72,
    minPeakToSecondaryMargin: 0.12,
  };

  const fail = (
    reason: PhysicalLoopbackTrialInvalidReason,
    detail: string,
    partial?: Partial<PhysicalLoopbackTrialResult>
  ): PhysicalLoopbackTrialResult => ({
    trialIndex,
    noiseStartFrame: noiseFloor?.startFrame ?? null,
    noiseEndFrame: noiseFloor?.endFrame ?? null,
    valid: false,
    invalidReason: reason,
    invalidDetail: detail,
    roundTripSamples: 0,
    roundTripMs: 0,
    rawDetectedRoundTripMs: partial?.rawDetectedRoundTripMs,
    integerLagSamples: partial?.integerLagSamples ?? 0,
    fractionalLagSamples: partial?.fractionalLagSamples ?? 0,
    correlation: partial?.correlation ?? 0,
    secondaryPeakCorrelation: partial?.secondaryPeakCorrelation ?? 0,
    peakToSecondaryMargin: partial?.peakToSecondaryMargin ?? 0,
    capturePeak: partial?.capturePeak ?? 0,
    captureTruePeak: partial?.captureTruePeak ?? partial?.capturePeak ?? 0,
    captureRms: partial?.captureRms ?? 0,
    captureMin: partial?.captureMin ?? 0,
    captureMax: partial?.captureMax ?? 0,
    signalActiveRms: partial?.signalActiveRms ?? partial?.captureRms ?? 0,
    activeSnrDb: partial?.activeSnrDb ?? null,
    noiseFloorRms: noiseFloor?.rms ?? 0,
    noiseFloorPeak: noiseFloor?.peak ?? 0,
    validSampleCount: partial?.validSampleCount ?? 0,
    discardedSamples: partial?.discardedSamples ?? 0,
    sampleRate,
    chirpReferenceState,
    gateEvaluation: partial?.gateEvaluation ?? null,
    waveformSummary: partial?.waveformSummary ?? null,
    thresholds,
    clipped: partial?.clipped ?? false,
    snrDb: partial?.snrDb ?? null,
  });

  if (probe.length === 0 || captured.length < probe.length + emitOffset + 16) {
    return fail(
      'insufficient-capture',
      `No se capturaron suficientes muestras (${captured.length} < ${probe.length + emitOffset + 16}) para completar la ventana de medición.`,
      {
        validSampleCount: captured.length,
        waveformSummary: {
          reference: refSummary,
          captured: summarizeWaveformEnvelope(captured, sampleRate, 24),
          alignedActiveWindow: null,
        },
        gateEvaluation: {
          clippedPassed: true,
          minCapturePeakPassed: false,
          noiseFloorNotExcessivePassed: !noiseFloor?.excessiveNoise,
          activeSnrPassed: false,
          peakRatioVsNoisePassed: false,
          correlationPassed: false,
          ambiguityPassed: false,
          rangePassed: false,
          failedGates: ['insufficient-capture'],
        },
      }
    );
  }

  // Validate finite samples and compute waveform mean / min / max
  let mean = 0;
  let captureMin = Infinity;
  let captureMax = -Infinity;
  let finiteCount = 0;
  for (let i = 0; i < captured.length; i++) {
    const v = captured[i];
    if (!Number.isFinite(v)) {
      return fail('insufficient-capture', 'Muestras no finitas detectadas en la captura.', {
        validSampleCount: finiteCount,
        discardedSamples: captured.length - finiteCount,
      });
    }
    finiteCount += 1;
    mean += v;
    if (v < captureMin) captureMin = v;
    if (v > captureMax) captureMax = v;
  }
  mean /= captured.length;

  let capturePeak = 0;
  let sq = 0;
  let clippedSamples = 0;
  for (let i = 0; i < captured.length; i++) {
    const rawAbs = Math.abs(captured[i]);
    if (rawAbs >= clipThreshold) clippedSamples += 1;
    const acAbs = Math.abs(captured[i] - mean);
    if (acAbs > capturePeak) capturePeak = acAbs;
    sq += acAbs * acAbs;
  }
  const captureRms = Math.sqrt(sq / captured.length);
  const captureTruePeak = computeTruePeak4x(captured, mean);
  const clipped = clippedSamples >= 3;

  const snrDb =
    noiseFloor && noiseFloor.rms > 1e-7 && captureRms > 1e-7
      ? 20 * Math.log10(captureRms / noiseFloor.rms)
      : null;

  // Compute reference energy & cross-correlation BEFORE applying signal/noise gates
  // so every rejected trial carries complete diagnostic telemetry (correlation, active RMS, active SNR).
  const refLen = probe.length;
  let refMean = 0;
  for (let i = 0; i < refLen; i++) refMean += probe[i];
  refMean /= refLen;
  let refEnergy = 0;
  const zeroMeanProbe = new Float32Array(refLen);
  for (let i = 0; i < refLen; i++) {
    const v = probe[i] - refMean;
    zeroMeanProbe[i] = v;
    refEnergy += v * v;
  }
  if (refEnergy <= 1e-12) {
    return fail('insufficient-capture', 'Señal de referencia sin energía útil.', {
      capturePeak,
      captureTruePeak,
      captureRms,
      captureMin,
      captureMax,
      validSampleCount: finiteCount,
      snrDb,
    });
  }

  const minLag = emitOffset + genDetOffset + Math.floor((minMs / 1000) * sampleRate);
  const maxLag = Math.min(
    captured.length - refLen,
    emitOffset + genDetOffset + Math.ceil((maxMs / 1000) * sampleRate)
  );
  if (maxLag <= minLag) {
    return fail('insufficient-capture', 'Ventana de búsqueda insuficiente para el rango de latencia esperado.', {
      capturePeak,
      captureTruePeak,
      captureRms,
      captureMin,
      captureMax,
      validSampleCount: finiteCount,
      snrDb,
    });
  }

  const corrLen = maxLag - minLag + 1;
  const correlations = new Float32Array(corrLen);

  // Sliding window sum and energy for exact DC-invariant normalized cross-correlation
  let winSum = 0;
  let winSq = 0;
  for (let j = 0; j < refLen; j++) {
    const c = captured[minLag + j];
    winSum += c;
    winSq += c * c;
  }

  let bestIdx = 0;
  let bestCorr = -1;
  let bestWinCenteredEnergy = 0;

  for (let idx = 0; idx < corrLen; idx++) {
    const lag = minLag + idx;
    let dot = 0;
    for (let j = 0; j < refLen; j++) {
      dot += zeroMeanProbe[j] * captured[lag + j];
    }
    const winMean = winSum / refLen;
    const rawWinCenteredEnergy = Math.max(0, winSq - refLen * winMean * winMean);
    const denomWinEnergy = Math.max(1e-12, rawWinCenteredEnergy);
    const normCorr = dot / Math.sqrt(refEnergy * denomWinEnergy);
    correlations[idx] = normCorr;
    if (normCorr > bestCorr) {
      bestCorr = normCorr;
      bestIdx = idx;
      bestWinCenteredEnergy = rawWinCenteredEnergy;
    }

    if (idx + 1 < corrLen) {
      const leaving = captured[lag];
      const entering = captured[lag + refLen];
      winSum += entering - leaving;
      winSq += entering * entering - leaving * leaving;
    }
  }

  // Active chirp RMS over the exact refLen window at the best lag (prevents -9 dB dilution from 360 ms capture window)
  const signalActiveRms = Math.sqrt(Math.max(0, bestWinCenteredEnergy) / refLen);
  const activeSnrDb =
    noiseFloor && noiseFloor.rms > 1e-7 && signalActiveRms > 1e-7
      ? 20 * Math.log10(signalActiveRms / noiseFloor.rms)
      : snrDb;

  // Secondary peak outside main correlation lobe (+/- 24 samples ~0.5 ms)
  const exclusionRadius = Math.max(12, Math.round(sampleRate * 0.0005));
  let secondaryPeak = -1;
  for (let idx = 0; idx < corrLen; idx++) {
    if (Math.abs(idx - bestIdx) <= exclusionRadius) continue;
    if (correlations[idx] > secondaryPeak) {
      secondaryPeak = correlations[idx];
    }
  }
  const margin = bestCorr - Math.max(0, secondaryPeak);

  // Sub-sample parabolic refinement around bestIdx (computed unconditionally for telemetry)
  let fracShift = 0;
  if (bestIdx > 0 && bestIdx + 1 < corrLen) {
    const yL = correlations[bestIdx - 1];
    const y0 = correlations[bestIdx];
    const yR = correlations[bestIdx + 1];
    const denom = 2 * (yL - 2 * y0 + yR);
    if (Math.abs(denom) > 1e-9) {
      const delta = (yL - yR) / denom;
      if (Number.isFinite(delta) && Math.abs(delta) <= 0.5) {
        fracShift = delta;
      }
    }
  }

  const integerLagSamples = minLag + bestIdx;
  const fractionalLagSamples = integerLagSamples + fracShift;
  const roundTripSamples = fractionalLagSamples - emitOffset - genDetOffset;
  const roundTripMs = (roundTripSamples / sampleRate) * 1000;

  const capturedSummary = summarizeWaveformEnvelope(captured, sampleRate, 24);
  const alignedActiveWindow =
    integerLagSamples >= 0 && integerLagSamples + refLen <= captured.length
      ? summarizeWaveformEnvelope(
          captured.subarray(integerLagSamples, integerLagSamples + refLen),
          sampleRate,
          16
        )
      : null;
  const waveformSummary = {
    reference: refSummary,
    captured: capturedSummary,
    alignedActiveWindow,
  };

  const clippedPassed = !clipped;
  const minCapturePeakPassed = capturePeak >= thresholds.minCapturePeak;
  const noiseFloorNotExcessivePassed = !noiseFloor?.excessiveNoise;
  const activeSnrFailed =
    Boolean(noiseFloor && noiseFloor.rms > 0.0005 && activeSnrDb !== null && activeSnrDb < thresholds.minActiveSnrDb);
  const activeSnrPassed = !activeSnrFailed;
  const clearVerifiedChirp =
    bestCorr >= 0.72 &&
    margin >= 0.15 &&
    activeSnrDb !== null &&
    activeSnrDb >= 9.5;
  const peakRatioFailed =
    Boolean(
      noiseFloor &&
        noiseFloor.peak > 0.002 &&
        capturePeak < noiseFloor.peak * thresholds.noisePeakMultiplier &&
        !clearVerifiedChirp
    );
  const peakRatioVsNoisePassed = !peakRatioFailed;
  const correlationPassed = bestCorr >= thresholds.minCorrelation;
  const ambiguityFailed =
    secondaryPeak > thresholds.ambiguousSecondaryCorrelation &&
    margin < thresholds.minPeakToSecondaryMargin;
  const ambiguityPassed = !ambiguityFailed;
  const rangePassed =
    Number.isFinite(roundTripMs) && roundTripMs >= 0 && roundTripMs <= maxMs;

  const failedGates: string[] = [];
  if (!clippedPassed) failedGates.push('clipped');
  if (!minCapturePeakPassed) failedGates.push('min-capture-peak');
  if (!noiseFloorNotExcessivePassed) failedGates.push('noise-floor-excessive');
  if (!activeSnrPassed) failedGates.push('active-snr');
  if (!peakRatioVsNoisePassed) failedGates.push('peak-ratio-vs-noise');
  if (!correlationPassed) failedGates.push('correlation');
  if (!ambiguityPassed) failedGates.push('ambiguity');
  if (!rangePassed) failedGates.push('out-of-range');

  const gateEvaluation: TrialGateEvaluation = {
    clippedPassed,
    minCapturePeakPassed,
    noiseFloorNotExcessivePassed,
    activeSnrPassed,
    peakRatioVsNoisePassed,
    correlationPassed,
    ambiguityPassed,
    rangePassed,
    failedGates,
  };

  const commonTelemetry: Partial<PhysicalLoopbackTrialResult> = {
    capturePeak,
    captureTruePeak,
    captureRms,
    captureMin,
    captureMax,
    signalActiveRms,
    activeSnrDb,
    correlation: bestCorr,
    secondaryPeakCorrelation: Math.max(0, secondaryPeak),
    peakToSecondaryMargin: margin,
    validSampleCount: finiteCount,
    discardedSamples: Math.max(0, captured.length - finiteCount),
    snrDb,
    rawDetectedRoundTripMs: Number.isFinite(roundTripMs) ? roundTripMs : undefined,
    integerLagSamples,
    fractionalLagSamples,
    gateEvaluation,
    waveformSummary,
  };

  if (!clippedPassed) {
    return fail(
      'clipped',
      `Saturación detectada (${clippedSamples} muestras >= ${clipThreshold.toFixed(2)}, truePeak=${captureTruePeak.toFixed(3)}). Bajá la ganancia de entrada o el nivel Main Out.`,
      { ...commonTelemetry, clipped: true }
    );
  }

  if (!minCapturePeakPassed) {
    return fail(
      'no-signal',
      `Ausencia de señal de retorno en la entrada (pico ${capturePeak.toFixed(4)} < ${thresholds.minCapturePeak}, RMS=${captureRms.toFixed(5)}, r=${bestCorr.toFixed(3)}). Verificá cable, salida Main Out 1/L y entrada Mic/Line 1.`,
      commonTelemetry
    );
  }

  if (!noiseFloorNotExcessivePassed) {
    return fail(
      'excessive-noise',
      `Ruido de fondo o realimentación excesiva antes de emitir (RMS ${noiseFloor!.rms.toFixed(4)}, pico ${noiseFloor!.peak.toFixed(4)}). Revisá perilla Mix en Playback y MON OFF.`,
      commonTelemetry
    );
  }

  // Honest SNR evaluation:
  // 1) Require genuine active chirp SNR >= 6.0 dB over background RMS when measurable background noise is present.
  if (!activeSnrPassed) {
    return fail(
      'excessive-noise',
      `La señal de prueba no supera suficientemente el ruido ambiente/eléctrico detectado (SNR activa ${activeSnrDb!.toFixed(1)} dB < ${thresholds.minActiveSnrDb.toFixed(1)} dB; RMS señal ${signalActiveRms.toFixed(4)} vs ruido ${noiseFloor!.rms.toFixed(4)}).`,
      commonTelemetry
    );
  }

  // 2) Peak-ratio guard: do not let a single transient outlier sample in noiseFloor.peak falsely reject a crisp, high-SNR probe chirp.
  if (!peakRatioVsNoisePassed) {
    return fail(
      'excessive-noise',
      `La señal de prueba no supera suficientemente el ruido ambiente/eléctrico detectado (pico señal ${capturePeak.toFixed(4)} < ${(noiseFloor!.peak * thresholds.noisePeakMultiplier).toFixed(4)}; SNR activa ${activeSnrDb !== null ? `${activeSnrDb.toFixed(1)} dB` : 'N/D'}; r=${bestCorr.toFixed(3)}).`,
      commonTelemetry
    );
  }

  if (!correlationPassed) {
    return fail(
      'low-correlation',
      `Correlación insuficiente con el impulso emitido (${bestCorr.toFixed(3)} < ${thresholds.minCorrelation}, pico=${capturePeak.toFixed(4)}, SNR activa=${activeSnrDb !== null ? `${activeSnrDb.toFixed(1)} dB` : 'N/D'}). Señal débil, cable desconectado o canal/salida incorrecta.`,
      commonTelemetry
    );
  }

  if (!ambiguityPassed) {
    return fail(
      'ambiguous-peak',
      `Pico de correlación ambiguo (principal ${bestCorr.toFixed(2)} vs secundario ${secondaryPeak.toFixed(2)}): posible tono periódico o realimentación.`,
      commonTelemetry
    );
  }

  if (!rangePassed) {
    return fail(
      'out-of-range',
      `Latencia detectada (${roundTripMs.toFixed(2)} ms) fuera de rango válido [0..${maxMs}] ms.`,
      commonTelemetry
    );
  }

  return {
    trialIndex,
    noiseStartFrame: noiseFloor?.startFrame ?? null,
    noiseEndFrame: noiseFloor?.endFrame ?? null,
    valid: true,
    invalidReason: null,
    invalidDetail: null,
    roundTripSamples,
    roundTripMs,
    rawDetectedRoundTripMs: roundTripMs,
    integerLagSamples,
    fractionalLagSamples,
    correlation: bestCorr,
    secondaryPeakCorrelation: Math.max(0, secondaryPeak),
    peakToSecondaryMargin: margin,
    capturePeak,
    captureTruePeak,
    captureRms,
    captureMin,
    captureMax,
    signalActiveRms,
    activeSnrDb,
    noiseFloorRms: noiseFloor?.rms ?? 0,
    noiseFloorPeak: noiseFloor?.peak ?? 0,
    validSampleCount: finiteCount,
    discardedSamples: Math.max(0, captured.length - finiteCount),
    sampleRate,
    chirpReferenceState,
    gateEvaluation,
    waveformSummary,
    thresholds,
    clipped: false,
    snrDb,
  };
}

export function summarizePhysicalLoopbackRun(args: {
  sampleRate: number;
  requestedTrials: number;
  trials: PhysicalLoopbackTrialResult[];
  noiseFloor: NoiseFloorAnalysis;
  generatorDetectorOffsetSamples: number;
  minValidTrials?: number;
  maxAllowedSpreadMs?: number;
}): PhysicalLoopbackMeasurementSummary {
  const sampleRate = Math.max(8000, args.sampleRate);
  const minValidTrials = Math.max(1, args.minValidTrials ?? Math.min(3, args.requestedTrials));
  const maxAllowedSpreadMs = args.maxAllowedSpreadMs ?? 15;
  const genDetMs = (args.generatorDetectorOffsetSamples / sampleRate) * 1000;

  const validList = args.trials.filter((t) => t.valid);

  if (args.noiseFloor.excessiveNoise) {
    return {
      valid: false,
      invalidReason: 'excessive-noise',
      invalidDetail: args.noiseFloor.clipped
        ? 'Saturación detectada en el piso de ruido previo a emitir impulsos.'
        : `Ruido previo excesivo en la entrada (RMS ${args.noiseFloor.rms.toFixed(3)}). Revisá ganancia, cable y perilla Mix en Playback.`,
      sampleRate,
      requestedTrials: args.requestedTrials,
      completedTrials: args.trials.length,
      validTrials: validList.length,
      averageRoundTripMs: null,
      averageRoundTripSamples: null,
      minRoundTripMs: null,
      maxRoundTripMs: null,
      variabilitySpreadMs: null,
      variabilityStdDevMs: null,
      symmetricOneWayEstimateMs: null,
      generatorDetectorOffsetSamples: args.generatorDetectorOffsetSamples,
      generatorDetectorOffsetMs: genDetMs,
      noiseFloorRms: args.noiseFloor.rms,
      noiseFloorPeak: args.noiseFloor.peak,
      noiseStartFrame: args.noiseFloor.startFrame ?? null,
      noiseEndFrame: args.noiseFloor.endFrame ?? null,
      trials: args.trials,
    };
  }

  if (validList.length < minValidTrials) {
    const anyClipped = args.trials.some((t) => t.invalidReason === 'clipped');
    const anyNoSignal = args.trials.every(
      (t) => t.invalidReason === 'no-signal' || t.invalidReason === 'low-correlation'
    );
    const reason: PhysicalLoopbackRunInvalidReason = anyClipped
      ? 'clipped'
      : anyNoSignal
        ? 'no-signal'
        : 'insufficient-valid-trials';
    const detail =
      args.trials.find((t) => !t.valid && t.invalidDetail)?.invalidDetail ??
      `Solo ${validList.length} de ${args.requestedTrials} mediciones fueron válidas (mínimo requerido: ${minValidTrials}).`;
    return {
      valid: false,
      invalidReason: reason,
      invalidDetail: detail,
      sampleRate,
      requestedTrials: args.requestedTrials,
      completedTrials: args.trials.length,
      validTrials: validList.length,
      averageRoundTripMs: null,
      averageRoundTripSamples: null,
      minRoundTripMs: null,
      maxRoundTripMs: null,
      variabilitySpreadMs: null,
      variabilityStdDevMs: null,
      symmetricOneWayEstimateMs: null,
      generatorDetectorOffsetSamples: args.generatorDetectorOffsetSamples,
      generatorDetectorOffsetMs: genDetMs,
      noiseFloorRms: args.noiseFloor.rms,
      noiseFloorPeak: args.noiseFloor.peak,
      noiseStartFrame: args.noiseFloor.startFrame ?? null,
      noiseEndFrame: args.noiseFloor.endFrame ?? null,
      trials: args.trials,
    };
  }

  let sumMs = 0;
  let sumSamples = 0;
  let minMs = Infinity;
  let maxMs = -Infinity;
  for (const t of validList) {
    sumMs += t.roundTripMs;
    sumSamples += t.roundTripSamples;
    if (t.roundTripMs < minMs) minMs = t.roundTripMs;
    if (t.roundTripMs > maxMs) maxMs = t.roundTripMs;
  }
  const avgMs = sumMs / validList.length;
  const avgSamples = sumSamples / validList.length;
  const spreadMs = Math.max(0, maxMs - minMs);

  let varSq = 0;
  for (const t of validList) {
    const d = t.roundTripMs - avgMs;
    varSq += d * d;
  }
  const stdDevMs = Math.sqrt(varSq / validList.length);

  const tooVariable = spreadMs > maxAllowedSpreadMs;

  return {
    valid: !tooVariable,
    invalidReason: tooVariable ? 'excessive-variability' : null,
    invalidDetail: tooVariable
      ? `Variabilidad excesiva entre mediciones (${spreadMs.toFixed(2)} ms > ${maxAllowedSpreadMs} ms). Cerrá apps pesadas o verificá estabilidad de conexión.`
      : null,
    sampleRate,
    requestedTrials: args.requestedTrials,
    completedTrials: args.trials.length,
    validTrials: validList.length,
    averageRoundTripMs: avgMs,
    averageRoundTripSamples: avgSamples,
    minRoundTripMs: minMs,
    maxRoundTripMs: maxMs,
    variabilitySpreadMs: spreadMs,
    variabilityStdDevMs: stdDevMs,
    symmetricOneWayEstimateMs: avgMs * 0.5,
    generatorDetectorOffsetSamples: args.generatorDetectorOffsetSamples,
    generatorDetectorOffsetMs: genDetMs,
    noiseFloorRms: args.noiseFloor.rms,
    noiseFloorPeak: args.noiseFloor.peak,
    noiseStartFrame: args.noiseFloor.startFrame ?? null,
    noiseEndFrame: args.noiseFloor.endFrame ?? null,
    trials: args.trials,
  };
}
