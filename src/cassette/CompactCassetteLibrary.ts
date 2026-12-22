import type { CalibratedParam, MachineId, ParameterCertainty } from '../machines/Machine';
import { param } from '../machines/Machine';
import { INITIAL_ROM_MACHINE_IDS, type InitialRomMachineId } from '../machines/rom/RomTypes';
import { TAPE_PROFILES, type TapeFormulationId } from '../dsp/tape/TapeProfiles';
import type { CassetteState } from './Cassette';

/**
 * C.A.S.E. — ETAPA 8: BIBLIOTECA CENTRALIZADA Y EXTENSIBLE DE COMPACT CASSETTE
 *
 * Exclusivamente soporte Compact Cassette (3,81 mm / 1/8").
 * - NO incluye cintas de carrete abierto ni cartuchos propietarios (p. ej. Akai MK20 1/2").
 * - NO incluye efectos de procesamiento de la familia Geloso (Etapa 7).
 * - Separa explícitamente:
 *   1. Nivel A: Selección predeterminada por ROM (recomendación documental + alternativas).
 *   2. Nivel B: Biblioteca ampliada de C.A.S.E. completo (extensible sin tocar las ROMs).
 *   3. Matriz individual de compatibilidad (perfil × cada una de las 8 ROMs).
 */

export type CompactCassetteProfileId = string;

/**
 * Categoría abierta de formulación Compact Cassette.
 * Incluye las cuatro categorías IEC históricas y admite categorías futuras sin rediseño.
 */
export type CompactCassetteFormulationCategory =
  | 'type-i'
  | 'type-ii'
  | 'type-iii'
  | 'type-iv'
  | (string & {});

export type CompactCassetteCompatibilityStatus =
  | 'COMPATIBLE'
  | 'COMPATIBLE_WITH_LIMITATIONS'
  | 'NOT_COMPATIBLE'
  | 'PENDING_VERIFICATION';

export type ManualRecommendationKind =
  | 'manual-model'
  | 'manual-generic-formulation'
  | 'period-documentation'
  | 'pending-manual-evidence';

export type CompactCassetteAvailabilityScope = 'rom-default' | 'case-library';

export interface CompactCassetteSourceRef {
  readonly id: string;
  readonly title: string;
  readonly publisherOrAuthor: string;
  readonly year: number | null;
  readonly reliability: 'primary-manual' | 'service-manual' | 'period-press' | 'manufacturer-spec' | 'community-archive';
  readonly note: string;
}

export interface CompactCassettePhysicalSpecs {
  readonly tapeWidthMm: CalibratedParam<number>; // 3.81 mm estándar Compact Cassette
  readonly baseFilmMaterial: CalibratedParam<string | null>;
  readonly nominalThicknessMicronsC60: CalibratedParam<number | null>;
  readonly nominalThicknessMicronsC90: CalibratedParam<number | null>;
  readonly shellConstruction: CalibratedParam<string | null>;
  readonly recommendedLengths: readonly string[];
  readonly avoidedLengths: readonly string[];
}

export interface CompactCassetteMagneticSpecs {
  readonly coercivityOersted: CalibratedParam<number | null>;
  readonly retentivityGauss: CalibratedParam<number | null>;
  readonly sensitivityDb: CalibratedParam<number | null>;
  readonly referenceFluxLevelNwbM: CalibratedParam<number | null>;
  readonly optimalBiasNormalized: CalibratedParam<number | null>;
  readonly mol315HzDb: CalibratedParam<number | null>;
  readonly sol10kHzDb: CalibratedParam<number | null>;
  readonly thdDriveCoeff: CalibratedParam<number | null>;
  readonly noiseFloorInternal: CalibratedParam<number | null>;
  readonly modulationNoiseCoeff: CalibratedParam<number | null>;
  readonly hfContourDb: CalibratedParam<number | null>;
  readonly dropoutSusceptibility: CalibratedParam<number | null>;
  readonly frictionCoeff: CalibratedParam<number | null>;
}

export interface CompactCassetteProfile {
  readonly id: CompactCassetteProfileId;
  readonly profileVersion: number;
  readonly mediumType: 'compact-cassette';
  readonly manufacturer: string;
  readonly commercialModel: string;
  readonly shortName: string;
  readonly displayName: string;
  readonly formulationCategory: CompactCassetteFormulationCategory;
  readonly formulationLabel: string;
  readonly generation: string;
  readonly productionPeriod: string;
  readonly tapeEqMicroseconds: 70 | 120 | null;
  readonly shellColor: string;
  readonly labelAccent: string;
  /** Perfil DSP base existente en TapeProfiles (cero duplicación de motores DSP). */
  readonly dspProfileId: TapeFormulationId;
  /**
   * Ajuste de sensibilidad/calibración aplicado sobre el perfil DSP base cuando el modelo
   * comercial difiere del perfil base (permite diferenciación audible real con paridad realtime/offline).
   */
  readonly dspCalibrationTrimDb: number;
  /**
   * Ajuste de trim de polarización (bias) aplicado sobre el perfil DSP base cuando el modelo
   * comercial requiere bias ligeramente diferente.
   */
  readonly dspBiasTrimOffset: number;
  readonly dspMappingStatus: ParameterCertainty;
  readonly dspMappingNote: string;
  readonly physicalSpecs: CompactCassettePhysicalSpecs;
  readonly magneticSpecs: CompactCassetteMagneticSpecs;
  readonly documentedConditions: string;
  readonly verificationStatus: ParameterCertainty;
  readonly sources: readonly CompactCassetteSourceRef[];
  readonly notes: string;
}

export interface RomHardwareCassetteContext {
  readonly machineId: InitialRomMachineId;
  readonly shortName: string;
  readonly nominalSpeedIps: number;
  readonly dualSpeedIps?: readonly number[];
  readonly trackCount: number;
  readonly fixedEqMicroseconds: 70 | 120;
  readonly fixedBiasCategory: 'type-ii';
  readonly hasTapeTypeSelector: boolean;
  readonly noiseReductionSummary: string;
  readonly recommendedLengthGuidance: string;
  readonly avoidsC120: boolean;
  readonly avoidsC90: boolean;
}

export interface RomDefaultCassetteSelection {
  readonly machineId: InitialRomMachineId;
  readonly manualRecommendationKind: ManualRecommendationKind;
  readonly primaryRecommendedProfileId: CompactCassetteProfileId;
  readonly primaryRecommendationSummary: string;
  readonly alternativeProfileIds: readonly CompactCassetteProfileId[];
  readonly alternativeRationale: Readonly<Record<string, string>>;
  readonly pendingEvidenceNote?: string;
  readonly lengthGuidance: string;
  readonly sources: readonly CompactCassetteSourceRef[];
}

export interface CassetteCompatibilityDimensions {
  readonly formulationMatch: CompactCassetteCompatibilityStatus;
  readonly eqMatch: CompactCassetteCompatibilityStatus;
  readonly biasMatch: CompactCassetteCompatibilityStatus;
  readonly speedAndGeometry: CompactCassetteCompatibilityStatus;
  readonly noiseReductionInteraction: CompactCassetteCompatibilityStatus;
  readonly saturationAndDistortion: CompactCassetteCompatibilityStatus;
  readonly noiseBehavior: CompactCassetteCompatibilityStatus;
  readonly mechanicalAndLength: CompactCassetteCompatibilityStatus;
}

export interface CassetteRomCompatibilityEvaluation {
  readonly profileId: CompactCassetteProfileId;
  readonly machineId: MachineId;
  readonly status: CompactCassetteCompatibilityStatus;
  readonly isSelectable: boolean;
  readonly isRomDefault: boolean;
  readonly isPrimaryRecommended: boolean;
  readonly dimensions: CassetteCompatibilityDimensions;
  readonly reasons: readonly string[];
  readonly limitations: readonly string[];
  readonly verificationStatus: ParameterCertainty;
  readonly sourceNote: string;
}

export interface MissingCassetteProfileSnapshot {
  readonly profileId: string;
  readonly preservedAtIso: string;
  readonly storedFormulationId: string;
  readonly storedBiasTrim?: number;
  readonly storedCalibrationTrimDb?: number;
  readonly storedEqMicroseconds?: number;
  readonly note: string;
}

export interface ResolvedCassetteProfileResult {
  readonly status: 'resolved' | 'missing';
  readonly requestedProfileId: string;
  readonly profile: CompactCassetteProfile | null;
  readonly missingSnapshot: MissingCassetteProfileSnapshot | null;
}

export interface CompactCassetteValidationResult {
  readonly valid: boolean;
  readonly errors: readonly string[];
  readonly warnings: readonly string[];
}

/**
 * IDs estrictamente excluidos de la biblioteca de Compact Cassette:
 * - Cartuchos propietarios de 1/2" (Akai MK20)
 * - Efectos de la familia Geloso (Etapa 7)
 */
const EXCLUDED_NON_COMPACT_CASSETTE_IDS = new Set<string>([
  'akai-mk20-oxide',
  'geloso-g257-tube-amp',
  'geloso-g257-tape',
]);

export const COMPACT_CASSETTE_CATEGORY_LABELS: Readonly<Record<string, string>> = Object.freeze({
  'type-i': 'Type I — Normal / Ferric (120 µs)',
  'type-ii': 'Type II — High Bias / CrO₂ / Ferricobalt (70 µs)',
  'type-iii': 'Type III — Ferrochrome (70 µs)',
  'type-iv': 'Type IV — Metal Particle (70 µs)',
});

export function getFormulationCategoryLabel(category: CompactCassetteFormulationCategory): string {
  return COMPACT_CASSETTE_CATEGORY_LABELS[category] ?? `Categoría personalizada (${category})`;
}

/**
 * Fuentes documentales centralizadas y trazables.
 */
const SOURCES = {
  tascam244Manual: {
    id: 'src-tascam-244-manual',
    title: 'TASCAM 244 Portastudio Owner’s Manual',
    publisherOrAuthor: 'TEAC / TASCAM',
    year: 1982,
    reliability: 'primary-manual',
    note: 'Calibrado fijo High Bias Type II (70 µs). Recomienda estándares equivalentes a TDK SA y Maxell UDXL-II en C-30/C-45/C-60; advierte evitar C-120.',
  },
  tascam246Manual: {
    id: 'src-tascam-246-manual',
    title: 'TASCAM 246 Portastudio Owner’s Manual',
    publisherOrAuthor: 'TEAC / TASCAM',
    year: 1985,
    reliability: 'primary-manual',
    note: 'Calibrado fijo Type II High Bias (70 µs). Recomienda TDK SA / SA-X y Maxell XL-II; preferir C-60, evitar C-120.',
  },
  teac144Manual: {
    id: 'src-teac-144-manual',
    title: 'TEAC Model 144 Portastudio Owner’s Manual',
    publisherOrAuthor: 'TEAC Corporation',
    year: 1979,
    reliability: 'primary-manual',
    note: 'Especifica formulación genérica CrO₂ / High Bias Type II (70 µs) y sugiere evitar duraciones largas (C-90/C-120; preferir C-46/C-60).',
  },
  fostex250Docs: {
    id: 'src-fostex-250-docs',
    title: 'Fostex 250 Multitracker Documentation & Owner’s Manual',
    publisherOrAuthor: 'Fostex Corporation',
    year: 1982,
    reliability: 'primary-manual',
    note: 'Cinta gamma-férrica High Bias Type II (70 µs); referencia TDK SA y Maxell XL-II / UDXL-II en C-60/C-90 (evitar C-120).',
  },
  fostexX15Manual: {
    id: 'src-fostex-x15-manual',
    title: 'Fostex X-15 Multitracker Owner’s & Service Manual',
    publisherOrAuthor: 'Fostex Corporation',
    year: 1983,
    reliability: 'service-manual',
    note: 'Sin selector de cinta; calibrado exclusivamente para IEC Type II CrO₂ (3180/70 µs). Recomienda TDK SA y Maxell XL-II (evitar C-120).',
  },
  yamahaMt44Manual: {
    id: 'src-yamaha-mt44-manual',
    title: 'Yamaha MT44 Multitrack Cassette Recorder Owner’s Manual',
    publisherOrAuthor: 'Yamaha Corporation',
    year: 1983,
    reliability: 'primary-manual',
    note: 'Diseñado exclusivamente para cinta CrO₂ / Type II (70 µs); advierte no usar C-120 (usar ≤ C-90).',
  },
  cutecEmm1983: {
    id: 'src-cutec-emm-1983',
    title: 'CUTEC MR402 Review — Electronics & Music Maker',
    publisherOrAuthor: 'Ian Gilby / E&MM',
    year: 1983,
    reliability: 'period-press',
    note: 'Junio 1983, p. 74: diseñado para cinta High Bias CrO₂ (70 µs), cita explícitamente TDK SA; evitar C-120.',
  },
  clarionPending: {
    id: 'src-clarion-pending',
    title: 'Clarion XD-5500 / XA-5500 — Manual de usuario (verificación pendiente)',
    publisherOrAuthor: 'Clarion Co., Ltd.',
    year: 1983,
    reliability: 'community-archive',
    note: 'Manual completo con mención explícita de marcas/modelos de cinta no disponible públicamente en línea; se conserva Type II (70 µs) como aproximación.',
  },
  iec60094: {
    id: 'src-iec-60094',
    title: 'IEC 60094 / Compact Cassette Magnetic Tape Standards',
    publisherOrAuthor: 'IEC',
    year: 1981,
    reliability: 'manufacturer-spec',
    note: 'Define constantes de tiempo 120 µs (Type I) y 70 µs (Types II, III y IV), ancho de cinta 3,81 mm y niveles de referencia (250 nWb/m IEC DIN).',
  },
  periodCatalogs: {
    id: 'src-period-catalogs',
    title: 'Catálogos históricos de fabricantes (TDK, Maxell, Sony, BASF, Fuji, Ampex, 3M, Denon)',
    publisherOrAuthor: 'Archivo técnico histórico 1975–1988',
    year: 1985,
    reliability: 'manufacturer-spec',
    note: 'Distinción de formulaciones, generaciones y períodos de fabricación; los valores físicos exactos sin hoja de datos confirmada se mantienen como PENDING.',
  },
} as const satisfies Record<string, CompactCassetteSourceRef>;

