import { StageMeterTelemetry } from '../metering/ChannelMeter';

export interface StereoSamplePair {
  left: number;
  right: number;
}

export interface ProcessorParamSpec {
  readonly key: string;
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly defaultValue: number;
  readonly unit: string;
  readonly valueLabels?: readonly string[];
}

export type ProcessorChannelCompatibility = 'mono-and-stereo' | 'mono-only' | 'stereo-only';

/**
 * Pertenencia comercial / distribución del producto, ortogonal al nivel técnico
 * de ejecución DSP y a la arquitectura de las ROMs.
 * Permite que familias existentes (p. ej. Geloso en 'case-full') y futuras líneas
 * independientes puedan distribuirse con C.A.S.E. completo, con ROMs específicas
 * o como complementos instalables sin rediseñar el núcleo compartido.
 */
export type EffectCommercialDistribution =
  | 'universal-included'
  | 'case-full'
  | 'rom-bundle'
  | 'installable-addon';

export interface UniversalProcessorDescriptor {
  readonly type: string;
  readonly name: string;
  readonly category:
    | 'utility'
    | 'eq'
    | 'filter'
    | 'dynamics'
    | 'tape-saturation-color'
    | 'amps-speakers-sim'
    | 'saturation'
    | 'time'
    | 'modulation'
    | 'pitch'
    | 'spatial';
  readonly description: string;
  readonly stereoCapable: boolean;
  readonly channelCompatibility?: ProcessorChannelCompatibility;
  readonly defaultLatencySamples?: number;
  readonly commercialDistribution?: EffectCommercialDistribution;
  readonly productFamily?: string;
  readonly params: readonly ProcessorParamSpec[];
}

/**
 * Machine-independent & Routing-independent DSP Processor contract.
 * Adding new processors requires registering them here without modifying routing architecture.
 */
export interface DspProcessorInstance {
  readonly sampleRate: number;
  getType(): string;
  getLatencySamples(): number;
  configure(
    type: string,
    params?: Record<string, number>,
    bypassed?: boolean,
    immediate?: boolean
  ): void;
  applyAutomatedParam?(paramKey: string, value: number): void;
  reset(): void;
  processStereo(inL: number, inR: number, out: StereoSamplePair): void;
  processMono?(sample: number): number;
  setParallelWetOnly?(enabled: boolean): void;
  setDeterministicSlotKey?(slotKey: string): void;
  canIdleGate?(): boolean;
  isLinearChain?(): boolean;
  processStereoBlock?(
    bufL: Float32Array | Float64Array,
    bufR: Float32Array | Float64Array,
    count: number,
    offset?: number
  ): void;
  processMonoBlock?(buf: Float32Array | Float64Array, count: number, offset?: number): void;
  setOversamplingCeiling?(maxFactor: number): void;
  setBypassed?(bypassed: boolean, immediate?: boolean): void;
  isBypassTransitionActive?(): boolean;
  isLatencyTransitionActive?(): boolean;
  fillVuTelemetry?(target: StageMeterTelemetry): boolean;
  dispose?(): void;
}

export interface ProcessorPluginDefinition {
  readonly descriptor: UniversalProcessorDescriptor;
  readonly createInstance: (
    sampleRate: number,
    params?: Record<string, number>
  ) => DspProcessorInstance;
}

export interface DspOversampledProcessor {
  setMaxOversamplingFactor(maxFactor: number): void;
  getLatencySamples(): number;
}

export const LINEAR_VECTORIZABLE_PROCESSOR_TYPES: ReadonlySet<string> = new Set([]);

export function isLinearVectorizableProcessorType(type: string): boolean {
  return LINEAR_VECTORIZABLE_PROCESSOR_TYPES.has(type);
}

export function isProcessorEffectivelyBypassed(
  bypassed: boolean,
  type: string,
  cachedMix: number,
  targetMix: number,
  parallelWetOnly: boolean,
  latencySamples: number
): boolean {
  return (
    bypassed ||
    type === 'bypass' ||
    (cachedMix <= 0 && targetMix <= 0 && !parallelWetOnly && latencySamples === 0)
  );
}

export function clampProcessorParam(
  params: Record<string, number>,
  key: string,
  min: number,
  max: number,
  fallback: number
): number {
  const v = params[key];
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, v));
}

