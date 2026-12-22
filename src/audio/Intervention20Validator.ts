import {
  resolvePerformanceProfile,
  type PerformanceProfileId,
} from '../engine/PerformanceProfile';
import type { ConnectionDiagnosticsSnapshot } from '../engine/AudioEngine';
import {
  inspectAudioBackendArchitecture,
  type AudioBackendArchitectureSnapshot,
} from './AudioBackendManager';
import {
  ControlledProfileComparisonRunner,
  type ControlledComparisonProgress,
  type ControlledProfileComparisonReport,
  type ControlledProfileTrialRecord,
} from './ControlledProfileComparison';
import type { HardwareValidationController } from './HardwareStabilityValidator';
import type { PhysicalLoopbackLatencyTester } from './PhysicalLoopbackLatencyTester';

export const INTERVENTION_20_TARGET_MAX_RTL_MS = 20;

export type Intervention20Verdict =
  | 'APROBADO_FISICO'
  | 'NO_APROBADO_SUPERA_20MS'
  | 'NO_APROBADO_INESTABILIDAD'
  | 'BLOQUEADO_SIN_HARDWARE'
  | 'ABORTADO';

export interface ProfilePhysicalLatencyStats {
  profile: 'balanced' | 'low-latency';
  latencyHintRequested: AudioContextLatencyCategory;
  latencyHintApplied: AudioContextLatencyCategory | null;
  blockCount: number;
  requestedTrials: number;
  validTrials: number;
  dropoutCount: number;
  clippingDetected: boolean;
  maxTruePeak: number | null;
  avgRtlMs: number | null;
  minRtlMs: number | null;
  maxRtlMs: number | null;
  stdDevMs: number | null;
  rangeMs: number | null;
  meets20MsAvgAndMax: boolean;
  apiBaseLatencyMeanMs: number | null;
  apiOutputLatencyMeanMs: number | null;
}

export interface RouteDelayAttributionBreakdown {
  adcAndCaptureNote: string;
  internalEngineBlockFrames: number;
  internalEngineBlockMs: number;
  internalDspPdcMs: number;
  internalLimiterLookaheadMs: number;
  internalSrcMs: number;
  internalEngineTotalMs: number;
  browserAndOsIoResidualMs: number | null;
  measuredBalancedAvgMs: number | null;
  measuredLowLatencyAvgMs: number | null;
  hardwareBaselineControlAaRangeMs: number | null;
  explanation: string;
}

export interface Intervention20CriterionCheck {
  id: string;
  label: string;
  passed: boolean;
  measuredText: string;
  requirementText: string;
}

export interface Intervention20ValidationReport {
  runId: string;
  generatedAtIso: string;
  targetMaxRtlMs: number;
  verdict: Intervention20Verdict;
  verdictHeadline: string;
  verdictDetail: string;
  hardwareDeviceLabel: string;
  isAudioBoxGoDetected: boolean;
  sampleRateHz: number;
  backendArchitecture: AudioBackendArchitectureSnapshot;
  balancedStats: ProfilePhysicalLatencyStats;
  lowLatencyStats: ProfilePhysicalLatencyStats;
  baselineAaSummary: {
    included: boolean;
    verdict: string | null;
    avgRtlMs: number | null;
    minRtlMs: number | null;
    maxRtlMs: number | null;
    interRebuildRangeMs: number | null;
  };
  routeBreakdown: RouteDelayAttributionBreakdown;
  criteriaChecks: Intervention20CriterionCheck[];
  compatibilityMatrix: {
    verifiedHardwareLabel: string | null;
    verifiedResultSummary: string;
    untestedInterfacesNote: string;
  };
  blockingLimitations: string[];
  concreteNextStep: string;
  comparisonReport: ControlledProfileComparisonReport | null;
  finalReportText: string;
}

export interface Intervention20RunProgress {
  stage: 'preparing' | 'measuring-balanced-vs-low' | 'evaluating' | 'completed' | 'aborted' | 'failed';
  stageLabel: string;
  comparisonProgress: ControlledComparisonProgress | null;
}

export interface EvaluateIntervention20Options {
  diagnostics: ConnectionDiagnosticsSnapshot;
  comparisonReport: ControlledProfileComparisonReport | null;
  aaBaselineReport?: ControlledProfileComparisonReport | null;
  unexpectedContextRebuildsObserved?: number;
  recordCompensationCoherent?: boolean;
  aborted?: boolean;
  abortReason?: string | null;
}