/**
 * Contexto físico y electrónico inmutable de las 8 ROMs para evaluar compatibilidad.
 * Espejo de solo lectura de los configs de Etapa 4 (NO altera ninguna ROM).
 */
export const ROM_CASSETTE_HARDWARE_CONTEXTS: Readonly<
  Record<InitialRomMachineId, RomHardwareCassetteContext>
> = Object.freeze({
  'teac-144': {
    machineId: 'teac-144',
    shortName: 'TEAC 144',
    nominalSpeedIps: 3.75,
    trackCount: 4,
    fixedEqMicroseconds: 70,
    fixedBiasCategory: 'type-ii',
    hasTapeTypeSelector: false,
    noiseReductionSummary: 'Dolby B fijo',
    recommendedLengthGuidance: 'C-46 o C-60 (preferible sobre C-90; evitar C-120)',
    avoidsC120: true,
    avoidsC90: true,
  },
  'tascam-244': {
    machineId: 'tascam-244',
    shortName: 'TASCAM 244',
    nominalSpeedIps: 3.75,
    trackCount: 4,
    fixedEqMicroseconds: 70,
    fixedBiasCategory: 'type-ii',
    hasTapeTypeSelector: false,
    noiseReductionSummary: 'dbx Type II conmutable (activo por defecto)',
    recommendedLengthGuidance: 'C-30, C-45 o C-60 (evitar C-120; C-90 con precaución mecánica)',
    avoidsC120: true,
    avoidsC90: false,
  },
  'tascam-246': {
    machineId: 'tascam-246',
    shortName: 'TASCAM 246',
    nominalSpeedIps: 3.75,
    dualSpeedIps: [1.875, 3.75],
    trackCount: 4,
    fixedEqMicroseconds: 70,
    fixedBiasCategory: 'type-ii',
    hasTapeTypeSelector: false,
    noiseReductionSummary: 'dbx Type II conmutable',
    recommendedLengthGuidance: 'C-60 recomendado (C-90 aceptado; evitar C-120)',
    avoidsC120: true,
    avoidsC90: false,
  },
  'fostex-250': {
    machineId: 'fostex-250',
    shortName: 'FOSTEX 250',
    nominalSpeedIps: 3.75,
    trackCount: 4,
    fixedEqMicroseconds: 70,
    fixedBiasCategory: 'type-ii',
    hasTapeTypeSelector: false,
    noiseReductionSummary: 'Dolby C Type II fijo (4 enc / 4 dec)',
    recommendedLengthGuidance: 'C-60 o C-90 (evitar C-120)',
    avoidsC120: true,
    avoidsC90: false,
  },
  'fostex-x15': {
    machineId: 'fostex-x15',
    shortName: 'FOSTEX X-15',
    nominalSpeedIps: 1.875,
    trackCount: 4,
    fixedEqMicroseconds: 70,
    fixedBiasCategory: 'type-ii',
    hasTapeTypeSelector: false,
    noiseReductionSummary: 'Dolby B (Sanyo LA2730) sin selector de cinta',
    recommendedLengthGuidance: 'C-60 o C-90 (evitar C-120)',
    avoidsC120: true,
    avoidsC90: false,
  },
  'yamaha-mt44': {
    machineId: 'yamaha-mt44',
    shortName: 'YAMAHA MT44',
    nominalSpeedIps: 1.875,
    trackCount: 4,
    fixedEqMicroseconds: 70,
    fixedBiasCategory: 'type-ii',
    hasTapeTypeSelector: false,
    noiseReductionSummary: 'Dolby B / C conmutable (NE652 / NE654)',
    recommendedLengthGuidance: 'C-60 o C-90 (≤ 90 min; evitar C-120)',
    avoidsC120: true,
    avoidsC90: false,
  },
  'clarion-5500': {
    machineId: 'clarion-5500',
    shortName: 'CLARION XD-5500 / XA-5500',
    nominalSpeedIps: 3.75,
    trackCount: 4,
    fixedEqMicroseconds: 70,
    fixedBiasCategory: 'type-ii',
    hasTapeTypeSelector: false,
    noiseReductionSummary: 'Dolby B NR conmutable',
    recommendedLengthGuidance: 'C-60 o C-90 (evitar C-120; manual pendiente de verificación)',
    avoidsC120: true,
    avoidsC90: false,
  },
  'cutec-mr402': {
    machineId: 'cutec-mr402',
    shortName: 'CUTEC MR402',
    nominalSpeedIps: 3.75,
    trackCount: 4,
    fixedEqMicroseconds: 70,
    fixedBiasCategory: 'type-ii',
    hasTapeTypeSelector: false,
    noiseReductionSummary: 'Sin reducción de ruido (sin Dolby ni dbx)',
    recommendedLengthGuidance: 'C-60 o C-90 (evitar C-120)',
    avoidsC120: true,
    avoidsC90: false,
  },
});

/**
 * Helper conciso para crear entradas de perfiles preservando estrictamente PENDING en datos sin fuente confirmada.
 */
function buildPhysicalSpecs(opts: {
  baseFilm?: string | null;
  c60Microns?: number | null;
  c90Microns?: number | null;
  shell?: string | null;
  recommendedLengths?: readonly string[];
  avoidedLengths?: readonly string[];
  filmNote?: string;
}): CompactCassettePhysicalSpecs {
  return {
    tapeWidthMm: param(3.81, 'VERIFIED', 'IEC 60094: ancho estándar Compact Cassette (3,81 mm / 0,150")'),
    baseFilmMaterial: opts.baseFilm
      ? param(opts.baseFilm, 'APPROXIMATION', opts.filmNote ?? 'Poliéster tensilizado estándar de la época')
      : param(null, 'PENDING', 'Material base exacto pendiente de hoja de datos del fabricante'),
    nominalThicknessMicronsC60:
      opts.c60Microns !== undefined && opts.c60Microns !== null
        ? param(opts.c60Microns, 'APPROXIMATION', 'Espesor total nominal C-60 (referencia de época)')
        : param(null, 'PENDING', 'Espesor exacto C-60 pendiente de documentación técnica'),
    nominalThicknessMicronsC90:
      opts.c90Microns !== undefined && opts.c90Microns !== null
        ? param(opts.c90Microns, 'APPROXIMATION', 'Espesor total nominal C-90 (referencia de época)')
        : param(null, 'PENDING', 'Espesor exacto C-90 pendiente de documentación técnica'),
    shellConstruction: opts.shell
      ? param(opts.shell, 'APPROXIMATION', 'Descripción histórica de carcasa del modelo')
      : param(null, 'PENDING', 'Detalles mecánicos exactos de carcasa pendientes de verificación'),
    recommendedLengths: opts.recommendedLengths ?? ['C-60', 'C-90'],
    avoidedLengths: opts.avoidedLengths ?? ['C-120'],
  };
}

function fromBaseTapeProfile(
  baseId: TapeFormulationId,
  overrides: {
    coercivityOersted?: CalibratedParam<number | null>;
    retentivityGauss?: CalibratedParam<number | null>;
    referenceFlux?: CalibratedParam<number | null>;
    sensitivityDeltaDb?: number;
    biasDelta?: number;
    molDeltaDb?: number;
    solDeltaDb?: number;
    hfContourDeltaDb?: number;
    noiseMultiplier?: number;
    thdMultiplier?: number;
    statusOverride?: ParameterCertainty;
    note?: string;
  } = {}
): CompactCassetteMagneticSpecs {
  const base = TAPE_PROFILES[baseId];
  const st = overrides.statusOverride ?? base.sensitivityDb.certainty;
  const noteSuffix = overrides.note ? ` · ${overrides.note}` : '';
  return {
    coercivityOersted:
      overrides.coercivityOersted ??
      param(null, 'PENDING', 'Coercitividad exacta (Oe) pendiente de ficha de laboratorio'),
    retentivityGauss:
      overrides.retentivityGauss ??
      param(null, 'PENDING', 'Retentividad exacta (G) pendiente de ficha de laboratorio'),
    sensitivityDb: param(
      Number((base.sensitivityDb.value + (overrides.sensitivityDeltaDb ?? 0)).toFixed(2)),
      st,
      `${base.sensitivityDb.source}${noteSuffix}`
    ),
    referenceFluxLevelNwbM:
      overrides.referenceFlux ??
      param(null, 'PENDING', 'Flujo magnético de referencia (nWb/m) pendiente de verificación documental'),
    optimalBiasNormalized: param(
      Number(Math.max(0.05, Math.min(0.95, base.optimalBias.value + (overrides.biasDelta ?? 0))).toFixed(3)),
      st,
      `${base.optimalBias.source}${noteSuffix}`
    ),
    mol315HzDb: param(
      Number((base.mol315HzOver0VuDb.value + (overrides.molDeltaDb ?? 0)).toFixed(2)),
      st,
      `${base.mol315HzOver0VuDb.source}${noteSuffix}`
    ),
    sol10kHzDb: param(
      Number((base.sol10kHzOver0VuDb.value + (overrides.solDeltaDb ?? 0)).toFixed(2)),
      st,
      `${base.sol10kHzOver0VuDb.source}${noteSuffix}`
    ),
    thdDriveCoeff: param(
      Number((base.thdDriveCoeff.value * (overrides.thdMultiplier ?? 1)).toFixed(3)),
      st,
      `${base.thdDriveCoeff.source}${noteSuffix}`
    ),
    noiseFloorInternal: param(
      Number((base.noiseFloorInternal.value * (overrides.noiseMultiplier ?? 1)).toFixed(6)),
      st,
      `${base.noiseFloorInternal.source}${noteSuffix}`
    ),
    modulationNoiseCoeff: param(
      Number((base.modulationNoiseCoeff.value * (overrides.noiseMultiplier ?? 1)).toFixed(5)),
      st,
      `${base.modulationNoiseCoeff.source}${noteSuffix}`
    ),
    hfContourDb: param(
      Number((base.hfContourDb.value + (overrides.hfContourDeltaDb ?? 0)).toFixed(2)),
      st,
      `${base.hfContourDb.source}${noteSuffix}`
    ),
    dropoutSusceptibility: base.dropoutSusceptibility,
    frictionCoeff: base.frictionCoeff,
  };
}

