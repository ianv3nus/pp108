import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PROJECT_SAMPLE_RATE } from '../../audio/AudioStandard';
import { SparseTapeMedium } from '../../cassette/Cassette';
import { Tascam244DspKernel } from '../../dsp/tape/TapeCoreKernel';
import { AudioEngine } from '../../engine/AudioEngine';
import { extractTransportControls, TransportEngine } from '../../engine/TransportEngine';
import { WorkletProcessorCore } from '../../engine/WorkletProcessorCore';
import { defaultRomRegistry } from '../../machines/rom/RomRegistry';
import { INITIAL_ROM_MACHINE_IDS } from '../../machines/rom/RomTypes';
import { TASCAM_244_HARDWARE_CONFIG } from '../../machines/tascam244/Tascam244Config';
import {
  BUILTIN_UNIVERSAL_MODULE_IDS,
  defaultUniversalModuleRegistry,
  UNIVERSAL_MODULE_CALIBRATION_OSCILLATOR,
  UNIVERSAL_MODULE_COMPATIBILITY_LAB,
  UNIVERSAL_MODULE_LOOPBACK_CALIBRATOR,
  UNIVERSAL_MODULE_MIDI_CONTROL_BRIDGE,
  UNIVERSAL_MODULE_TRANSPORT_AUTOLOCATOR,
} from '../../modules/BuiltinUniversalModules';
import { UniversalModuleHost } from '../../modules/UniversalModuleHost';
import {
  buildHostContextFromHardwareConfig,
  UniversalModuleRegistry,
} from '../../modules/UniversalModuleRegistry';
import {
  CORE_UNIVERSAL_MODULE_API_VERSION,
  type UniversalModuleDefinition,
} from '../../modules/UniversalModuleTypes';
import {
  clampAutomationValue,
  isAutomationTargetSupportedForSession,
  listAutomatableTargetsForSession,
} from '../../session/CaseAutomation';
import {
  createInitialSessionForMachine,
  inspectSessionUniversalModules,
  normalizeLoadedSession,
} from '../../session/Session';
import {
  exportPortableSessionPackage,
  parsePortableSessionPackage,
} from '../../session/SessionPersistence';
import { UniversalModulesManagerDialog } from '../../ui/components/UniversalModulesManagerDialog';

function computeRms(buf: Float32Array, startRatio = 0.1, endRatio = 0.9): number {
  const start = Math.floor(buf.length * startRatio);
  const end = Math.max(start + 1, Math.floor(buf.length * endRatio));
  let sum = 0;
  for (let i = start; i < end; i++) {
    sum += buf[i] * buf[i];
  }
  return Math.sqrt(sum / (end - start));
}

function makeDummyBlockOutputs(blockSize = 128) {
  return {
    inputs: [] as Float32Array[],
    outputs: [new Float32Array(blockSize), new Float32Array(blockSize)] as [
      Float32Array,
      Float32Array,
    ],
    lineOut: [new Float32Array(blockSize), new Float32Array(blockSize)] as [
      Float32Array,
      Float32Array,
    ],
    auxOutputs: [new Float32Array(blockSize), new Float32Array(blockSize)] as [
      Float32Array,
      Float32Array,
    ],
    blockSize,
  };
}

const CUSTOM_MODULE_ID = 'universal:custom-stage6-probe';
const CUSTOM_DEPENDENT_ID = 'universal:custom-stage6-analyzer';

function createCustomModuleDef(overrides: Partial<UniversalModuleDefinition> = {}): UniversalModuleDefinition {
  return {
    moduleId: CUSTOM_MODULE_ID,
    name: 'Módulo Extensible de Prueba Etapa 6',
    shortName: 'Probe Ext.',
    description: 'Módulo de prueba externo registrado sin tocar ROMs ni núcleo compartido.',
    category: 'diagnostic-calibration',
    version: '1.2.0',
    author: 'External QA',
    minCoreApiVersion: CORE_UNIVERSAL_MODULE_API_VERSION,
    dependencies: [],
    conflictsWith: [],
    requirements: {
      requiresDsp: false,
      allocatesAudioBuffers: false,
      minChannels: 2,
    },
    inputs: [
      {
        id: 'ctrl-in',
        label: 'Control host',
        signalKind: 'control',
        direction: 'input',
      },
    ],
    outputs: [
      {
        id: 'telemetry-out',
        label: 'Telemetría',
        signalKind: 'telemetry',
        direction: 'output',
      },
    ],
    multiInstance: { policy: 'singleton', maxInstances: 1 },
    persistedInSession: true,
    automatable: false,
    sharedInfrastructureUsed: ['UniversalModuleHost'],
    parameters: [
      {
        key: 'sensitivity',
        label: 'Sensibilidad',
        min: 0,
        max: 10,
        defaultValue: 4,
        step: 0.5,
        unit: 'dB',
        type: 'continuous',
        automatable: false,
      },
    ],
    createRuntime: () => ({
      allocatedBufferBytes: 0,
      dispose: () => {},
    }),
    ...overrides,
  };
}

