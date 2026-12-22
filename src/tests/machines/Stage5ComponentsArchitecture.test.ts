import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PROJECT_SAMPLE_RATE } from '../../audio/AudioStandard';
import { createIdleStageMeterTelemetry } from '../../dsp/metering/ChannelMeter';
import { AudioEngine } from '../../engine/AudioEngine';
import { param } from '../../machines/Machine';
import {
  defaultComponentRegistry,
  InterchangeableComponentRegistry,
} from '../../machines/components/InterchangeableComponentRegistry';
import {
  evaluateStage5ComponentCompatibility,
  resolveEqualizerModuleConfig,
  resolvePreampModuleConfig,
} from '../../machines/HardwareModuleCatalog';
import { defaultRomRegistry } from '../../machines/rom/RomRegistry';
import { INITIAL_ROM_MACHINE_IDS } from '../../machines/rom/RomTypes';
import { TASCAM_244_HARDWARE_CONFIG } from '../../machines/tascam244/Tascam244Config';
import { TEAC_144_HARDWARE_CONFIG } from '../../machines/teac144/Teac144Config';
import { MixerChannel } from '../../mixer/Channel';
import { describeAutomationTarget } from '../../session/CaseAutomation';
import {
  createInitialSessionForMachine,
  inspectSessionComponentCompatibility,
  normalizeLoadedSession,
} from '../../session/Session';
import {
  exportPortableSessionPackage,
  parsePortableSessionPackage,
} from '../../session/SessionPersistence';
import { PreampEqManagerDialog } from '../../ui/components/PreampEqManagerDialog';
import { ChannelStrip244 } from '../../ui/mixer/ChannelStrip244';

function measureGainDb(
  fn: (sample: number) => number,
  freqHz: number,
  sampleRate = PROJECT_SAMPLE_RATE
): number {
  const settle = Math.floor(sampleRate * 0.1);
  const measure = Math.floor(sampleRate * 0.08);
  const amp = 0.04;
  let inSq = 0;
  let outSq = 0;
  for (let i = 0; i < settle + measure; i++) {
    const x = amp * Math.sin((2 * Math.PI * freqHz * i) / sampleRate);
    const y = fn(x);
    if (i >= settle) {
      inSq += x * x;
      outSq += y * y;
    }
  }
  return (
    20 *
    Math.log10(
      Math.max(1e-12, Math.sqrt(outSq / measure)) /
        Math.max(1e-12, Math.sqrt(inSq / measure))
    )
  );
}

function computeRmsWindow(buf: Float32Array, sr: number, startSec = 0.15, endSec = 0.85): number {
  const start = Math.floor(sr * startSec);
  const end = Math.min(buf.length, Math.floor(sr * endSec));
  let sum = 0;
  for (let i = start; i < end; i++) {
    sum += buf[i] * buf[i];
  }
  return Math.sqrt(sum / Math.max(1, end - start));
}

const CUSTOM_PRE_ID = 'ext-stage5-custom-pre-v1';
const CUSTOM_EQ_ID = 'ext-stage5-custom-eq-v1';

afterEach(() => {
  try {
    defaultComponentRegistry.unregisterComponent(CUSTOM_PRE_ID);
  } catch {
    // ignore cleanup if absent
  }
  try {
    defaultComponentRegistry.unregisterComponent(CUSTOM_EQ_ID);
  } catch {
    // ignore cleanup if absent
  }
});