/**
 * Inventario inicial centralizado de Compact Cassette (20 modelos / generaciones).
 * No incluye cintas de carrete abierto, Akai MK20 ni efectos Geloso.
 */
const INITIAL_COMPACT_CASSETTE_PROFILES: readonly CompactCassetteProfile[] = [
  // ── TYPE II — HIGH BIAS / CrO2 / FERRICOBALT (70 µs) ───────────────────────
  {
    id: 'tdk-sa',
    profileVersion: 1,
    mediumType: 'compact-cassette',
    manufacturer: 'TDK',
    commercialModel: 'SA',
    shortName: 'TDK SA',
    displayName: 'TDK SA (Super Avilyn · Type II · 70 µs)',
    formulationCategory: 'type-ii',
    formulationLabel: 'Super Avilyn Cobalt-doped γ-Fe₂O₃ (Type II)',
    generation: '1979–1982 · 2ª gen clásica',
    productionPeriod: '1975–2011 (múltiples revisiones)',
    tapeEqMicroseconds: 70,
    shellColor: '#1f2328',
    labelAccent: '#d97724',
    dspProfileId: 'tdk-sa',
    dspCalibrationTrimDb: 0,
    dspBiasTrimOffset: 0,
    dspMappingStatus: 'APPROXIMATION',
    dspMappingNote: 'Perfil de referencia base de fábrica en TAPE_PROFILES["tdk-sa"].',
    physicalSpecs: buildPhysicalSpecs({
      baseFilm: 'Poliéster tensilizado TDK',
      c60Microns: 18,
      c90Microns: 12,
      shell: 'Carcasa de precisión con 5 tornillos (generación clásica 1979–1982)',
      recommendedLengths: ['C-46', 'C-60', 'C-90'],
    }),
    magneticSpecs: fromBaseTapeProfile('tdk-sa', {
      coercivityOersted: param(660, 'APPROXIMATION', 'Orden típico documentado de formulaciones Super Avilyn Type II'),
      retentivityGauss: param(null, 'PENDING', 'Valor exacto por lote/revisión pendiente de hoja técnica TDK'),
      referenceFlux: param(250, 'APPROXIMATION', 'Referencia IEC Type II estándar'),
    }),
    documentedConditions: 'Referencia principal en grabadores multipista de 4 pistas con calibración fija High Bias 70 µs.',
    verificationStatus: 'APPROXIMATION',
    sources: [SOURCES.tascam244Manual, SOURCES.tascam246Manual, SOURCES.cutecEmm1983, SOURCES.iec60094],
    notes: 'Modelo de referencia histórica transversal en manuales y prensa de época para Portastudios High Bias.',
  },
  {
    id: 'tdk-sa-x',
    profileVersion: 1,
    mediumType: 'compact-cassette',
    manufacturer: 'TDK',
    commercialModel: 'SA-X',
    shortName: 'TDK SA-X',
    displayName: 'TDK SA-X (Dual-Layer Super Avilyn · Type II · 70 µs)',
    formulationCategory: 'type-ii',
    formulationLabel: 'Doble capa Super Avilyn Cobalt-doped γ-Fe₂O₃ (Type II)',
    generation: '1980–1985 · 1ª–2ª gen doble capa',
    productionPeriod: '1979–2000s',
    tapeEqMicroseconds: 70,
    shellColor: '#191b1f',
    labelAccent: '#e08e2b',
    dspProfileId: 'maxell-udxl-ii',
    dspCalibrationTrimDb: 0.6,
    dspBiasTrimOffset: 0.04,
    dspMappingStatus: 'APPROXIMATION',
    dspMappingNote: 'Modelado sobre base High Bias de mayor headroom (`maxell-udxl-ii`) con trims de sensibilidad (+0,6 dB) y bias (+0,04) para reflejar doble capa SA-X.',
    physicalSpecs: buildPhysicalSpecs({
      baseFilm: 'Poliéster tensilizado TDK (doble capa magnética)',
      c60Microns: 18,
      c90Microns: 12,
      shell: 'Carcasa de alta rigidez antirresonante',
      recommendedLengths: ['C-46', 'C-60', 'C-90'],
    }),
    magneticSpecs: fromBaseTapeProfile('maxell-udxl-ii', {
      coercivityOersted: param(null, 'PENDING', 'Coercitividad exacta SA-X pendiente de hoja de datos de la revisión 1982'),
      sensitivityDeltaDb: 0.6,
      biasDelta: 0.04,
      molDeltaDb: 0.5,
      solDeltaDb: 0.7,
      hfContourDeltaDb: 0.4,
      noiseMultiplier: 0.94,
      note: 'Ajuste aproximado doble capa TDK SA-X',
    }),
    documentedConditions: 'Citada junto a TDK SA en documentación TASCAM 246 para mayor margen de agudos.',
    verificationStatus: 'APPROXIMATION',
    sources: [SOURCES.tascam246Manual, SOURCES.periodCatalogs, SOURCES.iec60094],
    notes: 'Revisión diferenciada de TDK SA con doble capa magnética; no se fusiona con el perfil TDK SA.',
  },
  {
    id: 'maxell-udxl-ii',
    profileVersion: 1,
    mediumType: 'compact-cassette',
    manufacturer: 'Maxell',
    commercialModel: 'UDXL-II',
    shortName: 'Maxell UDXL-II',
    displayName: 'Maxell UDXL-II (Epitaxial · Type II · 70 µs)',
    formulationCategory: 'type-ii',
    formulationLabel: 'Epitaxial Cobalt-modified γ-Fe₂O₃ (Type II)',
    generation: '1976–1980 · 1ª gen Epitaxial',
    productionPeriod: '1976–1980',
    tapeEqMicroseconds: 70,
    shellColor: '#25262b',
    labelAccent: '#c4a459',
    dspProfileId: 'maxell-udxl-ii',
    dspCalibrationTrimDb: 0,
    dspBiasTrimOffset: 0,
    dspMappingStatus: 'APPROXIMATION',
    dspMappingNote: 'Perfil base existente en TAPE_PROFILES["maxell-udxl-ii"].',
    physicalSpecs: buildPhysicalSpecs({
      baseFilm: 'Poliéster tensilizado Maxell',
      c60Microns: 18,
      c90Microns: 12,
      shell: 'Carcasa clásica Maxell negra con guías de baja fricción',
      recommendedLengths: ['C-46', 'C-60', 'C-90'],
    }),
    magneticSpecs: fromBaseTapeProfile('maxell-udxl-ii', {
      coercivityOersted: param(null, 'PENDING', 'Coercitividad exacta UDXL-II pendiente de ficha técnica Maxell'),
    }),
    documentedConditions: 'Referencia histórica citada en el manual de TASCAM 244 y documentación de TEAC 144.',
    verificationStatus: 'APPROXIMATION',
    sources: [SOURCES.tascam244Manual, SOURCES.teac144Manual, SOURCES.periodCatalogs],
    notes: 'Generación previa a XL-II; conservada separadamente por diferencias de formulación y período.',
  },
  {
    id: 'maxell-xl-ii',
    profileVersion: 1,
    mediumType: 'compact-cassette',
    manufacturer: 'Maxell',
    commercialModel: 'XL-II',
    shortName: 'Maxell XL-II',
    displayName: 'Maxell XL-II (Epitaxial · Type II · 70 µs)',
    formulationCategory: 'type-ii',
    formulationLabel: 'Epitaxial Type II (revisión sucesora de UDXL-II)',
    generation: '1980–1985 · 1ª revisión XL-II',
    productionPeriod: '1980–2000s',
    tapeEqMicroseconds: 70,
    shellColor: '#23252a',
    labelAccent: '#d6b25e',
    dspProfileId: 'maxell-xlii',
    dspCalibrationTrimDb: 0,
    dspBiasTrimOffset: 0,
    dspMappingStatus: 'PENDING',
    dspMappingNote: 'Enlazado a TAPE_PROFILES["maxell-xlii"] (actualmente marcado PENDING en espera de caracterización de banco).',
    physicalSpecs: buildPhysicalSpecs({
      baseFilm: 'Poliéster tensilizado Maxell',
      c60Microns: 18,
      c90Microns: 12,
      shell: 'Carcasa Maxell XL-II revisión años 80',
      recommendedLengths: ['C-46', 'C-60', 'C-90'],
    }),
    magneticSpecs: fromBaseTapeProfile('maxell-xlii', {
      statusOverride: 'PENDING',
      note: 'Caracterización física/magnética detallada pendiente',
    }),
    documentedConditions: 'Citada en manuales de TASCAM 246, Fostex 250 y Fostex X-15.',
    verificationStatus: 'PENDING',
    sources: [SOURCES.tascam246Manual, SOURCES.fostex250Docs, SOURCES.fostexX15Manual, SOURCES.periodCatalogs],
    notes: 'Identificada separadamente de UDXL-II y XL-IIS; su caracterización de banco permanece PENDING.',
  },
  {
    id: 'maxell-xl-iis',
    profileVersion: 1,
    mediumType: 'compact-cassette',
    manufacturer: 'Maxell',
    commercialModel: 'XL-IIS',
    shortName: 'Maxell XL-IIS',
    displayName: 'Maxell XL-IIS (High-Density Epitaxial · Type II · 70 µs)',
    formulationCategory: 'type-ii',
    formulationLabel: 'Epitaxial de alta densidad (Type II)',
    generation: '1982–1986 · revisión dorada',
    productionPeriod: '1980–1990s',
    tapeEqMicroseconds: 70,
    shellColor: '#2b241c',
    labelAccent: '#e2bf63',
    dspProfileId: 'maxell-udxl-ii',
    dspCalibrationTrimDb: 0.7,
    dspBiasTrimOffset: 0.05,
    dspMappingStatus: 'APPROXIMATION',
    dspMappingNote: 'Modelado sobre base `maxell-udxl-ii` con trims de sensibilidad (+0,7 dB) y bias (+0,05).',
    physicalSpecs: buildPhysicalSpecs({
      baseFilm: 'Poliéster tensilizado Maxell de baja rugosidad',
      c60Microns: null,
      c90Microns: null,
      shell: 'Carcasa de alta estabilidad mecánica (fase-estable)',
      recommendedLengths: ['C-60', 'C-90'],
    }),
    magneticSpecs: fromBaseTapeProfile('maxell-udxl-ii', {
      sensitivityDeltaDb: 0.7,
      biasDelta: 0.05,
      molDeltaDb: 0.6,
      solDeltaDb: 0.6,
      hfContourDeltaDb: 0.35,
      noiseMultiplier: 0.92,
      note: 'Aproximación Epitaxial alta densidad XL-IIS',
    }),
    documentedConditions: 'Alternativa de gama alta en la biblioteca ampliada C.A.S.E. para equipos High Bias 70 µs.',
    verificationStatus: 'APPROXIMATION',
    sources: [SOURCES.periodCatalogs, SOURCES.iec60094],
    notes: 'Requiere bias ligeramente superior al nominal TDK SA; puede sonar levemente más brillante en equipos sin ajuste fino de bias.',
  },
  {
    id: 'ampex-grand-master-ii',
    profileVersion: 1,
    mediumType: 'compact-cassette',
    manufacturer: 'Ampex',
    commercialModel: 'Grand Master II',
    shortName: 'Ampex GM II',
    displayName: 'Ampex Grand Master II (High Bias · Type II · 70 µs)',
    formulationCategory: 'type-ii',
    formulationLabel: 'High-energy ferricobalt / Type II (estudio)',
    generation: '1978–1983',
    productionPeriod: '1978–1983',
    tapeEqMicroseconds: 70,
    shellColor: '#2c2520',
    labelAccent: '#d65f31',
    dspProfileId: 'ampex-grand-master-ii',
    dspCalibrationTrimDb: 0,
    dspBiasTrimOffset: 0,
    dspMappingStatus: 'APPROXIMATION',
    dspMappingNote: 'Perfil base existente en TAPE_PROFILES["ampex-grand-master-ii"].',
    physicalSpecs: buildPhysicalSpecs({
      baseFilm: 'Poliéster tensilizado Ampex',
      c60Microns: null,
      c90Microns: null,
      shell: 'Carcasa clásica de estudio Ampex',
      recommendedLengths: ['C-60', 'C-90'],
    }),
    magneticSpecs: fromBaseTapeProfile('ampex-grand-master-ii'),
    documentedConditions: 'Alternativa histórica de estudio High Bias 70 µs con respuesta cálida en medios-graves.',
    verificationStatus: 'APPROXIMATION',
    sources: [SOURCES.periodCatalogs, SOURCES.iec60094],
    notes: 'Incluida como alternativa curada en TEAC 144 y CUTEC MR402 (coherente con CutecMr402Config).',
  },
  {
    id: 'scotch-master-ii',
    profileVersion: 1,
    mediumType: 'compact-cassette',
    manufacturer: '3M / Scotch',
    commercialModel: 'Master II',
    shortName: 'Scotch Master II',
    displayName: '3M / Scotch Master II (High Bias · Type II · 70 µs)',
    formulationCategory: 'type-ii',
    formulationLabel: 'High Bias Ferricobalt (Type II)',
    generation: '1977–1982',
    productionPeriod: '1977–1983',
    tapeEqMicroseconds: 70,
    shellColor: '#1d222a',
    labelAccent: '#4b86b4',
    dspProfileId: 'scotch-master-ii',
    dspCalibrationTrimDb: 0,
    dspBiasTrimOffset: 0,
    dspMappingStatus: 'APPROXIMATION',
    dspMappingNote: 'Perfil base existente en TAPE_PROFILES["scotch-master-ii"].',
    physicalSpecs: buildPhysicalSpecs({
      baseFilm: 'Poliéster 3M',
      c60Microns: null,
      c90Microns: null,
      shell: 'Carcasa Scotch serie Master',
      recommendedLengths: ['C-60', 'C-90'],
    }),
    magneticSpecs: fromBaseTapeProfile('scotch-master-ii'),
    documentedConditions: 'Alternativa histórica High Bias 70 µs de ataque definido en medios-agudos.',
    verificationStatus: 'APPROXIMATION',
    sources: [SOURCES.periodCatalogs, SOURCES.iec60094],
    notes: 'Conservada como perfil independiente frente a Ampex y TDK.',
  },
  {
    id: 'basf-chrome-super-ii',
    profileVersion: 1,
    mediumType: 'compact-cassette',
    manufacturer: 'BASF',
    commercialModel: 'Chrome Super II',
    shortName: 'BASF CS-II',
    displayName: 'BASF Chrome Super II (Pure CrO₂ · Type II · 70 µs)',
    formulationCategory: 'type-ii',
    formulationLabel: 'Dióxido de cromo puro (True CrO₂ · Type II)',
    generation: '1980–1985',
    productionPeriod: '1979–1995',
    tapeEqMicroseconds: 70,
    shellColor: '#1b1d20',
    labelAccent: '#8e9aa8',
    dspProfileId: 'tdk-sa',
    dspCalibrationTrimDb: -0.9,
    dspBiasTrimOffset: -0.05,
    dspMappingStatus: 'APPROXIMATION',
    dspMappingNote: 'Modelado sobre `tdk-sa` con trim de sensibilidad (-0,9 dB) y bias (-0,05) reflejando menor sensibilidad relativa del CrO₂ puro frente a ferricobalt japonés.',
    physicalSpecs: buildPhysicalSpecs({
      baseFilm: 'Poliéster tensilizado BASF',
      c60Microns: 18,
      c90Microns: 12,
      shell: 'Carcasa BASF con mecanismo SM (Special Mechanics)',
      recommendedLengths: ['C-60', 'C-90'],
    }),
    magneticSpecs: fromBaseTapeProfile('tdk-sa', {
      sensitivityDeltaDb: -0.9,
      biasDelta: -0.05,
      molDeltaDb: -0.7,
      solDeltaDb: 0.4,
      noiseMultiplier: 0.88,
      note: 'Aproximación CrO₂ puro europeo vs ferricobalt japonés',
    }),
    documentedConditions: 'CrO₂ puro de bajo ruido propio; sensibilidad levemente inferior a TDK SA en decks calibrados a ferricobalt.',
    verificationStatus: 'APPROXIMATION',
    sources: [SOURCES.periodCatalogs, SOURCES.iec60094],
    notes: 'Requiere atención al nivel de entrada en grabadores con NR (dbx/Dolby) por diferencia de sensibilidad respecto a TDK SA.',
  },
  {
    id: 'fuji-fr-ii',
    profileVersion: 1,
    mediumType: 'compact-cassette',
    manufacturer: 'Fuji',
    commercialModel: 'FR-II',
    shortName: 'Fuji FR-II',
    displayName: 'Fuji FR-II (Beridox · Type II · 70 µs)',
    formulationCategory: 'type-ii',
    formulationLabel: 'Beridox High Bias (Type II)',
    generation: '1982–1986',
    productionPeriod: '1982–1992',
    tapeEqMicroseconds: 70,
    shellColor: '#1e2421',
    labelAccent: '#5ea07b',
    dspProfileId: 'maxell-udxl-ii',
    dspCalibrationTrimDb: -0.2,
    dspBiasTrimOffset: -0.01,
    dspMappingStatus: 'APPROXIMATION',
    dspMappingNote: 'Modelado sobre `maxell-udxl-ii` con trim de sensibilidad (-0,2 dB) y bias (-0,01).',
    physicalSpecs: buildPhysicalSpecs({
      baseFilm: 'Poliéster tensilizado Fuji',
      c60Microns: null,
      c90Microns: null,
      shell: 'Carcasa Fuji de precisión con ventana estrecha',
      recommendedLengths: ['C-46', 'C-60', 'C-90'],
    }),
    magneticSpecs: fromBaseTapeProfile('maxell-udxl-ii', {
      sensitivityDeltaDb: -0.2,
      biasDelta: -0.01,
      molDeltaDb: -0.2,
      solDeltaDb: -0.1,
      note: 'Aproximación histórica Beridox Type II',
    }),
    documentedConditions: 'Alternativa japonesa High Bias 70 µs compatible con equipos calibrados para TDK SA / Maxell XL-II.',
    verificationStatus: 'APPROXIMATION',
    sources: [SOURCES.periodCatalogs, SOURCES.iec60094],
    notes: 'Incluida en la biblioteca ampliada C.A.S.E. y como alternativa secundaria documentada para Yamaha MT44.',
  },
  {
    id: 'denon-hd6',
    profileVersion: 1,
    mediumType: 'compact-cassette',
    manufacturer: 'Denon',
    commercialModel: 'HD6',
    shortName: 'Denon HD6',
    displayName: 'Denon HD6 (High Density · Type II · 70 µs)',
    formulationCategory: 'type-ii',
    formulationLabel: 'High Density Ferricobalt (Type II)',
    generation: '1984–1988',
    productionPeriod: '1984–1992',
    tapeEqMicroseconds: 70,
    shellColor: '#232026',
    labelAccent: '#9477b0',
    dspProfileId: 'tdk-sa',
    dspCalibrationTrimDb: 0,
    dspBiasTrimOffset: 0,
    dspMappingStatus: 'PENDING',
    dspMappingNote: 'Pendiente de caracterización de banco; enlazado temporalmente a `tdk-sa`.',
    physicalSpecs: buildPhysicalSpecs({
      baseFilm: null,
      c60Microns: null,
      c90Microns: null,
      shell: null,
      recommendedLengths: ['C-60', 'C-90'],
    }),
    magneticSpecs: fromBaseTapeProfile('tdk-sa', {
      statusOverride: 'PENDING',
      note: 'Datos magnéticos exactos de Denon HD6 pendientes de verificación',
    }),
    documentedConditions: 'Cinta High Bias Type II de mediados de los años 80 pendiente de medición y hoja de datos.',
    verificationStatus: 'PENDING',
    sources: [SOURCES.periodCatalogs],
    notes: 'Ejemplo real de perfil registrado en biblioteca ampliada con estado PENDING_VERIFICATION hasta completar mediciones.',
  },

  // ── TYPE I — NORMAL BIAS / FERRIC (120 µs) ─────────────────────────────────
  {
    id: 'tdk-d',
    profileVersion: 1,
    mediumType: 'compact-cassette',
    manufacturer: 'TDK',
    commercialModel: 'D',
    shortName: 'TDK D',
    displayName: 'TDK D (Dynamic Ferric · Type I · 120 µs)',
    formulationCategory: 'type-i',
    formulationLabel: 'Óxido férrico dinámico γ-Fe₂O₃ (Type I)',
    generation: '1979–1984',
    productionPeriod: '1973–2011',
    tapeEqMicroseconds: 120,
    shellColor: '#242529',
    labelAccent: '#cf4c38',
    dspProfileId: 'tdk-d',
    dspCalibrationTrimDb: 0,
    dspBiasTrimOffset: 0,
    dspMappingStatus: 'APPROXIMATION',
    dspMappingNote: 'Perfil base existente en TAPE_PROFILES["tdk-d"].',
    physicalSpecs: buildPhysicalSpecs({
      baseFilm: 'Poliéster tensilizado TDK',
      c60Microns: 18,
      c90Microns: 12,
      shell: 'Carcasa clásica TDK 5 tornillos',
      recommendedLengths: ['C-46', 'C-60', 'C-90'],
    }),
    magneticSpecs: fromBaseTapeProfile('tdk-d'),
    documentedConditions: 'Cinta Normal Bias (120 µs). Funciona físicamente en Portastudios High Bias fijos, pero con desajuste EQ/bias documentado.',
    verificationStatus: 'APPROXIMATION',
    sources: [SOURCES.periodCatalogs, SOURCES.iec60094],
    notes: 'No recomendada por manuales de Portastudios fijos Type II; disponible con advertencia de limitaciones.',
  },
  {
    id: 'tdk-ad',
    profileVersion: 1,
    mediumType: 'compact-cassette',
    manufacturer: 'TDK',
    commercialModel: 'AD',
    shortName: 'TDK AD',
    displayName: 'TDK AD (Acoustic Dynamic · Type I · 120 µs)',
    formulationCategory: 'type-i',
    formulationLabel: 'Óxido férrico lineal de alta salida γ-Fe₂O₃ (Type I)',
    generation: '1977–1983',
    productionPeriod: '1977–1993',
    tapeEqMicroseconds: 120,
    shellColor: '#202226',
    labelAccent: '#d95f4a',
    dspProfileId: 'maxell-ul-ur',
    dspCalibrationTrimDb: 0.4,
    dspBiasTrimOffset: 0.02,
    dspMappingStatus: 'APPROXIMATION',
    dspMappingNote: 'Modelado sobre base férrica de mayor MOL (`maxell-ul-ur`) con trims (+0,4 dB, +0,02 bias).',
    physicalSpecs: buildPhysicalSpecs({
      baseFilm: 'Poliéster tensilizado TDK',
      c60Microns: 18,
      c90Microns: 12,
      shell: 'Carcasa de alta precisión serie AD',
      recommendedLengths: ['C-46', 'C-60', 'C-90'],
    }),
    magneticSpecs: fromBaseTapeProfile('maxell-ul-ur', {
      sensitivityDeltaDb: 0.4,
      biasDelta: 0.02,
      molDeltaDb: 0.6,
      solDeltaDb: 0.4,
      noiseMultiplier: 0.94,
      note: 'Aproximación histórica TDK AD (férrica superior)',
    }),
    documentedConditions: 'Type I de gama alta (120 µs). Presenta limitaciones de bias y EQ en Portastudios calibrados fijos a 70 µs.',
    verificationStatus: 'APPROXIMATION',
    sources: [SOURCES.periodCatalogs, SOURCES.iec60094],
    notes: 'Mantiene mayor headroom que TDK D pero sigue siendo incompatible con calibración óptima High Bias 70 µs.',
  },
  {
    id: 'maxell-ul-ur',
    profileVersion: 1,
    mediumType: 'compact-cassette',
    manufacturer: 'Maxell',
    commercialModel: 'UL / UR',
    shortName: 'Maxell UL/UR',
    displayName: 'Maxell UL / UR (Normal Ferric · Type I · 120 µs)',
    formulationCategory: 'type-i',
    formulationLabel: 'Óxido férrico normal (Type I)',
    generation: '1978–1985',
    productionPeriod: '1976–actualidad (revisiones posteriores)',
    tapeEqMicroseconds: 120,
    shellColor: '#222629',
    labelAccent: '#d6a43e',
    dspProfileId: 'maxell-ul-ur',
    dspCalibrationTrimDb: 0,
    dspBiasTrimOffset: 0,
    dspMappingStatus: 'APPROXIMATION',
    dspMappingNote: 'Perfil base existente en TAPE_PROFILES["maxell-ul-ur"].',
    physicalSpecs: buildPhysicalSpecs({
      baseFilm: 'Poliéster Maxell',
      c60Microns: 18,
      c90Microns: 12,
      shell: 'Carcasa Maxell estándar',
      recommendedLengths: ['C-60', 'C-90'],
    }),
    magneticSpecs: fromBaseTapeProfile('maxell-ul-ur'),
    documentedConditions: 'Cinta Normal Bias 120 µs utilizable únicamente con limitaciones en decks High Bias 70 µs.',
    verificationStatus: 'APPROXIMATION',
    sources: [SOURCES.periodCatalogs, SOURCES.iec60094],
    notes: 'No sustituye a Type II en grabaciones multipista críticas.',
  },
  {
    id: 'sony-chf',
    profileVersion: 1,
    mediumType: 'compact-cassette',
    manufacturer: 'Sony',
    commercialModel: 'CHF',
    shortName: 'Sony CHF',
    displayName: 'Sony CHF (Ferric Normal · Type I · 120 µs)',
    formulationCategory: 'type-i',
    formulationLabel: 'Óxido férrico básico γ-Fe₂O₃ (Type I)',
    generation: '1978–1983',
    productionPeriod: '1977–1984',
    tapeEqMicroseconds: 120,
    shellColor: '#2d2926',
    labelAccent: '#b87f47',
    dspProfileId: 'sony-chf',
    dspCalibrationTrimDb: 0,
    dspBiasTrimOffset: 0,
    dspMappingStatus: 'APPROXIMATION',
    dspMappingNote: 'Perfil base existente en TAPE_PROFILES["sony-chf"].',
    physicalSpecs: buildPhysicalSpecs({
      baseFilm: 'Poliéster estándar Sony',
      c60Microns: null,
      c90Microns: null,
      shell: 'Carcasa Sony económica',
      recommendedLengths: ['C-60', 'C-90'],
    }),
    magneticSpecs: fromBaseTapeProfile('sony-chf'),
    documentedConditions: 'Cinta férrica básica 120 µs; mayor soplido, menor headroom y compresión HF temprana en decks 70 µs.',
    verificationStatus: 'APPROXIMATION',
    sources: [SOURCES.periodCatalogs, SOURCES.iec60094],
    notes: 'Útil como textura lo-fi con limitaciones explícitas.',
  },
  {
    id: 'sony-hf-s',
    profileVersion: 1,
    mediumType: 'compact-cassette',
    manufacturer: 'Sony',
    commercialModel: 'HF-S',
    shortName: 'Sony HF-S',
    displayName: 'Sony HF-S (Crystal Gamma Ferric · Type I · 120 µs)',
    formulationCategory: 'type-i',
    formulationLabel: 'Óxido férrico de grano fino Crystal Gamma (Type I)',
    generation: '1984–1987',
    productionPeriod: '1984–1992',
    tapeEqMicroseconds: 120,
    shellColor: '#2a2224',
    labelAccent: '#cc6056',
    dspProfileId: 'tdk-d',
    dspCalibrationTrimDb: 0.3,
    dspBiasTrimOffset: 0.015,
    dspMappingStatus: 'APPROXIMATION',
    dspMappingNote: 'Modelado sobre `tdk-d` con trims (+0,3 dB sensibilidad, +0,015 bias).',
    physicalSpecs: buildPhysicalSpecs({
      baseFilm: 'Poliéster tensilizado Sony',
      c60Microns: null,
      c90Microns: null,
      shell: 'Carcasa Sony HF-S',
      recommendedLengths: ['C-60', 'C-90'],
    }),
    magneticSpecs: fromBaseTapeProfile('tdk-d', {
      sensitivityDeltaDb: 0.3,
      biasDelta: 0.015,
      molDeltaDb: 0.4,
      noiseMultiplier: 0.95,
      note: 'Aproximación histórica Sony HF-S',
    }),
    documentedConditions: 'Férrica mejorada 120 µs; sujeta a desajuste EQ/bias en Portastudios 70 µs fijos.',
    verificationStatus: 'APPROXIMATION',
    sources: [SOURCES.periodCatalogs, SOURCES.iec60094],
    notes: 'Separada de Sony CHF por pertenecer a distinta generación y formulación.',
  },

  // ── TYPE III — FERROCHROME (70 µs) ─────────────────────────────────────────
  {
    id: 'sony-fecr',
    profileVersion: 1,
    mediumType: 'compact-cassette',
    manufacturer: 'Sony',
    commercialModel: 'FeCr',
    shortName: 'Sony FeCr',
    displayName: 'Sony FeCr (Ferrichrome · Type III · 70 µs)',
    formulationCategory: 'type-iii',
    formulationLabel: 'Bicapa férrica + cromo (Ferrichrome · Type III)',
    generation: '1974–1982',
    productionPeriod: '1973–1983',
    tapeEqMicroseconds: 70,
    shellColor: '#292421',
    labelAccent: '#d98c3f',
    dspProfileId: 'sony-fecr',
    dspCalibrationTrimDb: 0,
    dspBiasTrimOffset: 0,
    dspMappingStatus: 'APPROXIMATION',
    dspMappingNote: 'Perfil base existente en TAPE_PROFILES["sony-fecr"].',
    physicalSpecs: buildPhysicalSpecs({
      baseFilm: 'Poliéster bicapa (base γ-Fe₂O₃ + capa CrO₂)',
      c60Microns: null,
      c90Microns: null,
      shell: 'Carcasa Sony FeCr de época',
      recommendedLengths: ['C-46', 'C-60'],
    }),
    magneticSpecs: fromBaseTapeProfile('sony-fecr'),
    documentedConditions: 'Ninguno de los 8 Portastudios incluidos certifica explícitamente compatibilidad de bias/NR para cintas bicapa Type III.',
    verificationStatus: 'PENDING',
    sources: [SOURCES.periodCatalogs, SOURCES.iec60094],
    notes: 'Conservada en la biblioteca ampliada C.A.S.E. con estado PENDING_VERIFICATION en los 8 Portastudios hasta evidencia documental o medición física.',
  },
  {
    id: 'basf-ferrochrom',
    profileVersion: 1,
    mediumType: 'compact-cassette',
    manufacturer: 'BASF',
    commercialModel: 'Ferrochrom',
    shortName: 'BASF FeCr',
    displayName: 'BASF Ferrochrom (Dual-Layer · Type III · 70 µs)',
    formulationCategory: 'type-iii',
    formulationLabel: 'Bicapa férrica + dióxido de cromo (Type III)',
    generation: '1976–1981',
    productionPeriod: '1975–1982',
    tapeEqMicroseconds: 70,
    shellColor: '#24211f',
    labelAccent: '#b86c3d',
    dspProfileId: 'sony-fecr',
    dspCalibrationTrimDb: -0.3,
    dspBiasTrimOffset: -0.02,
    dspMappingStatus: 'PENDING',
    dspMappingNote: 'Enlazada a base `sony-fecr` con estado PENDING hasta medición de banco.',
    physicalSpecs: buildPhysicalSpecs({
      baseFilm: null,
      c60Microns: null,
      c90Microns: null,
      shell: 'Carcasa BASF SM',
      recommendedLengths: ['C-60'],
    }),
    magneticSpecs: fromBaseTapeProfile('sony-fecr', {
      statusOverride: 'PENDING',
      sensitivityDeltaDb: -0.3,
      biasDelta: -0.02,
      note: 'Datos de banco pendientes para BASF Ferrochrom',
    }),
    documentedConditions: 'Variante europea de Type III Ferrochrome; compatibilidad con los 8 Portastudios pendiente de verificación.',
    verificationStatus: 'PENDING',
    sources: [SOURCES.periodCatalogs, SOURCES.iec60094],
    notes: 'No declarada compatible hasta contar con evidencia técnica suficiente.',
  },

  // ── TYPE IV — METAL PARTICLE (70 µs) ───────────────────────────────────────
  {
    id: 'tdk-ma',
    profileVersion: 1,
    mediumType: 'compact-cassette',
    manufacturer: 'TDK',
    commercialModel: 'MA',
    shortName: 'TDK MA',
    displayName: 'TDK MA (Finavinx Metal · Type IV · 70 µs)',
    formulationCategory: 'type-iv',
    formulationLabel: 'Partícula metálica pura Finavinx (Type IV)',
    generation: '1979–1985',
    productionPeriod: '1979–2000s',
    tapeEqMicroseconds: 70,
    shellColor: '#1a1d22',
    labelAccent: '#9da7b5',
    dspProfileId: 'tdk-ma',
    dspCalibrationTrimDb: 0,
    dspBiasTrimOffset: 0,
    dspMappingStatus: 'APPROXIMATION',
    dspMappingNote: 'Perfil base existente en TAPE_PROFILES["tdk-ma"].',
    physicalSpecs: buildPhysicalSpecs({
      baseFilm: 'Poliéster tensilizado TDK',
      c60Microns: 18,
      c90Microns: 12,
      shell: 'Carcasa de alta precisión con muescas IEC Type IV',
      recommendedLengths: ['C-46', 'C-60', 'C-90'],
    }),
    magneticSpecs: fromBaseTapeProfile('tdk-ma', {
      coercivityOersted: param(1400, 'APPROXIMATION', 'Orden típico de partícula metálica Type IV (>> CrO₂ ~650 Oe)'),
    }),
    documentedConditions: 'Requiere oscilador de bias y cabezal de borrado de alta energía Metal (Type IV).',
    verificationStatus: 'APPROXIMATION',
    sources: [SOURCES.periodCatalogs, SOURCES.iec60094, SOURCES.fostex250Docs],
    notes: 'INCOMPATIBLE con los 8 Portastudios de bias fijo Type II: sub-polarización severa y borrado incompleto.',
  },
  {
    id: 'tdk-ma-r',
    profileVersion: 1,
    mediumType: 'compact-cassette',
    manufacturer: 'TDK',
    commercialModel: 'MA-R',
    shortName: 'TDK MA-R',
    displayName: 'TDK MA-R (Reference Metal Frame · Type IV · 70 µs)',
    formulationCategory: 'type-iv',
    formulationLabel: 'Partícula metálica pura Finavinx (chasis aluminio fundido · Type IV)',
    generation: '1979–1984',
    productionPeriod: '1979–1985',
    tapeEqMicroseconds: 70,
    shellColor: '#252930',
    labelAccent: '#c4cdd9',
    dspProfileId: 'tdk-ma',
    dspCalibrationTrimDb: 0.2,
    dspBiasTrimOffset: 0.02,
    dspMappingStatus: 'APPROXIMATION',
    dspMappingNote: 'Enlazada a base `tdk-ma` con chasis de referencia y trims aproximados.',
    physicalSpecs: buildPhysicalSpecs({
      baseFilm: 'Poliéster tensilizado TDK',
      c60Microns: 18,
      c90Microns: 12,
      shell: 'Marco metálico die-cast de aluminio con tapas transparentes',
      recommendedLengths: ['C-46', 'C-60', 'C-90'],
    }),
    magneticSpecs: fromBaseTapeProfile('tdk-ma', {
      coercivityOersted: param(1400, 'APPROXIMATION', 'Orden típico Metal Type IV'),
      sensitivityDeltaDb: 0.2,
      biasDelta: 0.02,
    }),
    documentedConditions: 'Exige deck Metal Type IV dedicado; no compatible con los 8 Portastudios fijos Type II.',
    verificationStatus: 'APPROXIMATION',
    sources: [SOURCES.periodCatalogs, SOURCES.iec60094],
    notes: 'Presente en biblioteca global para trazabilidad histórica y futuras máquinas/decks Metal.',
  },
  {
    id: 'maxell-mx',
    profileVersion: 1,
    mediumType: 'compact-cassette',
    manufacturer: 'Maxell',
    commercialModel: 'MX',
    shortName: 'Maxell MX',
    displayName: 'Maxell MX (Metaxial · Type IV · 70 µs)',
    formulationCategory: 'type-iv',
    formulationLabel: 'Partícula metálica estabilizada Metaxial (Type IV)',
    generation: '1980–1985',
    productionPeriod: '1979–1994',
    tapeEqMicroseconds: 70,
    shellColor: '#1d2026',
    labelAccent: '#b3bac4',
    dspProfileId: 'tdk-ma',
    dspCalibrationTrimDb: 0.1,
    dspBiasTrimOffset: 0.01,
    dspMappingStatus: 'APPROXIMATION',
    dspMappingNote: 'Enlazada a base `tdk-ma` con trims aproximados.',
    physicalSpecs: buildPhysicalSpecs({
      baseFilm: 'Poliéster tensilizado Maxell',
      c60Microns: null,
      c90Microns: null,
      shell: 'Carcasa de precisión serie Metal',
      recommendedLengths: ['C-60', 'C-90'],
    }),
    magneticSpecs: fromBaseTapeProfile('tdk-ma', {
      coercivityOersted: param(1450, 'APPROXIMATION', 'Orden típico Metal Type IV alta coercitividad'),
      sensitivityDeltaDb: 0.1,
      biasDelta: 0.01,
    }),
    documentedConditions: 'Exige bias y borrado Type IV Metal; no compatible con los 8 Portastudios fijos Type II.',
    verificationStatus: 'APPROXIMATION',
    sources: [SOURCES.periodCatalogs, SOURCES.iec60094],
    notes: 'Conservada en el catálogo global para extensibilidad futura.',
  },
];

