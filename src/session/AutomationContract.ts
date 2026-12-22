/**
 * C.A.S.E. Automation Contract (Etapa 3)
 *
 * Fuente única de verdad para el modelo formal de automatización compartido entre
 * motores en tiempo real (AudioEngine / AudioWorklet / DSP), renderizado offline
 * (mixdown estéreo / bounce magnético), puente MIDI (7/14 bits, encoders, pickup)
 * y persistencia retrocompatible por sesión y máquina.
 *
 * Restricción de tiempo real: ninguna rutina de evaluación por muestra debe
 * alojar memoria aquí; las rutas calientes continúan usando `AutomationCurveEvaluator`.
 */

export const AUTOMATION_CONTRACT_VERSION = 1 as const;

export type AutomationMode = 'off' | 'read' | 'write' | 'touch' | 'latch';

export const AUTOMATION_MODES: readonly AutomationMode[] = [
  'off',
  'read',
  'write',
  'touch',
  'latch',
];

export type AutomationLaneMode = 'inherit' | AutomationMode;

export type LegacyChannelAutomationParam =
  | 'fader'
  | 'pan'
  | 'mute'
  | 'auxGain'
  | 'aux2Gain'
  | 'eqLowMidGainDb'
  | 'eqMidHighGainDb'
  | 'eqHighGainDb';

export type ExtendedChannelAutomationParam =
  | 'solo'
  | 'trimDb'
  | 'lineBGain'
  | 'auxPan'
  | 'auxMode'
  | 'aux2Pan'
  | 'aux2Mode'
  | 'eqLowMidFreqHz'
  | 'eqMidHighFreqHz'
  | 'eqHighFreqHz'
  | 'tapeCueGain'
  | 'tapeCuePan'
  | 'monmixLevel'
  | 'monitorLevel'
  | 'busAssignGroup'
  | 'busLAssign'
  | 'busRAssign'
  | 'pgmAssign0'
  | 'pgmAssign1'
  | 'pgmAssign2'
  | 'pgmAssign3'
  | 'xaEffectAssign'
  | 'fxSendA'
  | 'fxSendB';

export type ChannelAutomationParam =
  | LegacyChannelAutomationParam
  | ExtendedChannelAutomationParam;

export type MasterAutomationTargetKey =
  | 'master:fader'
  | 'master:auxIn1Level'
  | 'master:auxIn2Level'
  | 'master:mm30AuxInLevel'
  | 'master:graphicEqEnabled'
  | `master:graphicEqBand:${number}`
  | 'master:echoEnabled'
  | 'master:echoMode'
  | 'master:echoTime'
  | 'master:echoDelayMs'
  | 'master:echoRepeat'
  | 'master:echoLevel'
  | 'master:phonesLevel'
  | 'master:insertChainBypass'
  | `master:fxBusBypass:${string}`;

export type AutomationTargetKey =
  | `ch:${number}:${ChannelAutomationParam}`
  | `monmix:${number}:${'gain' | 'pan'}`
  | 'auxReturn:gain'
  | `return:${string}:${'volume' | 'pan' | 'mute' | 'solo' | 'chainBypassed'}`
  | `bus:${string}:${'gain' | 'pan' | 'muted' | 'chainBypassed'}`
  | `fx:${string}:${string}`
  | `um:${string}:${string}`
  | MasterAutomationTargetKey;

export type AutomationInterpolationKind = 'linear' | 'logarithmic' | 'step';

export interface AutomationPoint {
  readonly id: string;
  readonly positionMeters: number;
  readonly value: number;
}

export interface AutomationTargetBounds {
  readonly min: number;
  readonly max: number;
  readonly defaultValue: number;
  readonly unit?: string;
  readonly stepCurve?: boolean;
  readonly interpolation?: AutomationInterpolationKind;
}

