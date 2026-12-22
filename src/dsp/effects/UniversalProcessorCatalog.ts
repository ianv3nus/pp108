import {
  DspProcessorInstance,
  DspProcessorRegistry,
  ProcessorPluginDefinition,
  type StereoSamplePair,
  UniversalProcessorDescriptor,
  universalProcessorRegistry,
} from './ProcessorRegistry';

export type { StereoSamplePair };

/**
 * TEAC 144 Autónomo — Catálogo mínimo de procesadores (solo bypass directo).
 * Los efectos externos heredados de C.A.S.E. fueron eliminados; las ranuras
 * de inserción únicamente operan en modo pass-through sin asignar buffers ni DSP.
 */
export type UniversalProcessorType = 'bypass';

export const BYPASS_PROCESSOR_DESCRIPTOR: UniversalProcessorDescriptor = Object.freeze({
  type: 'bypass',
  name: 'Bypass (Directo)',
  category: 'utility',
  description: 'Paso directo sin alteración de señal.',
  stereoCapable: true,
  channelCompatibility: 'mono-and-stereo',
  params: [],
});

export const UNIVERSAL_PROCESSOR_CATALOG: readonly UniversalProcessorDescriptor[] = Object.freeze([
  BYPASS_PROCESSOR_DESCRIPTOR,
]);

export const LEGACY_HIDDEN_DESCRIPTORS: readonly UniversalProcessorDescriptor[] = Object.freeze([]);

export class UniversalDspProcessorInstance implements DspProcessorInstance {
  public readonly sampleRate: number;

  constructor(sampleRate: number, _initialParams?: Record<string, number>) {
    this.sampleRate = sampleRate;
  }

  public getType(): UniversalProcessorType {
    return 'bypass';
  }

  public getLatencySamples(): number {
    return 0;
  }

  public configure(
    _type: string,
    _params?: Record<string, number>,
    _bypassed?: boolean,
    _immediate?: boolean
  ): void {
    // Pass-through only
  }

  public reset(): void {
    // Stateless bypass
  }

  public processStereo(inL: number, inR: number, out: StereoSamplePair): void {
    out.left = inL;
    out.right = inR;
  }

  public processMono(sample: number): number {
    return sample;
  }

  public setParallelWetOnly(_enabled: boolean): void {
    // No-op
  }

  public setOversamplingCeiling(_maxFactor: number): void {
    // No-op
  }

  public canIdleGate(): boolean {
    return true;
  }

  public isLinearChain(): boolean {
    return true;
  }

  public processStereoBlock(
    _bufL: Float32Array | Float64Array,
    _bufR: Float32Array | Float64Array,
    _count: number,
    _offset = 0
  ): void {
    // Identity pass-through
  }

  public processMonoBlock(
    _buf: Float32Array | Float64Array,
    _count: number,
    _offset = 0
  ): void {
    // Identity pass-through
  }
}

export const BUILTIN_BYPASS_PLUGIN: ProcessorPluginDefinition = Object.freeze({
  descriptor: BYPASS_PROCESSOR_DESCRIPTOR,
  createInstance: (sampleRate: number, params?: Record<string, number>) =>
    new UniversalDspProcessorInstance(sampleRate, params),
});

let builtinsRegistered = false;

export function ensureBuiltinUniversalProcessorsRegistered(
  targetRegistry: DspProcessorRegistry = universalProcessorRegistry
): void {
  if (targetRegistry === universalProcessorRegistry && builtinsRegistered) {
    return;
  }
  targetRegistry.register(BUILTIN_BYPASS_PLUGIN, false);
  if (targetRegistry === universalProcessorRegistry) {
    builtinsRegistered = true;
  }
}

export function getRegisteredUniversalCatalog(
  targetRegistry: DspProcessorRegistry = universalProcessorRegistry
): readonly UniversalProcessorDescriptor[] {
  ensureBuiltinUniversalProcessorsRegistered(targetRegistry);
  return targetRegistry.listDescriptors();
}

export function getRegisteredUniversalCatalogByFormat(
  format: 'mono' | 'stereo',
  targetRegistry: DspProcessorRegistry = universalProcessorRegistry
): readonly UniversalProcessorDescriptor[] {
  ensureBuiltinUniversalProcessorsRegistered(targetRegistry);
  return targetRegistry.listDescriptorsByFormat(format);
}

export function isProcessorCompatibleWithFormat(
  typeOrDescriptor: string | UniversalProcessorDescriptor,
  format: 'mono' | 'stereo',
  targetRegistry: DspProcessorRegistry = universalProcessorRegistry
): boolean {
  ensureBuiltinUniversalProcessorsRegistered(targetRegistry);
  return targetRegistry.isCompatibleWithFormat(typeOrDescriptor, format);
}

export function getProcessorDescriptor(
  type: string,
  targetRegistry: DspProcessorRegistry = universalProcessorRegistry
): UniversalProcessorDescriptor {
  ensureBuiltinUniversalProcessorsRegistered(targetRegistry);
  return targetRegistry.getDescriptor(type);
}

export function getDefaultParamsForProcessor(
  _type: string,
  _targetRegistry: DspProcessorRegistry = universalProcessorRegistry
): Record<string, number> {
  return {};
}

export function getDefaultParamsForRoute(
  _type: string,
  _routeKind: 'insert' | 'parallel-fx',
  _targetRegistry: DspProcessorRegistry = universalProcessorRegistry
): Record<string, number> {
  return {};
}

ensureBuiltinUniversalProcessorsRegistered();