/**
 * NIVEL A — Selecciones iniciales curadas por cada una de las 8 ROMs.
 * Distingue explícitamente recomendaciones directas de manual, genéricas de formulación,
 * prensa técnica de época y casos con evidencia de manual pendiente.
 */
export const ROM_DEFAULT_CASSETTE_SELECTIONS: Readonly<
  Record<InitialRomMachineId, RomDefaultCassetteSelection>
> = Object.freeze({
  'teac-144': {
    machineId: 'teac-144',
    manualRecommendationKind: 'manual-generic-formulation',
    primaryRecommendedProfileId: 'tdk-sa',
    primaryRecommendationSummary:
      'El manual del TEAC 144 especifica formulación genérica CrO₂ / High Bias (Type II, 70 µs); TDK SA actúa como referencia estándar histórica de esa categoría.',
    alternativeProfileIds: ['maxell-udxl-ii', 'ampex-grand-master-ii', 'scotch-master-ii'],
    alternativeRationale: {
      'maxell-udxl-ii': 'Epitaxial Type II 70 µs contemporánea (1976–1980), excelente alineación de bias con cabezal 60574550.',
      'ampex-grand-master-ii': 'Alternativa de estudio High Bias 70 µs de época con mayor calidez en medios-graves.',
      'scotch-master-ii': 'Alternativa Type II 70 µs de época con ataque pronunciado en medios-altos.',
    },
    lengthGuidance: 'C-46 o C-60 recomendado (evitar C-90 y C-120 por mayor estiramiento mecánico).',
    sources: [SOURCES.teac144Manual, SOURCES.iec60094],
  },
  'tascam-244': {
    machineId: 'tascam-244',
    manualRecommendationKind: 'manual-model',
    primaryRecommendedProfileId: 'tdk-sa',
    primaryRecommendationSummary:
      'El manual del TASCAM 244 referencia explícitamente formulaciones High Bias 70 µs equivalentes a TDK SA y Maxell UDXL-II.',
    alternativeProfileIds: ['maxell-udxl-ii', 'tdk-sa-x', 'scotch-master-ii'],
    alternativeRationale: {
      'maxell-udxl-ii': 'Referenciada junto con TDK SA en el manual original del TASCAM 244.',
      'tdk-sa-x': 'Doble capa Super Avilyn con mayor margen MOL/SOL útil junto al sistema dbx Type II.',
      'scotch-master-ii': 'Alternativa histórica High Bias 70 µs compatible con la calibración fija del chasis.',
    },
    lengthGuidance: 'C-30, C-45 o C-60 recomendados; evitar estrictamente C-120.',
    sources: [SOURCES.tascam244Manual, SOURCES.iec60094],
  },
  'tascam-246': {
    machineId: 'tascam-246',
    manualRecommendationKind: 'manual-model',
    primaryRecommendedProfileId: 'tdk-sa',
    primaryRecommendationSummary:
      'El manual del TASCAM 246 recomienda específicamente TDK SA (y SA-X) y Maxell XL-II (High Bias Type II, 70 µs).',
    alternativeProfileIds: ['maxell-xl-ii', 'tdk-sa-x', 'maxell-udxl-ii'],
    alternativeRationale: {
      'maxell-xl-ii': 'Citada en el manual original (nota: caracterización de banco marcada PENDING).',
      'tdk-sa-x': 'Citada junto a TDK SA para mayor retención HF a 3¾ y 1⅞ ips con dbx Type II.',
      'maxell-udxl-ii': 'Alternativa Epitaxial Type II ya calibrada en C.A.S.E. como aproximación verificable.',
    },
    lengthGuidance: 'C-60 recomendado; evitar estrictamente C-120.',
    sources: [SOURCES.tascam246Manual, SOURCES.iec60094],
  },
  'fostex-250': {
    machineId: 'fostex-250',
    manualRecommendationKind: 'manual-model',
    primaryRecommendedProfileId: 'tdk-sa',
    primaryRecommendationSummary:
      'Documentación Fostex 250: cinta gamma-férrica High Bias Type II (70 µs), con TDK SA y Maxell XL-II / UDXL-II como referencias.',
    alternativeProfileIds: ['maxell-udxl-ii', 'maxell-xl-ii', 'basf-chrome-super-ii'],
    alternativeRationale: {
      'maxell-udxl-ii': 'Epitaxial Type II 70 µs de bajo piso magnético, óptima con Dolby C fijo.',
      'maxell-xl-ii': 'Citada en la documentación Fostex (caracterización de banco marcada PENDING).',
      'basf-chrome-super-ii': 'Alternativa europea CrO₂ puro de bajo ruido propio (con leve menor sensibilidad relativa).',
    },
    lengthGuidance: 'C-60 o C-90 recomendados; evitar C-120.',
    sources: [SOURCES.fostex250Docs, SOURCES.iec60094],
  },
  'fostex-x15': {
    machineId: 'fostex-x15',
    manualRecommendationKind: 'manual-model',
    primaryRecommendedProfileId: 'tdk-sa',
    primaryRecommendationSummary:
      'Manual Fostex X-15: calibrado exclusivamente para IEC Type II CrO₂ (3180/70 µs, sin selector), recomendando TDK SA y Maxell XL-II.',
    alternativeProfileIds: ['maxell-udxl-ii', 'maxell-xl-ii'],
    alternativeRationale: {
      'maxell-udxl-ii': 'Alternativa Epitaxial Type II con mejor retención SOL a 1⅞ ips.',
      'maxell-xl-ii': 'Citada en manual original (caracterización de banco marcada PENDING).',
    },
    pendingEvidenceNote: 'Se listan 2 alternativas documentadas para no completar artificialmente con modelos sin evidencia específica.',
    lengthGuidance: 'C-60 o C-90 recomendados; evitar C-120.',
    sources: [SOURCES.fostexX15Manual, SOURCES.iec60094],
  },
  'yamaha-mt44': {
    machineId: 'yamaha-mt44',
    manualRecommendationKind: 'manual-generic-formulation',
    primaryRecommendedProfileId: 'tdk-sa',
    primaryRecommendationSummary:
      'El manual del Yamaha MT44 exige exclusivamente cinta CrO₂ / Type II (70 µs); TDK SA representa la referencia histórica de la categoría.',
    alternativeProfileIds: ['maxell-udxl-ii', 'maxell-xl-ii', 'fuji-fr-ii'],
    alternativeRationale: {
      'maxell-udxl-ii': 'Epitaxial Type II 70 µs con baja modulación a 1⅞ ips con Dolby B/C.',
      'maxell-xl-ii': 'Estándar japonés recomendado en la familia MT (caracterización de banco PENDING).',
      'fuji-fr-ii': 'Alternativa japonesa Beridox Type II 70 µs compatible con bias CrO₂ fijo.',
    },
    lengthGuidance: 'C-60 o C-90 (≤ 90 min); evitar estrictamente C-120.',
    sources: [SOURCES.yamahaMt44Manual, SOURCES.iec60094],
  },
  'clarion-5500': {
    machineId: 'clarion-5500',
    manualRecommendationKind: 'pending-manual-evidence',
    primaryRecommendedProfileId: 'tdk-sa',
    primaryRecommendationSummary:
      'Sin manual completo indexado con marca/modelo explícito; se asigna TDK SA (Type II, 70 µs) como aproximación coherente con CLARION_5500_CONFIG.',
    alternativeProfileIds: ['maxell-udxl-ii'],
    alternativeRationale: {
      'maxell-udxl-ii': 'Alternativa Epitaxial Type II 70 µs de referencia general para decks multipista de 3¾ ips.',
    },
    pendingEvidenceNote:
      'Evidencia documental del manual Clarion XD-5500 / XA-5500 pendiente: no se atribuyen marcas ni modelos al manual sin respaldo.',
    lengthGuidance: 'C-60 o C-90 (evitar C-120; pendiente confirmación en manual físico).',
    sources: [SOURCES.clarionPending, SOURCES.iec60094],
  },
  'cutec-mr402': {
    machineId: 'cutec-mr402',
    manualRecommendationKind: 'period-documentation',
    primaryRecommendedProfileId: 'tdk-sa',
    primaryRecommendationSummary:
      'La reseña técnica de época (E&MM, junio 1983, p. 74) documenta calibración fija High Bias CrO₂ (70 µs) y cita explícitamente TDK SA.',
    alternativeProfileIds: ['maxell-udxl-ii', 'ampex-grand-master-ii', 'scotch-master-ii'],
    alternativeRationale: {
      'maxell-udxl-ii': 'Bajo piso de ruido magnético especialmente valioso porque CUTEC MR402 carece de Dolby/dbx.',
      'ampex-grand-master-ii': 'Alternativa Type II 70 µs contemplada históricamente en CutecMr402Config.',
      'scotch-master-ii': 'Alternativa Type II 70 µs contemplada históricamente en CutecMr402Config.',
    },
    lengthGuidance: 'C-60 o C-90 recomendados; evitar estrictamente C-120.',
    sources: [SOURCES.cutecEmm1983, SOURCES.iec60094],
  },
});