afterEach(() => {
  try {
    defaultUniversalModuleRegistry.unregisterModule(CUSTOM_DEPENDENT_ID, { force: true });
  } catch {
    // ignore
  }
  try {
    defaultUniversalModuleRegistry.unregisterModule(CUSTOM_MODULE_ID, { force: true });
  } catch {
    // ignore
  }
});

describe('ETAPA 6 — Arquitectura de Módulos Universales de C.A.S.E.', () => {
  it('1. Registra los 5 módulos universales genuinos y protege estrictamente las fronteras arquitectónicas', () => {
    const modules = defaultUniversalModuleRegistry.listModules();
    expect(modules).toHaveLength(BUILTIN_UNIVERSAL_MODULE_IDS.length);
    for (const id of BUILTIN_UNIVERSAL_MODULE_IDS) {
      const def = defaultUniversalModuleRegistry.getDefinition(id);
      expect(def).toBeDefined();
      expect(def!.version).toBe('1.0.0');
      expect(def!.minCoreApiVersion).toBe(CORE_UNIVERSAL_MODULE_API_VERSION);
      expect(def!.sharedInfrastructureUsed.length).toBeGreaterThan(0);
      expect(def!.requirements.allocatesAudioBuffers).toBe(false);
    }

    const isolatedRegistry = defaultUniversalModuleRegistry.cloneForTesting();
    const forbiddenPrefixes = [
      'preamp:custom',
      'eq:custom',
      'heads:ferrite',
      'effect:reverb',
      'fx:chorus',
      'tape:chrome',
      'cassette:metal',
      'rom:geloso',
      'core:clock',
    ];
    for (const badId of forbiddenPrefixes) {
      expect(() =>
        isolatedRegistry.registerModule(createCustomModuleDef({ moduleId: badId }))
      ).toThrow(/reservado/i);
    }

    for (const coreId of ['audio-engine', 'tape-core-kernel', 'transport-engine', 'case-automation']) {
      expect(() =>
        isolatedRegistry.registerModule(createCustomModuleDef({ moduleId: coreId }))
      ).toThrow(/núcleo compartido/i);
    }

    expect(() =>
      isolatedRegistry.registerModule(
        createCustomModuleDef({
          moduleId: 'universal:bad-semver',
          version: '1.0',
        })
      )
    ).toThrow(/semver inválida/i);

    expect(() =>
      isolatedRegistry.registerModule(
        createCustomModuleDef({
          moduleId: 'universal:future-core',
          minCoreApiVersion: '9.0.0',
        })
      )
    ).toThrow(/superior a la versión soportada/i);

    expect(() =>
      isolatedRegistry.registerModule(
        createCustomModuleDef({
          moduleId: 'universal:bad-buffer-claim',
          requirements: {
            requiresDsp: false,
            allocatesAudioBuffers: true,
          },
        })
      )
    ).toThrow(/no requerir DSP/i);
  });

  it('2. Resuelve dependencias por versión semver, conflictos simétricos y extensibilidad sin modificar ROMs ni núcleo', () => {
    const registry = defaultUniversalModuleRegistry.cloneForTesting();

    let runtimeCreated = 0;
    let runtimeDisposed = 0;
    registry.registerModule(
      createCustomModuleDef({
        moduleId: CUSTOM_DEPENDENT_ID,
        name: 'Analizador dependiente de Oscilador',
        shortName: 'Analizador Osc',
        dependencies: [
          {
            moduleId: UNIVERSAL_MODULE_CALIBRATION_OSCILLATOR,
            minVersion: '1.0.0',
            reason: 'Requiere el oscilador universal de referencia activo como generador.',
          },
        ],
        createRuntime: () => {
          runtimeCreated += 1;
          return {
            allocatedBufferBytes: 0,
            dispose: () => {
              runtimeDisposed += 1;
            },
          };
        },
      })
    );

    const ctx244 = buildHostContextFromHardwareConfig(TASCAM_244_HARDWARE_CONFIG, {
      machineId: 'tascam-244',
      audioContextAvailable: true,
      audioBackend: 'audioworklet',
      webMidiSupported: true,
    });
    const host = new UniversalModuleHost(ctx244, registry);

    // No puede habilitarse si la dependencia no está activa
    const blockedDep = host.setModuleEnabled(CUSTOM_DEPENDENT_ID, true);
    expect(blockedDep.ok).toBe(false);
    expect(blockedDep.error).toMatch(/Requiere que el módulo dependiente/i);
    expect(runtimeCreated).toBe(0);

    // Activar primero el oscilador -> ahora el módulo dependiente sí arranca
    expect(host.setModuleEnabled(UNIVERSAL_MODULE_CALIBRATION_OSCILLATOR, true).ok).toBe(true);
    const enabledDep = host.setModuleEnabled(CUSTOM_DEPENDENT_ID, true);
    expect(enabledDep.ok).toBe(true);
    expect(runtimeCreated).toBe(1);

    // No se puede deshabilitar el oscilador sin cascada mientras exista un dependiente activo
    const blockedDisable = host.setModuleEnabled(UNIVERSAL_MODULE_CALIBRATION_OSCILLATOR, false);
    expect(blockedDisable.ok).toBe(false);

    // Con cascadeDependents: true deshabilita ambos en cascada y libera runtimes
    const cascadeDisable = host.setModuleEnabled(UNIVERSAL_MODULE_CALIBRATION_OSCILLATOR, false, {
      cascadeDependents: true,
    });
    expect(cascadeDisable.ok).toBe(true);
    expect(runtimeDisposed).toBe(1);
    expect(host.getRuntimeStats().loadedRuntimeCount).toBe(0);

    // Conflicto simétrico: calibration-oscillator <-> physical-loopback-calibrator
    expect(host.setModuleEnabled(UNIVERSAL_MODULE_CALIBRATION_OSCILLATOR, true).ok).toBe(true);
    const loopbackBlocked = host.setModuleEnabled(UNIVERSAL_MODULE_LOOPBACK_CALIBRATOR, true);
    expect(loopbackBlocked.ok).toBe(false);
    expect(loopbackBlocked.decision?.activeConflicts).toContain(
      UNIVERSAL_MODULE_CALIBRATION_OSCILLATOR
    );
    expect(loopbackBlocked.error).toMatch(/Conflicto técnico/i);

    host.dispose();
  });

  it('3. Evalúa matriz real de compatibilidad en las 8 ROMs y respeta límites multi-instancia', () => {
    for (const romId of INITIAL_ROM_MACHINE_IDS) {
      const rom = defaultRomRegistry.getRom(romId);
      const ctx = buildHostContextFromHardwareConfig(rom.hardwareConfig, {
        machineId: romId,
        audioContextAvailable: true,
        audioBackend: 'audioworklet',
        webMidiSupported: true,
      });

      const oscDecision = defaultUniversalModuleRegistry.evaluateCompatibility(
        UNIVERSAL_MODULE_CALIBRATION_OSCILLATOR,
        ctx
      );
      if (romId === 'fostex-x15' || romId === 'cutec-mr402') {
        expect(oscDecision.compatible).toBe(false);
        expect(oscDecision.status).toBe('incompatible');
        expect(oscDecision.reasons.some((r) => /auxsends = 0/i.test(r))).toBe(true);
      } else if (romId === 'clarion-5500') {
        expect(oscDecision.compatible).toBe(false);
        expect(oscDecision.status).toBe('incompatible');
        expect(oscDecision.reasons.some((r) => /lazo interno cerrado/i.test(r))).toBe(true);
      } else {
        expect(oscDecision.compatible).toBe(true);
        if (romId === 'yamaha-mt44') {
          expect(oscDecision.status).toBe('compatible-with-constraints');
        } else {
          expect(oscDecision.status).toBe('compatible');
        }
      }

      const locatorDecision = defaultUniversalModuleRegistry.evaluateCompatibility(
        UNIVERSAL_MODULE_TRANSPORT_AUTOLOCATOR,
        ctx
      );
      expect(locatorDecision.compatible).toBe(true);
      if (romId === 'tascam-246' || romId === 'clarion-5500') {
        expect(locatorDecision.status).toBe('compatible');
      } else {
        expect(locatorDecision.status).toBe('compatible-with-constraints');
      }
    }

    // Calibrador RTL requiere AudioContext + realtime backend y se bloquea durante grabación
    const offlineCtx = buildHostContextFromHardwareConfig(TASCAM_244_HARDWARE_CONFIG, {
      machineId: 'tascam-244',
      audioContextAvailable: false,
      audioBackend: 'uninitialized',
      isRecordingActive: false,
    });
    const rtlOffline = defaultUniversalModuleRegistry.evaluateCompatibility(
      UNIVERSAL_MODULE_LOOPBACK_CALIBRATOR,
      offlineCtx
    );
    expect(rtlOffline.compatible).toBe(false);
    expect(rtlOffline.reasons.length).toBeGreaterThanOrEqual(2);

    const recCtx = buildHostContextFromHardwareConfig(TASCAM_244_HARDWARE_CONFIG, {
      machineId: 'tascam-244',
      audioContextAvailable: true,
      audioBackend: 'audioworklet',
      isRecordingActive: true,
    });
    expect(
      defaultUniversalModuleRegistry.evaluateCompatibility(
        UNIVERSAL_MODULE_LOOPBACK_CALIBRATOR,
        recCtx
      ).compatible
    ).toBe(false);

    // Límite multi-instancia del Autolocalizador (máx 4)
    const engine = new AudioEngine(undefined, { machineId: 'tascam-246' });
    for (let i = 1; i <= 4; i++) {
      const r = engine.createUniversalModuleInstance(UNIVERSAL_MODULE_TRANSPORT_AUTOLOCATOR, {
        label: `Marca ${i}`,
        params: { inMeters: i, outMeters: i + 2 },
      });
      expect(r.ok).toBe(true);
    }
    const fifth = engine.createUniversalModuleInstance(UNIVERSAL_MODULE_TRANSPORT_AUTOLOCATOR);
    expect(fifth.ok).toBe(false);
    expect(fifth.error).toMatch(/máximo de 4/i);
    engine.dispose();
  });

  it('4. Ciclo de vida lazy y liberación explícita de recursos (sesiones en blanco en cero bytes/runtimes)', () => {
    const engine = new AudioEngine(undefined, { machineId: 'tascam-244' });

    // Sesión en blanco: cero polución en Session y cero runtimes cargados
    expect(engine.getSnapshot().session.universalModules).toBeUndefined();
    const initStats = engine.getUniversalModuleRuntimeStats();
    expect(initStats.totalSessionRecords).toBe(0);
    expect(initStats.loadedRuntimeCount).toBe(0);
    expect(initStats.lazyCreationCount).toBe(0);
    expect(initStats.totalAllocatedBufferBytes).toBe(0);

    // Activación bajo demanda
    const enRes = engine.setUniversalModuleEnabled(UNIVERSAL_MODULE_MIDI_CONTROL_BRIDGE, true);
    expect(enRes.ok).toBe(true);
    expect(enRes.instance?.loadedRuntime).toBe(true);
    expect(engine.getUniversalModuleRuntimeStats().loadedRuntimeCount).toBe(1);
    expect(engine.getUniversalModuleRuntimeStats().lazyCreationCount).toBe(1);
    expect(engine.getUniversalModuleRuntimeStats().totalAllocatedBufferBytes).toBe(0);

    // Desactivación -> libera runtime conservando registro
    expect(engine.setUniversalModuleEnabled(UNIVERSAL_MODULE_MIDI_CONTROL_BRIDGE, false).ok).toBe(
      true
    );
    const statsDisabled = engine.getUniversalModuleRuntimeStats();
    expect(statsDisabled.loadedRuntimeCount).toBe(0);
    expect(statsDisabled.totalDisposedCount).toBe(1);
    expect(statsDisabled.totalSessionRecords).toBe(1);

    // Reactivar y cambiar de máquina -> libera runtimes de la máquina anterior
    expect(engine.setUniversalModuleEnabled(UNIVERSAL_MODULE_MIDI_CONTROL_BRIDGE, true).ok).toBe(
      true
    );
    expect(engine.getUniversalModuleRuntimeStats().loadedRuntimeCount).toBe(1);
    engine.selectMachine('fostex-x15');
    const x15Stats = engine.getUniversalModuleRuntimeStats();
    expect(x15Stats.machineId).toBe('fostex-x15');
    expect(x15Stats.loadedRuntimeCount).toBe(0);
    expect(engine.getSnapshot().session.universalModules).toBeUndefined();

    engine.dispose();
  });

  it('5. Persistencia portable, compatibilidad retroactiva Etapa 1-5 y recuperación no destructiva de módulos no disponibles', () => {
    defaultUniversalModuleRegistry.registerModule(createCustomModuleDef());

    const engine = new AudioEngine(undefined, { machineId: 'teac-144' });
    const created = engine.createUniversalModuleInstance(CUSTOM_MODULE_ID, {
      params: { sensitivity: 7.5 },
      label: 'Sonda Externa QA',
    });
    expect(created.ok).toBe(true);

    const oscCreated = engine.createUniversalModuleInstance(UNIVERSAL_MODULE_CALIBRATION_OSCILLATOR, {
      params: { frequencyHz: 440, levelDb: -18, waveform: 1 },
    });
    expect(oscCreated.ok).toBe(true);

    const pkg = exportPortableSessionPackage(
      engine.getSnapshot().session,
      engine.getCassetteBundle()
    );
    const parsed = parsePortableSessionPackage(pkg);

    // Simular reapertura sin el módulo personalizado instalado
    defaultUniversalModuleRegistry.unregisterModule(CUSTOM_MODULE_ID, { force: true });

    const restored = new AudioEngine();
    restored.loadFullSession(parsed.session, parsed.cassette);

    const reportMissing = restored.inspectUniversalModules();
    expect(reportMissing.hasUnavailableModules).toBe(true);
    expect(reportMissing.unavailableCount).toBe(1);
    const missingEntry = reportMissing.entries.find((e) => e.record.moduleId === CUSTOM_MODULE_ID);
    expect(missingEntry).toBeDefined();
    expect(missingEntry!.status).toBe('unavailable-preserved');
    expect(missingEntry!.record.params.sensitivity).toBe(7.5);
    expect(missingEntry!.record.label).toBe('Sonda Externa QA');

    // Reinstalar el módulo personalizado y verificar recuperación dinámica sin perder parámetros
    defaultUniversalModuleRegistry.registerModule(createCustomModuleDef());
    restored.refreshUniversalModulesState();
    const reportRecovered = restored.inspectUniversalModules();
    expect(reportRecovered.hasUnavailableModules).toBe(false);
    const recoveredEntry = reportRecovered.entries.find((e) => e.record.moduleId === CUSTOM_MODULE_ID);
    expect(recoveredEntry?.status).toBe('active');
    expect(recoveredEntry?.record.params.sensitivity).toBe(7.5);

    // Compatibilidad retroactiva de sesión antigua Etapa 1-5 sin `universalModules`
    const legacy = createInitialSessionForMachine({
      id: 'legacy-144',
      cassetteId: 'cas-144',
      machineId: 'teac-144',
    });
    delete legacy.universalModules;
    const normalizedLegacy = normalizeLoadedSession(legacy);
    expect(normalizedLegacy.universalModules).toBeUndefined();
    expect(inspectSessionUniversalModules(normalizedLegacy).entries).toHaveLength(0);

    engine.dispose();
    restored.dispose();
  });

  it('6. Paridad DSP real de Calibration Oscillator entre TapeCoreKernel, WorkletProcessorCore y Offline Mixdown (y bloqueo en X-15 / MR402)', () => {
    // Bloqueo en Fostex X-15 y Cutec MR402 (sin Aux Send hardware)
    for (const blockedMachine of ['fostex-x15', 'cutec-mr402'] as const) {
      const blockedEngine = new AudioEngine(undefined, { machineId: blockedMachine });
      const res = blockedEngine.setUniversalModuleEnabled(
        UNIVERSAL_MODULE_CALIBRATION_OSCILLATOR,
        true
      );
      expect(res.ok).toBe(false);
      expect(blockedEngine.getCalibrationOscillatorPayload()).toBeNull();
      blockedEngine.dispose();
    }

    // Bloqueo en Clarion 5500 (lazo interno cerrado XD Send -> XA Echo sin envío AUX general)
    {
      const clarionEngine = new AudioEngine(undefined, { machineId: 'clarion-5500' });
      const res = clarionEngine.setUniversalModuleEnabled(
        UNIVERSAL_MODULE_CALIBRATION_OSCILLATOR,
        true
      );
      expect(res.ok).toBe(false);
      expect(clarionEngine.getCalibrationOscillatorPayload()).toBeNull();
      clarionEngine.dispose();
    }

    // Ejecución DSP real en TASCAM 244 y Yamaha MT44 (ambos con envío AUX general)
    for (const machineId of ['tascam-244', 'yamaha-mt44'] as const) {
      const engine = new AudioEngine(undefined, { machineId });
      engine.setMasterFader(0.7);

      // En silencio inicial, mixdown offline solo contiene el piso térmico analógico (< -60 dBFS)
      const baselineMix = engine.renderStereoMixdown('Sin oscilador');
      const baselineRms = computeRms(baselineMix.externalSupport.leftChannel);
      expect(baselineRms).toBeLessThan(0.001);

      // Habilitar Oscilador de Calibración (1000 Hz, -20 dBFS -> amplitud 0.1 lineal antes de master)
      const enabledRes = engine.setUniversalModuleEnabled(
        UNIVERSAL_MODULE_CALIBRATION_OSCILLATOR,
        true,
        {
          params: { frequencyHz: 1000, levelDb: -20, waveform: 0 },
        }
      );
      expect(enabledRes.ok).toBe(true);
      expect(engine.getCalibrationOscillatorPayload()).not.toBeNull();

      // Mixdown offline debe reflejar tono calibrado real (>20x sobre el piso térmico basal)
      const activeMix = engine.renderStereoMixdown('Oscilador activo');
      const rmsActive = computeRms(activeMix.externalSupport.leftChannel);
      expect(rmsActive).toBeGreaterThan(Math.max(0.02, baselineRms * 20));

      // Bypass debe silenciar el tono devolviendo el mixdown al piso térmico basal
      engine.setUniversalModuleParameters(
        UNIVERSAL_MODULE_CALIBRATION_OSCILLATOR,
        {},
        { bypassed: true }
      );
      expect(engine.getCalibrationOscillatorPayload()).toBeNull();
      const bypassedMix = engine.renderStereoMixdown('Oscilador bypass');
      expect(computeRms(bypassedMix.externalSupport.leftChannel)).toBeLessThan(0.001);

      engine.dispose();
    }

    // Verificación directa en TapeCoreKernel + WorkletProcessorCore (idle sleep y sample-accurate)
    const kernelTape = new SparseTapeMedium(
      20,
      TASCAM_244_HARDWARE_CONFIG.cassette.defaultFormatSpec.nominalSpeedMetersPerSec,
      PROJECT_SAMPLE_RATE,
      4
    );
    const kernelTransport = new TransportEngine(
      20,
      TASCAM_244_HARDWARE_CONFIG.transport,
      TASCAM_244_HARDWARE_CONFIG.cassette.defaultFormatSpec,
      extractTransportControls(TASCAM_244_HARDWARE_CONFIG.controls)
    );
    const kernel = new Tascam244DspKernel(
      PROJECT_SAMPLE_RATE,
      kernelTape,
      kernelTransport,
      TASCAM_244_HARDWARE_CONFIG
    );
    kernel.setMasterFader(0.7, true);
    // Estabilizar STOP para entrar en idle fast-path (>= 512 frames en silencio)
    kernel.processBlock(makeDummyBlockOutputs(512));
    kernel.processBlock(makeDummyBlockOutputs(512));
    expect(kernel.isIdleSettledForHost()).toBe(true);

    kernel.setCalibrationOscillatorState({
      instanceId: UNIVERSAL_MODULE_CALIBRATION_OSCILLATOR,
      enabled: true,
      bypassed: false,
      frequencyHz: 1000,
      levelDb: -20,
      waveform: 0,
    });
    expect(kernel.isIdleSettledForHost()).toBe(false);

    const blk = makeDummyBlockOutputs(256);
    kernel.processBlock(blk);
    expect(computeRms(blk.outputs[0], 0, 1)).toBeGreaterThan(0.02);

    // Al desactivar regresa a reposo digital exacto
    kernel.setCalibrationOscillatorState(null);
    const blkMuted = makeDummyBlockOutputs(256);
    kernel.processBlock(blkMuted);
    expect(computeRms(blkMuted.outputs[0], 0, 1)).toBe(0);
    kernel.dispose();

    // WorkletProcessorCore parity
    const engineForInit = new AudioEngine(undefined, { machineId: 'tascam-244' });
    engineForInit.setUniversalModuleEnabled(UNIVERSAL_MODULE_CALIBRATION_OSCILLATOR, true, {
      params: { frequencyHz: 1000, levelDb: -16, waveform: 0 },
    });
    const sessionSnap = engineForInit.getSnapshot();
    const core = new WorkletProcessorCore(
      PROJECT_SAMPLE_RATE,
      () => {},
      sessionSnap.cassette.totalLengthMeters,
      'tascam-244',
      { projectSampleRate: PROJECT_SAMPLE_RATE }
    );
    core.handleMessage({
      type: 'initState',
      machineId: 'tascam-244',
      sampleRate: PROJECT_SAMPLE_RATE,
      totalLengthMeters: sessionSnap.cassette.totalLengthMeters,
      channels: sessionSnap.session.mixer.channels.map((c) => ({ ...c })),
      recordingMode: sessionSnap.session.recordingMode,
      monitoringMode: sessionSnap.session.monitoringMode,
      dbxEnabled: sessionSnap.session.mixer.dbxGlobalEnabled,
      masterFader: 0.7,
      auxReturnGain: 0,
      auxLoopback: false,
      phonesLevel: 0.5,
      availablePhysicalInputs: 2,
      cassetteProfile: {
        formulationId: sessionSnap.cassette.formulationId,
        biasOffset: 0.5,
        coercivityRetention: 1,
        defects: [],
      },
      transportSnapshot: sessionSnap.session.transport,
      universalRouting: sessionSnap.universalRouting,
      calibrationOscillator: engineForInit.getCalibrationOscillatorPayload(),
    });
    const wOutL = new Float32Array(256);
    const wOutR = new Float32Array(256);
    core.process([], wOutL, wOutR, 256);
    expect(computeRms(wOutL, 0, 1)).toBeGreaterThan(0.03);
    core.handleMessage({ type: 'dispose' });
    engineForInit.dispose();
  });

  it('7. Integra automatización Etapa 3 (um:<instanceId>:<paramKey>) solo cuando es compatible y activo', () => {
    const engine = new AudioEngine(undefined, { machineId: 'tascam-244' });
    const targetFreq = `um:${UNIVERSAL_MODULE_CALIBRATION_OSCILLATOR}:frequencyHz` as const;
    const targetLevel = `um:${UNIVERSAL_MODULE_CALIBRATION_OSCILLATOR}:levelDb` as const;
    const nonAutomatableWave = `um:${UNIVERSAL_MODULE_CALIBRATION_OSCILLATOR}:waveform` as const;

    // Antes de activar el módulo, el target no figura en sesión
    expect(
      isAutomationTargetSupportedForSession(
        targetFreq,
        engine.getSnapshot().session,
        engine.getSnapshot().hardwareConfig
      )
    ).toBe(false);

    // Activar módulo en TASCAM 244 -> targets automatizables expuestos
    expect(engine.setUniversalModuleEnabled(UNIVERSAL_MODULE_CALIBRATION_OSCILLATOR, true).ok).toBe(
      true
    );
    const snap = engine.getSnapshot();
    const targets = listAutomatableTargetsForSession(snap.session, snap.hardwareConfig);
    expect(targets.some((t) => t.target === targetFreq)).toBe(true);
    expect(targets.some((t) => t.target === targetLevel)).toBe(true);
    expect(targets.some((t) => t.target === nonAutomatableWave)).toBe(false);

    expect(
      clampAutomationValue(
        targetFreq,
        99000,
        snap.universalRouting,
        snap.hardwareConfig,
        undefined,
        undefined,
        snap.session
      )
    ).toBe(18000);

    // Control en vivo a través del contrato unificado Etapa 3
    expect(engine.setAutomationTargetValue(targetFreq, 2500)).toBe(true);
    expect(engine.getCalibrationOscillatorPayload()?.frequencyHz).toBe(2500);

    // Modulación por muestra en TapeCoreKernel con carril de automatización activo
    engine.setAutomationEnabled(true);
    engine.setAutomationMode('read');
    engine.upsertAutomationPoint(targetLevel, 0, -32);
    engine.upsertAutomationPoint(targetLevel, 0.2, -10);

    const kTape = new SparseTapeMedium(
      20,
      TASCAM_244_HARDWARE_CONFIG.cassette.defaultFormatSpec.nominalSpeedMetersPerSec,
      PROJECT_SAMPLE_RATE,
      4
    );
    const kTransport = new TransportEngine(
      20,
      TASCAM_244_HARDWARE_CONFIG.transport,
      TASCAM_244_HARDWARE_CONFIG.cassette.defaultFormatSpec,
      extractTransportControls(TASCAM_244_HARDWARE_CONFIG.controls)
    );
    const k = new Tascam244DspKernel(
      PROJECT_SAMPLE_RATE,
      kTape,
      kTransport,
      TASCAM_244_HARDWARE_CONFIG
    );
    k.setMasterFader(0.7, true);
    k.setCalibrationOscillatorState(engine.getCalibrationOscillatorPayload());
    k.setAutomationState(engine.getAutomationState());

    kTransport.seekToMeters(0);
    const bQuiet = makeDummyBlockOutputs(512);
    k.processBlock(bQuiet);

    kTransport.seekToMeters(0.2);
    const bLoud = makeDummyBlockOutputs(512);
    k.processBlock(bLoud);

    expect(computeRms(bLoud.outputs[0], 0.1, 0.9)).toBeGreaterThan(
      computeRms(bQuiet.outputs[0], 0.1, 0.9) * 3
    );
    k.dispose();
    engine.dispose();
  });

  it('8. Sincroniza Lab Cabeza/Cinta sin alterar cabezales fijos de la ROM y Autolocalizador con TransportEngine', () => {
    const engine = new AudioEngine(undefined, { machineId: 'teac-144' });
    const romHeadsBefore = engine.getSnapshot().hardwareConfig.heads.recPlayMaterial.value;

    // Habilitar Laboratorio de Compatibilidad vía Módulos Universales
    const labRes = engine.setUniversalModuleEnabled(UNIVERSAL_MODULE_COMPATIBILITY_LAB, true, {
      params: {
        virtualAzimuthOffsetDeg: 2.5,
        speedOverrideRatio: 1.5,
      },
    });
    expect(labRes.ok).toBe(true);
    expect(engine.getSnapshot().experimentalLabConfig.enabled).toBe(true);
    expect(engine.getSnapshot().experimentalLabConfig.virtualAzimuthOffsetDeg).toBeCloseTo(2.5, 4);
    expect(engine.getSnapshot().experimentalLabConfig.speedOverrideRatio).toBeCloseTo(1.5, 4);
    expect(engine.getSnapshot().hardwareConfig.heads.recPlayMaterial.value).toBe(romHeadsBefore);

    // Sincronización bidireccional desde setExperimentalLabConfig
    engine.setExperimentalLabConfig({ enabled: false });
    const labInstAfter = engine
      .getUniversalModuleInstances()
      .find((i) => i.moduleId === UNIVERSAL_MODULE_COMPATIBILITY_LAB);
    expect(labInstAfter?.enabled).toBe(false);

    // Autolocalizador A-B sincronizado con TransportEngine loop (sobre material grabado demo)
    engine.resetToDemoCassette();
    const avail = engine.getSnapshot().availableMaterialMeters;
    const inM = 0.1;
    const outM = Math.max(0.2, Math.min(0.4, Math.floor(avail * 10) / 10));
    const loc = engine.createUniversalModuleInstance(UNIVERSAL_MODULE_TRANSPORT_AUTOLOCATOR, {
      label: 'Estribillo',
      params: { inMeters: inM, outMeters: outM, loopEnabled: 1 },
    });
    expect(loc.ok).toBe(true);
    expect(engine.getSnapshot().loop.enabled).toBe(true);
    expect(engine.getSnapshot().loop.inMeters).toBeCloseTo(inM, 3);
    expect(engine.getSnapshot().loop.outMeters).toBeCloseTo(outM, 3);

    engine.dispose();
  });

  it('9. Renderizado UI de UniversalModulesManagerDialog muestra compatibilidad real por ROM y estado lazy', () => {
    const engine244 = new AudioEngine(undefined, { machineId: 'tascam-244' });
    engine244.setUniversalModuleEnabled(UNIVERSAL_MODULE_CALIBRATION_OSCILLATOR, true);
    const snap244 = engine244.getSnapshot();

    const html244 = renderToStaticMarkup(
      React.createElement(UniversalModulesManagerDialog, {
        open: true,
        hostMachineId: 'tascam-244',
        hardwareConfig: snap244.hardwareConfig,
        catalog: engine244.listUniversalModules({ includeUnavailable: true }),
        instances: snap244.universalModules!.instances,
        inspection: snap244.universalModules!.inspection,
        runtimeStats: snap244.universalModules!.runtimeStats,
        evaluateCompatibility: (id) => engine244.evaluateUniversalModuleCompatibility(id),
        onClose: vi.fn(),
        onCreateInstance: vi.fn(),
        onSetModuleEnabled: vi.fn(),
        onRemoveInstance: vi.fn(),
        onUpdateParameters: vi.fn(),
      })
    );
    expect(html244).toContain('data-testid="stage6-universal-modules-dialog"');
    expect(html244).toContain('Buffers asignados: <strong>0 B</strong>');
    expect(html244).toContain('Runtime activo (lazy)');
    expect(html244).toContain('Target Etapa 3: um:universal:calibration-oscillator:frequencyHz');

    // Fostex X-15 muestra Incompatible para el Oscilador de Calibración por falta de Aux Send
    const engineX15 = new AudioEngine(undefined, { machineId: 'fostex-x15' });
    const snapX15 = engineX15.getSnapshot();
    const htmlX15 = renderToStaticMarkup(
      React.createElement(UniversalModulesManagerDialog, {
        open: true,
        hostMachineId: 'fostex-x15',
        hardwareConfig: snapX15.hardwareConfig,
        catalog: engineX15.listUniversalModules({ includeUnavailable: true }),
        instances: snapX15.universalModules!.instances,
        inspection: snapX15.universalModules!.inspection,
        runtimeStats: snapX15.universalModules!.runtimeStats,
        evaluateCompatibility: (id) => engineX15.evaluateUniversalModuleCompatibility(id),
        onClose: vi.fn(),
        onCreateInstance: vi.fn(),
        onSetModuleEnabled: vi.fn(),
        onRemoveInstance: vi.fn(),
        onUpdateParameters: vi.fn(),
      })
    );
    expect(htmlX15).toContain('auxSends = 0');
    expect(htmlX15).toContain('Incompatible');
    expect(htmlX15).toContain('Runtimes cargados (lazy): <strong>0</strong>');

    engine244.dispose();
    engineX15.dispose();
  });
});
