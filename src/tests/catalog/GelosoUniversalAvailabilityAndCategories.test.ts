import { describe, expect, it } from 'vitest';
import {
  auditMasterProductCatalogIntegrity,
  CATALOG_NAVIGATION_CATEGORIES,
  GELOSO_TAPE_CATALOG_ID,
  GELOSO_TUBE_AMP_CATALOG_ID,
  GELOSO_UNIVERSAL_COMMERCIAL_MATRIX,
  getCatalogItemById,
  getCommercialPackagesForItem,
  getMasterProductCatalogSnapshot,
  getPackageResolvedItems,
  isGelosoEffectEntitledInModality,
  listCatalogItemsByNavigationCategory,
  REEL_TAPE_COMMERCIAL_MATRIX,
  resolveCaseReelTapeEntitlement,
  resolveGelosoEffectEntitlement,
  UNIVERSAL_GELOSO_CATALOG_IDS,
  UNIVERSAL_GELOSO_RUNTIME_TYPE_IDS,
} from '../../catalog';
import {
  GELOSO_G257_TAPE_NAME,
  GELOSO_G257_TAPE_TYPE,
  GELOSO_G257_TUBE_AMP_MOD_NAME,
  GELOSO_G257_TUBE_AMP_MOD_TYPE,
  getGelosoFamilyEntry,
} from '../../dsp/effects/GelosoFamilyManifest';
import {
  getProcessorDescriptor,
  UNIVERSAL_PROCESSOR_CATALOG,
} from '../../dsp/effects/UniversalProcessorDescriptors';

