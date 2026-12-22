import type { PortastudioHardwareConfig } from '../machines/MachineHardwareConfig';
import type { MachineId, RecordingMode } from '../machines/Machine';
import type { MachineRomDefinition } from '../machines/rom/RomTypes';
import type { TransportStateName } from '../session/Session';
import type { AudioRealtimeBackend } from '../engine/AudioEngineTypes';

export const CORE_UNIVERSAL_MODULE_API_VERSION = '1.0.0' as const;

export const UNIVERSAL_MODULE_CATEGORIES = [
  'control-surface',
  'tape-lab',
  'diagnostic-calibration',
  'transport-utility',
] as const;

export type UniversalModuleCategory = (typeof UNIVERSAL_MODULE_CATEGORIES)[number];

export type UniversalModuleAvailability = 'installed' | 'unavailable';

export type UniversalModuleCompatibilityStatus =
  | 'compatible'
  | 'compatible-with-constraints'
  | 'incompatible';

export type UniversalModuleInstanceStatus =
  | 'active'
  | 'inactive'
  | 'unavailable-preserved'
  | 'incompatible-blocked';

/**
 * Prefijos e identificadores reservados a otras arquitecturas de C.A.S.E.
 * El registro de módulos universales rechaza explícitamente invadir estas fronteras.
 */
export const UNIVERSAL_MODULE_FORBIDDEN_PREFIXES = [
  'preamp:',
  'pre:',
  'eq:',
  'equalizer:',
  'head:',
  'heads:',
  'effect:',
  'fx:',
  'processor:',
  'tape:',
  'cassette:',
  'rom:',
  'core:',
] as const;

export const UNIVERSAL_MODULE_FORBIDDEN_IDS: ReadonlySet<string> = new Set([
  'audio-engine',
  'audioengine',
  'tape-core-kernel',
  'tapecorekernel',
  'universal-routing-engine',
  'universalroutingengine',
  'transport-engine',
  'transportengine',
  'case-automation',
  'caseautomation',
  'session-persistence',
  'sessionpersistence',
  'mixdown-exporter',
  'mixdownexporter',
  'offline-renderer',
  'offlinerenderer',
  'portastudio-case',
  'portastudiocase',
]);

export interface ParsedSemver {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
}

export function parseSemver(version: string): ParsedSemver | null {
  if (typeof version !== 'string') return null;
  const trimmed = version.trim();
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(trimmed);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
  };
}

export function isValidSemver(version: string): boolean {
  return parseSemver(version) !== null;
}

export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) {
    throw new Error(`Invalid semver comparison: "${a}" vs "${b}".`);
  }
  if (pa.major !== pb.major) return pa.major - pb.major;
  if (pa.minor !== pb.minor) return pa.minor - pb.minor;
  return pa.patch - pb.patch;
}

export function satisfiesMinVersion(actual: string, minRequired: string): boolean {
  const pa = parseSemver(actual);
  const pr = parseSemver(minRequired);
  if (!pa || !pr) return false;
  if (pa.major !== pr.major) return pa.major > pr.major;
  if (pa.minor !== pr.minor) return pa.minor > pr.minor;
  return pa.patch >= pr.patch;
}

export interface UniversalModuleParameterSchema {
  readonly key: string;
  readonly label: string;
  readonly description?: string;
  readonly min: number;
  readonly max: number;
  readonly defaultValue: number;
  readonly step?: number;
  readonly unit: string;
  readonly type: 'continuous' | 'discrete' | 'boolean';
  readonly interpolation?: 'linear' | 'logarithmic' | 'step';
  readonly valueLabels?: readonly string[];
  readonly automatable: boolean;
}

export interface UniversalModuleDependency {
  readonly moduleId: string;
  readonly minVersion: string;
  readonly reason: string;
}

export interface UniversalModuleIoDescriptor {
  readonly id: string;
  readonly label: string;
  readonly signalKind: 'control' | 'midi' | 'audio-stereo' | 'telemetry' | 'head-coupling';
  readonly direction: 'input' | 'output' | 'bidirectional';
}

export interface UniversalModuleRequirements {
  /** Si el módulo realiza procesamiento DSP en bucle de audio o enganche al kernel de cinta. */
  readonly requiresDsp: boolean;
  /** Si en reposo o ejecución asigna buffers DSP adicionales. Módulos no-DSP deben declarar false. */
  readonly allocatesAudioBuffers: boolean;
  readonly requiresHeadCoupler?: boolean;
  readonly requiresSeekableTransport?: boolean;
  readonly minChannels?: number;
  readonly minTracks?: number;
  readonly minAuxSends?: number;
  readonly minMasterOutputs?: number;
  readonly requiresAudioContext?: boolean;
  readonly requiresRealtimeBackend?: boolean;
  readonly blocksDuringRecording?: boolean;
  readonly requiresWebMidiRuntime?: boolean;
  readonly allowedRecordingModes?: readonly RecordingMode[];
}

