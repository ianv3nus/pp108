import { describe, expect, it } from 'vitest';
import {
  auditMasterProductCatalogIntegrity,
  CATALOG_NAVIGATION_CATEGORIES,
  getCatalogItemById,
  getCatalogPackageById,
  getCommercialPackagesForItem,
  getMasterProductCatalogSnapshot,
  getPackageResolvedItems,
  listCatalogItemsByDomain,
  listCatalogItemsByFamily,
  listCatalogItemsByNavigationCategory,
  listCatalogItemsCompatibleWithModel,
} from '../../catalog';

describe('C.A.S.E. Master Product & Content Catalog', () => {
  it('pasa la auditoría de integridad sin errores y cubre todos los registros reales', () => {
    const report = auditMasterProductCatalogIntegrity();
    expect(report.ok).toBe(true);
    expect(report.issues.filter((i) => i.severity === 'error')).toHaveLength(0);
    expect(report.checkedAtCounts.stage4Roms).toBe(8);
    expect(report.checkedAtCounts.machinesWithExpansions).toBe(9);
    expect(report.checkedAtCounts.mixers).toBe(2);
    expect(report.checkedAtCounts.stage5Preamps).toBe(8);
    expect(report.checkedAtCounts.stage5Equalizers).toBe(8);
    expect(report.checkedAtCounts.universalFxActive).toBe(57);
    expect(report.checkedAtCounts.universalFxLegacy).toBe(16);
    expect(report.checkedAtCounts.gelosoEntries).toBe(2);
    expect(report.checkedAtCounts.tapeDspProfiles).toBe(11);
    expect(report.checkedAtCounts.compactCassetteProfiles).toBe(20);
    expect(report.checkedAtCounts.universalModules).toBe(5);
  });

  it('separa arquitectura técnica de organización comercial y preserva inmutabilidad', () => {
    const snapshot = getMasterProductCatalogSnapshot();
    expect(snapshot.readOnly).toBe(true);
    expect(snapshot.preservesExistingBehavior).toBe(true);
    expect(Object.isFrozen(snapshot.families)).toBe(true);
    expect(Object.isFrozen(snapshot.items)).toBe(true);
    expect(Object.isFrozen(snapshot.packages)).toBe(true);

    // Ningún cabezal es intercambiable en Etapa 5
    const heads = listCatalogItemsByDomain('head-assembly');
    expect(heads.length).toBe(9);
    for (const h of heads) {
      expect(h.isInterchangeableStage5).toBe(false);
    }

    // ARIA R504 tiene la misma jerarquía comercial y estructural que YAMAHA MT44,
    // manteniendo isStage4RomMember = false respecto al catálogo cerrado de 8 ROMs de Etapa 4
    const r504 = getCatalogItemById('model:aria-r504')!;
    const mt44 = getCatalogItemById('model:yamaha-mt44')!;
    expect(r504.isStage4RomMember).toBe(false);
    expect(r504.domain).toBe('portastudio-rom');
    expect(r504.familyId).toBe(mt44.familyId);
    expect(r504.commercialDistribution).toBe(mt44.commercialDistribution);
    expect(r504.commercialModel).toBe(mt44.commercialModel);
    expect(r504.eligibleTiers).toEqual(mt44.eligibleTiers);

    // Geloso Etapa 7 disponible universalmente en todas las modalidades comerciales y separado de las ROMs
    const gelosoAmp = getCatalogItemById('fx:geloso-g257-tube-amp')!;
    const gelosoTape = getCatalogItemById('fx:geloso-g257-tape')!;
    expect(gelosoAmp.commercialDistribution).toBe('universal-included');
    expect(gelosoTape.commercialDistribution).toBe('universal-included');
    expect(gelosoAmp.navigationCategory).toBe('amps-speakers-sim');
    expect(gelosoTape.navigationCategory).toBe('tape-saturation-color');
    const gelosoPkgs = getCommercialPackagesForItem('fx:geloso-g257-tube-amp').map((p) => p.packageId);
    expect(gelosoPkgs).toContain('pkg:geloso-extra-fx');
    expect(gelosoPkgs).toContain('pkg:standalone-tascam-244');
    expect(gelosoPkgs).toContain('pkg:case-base');
    expect(gelosoPkgs).toContain('pkg:case-full-full');

    // Categorías definitivas de navegación
    expect(CATALOG_NAVIGATION_CATEGORIES.map((c) => c.label)).toEqual([
      'TAPE SATURATION & COLOR',
      'AMPS & SPEAKERS SIM',
    ]);
    const tapeCatIds = listCatalogItemsByNavigationCategory('tape-saturation-color').map((i) => i.catalogId);
    expect(tapeCatIds).toContain('fx:case-reel-tape');
    expect(tapeCatIds).toContain('fx:geloso-g257-tape');
    expect(tapeCatIds).not.toContain('fx:geloso-g257-tube-amp');
    const ampCatIds = listCatalogItemsByNavigationCategory('amps-speakers-sim').map((i) => i.catalogId);
    expect(ampCatIds).toContain('fx:geloso-g257-tube-amp');
    expect(ampCatIds).not.toContain('fx:geloso-g257-tape');
    expect(ampCatIds).not.toContain('fx:case-reel-tape');
  });

  it('diferencia referencia histórica de decisión deliberada de diseño C.A.S.E.', () => {
    const cutec = getCatalogItemById('model:cutec-mr402')!;
    expect(cutec.emulationRecord.hasHistoricalHardwareReference).toBe(true);
    expect(cutec.emulationRecord.historicalReference.length).toBeGreaterThan(0);
    expect(cutec.emulationRecord.caseDesignDecision.length).toBeGreaterThan(0);
    expect(cutec.emulationRecord.preservesDeliberateAdaptation).toBe(true);

    const reelTape = getCatalogItemById('fx:case-reel-tape')!;
    expect(reelTape.emulationRecord.caseDesignDecision).toContain('A80 RC');
  });

  it('resuelve paquetes comerciales, placeholders futuros y compatibilidad por modelo', () => {
    const fullItems = getPackageResolvedItems('pkg:case-full-full');
    expect(fullItems.every((i) => i.availableNow)).toBe(true);

    const extraFxItems = getPackageResolvedItems('pkg:extra-fx');
    expect(extraFxItems).toHaveLength(57);
    expect(extraFxItems.every((i) => i.availableNow)).toBe(true);

    const gelosoExtraFxItems = getPackageResolvedItems('pkg:geloso-extra-fx');
    expect(gelosoExtraFxItems).toHaveLength(2);
    expect(gelosoExtraFxItems.every((i) => i.availableNow)).toBe(true);

    const futureGeloso = getCatalogPackageById('pkg:geloso-standalone-family')!;
    expect(futureGeloso.status).toBe('draft-future');
    const futureTapeDelays = listCatalogItemsByFamily('tape-delays-echoes');
    expect(futureTapeDelays.some((i) => i.implementationStatus === 'planned-slot')).toBe(true);
    expect(futureTapeDelays.some((i) => i.catalogId === 'native-fx:yamaha-mm30-bbd-echo')).toBe(true);

    const compat244 = listCatalogItemsCompatibleWithModel('tascam-244');
    expect(compat244.some((i) => i.catalogId === 'fx:proco-rat')).toBe(true);
    expect(compat244.some((i) => i.catalogId === 'native-fx:clarion-xa5500-echo')).toBe(false);

    // Todos los modelos, mixers, accesorios y FX nativos llevan año entre paréntesis
    for (const domain of [
      'portastudio-rom',
      'expansion-recorder',
      'modular-mixer',
      'hardware-accessory',
      'native-effect',
    ] as const) {
      for (const item of listCatalogItemsByDomain(domain)) {
        expect(item.displayName).toMatch(/\(\d{4}\)/);
      }
    }
    expect(getCatalogPackageById('pkg:standalone-teac-144')?.name).toBe('TEAC 144 (1979) (Standalone)');
    expect(getCatalogPackageById('pkg:standalone-tascam-244')?.name).toBe('TASCAM 244 (1982) (Standalone)');
    expect(getCatalogPackageById('pkg:standalone-tascam-246')?.name).toBe('TASCAM 246 (1985) (Standalone)');
    expect(getCatalogPackageById('pkg:standalone-fostex-250')?.name).toBe('FOSTEX 250 (1981) (Standalone)');
    expect(getCatalogPackageById('pkg:standalone-yamaha-mt44')?.name).toBe('YAMAHA MT44 (1983) (Standalone)');

    // Normalización C.A.S.E. EMPTY -> C.A.S.E. BASE y matriz definitiva de case-reel-tape
    const basePkg = getCatalogPackageById('pkg:case-base')!;
    expect(basePkg.name).toBe('C.A.S.E. BASE');
    expect(getCatalogPackageById('pkg:case-empty')?.packageId).toBe('pkg:case-base');
    const baseItems = getPackageResolvedItems('pkg:case-base');
    expect(baseItems).toHaveLength(45);
    expect(baseItems.some((i) => i.catalogId === 'fx:case-reel-tape')).toBe(true);
    expect(baseItems.some((i) => i.catalogId === 'fx:geloso-g257-tape')).toBe(true);
    expect(baseItems.some((i) => i.catalogId === 'fx:geloso-g257-tube-amp')).toBe(true);
    expect(baseItems.some((i) => i.catalogId === 'fx:proco-rat')).toBe(true);
    expect(getPackageResolvedItems('pkg:case-empty').map((i) => i.catalogId)).toEqual(
      baseItems.map((i) => i.catalogId)
    );
    expect(fullItems.some((i) => i.catalogId === 'fx:case-reel-tape')).toBe(true);

    const reelTapePkgs = getCommercialPackagesForItem('fx:case-reel-tape');
    expect(reelTapePkgs.some((p) => p.packageId === 'pkg:case-base')).toBe(true);
    expect(reelTapePkgs.some((p) => p.packageId === 'pkg:case-full-full')).toBe(true);
    expect(reelTapePkgs.some((p) => p.tier === 'standalone-model')).toBe(false);
    expect(getCatalogItemById('fx:case-reel-tape')?.eligibleTiers).toEqual([
      'case-base',
      'case-full-full',
      'three-machine-combo',
    ]);

    // Limpieza comercial: pkg:bundle-modular-r504-mtr642 eliminado sin afectar compatibilidad técnica
    const snapshot = getMasterProductCatalogSnapshot();
    expect(getCatalogPackageById('pkg:bundle-modular-r504-mtr642')).toBeUndefined();
    expect(snapshot.packages).toHaveLength(18);
    expect(snapshot.packages.some((p) => p.packageId === 'pkg:bundle-modular-r504-mtr642')).toBe(false);
    expect(snapshot.packages.some((p) => p.packageId === 'pkg:standalone-mtr-642')).toBe(false);

    const standaloneAria = getCatalogPackageById('pkg:standalone-aria-r504')!;
    expect(standaloneAria.tier).toBe('standalone-model');
    expect(standaloneAria.includedCatalogIds).toContain('model:aria-r504');
    expect(standaloneAria.includedCatalogIds).not.toContain('mixer:mtr-642');

    const mtrItem = getCatalogItemById('mixer:mtr-642')!;
    const mm30Item = getCatalogItemById('mixer:yamaha-mm30')!;
    expect(mtrItem.domain).toBe(mm30Item.domain);
    expect(mtrItem.familyId).toBe(mm30Item.familyId);
    expect(mtrItem.origin).toBe(mm30Item.origin);
    expect(mtrItem.commercialDistribution).toBe(mm30Item.commercialDistribution);
    expect(mtrItem.commercialModel).toBe(mm30Item.commercialModel);
    expect(mtrItem.eligibleTiers).toEqual(mm30Item.eligibleTiers);
    expect(mtrItem.belongsToModelIds).toEqual([]);
    expect(mtrItem.compatibleHostIds).toContain('aria-r504');
    expect(mtrItem.compatibleHostIds).toContain('yamaha-mt44');
  });
});