export function hashProcessorSlotKey(slotKey: string): number {
  let h = 2166136261;
  for (let i = 0; i < slotKey.length; i++) {
    h ^= slotKey.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0 || 1;
}

export class DspProcessorRegistry {
  private readonly plugins = new Map<string, ProcessorPluginDefinition>();
  private readonly orderedTypes: string[] = [];
  private readonly hiddenTypes = new Set<string>();

  public register(plugin: ProcessorPluginDefinition, hidden = false): void {
    const typeId = plugin.descriptor.type;
    if (hidden) {
      this.hiddenTypes.add(typeId);
    } else {
      this.hiddenTypes.delete(typeId);
      if (!this.orderedTypes.includes(typeId)) {
        this.orderedTypes.push(typeId);
      }
    }
    this.plugins.set(typeId, plugin);
  }

  public unregister(typeId: string): boolean {
    if (typeId === 'bypass') {
      return false;
    }
    const existed = this.plugins.delete(typeId);
    this.hiddenTypes.delete(typeId);
    const idx = this.orderedTypes.indexOf(typeId);
    if (idx !== -1) {
      this.orderedTypes.splice(idx, 1);
    }
    return existed;
  }

  public has(typeId: string): boolean {
    return this.plugins.has(typeId);
  }

  public isHidden(typeId: string): boolean {
    return this.hiddenTypes.has(typeId);
  }

  public listAllTypes(includeHidden = false): string[] {
    if (!includeHidden) {
      return [...this.orderedTypes];
    }
    return Array.from(this.plugins.keys());
  }

  public listDescriptors(): readonly UniversalProcessorDescriptor[] {
    return this.orderedTypes
      .map((t) => this.plugins.get(t)?.descriptor)
      .filter((d): d is UniversalProcessorDescriptor => Boolean(d));
  }

  public getDescriptor(typeId: string): UniversalProcessorDescriptor {
    return (
      this.plugins.get(typeId)?.descriptor ??
      this.plugins.get('bypass')?.descriptor ?? {
        type: 'bypass',
        name: 'Bypass (Directo)',
        category: 'utility',
        description: 'Paso directo sin alteración de señal.',
        stereoCapable: true,
        params: [],
      }
    );
  }

  public isCompatibleWithFormat(
    typeOrDescriptor: string | UniversalProcessorDescriptor,
    format: 'mono' | 'stereo'
  ): boolean {
    const desc =
      typeof typeOrDescriptor === 'string'
        ? this.getDescriptor(typeOrDescriptor)
        : typeOrDescriptor;
    const compat =
      desc.channelCompatibility ?? (desc.stereoCapable ? 'mono-and-stereo' : 'mono-only');
    if (format === 'mono') {
      return compat === 'mono-and-stereo' || compat === 'mono-only';
    }
    return compat === 'mono-and-stereo' || compat === 'stereo-only';
  }

  public listDescriptorsByFormat(
    format: 'mono' | 'stereo'
  ): readonly UniversalProcessorDescriptor[] {
    return this.listDescriptors().filter((desc) => this.isCompatibleWithFormat(desc, format));
  }

  public getDefaultParams(typeId: string): Record<string, number> {
    const desc = this.getDescriptor(typeId);
    const out: Record<string, number> = {};
    for (let i = 0; i < desc.params.length; i++) {
      out[desc.params[i].key] = desc.params[i].defaultValue;
    }
    return out;
  }

  public getDefaultParamsForRoute(
    typeId: string,
    routeKind: 'insert' | 'parallel-fx'
  ): Record<string, number> {
    const params = this.getDefaultParams(typeId);
    if (routeKind === 'parallel-fx' && 'mix' in params) {
      params.mix = 1.0;
    }
    return params;
  }

  public create(
    typeId: string,
    sampleRate: number,
    params?: Record<string, number>
  ): DspProcessorInstance {
    const plugin = this.plugins.get(typeId) ?? this.plugins.get('bypass');
    if (!plugin) {
      throw new Error(`No DSP processor plugin registered for "${typeId}".`);
    }
    return plugin.createInstance(sampleRate, params);
  }
}

export const universalProcessorRegistry = new DspProcessorRegistry();