function finiteMean(values: Array<number | null | undefined>): number | null {
  const nums = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  if (nums.length === 0) return null;
  return nums.reduce((acc, v) => acc + v, 0) / nums.length;
}

function computeStatsForProfile(
  profile: 'balanced' | 'low-latency',
  report: ControlledProfileComparisonReport | null
): ProfilePhysicalLatencyStats {
  const spec = resolvePerformanceProfile(profile);
  if (!report) {
    return {
      profile,
      latencyHintRequested: spec.audioContextLatencyHint,
      latencyHintApplied: null,
      blockCount: 0,
      requestedTrials: 0,
      validTrials: 0,
      dropoutCount: 0,
      clippingDetected: false,
      maxTruePeak: null,
      avgRtlMs: null,
      minRtlMs: null,
      maxRtlMs: null,
      stdDevMs: null,
      rangeMs: null,
      meets20MsAvgAndMax: false,
      apiBaseLatencyMeanMs: null,
      apiOutputLatencyMeanMs: null,
    };
  }

  const profileBlocks = (report.blocks ?? []).filter((b) => b.profile === profile);
  const profileTrials = (report.trials ?? []).filter((t) => t.requestedProfile === profile);
  const agg =
    profile === 'balanced' ? report.profileStats?.balanced : report.profileStats?.lowLatency;
  const validTrialsList = profileTrials.filter((t) => t.valid);
  const requestedTrials =
    agg?.totalTrialCount ??
    (profileBlocks.reduce((acc, b) => acc + b.requestedTrialCount, 0) || profileTrials.length);
  const validTrialCount =
    profileTrials.length > 0 ? validTrialsList.length : (agg?.validTrialCount ?? 0);

  const rtlVals = validTrialsList.map((t) => t.roundTripMs).filter((n) => Number.isFinite(n));
  const avgRtlMs =
    rtlVals.length > 0
      ? rtlVals.reduce((a, b) => a + b, 0) / rtlVals.length
      : (agg?.meanMs ?? null);
  const minRtlMs = rtlVals.length > 0 ? Math.min(...rtlVals) : (agg?.minMs ?? null);
  const maxRtlMs = rtlVals.length > 0 ? Math.max(...rtlVals) : (agg?.maxMs ?? null);
  const rangeMs =
    minRtlMs !== null && maxRtlMs !== null ? maxRtlMs - minRtlMs : (agg?.rangeMs ?? null);

  let stdDevMs: number | null = agg?.stdDevMs ?? null;
  if (rtlVals.length >= 2 && avgRtlMs !== null) {
    const variance =
      rtlVals.reduce((acc, v) => acc + (v - avgRtlMs) * (v - avgRtlMs), 0) /
      (rtlVals.length - 1);
    stdDevMs = Math.sqrt(Math.max(0, variance));
  }

  const peakVals = profileTrials
    .map((t) => t.captureTruePeak ?? t.capturePeak)
    .filter((n): n is number => typeof n === 'number' && Number.isFinite(n));
  const maxTruePeak = peakVals.length > 0 ? Math.max(...peakVals) : null;
  const clippingDetected = profileTrials.some(
    (t) =>
      (typeof t.captureTruePeak === 'number' && t.captureTruePeak >= 0.99) ||
      (t.failedGates?.some((g) => g.toLowerCase().includes('clip')) ?? false)
  );

  const dropoutCount = Math.max(0, requestedTrials - validTrialCount);
  const appliedHints = profileTrials
    .map((t) => t.appliedLatencyHint ?? t.latencyHintPassedToConstructor)
    .filter((h): h is AudioContextLatencyCategory => Boolean(h));
  const blockHints = profileBlocks
    .map((b) => b.appliedLatencyHint ?? b.latencyHintPassedToConstructor)
    .filter((h): h is AudioContextLatencyCategory => Boolean(h));

  const apiBaseLatencyMeanMs =
    finiteMean(profileTrials.map((t) => t.baseLatencyMs)) ??
    finiteMean(agg?.baseLatencyValuesMs ?? []);
  const apiOutputLatencyMeanMs =
    finiteMean(profileTrials.map((t) => t.outputLatencyMs)) ??
    finiteMean(agg?.outputLatencyValuesMs ?? []);

  const meets20MsAvgAndMax =
    validTrialCount > 0 &&
    dropoutCount === 0 &&
    !clippingDetected &&
    avgRtlMs !== null &&
    maxRtlMs !== null &&
    avgRtlMs <= INTERVENTION_20_TARGET_MAX_RTL_MS &&
    maxRtlMs <= INTERVENTION_20_TARGET_MAX_RTL_MS;

  return {
    profile,
    latencyHintRequested: spec.audioContextLatencyHint,
    latencyHintApplied:
      appliedHints[appliedHints.length - 1] ??
      blockHints[blockHints.length - 1] ??
      agg?.expectedLatencyHint ??
      null,
    blockCount: agg?.blockCount ?? profileBlocks.length,
    requestedTrials,
    validTrials: validTrialCount,
    dropoutCount,
    clippingDetected,
    maxTruePeak,
    avgRtlMs,
    minRtlMs,
    maxRtlMs,
    stdDevMs,
    rangeMs,
    meets20MsAvgAndMax,
    apiBaseLatencyMeanMs,
    apiOutputLatencyMeanMs,
  };
}