/**
 * Evalúa individualmente la compatibilidad de un perfil Compact Cassette contra una ROM específica.
 * No fuerza compatibilidades ni altera jamás velocidad, bias, EQ, geometría o cabezales de la ROM.
 */
export function evaluateCassetteCompatibilityForRom(
  profile: CompactCassetteProfile,
  machineId: MachineId,
  defaultSelection?: RomDefaultCassetteSelection
): CassetteRomCompatibilityEvaluation {
  const hw = ROM_CASSETTE_HARDWARE_CONTEXTS[machineId as InitialRomMachineId];
  if (!hw) {
    return {
      profileId: profile.id,
      machineId: machineId as InitialRomMachineId,
      status: 'PENDING_VERIFICATION',
      isSelectable: false,
      isRomDefault: false,
      isPrimaryRecommended: false,
      dimensions: {
        formulationMatch: 'PENDING_VERIFICATION',
        eqMatch: 'PENDING_VERIFICATION',
        biasMatch: 'PENDING_VERIFICATION',
        speedAndGeometry: 'PENDING_VERIFICATION',
        noiseReductionInteraction: 'PENDING_VERIFICATION',
        saturationAndDistortion: 'PENDING_VERIFICATION',
        noiseBehavior: 'PENDING_VERIFICATION',
        mechanicalAndLength: 'PENDING_VERIFICATION',
      },
      reasons: [`La máquina "${machineId}" aún no tiene matriz de compatibilidad Compact Cassette registrada.`],
      limitations: ['Requiere evaluación técnica independiente antes de habilitarse.'],
      verificationStatus: 'PENDING',
      sourceNote: 'ROM futura pendiente de evaluación en CompactCassetteLibrary.',
    };
  }
  const sel = defaultSelection ?? ROM_DEFAULT_CASSETTE_SELECTIONS[machineId as InitialRomMachineId];
  const isPrimaryRecommended = sel.primaryRecommendedProfileId === profile.id;
  const isRomDefault =
    isPrimaryRecommended || sel.alternativeProfileIds.includes(profile.id);

  const reasons: string[] = [];
  const limitations: string[] = [];

  // Default dimension assessments
  let formulationMatch: CompactCassetteCompatibilityStatus = 'PENDING_VERIFICATION';
  let eqMatch: CompactCassetteCompatibilityStatus = 'PENDING_VERIFICATION';
  let biasMatch: CompactCassetteCompatibilityStatus = 'PENDING_VERIFICATION';
  const speedAndGeometry: CompactCassetteCompatibilityStatus = 'COMPATIBLE'; // Compact Cassette 3.81 mm estándar
  let noiseReductionInteraction: CompactCassetteCompatibilityStatus = 'PENDING_VERIFICATION';
  let saturationAndDistortion: CompactCassetteCompatibilityStatus = 'PENDING_VERIFICATION';
  let noiseBehavior: CompactCassetteCompatibilityStatus = 'PENDING_VERIFICATION';
  const mechanicalAndLength: CompactCassetteCompatibilityStatus = 'COMPATIBLE';

  const cat = profile.formulationCategory;

  if (cat === 'type-iv') {
    // Metal Particle requiere bias muy alto y cabezal de borrado de alta energía
    formulationMatch = 'NOT_COMPATIBLE';
    eqMatch = 'COMPATIBLE';
    biasMatch = 'NOT_COMPATIBLE';
    noiseReductionInteraction = 'NOT_COMPATIBLE';
    saturationAndDistortion = 'NOT_COMPATIBLE';
    noiseBehavior = 'NOT_COMPATIBLE';
    reasons.push(
      `Partícula metálica Type IV de alta coercitividad incompatible con el bias fijo High Bias (Type II, 70 µs) de ${hw.shortName}.`
    );
    reasons.push(
      'Riesgo demostrado de sub-polarización severa, distorsión elevada y borrado incompleto en cabezales de borrado calibrados para Type II.'
    );
    return {
      profileId: profile.id,
      machineId,
      status: 'NOT_COMPATIBLE',
      isSelectable: false,
      isRomDefault: false,
      isPrimaryRecommended: false,
      dimensions: {
        formulationMatch,
        eqMatch,
        biasMatch,
        speedAndGeometry,
        noiseReductionInteraction,
        saturationAndDistortion,
        noiseBehavior,
        mechanicalAndLength,
      },
      reasons,
      limitations,
      verificationStatus: profile.verificationStatus,
      sourceNote: `${hw.shortName} no dispone de selector Type IV ni oscilador de borrado Metal.`,
    };
  }

  if (cat === 'type-iii') {
    formulationMatch = 'PENDING_VERIFICATION';
    eqMatch = profile.tapeEqMicroseconds === hw.fixedEqMicroseconds ? 'COMPATIBLE' : 'COMPATIBLE_WITH_LIMITATIONS';
    biasMatch = 'PENDING_VERIFICATION';
    noiseReductionInteraction = 'PENDING_VERIFICATION';
    saturationAndDistortion = 'PENDING_VERIFICATION';
    noiseBehavior = 'PENDING_VERIFICATION';
    reasons.push(
      `Ningún manual de ${hw.shortName} certifica operación con cintas bicapa Ferrochrome (Type III).`
    );
    limitations.push(
      'Evidencia documental y de banco insuficiente para confirmar respuesta de bias y tracking con el sistema NR de la máquina.'
    );
    return {
      profileId: profile.id,
      machineId,
      status: 'PENDING_VERIFICATION',
      isSelectable: false,
      isRomDefault: false,
      isPrimaryRecommended: false,
      dimensions: {
        formulationMatch,
        eqMatch,
        biasMatch,
        speedAndGeometry,
        noiseReductionInteraction,
        saturationAndDistortion,
        noiseBehavior,
        mechanicalAndLength,
      },
      reasons,
      limitations,
      verificationStatus: 'PENDING',
      sourceNote: 'Conservado en biblioteca global pendiente de verificación física/documental.',
    };
  }

  if (cat === 'type-i') {
    formulationMatch = 'COMPATIBLE_WITH_LIMITATIONS';
    eqMatch = 'COMPATIBLE_WITH_LIMITATIONS';
    biasMatch = 'COMPATIBLE_WITH_LIMITATIONS';
    noiseReductionInteraction =
      hw.noiseReductionSummary.toLowerCase().includes('sin reducción')
        ? 'COMPATIBLE_WITH_LIMITATIONS'
        : 'COMPATIBLE_WITH_LIMITATIONS';
    saturationAndDistortion = 'COMPATIBLE_WITH_LIMITATIONS';
    noiseBehavior = 'COMPATIBLE_WITH_LIMITATIONS';

    reasons.push(
      `Cinta física Compact Cassette (3,81 mm) compatible mecánicamente con ${hw.shortName}, pero su formulación Type I (120 µs) no coincide con la calibración fija Type II (70 µs).`
    );
    limitations.push(
      'Desajuste de ecualización 120 µs → 70 µs: atenuación de agudos y caída de presencia HF.'
    );
    limitations.push(
      'Sobre-polarización (over-bias) fija: menor techo MOL/SOL y mayor distorsión armónica a niveles altos.'
    );
    limitations.push(
      hw.noiseReductionSummary.toLowerCase().includes('sin reducción')
        ? `Piso de ruido férrico claramente audible (+4 a +6 dB aprox.) agravado por ausencia de NR en ${hw.shortName}.`
        : `Piso de ruido férrico elevado (+4 a +6 dB aprox.) que puede afectar la precisión de tracking de ${hw.noiseReductionSummary}.`
    );
    if (hw.nominalSpeedIps <= 1.9) {
      limitations.push(
        `A ${hw.nominalSpeedIps} ips se acentúa la pérdida HF natural del óxido férrico Type I.`
      );
    }

    return {
      profileId: profile.id,
      machineId,
      status: 'COMPATIBLE_WITH_LIMITATIONS',
      isSelectable: true,
      isRomDefault,
      isPrimaryRecommended,
      dimensions: {
        formulationMatch,
        eqMatch,
        biasMatch,
        speedAndGeometry,
        noiseReductionInteraction,
        saturationAndDistortion,
        noiseBehavior,
        mechanicalAndLength,
      },
      reasons,
      limitations,
      verificationStatus: profile.verificationStatus,
      sourceNote: `${hw.shortName} carece de selector Type I; se aplica respuesta real de desajuste EQ/bias sin forzar compatibilidad.`,
    };
  }

  if (cat === 'type-ii') {
    if (profile.verificationStatus === 'PENDING') {
      formulationMatch = 'PENDING_VERIFICATION';
      eqMatch = profile.tapeEqMicroseconds === 70 ? 'COMPATIBLE' : 'PENDING_VERIFICATION';
      biasMatch = 'PENDING_VERIFICATION';
      noiseReductionInteraction = 'PENDING_VERIFICATION';
      saturationAndDistortion = 'PENDING_VERIFICATION';
      noiseBehavior = 'PENDING_VERIFICATION';
      reasons.push(
        `Categoría IEC Type II (70 µs) alineada con ${hw.shortName}, pero la caracterización magnética específica del modelo "${profile.commercialModel}" está PENDING.`
      );
      limitations.push(
        'Perfil no confirmado como compatibilidad plena hasta completar medición/hoja de datos.'
      );
      return {
        profileId: profile.id,
        machineId,
        status: 'PENDING_VERIFICATION',
        isSelectable: true,
        isRomDefault,
        isPrimaryRecommended,
        dimensions: {
          formulationMatch,
          eqMatch,
          biasMatch,
          speedAndGeometry,
          noiseReductionInteraction,
          saturationAndDistortion,
          noiseBehavior,
          mechanicalAndLength,
        },
        reasons,
        limitations,
        verificationStatus: 'PENDING',
        sourceNote: sel.pendingEvidenceNote ?? 'Caracterización de laboratorio pendiente para este modelo.',
      };
    }

    // Type II documentado/aproximado
    const biasOffset = Math.abs((profile.magneticSpecs.optimalBiasNormalized.value ?? 0.5) - 0.5);
    const sensAbs = Math.abs(profile.magneticSpecs.sensitivityDb.value ?? 0);
    const hasNotableSensitivityOrBiasDelta = biasOffset >= 0.05 || sensAbs >= 0.7;

    formulationMatch = 'COMPATIBLE';
    eqMatch = 'COMPATIBLE';
    biasMatch = biasOffset >= 0.05 ? 'COMPATIBLE_WITH_LIMITATIONS' : 'COMPATIBLE';
    noiseReductionInteraction =
      sensAbs >= 0.7 && !hw.noiseReductionSummary.toLowerCase().includes('sin reducción')
        ? 'COMPATIBLE_WITH_LIMITATIONS'
        : 'COMPATIBLE';
    saturationAndDistortion = 'COMPATIBLE';
    noiseBehavior = 'COMPATIBLE';

    const status: CompactCassetteCompatibilityStatus =
      machineId === 'clarion-5500' || hasNotableSensitivityOrBiasDelta
        ? 'COMPATIBLE_WITH_LIMITATIONS'
        : 'COMPATIBLE';

    if (status === 'COMPATIBLE') {
      reasons.push(
        `Formulación Type II High Bias (70 µs) compatible con la calibración fija y geometría de ${hw.shortName}.`
      );
    } else {
      reasons.push(
        `Formulación Type II High Bias (70 µs) compatible con ${hw.shortName}, con observaciones específicas de calibración o documentación.`
      );
    }

    if (machineId === 'clarion-5500') {
      limitations.push(
        'Evidencia del manual original de Clarion XD-5500 / XA-5500 sobre marcas/modelos específicos aún pendiente de verificación.'
      );
    }
    if (biasOffset >= 0.05) {
      limitations.push(
        `Bias óptimo del modelo ligeramente desplazado respecto al nominal de referencia (${(profile.magneticSpecs.optimalBiasNormalized.value ?? 0.5).toFixed(2)} vs 0,50).`
      );
    }
    if (sensAbs >= 0.7) {
      limitations.push(
        `Sensibilidad relativa (${(profile.magneticSpecs.sensitivityDb.value ?? 0).toFixed(1)} dB) distinta de TDK SA; puede requerir ajuste de nivel de grabación para tracking óptimo de NR.`
      );
    }
    if (hw.avoidsC90) {
      limitations.push(
        `${hw.shortName} recomienda preferentemente C-46 o C-60 frente a C-90 para mayor estabilidad mecánica.`
      );
    }

    return {
      profileId: profile.id,
      machineId,
      status,
      isSelectable: true,
      isRomDefault,
      isPrimaryRecommended,
      dimensions: {
        formulationMatch,
        eqMatch,
        biasMatch,
        speedAndGeometry,
        noiseReductionInteraction,
        saturationAndDistortion,
        noiseBehavior,
        mechanicalAndLength,
      },
      reasons,
      limitations,
      verificationStatus: profile.verificationStatus,
      sourceNote: isPrimaryRecommended
        ? sel.primaryRecommendationSummary
        : profile.notes,
    };
  }

  // Categorías futuras desconocidas: nunca habilitarlas automáticamente en todas las máquinas
  reasons.push(
    `Categoría futura "${profile.formulationCategory}" no evaluada aún para ${hw.shortName}.`
  );
  limitations.push('Requiere validación técnica específica e independiente antes de habilitarse.');
  return {
    profileId: profile.id,
    machineId,
    status: 'PENDING_VERIFICATION',
    isSelectable: false,
    isRomDefault: false,
    isPrimaryRecommended: false,
    dimensions: {
      formulationMatch: 'PENDING_VERIFICATION',
      eqMatch: 'PENDING_VERIFICATION',
      biasMatch: 'PENDING_VERIFICATION',
      speedAndGeometry,
      noiseReductionInteraction: 'PENDING_VERIFICATION',
      saturationAndDistortion: 'PENDING_VERIFICATION',
      noiseBehavior: 'PENDING_VERIFICATION',
      mechanicalAndLength,
    },
    reasons,
    limitations,
    verificationStatus: 'PENDING',
    sourceNote: 'Extensión futura pendiente de certificación por ROM.',
  };
}

