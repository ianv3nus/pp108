import { describe, expect, it } from 'vitest';
import {
  inspectCassetteProfileAvailability,
} from '../../cassette/CassetteLibrary';
import {
  defaultCompactCassetteLibrary,
  getDspApplicationParamsForCompactCassette,
  isExcludedFromCompactCassetteLibrary,
} from '../../cassette/CompactCassetteLibrary';
import { defaultInstallableEffectRegistry } from '../../dsp/effects/EffectArchitecture';
import {
  GELOSO_FAMILY_EFFECT_TYPES,
  GELOSO_G257_TAPE_NAME,
  GELOSO_G257_TAPE_TYPE,
  GELOSO_G257_TUBE_AMP_MOD_NAME,
  GELOSO_G257_TUBE_AMP_MOD_TYPE,
  getGelosoEffectCommercialDistribution,
  inspectGelosoSessionState,
  isGelosoFamilyEffectType,
  verifyGelosoIndependenceFromLevel3AndStage6,
  verifyGelosoSeparationFromRoms,
} from '../../dsp/effects/GelosoFamilyManifest';
import {
  ensureBuiltinUniversalProcessorsRegistered,
  getDefaultParamsForProcessor,
  getProcessorDescriptor,
  UniversalDspProcessorInstance,
} from '../../dsp/effects/UniversalProcessorCatalog';
import {
  DspProcessorRegistry,
  universalProcessorRegistry,
} from '../../dsp/effects/ProcessorRegistry';
import { AudioEngine } from '../../engine/AudioEngine';
import { WorkletProcessorCore } from '../../engine/WorkletProcessorCore';
import { defaultComponentRegistry } from '../../machines/components/InterchangeableComponentRegistry';
import { defaultRomRegistry } from '../../machines/rom/RomRegistry';
import { INITIAL_ROM_MACHINE_IDS } from '../../machines/rom/RomTypes';
import { TASCAM_244_CAPABILITIES } from '../../machines/tascam244/Tascam244Config';
import {
  BUILTIN_UNIVERSAL_MODULE_IDS,
  defaultUniversalModuleRegistry,
  UNIVERSAL_MODULE_CALIBRATION_OSCILLATOR,
} from '../../modules/BuiltinUniversalModules';
import {
  UniversalRoutingEngine,
  createDefaultUniversalRoutingConfig,
} from '../../routing/UniversalRoutingEngine';
import {
  createDefaultAutomationState,
  evaluateAutomationLaneAt,
  listAutomatableTargetsForSession,
  upsertAutomationPoint,
  type CaseAutomationState,
} from '../../session/CaseAutomation';
import {
  exportPortableSessionPackage,
  parsePortableSessionPackage,
} from '../../session/SessionPersistence';
import { inspectSessionEffectCompatibility } from '../../session/Session';

const SR = 48000;