export interface UniversalModuleMultiInstancePolicy {
  readonly policy: 'singleton' | 'multi';
  readonly maxInstances: number;
}

export interface UniversalModuleHostEvaluationContext {
  readonly machineId: MachineId;
  readonly hardwareConfig: PortastudioHardwareConfig;
  readonly rom?: MachineRomDefinition;
  readonly audioContextAvailable?: boolean;
  readonly audioBackend?: AudioRealtimeBackend;
  readonly transportState?: TransportStateName;
  readonly isRecordingActive?: boolean;
  readonly webMidiSupported?: boolean;
  readonly activeModuleIds?: ReadonlySet<string>;
  readonly requestedCapabilities?: {
    readonly experimentalTrackInversion?: boolean;
  };
}

export interface UniversalModuleRuntimeContext {
  readonly instanceId: string;
  readonly moduleId: string;
  readonly machineId: MachineId;
  readonly hardwareConfig: PortastudioHardwareConfig;
  readonly params: Readonly<Record<string, number>>;
}

export interface UniversalModuleRuntimeHandle {
  readonly allocatedBufferBytes: number;
  updateParams?: (params: Readonly<Record<string, number>>) => void;
  setBypassed?: (bypassed: boolean) => void;
  dispose: () => void;
}

export interface UniversalModuleDefinition {
  readonly moduleId: string;
  readonly name: string;
  readonly shortName: string;
  readonly description: string;
  readonly category: UniversalModuleCategory;
  readonly version: string;
  readonly author: string;
  readonly minCoreApiVersion: string;
  readonly availability?: UniversalModuleAvailability;
  readonly dependencies: readonly UniversalModuleDependency[];
  readonly conflictsWith: readonly string[];
  readonly requirements: UniversalModuleRequirements;
  readonly inputs: readonly UniversalModuleIoDescriptor[];
  readonly outputs: readonly UniversalModuleIoDescriptor[];
  readonly multiInstance: UniversalModuleMultiInstancePolicy;
  readonly persistedInSession: boolean;
  readonly automatable: boolean;
  readonly sharedInfrastructureUsed: readonly string[];
  readonly parameters: readonly UniversalModuleParameterSchema[];
  readonly evaluateCustomCompatibility?: (
    context: UniversalModuleHostEvaluationContext
  ) => {
    readonly status?: UniversalModuleCompatibilityStatus;
    readonly reasons?: readonly string[];
    readonly warnings?: readonly string[];
  };
  readonly createRuntime?: (
    context: UniversalModuleRuntimeContext
  ) => UniversalModuleRuntimeHandle;
}

export interface UniversalModuleCompatibilityDecision {
  readonly moduleId: string;
  readonly hostMachineId: MachineId;
  readonly status: UniversalModuleCompatibilityStatus;
  readonly compatible: boolean;
  readonly available: boolean;
  readonly reasons: readonly string[];
  readonly warnings: readonly string[];
  readonly missingDependencies: readonly {
    readonly moduleId: string;
    readonly requiredMinVersion: string;
    readonly actualVersion: string | null;
    readonly reason: string;
  }[];
  readonly activeConflicts: readonly string[];
}

export interface UniversalModuleSessionRecord {
  readonly instanceId: string;
  readonly moduleId: string;
  readonly enabled: boolean;
  readonly bypassed?: boolean;
  readonly label?: string;
  readonly order?: number;
  readonly params: Record<string, number>;
  readonly createdAtIso?: string;
}

export interface UniversalModuleRuntimeInstance {
  readonly instanceId: string;
  readonly moduleId: string;
  readonly machineId: MachineId;
  readonly enabled: boolean;
  readonly bypassed: boolean;
  readonly label?: string;
  readonly order: number;
  readonly status: UniversalModuleInstanceStatus;
  readonly loadedRuntime: boolean;
  readonly allocatedBufferBytes: number;
  readonly params: Readonly<Record<string, number>>;
  readonly compatibility: UniversalModuleCompatibilityDecision;
}

export interface UniversalModuleRegistrationOptions {
  readonly replaceExisting?: boolean;
}

export interface SessionUniversalModuleInspectionEntry {
  readonly record: UniversalModuleSessionRecord;
  readonly definition: UniversalModuleDefinition | null;
  readonly available: boolean;
  readonly compatibility: UniversalModuleCompatibilityDecision;
  readonly status: UniversalModuleInstanceStatus;
}