export function validateCompactCassetteProfile(
  profile: CompactCassetteProfile
): CompactCassetteValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!profile.id || typeof profile.id !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(profile.id)) {
    errors.push(`ID inválido "${String(profile.id)}": use minúsculas, dígitos y guiones.`);
  }
  if (EXCLUDED_NON_COMPACT_CASSETTE_IDS.has(profile.id)) {
    errors.push(
      `El ID "${profile.id}" está explícitamente prohibido en la biblioteca Compact Cassette (no es un Compact Cassette).`
    );
  }
  if (profile.mediumType !== 'compact-cassette') {
    errors.push('mediumType debe ser estrictamente "compact-cassette".');
  }
  if (!Number.isInteger(profile.profileVersion) || profile.profileVersion < 1) {
    errors.push('profileVersion debe ser un entero >= 1.');
  }
  if (!profile.manufacturer.trim()) {
    errors.push('manufacturer no puede estar vacío.');
  }
  if (!profile.commercialModel.trim()) {
    errors.push('commercialModel no puede estar vacío.');
  }
  if (!profile.formulationCategory.trim()) {
    errors.push('formulationCategory no puede estar vacío.');
  }
  if (!(profile.dspProfileId in TAPE_PROFILES)) {
    errors.push(`dspProfileId "${profile.dspProfileId}" no existe en TAPE_PROFILES.`);
  }
  if (
    profile.tapeEqMicroseconds !== 70 &&
    profile.tapeEqMicroseconds !== 120 &&
    profile.tapeEqMicroseconds !== null
  ) {
    errors.push('tapeEqMicroseconds debe ser 70, 120 o null.');
  }
  if (profile.sources.length === 0) {
    warnings.push(`El perfil "${profile.id}" no declara fuentes documentales asociadas.`);
  }
  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