export interface AutomationLane {
  readonly id: string;
  readonly target: AutomationTargetKey;
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly defaultValue: number;
  readonly unit: string;
  readonly stepCurve?: boolean;
  readonly interpolation?: AutomationInterpolationKind;
  readonly bypassed?: boolean;
  readonly mode?: AutomationLaneMode;
  readonly points: readonly AutomationPoint[];
}

export interface AutomationChannelConfig {
  readonly enabled: boolean;
  readonly mode: AutomationLaneMode;
}

export interface AutomationTouchGlide {
  readonly startMeters: number;
  readonly endMeters: number;
  readonly fromValue: number;
}

export interface CaseAutomationState {
  readonly version: 1;
  readonly enabled: boolean;
  readonly globalMode: AutomationMode;
  /** Tiempo de retorno progresivo en modo TOUCH al soltar el control (en segundos). */
  readonly touchReturnSeconds?: number;
  /** Configuración por canal: habilitación y modo individual de automatización. */
  readonly channelConfigs?: Readonly<Record<string, AutomationChannelConfig>>;
  /** Parámetros actualmente retenidos/tocados para suspender sobrescritura en TOUCH. */
  readonly touchedTargets?: Readonly<Record<string, boolean>>;
  /** Parámetros en latch manteniendo valor manual mientras dura la pasada. */
  readonly latchedTargets?: Readonly<Record<string, boolean>>;
  /** Transiciones de retorno gradual pendientes tras soltar un control en TOUCH. */
  readonly touchReleaseGlides?: Readonly<Record<string, AutomationTouchGlide>>;
  readonly lanes: readonly AutomationLane[];
}

export interface AutomationSegmentClipboard {
  readonly sourceTarget: AutomationTargetKey;
  readonly startMeters: number;
  readonly endMeters: number;
  readonly durationMeters: number;
  readonly points: ReadonlyArray<{ readonly offsetMeters: number; readonly value: number }>;
}

export interface AutomationTargetMeta {
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly defaultValue: number;
  readonly unit: string;
  readonly stepCurve?: boolean;
  readonly interpolation?: AutomationInterpolationKind;
  readonly valueLabels?: readonly string[];
  readonly group?: 'channel' | 'monmix' | 'return' | 'master' | 'fx' | 'universal-module';
  readonly groupLabel?: string;
}

export interface ListedAutomationTarget {
  readonly target: AutomationTargetKey;
  readonly meta: AutomationTargetMeta;
}

export type AutomationPrecedenceSource =
  | 'global-disabled'
  | 'channel-disabled'
  | 'lane-bypassed'
  | 'lane'
  | 'channel'
  | 'global';

export interface AutomationEffectiveResolution {
  readonly enabled: boolean;
  readonly mode: AutomationMode;
  readonly source: AutomationPrecedenceSource;
}

export const AUTOMATION_SLOT_MAX_CHANNELS = 12;
export const AUTOMATION_PARAMS_PER_CHANNEL = 8;
export const AUTOMATION_SLOT_MASTER_FADER =
  AUTOMATION_SLOT_MAX_CHANNELS * AUTOMATION_PARAMS_PER_CHANNEL; // 96
export const AUTOMATION_SLOT_AUX_RETURN = AUTOMATION_SLOT_MASTER_FADER + 1; // 97
export const AUTOMATION_TOTAL_SLOTS = AUTOMATION_SLOT_AUX_RETURN + 1; // 98

export const AUTOMATION_TOUCH_RETURN_MIN_SECONDS = 0.02;
export const AUTOMATION_TOUCH_RETURN_MAX_SECONDS = 4.0;
export const DEFAULT_TOUCH_RETURN_SECONDS = 0.25;
export const AUTOMATION_DEFAULT_MERGE_TOLERANCE_METERS = 0.004;
export const AUTOMATION_WRITE_MERGE_TOLERANCE_METERS = 0.006;

