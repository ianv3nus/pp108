import { describe, expect, it } from 'vitest';
import {
  EXTRA_FX_PRINCIPAL_CATEGORY_ID,
  EXTRA_FX_PRINCIPAL_CATEGORY_LABEL,
  OFFICIAL_FX_PRINCIPAL_CATEGORIES,
  OFFICIAL_FX_SUBCATEGORIES,
  auditMasterProductCatalogIntegrity,
  buildGroupedFxCatalog,
  getCatalogItemById,
  getFxCatalogBadgeLabel,
  getFxPrincipalCategoryForCategory,
  getFxTaxonomyLabel,
  getPackageResolvedItems,
  summarizeFxCatalogTaxonomy,
} from '../../catalog/index';
import {
  UNIVERSAL_PROCESSOR_CATALOG,
  getMonoInsertCatalog,
  getStereoMasterCatalog,
} from '../../dsp/effects/UniversalProcessorCatalog';

describe('C.A.S.E. — Organización visual de EXTRA FX según la taxonomía oficial', () => {
  it('define únicamente las 3 categorías principales oficiales sin categorías inventadas', () => {
    expect(EXTRA_FX_PRINCIPAL_CATEGORY_ID).toBe('extra-fx');
    expect(EXTRA_FX_PRINCIPAL_CATEGORY_LABEL).toBe('EXTRA FX');
    expect(OFFICIAL_FX_PRINCIPAL_CATEGORIES.map((c) => c.id)).toEqual([
      'tape-saturation-color',
      'amps-speakers-sim',
      'extra-fx',
    ]);
    expect(OFFICIAL_FX_PRINCIPAL_CATEGORIES.map((c) => c.label)).toEqual([
      'TAPE SATURATION & COLOR',
      'AMPS & SPEAKERS SIM',
      'EXTRA FX',
    ]);
  });

  it('conserva exactamente las 8 subcategorías funcionales oficiales sin OVERDRIVE/DIST/FUZZ/MODS/DELAYS/REVERBS aisladas', () => {
    const keys = OFFICIAL_FX_SUBCATEGORIES.map((s) => s.key);
    expect(keys).toEqual([
      'eq',
      'dynamics',
      'saturation',
      'modulation',
      'time',
      'pitch',
      'filter',
      'spatial',
    ]);

    const forbiddenNames = ['OVERDRIVE', 'DIST', 'FUZZ', 'MODS', 'DELAYS', 'REVERBS'];
    for (const sub of OFFICIAL_FX_SUBCATEGORIES) {
      expect(forbiddenNames).not.toContain(sub.key.toUpperCase());
      expect(forbiddenNames).not.toContain(sub.baseLabel.toUpperCase());
    }
  });

  it('clasifica los 57 procesadores activos sin duplicados ni pérdidas (3 + 1 + 52 + 1 = 57)', () => {
    const summary = summarizeFxCatalogTaxonomy(UNIVERSAL_PROCESSOR_CATALOG);
    expect(summary.totalActive).toBe(57);
    expect(summary.utilityCount).toBe(1);
    expect(summary.unclassifiedCount).toBe(0);
    expect(summary.byPrincipal).toEqual({
      'tape-saturation-color': 3,
      'amps-speakers-sim': 1,
      'extra-fx': 52,
    });
    expect(summary.bySubcategory).toEqual({
      utility: 1,
      'tape-saturation-color': 3,
      'amps-speakers-sim': 1,
      eq: 4,
      dynamics: 9,
      saturation: 11,
      modulation: 7,
      time: 8,
      pitch: 5,
      filter: 6,
      spatial: 2,
    });
  });

  it('agrupa mono, estéreo y mastering sin duplicados ni pérdidas respecto al catálogo de cada formato', () => {
    const contexts = [
      { context: 'mono' as const, catalog: getMonoInsertCatalog(), expectedCount: 46 },
      { context: 'stereo' as const, catalog: getStereoMasterCatalog(), expectedCount: 56 },
      { context: 'mastering' as const, catalog: getStereoMasterCatalog(), expectedCount: 56 },
    ];

    for (const { context, catalog, expectedCount } of contexts) {
      const sections = buildGroupedFxCatalog(catalog, context);
      const seenIds: string[] = [];
      for (const section of sections) {
        if (section.principalCategory === 'extra-fx') {
          expect(section.label.startsWith('EXTRA FX — ')).toBe(true);
        }
        for (const item of section.items) {
          seenIds.push(item.type);
        }
      }
      expect(seenIds).not.toContain('bypass');
      expect(seenIds.length).toBe(expectedCount);
      expect(new Set(seenIds).size).toBe(expectedCount);
    }
  });

  it('mantiene categorías especializadas separadas y ubica boss-sd1 y proco-rat bajo EXTRA FX — Distorsión, Overdrive y Fuzz', () => {
    const byId = new Map(UNIVERSAL_PROCESSOR_CATALOG.map((d) => [d.type, d]));

    const tapeIds = ['case-reel-tape', 'geloso-g257-tape', 'line-transformer'];
    for (const id of tapeIds) {
      const desc = byId.get(id);
      expect(desc).toBeDefined();
      expect(desc!.category).toBe('tape-saturation-color');
      expect(getFxPrincipalCategoryForCategory(desc!.category)).toBe('tape-saturation-color');
      expect(getFxCatalogBadgeLabel(desc!.category)).toBe('TAPE SATURATION & COLOR');
    }

    const gelosoAmp = byId.get('geloso-g257-tube-amp');
    expect(gelosoAmp).toBeDefined();
    expect(gelosoAmp!.name).toBe('GELOSO G-257 TUBE AMP MOD');
    expect(gelosoAmp!.category).toBe('amps-speakers-sim');
    expect(getFxPrincipalCategoryForCategory(gelosoAmp!.category)).toBe('amps-speakers-sim');
    expect(getFxCatalogBadgeLabel(gelosoAmp!.category)).toBe('AMPS & SPEAKERS SIM');

    expect(byId.get('geloso-g257-tape')?.name).toBe('GELOSO G-257 TAPE (1962-1964)');

    for (const id of ['boss-sd1', 'proco-rat']) {
      const desc = byId.get(id);
      expect(desc).toBeDefined();
      expect(desc!.category).toBe('saturation');
      expect(getFxPrincipalCategoryForCategory(desc!.category)).toBe('extra-fx');
      expect(getFxCatalogBadgeLabel(desc!.category)).toBe(
        'EXTRA FX — Distorsión, Overdrive y Fuzz'
      );
      expect(getFxTaxonomyLabel(desc!.category, 'stereo', true)).toBe(
        'EXTRA FX — Distorsión, Overdrive y Fuzz'
      );
    }

    const sections = buildGroupedFxCatalog(getStereoMasterCatalog(), 'stereo');
    const tapeSection = sections.find((s) => s.principalCategory === 'tape-saturation-color');
    const ampSection = sections.find((s) => s.principalCategory === 'amps-speakers-sim');
    const extraFxIds = new Set(
      sections.filter((s) => s.principalCategory === 'extra-fx').flatMap((s) => s.items.map((i) => i.type))
    );

    expect(tapeSection?.items.map((i) => i.type).sort()).toEqual([...tapeIds].sort());
    expect(ampSection?.items.map((i) => i.type)).toEqual(['geloso-g257-tube-amp']);
    for (const id of [...tapeIds, 'geloso-g257-tube-amp']) {
      expect(extraFxIds.has(id)).toBe(false);
    }
    expect(extraFxIds.has('boss-sd1')).toBe(true);
    expect(extraFxIds.has('proco-rat')).toBe(true);
  });

  it('no altera la integridad del catálogo maestro ni las reglas comerciales vigentes', () => {
    const audit = auditMasterProductCatalogIntegrity();
    expect(audit.ok).toBe(true);
    expect(audit.issues).toEqual([]);

    const gelosoTape = getCatalogItemById('fx:geloso-g257-tape');
    const gelosoAmp = getCatalogItemById('fx:geloso-g257-tube-amp');
    const packRat = getCatalogItemById('fx:proco-rat');
    const reelTape = getCatalogItemById('fx:case-reel-tape');
    const bossSd1 = getCatalogItemById('fx:boss-sd1');

    expect(gelosoTape?.commercialDistribution).toBe('universal-included');
    expect(gelosoAmp?.commercialDistribution).toBe('universal-included');
    expect(packRat?.commercialDistribution).toBe('universal-included');
    expect(reelTape?.commercialDistribution).toBe('case-base');

    // Preserva el estado comercial actualmente vigente tras la reversión solicitada en el turno previo
    expect(bossSd1).toBeDefined();
    expect(bossSd1?.commercialDistribution).toBe('case-full');
    expect(bossSd1?.eligibleTiers).toEqual(['case-full-full', 'extra-fx']);
    const fullItems = getPackageResolvedItems('pkg:case-full-full').map((i) => i.catalogId);
    const extraItems = getPackageResolvedItems('pkg:extra-fx').map((i) => i.catalogId);
    expect(fullItems).toHaveLength(156);
    expect(extraItems).toHaveLength(57);
    expect(fullItems).toContain('fx:boss-sd1');
    expect(extraItems).toContain('fx:boss-sd1');
  });

  it('nunca asigna EXTRA FX por defecto ante categorías ausentes, desconocidas o nativas', () => {
    expect(getFxPrincipalCategoryForCategory(undefined)).toBeNull();
    expect(getFxPrincipalCategoryForCategory(null)).toBeNull();
    expect(getFxPrincipalCategoryForCategory('')).toBeNull();
    expect(getFxPrincipalCategoryForCategory('native-hardware-fx')).toBeNull();
    expect(getFxPrincipalCategoryForCategory('unknown-custom-category')).toBeNull();

    expect(getFxTaxonomyLabel(undefined, 'stereo', true)).toBe('Sin clasificar');
    expect(getFxTaxonomyLabel('native-hardware-fx', 'stereo', true)).toBe('native-hardware-fx');
    expect(getFxCatalogBadgeLabel(undefined)).toBe('Sin clasificar');
    expect(getFxCatalogBadgeLabel('native-hardware-fx')).toBe('native-hardware-fx');

    const synthetic = [
      {
        type: 'synthetic-native',
        name: 'Synthetic Native',
        category: 'native-hardware-fx' as unknown as (typeof UNIVERSAL_PROCESSOR_CATALOG)[number]['category'],
        description: 'test',
        stereoCapable: true,
        params: [],
      },
    ];
    const sections = buildGroupedFxCatalog(synthetic, 'stereo');
    expect(sections).toHaveLength(1);
    expect(sections[0].principalCategory).toBeNull();
    expect(sections[0].label.startsWith('EXTRA FX — ')).toBe(false);
    expect(sections[0].key).toBe('unclassified:native-hardware-fx');
    const summary = summarizeFxCatalogTaxonomy(synthetic);
    expect(summary.unclassifiedCount).toBe(1);
    expect(summary.byPrincipal['extra-fx']).toBe(0);
  });
});