/**
 * Registro central y extensible de Compact Cassette.
 * Permite incorporar nuevos fabricantes, modelos, formulaciones, generaciones y versiones
 * en futuras actualizaciones sin modificar las 8 ROMs.
 */
export class CompactCassetteLibraryRegistry {
  private readonly profiles = new Map<CompactCassetteProfileId, CompactCassetteProfile>();
  private readonly compatibilityOverrides = new Map<string, CassetteRomCompatibilityEvaluation>();
  private readonly evaluationCache = new Map<string, CassetteRomCompatibilityEvaluation>();

  constructor(initialProfiles: readonly CompactCassetteProfile[] = []) {
    for (const p of initialProfiles) {
      this.register(p);
    }
  }

  public register(
    profile: CompactCassetteProfile,
    options: { allowVersionUpgrade?: boolean } = {}
  ): void {
    const validation = validateCompactCassetteProfile(profile);
    if (!validation.valid) {
      throw new Error(
        `Perfil Compact Cassette inválido ("${profile.id}"): ${validation.errors.join(' ')}`
      );
    }

    const existing = this.profiles.get(profile.id);
    if (existing) {
      if (!options.allowVersionUpgrade || profile.profileVersion <= existing.profileVersion) {
        throw new Error(
          `Perfil Compact Cassette duplicado: "${profile.id}" (v${existing.profileVersion}). Use un nuevo ID o incremente profileVersion con allowVersionUpgrade.`
        );
      }
    }

    this.profiles.set(profile.id, Object.freeze({ ...profile }));
    this.invalidateCacheForProfile(profile.id);
  }