/**
 * Invariantes temporales del contrato:
 * - La referencia temporal primaria de toda automatización es la distancia física de cinta
 *   (`positionMeters >= 0`), anclada al reloj de muestras de audio del núcleo DSP.
 * - Cambios de velocidad nominal (1.875 / 3.75 / 7.5 ips) o varispeed/pitch escalan la
 *   velocidad lineal (`m/s`), manteniendo las curvas adheridas al punto físico exacto de
 *   la cinta sin desplazarlas ni modificar los samples grabados (`SparseTapeMedium`).
 */
export const AUTOMATION_TIMEBASE_CONTRACT = Object.freeze({
  unit: 'meters' as const,
  minPositionMeters: 0,
  decoupledFromNominalSpeedIps: true,
  decoupledFromPitchVarispeed: true,
  preservesMagneticTapeSamples: true,
});

/**
 * Orden formal de prioridad entre fuentes de control (de menor a mayor precedencia):
 * 1. Valor base estático de sesión/consola (`session.mixer` / `universalRouting` / `machineExtensions`)
 * 2. Lectura determinista de curva automatizada (READ / TOUCH suelto / TOUCH glide / LATCH previo a toque)
 * 3. Intervención activa manual o MIDI CC/NRPN/PitchBend/Encoder bajo registro WRITE / TOUCH sostenido / LATCH activo
 *
 * El puente MIDI protege contra bucles de feedback mediante:
 * - Supresión síncrona durante despacho (`isDispatchingFeedback`)
 * - Ventana de retención para faders motorizados (`motorizedFeedbackHoldoffMs`) + `activeTouchTargets`
 * - Modo pickup con re-armado automático ante divergencia software/hardware (> 0.05)
 */
export const AUTOMATION_CONTROL_PRIORITY_ORDER = [
  'static-session-value',
  'automation-curve-read',
  'touch-release-glide',
  'live-manual-or-midi-override',
] as const;

export function createDefaultAutomationState(): CaseAutomationState {
  return {
    version: AUTOMATION_CONTRACT_VERSION,
    enabled: false,
    globalMode: 'read',
    touchReturnSeconds: DEFAULT_TOUCH_RETURN_SECONDS,
    channelConfigs: {},
    touchedTargets: {},
    latchedTargets: {},
    touchReleaseGlides: {},
    lanes: [],
  };
}

export function clampTouchReturnSeconds(seconds: unknown): number {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds)) {
    return DEFAULT_TOUCH_RETURN_SECONDS;
  }
  return Math.max(
    AUTOMATION_TOUCH_RETURN_MIN_SECONDS,
    Math.min(AUTOMATION_TOUCH_RETURN_MAX_SECONDS, seconds)
  );
}

export function resolveAutomationInterpolation(meta: {
  unit?: string;
  min: number;
  max: number;
  stepCurve?: boolean;
  interpolation?: AutomationInterpolationKind;
}): AutomationInterpolationKind {
  if (meta.stepCurve || meta.interpolation === 'step') {
    return 'step';
  }
  if (meta.interpolation === 'logarithmic') {
    return meta.min > 0 && meta.max > meta.min ? 'logarithmic' : 'linear';
  }
  if (meta.interpolation === 'linear') {
    return 'linear';
  }
  if (
    (meta.unit === 'Hz' || (meta.unit === 'ms' && meta.min > 0 && meta.max / meta.min >= 4)) &&
    meta.min > 0 &&
    meta.max > meta.min
  ) {
    return 'logarithmic';
  }
  return 'linear';
}

export function interpolateAutomationValue(
  a: number,
  b: number,
  t: number,
  kind: AutomationInterpolationKind
): number {
  if (kind === 'step') return a;
  if (kind === 'logarithmic' && a > 0 && b > 0) {
    return a * Math.pow(b / a, t);
  }
  return a + (b - a) * t;
}

export function clampAndQuantizeAutomationValue(
  value: number,
  bounds: Pick<AutomationTargetBounds, 'min' | 'max' | 'defaultValue' | 'stepCurve'>
): number {
  const clean = Number.isFinite(value) ? value : bounds.defaultValue;
  const clamped = Math.max(bounds.min, Math.min(bounds.max, clean));
  return bounds.stepCurve ? Math.round(clamped) : clamped;
}