describe('ETAPA 5 — Sistema funcional de componentes intercambiables PRE y EQ', () => {
  it('1. Registra los 8 PRE y 8 EQ de fábrica, separa definición de ranura activa y bloquea cabezales/efectos/universales', () => {
    const registry = new InterchangeableComponentRegistry(true);
    const preamps = registry.listComponents('preamp');
    const eqs = registry.listComponents('equalizer');

    expect(preamps).toHaveLength(8);
    expect(eqs).toHaveLength(8);

    const allIds = new Set([...preamps, ...eqs].map((c) => c.componentId));
    expect(allIds.size).toBe(16);

    for (const romId of INITIAL_ROM_MACHINE_IDS) {
      const fPre = registry.getFactoryPreampDefinition(romId);
      const fEq = registry.getFactoryEqDefinition(romId);
      expect(fPre.originMachineId).toBe(romId);
      expect(fEq.originMachineId).toBe(romId);
      expect(fPre.kind).toBe('preamp');
      expect(fEq.kind).toBe('equalizer');
    }

    // Exclusividad estricta PRE y EQ: rechazar cabezales, efectos, cintas y módulos universales
    expect(() =>
      registry.registerComponent({
        componentId: 'head:custom-ferrite',
        kind: 'head' as never,
        name: 'Forbidden Head',
        shortName: 'Head',
        manufacturer: 'Test',
      })
    ).toThrow(/only supports 'preamp' and 'equalizer'/i);

    expect(() =>
      registry.registerComponent({
        componentId: 'effect:chorus-bucket',
        kind: 'preamp',
        name: 'Forbidden Effect',
        shortName: 'Chorus',
        manufacturer: 'Test',
        preampConfig: TASCAM_244_HARDWARE_CONFIG.preamp,
      })
    ).toThrow(/not interchangeable Stage 5/i);

    expect(() =>
      registry.registerComponent({
        componentId: 'head:bypass-head',
        kind: 'equalizer',
        name: 'Forbidden Head Prefix',
        shortName: 'Head',
        manufacturer: 'Test',
        equalizerConfig: TASCAM_244_HARDWARE_CONFIG.equalizer,
      })
    ).toThrow(/not interchangeable Stage 5/i);

    // No se permite borrar componentes de fábrica de ROM
    expect(() => registry.unregisterComponent('preamp:teac-144')).toThrow(/Factory ROM component/);
  });

  it('2. Evalúa compatibilidad eléctrica real por ROM (advertencias -20 dBV vs -10 dBV y estado no disponible)', () => {
    const registry = new InterchangeableComponentRegistry(true);

    // CUTEC MR402 (-20 dBV, sin trim continuo) instalado en TASCAM 244 (-10 dBV, con trim + OL) -> compatible con advertencia
    const cutecOn244 = registry.evaluatePreampInstallation('tascam-244', 'cutec-mr402');
    expect(cutecOn244.compatible).toBe(true);
    expect(cutecOn244.status).toBe('compatible-with-adapter-warning');
    expect(cutecOn244.warnings.length).toBeGreaterThan(0);

    // TEAC 144 -> TASCAM 244 (ambos -10 dBV line, trim +50 dB) -> compatible
    const teacOn244 = registry.evaluatePreampInstallation('tascam-244', 'teac-144');
    expect(teacOn244.compatible).toBe(true);

    // Componente inexistente o marcado unavailable -> incompatible / no disponible
    const missingEval = registry.evaluatePreampInstallation('teac-144', 'non-existent-pre');
    expect(missingEval.compatible).toBe(false);
    expect(missingEval.isAvailable).toBe(false);
    expect(missingEval.status).toBe('incompatible');

    registry.registerComponent({
      componentId: CUSTOM_PRE_ID,
      kind: 'preamp',
      name: 'Ext Studio Pre',
      shortName: 'ExtPre',
      manufacturer: 'Custom Lab',
      releaseYear: 1984,
      preampConfig: {
        ...TASCAM_244_HARDWARE_CONFIG.preamp,
        trimRangeDb: param(46, 'VERIFIED', 'Custom ext preamp trim'),
      },
    });
    expect(registry.evaluatePreampInstallation('teac-144', CUSTOM_PRE_ID).compatible).toBe(true);
    registry.setComponentAvailability(CUSTOM_PRE_ID, 'unavailable');
    const unavailEval = registry.evaluatePreampInstallation('teac-144', CUSTOM_PRE_ID);
    expect(unavailEval.compatible).toBe(false);
    expect(unavailEval.isAvailable).toBe(false);

    // También funciona el punto de entrada de HardwareModuleCatalog
    const catEval = evaluateStage5ComponentCompatibility('tascam-244', 'equalizer', 'teac-144');
    expect(catEval.compatible).toBe(true);
  });

  it('3. Regla estricta CUTEC MR402: rechaza EQ en ranura nativa, solo permite por inserción virtual externa explícita y mantiene ROM intacta', () => {
    const registry = new InterchangeableComponentRegistry(true);

    // Por defecto (sin inserción virtual externa), CUTEC MR402 rechaza instalar un EQ ajeno
    const nativeAttempt = registry.evaluateEqInstallation('cutec-mr402', 'tascam-244', {
      connectionMode: 'native-circuit-slot',
    });
    expect(nativeAttempt.compatible).toBe(false);
    expect(nativeAttempt.hasNativeSlot).toBe(false);
    expect(nativeAttempt.status).toBe('incompatible');
    expect(nativeAttempt.headsPreservedUnchanged).toBe(true);

    // Con inserción virtual externa explícita, CUTEC MR402 sí lo habilita con advertencia clara
    const virtualAttempt = registry.evaluateEqInstallation('cutec-mr402', 'tascam-244', {
      connectionMode: 'virtual-external-insert',
    });
    expect(virtualAttempt.compatible).toBe(true);
    expect(virtualAttempt.hasNativeSlot).toBe(false);
    expect(virtualAttempt.virtualExternalInsertUsed).toBe(true);
    expect(virtualAttempt.connectionMode).toBe('virtual-external-insert');
    expect(virtualAttempt.status).toBe('compatible-with-adapter-warning');

    // En AudioEngine sobre CUTEC MR402:
    const engine = new AudioEngine(undefined, { machineId: 'cutec-mr402' });
    const rejected = engine.installChannelEq(0, 'tascam-244');
    expect(rejected.ok).toBe(false);
    expect(engine.getCutecMr402Extension().channels[0].eqModelId).toBe('cutec-mr402');

    const accepted = engine.installChannelEq(0, 'tascam-244', {
      connectionMode: 'virtual-external-insert',
    });
    expect(accepted.ok).toBe(true);
    expect(engine.getCutecMr402Extension().channels[0].eqModelId).toBe('tascam-244');
    expect(engine.getCutecMr402Extension().channels[0].eqConnectionMode).toBe(
      'virtual-external-insert'
    );

    // La identidad y arquitectura de CUTEC MR402 siguen intactas
    const snap = engine.getSnapshot();
    expect(snap.session.machineId).toBe('cutec-mr402');
    expect(snap.hardwareConfig.identity.machineId).toBe('cutec-mr402');
    expect(snap.hardwareConfig.noiseReduction.system).toBe('none');
    expect(snap.hardwareConfig.heads.recPlayMaterial.value).toContain('Permalloy');
    engine.dispose();
  });

  it('4. Bypass determinista de PRE y EQ: limpia estado DSP, evita doble instancia y conserva parámetros al reactivar', () => {
    const ch = new MixerChannel(
      PROJECT_SAMPLE_RATE,
      {
        id: 1,
        inputSelect: 'mic-line',
        preampModelId: 'tascam-244',
        eqModelId: 'tascam-244',
        preampBypassed: false,
        eqBypassed: false,
        trimDb: 36,
        eqLowMidFreqHz: 400,
        eqLowMidGainDb: 15,
        eqMidHighFreqHz: 3000,
        eqMidHighGainDb: 12,
        auxMode: 'off',
        auxGain: 0,
        auxPan: 0,
        fader: 0.75,
        pan: 0,
        busLAssign: 'off',
        busRAssign: 'off',
        tapeCueGain: 0.75,
        tapeCuePan: 0,
      },
      {
        machineId: 'teac-144',
        preamp: TEAC_144_HARDWARE_CONFIG.preamp,
        equalizer: TEAC_144_HARDWARE_CONFIG.equalizer,
      }
    );

    const activePreGain1k = measureGainDb(
      (x) => ch.processSample(x * 0.01).preFaderPreInsert / (x * 0.01 || 1e-12),
      1000
    );
    expect(activePreGain1k).toBeGreaterThan(30);

    // Con Signal alto y Trim +36 dB se enciende LED OL con PRE activo
    for (let i = 0; i < 64; i++) {
      ch.processSample(0.6 * Math.sin((2 * Math.PI * 1000 * i) / PROJECT_SAMPLE_RATE));
    }
    expect(ch.isPreampOverloadLedLit()).toBe(true);

    // Activar bypass PRE: ganancia unitaria limpia (0 dB) y LED OL apagado
    ch.applyState({
      ...ch.getState(),
      preampBypassed: true,
    });
    expect(ch.isPreampOverloadLedLit()).toBe(false);
    const bypassedPreGain1k = measureGainDb(
      (x) => ch.processSample(x).preFaderPreInsert,
      1000
    );
    expect(Math.abs(bypassedPreGain1k)).toBeLessThan(0.05);

    // Bypass EQ sobre entrada 'tape' -> respuesta plana ~0 dB incluso con ganancias en +15/+12 dB guardadas
    ch.applyState({
      ...ch.getState(),
      inputSelect: 'tape',
      preampBypassed: false,
      eqBypassed: true,
    });
    const eqBypassedAt400 = measureGainDb((x) => ch.processSample(x).postEqSample, 400);
    expect(Math.abs(eqBypassedAt400)).toBeLessThan(0.05);

    // Desactivar bypass EQ: recupera exactamente el boost +15 dB sin perder valores
    ch.applyState({
      ...ch.getState(),
      eqBypassed: false,
    });
    const eqRestoredAt400 = measureGainDb((x) => ch.processSample(x).postEqSample, 400);
    expect(eqRestoredAt400).toBeGreaterThan(14.0);
    expect(eqRestoredAt400).toBeLessThan(18.0); // prueba una sola instancia activa (no +30 dB)
  });

  it('5. Persistencia portable, compatibilidad retroactiva Etapa 1-4 y recuperación no destructiva de componentes faltantes', () => {
    defaultComponentRegistry.registerComponent({
      componentId: CUSTOM_PRE_ID,
      kind: 'preamp',
      name: 'Session Ext Pre',
      shortName: 'SessExtPre',
      manufacturer: 'Studio Mod',
      releaseYear: 1984,
      preampConfig: {
        ...TASCAM_244_HARDWARE_CONFIG.preamp,
        trimRangeDb: param(42, 'VERIFIED', 'Custom pre'),
      },
    });
    defaultComponentRegistry.registerComponent({
      componentId: CUSTOM_EQ_ID,
      kind: 'equalizer',
      name: 'Session Ext EQ',
      shortName: 'SessExtEQ',
      manufacturer: 'Studio Mod',
      releaseYear: 1984,
      equalizerConfig: {
        ...TASCAM_244_HARDWARE_CONFIG.equalizer,
        gainRangeDb: param(14, 'VERIFIED', 'Custom eq'),
      },
    });

    const engine = new AudioEngine(undefined, { machineId: 'fostex-250' });
    expect(engine.installChannelPreamp(0, CUSTOM_PRE_ID).ok).toBe(true);
    expect(engine.installChannelEq(0, CUSTOM_EQ_ID).ok).toBe(true);
    engine.setChannelPreampBypass(0, false);
    engine.setChannelEqBypass(0, true);
    const ch0 = engine.getSnapshot().session.mixer.channels[0];
    engine.updateChannel(0, { ...ch0, trimDb: 33, eqLowMidGainDb: 11 });

    const pkg = exportPortableSessionPackage(
      engine.getSnapshot().session,
      engine.getCassetteBundle()
    );
    const parsed = parsePortableSessionPackage(pkg);

    // Desregistrar extensiones para simular sesión reabierta sin esos módulos instalados
    defaultComponentRegistry.unregisterComponent(CUSTOM_PRE_ID);
    defaultComponentRegistry.unregisterComponent(CUSTOM_EQ_ID);

    const restoredEngine = new AudioEngine();
    restoredEngine.loadFullSession(parsed.session, parsed.cassette);

    const reloadedCh0 = restoredEngine.getSnapshot().session.mixer.channels[0];
    // Conserva identidad y parámetros sin sobrescribir ni destruir la referencia
    expect(reloadedCh0.preampModelId).toBe(CUSTOM_PRE_ID);
    expect(reloadedCh0.eqModelId).toBe(CUSTOM_EQ_ID);
    expect(reloadedCh0.trimDb).toBe(33);
    expect(reloadedCh0.eqLowMidGainDb).toBe(11);
    expect(reloadedCh0.eqBypassed).toBe(true);

    // Inspección reporta no disponible + respaldo seguro activo
    const reportMissing = restoredEngine.inspectChannelComponents();
    expect(reportMissing.hasUnavailableComponents).toBe(true);
    expect(reportMissing.channels[0].preamp.isAvailable).toBe(false);
    expect(reportMissing.channels[0].preamp.preservedUnavailableId).toBe(CUSTOM_PRE_ID);
    expect(reportMissing.channels[0].preamp.resolvedModelId).toBe('fostex-250');

    // Al volver a registrar los componentes, se recupera automáticamente sin recargar la sesión
    defaultComponentRegistry.registerComponent({
      componentId: CUSTOM_PRE_ID,
      kind: 'preamp',
      name: 'Session Ext Pre',
      shortName: 'SessExtPre',
      manufacturer: 'Studio Mod',
      releaseYear: 1984,
      preampConfig: {
        ...TASCAM_244_HARDWARE_CONFIG.preamp,
        trimRangeDb: param(42, 'VERIFIED', 'Custom pre'),
      },
    });
    defaultComponentRegistry.registerComponent({
      componentId: CUSTOM_EQ_ID,
      kind: 'equalizer',
      name: 'Session Ext EQ',
      shortName: 'SessExtEQ',
      manufacturer: 'Studio Mod',
      releaseYear: 1984,
      equalizerConfig: {
        ...TASCAM_244_HARDWARE_CONFIG.equalizer,
        gainRangeDb: param(14, 'VERIFIED', 'Custom eq'),
      },
    });
    const reportRecovered = restoredEngine.inspectChannelComponents();
    expect(reportRecovered.hasUnavailableComponents).toBe(false);
    expect(reportRecovered.channels[0].preamp.resolvedComponentId).toBe(CUSTOM_PRE_ID);
    expect(reportRecovered.channels[0].eq.resolvedComponentId).toBe(CUSTOM_EQ_ID);

    // Compatibilidad retroactiva con sesión antigua Etapa 1-4
    const legacy = createInitialSessionForMachine({
      id: 'legacy-246',
      cassetteId: 'cas-246',
      machineId: 'tascam-246',
    });
    delete legacy.mixer.channels[0].preampModelId;
    delete legacy.mixer.channels[0].eqModelId;
    delete legacy.mixer.channels[0].preampBypassed;
    delete legacy.mixer.channels[0].eqBypassed;
    const normalized = normalizeLoadedSession(legacy);
    expect(normalized.mixer.channels[0].preampModelId).toBe('tascam-246');
    expect(normalized.mixer.channels[0].eqModelId).toBe('tascam-246');
    expect(Boolean(normalized.mixer.channels[0].preampBypassed)).toBe(false);
    expect(Boolean(normalized.mixer.channels[0].eqBypassed)).toBe(false);

    engine.dispose();
    restoredEngine.dispose();
  }, 30000);

  it('6. Paridad entre AudioEngine offline mixdown y kernel en tiempo real, más integración con Etapa 3 (Automatización) y Etapa 4 (Efectos/ROM)', () => {
    const engine = new AudioEngine(undefined, { machineId: 'teac-144' });
    engine.insertNewBlankCassette({
      label: 'Stage 5 Parity',
      formulationId: 'tdk-sa',
      lengthCode: 'C-60',
    });
    const sr = engine.getSnapshot().session.sampleRate;
    const len = Math.floor(sr * 1.0);
    const tone400 = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      tone400[i] = 0.07 * Math.sin((2 * Math.PI * 400 * i) / sr);
    }
    engine.importFloat32ToTrack(0, tone400, sr, '400Hz Probe');
    engine.setMasterFader(0.8);

    // Silenciar CH2..CH4
    for (let idx = 1; idx < 4; idx++) {
      const c = engine.getSnapshot().session.mixer.channels[idx];
      engine.updateChannel(idx, { ...c, inputSelect: 'off', fader: 0 });
    }

    expect(engine.installChannelEq(0, 'tascam-244').ok).toBe(true);
    const ch0 = engine.getSnapshot().session.mixer.channels[0];
    engine.updateChannel(0, {
      ...ch0,
      inputSelect: 'tape',
      eqLowMidFreqHz: 400,
      eqLowMidGainDb: 15,
      fader: 0.75,
    });

    const activeMix = engine.renderStereoMixdown('EQ Active');
    const rmsActive = computeRmsWindow(activeMix.externalSupport.leftChannel, sr);

    // Bypass EQ en caliente debe afectar al render offline determinísticamente
    engine.setChannelEqBypass(0, true);
    const bypassedMix = engine.renderStereoMixdown('EQ Bypassed');
    const rmsBypassed = computeRmsWindow(bypassedMix.externalSupport.leftChannel, sr);
    expect(rmsActive).toBeGreaterThan(rmsBypassed * 2.5);

    // Etapa 3 (Automatización) respeta rangos del módulo PRE/EQ extensible o intercambiado
    defaultComponentRegistry.registerComponent({
      componentId: CUSTOM_PRE_ID,
      kind: 'preamp',
      name: 'Ext High Gain Pre',
      shortName: 'ExtHG',
      manufacturer: 'Studio Mod',
      releaseYear: 1984,
      preampConfig: {
        ...TASCAM_244_HARDWARE_CONFIG.preamp,
        trimRangeDb: param(58, 'VERIFIED', 'Extended 58 dB trim'),
      },
    });
    const autoMeta = describeAutomationTarget(
      'ch:1:trimDb',
      engine.getSnapshot().universalRouting,
      TEAC_144_HARDWARE_CONFIG,
      'tascam-244',
      CUSTOM_PRE_ID
    );
    expect(autoMeta.max).toBe(58);
    expect(resolvePreampModuleConfig(CUSTOM_PRE_ID, TEAC_144_HARDWARE_CONFIG.preamp).config.trimRangeDb.value).toBe(58);

    // Verificar en todas las 8 ROMs que cabezales e identidad ROM no se alteran tras intercambiar PRE
    for (const romId of INITIAL_ROM_MACHINE_IDS) {
      const romBefore = defaultRomRegistry.getRom(romId);
      const testEng = new AudioEngine(undefined, { machineId: romId });
      const targetPre = romId === 'teac-144' ? 'tascam-244' : 'teac-144';
      const preRes = testEng.installChannelPreamp(0, targetPre);
      expect(preRes.ok).toBe(true);
      const snapAfter = testEng.getSnapshot();
      expect(snapAfter.session.machineId).toBe(romId);
      expect(snapAfter.hardwareConfig.identity.machineId).toBe(romId);
      expect(snapAfter.hardwareConfig.controls.trackCount).toBe(
        romBefore.physicalArchitecture.trackCount
      );
      expect(snapAfter.hardwareConfig.heads.recPlayMaterial.value).toBe(
        romBefore.heads.recordHead.coreMaterial.value
      );
      // Efectos universales de canal (Nivel 1 Etapa 4) siguen operando en su slot
      testEng.setChannelAccessInsert(0, 'tape-chorus');
      expect(testEng.getSnapshot().accessInserts[0]).toBe('tape-chorus');
      testEng.dispose();
    }

    engine.dispose();
  }, 30000);

  it('7. Renderizado UI de Stage 5 (PreampEqManagerDialog y ChannelStrip244) muestra validación, bypass, cabezales fijos y regla CUTEC MR402', () => {
    const sess244 = createInitialSessionForMachine({
      id: 'ui-s5-244',
      cassetteId: 'ui-cas-244',
      machineId: 'tascam-244',
    });
    sess244.mixer.channels[0] = {
      ...sess244.mixer.channels[0],
      preampModelId: 'cutec-mr402', // dispara advertencia -20 dBV vs -10 dBV
      eqModelId: 'teac-144',
      preampBypassed: true,
      eqBypassed: false,
    };

    const htmlManager244 = renderToStaticMarkup(
      React.createElement(PreampEqManagerDialog, {
        open: true,
        hostMachineId: 'tascam-244',
        hardwareConfig: TASCAM_244_HARDWARE_CONFIG,
        channels: sess244.mixer.channels,
        initialChannelIndex: 0,
        onClose: vi.fn(),
        onInstallPreamp: vi.fn(),
        onInstallEq: vi.fn(),
        onSetPreampBypass: vi.fn(),
        onSetEqBypass: vi.fn(),
        onRestoreChannelFactory: vi.fn(),
        onRestoreAllFactory: vi.fn(),
      })
    );
    expect(htmlManager244).toContain('data-testid="stage5-components-dialog"');
    expect(htmlManager244).toContain('Cabezales magnéticos fijos');
    expect(htmlManager244).toContain('Compatible · Con adaptador');
    expect(htmlManager244).toContain('PRE: BYPASS');

    // En CUTEC MR402, sin activar inserción virtual externa, los EQ de otras ROM aparecen bloqueados
    const sessCutec = createInitialSessionForMachine({
      id: 'ui-s5-cutec',
      cassetteId: 'ui-cas-cutec',
      machineId: 'cutec-mr402',
    });
    const htmlManagerCutec = renderToStaticMarkup(
      React.createElement(PreampEqManagerDialog, {
        open: true,
        hostMachineId: 'cutec-mr402',
        hardwareConfig: defaultRomRegistry.getRom('cutec-mr402').hardwareConfig,
        channels: sessCutec.mixer.channels,
        initialChannelIndex: 0,
        onClose: vi.fn(),
        onInstallPreamp: vi.fn(),
        onInstallEq: vi.fn(),
        onSetPreampBypass: vi.fn(),
        onSetEqBypass: vi.fn(),
        onRestoreChannelFactory: vi.fn(),
        onRestoreAllFactory: vi.fn(),
      })
    );
    expect(htmlManagerCutec).toContain('data-testid="stage5-cutec-virtual-insert-toggle"');
    expect(htmlManagerCutec).toContain('Bloqueado');
    expect(htmlManagerCutec).toContain('Incompatible');

    // ChannelStrip244 conserva selectors existentes y agrega bypass inline PRE/EQ + botón Cfg
    const htmlStrip = renderToStaticMarkup(
      React.createElement(ChannelStrip244, {
        channelIndex: 0,
        state: sess244.mixer.channels[0],
        allChannels: sess244.mixer.channels,
        recordingMode: sess244.recordingMode,
        availablePhysicalInputs: 2,
        inputMeter: createIdleStageMeterTelemetry(),
        accessInsert: 'bypass',
        overloadLedLit: false,
        isArmedForRec: false,
        isActivelyRecording: false,
        hasRecordedAudio: false,
        hardwareConfig: TASCAM_244_HARDWARE_CONFIG,
        onOpenComponentManager: vi.fn(),
        onChange: vi.fn(),
        onAccessInsertChange: vi.fn(),
        onImportAudioFile: vi.fn(),
      })
    );
    expect(htmlStrip).toContain('aria-label="Preamplificador canal 1"');
    expect(htmlStrip).toContain('aria-label="Bypass PRE canal 1"');
    expect(htmlStrip).toContain('aria-label="Bypass EQ canal 1"');
    expect(htmlStrip).toContain('data-testid="channel-1-components-mgr-btn"');
  });
});