export interface SessionUniversalModulesInspectionReport {
  readonly machineId: MachineId;
  readonly entries: readonly SessionUniversalModuleInspectionEntry[];
  readonly activeCount: number;
  readonly warningCount: number;
  readonly incompatibleCount: number;
  readonly unavailableCount: number;
  readonly hasUnavailableModules: boolean;
  readonly hasIncompatibleModules: boolean;
}

export function sanitizeUniversalModuleParameters(
  rawParams: Record<string, unknown> | undefined | null,
  definition: UniversalModuleDefinition | null | undefined
): Record<string, number> {
  const out: Record<string, number> = {};
  if (!definition) {
    if (rawParams && typeof rawParams === 'object') {
      for (const [k, v] of Object.entries(rawParams)) {
        if (typeof v === 'number' && Number.isFinite(v)) {
          out[k] = v;
        }
      }
    }
    return out;
  }

  for (const spec of definition.parameters) {
    const raw = rawParams && typeof rawParams[spec.key] === 'number' ? (rawParams[spec.key] as number) : spec.defaultValue;
    const finite = Number.isFinite(raw) ? raw : spec.defaultValue;
    const clamped = Math.max(spec.min, Math.min(spec.max, finite));
    if (spec.type === 'boolean') {
      out[spec.key] = clamped >= 0.5 ? 1 : 0;
    } else if (spec.type === 'discrete') {
      out[spec.key] = Math.round(clamped);
    } else if (typeof spec.step === 'number' && spec.step > 0) {
      const snapped = spec.min + Math.round((clamped - spec.min) / spec.step) * spec.step;
      out[spec.key] = Math.max(spec.min, Math.min(spec.max, Math.round(snapped * 1e6) / 1e6));
    } else {
      out[spec.key] = clamped;
    }
  }
  return out;
}

export function createUniversalModuleSessionRecord(
  definition: UniversalModuleDefinition,
  options?: {
    readonly instanceId?: string;
    readonly enabled?: boolean;
    readonly bypassed?: boolean;
    readonly label?: string;
    readonly order?: number;
    readonly params?: Record<string, number>;
  }
): UniversalModuleSessionRecord {
  const instanceId =
    options?.instanceId?.trim() ||
    (definition.multiInstance.policy === 'singleton'
      ? definition.moduleId
      : `${definition.moduleId}#${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`);
  return {
    instanceId,
    moduleId: definition.moduleId,
    enabled: options?.enabled ?? true,
    ...(options?.bypassed ? { bypassed: true } : {}),
    ...(options?.label ? { label: options.label } : {}),
    ...(typeof options?.order === 'number' ? { order: options.order } : {}),
    params: sanitizeUniversalModuleParameters(options?.params, definition),
    createdAtIso: new Date().toISOString(),
  };
}

export function sanitizeUniversalModuleSessionRecords(
  rawRecords: unknown,
  resolveDefinition?: (moduleId: string) => UniversalModuleDefinition | undefined
): UniversalModuleSessionRecord[] {
  if (!Array.isArray(rawRecords)) return [];
  const seenInstanceIds = new Set<string>();
  const out: UniversalModuleSessionRecord[] = [];
  for (let i = 0; i < rawRecords.length; i++) {
    const item = rawRecords[i];
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<UniversalModuleSessionRecord>;
    const moduleId = typeof rec.moduleId === 'string' ? rec.moduleId.trim() : '';
    if (!moduleId) continue;
    const rawInstanceId =
      typeof rec.instanceId === 'string' && rec.instanceId.trim().length > 0
        ? rec.instanceId.trim()
        : `${moduleId}#${i + 1}`;
    if (seenInstanceIds.has(rawInstanceId)) continue;
    seenInstanceIds.add(rawInstanceId);
    const def = resolveDefinition ? resolveDefinition(moduleId) : undefined;
    const cleanParams = sanitizeUniversalModuleParameters(
      rec.params as Record<string, unknown> | undefined,
      def
    );
    out.push({
      instanceId: rawInstanceId,
      moduleId,
      enabled: Boolean(rec.enabled),
      ...(typeof rec.bypassed === 'boolean' ? { bypassed: rec.bypassed } : {}),
      ...(typeof rec.label === 'string' && rec.label.trim().length > 0
        ? { label: rec.label.trim() }
        : {}),
      order:
        typeof rec.order === 'number' && Number.isFinite(rec.order) ? Math.round(rec.order) : i,
      params: cleanParams,
      ...(typeof rec.createdAtIso === 'string' && rec.createdAtIso.length > 0
        ? { createdAtIso: rec.createdAtIso }
        : {}),
    });
  }
  return out;
}
