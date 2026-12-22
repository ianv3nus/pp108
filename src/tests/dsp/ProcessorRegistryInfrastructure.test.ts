import { describe, expect, it } from 'vitest';
import {
  clampProcessorParam,
  DspProcessorRegistry,
  hashProcessorSlotKey,
  isLinearVectorizableProcessorType,
  isProcessorEffectivelyBypassed,
  universalProcessorRegistry,
} from '../../dsp/effects/ProcessorRegistry';
import {
  ensureBuiltinUniversalProcessorsRegistered,
  getCompatibleCatalogForFormat,
  getDefaultParamsForProcessor,
  getDefaultParamsForRoute,
  getMonoInsertCatalog,
  getProcessorDescriptor,
  getStereoMasterCatalog,
  LEGACY_HIDDEN_DESCRIPTORS,
  UNIVERSAL_PROCESSOR_CATALOG,
  UniversalDspProcessorInstance,
} from '../../dsp/effects/UniversalProcessorCatalog';

describe('Etapa 2 D — Infraestructura unificada de procesadores y DspProcessorRegistry', () => {
  it('registra todos los descriptores activos y legados en universalProcessorRegistry con visibilidad correcta', () => {
    ensureBuiltinUniversalProcessorsRegistered();

    const visibleDescriptors = universalProcessorRegistry.listDescriptors();
    expect(visibleDescriptors.length).toBe(UNIVERSAL_PROCESSOR_CATALOG.length);

    for (const desc of UNIVERSAL_PROCESSOR_CATALOG) {
      expect(universalProcessorRegistry.has(desc.type)).toBe(true);
      expect(universalProcessorRegistry.isHidden(desc.type)).toBe(false);
      expect(universalProcessorRegistry.getDescriptor(desc.type).name).toBe(desc.name);
      expect(getProcessorDescriptor(desc.type).type).toBe(desc.type);
    }

    for (const legacyType of Object.keys(LEGACY_HIDDEN_DESCRIPTORS)) {
      expect(universalProcessorRegistry.has(legacyType)).toBe(true);
      expect(universalProcessorRegistry.isHidden(legacyType)).toBe(true);
      expect(visibleDescriptors.some((d) => d.type === legacyType)).toBe(false);
    }

    expect(universalProcessorRegistry.listAllTypes(false).length).toBe(visibleDescriptors.length);
    expect(universalProcessorRegistry.listAllTypes(true).length).toBe(
      visibleDescriptors.length + Object.keys(LEGACY_HIDDEN_DESCRIPTORS).length
    );
  });

  it('unifica consultas de compatibilidad mono/estéreo, parámetros de ruta y creación de instancias', () => {
    const monoFromHelper = getMonoInsertCatalog().map((d) => d.type);
    const monoFromRegistry = universalProcessorRegistry
      .listDescriptorsByFormat('mono')
      .map((d) => d.type);
    expect(monoFromHelper).toEqual(monoFromRegistry);
    expect(monoFromHelper).not.toContain('parametric-bus-eq');
    expect(monoFromHelper).not.toContain('stereo-imager');

    const stereoFromHelper = getStereoMasterCatalog().map((d) => d.type);
    const stereoFromRegistry = universalProcessorRegistry
      .listDescriptorsByFormat('stereo')
      .map((d) => d.type);
    expect(stereoFromHelper).toEqual(stereoFromRegistry);
    expect(stereoFromHelper).toEqual(getCompatibleCatalogForFormat('stereo').map((d) => d.type));

    expect(getDefaultParamsForRoute('boss-dm2', 'parallel-fx').mix).toBe(1);
    expect(getDefaultParamsForRoute('boss-dm2', 'insert').mix).toBe(
      getDefaultParamsForProcessor('boss-dm2').mix
    );

    const created = universalProcessorRegistry.create('boss-sd1', 48000, { drive: 0.72 });
    expect(created).toBeInstanceOf(UniversalDspProcessorInstance);
    expect(created.getType()).toBe('boss-sd1');

    const fallback = universalProcessorRegistry.create('non-existent-fx-id', 48000);
    expect(fallback.getType()).toBe('bypass');
  });

  it('permite un DspProcessorRegistry aislado con fallback seguro y utilidades compartidas deterministas', () => {
    const isolated = new DspProcessorRegistry();
    isolated.register({
      descriptor: getProcessorDescriptor('bypass'),
      createInstance: (sr, p) => new UniversalDspProcessorInstance(sr, 'bypass', p),
    });
    isolated.register(
      {
        descriptor: LEGACY_HIDDEN_DESCRIPTORS['tape-saturator'],
        createInstance: (sr, p) => new UniversalDspProcessorInstance(sr, 'tape-saturator', p),
      },
      true
    );

    expect(isolated.listDescriptors().map((d) => d.type)).toEqual(['bypass']);
    expect(isolated.isHidden('tape-saturator')).toBe(true);
    expect(isolated.create('unknown-id', 48000).getType()).toBe('bypass');

    expect(clampProcessorParam({ mix: 1.5 }, 'mix', 0, 1, 0.5)).toBe(1);
    expect(clampProcessorParam({ mix: Number.NaN }, 'mix', 0, 1, 0.5)).toBe(0.5);
    expect(hashProcessorSlotKey('ch1:insert:0')).toBe(hashProcessorSlotKey('ch1:insert:0'));
    expect(hashProcessorSlotKey('ch1:insert:0')).not.toBe(hashProcessorSlotKey('ch2:insert:0'));

    expect(isLinearVectorizableProcessorType('console-3band-eq')).toBe(true);
    expect(isLinearVectorizableProcessorType('boss-sd1')).toBe(false);
    expect(isProcessorEffectivelyBypassed(false, 'boss-sd1', 0, 0, false, 0)).toBe(true);
    expect(isProcessorEffectivelyBypassed(false, 'boss-sd1', 0, 0, true, 0)).toBe(false);
  });
});