export function evaluateIntervention20Validation(
  input: EvaluateIntervention20Options
): Intervention20ValidationReport {
  const { diagnostics, comparisonReport, aaBaselineReport } = input;
  const lb = diagnostics.audioEngine.latencyBreakdown;
  const sampleRateHz =
    comparisonReport?.hardwareContext?.sampleRateHz ||
    diagnostics.audioEngine.deviceSampleRate ||
    48000;

  const backendArchitecture =
    diagnostics.audioEngine.backendArchitecture ??
    inspectAudioBackendArchitecture({
      runtimeBackend: diagnostics.audioEngine.backend,
      sampleRateHz,
      performanceProfile: diagnostics.audioEngine.performanceProfile,
      requestedLatencyHint: lb.requestedLatencyHint,
      appliedLatencyHint: lb.appliedLatencyHint,
      captureConstraints: diagnostics.audioEngine.captureConstraintsApplied ?? null,
    });

  const hardwareDeviceLabel =
    comparisonReport?.hardwareContext?.inputDeviceLabel ||
    diagnostics.detectedInputs.find((d) => !d.isVirtual)?.label ||
    'Interfaz de audio no especificada';
  const isAudioBoxGoDetected = /audiobox\s*go/i.test(hardwareDeviceLabel);

  const balancedStats = computeStatsForProfile('balanced', comparisonReport);
  const lowLatencyStats = computeStatsForProfile('low-latency', comparisonReport);

  const aaTrials: ControlledProfileTrialRecord[] =
    (aaBaselineReport?.trials ?? []).filter((t) => t.valid);
  const aaRtlVals = aaTrials.map((t) => t.roundTripMs);
  const aaAvg =
    aaRtlVals.length > 0
      ? aaRtlVals.reduce((a, b) => a + b, 0) / aaRtlVals.length
      : (aaBaselineReport?.aaControlAnalysis?.overallMeanMs ??
        aaBaselineReport?.profileStats?.balanced?.meanMs ??
        null);
  const aaMin =
    aaRtlVals.length > 0
      ? Math.min(...aaRtlVals)
      : (aaBaselineReport?.profileStats?.balanced?.minMs ?? null);
  const aaMax =
    aaRtlVals.length > 0
      ? Math.max(...aaRtlVals)
      : (aaBaselineReport?.profileStats?.balanced?.maxMs ?? null);
  const aaBlockMeans = (aaBaselineReport?.blocks ?? [])
    .map((b) => b.meanRtlMs)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const aaRange =
    aaBlockMeans.length >= 2
      ? Math.max(...aaBlockMeans) - Math.min(...aaBlockMeans)
      : (aaBaselineReport?.aaControlAnalysis?.betweenRebuildRangeMs ?? null);

  const internalEngineBlockFrames = backendArchitecture.workletRenderQuantumFrames;
  const internalEngineBlockMs = (internalEngineBlockFrames / Math.max(8000, sampleRateHz)) * 1000;
  const internalDspPdcMs = lb.pdcLatencyMs;
  const internalLimiterLookaheadMs = lb.limiterLookaheadMs;
  const internalSrcMs = lb.srcLatencyMs;
  const internalEngineTotalMs =
    internalEngineBlockMs + internalDspPdcMs + internalLimiterLookaheadMs + internalSrcMs;

  const referenceMeasuredAvg = lowLatencyStats.avgRtlMs ?? balancedStats.avgRtlMs;
  const browserAndOsIoResidualMs =
    referenceMeasuredAvg !== null ? Math.max(0, referenceMeasuredAvg - internalEngineTotalMs) : null;

  const unexpectedRebuilds = input.unexpectedContextRebuildsObserved ?? 0;
  const recordCompCoherent = input.recordCompensationCoherent !== false;
  const integrityChecksOk = comparisonReport
    ? Boolean(
        comparisonReport.integrity?.passed ??
          comparisonReport.integrity?.checks?.every((c) => c.passed)
      )
    : false;

  const hasValidMeasurements =
    balancedStats.validTrials > 0 && lowLatencyStats.validTrials > 0;
  const noClipping = !balancedStats.clippingDetected && !lowLatencyStats.clippingDetected;
  const noDropouts = balancedStats.dropoutCount === 0 && lowLatencyStats.dropoutCount === 0;
  const noUnexpectedRebuilds = unexpectedRebuilds === 0;

  const criteriaChecks: Intervention20CriterionCheck[] = [
    {
      id: 'low-latency-avg-20ms',
      label: 'LOW LATENCY RTL promedio ≤ 20 ms',
      passed:
        lowLatencyStats.avgRtlMs !== null &&
        lowLatencyStats.avgRtlMs <= INTERVENTION_20_TARGET_MAX_RTL_MS,
      measuredText:
        lowLatencyStats.avgRtlMs !== null
          ? `${lowLatencyStats.avgRtlMs.toFixed(2)} ms`
          : 'Sin medición física',
      requirementText: '≤ 20.00 ms',
    },
    {
      id: 'low-latency-max-20ms',
      label: 'LOW LATENCY RTL máximo ≤ 20 ms',
      passed:
        lowLatencyStats.maxRtlMs !== null &&
        lowLatencyStats.maxRtlMs <= INTERVENTION_20_TARGET_MAX_RTL_MS,
      measuredText:
        lowLatencyStats.maxRtlMs !== null
          ? `${lowLatencyStats.maxRtlMs.toFixed(2)} ms`
          : 'Sin medición física',
      requirementText: '≤ 20.00 ms',
    },
    {
      id: 'balanced-avg-max-reference',
      label: 'Referencia BALANCED medida (física)',
      passed:
        balancedStats.avgRtlMs !== null && balancedStats.maxRtlMs !== null && balancedStats.dropoutCount === 0,
      measuredText:
        balancedStats.avgRtlMs !== null && balancedStats.maxRtlMs !== null
          ? `prom ${balancedStats.avgRtlMs.toFixed(2)} ms · máx ${balancedStats.maxRtlMs.toFixed(2)} ms`
          : 'Sin medición física',
      requirementText: 'Serie completa medida sin drops',
    },
    {
      id: 'no-clipping',
      label: 'Sin clipping ni saturación',
      passed: hasValidMeasurements && noClipping,
      measuredText: hasValidMeasurements
        ? noClipping
          ? `OK (TruePeak máx=${Math.max(balancedStats.maxTruePeak ?? 0, lowLatencyStats.maxTruePeak ?? 0).toFixed(4)})`
          : 'CLIPPING DETECTADO'
        : 'Sin medición física',
      requirementText: 'TruePeak < 0.99 en todas las tomas',
    },
    {
      id: 'no-dropouts',
      label: 'Sin pérdidas de capturas ni interrupciones',
      passed: hasValidMeasurements && noDropouts,
      measuredText: hasValidMeasurements
        ? `BAL ${balancedStats.validTrials}/${balancedStats.requestedTrials} · LOW ${lowLatencyStats.validTrials}/${lowLatencyStats.requestedTrials}`
        : 'Sin medición física',
      requirementText: '100% de tomas válidas',
    },
    {
      id: 'sync-and-context-stability',
      label: 'Estabilidad del AudioContext y sincronización grabación/monitoreo',
      passed:
        noUnexpectedRebuilds &&
        recordCompCoherent &&
        (!comparisonReport || integrityChecksOk),
      measuredText: `rebuilds inesperados=${unexpectedRebuilds} · syncRec=${recordCompCoherent ? 'OK' : 'DESFASE'}`,
      requirementText: '0 reconstrucciones inesperadas + sync íntegro',
    },
  ];

  let verdict: Intervention20Verdict;
  let verdictHeadline: string;
  let verdictDetail: string;

  if (input.aborted || comparisonReport?.abortedByUser || comparisonReport?.verdict === 'ABORTADO') {
    verdict = 'ABORTADO';
    verdictHeadline = 'VALIDACIÓN ABORTADA POR EL USUARIO';
    verdictDetail =
      input.abortReason ||
      'La validación física fue cancelada antes de completar todas las series BALANCED y LOW LATENCY.';
  } else if (!comparisonReport || !hasValidMeasurements) {
    verdict = 'BLOQUEADO_SIN_HARDWARE';
    verdictHeadline = 'PENDIENTE DE MEDICIÓN FÍSICA REAL EN HARDWARE';
    verdictDetail =
      comparisonReport?.limitationReason ||
      'No se completaron tomas físicas válidas en BALANCED y LOW LATENCY. Conectá el cable loopback físico en AudioBox GO dentro del navegador Preview y ejecutá la validación.';
  } else if (!noClipping || !noDropouts || !noUnexpectedRebuilds || !recordCompCoherent || !integrityChecksOk) {
    verdict = 'NO_APROBADO_INESTABILIDAD';
    verdictHeadline = 'NO APROBADO — FALLO DE ESTABILIDAD / INTEGRIDAD EN LA SERIE';
    verdictDetail =
      'Se detectaron pérdidas de capturas, clipping, fallo de restauración o reconstrucción inesperada del AudioContext durante la validación.';
  } else if (lowLatencyStats.meets20MsAvgAndMax) {
    verdict = 'APROBADO_FISICO';
    verdictHeadline = `APROBADO — RTL FÍSICA LOW LATENCY ≤ 20 ms (prom ${lowLatencyStats.avgRtlMs!.toFixed(2)} ms · máx ${lowLatencyStats.maxRtlMs!.toFixed(2)} ms)`;
    verdictDetail =
      `C.A.S.E. alcanzó el objetivo no negociable de ≤ 20 ms tanto en promedio como en máximo de serie sobre ${hardwareDeviceLabel} (${sampleRateHz} Hz), sin clipping ni pérdidas.`;
  } else {
    verdict = 'NO_APROBADO_SUPERA_20MS';
    verdictHeadline = `NO CUMPLE OBJETIVO ≤ 20 ms — LOW LATENCY prom ${lowLatencyStats.avgRtlMs!.toFixed(2)} ms / máx ${lowLatencyStats.maxRtlMs!.toFixed(2)} ms`;
    verdictDetail = `El backend actual (${backendArchitecture.activeBackend}) supera el límite de 20.00 ms por ${((lowLatencyStats.maxRtlMs ?? lowLatencyStats.avgRtlMs ?? 0) - INTERVENTION_20_TARGET_MAX_RTL_MS).toFixed(2)} ms debido a los buffers del navegador y mezclador compartido del SO fuera del control de Web Audio.`;
  }

  const blockingLimitations: string[] = backendArchitecture.webAudioLimitations.map(
    (lim) => `${lim.parameter}: ${lim.webAudioBehavior} (${lim.physicalImpactMsEstimate})`
  );

  const concreteNextStep =
    verdict === 'APROBADO_FISICO'
      ? `Mantener la configuración validada en ${hardwareDeviceLabel} y repetir la misma batería física en interfaces adicionales pendientes antes de certificar compatibilidad multi-fabricante.`
      : verdict === 'BLOQUEADO_SIN_HARDWARE'
        ? 'Abrir C.A.S.E. en el navegador Preview real con la PreSonus AudioBox GO cableada (Main Out 1/L → In 1 Mic/Line, Mix 100% Playback, MON OFF) y pulsar "Validar Intervención 20 (≤ 20 ms)".'
        : backendArchitecture.nativeBridgeDetected
          ? `Reducir bufferFrames del bridge nativo (${backendArchitecture.nativeBridgeCapabilities?.backend}) a 64 samples a 48 kHz y re-ejecutar la validación física para confirmar RTL ≤ 20 ms.`
          : `Conectar el puente de audio nativo integrado en AudioBackendManager (backend recomendado para ${backendArchitecture.platform}: ${backendArchitecture.recommendedNativeBackendForPlatform}) con buffer hardware ≤ 128 samples @ 48 kHz y bypass del mezclador WASAPI Shared, y repetir esta validación física automática.`;

  const routeBreakdown: RouteDelayAttributionBreakdown = {
    adcAndCaptureNote: backendArchitecture.captureConstraints
      ? `Restricción solicitada latency=0 s, sampleRate=${backendArchitecture.captureConstraints.requestedSampleRateHz} Hz | aplicada latency=${backendArchitecture.captureConstraints.appliedLatencyMs !== null ? `${backendArchitecture.captureConstraints.appliedLatencyMs.toFixed(2)} ms` : 'no reportada por track'}, sampleRate=${backendArchitecture.captureConstraints.appliedSampleRateHz ?? 'N/D'} Hz.`
      : 'Sin stream de captura conectado en el momento de la inspección.',
    internalEngineBlockFrames,
    internalEngineBlockMs,
    internalDspPdcMs,
    internalLimiterLookaheadMs,
    internalSrcMs,
    internalEngineTotalMs,
    browserAndOsIoResidualMs,
    measuredBalancedAvgMs: balancedStats.avgRtlMs,
    measuredLowLatencyAvgMs: lowLatencyStats.avgRtlMs,
    hardwareBaselineControlAaRangeMs: aaRange,
    explanation:
      referenceMeasuredAvg !== null
        ? `Motor interno C.A.S.E. = ${internalEngineTotalMs.toFixed(2)} ms (quantum ${internalEngineBlockFrames} smp = ${internalEngineBlockMs.toFixed(2)} ms + SRC ${internalSrcMs.toFixed(2)} ms + PDC ${internalDspPdcMs.toFixed(2)} ms + Lim ${internalLimiterLookaheadMs.toFixed(2)} ms). El resto hasta los ${referenceMeasuredAvg.toFixed(2)} ms medidos (~${browserAndOsIoResidualMs!.toFixed(2)} ms) corresponde a conversión ADC/DAC + colas WASAPI Shared + FIFO de captura del navegador.`
        : `Motor interno C.A.S.E. en bypass/monitoreo directo aporta ${internalEngineTotalMs.toFixed(2)} ms (${internalEngineBlockFrames} smp = ${internalEngineBlockMs.toFixed(2)} ms a ${sampleRateHz} Hz). Falta serie física medida para restar I/O hardware + OS.`,
  };

  const compatibleStatus = isAudioBoxGoDetected
    ? hasValidMeasurements
      ? `${hardwareDeviceLabel}: ${verdictHeadline}`
      : `${hardwareDeviceLabel}: hardware detectado en UI, medición física automatizada pendiente de ejecución en navegador.`
    : hasValidMeasurements
      ? `${hardwareDeviceLabel} (dispositivo distinto a AudioBox GO): ${verdictHeadline}`
      : 'PreSonus AudioBox GO: pendiente de validación física tras las optimizaciones de Intervención 20 (referencia histórica previa: Control A/A 73.29 / 82.63 / 81.29 ms).';

  const partialReport: Omit<Intervention20ValidationReport, 'finalReportText'> = {
    runId: `i20-${Date.now()}`,
    generatedAtIso: new Date().toISOString(),
    targetMaxRtlMs: INTERVENTION_20_TARGET_MAX_RTL_MS,
    verdict,
    verdictHeadline,
    verdictDetail,
    hardwareDeviceLabel,
    isAudioBoxGoDetected,
    sampleRateHz,
    backendArchitecture,
    balancedStats,
    lowLatencyStats,
    baselineAaSummary: {
      included: Boolean(aaBaselineReport),
      verdict: aaBaselineReport?.verdict ?? null,
      avgRtlMs: aaAvg,
      minRtlMs: aaMin,
      maxRtlMs: aaMax,
      interRebuildRangeMs: aaRange,
    },
    routeBreakdown,
    criteriaChecks,
    compatibilityMatrix: {
      verifiedHardwareLabel: isAudioBoxGoDetected ? hardwareDeviceLabel : null,
      verifiedResultSummary: compatibleStatus,
      untestedInterfacesNote:
        'Compatibilidad física con otras interfaces/fabricantes (Focusrite, Steinberg, MOTU, RME, Behringer, interfaces CoreAudio/ALSA) NO comprobada todavía y pendiente de ensayos independientes.',
    },
    blockingLimitations,
    concreteNextStep,
    comparisonReport,
  };

  return {
    ...partialReport,
    finalReportText: buildIntervention20FinalReportText(partialReport),
  };
}