  public registerCompatibilityOverride(
    evaluation: CassetteRomCompatibilityEvaluation
  ): void {
    const key = `${evaluation.profileId}::${evaluation.machineId}`;
    this.compatibilityOverrides.set(key, Object.freeze({ ...evaluation }));
    this.evaluationCache.delete(key);
  }

  private invalidateCacheForProfile(profileId: CompactCassetteProfileId): void {
    for (const machineId of INITIAL_ROM_MACHINE_IDS) {
      this.evaluationCache.delete(`${profileId}::${machineId}`);
    }
  }

  public has(id: CompactCassetteProfileId): boolean {
    return this.profiles.has(id);
  }

  public getById(id: CompactCassetteProfileId): CompactCassetteProfile | undefined {
    return this.profiles.get(id);
  }

  public size(): number {
    return this.profiles.size;
  }

  public listAll(): readonly CompactCassetteProfile[] {
    return Array.from(this.profiles.values());
  }

  public listManufacturers(): readonly string[] {
    const set = new Set<string>();
    for (const p of this.profiles.values()) {
      set.add(p.manufacturer);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }

  public listCategories(): readonly CompactCassetteFormulationCategory[] {
    const set = new Set<CompactCassetteFormulationCategory>();
    for (const p of this.profiles.values()) {
      set.add(p.formulationCategory);
    }
    return Array.from(set).sort();
  }

  public listByCategory(
    category: CompactCassetteFormulationCategory
  ): readonly CompactCassetteProfile[] {
    return Array.from(this.profiles.values()).filter(
      (p) => p.formulationCategory === category
    );
  }

  public getDefaultSelectionForRom(
    machineId: MachineId
  ): RomDefaultCassetteSelection {
    return (
      ROM_DEFAULT_CASSETTE_SELECTIONS[machineId as InitialRomMachineId] ??
      ROM_DEFAULT_CASSETTE_SELECTIONS['teac-144']
    );
  }

  public getDefaultProfilesForRom(
    machineId: MachineId
  ): readonly CompactCassetteProfile[] {
    const sel = ROM_DEFAULT_CASSETTE_SELECTIONS[machineId as InitialRomMachineId];
    if (!sel) return [];
    const ids = [sel.primaryRecommendedProfileId, ...sel.alternativeProfileIds];
    const seen = new Set<string>();
    const out: CompactCassetteProfile[] = [];
    for (const id of ids) {
      if (seen.has(id)) continue;
      const p = this.profiles.get(id);
      if (p) {
        seen.add(id);
        out.push(p);
      }
    }
    return out;
  }

  public evaluateCompatibility(
    profileId: CompactCassetteProfileId,
    machineId: MachineId
  ): CassetteRomCompatibilityEvaluation {
    const key = `${profileId}::${machineId}`;
    const override = this.compatibilityOverrides.get(key);
    if (override) return override;

    const cached = this.evaluationCache.get(key);
    if (cached) return cached;

    const profile = this.profiles.get(profileId);
    if (!profile) {
      throw new Error(`Perfil Compact Cassette no registrado: "${profileId}".`);
    }

    const evaluated = evaluateCassetteCompatibilityForRom(
      profile,
      machineId,
      ROM_DEFAULT_CASSETTE_SELECTIONS[machineId as InitialRomMachineId]
    );
    this.evaluationCache.set(key, evaluated);
    return evaluated;
  }

  /**
   * Lista perfiles seleccionables en la biblioteca global para una ROM (excluye NOT_COMPATIBLE).
   */
  public getSelectableProfilesForRom(
    machineId: MachineId
  ): readonly CompactCassetteProfile[] {
    return Array.from(this.profiles.values()).filter(
      (p) => this.evaluateCompatibility(p.id, machineId).isSelectable
    );
  }

  /**
   * Lista únicamente los perfiles adicionales de la biblioteca global de C.A.S.E.
   * que NO forman parte de la selección predeterminada de esa ROM.
   */
  public getAdditionalProfilesForRom(
    machineId: MachineId,
    includeNonSelectable = true
  ): readonly CompactCassetteProfile[] {
    const sel = ROM_DEFAULT_CASSETTE_SELECTIONS[machineId as InitialRomMachineId];
    const defaultSet = new Set<string>(
      sel ? [sel.primaryRecommendedProfileId, ...sel.alternativeProfileIds] : []
    );
    return Array.from(this.profiles.values()).filter((p) => {
      if (defaultSet.has(p.id)) return false;
      if (includeNonSelectable) return true;
      return this.evaluateCompatibility(p.id, machineId).isSelectable;
    });
  }

  /**
   * Matriz completa perfil × 8 ROMs.
   */
  public getCompatibilityMatrix(): Readonly<
    Record<CompactCassetteProfileId, Readonly<Record<InitialRomMachineId, CassetteRomCompatibilityEvaluation>>>
  > {
    const matrix: Record<
      CompactCassetteProfileId,
      Record<InitialRomMachineId, CassetteRomCompatibilityEvaluation>
    > = {};
    for (const p of this.profiles.values()) {
      const row = {} as Record<InitialRomMachineId, CassetteRomCompatibilityEvaluation>;
      for (const machineId of INITIAL_ROM_MACHINE_IDS) {
        row[machineId] = this.evaluateCompatibility(p.id, machineId);
      }
      matrix[p.id] = row;
    }
    return matrix;
  }

  /**
   * Resuelve un perfil referenciado por una sesión/cassette sin sustituirlo silenciosamente
   * cuando falta en la biblioteca (recuperación no destructiva).
   */
  public resolveProfileForCassette(cassette: CassetteState): ResolvedCassetteProfileResult {
    const requestedProfileId = cassette.cassetteProfileId ?? cassette.formulationId;
    const found = this.profiles.get(requestedProfileId);
    if (found) {
      return {
        status: 'resolved',
        requestedProfileId,
        profile: found,
        missingSnapshot: null,
      };
    }
    const existingSnapshot = cassette.missingCassetteProfileSnapshot;
    const snapshot: MissingCassetteProfileSnapshot = existingSnapshot ?? {
      profileId: requestedProfileId,
      preservedAtIso: new Date().toISOString(),
      storedFormulationId: cassette.formulationId,
      storedBiasTrim: cassette.recordedBiasTrim,
      storedCalibrationTrimDb: cassette.recordedCalibrationTrimDb,
      storedEqMicroseconds: cassette.recordedEqMicroseconds,
      note: `Perfil Compact Cassette "${requestedProfileId}" no disponible en la biblioteca actual. Se preserva el identificador y parámetros originales sin sustitución destructiva.`,
    };
    return {
      status: 'missing',
      requestedProfileId,
      profile: null,
      missingSnapshot: snapshot,
    };
  }
}

export const defaultCompactCassetteLibrary = new CompactCassetteLibraryRegistry(
  INITIAL_COMPACT_CASSETTE_PROFILES
);

export function getDspApplicationParamsForCompactCassette(
  profile: CompactCassetteProfile
): {
  dspProfileId: TapeFormulationId;
  calibrationTrimDb: number;
  biasTrim: number;
} {
  const base = TAPE_PROFILES[profile.dspProfileId] ?? TAPE_PROFILES['tdk-sa'];
  return {
    dspProfileId: base.id,
    calibrationTrimDb: profile.dspCalibrationTrimDb,
    biasTrim: Math.max(
      0.05,
      Math.min(0.95, base.optimalBias.value + profile.dspBiasTrimOffset)
    ),
  };
}

export function isExcludedFromCompactCassetteLibrary(id: string): boolean {
  return EXCLUDED_NON_COMPACT_CASSETTE_IDS.has(id);
}