describe('ETAPA 9 — Validación Integral Transversal de C.A.S.E. (Etapas 1 a 8)', () => {
  it('1. Verifica la coherencia global de las 8 ROMs, cabezales inmutables y contratos de Etapas 4 a 8', () => {
    ensureBuiltinUniversalProcessorsRegistered();

    expect(INITIAL_ROM_MACHINE_IDS).toEqual([
      'teac-144',
      'tascam-244',
      'tascam-246',
      'fostex-250',
      'fostex-x15',
      'yamaha-mt44',
      'clarion-5500',
      'cutec-mr402',
    ]);

    for (const romId of INITIAL_ROM_MACHINE_IDS) {
      const rom = defaultRomRegistry.getRom(romId);
      expect(rom).toBeDefined();
      expect(defaultRomRegistry.canExchangeRomHead(romId)).toBe(false);
      expect(rom!.heads.componentId).toBe(`heads:${romId}`);
    }

    // 16 componentes PRE/EQ intercambiables (8 PRE + 8 EQ)
    const allComponents = defaultComponentRegistry.listComponents();
    const preCount = defaultComponentRegistry.listComponents('preamp').length;
    const eqCount = defaultComponentRegistry.listComponents('equalizer').length;
    expect(preCount).toBeGreaterThanOrEqual(8);
    expect(eqCount).toBeGreaterThanOrEqual(8);
    expect(allComponents.length).toBeGreaterThanOrEqual(16);

    // 5 módulos universales (Etapa 6)
    expect(BUILTIN_UNIVERSAL_MODULE_IDS).toHaveLength(5);
    for (const modId of BUILTIN_UNIVERSAL_MODULE_IDS) {
      expect(defaultUniversalModuleRegistry.hasModule(modId)).toBe(true);
    }

    // 2 efectos Geloso exactos (Etapa 7) con nombres oficiales literales
    expect(GELOSO_FAMILY_EFFECT_TYPES).toEqual([
      GELOSO_G257_TUBE_AMP_MOD_TYPE,
      GELOSO_G257_TAPE_TYPE,
    ]);
    expect(getProcessorDescriptor(GELOSO_G257_TUBE_AMP_MOD_TYPE).name).toBe(
      'GELOSO G-257 TUBE AMP MOD'
    );
    expect(getProcessorDescriptor(GELOSO_G257_TAPE_TYPE).name).toBe(
      'GELOSO G-257 TAPE (1962-1964)'
    );
    const romDefs = INITIAL_ROM_MACHINE_IDS.map((id) => defaultRomRegistry.getRom(id)!);
    expect(verifyGelosoSeparationFromRoms(romDefs).ok).toBe(true);
    expect(
      verifyGelosoIndependenceFromLevel3AndStage6(
        defaultInstallableEffectRegistry,
        BUILTIN_UNIVERSAL_MODULE_IDS
      ).ok
    ).toBe(true);
    for (const gType of GELOSO_FAMILY_EFFECT_TYPES) {
      expect(getGelosoEffectCommercialDistribution(gType)).toBe('case-full');
    }

    // Biblioteca ampliada Compact Cassette (Etapa 8) sin Akai MK20 ni Geloso
    const cassettes = defaultCompactCassetteLibrary.listAll();
    expect(cassettes.length).toBeGreaterThanOrEqual(20);
    expect(isExcludedFromCompactCassetteLibrary('akai-mk20-oxide')).toBe(true);
    expect(defaultCompactCassetteLibrary.has('akai-mk20-oxide')).toBe(false);
    for (const gType of GELOSO_FAMILY_EFFECT_TYPES) {
      expect(isExcludedFromCompactCassetteLibrary(gType)).toBe(true);
      expect(defaultCompactCassetteLibrary.has(gType)).toBe(false);
    }
  });

  it('2. Ciclo integral de sesión: ROM + PRE/EQ + Módulo Universal + Geloso multi-instancia + Cassette ampliado + Automatización + Export/Import + Recuperación', () => {
    ensureBuiltinUniversalProcessorsRegistered();

    // Arrancar en TASCAM 244 a 48 kHz
    const engine = new AudioEngine(undefined, { machineId: 'tascam-244' });
    expect(engine.getSnapshot().session.machineId).toBe('tascam-244');

    // Cambiar PRE y EQ de canal 1 a componentes de TEAC 144 (coexistencia transversal Etapa 5)
    expect(engine.installChannelPreamp(0, 'teac-144').ok).toBe(true);
    expect(engine.installChannelEq(0, 'teac-144').ok).toBe(true);

    // Verificar bloqueo de EQ virtual en CUTEC MR402 sin autorización explícita
    const mr402Engine = new AudioEngine(undefined, { machineId: 'cutec-mr402' });
    expect(mr402Engine.installChannelEq(0, 'tascam-244').ok).toBe(false);
    expect(
      mr402Engine.installChannelEq(0, 'tascam-244', {
        connectionMode: 'virtual-external-insert',
      }).ok
    ).toBe(true);
    mr402Engine.dispose();

    // Verificar que las cabezas magnéticas siguen inmutables
    expect(defaultRomRegistry.canExchangeRomHead('tascam-244')).toBe(false);

    // Seleccionar perfil ampliado Compact Cassette (Etapa 8) con verificación de compatibilidad
    const saXCompat = defaultCompactCassetteLibrary.evaluateCompatibility(
      'tdk-sa-x',
      'tascam-244'
    );
    expect(saXCompat.isSelectable).toBe(true);
    const metalCompat = defaultCompactCassetteLibrary.evaluateCompatibility(
      'tdk-ma',
      'tascam-244'
    );
    expect(metalCompat.isSelectable).toBe(false);
    const feCrCompat = defaultCompactCassetteLibrary.evaluateCompatibility(
      'sony-fecr',
      'tascam-244'
    );
    expect(feCrCompat.status).toBe('PENDING_VERIFICATION');

    const saXDsp = getDspApplicationParamsForCompactCassette(
      defaultCompactCassetteLibrary.getById('tdk-sa-x')!
    );
    expect(saXDsp).not.toBeNull();
    engine.insertNewBlankCassette({
      label: 'TDK SA-X Stage 9',
      formulationId: 'tdk-sa',
      lengthCode: 'C-60',
    });
    const saxRes = engine.setCompactCassetteProfile('tdk-sa-x');
    expect(saxRes.applied).toBe(true);

    // Activar módulo universal Calibration Oscillator (Etapa 6) en la sesión activa
    expect(
      engine.setUniversalModuleEnabled(UNIVERSAL_MODULE_CALIBRATION_OSCILLATOR, true).ok
    ).toBe(true);
    expect(
      engine.setUniversalModuleParameters(UNIVERSAL_MODULE_CALIBRATION_OSCILLATOR, {
        frequencyHz: 1000,
        levelDb: -20,
      }).ok
    ).toBe(true);

    // Montar ambos efectos Geloso simultáneamente (multi-instancia: canal 1 + master)
    const cfg = structuredClone(engine.getSnapshot().universalRouting);
    const ch1PostSlot = cfg.processorSlots.find((s) => s.id === 'slot-ch1-posteq-1')!;
    ch1PostSlot.processorType = GELOSO_G257_TUBE_AMP_MOD_TYPE;
    ch1PostSlot.label = GELOSO_G257_TUBE_AMP_MOD_NAME;
    ch1PostSlot.bypassed = false;
    ch1PostSlot.params = {
      ...getDefaultParamsForProcessor(GELOSO_G257_TUBE_AMP_MOD_TYPE),
      circuit: 1,
      gain: 0.6,
    };
    const masterSlot = cfg.processorSlots.find((s) => s.id === 'slot-master-3')!;
    masterSlot.processorType = GELOSO_G257_TAPE_TYPE;
    masterSlot.label = GELOSO_G257_TAPE_NAME;
    masterSlot.bypassed = false;
    masterSlot.params = {
      ...getDefaultParamsForProcessor(GELOSO_G257_TAPE_TYPE),
      recordLevelDb: 0,
      playbackLevelDb: 0,
    };
    engine.updateUniversalRouting(cfg);

    // Verificar contrato de automatización (Etapa 3) con targets consola + Geloso
    const targets = listAutomatableTargetsForSession(
      engine.getSnapshot().session,
      engine.getHardwareConfig()
    );
    expect(targets.some((t) => t.target === 'ch:1:fader')).toBe(true);
    expect(
      targets.some(
        (t) =>
          t.target.startsWith('fx:slot-ch1-posteq-1:') &&
          (t.meta.label.includes('GELOSO G-257 TUBE AMP MOD') ||
            t.meta.group?.includes('GELOSO G-257 TUBE AMP MOD'))
      )
    ).toBe(true);
    expect(
      targets.some(
        (t) =>
          t.target.startsWith('fx:slot-master-3:') &&
          (t.meta.label.includes('GELOSO G-257 TAPE (1962-1964)') ||
            t.meta.group?.includes('GELOSO G-257 TAPE (1962-1964)'))
      )
    ).toBe(true);

    let autoState: CaseAutomationState = {
      ...createDefaultAutomationState(),
      enabled: true,
      globalMode: 'write',
    };
    autoState = upsertAutomationPoint(autoState, 'ch:1:fader', 0, 0.25);
    autoState = upsertAutomationPoint(autoState, 'ch:1:fader', 1.0, 0.75);
    expect(evaluateAutomationLaneAt(autoState.lanes[0], 0.5)).toBeCloseTo(0.5, 2);
    autoState = { ...autoState, globalMode: 'read' };
    expect(autoState.globalMode).toBe('read');

    // Escribir 0.5 s de tono 1 kHz real en pista 1 y ejecutar mixdown offline 48 kHz
    const toneLen = Math.floor(SR * 0.5);
    const toneBuf = new Float32Array(toneLen);
    for (let i = 0; i < toneLen; i++) {
      toneBuf[i] = 0.2 * Math.sin((2 * Math.PI * 1000 * i) / SR);
    }
    engine.getTapeMedium().writeBlock(0, 0, toneBuf);
    const mixdown = engine.renderStereoMixdown('Stage 9 Integral Offline Mixdown');
    expect(mixdown.wavBlob.size).toBeGreaterThan(44);
    expect(mixdown.externalSupport.sampleRate).toBe(SR);

    // Exportar paquete JSON portátil y reimportarlo verificando fidelidad transversal
    const pkgJson = exportPortableSessionPackage(
      engine.getSnapshot().session,
      engine.getCassetteBundle()
    );
    const parsed = parsePortableSessionPackage(pkgJson);
    expect(parsed.session.machineId).toBe('tascam-244');
    expect(parsed.cassette?.state.cassetteProfileId).toBe('tdk-sa-x');
    expect(parsed.cassette?.state.formulationId).toBe(saXDsp!.dspProfileId);
    expect(
      parsed.session.universalModules?.some(
        (m) => m.moduleId === UNIVERSAL_MODULE_CALIBRATION_OSCILLATOR && m.enabled
      )
    ).toBe(true);

    const reloaded = new AudioEngine(undefined, { machineId: 'tascam-244' });
    reloaded.loadFullSession(parsed.session, parsed.cassette!);
    const gelosoUsage = inspectGelosoSessionState(reloaded.getSnapshot().session);
    expect(gelosoUsage.totalSlotCount).toBe(2);
    expect(gelosoUsage.tubeAmpSlotIds).toEqual(['slot-ch1-posteq-1']);
    expect(gelosoUsage.tapeSlotIds).toEqual(['slot-master-3']);

    // Recuperación no destructiva ante perfil de cassette faltante y efectos Geloso ausentes
    const missingTape = inspectCassetteProfileAvailability({
      ...parsed.cassette!.state,
      cassetteProfileId: 'future-unknown-cassette-99',
    });
    expect(missingTape.status).toBe('missing');
    expect(missingTape.profile).toBeNull();
    expect(missingTape.requestedProfileId).toBe('future-unknown-cassette-99');

    const emptyRegistry = new DspProcessorRegistry();
    emptyRegistry.register({
      descriptor: getProcessorDescriptor('bypass'),
      createInstance: (sr: number) => new UniversalDspProcessorInstance(sr, 'bypass'),
    });
    const compatReport = inspectSessionEffectCompatibility(
      reloaded.getSnapshot().session,
      emptyRegistry
    );
    expect(compatReport.hasUnresolvedEffects).toBe(true);
    const missingGeloso = compatReport.unresolvedSlots.filter((e) =>
      isGelosoFamilyEffectType(e.processorType)
    );
    expect(missingGeloso).toHaveLength(2);
    for (const entry of missingGeloso) {
      expect(entry.status).toBe('uninstalled-missing');
      expect(entry.fallbackMode).toBe('bypass');
    }

    // Desactivar oscilador y liberar instancias
    expect(
      reloaded.setUniversalModuleEnabled(UNIVERSAL_MODULE_CALIBRATION_OSCILLATOR, false).ok
    ).toBe(true);
    reloaded.dispose();
    engine.dispose();
  });

  it('3. Cambio repetido entre las 8 ROMs sin acumulación de errores y proceso en WorkletProcessorCore sin NaN/Inf', () => {
    ensureBuiltinUniversalProcessorsRegistered();
    const engine = new AudioEngine(undefined, { machineId: 'teac-144' });

    // Alternar por las 8 ROMs 2 ciclos completos (16 transiciones)
    for (let cycle = 0; cycle < 2; cycle++) {
      for (const romId of INITIAL_ROM_MACHINE_IDS) {
        engine.selectMachine(romId);
        expect(engine.getSnapshot().session.machineId).toBe(romId);
        expect(defaultRomRegistry.canExchangeRomHead(romId)).toBe(false);
      }
    }

    // Procesar bloques reales en UniversalRoutingEngine con ambos Geloso activos + bypass + dispose
    const rCfg = createDefaultUniversalRoutingConfig(TASCAM_244_CAPABILITIES);
    const slotAmp = rCfg.processorSlots.find((s) => s.id === 'slot-ch1-posteq-1')!;
    slotAmp.processorType = GELOSO_G257_TUBE_AMP_MOD_TYPE;
    slotAmp.bypassed = false;
    slotAmp.params = getDefaultParamsForProcessor(GELOSO_G257_TUBE_AMP_MOD_TYPE);
    const slotTape = rCfg.processorSlots.find((s) => s.id === 'slot-master-3')!;
    slotTape.processorType = GELOSO_G257_TAPE_TYPE;
    slotTape.bypassed = false;
    slotTape.params = getDefaultParamsForProcessor(GELOSO_G257_TAPE_TYPE);

    const routingEng = new UniversalRoutingEngine(
      SR,
      TASCAM_244_CAPABILITIES,
      rCfg,
      universalProcessorRegistry
    );
    const bufL = new Float32Array(256);
    const bufR = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      bufL[i] = 0.25 * Math.sin((2 * Math.PI * 440 * i) / SR);
      bufR[i] = 0.25 * Math.cos((2 * Math.PI * 440 * i) / SR);
    }
    routingEng.processMasterChainBlock(bufL, bufR, 256, 0);
    for (let i = 0; i < 256; i++) {
      expect(Number.isFinite(bufL[i])).toBe(true);
      expect(Number.isFinite(bufR[i])).toBe(true);
    }
    // Bypass sin errores y limpieza determinista de pool y estados DSP
    routingEng.updateSlotParameters('slot-master-3', {}, true, true);
    routingEng.updateSlotParameters('slot-ch1-posteq-1', {}, true, true);
    routingEng.resetAllStates();

    // Procesamiento real-time en WorkletProcessorCore (48 kHz, quanta 128)
    const core = new WorkletProcessorCore(SR, () => {}, undefined, 'tascam-244');
    core.handleMessage({ type: 'universalRouting', config: rCfg, immediate: true });
    const outL = new Float32Array(128);
    const outR = new Float32Array(128);
    for (let block = 0; block < 8; block++) {
      core.process([], outL, outR, 128);
      for (let i = 0; i < 128; i++) {
        expect(Number.isFinite(outL[i])).toBe(true);
        expect(Number.isFinite(outR[i])).toBe(true);
      }
    }

    engine.dispose();
  });
});