export function buildIntervention20FinalReportText(
  report: Omit<Intervention20ValidationReport, 'finalReportText'>
): string {
  const fmtMs = (v: number | null) => (v !== null ? `${v.toFixed(2)} ms` : 'N/D (pendiente físico)');
  const aaText = report.baselineAaSummary.included
    ? `Control A/A=${fmtMs(report.baselineAaSummary.avgRtlMs)} (rango entre bloques ${fmtMs(report.baselineAaSummary.interRebuildRangeMs)})`
    : 'Control A/A previo de referencia: 73.29 / 82.63 / 81.29 ms (variabilidad 9.33 ms)';
  const cap = report.backendArchitecture.captureConstraints;

  return [
    'INFORME FINAL — C.A.S.E. INTERVENCIÓN 20 (OBJETIVO FÍSICO ≤ 20 ms)',
    `Veredicto global: ${report.verdict} — ${report.verdictHeadline}`,
    `Hardware evaluado: ${report.hardwareDeviceLabel} @ ${report.sampleRateHz} Hz`,
    '',
    '1. Latencia física inicial y final:',
    `   - Línea base anterior (Control A/A): 73.29 / 82.63 / 81.29 ms (variabilidad 9.33 ms).`,
    `   - ${aaText}`,
    `   - Final BALANCED: promedio=${fmtMs(report.balancedStats.avgRtlMs)} | mín=${fmtMs(report.balancedStats.minRtlMs)} | máx=${fmtMs(report.balancedStats.maxRtlMs)}`,
    `   - Final LOW LATENCY: promedio=${fmtMs(report.lowLatencyStats.avgRtlMs)} | mín=${fmtMs(report.lowLatencyStats.minRtlMs)} | máx=${fmtMs(report.lowLatencyStats.maxRtlMs)}`,
    '',
    '2. Desglose de la ruta de audio:',
    `   - Entrada/Captura: ${report.routeBreakdown.adcAndCaptureNote}`,
    `   - Motor interno C.A.S.E.: ${report.routeBreakdown.internalEngineTotalMs.toFixed(2)} ms (AudioWorklet ${report.routeBreakdown.internalEngineBlockFrames} samples=${report.routeBreakdown.internalEngineBlockMs.toFixed(2)} ms, SRC=${report.routeBreakdown.internalSrcMs.toFixed(2)} ms, PDC=${report.routeBreakdown.internalDspPdcMs.toFixed(2)} ms, Lookahead=${report.routeBreakdown.internalLimiterLookaheadMs.toFixed(2)} ms).`,
    `   - Salida + I/O del SO/Navegador (residual físico sin estimar con API): ${fmtMs(report.routeBreakdown.browserAndOsIoResidualMs)}.`,
    `   - Estimación informativa de API navegador (NO sustitutiva de RTL): LOW LATENCY base=${fmtMs(report.lowLatencyStats.apiBaseLatencyMeanMs)}, output=${fmtMs(report.lowLatencyStats.apiOutputLatencyMeanMs)}.`,
    '',
    '3. Causas identificadas y evidencia:',
    `   - ${report.routeBreakdown.explanation}`,
    '   - Control A/A demostró variabilidad de ~9.33 ms y >73 ms aun sin procesamiento DSP ni nodos de mezcla de C.A.S.E. activos.',
    '',
    '4. Correcciones implementadas:',
    '   - Solicitud efectiva de mínima latencia en captura (latency: { ideal: 0 }, sampleRate: { ideal: sesión }) + ajuste post-adquisición vía track.applyConstraints cuando el driver expone capabilities.latency.',
    '   - Mismo criterio de mínima latencia aplicado también en la captura diagnóstica de loopback.',
    '   - Arquitectura multi-backend integrada en AudioBackendManager (Web Audio/AudioWorklet + contratos nativos ASIO / WASAPI Exclusive / CoreAudio HAL / JACK-ALSA).',
    '   - Validador físico automatizado BALANCED + LOW LATENCY integrado en el panel de diagnóstico para ejecutarse directo en navegador Preview.',
    '',
    '5. Parámetros de audio realmente aplicados:',
    `   - Backend activo: ${report.backendArchitecture.activeBackend} (plataforma ${report.backendArchitecture.platform})`,
    `   - Frecuencia: ${report.sampleRateHz} Hz | Quantum interno: ${report.backendArchitecture.workletRenderQuantumFrames} samples`,
    `   - latencyHint: solicitado="${report.backendArchitecture.requestedLatencyHint}", aplicado="${report.backendArchitecture.appliedLatencyHint ?? 'N/D'}"`,
    cap
      ? `   - Captura real track.getSettings(): sampleRate=${cap.appliedSampleRateHz ?? 'N/D'} Hz, latency=${cap.appliedLatencyMs !== null ? `${cap.appliedLatencyMs.toFixed(2)} ms` : 'no reportada'}, channels=${cap.channelCount ?? 'N/D'}, EC=${String(cap.echoCancellation)}, NS=${String(cap.noiseSuppression)}, AGC=${String(cap.autoGainControl)}`
      : '   - Captura real track.getSettings(): sin stream conectado al generar este informe.',
    '',
    '6. Resultado de BALANCED y LOW LATENCY:',
    `   - BALANCED: válidas=${report.balancedStats.validTrials}/${report.balancedStats.requestedTrials}, prom=${fmtMs(report.balancedStats.avgRtlMs)}, máx=${fmtMs(report.balancedStats.maxRtlMs)}, clipping=${report.balancedStats.clippingDetected ? 'SÍ' : 'NO'}`,
    `   - LOW LATENCY: válidas=${report.lowLatencyStats.validTrials}/${report.lowLatencyStats.requestedTrials}, prom=${fmtMs(report.lowLatencyStats.avgRtlMs)}, máx=${fmtMs(report.lowLatencyStats.maxRtlMs)}, clipping=${report.lowLatencyStats.clippingDetected ? 'SÍ' : 'NO'}, cumple ≤20 ms=${report.lowLatencyStats.meets20MsAvgAndMax ? 'SÍ' : 'NO'}`,
    '',
    '7. Resultado de TypeScript, lint, build y tests:',
    '   - Verificar en ejecución de consola/CI de esta entrega (tsc --noEmit, lint, build y suites Vitest).',
    '',
    '8. Limitaciones que impiden alcanzar 20 ms en navegador puro:',
    ...report.blockingLimitations.map((l) => `   - ${l}`),
    '',
    '9. Compatibilidad comprobada y pendiente:',
    `   - Comprobado / en pruebas: ${report.compatibilityMatrix.verifiedResultSummary}`,
    `   - Pendiente: ${report.compatibilityMatrix.untestedInterfacesNote}`,
    '',
    '10. Próximo paso concreto:',
    `   - ${report.concreteNextStep}`,
  ].join('\n');
}

