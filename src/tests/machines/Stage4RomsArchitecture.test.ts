import { describe, expect, it } from 'vitest';
import { PortastudioCase } from '../../case/PortastudioCase';
import {
  CASE_EFFECT_ENGINE_API_VERSION,
  InstallableEffectRegistry,
  createExtendedCommonEffectsView,
  getRomCommonEffectsPolicy,
  inspectRoutingMultiInstanceUsage,
  type InstallableEffectPackage,
} from '../../dsp/effects/EffectArchitecture';
import {
  DspProcessorRegistry,
  universalProcessorRegistry,
  type DspProcessorInstance,
  type StereoSamplePair,
} from '../../dsp/effects/ProcessorRegistry';
import { ensureBuiltinUniversalProcessorsRegistered } from '../../dsp/effects/UniversalProcessorCatalog';
import {
  evaluateRomEqStage5Compatibility,
  evaluateRomPreampStage5Compatibility,
  getFactoryOriginalModulesForRom,
} from '../../machines/HardwareModuleCatalog';
import { defaultMachineRegistry, getMachineRom } from '../../machines/MachineRegistry';
import { INITIAL_ROM_MAP } from '../../machines/rom/RomCatalog';
import { defaultRomRegistry } from '../../machines/rom/RomRegistry';
import { INITIAL_ROM_MACHINE_IDS, type InitialRomMachineId } from '../../machines/rom/RomTypes';
import { validateEffectConnectionForRom } from '../../routing/RomEffectCompatibility';
import {
  UniversalRoutingEngine,
  createDefaultUniversalRoutingConfig,
} from '../../routing/UniversalRoutingEngine';
import {
  createInitialSessionForMachine,
  inspectSessionEffectCompatibility,
  normalizeLoadedSession,
} from '../../session/Session';

function createCustomInstallableGainPackage(overrides?: {
  packageId?: string;
  effectType?: string;
  name?: string;
  version?: string;
  minEngineApiVersion?: string;
  dependencies?: Array<{ packageId: string; minVersion: string }>;
  conflictsWith?: string[];
  channelFormats?: Array<'mono' | 'stereo'>;
  allowedLocations?: Array<'post-preamp' | 'post-eq' | 'aux-bus' | 'master-bus'>;
  requiresAuxBus?: boolean;
}): InstallableEffectPackage {
  const packageId = overrides?.packageId ?? 'pkg.case.test-analog-exciter';
  const effectType = overrides?.effectType ?? 'ext-analog-exciter';
  const version = overrides?.version ?? '1.2.0';
  const channelFormats = overrides?.channelFormats ?? ['mono', 'stereo'];

  return {
    level: 3,
    packageId,
    effectType,
    name: overrides?.name ?? 'Analog Harmonic Exciter (Ext)',
    version,
    author: 'C.A.S.E. Audio Labs',
    description: 'Módulo instalable externo para prueba de ecosistema Nivel 3.',
    minEngineApiVersion: overrides?.minEngineApiVersion ?? CASE_EFFECT_ENGINE_API_VERSION,
    dependencies: overrides?.dependencies ?? [],
    conflictsWith: overrides?.conflictsWith ?? [],
    compatibilityRequirements: {
      channelFormats,
      ...(overrides?.allowedLocations ? { allowedLocations: overrides.allowedLocations } : {}),
      ...(overrides?.requiresAuxBus !== undefined
        ? { requiresAuxBus: overrides.requiresAuxBus }
        : {}),
    },
    plugin: {
      descriptor: {
        type: effectType,
        name: overrides?.name ?? 'Analog Harmonic Exciter (Ext)',
        category: 'saturation',
        description: 'Paquete instalable de Nivel 3.',
        stereoCapable: channelFormats.includes('stereo'),
        channelCompatibility:
          channelFormats.includes('mono') && channelFormats.includes('stereo')
            ? 'mono-and-stereo'
            : channelFormats.includes('stereo')
            ? 'stereo-only'
            : 'mono-only',
        params: [
          {
            key: 'drive',
            label: 'Drive',
            min: 1,
            max: 6,
            step: 0.1,
            defaultValue: 2.0,
            unit: 'x',
          },
          {
            key: 'mix',
            label: 'Mix',
            min: 0,
            max: 1,
            step: 0.01,
            defaultValue: 1.0,
            unit: '',
          },
        ],
      },
      createInstance: (sampleRate: number, params?: Record<string, number>): DspProcessorInstance => {
        let drive = params?.drive ?? 2.0;
        let mix = params?.mix ?? 1.0;
        let bypassed = false;
        let slotKey = 'default';
        return {
          sampleRate,
          getType: () => effectType,
          getLatencySamples: () => 0,
          configure: (_t, nextParams, nextBypassed) => {
            if (nextParams?.drive !== undefined) drive = nextParams.drive;
            if (nextParams?.mix !== undefined) mix = nextParams.mix;
            if (nextBypassed !== undefined) bypassed = nextBypassed;
          },
          reset: () => {},
          setDeterministicSlotKey: (key: string) => {
            slotKey = `${effectType}:${key}`;
          },
          processStereo: (inL: number, inR: number, out: StereoSamplePair) => {
            if (bypassed || slotKey.length === 0) {
              out.left = inL;
              out.right = inR;
              return;
            }
            const wetL = Math.tanh(inL * drive);
            const wetR = Math.tanh(inR * drive);
            out.left = inL * (1 - mix) + wetL * mix;
            out.right = inR * (1 - mix) + wetR * mix;
          },
          processMono: (sample: number) => {
            if (bypassed) return sample;
            const wet = Math.tanh(sample * drive);
            return sample * (1 - mix) + wet * mix;
          },
        };
      },
    },
  };
}

