import { describe, expect, it } from 'vitest';
import {
  CompactCassetteLibraryRegistry,
  defaultCompactCassetteLibrary,
  getDspApplicationParamsForCompactCassette,
  isExcludedFromCompactCassetteLibrary,
  ROM_DEFAULT_CASSETTE_SELECTIONS,
  validateCompactCassetteProfile,
  type CompactCassetteProfile,
} from '../../cassette/CompactCassetteLibrary';
import {
  createCassetteState,
  SparseTapeMedium,
} from '../../cassette/Cassette';
import {
  exportPortableCassettePackage,
  inspectCassetteProfileAvailability,
  normalizeCassetteBundleForSpeed,
  parsePortableCassettePackage,
} from '../../cassette/CassetteLibrary';
import { GELOSO_FAMILY_EFFECT_TYPES } from '../../dsp/effects/GelosoFamilyManifest';
import { MagneticTapeStage } from '../../dsp/tape/MagneticTapeStage';
import {
  SELECTABLE_TAPE_FORMULATIONS,
  TAPE_PROFILES,
} from '../../dsp/tape/TapeProfiles';
import { AudioEngine } from '../../engine/AudioEngine';
import { defaultRomRegistry } from '../../machines/rom/RomRegistry';
import { INITIAL_ROM_MACHINE_IDS } from '../../machines/rom/RomTypes';
import { param } from '../../machines/Machine';
import {
  exportPortableSessionPackage,
  parsePortableSessionPackage,
} from '../../session/SessionPersistence';

