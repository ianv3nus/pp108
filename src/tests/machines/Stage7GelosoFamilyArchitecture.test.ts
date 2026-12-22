import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PortastudioCase } from '../../case/PortastudioCase';
import { defaultInstallableEffectRegistry } from '../../dsp/effects/EffectArchitecture';
import {
  GELOSO_FAMILY_EFFECT_TYPES,
  GELOSO_FAMILY_MANIFEST,
  GELOSO_G257_TAPE_NAME,
  GELOSO_G257_TAPE_TYPE,
  GELOSO_G257_TUBE_AMP_MOD_NAME,
  GELOSO_G257_TUBE_AMP_MOD_TYPE,
  getGelosoEffectCommercialDistribution,
  getGelosoFamilyEntry,
  inspectGelosoSessionState,
  isGelosoFamilyEffectType,
  verifyGelosoIndependenceFromLevel3AndStage6,
  verifyGelosoSeparationFromRoms,
} from '../../dsp/effects/GelosoFamilyManifest';
import { GELOSO_OUTPUT_SYSTEMS } from '../../dsp/effects/GelosoG257TubeAmpProcessor';
import {
  DspProcessorRegistry,
  universalProcessorRegistry,
} from '../../dsp/effects/ProcessorRegistry';
import {
  UNIVERSAL_PROCESSOR_CATALOG,
  UniversalDspProcessorInstance,
  ensureBuiltinUniversalProcessorsRegistered,
  getDefaultParamsForProcessor,
  getMonoInsertCatalog,
  getProcessorDescriptor,
  getStereoMasterCatalog,
} from '../../dsp/effects/UniversalProcessorCatalog';
import { AudioEngine } from '../../engine/AudioEngine';
import { WorkletProcessorCore } from '../../engine/WorkletProcessorCore';
import { defaultComponentRegistry } from '../../machines/components/InterchangeableComponentRegistry';
import { defaultRomRegistry } from '../../machines/rom/RomRegistry';
import { INITIAL_ROM_MACHINE_IDS } from '../../machines/rom/RomTypes';
import { BUILTIN_UNIVERSAL_MODULE_IDS } from '../../modules/BuiltinUniversalModules';
import { validateEffectConnectionForRom } from '../../routing/RomEffectCompatibility';
import {
  UniversalRoutingEngine,
  createDefaultUniversalRoutingConfig,
} from '../../routing/UniversalRoutingEngine';
import { listAutomatableTargetsForSession } from '../../session/CaseAutomation';
import {
  exportPortableSessionPackage,
  parsePortableSessionPackage,
} from '../../session/SessionPersistence';
import { createInitialSessionForMachine, inspectSessionEffectCompatibility } from '../../session/Session';

const SR = 48000;