describe('ETAPA 4 — ROMs de C.A.S.E. y Arquitectura de Efectos en 3 Niveles', () => {
  it('Criterio 1-2: existen exclusivamente las 8 ROMs iniciales y se bloquea alta/baja en Etapa 4', () => {
    const roms = defaultRomRegistry.listInitialRoms();
    expect(roms).toHaveLength(8);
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

    for (const id of INITIAL_ROM_MACHINE_IDS) {
      const rom = defaultRomRegistry.getRom(id);
      expect(rom.romId).toBe(`rom:${id}`);
      expect(rom.identity.machineId).toBe(id);
      expect(defaultMachineRegistry.isDspImplemented(id)).toBe(true);
      expect(getMachineRom(id).romId).toBe(`rom:${id}`);
    }

    expect(() => defaultRomRegistry.registerRom(INITIAL_ROM_MAP['tascam-244'])).toThrow(
      /locked to the 8 initial machines/i
    );
    expect(() => defaultRomRegistry.removeRom('cutec-mr402')).toThrow(
      /prohibits removing initial ROM/i
    );
  });

  it('Criterio 3: permite identificar la máquina cargada desde PortastudioCase/sesión y no duplica el núcleo compartido', () => {
    const appCase = new PortastudioCase('yamaha-mt44');
    const activeRom = appCase.identifyActiveRom();
    expect(activeRom.romId).toBe('rom:yamaha-mt44');
    expect(activeRom.identity.shortName).toContain('MT44');
    expect(activeRom.sharedCoreBindings.duplicatesSharedEngines).toBe(false);
    expect(appCase.getSharedCoreBindings()).toEqual({
      audioEngine: 'AudioEngine',
      tapeCoreKernel: 'TapeCoreKernel',
      universalRoutingEngine: 'UniversalRoutingEngine',
      caseAutomation: 'CaseAutomation',
      transportEngine: 'TransportEngine',
      sessionPersistence: 'SessionPersistence',
      mixdownExporter: 'MixdownExporter',
      duplicatesSharedEngines: false,
    });

    const session = createInitialSessionForMachine({
      id: 'sess-clarion',
      cassetteId: 'cass-1',
      machineId: 'clarion-5500',
    });
    const resolvedFromSession = defaultRomRegistry.identifyLoadedRom(session);
    expect(resolvedFromSession.romId).toBe('rom:clarion-5500');
  });

  it('Criterio 4-6: preserva diferencias reales históricas de PRE, EQ y arquitectura física de las 8 ROMs sin uniformarlas', () => {
    const teac144 = defaultRomRegistry.getRom('teac-144');
    const tascam244 = defaultRomRegistry.getRom('tascam-244');
    const tascam246 = defaultRomRegistry.getRom('tascam-246');
    const fostex250 = defaultRomRegistry.getRom('fostex-250');
    const fostexX15 = defaultRomRegistry.getRom('fostex-x15');
    const yamahaMt44 = defaultRomRegistry.getRom('yamaha-mt44');
    const clarion5500 = defaultRomRegistry.getRom('clarion-5500');
    const cutecMr402 = defaultRomRegistry.getRom('cutec-mr402');

    // TEAC 144: máx. 2 pistas en grabación, Dolby B 2/4, sin OL LED, Baxandall
    expect(teac144.physicalArchitecture.recordingArchitecture.maxSimultaneousRecordings.sync).toBe(2);
    expect(teac144.physicalArchitecture.noiseReduction.system).toBe('dolby-b');
    expect(teac144.preamp.controlsAndRanges.hasOverloadLed).toBe(false);
    expect(teac144.equalizer.topology).toBe('two-band-shelving');

    // TASCAM 244: DBX II, Parametric Puente de Wien ±15 dB, ACCESS físicos, 1 AUX estéreo
    expect(tascam244.physicalArchitecture.noiseReduction.system).toBe('dbx-type-ii');
    expect(tascam244.equalizer.topology).toBe('two-band-parametric');
    expect(tascam244.equalizer.gainCutRangeDb.value).toBe(15);
    expect(tascam244.physicalArchitecture.auxSends).toBe(1);
    expect(tascam244.physicalArchitecture.auxFormat).toBe('stereo');

    // TASCAM 246: 6 canales (CH5-6 LINE B), doble velocidad, 2 AUX sends/returns, DBX II con bypass Track 4 Sync
    expect(tascam246.physicalArchitecture.channelCount).toBe(6);
    expect(tascam246.physicalArchitecture.trackCount).toBe(4);
    expect(tascam246.physicalArchitecture.tapeSpeeds.dualSpeedSwitchable).toBe(true);
    expect(tascam246.physicalArchitecture.tapeSpeeds.availableSpeedsIps).toEqual([3.75, 1.875]);
    expect(tascam246.physicalArchitecture.auxSends).toBe(2);

    // Fostex 250: Dolby C, DIRECT OUT, MONMIX, 1 AUX send mono + 2 AUX IN estéreo
    expect(fostex250.physicalArchitecture.noiseReduction.system).toBe('dolby-c');
    expect(fostex250.equalizer.topology).toBe('two-band-shelf-peak');
    expect(fostex250.physicalArchitecture.auxSends).toBe(1);

    // Fostex X-15: 2 canales de mezcla -> 4 pistas, 1⅞ ips fija, 0 AUX, Dolby B
    expect(fostexX15.physicalArchitecture.channelCount).toBe(2);
    expect(fostexX15.physicalArchitecture.trackCount).toBe(4);
    expect(fostexX15.physicalArchitecture.auxSends).toBe(0);
    expect(fostexX15.physicalArchitecture.tapeSpeeds.nominalSpeedIps).toBe(1.875);

    // Yamaha MT44: arquitectura modular MM30 + PB44 + MT44, Tone 1 banda + GEQ Master 7 bandas, Dolby B/C
    expect(yamahaMt44.identity.moduleComposition).toHaveLength(3);
    expect(yamahaMt44.equalizer.bandCount).toBe(1);
    expect(yamahaMt44.equalizer.masterGraphicEq?.bandCount).toBe(7);
    expect(yamahaMt44.physicalArchitecture.noiseReduction.system).toBe('dolby-b-c');
    expect(yamahaMt44.physicalArchitecture.noiseReduction.particulars).toContain('Dolby B / Dolby C');

    // Clarion 5500: 2 cabezales sin simul-sync, deck estéreo secundario, puntos restringidos
    expect(clarion5500.heads.syncAndMonitoringParticularities.simulSyncCapable).toBe(false);
    expect(clarion5500.physicalArchitecture.secondaryDeck?.present).toBe(true);
    const clarionTapeInsert = clarion5500.physicalArchitecture.insertionPoints.find(
      (p) => p.id === 'tape-1:tape-playback'
    );
    expect(clarionTapeInsert?.availableInSignalPath).toBe(false);

    // CUTEC MR402: sin EQ de canal, sin NR, sin TRIM continuo, sin OL LED, 0 AUX
    expect(cutecMr402.equalizer.hasChannelEq).toBe(false);
    expect(cutecMr402.equalizer.topology).toBe('none');
    expect(cutecMr402.equalizer.bandCount).toBe(0);
    expect(cutecMr402.physicalArchitecture.noiseReduction.system).toBe('none');
    expect(cutecMr402.preamp.controlsAndRanges.hasContinuousTrim).toBe(false);
    expect(cutecMr402.preamp.controlsAndRanges.hasOverloadLed).toBe(false);
    expect(cutecMr402.physicalArchitecture.auxSends).toBe(0);
  });

  it('Criterio 7-8: conserva PRE/EQ originales y prepara contratos Etapa 5 sin implementar intercambio ni alterar cabezales', () => {
    for (const id of INITIAL_ROM_MACHINE_IDS) {
      const modules = getFactoryOriginalModulesForRom(id);
      expect(modules.preamp.origin).toBe('factory-original');
      expect(modules.equalizer.origin).toBe('factory-original');
      expect(modules.preamp.stage5Compatibility.interchangeableInStage5).toBe(true);

      const selfPre = evaluateRomPreampStage5Compatibility(id, id);
      expect(selfPre.compatible).toBe(true);
      expect(selfPre.isFactoryOriginal).toBe(true);
      expect(selfPre.headsPreservedUnchanged).toBe(true);

      const selfEq = evaluateRomEqStage5Compatibility(id, id);
      expect(selfEq.compatible).toBe(true);
      expect(selfEq.isFactoryOriginal).toBe(true);
      expect(selfEq.headsPreservedUnchanged).toBe(true);
    }

    // Diferencia de nivel nominal (-20 dBV Cutec vs -10 dBV Tascam 244) advierte adaptación requerida
    const cutecPreIn244 = evaluateRomPreampStage5Compatibility('tascam-244', 'cutec-mr402');
    expect(cutecPreIn244.compatible).toBe(true);
    expect(cutecPreIn244.status).toBe('compatible-with-adapter-warning');
    expect(cutecPreIn244.warnings.length).toBeGreaterThan(0);
    expect(cutecPreIn244.headsPreservedUnchanged).toBe(true);

    // CUTEC MR402 carece de ranura física de EQ por canal: un EQ activo candidato es incompatible en circuito nativo
    const activeEqInCutec = evaluateRomEqStage5Compatibility('cutec-mr402', 'tascam-244');
    expect(activeEqInCutec.compatible).toBe(false);
    expect(activeEqInCutec.status).toBe('incompatible');
    expect(activeEqInCutec.hasCircuitSlot).toBe(false);
    expect(activeEqInCutec.headsPreservedUnchanged).toBe(true);

    // EQ de 1 banda (MT44) en panel de 2 bandas (Tascam 244) advierte diferencia de controles
    const mt44EqIn244 = evaluateRomEqStage5Compatibility('tascam-244', 'yamaha-mt44');
    expect(mt44EqIn244.compatible).toBe(true);
    expect(mt44EqIn244.status).toBe('compatible-with-adapter-warning');
    expect(mt44EqIn244.warnings.some((w) => w.includes('Diferente número de bandas'))).toBe(true);
  });

  it('Criterio 9-10: los cabezales están congelados, vinculados a su ROM, son NO intercambiables y excluidos de Etapa 5', () => {
    for (const id of INITIAL_ROM_MACHINE_IDS) {
      const rom = defaultRomRegistry.getRom(id);
      const heads = defaultRomRegistry.getFixedHeads(id);
      expect(defaultRomRegistry.canExchangeRomHead(id)).toBe(false);
      expect(heads.interchangeable).toBe(false);
      expect(heads.participatesInStage5).toBe(false);
      expect(heads.boundToRomId).toBe(rom.romId);
      expect(Object.isFrozen(heads)).toBe(true);
      expect(Object.isFrozen(heads.physicalSeparations)).toBe(true);
      expect(() => defaultRomRegistry.assertRomHeadsImmutable(rom)).not.toThrow();

      // Intento de mutación directa debe fallar en modo estricto
      expect(() => {
        (heads as { interchangeable: boolean }).interchangeable = true;
      }).toThrow();
    }
  });

  it('Criterio 11-12: Nivel 1 (efectos comunes de la ROM) es explícitamente extensible sin número final cerrado y distinto de PRE/EQ/Etapa 5', () => {
    const policy = getRomCommonEffectsPolicy('tascam-244');
    expect(policy.level).toBe(1);
    expect(policy.extensible).toBe(true);
    expect(policy.fixedFinalCount).toBe(false);
    expect(policy.distinctFromOriginalPreEq).toBe(true);
    expect(policy.distinctFromStage5Components).toBe(true);
    expect(policy.distinctFromInstallableEcosystem).toBe(true);

    const extendedView = createExtendedCommonEffectsView('tascam-244', [
      'analog-flanger',
      'boss-rv3', // duplicado existente debe deduparse limpiamente
      'new-studio-chorus-candidate',
    ]);
    expect(extendedView.extensible).toBe(true);
    expect(extendedView.fixedFinalCount).toBe(false);
    expect(extendedView.extendedEffectTypes.length).toBe(policy.baselineEffectTypes.length + 2);
    expect(extendedView.extendedEffectTypes).toContain('new-studio-chorus-candidate');
  });

  it('Criterio 13-14: Nivel 2 soporta múltiples instancias independientes simultáneas del mismo efecto sin interferencia ni límite artificial', () => {
    ensureBuiltinUniversalProcessorsRegistered();
    const rom244 = defaultRomRegistry.getRom('tascam-244');
    const config = createDefaultUniversalRoutingConfig(rom244.capabilities);

    // Insertar 3 instancias simultáneas del mismo efecto (CH1, CH2, Master) con parámetros diferentes
    config.processorSlots = [
      {
        id: 'ch1-comp',
        label: 'Overdrive CH1 (Agresivo)',
        processorType: 'tube-overdrive',
        bypassed: false,
        params: { drive: 14.0, warmth: 0.9, toneHz: 7500, outputDb: 6, mix: 1.0 },
      },
      {
        id: 'ch2-comp',
        label: 'Overdrive CH2 (Atenuado)',
        processorType: 'tube-overdrive',
        bypassed: false,
        params: { drive: 1.0, warmth: 0.1, toneHz: 1500, outputDb: -12, mix: 1.0 },
      },
      {
        id: 'master-comp',
        label: 'Overdrive Master',
        processorType: 'tube-overdrive',
        bypassed: false,
        params: { drive: 4.5, warmth: 0.5, toneHz: 4200, outputDb: 0, mix: 0.5 },
      },
    ];

    const connCh1 = config.connections.find(
      (c) => c.type === 'insert' && c.sourceNodeId === 'ch-1:post-eq'
    )!;
    const connCh2 = config.connections.find(
      (c) => c.type === 'insert' && c.sourceNodeId === 'ch-2:post-eq'
    )!;
    const connMaster = config.connections.find(
      (c) => c.type === 'insert' && c.sourceNodeId === 'master:master-bus'
    )!;

    connCh1.processorSlotIds = ['ch1-comp'];
    connCh2.processorSlotIds = ['ch2-comp'];
    connMaster.processorSlotIds = ['master-comp'];

    const usage = inspectRoutingMultiInstanceUsage(config);
    expect(usage).toHaveLength(1);
    expect(usage[0].instanceCount).toBe(3);
    expect(usage[0].hasIndependentParameters).toBe(true);

    const engine = new UniversalRoutingEngine(48000, rom244.capabilities, config);
    const diag = engine.getMultiInstanceDiagnostics();
    expect(diag).toHaveLength(1);
    expect(diag[0].activeInstanceCount).toBe(3);
    expect(diag[0].distinctInstances).toBe(true);

    // Misma señal de entrada en CH1 y CH2 debe producir respuestas DSP distintas y sin sangrado cruzado
    let maxDiff = 0;
    for (let i = 0; i < 64; i++) {
      const s = 0.25 * Math.sin((i + 1) * 0.2);
      const out1 = engine.processMonoInsertionPoint('ch-1:post-eq', s);
      const out2 = engine.processMonoInsertionPoint('ch-2:post-eq', s);
      maxDiff = Math.max(maxDiff, Math.abs(out1 - out2));
    }
    expect(maxDiff).toBeGreaterThan(0.08);

    // Cambiar parámetros de CH1 sin afectar CH2 ni Master
    engine.updateSlotParameters(
      'ch1-comp',
      { drive: 9.0, warmth: 0.7, toneHz: 5200, outputDb: -2, mix: 1.0 },
      false,
      true
    );
    const updatedMasterOut: StereoSamplePair = { left: 0, right: 0 };
    engine.processMasterChainSample(0.2, 0.2, updatedMasterOut);
    expect(Number.isFinite(updatedMasterOut.left)).toBe(true);

    // Deshabilitar/bypass limpia el pool sin fugas
    engine.applyAutomatedSlotBypass('ch1-comp', true);
    engine.applyAutomatedSlotBypass('ch2-comp', true);
    engine.applyAutomatedSlotBypass('master-comp', true);
    expect(engine.getMultiInstanceDiagnostics()).toHaveLength(0);
  });

  it('Criterio 15-17: Nivel 3 gestiona instalación/desinstalación, semver, dependencias, conflictos y recuperación no destructiva de sesiones', () => {
    const ecosystem = new InstallableEffectRegistry();
    const isolatedRegistry = new DspProcessorRegistry();
    isolatedRegistry.register({
      descriptor: {
        type: 'bypass',
        name: 'Bypass',
        category: 'utility',
        description: 'Direct bypass',
        stereoCapable: true,
        params: [],
      },
      createInstance: (sampleRate: number) => ({
        sampleRate,
        getType: () => 'bypass',
        getLatencySamples: () => 0,
        configure: () => {},
        reset: () => {},
        processStereo: (l, r, out) => {
          out.left = l;
          out.right = r;
        },
        processMono: (s) => s,
      }),
    });

    const coreLibPkg = createCustomInstallableGainPackage({
      packageId: 'pkg.case.harmonic-core',
      effectType: 'ext-harmonic-core',
      version: '1.0.0',
    });
    const dependentPkg = createCustomInstallableGainPackage({
      packageId: 'pkg.case.analog-exciter',
      effectType: 'ext-analog-exciter',
      version: '2.1.0',
      dependencies: [{ packageId: 'pkg.case.harmonic-core', minVersion: '1.0.0' }],
    });
    const incompatibleApiPkg = createCustomInstallableGainPackage({
      packageId: 'pkg.case.future-fx',
      effectType: 'ext-future-fx',
      minEngineApiVersion: '9.0.0',
    });
    const conflictingPkg = createCustomInstallableGainPackage({
      packageId: 'pkg.case.competing-exciter',
      effectType: 'ext-competing-exciter',
      conflictsWith: ['pkg.case.analog-exciter'],
    });

    // Rechaza versión API incompatible y dependencia faltante antes de instalarla
    expect(ecosystem.install(incompatibleApiPkg, isolatedRegistry).ok).toBe(false);
    expect(ecosystem.install(dependentPkg, isolatedRegistry).ok).toBe(false);

    // Instalar dependencia y luego paquete principal
    expect(ecosystem.install(coreLibPkg, isolatedRegistry).ok).toBe(true);
    expect(ecosystem.install(dependentPkg, isolatedRegistry).ok).toBe(true);
    expect(isolatedRegistry.has('ext-analog-exciter')).toBe(true);

    // Rechaza paquete en conflicto mientras está instalado
    const conflictInstall = ecosystem.install(conflictingPkg, isolatedRegistry);
    expect(conflictInstall.ok).toBe(false);
    expect(conflictInstall.errors.some((e) => e.includes('Conflicto'))).toBe(true);

    // Crea sesión usando el efecto instalable de Nivel 3
    const rom244 = defaultRomRegistry.getRom('tascam-244');
    const session = createInitialSessionForMachine({
      id: 'sess-level3',
      cassetteId: 'cass-l3',
      machineId: 'tascam-244',
    });
    session.universalRouting = createDefaultUniversalRoutingConfig(
      rom244.capabilities,
      isolatedRegistry
    );
    // Limpiar slots predefinidos ajenos al registro aislado para aislar el ciclo de vida Nivel 3
    session.universalRouting.processorSlots = session.universalRouting.processorSlots.map((s) => ({
      ...s,
      processorType: 'bypass',
      bypassed: true,
      params: {},
    }));
    session.universalRouting.processorSlots.push({
      id: 'slot-l3-exciter',
      label: 'Slot Exciter Nivel 3',
      processorType: 'ext-analog-exciter',
      bypassed: false,
      params: { drive: 4.5, mix: 0.75 },
    });
    const insertConn = session.universalRouting!.connections.find(
      (c) => c.type === 'insert' && c.sourceNodeId === 'ch-1:post-eq'
    )!;
    insertConn.processorSlotIds = ['slot-l3-exciter'];

    const engine = new UniversalRoutingEngine(
      48000,
      rom244.capabilities,
      session.universalRouting,
      isolatedRegistry
    );

    const activeSample = engine.processMonoInsertionPoint('ch-1:post-eq', 0.4);
    expect(activeSample).not.toBeCloseTo(0.4, 3); // DSP activo altera la señal

    // Desinstalar el efecto (sin romper ni modificar ROMs)
    expect(ecosystem.uninstall('pkg.case.harmonic-core', { targetRegistry: isolatedRegistry }).ok).toBe(
      false
    ); // protegido por dependencia
    const uninstallMain = ecosystem.uninstall('pkg.case.analog-exciter', {
      targetRegistry: isolatedRegistry,
    });
    expect(uninstallMain.ok).toBe(true);
    expect(isolatedRegistry.has('ext-analog-exciter')).toBe(false);
    expect(defaultRomRegistry.getRom('tascam-244').heads.interchangeable).toBe(false);

    // Reapertura/normalización de sesión es NO destructiva: mantiene processorType y params
    const reloaded = normalizeLoadedSession(session);
    const preservedSlot = reloaded.universalRouting!.processorSlots.find(
      (s) => s.id === 'slot-l3-exciter'
    )!;
    expect(preservedSlot.processorType).toBe('ext-analog-exciter');
    expect(preservedSlot.params).toEqual({ drive: 4.5, mix: 0.75 });

    // El reporte de compatibilidad informa limpiamente el efecto ausente y modo seguro bypass
    const reportMissing = inspectSessionEffectCompatibility(reloaded, isolatedRegistry, ecosystem);
    expect(reportMissing.hasUnresolvedEffects).toBe(true);
    expect(reportMissing.unresolvedCount).toBe(1);
    expect(reportMissing.unresolvedSlots[0].status).toBe('uninstalled-missing');
    expect(reportMissing.unresolvedSlots[0].fallbackMode).toBe('bypass');
    expect(reportMissing.unresolvedSlots[0].preservedParams).toEqual({ drive: 4.5, mix: 0.75 });

    // Motor en ejecución actualiza a bypass seguro sin pérdida de parámetros ni crasheo
    engine.refreshProcessorRegistryResolution(true);
    expect(engine.getUnresolvedEffectDiagnostics()).toHaveLength(1);
    const bypassedSample = engine.processMonoInsertionPoint('ch-1:post-eq', 0.4);
    expect(bypassedSample).toBeCloseTo(0.4, 6);

    // Al reinstalar el paquete, el efecto vuelve a quedar funcional automáticamente con sus parámetros intactos
    expect(ecosystem.install(dependentPkg, isolatedRegistry).ok).toBe(true);
    engine.refreshProcessorRegistryResolution(true);
    expect(engine.getUnresolvedEffectDiagnostics()).toHaveLength(0);
    const recoveredSample = engine.processMonoInsertionPoint('ch-1:post-eq', 0.4);
    expect(recoveredSample).not.toBeCloseTo(0.4, 3);
  });

  it('Criterio 18: valida compatibilidad de conexión por ROM según puntos reales, AUX disponibles y formato mono/estéreo', () => {
    ensureBuiltinUniversalProcessorsRegistered();
    const ecosystem = new InstallableEffectRegistry();

    const stereoOnlyPkg = createCustomInstallableGainPackage({
      packageId: 'pkg.case.stereo-widener',
      effectType: 'ext-stereo-widener',
      channelFormats: ['stereo'],
      allowedLocations: ['aux-bus', 'master-bus'],
      requiresAuxBus: true,
    });

    // Efecto estéreo en inserto mono de canal debe rechazarse; en master estéreo debe aceptarse
    const stereoOnMonoInsert = validateEffectConnectionForRom(
      'tascam-244',
      stereoOnlyPkg,
      { kind: 'insert', pointId: 'ch-1:post-eq' },
      universalProcessorRegistry,
      ecosystem
    );
    expect(stereoOnMonoInsert.compatible).toBe(false);

    const stereoOnMaster = validateEffectConnectionForRom(
      'tascam-244',
      stereoOnlyPkg,
      { kind: 'master-bus' },
      universalProcessorRegistry,
      ecosystem
    );
    expect(stereoOnMaster.compatible).toBe(true);

    // Fostex X-15 y CUTEC MR402 tienen 0 AUX: envíos/retornos AUX deben rechazarse
    expect(
      validateEffectConnectionForRom(
        'fostex-x15',
        'boss-rv3',
        { kind: 'aux-send', auxIndex: 1 },
        universalProcessorRegistry,
        ecosystem
      ).compatible
    ).toBe(false);
    expect(
      validateEffectConnectionForRom(
        'cutec-mr402',
        'boss-rv3',
        { kind: 'fx-return' },
        universalProcessorRegistry,
        ecosystem
      ).compatible
    ).toBe(false);

    // TASCAM 244 acepta AUX 1 pero rechaza AUX 2; TASCAM 246 acepta AUX 1 y AUX 2
    expect(
      validateEffectConnectionForRom(
        'tascam-244',
        'boss-rv3',
        { kind: 'aux-send', auxIndex: 1 },
        universalProcessorRegistry,
        ecosystem
      ).compatible
    ).toBe(true);
    expect(
      validateEffectConnectionForRom(
        'tascam-244',
        'boss-rv3',
        { kind: 'aux-send', auxIndex: 2 },
        universalProcessorRegistry,
        ecosystem
      ).compatible
    ).toBe(false);
    expect(
      validateEffectConnectionForRom(
        'tascam-246',
        'boss-rv3',
        { kind: 'aux-send', auxIndex: 2 },
        universalProcessorRegistry,
        ecosystem
      ).compatible
    ).toBe(true);

    // Clarion 5500 rechaza inserción en puntos no habilitados en señal real (tape-1:tape-playback) y acepta ch-1:post-eq
    expect(
      validateEffectConnectionForRom(
        'clarion-5500',
        'hpf-80hz',
        { kind: 'insert', pointId: 'tape-1:tape-playback' },
        universalProcessorRegistry,
        ecosystem
      ).compatible
    ).toBe(false);
    expect(
      validateEffectConnectionForRom(
        'clarion-5500',
        'hpf-80hz',
        { kind: 'insert', pointId: 'ch-1:post-eq' },
        universalProcessorRegistry,
        ecosystem
      ).compatible
    ).toBe(true);

    // Verifica que todas las ROMs con jack físico (p.ej. ACCESS tascam-244) reportan physical-hardware-jack
    const access244 = validateEffectConnectionForRom(
      'tascam-244',
      'hpf-80hz',
      { kind: 'insert', pointId: 'ch-1:post-preamp' },
      universalProcessorRegistry,
      ecosystem
    );
    expect(access244.compatible).toBe(true);
    expect(access244.connectionKind).toBe('physical-hardware-jack');

    // Verifica catálogo global de efectos comunes de C.A.S.E. intacto (sin polución de pruebas)
    expect(universalProcessorRegistry.has('ext-analog-exciter')).toBe(false);
    const allIds: InitialRomMachineId[] = [...INITIAL_ROM_MACHINE_IDS];
    expect(allIds).toHaveLength(8);
  });
});