export function normalizeAutomationValue(
  value: number,
  bounds: AutomationTargetBounds
): number {
  const clamped = clampAndQuantizeAutomationValue(value, bounds);
  const interp = resolveAutomationInterpolation(bounds);
  if (interp === 'logarithmic' && bounds.min > 0 && bounds.max > bounds.min) {
    const ratio = clamped / bounds.min;
    const spanLog = Math.log(bounds.max / bounds.min);
    if (spanLog > 1e-9 && ratio > 0) {
      const n = Math.log(ratio) / spanLog;
      return n <= 0 ? 0 : n >= 1 ? 1 : n;
    }
  }
  const span = Math.max(1e-6, bounds.max - bounds.min);
  const n = (clamped - bounds.min) / span;
  return n <= 0 ? 0 : n >= 1 ? 1 : n;
}

export function denormalizeAutomationValue(
  normalizedValue: number,
  bounds: AutomationTargetBounds,
  options?: {
    isExactCenter?: boolean;
    preserveBipolarZero?: boolean;
  }
): number {
  const norm = !Number.isFinite(normalizedValue)
    ? 0
    : normalizedValue <= 0
    ? 0
    : normalizedValue >= 1
    ? 1
    : normalizedValue;

  if (
    options?.isExactCenter &&
    options?.preserveBipolarZero !== false &&
    bounds.min < 0 &&
    Math.abs(bounds.min + bounds.max) < 1e-6
  ) {
    return 0;
  }

  const interp = resolveAutomationInterpolation(bounds);
  let scaled: number;
  if (interp === 'logarithmic' && bounds.min > 0 && bounds.max > bounds.min) {
    scaled = bounds.min * Math.pow(bounds.max / bounds.min, norm);
  } else {
    scaled = bounds.min + norm * (bounds.max - bounds.min);
  }
  return clampAndQuantizeAutomationValue(scaled, bounds);
}

export function parseChannelNumberFromTarget(target: string): number | null {
  if (!target.startsWith('ch:')) return null;
  const parts = target.split(':');
  if (parts.length < 3) return null;
  const n = Number(parts[1]);
  return Number.isInteger(n) && n >= 1 && n <= AUTOMATION_SLOT_MAX_CHANNELS ? n : null;
}

export function getEffectiveAutomationModeWithSource(
  state: CaseAutomationState,
  target: AutomationTargetKey | string,
  laneOverride?: AutomationLane
): AutomationEffectiveResolution {
  if (!state.enabled) {
    return { enabled: false, mode: 'off', source: 'global-disabled' };
  }
  const chNum = parseChannelNumberFromTarget(target);
  const chCfg = chNum !== null ? state.channelConfigs?.[String(chNum)] : undefined;
  if (chCfg && chCfg.enabled === false) {
    return { enabled: false, mode: 'off', source: 'channel-disabled' };
  }
  const lane = laneOverride ?? state.lanes.find((l) => l.target === target);
  if (lane?.bypassed) {
    return { enabled: false, mode: 'off', source: 'lane-bypassed' };
  }
  if (lane?.mode && lane.mode !== 'inherit') {
    return { enabled: lane.mode !== 'off', mode: lane.mode, source: 'lane' };
  }
  if (chCfg?.mode && chCfg.mode !== 'inherit') {
    return { enabled: chCfg.mode !== 'off', mode: chCfg.mode, source: 'channel' };
  }
  return {
    enabled: state.globalMode !== 'off',
    mode: state.globalMode,
    source: 'global',
  };
}

export function getEffectiveAutomationMode(
  state: CaseAutomationState,
  target: AutomationTargetKey,
  laneOverride?: AutomationLane
): { enabled: boolean; mode: AutomationMode } {
  const res = getEffectiveAutomationModeWithSource(state, target, laneOverride);
  return { enabled: res.enabled, mode: res.mode };
}