describe('ETAPA 7 — Familia Geloso: Organización Arquitectónica y Pertenencia a C.A.S.E. Completo', () => {
  it('1. Conserva exclusivamente los dos efectos existentes con sus nombres oficiales literales en manifiesto y registros', () => {
    ensureBuiltinUniversalProcessorsRegistered();

    expect(GELOSO_G257_TUBE_AMP_MOD_NAME).toBe('GELOSO G-257 TUBE AMP MOD');
    expect(GELOSO_G257_TAPE_NAME).toBe('GELOSO G-257 TAPE (1962-1964)');
    expect(GELOSO_FAMILY_EFFECT_TYPES).toEqual([
      'geloso-g257-tube-amp',
      'geloso-g257-tape',
    ]);
    expect(GELOSO_FAMILY_MANIFEST).toHaveLength(2);
    expect(Object.isFrozen(GELOSO_FAMILY_MANIFEST)).toBe(true);

    // No se crearon efectos Geloso adicionales (p. ej. Wire, apps independientes, etc.)
    const allGelosoDescriptors = UNIVERSAL_PROCESSOR_CATALOG.filter(
      (d) =>
        d.type.toLowerCase().includes('geloso') ||
        d.name.toLowerCase().includes('geloso') ||
        d.productFamily === 'geloso'
    );
    expect(allGelosoDescriptors).toHaveLength(2);

    const ampDesc = getProcessorDescriptor(GELOSO_G257_TUBE_AMP_MOD_TYPE);
    const tapeDesc = getProcessorDescriptor(GELOSO_G257_TAPE_TYPE);

    expect(ampDesc.name).toBe('GELOSO G-257 TUBE AMP MOD');
    expect(tapeDesc.name).toBe('GELOSO G-257 TAPE (1962-1964)');
    expect(tapeDesc.name).not.toContain('–'); // Sin guion semirraya Unicode en lugar del guion ASCII oficial

    expect(universalProcessorRegistry.has(GELOSO_G257_TUBE_AMP_MOD_TYPE)).toBe(true);
    expect(universalProcessorRegistry.has(GELOSO_G257_TAPE_TYPE)).toBe(true);

    expect(
      getMonoInsertCatalog().find((d) => d.type === GELOSO_G257_TUBE_AMP_MOD_TYPE)?.name
    ).toBe('GELOSO G-257 TUBE AMP MOD');
    expect(
      getMonoInsertCatalog().find((d) => d.type === GELOSO_G257_TAPE_TYPE)?.name
    ).toBe('GELOSO G-257 TAPE (1962-1964)');
    expect(
      getStereoMasterCatalog().find((d) => d.type === GELOSO_G257_TUBE_AMP_MOD_TYPE)?.name
    ).toBe('GELOSO G-257 TUBE AMP MOD');
    expect(
      getStereoMasterCatalog().find((d) => d.type === GELOSO_G257_TAPE_TYPE)?.name
    ).toBe('GELOSO G-257 TAPE (1962-1964)');

    // Controles, modos y opciones de parlantes preservados intactos
    expect(ampDesc.defaultLatencySamples).toBe(33);
    expect(ampDesc.params.map((p) => p.key)).toEqual([
      'circuit',
      'gain',
      'tone',
      'master',
      'outputSystem',
      'outputLevelDb',
      'mix',
    ]);
    expect(ampDesc.params.find((p) => p.key === 'circuit')?.valueLabels).toEqual([
      'G-257 Original',
      'Champ Mod',
    ]);
    expect(GELOSO_OUTPUT_SYSTEMS).toHaveLength(5);

    expect(tapeDesc.defaultLatencySamples).toBe(177);
    expect(tapeDesc.params.map((p) => p.key)).toEqual([
      'recordLevelDb',
      'playbackLevelDb',
      'noise',
      'wowFlutter',
      'mix',
    ]);
  });

  it('2. Declara disponibilidad universal en todas las modalidades comerciales y separación de ROMs individuales, Nivel 3, Etapa 5 y Etapa 6', () => {
    for (const entry of GELOSO_FAMILY_MANIFEST) {
      expect(isGelosoFamilyEffectType(entry.effectType)).toBe(true);
      expect(getGelosoFamilyEntry(entry.effectType)).toBe(entry);
      expect(getGelosoEffectCommercialDistribution(entry.effectType)).toBe('universal-included');
      expect(entry.productFamily).toBe('geloso');
      expect(entry.commercialDistribution).toBe('universal-included');
      expect(entry.includedInIndividualRoms).toBe(false);
      expect(entry.dependsOnRomSelection).toBe(false);
      expect(entry.requiresLevel3InstallablePackage).toBe(false);
      expect(entry.isPreOrEqComponent).toBe(false);
      expect(entry.isUniversalModuleStage6).toBe(false);
      expect(entry.multiInstanceSupported).toBe(true);
      expect(entry.independentFromPeerEffects).toBe(true);
      expect(entry.executionPolicy).toBe('lazy-on-demand');

      const desc = getProcessorDescriptor(entry.effectType);
      expect(desc.commercialDistribution).toBe('universal-included');
      expect(desc.productFamily).toBe('geloso');
      expect(desc.category).toBe(entry.navigationCategory);
    }

    expect(getGelosoFamilyEntry(GELOSO_G257_TAPE_TYPE).navigationCategory).toBe(
      'tape-saturation-color'
    );
    expect(getGelosoFamilyEntry(GELOSO_G257_TUBE_AMP_MOD_TYPE).navigationCategory).toBe(
      'amps-speakers-sim'
    );

    // Ninguna de las 8 ROMs declara los efectos Geloso en su paquete individual
    const allRoms = defaultRomRegistry.listInitialRoms();
    expect(allRoms).toHaveLength(8);
    const romReport = verifyGelosoSeparationFromRoms(allRoms);
    expect(romReport.ok).toBe(true);
    expect(romReport.checkedRomCount).toBe(8);
    expect(romReport.violations).toHaveLength(0);

    // No son efectos instalables opcionales de Nivel 3 ni módulos universales de Etapa 6
    const boundaryReport = verifyGelosoIndependenceFromLevel3AndStage6(
      defaultInstallableEffectRegistry,
      BUILTIN_UNIVERSAL_MODULE_IDS
    );
    expect(boundaryReport.ok).toBe(true);
    expect(boundaryReport.registeredInLevel3).toHaveLength(0);
    expect(boundaryReport.registeredInStage6Modules).toHaveLength(0);

    // No son componentes intercambiables PRE / EQ de Etapa 5
    const stage5Components = defaultComponentRegistry.listComponents();
    expect(
      stage5Components.some((c) => c.componentId.toLowerCase().includes('geloso'))
    ).toBe(false);

    // Ninguna ROM perdió sus cabezales inmutables
    for (const machineId of INITIAL_ROM_MACHINE_IDS) {
      expect(defaultRomRegistry.canExchangeRomHead(machineId)).toBe(false);
    }
  });

  it('3. Mantiene independencia técnica total entre GELOSO G-257 TUBE AMP MOD y GELOSO G-257 TAPE (1962-1964)', () => {
    const tapeSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/dsp/effects/GelosoG257TapeProcessor.ts'),
      'utf8'
    );
    const ampSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/dsp/effects/GelosoG257TubeAmpProcessor.ts'),
      'utf8'
    );

    // Cero importaciones cruzadas entre ambos módulos DSP
    expect(tapeSrc).not.toContain('GelosoG257TubeAmpProcessor');
    expect(ampSrc).not.toContain('GelosoG257TapeProcessor');
    expect(tapeSrc).not.toContain('RomCatalog');
    expect(ampSrc).not.toContain('RomCatalog');
    expect(tapeSrc).not.toContain('RomRegistry');
    expect(ampSrc).not.toContain('RomRegistry');

    // Aislamiento en tiempo de ejecución: configurar, procesar, resetear y liberar uno no afecta al otro
    const ampInst = new UniversalDspProcessorInstance(
      SR,
      GELOSO_G257_TUBE_AMP_MOD_TYPE,
      getDefaultParamsForProcessor(GELOSO_G257_TUBE_AMP_MOD_TYPE)
    );
    const tapeInst = new UniversalDspProcessorInstance(
      SR,
      GELOSO_G257_TAPE_TYPE,
      getDefaultParamsForProcessor(GELOSO_G257_TAPE_TYPE)
    );

    const ampOut1 = { left: 0, right: 0 };
    const tapeOut1 = { left: 0, right: 0 };
    for (let i = 0; i < 256; i++) {
      const s = 0.08 * Math.sin((2 * Math.PI * 440 * i) / SR);
      ampInst.processStereo(s, s, ampOut1);
      tapeInst.processStereo(s, s, tapeOut1);
    }
    expect(Number.isFinite(ampOut1.left)).toBe(true);
    expect(Number.isFinite(tapeOut1.left)).toBe(true);

    ampInst.dispose();
    expect(ampInst.isSubprocessorAllocated(GELOSO_G257_TUBE_AMP_MOD_TYPE)).toBe(false);
    expect(tapeInst.isSubprocessorAllocated(GELOSO_G257_TAPE_TYPE)).toBe(true);

    const tapeOut2 = { left: 0, right: 0 };
    tapeInst.processStereo(0.05, 0.05, tapeOut2);
    expect(Number.isFinite(tapeOut2.left)).toBe(true);
    expect(Number.isFinite(tapeOut2.right)).toBe(true);
  });

  it('4. Aplica carga selectiva bajo demanda y liberación determinista de recursos sin afectar bypass en vivo', () => {
    const inst = new UniversalDspProcessorInstance(SR, 'bypass');
    expect(inst.isSubprocessorAllocated(GELOSO_G257_TAPE_TYPE)).toBe(false);
    expect(inst.isSubprocessorAllocated(GELOSO_G257_TUBE_AMP_MOD_TYPE)).toBe(false);

    // Usar otro efecto no reserva ninguno de los dos Geloso
    inst.configure('hpf-80hz', getDefaultParamsForProcessor('hpf-80hz'), false, true);
    expect(inst.isSubprocessorAllocated(GELOSO_G257_TAPE_TYPE)).toBe(false);
    expect(inst.isSubprocessorAllocated(GELOSO_G257_TUBE_AMP_MOD_TYPE)).toBe(false);

    // Configurar Tape en modo bypass tampoco reserva su DSP hasta activarse
    inst.configure(
      GELOSO_G257_TAPE_TYPE,
      getDefaultParamsForProcessor(GELOSO_G257_TAPE_TYPE),
      true,
      true
    );
    expect(inst.isSubprocessorAllocated(GELOSO_G257_TAPE_TYPE)).toBe(false);

    // Activar Tape reserva únicamente Tape
    inst.configure(
      GELOSO_G257_TAPE_TYPE,
      getDefaultParamsForProcessor(GELOSO_G257_TAPE_TYPE),
      false,
      true
    );
    expect(inst.isSubprocessorAllocated(GELOSO_G257_TAPE_TYPE)).toBe(true);
    expect(inst.isSubprocessorAllocated(GELOSO_G257_TUBE_AMP_MOD_TYPE)).toBe(false);
    expect(inst.getLatencySamples()).toBe(177);

    // Bypass en vivo conserva la instancia para evitar chasquidos / reasignación
    inst.configure(
      GELOSO_G257_TAPE_TYPE,
      getDefaultParamsForProcessor(GELOSO_G257_TAPE_TYPE),
      true,
      false
    );
    expect(inst.isSubprocessorAllocated(GELOSO_G257_TAPE_TYPE)).toBe(true);

    // Cambiar de tipo hacia Tube Amp Mod libera determinísticamente Tape y reserva solo Tube Amp Mod
    inst.configure(
      GELOSO_G257_TUBE_AMP_MOD_TYPE,
      getDefaultParamsForProcessor(GELOSO_G257_TUBE_AMP_MOD_TYPE),
      false,
      true
    );
    expect(inst.isSubprocessorAllocated(GELOSO_G257_TAPE_TYPE)).toBe(false);
    expect(inst.isSubprocessorAllocated(GELOSO_G257_TUBE_AMP_MOD_TYPE)).toBe(true);
    expect(inst.getLatencySamples()).toBe(33);

    // Cambiar de tipo a 'bypass' libera Tube Amp Mod
    inst.configure('bypass', {}, false, true);
    expect(inst.isSubprocessorAllocated(GELOSO_G257_TUBE_AMP_MOD_TYPE)).toBe(false);
    expect(inst.getLatencySamples()).toBe(0);

    // dispose() desde UniversalRoutingEngine al remover/bypassear un slot
    let disposeCalls = 0;
    const trackingRegistry = new DspProcessorRegistry();
    const realPlugin = {
      descriptor: getProcessorDescriptor(GELOSO_G257_TAPE_TYPE),
      createInstance: (sr: number, params?: Record<string, number>) => {
        const real = new UniversalDspProcessorInstance(sr, GELOSO_G257_TAPE_TYPE, params);
        const origDispose = real.dispose.bind(real);
        real.dispose = () => {
          disposeCalls += 1;
          origDispose();
        };
        return real;
      },
    };
    trackingRegistry.register(realPlugin);
    trackingRegistry.register({
      descriptor: getProcessorDescriptor('bypass'),
      createInstance: (sr: number) => new UniversalDspProcessorInstance(sr, 'bypass'),
    });

    const profile = defaultRomRegistry.getRom('tascam-244').capabilities;
    const routingCfg = createDefaultUniversalRoutingConfig(profile);
    const engine = new UniversalRoutingEngine(SR, profile, routingCfg, trackingRegistry);
    expect(disposeCalls).toBe(0);

    const cfgWithGeloso = structuredClone(routingCfg);
    const masterSlot = cfgWithGeloso.processorSlots.find((s) => s.id === 'slot-master-sat')!;
    masterSlot.processorType = GELOSO_G257_TAPE_TYPE;
    masterSlot.bypassed = false;
    masterSlot.params = getDefaultParamsForProcessor(GELOSO_G257_TAPE_TYPE);
    engine.applyConfig(cfgWithGeloso, true);
    expect(disposeCalls).toBe(0);

    const cfgRemoved = structuredClone(cfgWithGeloso);
    cfgRemoved.processorSlots.find((s) => s.id === 'slot-master-sat')!.bypassed = true;
    engine.applyConfig(cfgRemoved, true);
    expect(disposeCalls).toBe(1);
  });

  it('5. Permanece disponible e independiente al alternar entre las 8 ROMs en PortastudioCase', () => {
    const appCase = new PortastudioCase('teac-144');

    for (const machineId of INITIAL_ROM_MACHINE_IDS) {
      appCase.activateMachine(machineId);
      const activeRom = appCase.identifyActiveRom();
      expect(activeRom.identity.machineId).toBe(machineId);

      // Ambos efectos siguen disponibles en C.A.S.E. completo independientemente de la ROM
      expect(universalProcessorRegistry.has(GELOSO_G257_TUBE_AMP_MOD_TYPE)).toBe(true);
      expect(universalProcessorRegistry.has(GELOSO_G257_TAPE_TYPE)).toBe(true);

      // Compatibilidad válida en bus master activo de las 8 ROMs
      const ampCompat = validateEffectConnectionForRom(
        machineId,
        GELOSO_G257_TUBE_AMP_MOD_TYPE,
        { kind: 'master-bus' }
      );
      const tapeCompat = validateEffectConnectionForRom(
        machineId,
        GELOSO_G257_TAPE_TYPE,
        { kind: 'master-bus' }
      );
      expect(ampCompat.compatible).toBe(true);
      expect(tapeCompat.compatible).toBe(true);
    }
  });

  it('6. Verifica persistencia portátil, recuperación no destructiva si faltan los efectos, automatización, múltiples instancias, WorkletProcessorCore y mixdown offline', async () => {
    const engine = new AudioEngine(undefined, { machineId: 'tascam-244' });
    engine.insertNewBlankCassette({
      label: 'Stage 7 Geloso Suite Verification',
      formulationId: 'tdk-sa',
      lengthCode: 'C-60',
    });

    const cfg = structuredClone(engine.getSnapshot().universalRouting);
    const ch1Slot = cfg.processorSlots.find((s) => s.id === 'slot-ch1-posteq-1')!;
    const ch2Slot = cfg.processorSlots.find((s) => s.id === 'slot-ch2-posteq-1')!;
    const masterSat = cfg.processorSlots.find((s) => s.id === 'slot-master-sat')!;
    const masterComp = cfg.processorSlots.find((s) => s.id === 'slot-master-3')!;

    // Múltiples instancias independientes de ambos efectos en la misma sesión
    ch1Slot.processorType = GELOSO_G257_TUBE_AMP_MOD_TYPE;
    ch1Slot.label = GELOSO_G257_TUBE_AMP_MOD_NAME;
    ch1Slot.bypassed = false;
    ch1Slot.params = {
      ...getDefaultParamsForProcessor(GELOSO_G257_TUBE_AMP_MOD_TYPE),
      circuit: 1,
      gain: 0.72,
      outputSystem: 2,
    };

    ch2Slot.processorType = GELOSO_G257_TAPE_TYPE;
    ch2Slot.label = GELOSO_G257_TAPE_NAME;
    ch2Slot.bypassed = false;
    ch2Slot.params = {
      ...getDefaultParamsForProcessor(GELOSO_G257_TAPE_TYPE),
      recordLevelDb: 8.5,
      noise: 0,
      wowFlutter: 0.15,
    };

    masterSat.processorType = GELOSO_G257_TAPE_TYPE;
    masterSat.label = GELOSO_G257_TAPE_NAME;
    masterSat.bypassed = false;
    masterSat.params = {
      ...getDefaultParamsForProcessor(GELOSO_G257_TAPE_TYPE),
      recordLevelDb: 2.0,
      noise: 0.25,
      wowFlutter: 0.3,
    };

    masterComp.processorType = GELOSO_G257_TUBE_AMP_MOD_TYPE;
    masterComp.label = GELOSO_G257_TUBE_AMP_MOD_NAME;
    masterComp.bypassed = false;
    masterComp.params = {
      ...getDefaultParamsForProcessor(GELOSO_G257_TUBE_AMP_MOD_TYPE),
      circuit: 0,
      gain: 0.4,
      outputSystem: 4, // LINE
    };

    engine.updateUniversalRouting(cfg);

    // Contrato de automatización intacto: expone targets con los nombres oficiales literales
    const targets = listAutomatableTargetsForSession(
      engine.getSnapshot().session,
      engine.getHardwareConfig()
    );
    const ampTargets = targets.filter((t) => t.target.startsWith('fx:slot-ch1-posteq-1:'));
    const tapeTargets = targets.filter((t) => t.target.startsWith('fx:slot-ch2-posteq-1:'));
    expect(ampTargets.length).toBeGreaterThan(0);
    expect(tapeTargets.length).toBeGreaterThan(0);
    expect(ampTargets.some((t) => t.meta.label.includes('GELOSO G-257 TUBE AMP MOD') || t.meta.group?.includes('GELOSO G-257 TUBE AMP MOD'))).toBe(true);
    expect(tapeTargets.some((t) => t.meta.label.includes('GELOSO G-257 TAPE (1962-1964)') || t.meta.group?.includes('GELOSO G-257 TAPE (1962-1964)'))).toBe(true);

    // Persistencia y restauración portátil JSON
    const pkg = exportPortableSessionPackage(
      engine.getSnapshot().session,
      engine.getCassetteBundle()
    );
    const parsed = parsePortableSessionPackage(pkg);
    const reloaded = new AudioEngine(undefined, { machineId: 'tascam-244' });
    reloaded.loadFullSession(parsed.session, parsed.cassette!);

    const usagePresent = inspectGelosoSessionState(reloaded.getSnapshot().session);
    expect(usagePresent.totalSlotCount).toBe(4);
    expect(usagePresent.tubeAmpSlotIds).toEqual(['slot-master-3', 'slot-ch1-posteq-1']);
    expect(usagePresent.tapeSlotIds).toEqual(['slot-master-sat', 'slot-ch2-posteq-1']);
    expect(usagePresent.unresolvedGelosoSlots).toHaveLength(0);

    // Recuperación no destructiva si el registro carece temporalmente de ambos efectos
    const registryWithoutGeloso = new DspProcessorRegistry();
    registryWithoutGeloso.register({
      descriptor: getProcessorDescriptor('bypass'),
      createInstance: (sr: number) => new UniversalDspProcessorInstance(sr, 'bypass'),
    });
    const missingReport = inspectSessionEffectCompatibility(
      reloaded.getSnapshot().session,
      registryWithoutGeloso
    );
    expect(missingReport.hasUnresolvedEffects).toBe(true);
    const missingGelosoEntries = missingReport.unresolvedSlots.filter((e) =>
      isGelosoFamilyEffectType(e.processorType)
    );
    expect(missingGelosoEntries).toHaveLength(4);
    for (const entry of missingGelosoEntries) {
      expect(entry.status).toBe('uninstalled-missing');
      expect(entry.fallbackMode).toBe('bypass');
    }
    expect(
      missingGelosoEntries.find((e) => e.slotId === 'slot-ch1-posteq-1')?.preservedParams.gain
    ).toBe(0.72);
    expect(
      missingGelosoEntries.find((e) => e.slotId === 'slot-ch2-posteq-1')?.preservedParams
        .recordLevelDb
    ).toBe(8.5);

    // Ejecución simultánea estable en WorkletProcessorCore (bloque 128)
    const core = new WorkletProcessorCore(
      SR,
      () => {},
      undefined,
      reloaded.getSnapshot().session.machineId
    );
    const routedConfig = reloaded.getSnapshot().universalRouting;
    core.handleMessage({ type: 'universalRouting', config: routedConfig, immediate: true });
    const outL = new Float32Array(128);
    const outR = new Float32Array(128);
    for (let b = 0; b < 8; b++) {
      core.process([], outL, outR, 128);
      for (let i = 0; i < 128; i++) {
        expect(Number.isFinite(outL[i])).toBe(true);
        expect(Number.isFinite(outR[i])).toBe(true);
      }
    }

    // Mixdown offline válido en 48 kHz / 24 bits con ambos efectos activos
    const mixdown = reloaded.renderStereoMixdown('Stage 7 Geloso Offline Mixdown');
    expect(mixdown.wavBlob.size).toBeGreaterThan(44);
    expect(mixdown.externalSupport.sampleRate).toBe(48000);

    // Sesión vacía sin slots Geloso: cero slots resueltos / cero asignación innecesaria
    const blankSession = createInitialSessionForMachine({
      id: 'sess-blank-geloso-check',
      cassetteId: 'cass-blank',
      machineId: 'fostex-x15',
    });
    expect(inspectGelosoSessionState(blankSession).totalSlotCount).toBe(0);
  });
});