describe('ETAPA 8 — Biblioteca Ampliada de Compact Cassette', () => {
  it('1. Mantiene inventario íntegro, IDs estables, fuentes trazables y exclusión estricta de no-cassettes y Geloso', () => {
    const all = defaultCompactCassetteLibrary.listAll();
    expect(all.length).toBeGreaterThanOrEqual(20);

    const ids = new Set<string>();
    for (const prof of all) {
      expect(ids.has(prof.id)).toBe(false);
      ids.add(prof.id);
      expect(prof.mediumType).toBe('compact-cassette');
      expect(prof.physicalSpecs.tapeWidthMm.value).toBe(3.81);
      expect(prof.sources.length).toBeGreaterThan(0);
      expect(prof.profileVersion).toBeGreaterThanOrEqual(1);
      expect(validateCompactCassetteProfile(prof).valid).toBe(true);
    }

    // Exclusiones obligatorias: Akai MK20 1/2" y los dos efectos Geloso
    expect(isExcludedFromCompactCassetteLibrary('akai-mk20-oxide')).toBe(true);
    expect(defaultCompactCassetteLibrary.has('akai-mk20-oxide')).toBe(false);
    for (const gelosoId of GELOSO_FAMILY_EFFECT_TYPES) {
      expect(isExcludedFromCompactCassetteLibrary(gelosoId)).toBe(true);
      expect(defaultCompactCassetteLibrary.has(gelosoId)).toBe(false);
    }

    // Generaciones y modelos diferenciados (no agrupados bajo un mismo perfil)
    expect(defaultCompactCassetteLibrary.has('tdk-sa')).toBe(true);
    expect(defaultCompactCassetteLibrary.has('tdk-sa-x')).toBe(true);
    expect(defaultCompactCassetteLibrary.has('maxell-udxl-ii')).toBe(true);
    expect(defaultCompactCassetteLibrary.has('maxell-xl-ii')).toBe(true);
    expect(defaultCompactCassetteLibrary.has('maxell-xl-iis')).toBe(true);
    expect(defaultCompactCassetteLibrary.has('tdk-d')).toBe(true);
    expect(defaultCompactCassetteLibrary.has('tdk-ad')).toBe(true);
    expect(defaultCompactCassetteLibrary.has('sony-chf')).toBe(true);
    expect(defaultCompactCassetteLibrary.has('sony-hf-s')).toBe(true);
    expect(defaultCompactCassetteLibrary.has('tdk-ma')).toBe(true);
    expect(defaultCompactCassetteLibrary.has('tdk-ma-r')).toBe(true);

    // Control de duplicados y rechazo de perfiles prohibidos
    const reg = new CompactCassetteLibraryRegistry([all[0]]);
    expect(() => reg.register(all[0])).toThrow(/duplicado/i);
    expect(() =>
      reg.register({
        ...all[0],
        id: 'akai-mk20-oxide',
      })
    ).toThrow(/prohibido/i);
    expect(() =>
      reg.register({
        ...all[0],
        id: 'geloso-g257-tape',
      })
    ).toThrow(/prohibido/i);
    expect(() =>
      reg.register({
        ...all[0],
        id: 'reel-quarter-inch',
        mediumType: 'open-reel' as unknown as 'compact-cassette',
      })
    ).toThrow(/compact-cassette/i);
  });

  it('2. Permite extensibilidad futura (nuevo fabricante, modelo, categoría y versionado) sin auto-habilitar en ROMs', () => {
    const customReg = new CompactCassetteLibraryRegistry(defaultCompactCassetteLibrary.listAll());
    const futureProfile: CompactCassetteProfile = {
      id: 'experimental-cobalt-2027',
      profileVersion: 1,
      mediumType: 'compact-cassette',
      manufacturer: 'Fabricante Futuro',
      commercialModel: 'Proto-X',
      shortName: 'Proto-X',
      displayName: 'Fabricante Futuro Proto-X (Categoría Experimental)',
      formulationCategory: 'experimental-nextgen',
      formulationLabel: 'Formulación experimental de demostración',
      generation: 'Futuro',
      productionPeriod: 'Pendiente',
      tapeEqMicroseconds: 70,
      shellColor: '#111111',
      labelAccent: '#44aa88',
      dspProfileId: 'tdk-sa',
      dspCalibrationTrimDb: 0,
      dspBiasTrimOffset: 0,
      dspMappingStatus: 'PENDING',
      dspMappingNote: 'Prueba de extensibilidad.',
      physicalSpecs: {
        tapeWidthMm: param(3.81, 'VERIFIED', 'IEC 60094'),
        baseFilmMaterial: param(null, 'PENDING', 'Pendiente'),
        nominalThicknessMicronsC60: param(null, 'PENDING', 'Pendiente'),
        nominalThicknessMicronsC90: param(null, 'PENDING', 'Pendiente'),
        shellConstruction: param(null, 'PENDING', 'Pendiente'),
        recommendedLengths: ['C-60'],
        avoidedLengths: ['C-120'],
      },
      magneticSpecs: defaultCompactCassetteLibrary.getById('tdk-sa')!.magneticSpecs,
      documentedConditions: 'Pendiente de evaluación por máquina.',
      verificationStatus: 'PENDING',
      sources: defaultCompactCassetteLibrary.getById('tdk-sa')!.sources,
      notes: 'Valida arquitectura abierta sin modificar ninguna ROM.',
    };

    customReg.register(futureProfile);
    expect(customReg.listManufacturers()).toContain('Fabricante Futuro');
    expect(customReg.listCategories()).toContain('experimental-nextgen');

    // No se auto-habilita en ninguna de las 8 ROMs
    for (const machineId of INITIAL_ROM_MACHINE_IDS) {
      const ev = customReg.evaluateCompatibility('experimental-cobalt-2027', machineId);
      expect(ev.status).toBe('PENDING_VERIFICATION');
      expect(ev.isSelectable).toBe(false);
    }

    // Actualización versionada permitida cuando profileVersion > versión anterior
    customReg.register({ ...futureProfile, profileVersion: 2 }, { allowVersionUpgrade: true });
    expect(customReg.getById('experimental-cobalt-2027')?.profileVersion).toBe(2);
    expect(() =>
      customReg.register({ ...futureProfile, profileVersion: 2 }, { allowVersionUpgrade: true })
    ).toThrow(/duplicado/i);
  });

  it('3. Diferencia Nivel A (selección inicial de cada ROM) de Nivel B (biblioteca global ampliada) sin atribuciones inventadas', () => {
    const globalCount = defaultCompactCassetteLibrary.size();
    for (const machineId of INITIAL_ROM_MACHINE_IDS) {
      const sel = ROM_DEFAULT_CASSETTE_SELECTIONS[machineId];
      expect(sel).toBeDefined();
      expect(sel.sources.length).toBeGreaterThan(0);

      const defaults = defaultCompactCassetteLibrary.getDefaultProfilesForRom(machineId);
      const additional = defaultCompactCassetteLibrary.getAdditionalProfilesForRom(machineId);

      // Nivel A siempre es un subconjunto estricto de Nivel B
      expect(defaults.length).toBeGreaterThanOrEqual(2);
      expect(defaults.length).toBeLessThan(globalCount);
      expect(defaults.length + additional.length).toBe(globalCount);

      // Todos los defaults existen en la biblioteca global
      for (const p of defaults) {
        expect(defaultCompactCassetteLibrary.has(p.id)).toBe(true);
      }

      // Verificación honesta: Clarion 5500 no atribuye recomendación de marca al manual
      if (machineId === 'clarion-5500') {
        expect(sel.manualRecommendationKind).toBe('pending-manual-evidence');
        expect(sel.pendingEvidenceNote).toBeDefined();
      }
      // TEAC 144 y Yamaha MT44 recomiendan formulación genérica CrO2 / Type II
      if (machineId === 'teac-144' || machineId === 'yamaha-mt44') {
        expect(sel.manualRecommendationKind).toBe('manual-generic-formulation');
      }
      // CUTEC MR402 respaldado por documentación técnica de época (E&MM junio 1983)
      if (machineId === 'cutec-mr402') {
        expect(sel.manualRecommendationKind).toBe('period-documentation');
      }
    }
  });

  it('4. Evalúa la matriz individual perfil × 8 ROMs bloqueando Metal Type IV y marcando pendientes con rigor', () => {
    const matrix = defaultCompactCassetteLibrary.getCompatibilityMatrix();
    const totalProfiles = defaultCompactCassetteLibrary.size();
    expect(Object.keys(matrix)).toHaveLength(totalProfiles);

    for (const machineId of INITIAL_ROM_MACHINE_IDS) {
      // TDK SA compatible en Type II documentados; con nota de limitación documental en Clarion 5500
      const saEval = matrix['tdk-sa'][machineId];
      expect(saEval.isSelectable).toBe(true);
      expect(saEval.status).toBe(
        machineId === 'clarion-5500' ? 'COMPATIBLE_WITH_LIMITATIONS' : 'COMPATIBLE'
      );

      // Type I (120 µs) en deck fijo High Bias (70 µs): COMPATIBLE_WITH_LIMITATIONS con razones reales
      const chfEval = matrix['sony-chf'][machineId];
      expect(chfEval.status).toBe('COMPATIBLE_WITH_LIMITATIONS');
      expect(chfEval.limitations.length).toBeGreaterThanOrEqual(3);

      // Type III Ferrochrome: PENDING_VERIFICATION (no forzado como compatible)
      const fecrEval = matrix['sony-fecr'][machineId];
      expect(fecrEval.status).toBe('PENDING_VERIFICATION');
      expect(fecrEval.isSelectable).toBe(false);

      // Type IV Metal: NOT_COMPATIBLE en los 8 Portastudios de bias fijo Type II
      for (const metalId of ['tdk-ma', 'tdk-ma-r', 'maxell-mx']) {
        const metalEval = matrix[metalId][machineId];
        expect(metalEval.status).toBe('NOT_COMPATIBLE');
        expect(metalEval.isSelectable).toBe(false);
      }

      // Modelos sin medición de banco: PENDING_VERIFICATION
      expect(matrix['maxell-xl-ii'][machineId].status).toBe('PENDING_VERIFICATION');
      expect(matrix['denon-hd6'][machineId].status).toBe('PENDING_VERIFICATION');

      // Ningún perfil NOT_COMPATIBLE aparece en la lista seleccionable
      const selectable = defaultCompactCassetteLibrary.getSelectableProfilesForRom(machineId);
      expect(
        selectable.some((p) => matrix[p.id][machineId].status === 'NOT_COMPATIBLE')
      ).toBe(false);

      // Cabezales de las 8 ROMs permanecen estrictamente inmutables
      expect(defaultRomRegistry.canExchangeRomHead(machineId)).toBe(false);
    }
  });

  it('5. Aplica perfiles diferenciados en AudioEngine, bloquea incompatibles y preserva paridad DSP sin duplicar motores', () => {
    const engine = new AudioEngine(undefined, { machineId: 'tascam-244' });
    engine.insertNewBlankCassette({
      label: 'Stage 8 Cassette Test',
      formulationId: 'tdk-sa',
      lengthCode: 'C-60',
    });

    // Bloquea Type IV Metal incompatible
    const metalRes = engine.setCompactCassetteProfile('tdk-ma');
    expect(metalRes.applied).toBe(false);
    expect(metalRes.evaluation?.status).toBe('NOT_COMPATIBLE');

    // Bloquea Type III pendiente no seleccionable
    const fecrRes = engine.setCompactCassetteProfile('sony-fecr');
    expect(fecrRes.applied).toBe(false);
    expect(fecrRes.evaluation?.status).toBe('PENDING_VERIFICATION');

    // Aplica modelo adicional de la biblioteca global (BASF Chrome Super II)
    const basfRes = engine.setCompactCassetteProfile('basf-chrome-super-ii');
    expect(basfRes.applied).toBe(true);
    const afterBasf = engine.getSnapshot().cassette;
    expect(afterBasf.cassetteProfileId).toBe('basf-chrome-super-ii');
    expect(afterBasf.recordedCalibrationTrimDb).toBe(-0.9);

    // Aplica TDK SA-X (generación distinta a TDK SA) y verifica parámetros DSP diferenciados
    const saxRes = engine.setCompactCassetteProfile('tdk-sa-x');
    expect(saxRes.applied).toBe(true);
    const afterSax = engine.getSnapshot().cassette;
    expect(afterSax.cassetteProfileId).toBe('tdk-sa-x');
    expect(afterSax.recordedCalibrationTrimDb).toBe(0.6);

    // Verifica diferencia audible real en MagneticTapeStage (sensibilidad/bias distintos, no normalizados)
    const basfProf = defaultCompactCassetteLibrary.getById('basf-chrome-super-ii')!;
    const saxProf = defaultCompactCassetteLibrary.getById('tdk-sa-x')!;
    const basfDsp = getDspApplicationParamsForCompactCassette(basfProf);
    const saxDsp = getDspApplicationParamsForCompactCassette(saxProf);

    const stageA = new MagneticTapeStage(48000);
    const stageB = new MagneticTapeStage(48000);
    stageA.configure(basfDsp.dspProfileId, basfDsp.biasTrim, 1.0, 70, basfDsp.calibrationTrimDb);
    stageB.configure(saxDsp.dspProfileId, saxDsp.biasTrim, 1.0, 70, saxDsp.calibrationTrimDb);

    let energyA = 0;
    let energyB = 0;
    for (let i = 0; i < 512; i++) {
      const s = 0.08 * Math.sin((2 * Math.PI * 1000 * i) / 48000);
      const yA = stageA.processRecordSample(s);
      const yB = stageB.processRecordSample(s);
      energyA += yA * yA;
      energyB += yB * yB;
    }
    expect(Math.abs(energyA - energyB)).toBeGreaterThan(1e-4);

    // Mixdown offline válido con perfil de biblioteca ampliada
    const mix = engine.renderStereoMixdown('Stage 8 Offline Mixdown');
    expect(mix.wavBlob.size).toBeGreaterThan(44);
  });

  it('6. Verifica persistencia portátil, retrocompatibilidad y recuperación no destructiva ante perfil ausente', () => {
    const engine = new AudioEngine(undefined, { machineId: 'tascam-246' });
    engine.insertNewBlankCassette({
      label: 'Stage 8 Portable Test',
      formulationId: 'tdk-sa',
      lengthCode: 'C-60',
      cassetteProfileId: 'fuji-fr-ii',
    });

    // Exportar / importar sesión portátil preservando cassetteProfileId y trims
    const pkg = exportPortableSessionPackage(
      engine.getSnapshot().session,
      engine.getCassetteBundle()
    );
    const parsed = parsePortableSessionPackage(pkg);
    expect(parsed.cassette?.state.cassetteProfileId).toBe('fuji-fr-ii');
    expect(parsed.cassette?.state.recordedCalibrationTrimDb).toBe(-0.2);

    // Retrocompatibilidad: cassette antiguo sin cassetteProfileId se resuelve por formulationId
    const legacyState = createCassetteState({
      id: 'cas-legacy-no-profid',
      label: 'Legacy Cassette',
      formulationId: 'tdk-sa',
      lengthCode: 'C-60',
    });
    delete legacyState.cassetteProfileId;
    const legacyResolved = inspectCassetteProfileAvailability(legacyState);
    expect(legacyResolved.status).toBe('resolved');
    expect(legacyResolved.profile?.id).toBe('tdk-sa');

    // Recuperación no destructiva si el perfil referenciado ya no existe en la biblioteca
    const missingBundle = {
      state: {
        ...engine.getCassetteBundle().state,
        cassetteProfileId: 'removed-historic-tape-1999',
        recordedBiasTrim: 0.57,
        recordedCalibrationTrimDb: 0.85,
      },
      sampleRate: 48000,
      chunks: [],
      updatedAtMs: Date.now(),
    };
    const normalized = normalizeCassetteBundleForSpeed(missingBundle);
    expect(normalized.state.cassetteProfileId).toBe('removed-historic-tape-1999');
    expect(normalized.state.formulationId).toBe('maxell-udxl-ii');
    expect(normalized.state.recordedBiasTrim).toBe(0.57);
    expect(normalized.state.recordedCalibrationTrimDb).toBe(0.85);
    expect(normalized.state.missingCassetteProfileSnapshot?.profileId).toBe(
      'removed-historic-tape-1999'
    );

    // Paquete portátil de cassette individual también preserva snapshot ausente
    const tape = new SparseTapeMedium(normalized.state.totalLengthMeters, 0.09525, 48000, 4);
    const cassetteJson = exportPortableCassettePackage(normalized.state, tape, 48000);
    const parsedCassette = parsePortableCassettePackage(cassetteJson);
    expect(parsedCassette.state.cassetteProfileId).toBe('removed-historic-tape-1999');
    expect(parsedCassette.state.missingCassetteProfileSnapshot?.profileId).toBe(
      'removed-historic-tape-1999'
    );
  });

  it('7. Preserva intactos SELECTABLE_TAPE_FORMULATIONS y los valores base de TAPE_PROFILES (Etapas 1–7)', () => {
    expect(SELECTABLE_TAPE_FORMULATIONS).toHaveLength(7);
    expect(TAPE_PROFILES['tdk-sa'].mol315HzOver0VuDb.value).toBe(4.5);
    expect(TAPE_PROFILES['tdk-sa'].sol10kHzOver0VuDb.value).toBe(-3.5);
    expect(TAPE_PROFILES['maxell-udxl-ii'].tapeEqMicroseconds).toBe(70);
    expect(TAPE_PROFILES['sony-chf'].tapeType).toBe('I');
    expect(TAPE_PROFILES['sony-chf'].tapeEqMicroseconds).toBe(120);
  });
});