export function isLaneReadingForMode(
  globalEnabled: boolean,
  globalMode: AutomationMode,
  lane: AutomationLane,
  isCurrentlyTouched: boolean,
  channelConfigs?: Readonly<Record<string, AutomationChannelConfig>>,
  isCurrentlyLatched = false
): boolean {
  if (!globalEnabled || lane.bypassed || lane.points.length === 0) return false;
  const chNum = parseChannelNumberFromTarget(lane.target);
  const chCfg = chNum !== null ? channelConfigs?.[String(chNum)] : undefined;
  if (chCfg && chCfg.enabled === false) return false;

  const laneMode = lane.mode && lane.mode !== 'inherit' ? lane.mode : null;
  const chMode = chCfg?.mode && chCfg.mode !== 'inherit' ? chCfg.mode : null;
  const effectiveMode = laneMode ?? chMode ?? globalMode;

  if (effectiveMode === 'off') return false;
  if (effectiveMode === 'write') return false;
  if (effectiveMode === 'touch' && isCurrentlyTouched) return false;
  if (effectiveMode === 'latch' && isCurrentlyLatched) return false;
  return effectiveMode === 'read' || effectiveMode === 'touch' || effectiveMode === 'latch';
}

export function clearTransientAutomationCaptureState(
  state: CaseAutomationState,
  options?: {
    keepTouchedTargets?: boolean;
    keepLatchedTargets?: boolean;
    keepTouchReleaseGlides?: boolean;
  }
): CaseAutomationState {
  const nextTouched = options?.keepTouchedTargets ? state.touchedTargets ?? {} : {};
  const nextLatched = options?.keepLatchedTargets ? state.latchedTargets ?? {} : {};
  const nextGlides = options?.keepTouchReleaseGlides ? state.touchReleaseGlides ?? {} : {};
  return {
    ...state,
    touchedTargets: nextTouched,
    latchedTargets: nextLatched,
    touchReleaseGlides: nextGlides,
  };
}

/**
 * Resuelve un snapshot determinista para renderizado offline (mixdown estéreo / bounce magnético):
 * - Respeta deshabilitación global, deshabilitación por canal, bypass de pista y modos explícitos `'off'`.
 * - Convierte modos activos de captura en vivo (`write`, `touch`, `latch`) a lectura determinista (`read`).
 * - Limpia estado interactivo efímero (`touchedTargets`, `latchedTargets`, `touchReleaseGlides`) para que
 *   un render offline nunca quede silenciado ni sesgado por un parámetro retenido en vivo.
 */
export function resolveAutomationStateForOfflinePlayback(
  state: CaseAutomationState
): CaseAutomationState {
  const normalizeActiveMode = (mode: AutomationMode): AutomationMode =>
    mode === 'off' ? 'off' : 'read';
  const normalizeLaneOrChannelMode = (
    mode?: AutomationLaneMode
  ): AutomationLaneMode | undefined => {
    if (!mode || mode === 'inherit') return mode;
    return mode === 'off' ? 'off' : 'read';
  };

  let nextChannelConfigs: Record<string, AutomationChannelConfig> | undefined = undefined;
  if (state.channelConfigs) {
    nextChannelConfigs = {};
    for (const [k, cfg] of Object.entries(state.channelConfigs)) {
      nextChannelConfigs[k] = {
        enabled: cfg.enabled,
        mode: normalizeLaneOrChannelMode(cfg.mode) ?? 'inherit',
      };
    }
  }

  return {
    ...state,
    globalMode: normalizeActiveMode(state.globalMode),
    ...(nextChannelConfigs ? { channelConfigs: nextChannelConfigs } : {}),
    touchedTargets: {},
    latchedTargets: {},
    touchReleaseGlides: {},
    lanes: state.lanes.map((lane) => ({
      ...lane,
      ...(lane.mode !== undefined ? { mode: normalizeLaneOrChannelMode(lane.mode) } : {}),
    })),
  };
}