describe('GELOSO G-257 — Categorías definitivas y disponibilidad comercial universal', () => {
  it('clasifica CASE Reel Tape Machines y ambos Geloso en sus categorías definitivas sin usar saturation', () => {
    const reelDesc = getProcessorDescriptor('case-reel-tape');
    const gelosoTapeDesc = getProcessorDescriptor(GELOSO_G257_TAPE_TYPE);
    const gelosoAmpDesc = getProcessorDescriptor(GELOSO_G257_TUBE_AMP_MOD_TYPE);

    expect(reelDesc.category).toBe('tape-saturation-color');
    expect(gelosoTapeDesc.category).toBe('tape-saturation-color');
    expect(gelosoAmpDesc.category).toBe('amps-speakers-sim');

    expect(CATALOG_NAVIGATION_CATEGORIES.map((c) => c.categoryId)).toEqual([
      'tape-saturation-color',
      'amps-speakers-sim',
    ]);

    const tapeCategory = listCatalogItemsByNavigationCategory('tape-saturation-color');
    expect(tapeCategory.map((i) => i.catalogId)).toEqual([
      'fx:case-reel-tape',
      'fx:geloso-g257-tape',
      'fx:line-transformer',
    ]);

    const ampCategory = listCatalogItemsByNavigationCategory('amps-speakers-sim');
    expect(ampCategory.map((i) => i.catalogId)).toEqual([
      'fx:geloso-g257-tube-amp',
    ]);

    // Nombres canónicos literales preservados
    expect(gelosoAmpDesc.name).toBe('GELOSO G-257 TUBE AMP MOD');
    expect(gelosoTapeDesc.name).toBe('GELOSO G-257 TAPE (1962-1964)');
    expect(GELOSO_G257_TUBE_AMP_MOD_NAME).toBe('GELOSO G-257 TUBE AMP MOD');
    expect(GELOSO_G257_TAPE_NAME).toBe('GELOSO G-257 TAPE (1962-1964)');
  });

  it('mantiene ambos Geloso incluidos en absolutamente todas las modalidades comerciales activas sin duplicación ni empaquetado conjunto forzado', () => {
    const audit = auditMasterProductCatalogIntegrity();
    expect(audit.ok).toBe(true);
    expect(audit.issues.filter((i) => i.severity === 'error')).toHaveLength(0);

    const activePackages = getMasterProductCatalogSnapshot().packages.filter(
      (p) => p.status === 'active-catalog'
    );
    expect(activePackages.length).toBeGreaterThanOrEqual(17);

    for (const pkg of activePackages) {
      const ids = pkg.includedCatalogIds;
      for (const gelosoId of UNIVERSAL_GELOSO_CATALOG_IDS) {
        const occurrences = ids.filter((id) => id === gelosoId).length;
        expect(occurrences).toBe(1);
      }
    }

    // Cero registros duplicados en el catálogo de procesadores DSP y catálogo maestro
    const gelosoDescriptors = UNIVERSAL_PROCESSOR_CATALOG.filter((d) =>
      UNIVERSAL_GELOSO_RUNTIME_TYPE_IDS.includes(
        d.type as (typeof UNIVERSAL_GELOSO_RUNTIME_TYPE_IDS)[number]
      )
    );
    expect(gelosoDescriptors).toHaveLength(2);
    expect(new Set(UNIVERSAL_GELOSO_CATALOG_IDS).size).toBe(2);

    // Resolución universal de entitlements (incluyendo alias histórico C.A.S.E. EMPTY -> C.A.S.E. BASE)
    const modalities = [
      'standalone-model',
      'model-bundle',
      'three-machine-combo',
      'case-base',
      'case-empty',
      'case-full-full',
      'extra-fx',
      'extra-tapes',
      'geloso-extra-fx',
    ] as const;

    for (const runtimeType of UNIVERSAL_GELOSO_RUNTIME_TYPE_IDS) {
      for (const modality of modalities) {
        const res = resolveGelosoEffectEntitlement(runtimeType, modality);
        expect(res.entitled).toBe(true);
        expect(res.independentFromOtherGeloso).toBe(true);
        expect(res.requiresOtherGelosoEffect).toBe(false);
        expect(res.routingInstantiationAllowed).toBe(true);
        expect(isGelosoEffectEntitledInModality(modality)).toBe(true);
      }
    }

    // Matriz universal completa e independencia estricta entre ambos Geloso y frente a CASE Reel Tape Machines
    expect(GELOSO_UNIVERSAL_COMMERCIAL_MATRIX).toHaveLength(5);
    expect(
      GELOSO_UNIVERSAL_COMMERCIAL_MATRIX.every(
        (m) => m.gelosoTubeAmpMod === 'included' && m.gelosoTape === 'included'
      )
    ).toBe(true);
    expect(getGelosoFamilyEntry(GELOSO_G257_TUBE_AMP_MOD_TYPE).navigationCategory).toBe(
      'amps-speakers-sim'
    );
    expect(getGelosoFamilyEntry(GELOSO_G257_TAPE_TYPE).navigationCategory).toBe(
      'tape-saturation-color'
    );
    expect(getCatalogItemById(GELOSO_TUBE_AMP_CATALOG_ID)?.familyId).toBe('geloso-family');
    expect(getCatalogItemById(GELOSO_TAPE_CATALOG_ID)?.familyId).toBe('geloso-family');
    expect(getCatalogItemById('fx:case-reel-tape')?.familyId).toBe('open-reel-tapes');

    // No se ven alterados los paquetes ni la matriz de CASE Reel Tape Machines
    expect(
      REEL_TAPE_COMMERCIAL_MATRIX.find((m) => m.modalityKey === 'standalone-model')?.availability
    ).toBe('excluded');
    expect(
      REEL_TAPE_COMMERCIAL_MATRIX.find((m) => m.modalityKey === 'case-base')?.availability
    ).toBe('included');
    expect(resolveCaseReelTapeEntitlement('case-base').entitled).toBe(true);
    expect(resolveCaseReelTapeEntitlement('case-empty').entitled).toBe(true);
    expect(resolveCaseReelTapeEntitlement('standalone-model').entitled).toBe(false);
    expect(getPackageResolvedItems('pkg:case-base')).toHaveLength(45);
    expect(getPackageResolvedItems('pkg:extra-fx')).toHaveLength(57);
    expect(getPackageResolvedItems('pkg:extra-tapes')).toHaveLength(34);
    expect(
      getCommercialPackagesForItem('fx:case-reel-tape').some((p) => p.tier === 'standalone-model')
    ).toBe(false);
  });
});