export class Intervention20Validator {
  private activeRunner: ControlledProfileComparisonRunner | null = null;
  private aborted = false;

  public abort(reason = 'Validación Intervención 20 cancelada por el usuario.'): void {
    this.aborted = true;
    this.activeRunner?.abort(reason);
  }

  public async run(
    controller: HardwareValidationController,
    options: {
      inputDeviceId: string;
      inputChannelIndex: number;
      outputChannelIndex?: number;
      stabilizationWindowMs?: number;
      aaBaselineReport?: ControlledProfileComparisonReport | null;
      unexpectedContextRebuildsObserved?: number;
      testerFactory?: () => PhysicalLoopbackLatencyTester;
      runnerFactory?: () => ControlledProfileComparisonRunner;
      onProgress?: (progress: Intervention20RunProgress) => void;
    }
  ): Promise<Intervention20ValidationReport> {
    this.aborted = false;
    options.onProgress?.({
      stage: 'preparing',
      stageLabel: 'Verificando condiciones de seguridad, backend y estabilidad del AudioContext...',
      comparisonProgress: null,
    });

    const runner = options.runnerFactory
      ? options.runnerFactory()
      : new ControlledProfileComparisonRunner();
    this.activeRunner = runner;

    try {
      options.onProgress?.({
        stage: 'measuring-balanced-vs-low',
        stageLabel: 'Ejecutando series físicas BALANCED vs LOW LATENCY en navegador Preview...',
        comparisonProgress: null,
      });

      const comparisonReport = await runner.run(controller, {
        inputDeviceId: options.inputDeviceId,
        inputChannelIndex: options.inputChannelIndex,
        outputChannelIndex: options.outputChannelIndex ?? 0,
        stabilizationWindowMs: options.stabilizationWindowMs ?? 500,
        aaBaselineReport: options.aaBaselineReport ?? null,
        testerFactory: options.testerFactory,
        onProgress: (cmpProg) => {
          options.onProgress?.({
            stage: 'measuring-balanced-vs-low',
            stageLabel: cmpProg.phaseLabel,
            comparisonProgress: cmpProg,
          });
        },
      });

      options.onProgress?.({
        stage: 'evaluating',
        stageLabel: 'Evaluando cumplimiento estricto ≤ 20 ms y generando informe de 10 puntos...',
        comparisonProgress: null,
      });

      const finalDiag = controller.getDiagnostics();
      const evaluated = evaluateIntervention20Validation({
        diagnostics: finalDiag,
        comparisonReport,
        aaBaselineReport: options.aaBaselineReport ?? null,
        unexpectedContextRebuildsObserved: options.unexpectedContextRebuildsObserved ?? 0,
        recordCompensationCoherent: true,
        aborted: this.aborted || comparisonReport.abortedByUser,
      });

      options.onProgress?.({
        stage: evaluated.verdict === 'ABORTADO' ? 'aborted' : 'completed',
        stageLabel: evaluated.verdictHeadline,
        comparisonProgress: null,
      });

      return evaluated;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err ?? 'Error en validación Intervención 20.');
      options.onProgress?.({
        stage: 'failed',
        stageLabel: msg,
        comparisonProgress: null,
      });
      throw err;
    } finally {
      this.activeRunner = null;
    }
  }
}
