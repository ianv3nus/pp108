import { describe, expect, it } from 'vitest';
import { CLARION_5500_CAPABILITIES, CLARION_5500_HARDWARE_CONFIG } from '../../machines/clarion5500/Clarion5500HardwareConfig';
import { FOSTEX_250_CAPABILITIES, FOSTEX_250_HARDWARE_CONFIG } from '../../machines/fostex250/Fostex250Config';
import { getAuxSendFormat, hasAvailableGeneralAuxSend } from '../../machines/Machine';
import { hasHardwareConfigGeneralAuxSend } from '../../machines/MachineHardwareConfig';
import { listAuthorizedProfilesForRecorder } from '../../machines/modular/MixerConnectionProfiles';
import { getRegisteredMixer } from '../../machines/modular/MixerRegistry';
import { defaultRomRegistry } from '../../machines/rom/RomRegistry';
import { YAMAHA_MT44_CAPABILITIES, YAMAHA_MT44_HARDWARE_CONFIG } from '../../machines/yamahaMt44/YamahaMt44HardwareConfig';
import {
  defaultUniversalModuleRegistry,
  UNIVERSAL_MODULE_CALIBRATION_OSCILLATOR,
} from '../../modules/BuiltinUniversalModules';
import { buildHostContextFromHardwareConfig } from '../../modules/UniversalModuleRegistry';
import { validateEffectConnectionForRom } from '../../routing/RomEffectCompatibility';
import { validateRoutingConnection } from '../../routing/RoutingGraphValidator';
import {
  buildRoutingNodesForMachine,
  createDefaultUniversalRoutingConfig,
} from '../../routing/UniversalRoutingEngine';
import {
  isAutomationTargetSupportedForSession,
  listAutomatableTargetsForSession,
} from '../../session/CaseAutomation';
import { createInitialSessionForMachine } from '../../session/Session';

describe('C.A.S.E. — Remediación acotada de contratos AUX', () => {
  it('FOSTEX 250 separa formato físico de envío (mono) del bus compuesto (estéreo) sin inventar retorno', () => {
    const rom = defaultRomRegistry.getRom('fostex-250');
    const arch = FOSTEX_250_CAPABILITIES.signalArchitecture!;

    expect(arch.auxSends).toBe(1);
    expect(arch.auxReturns).toBe(2);
    expect(arch.auxSendFormat).toBe('mono');
    expect(arch.auxCompositeBusFormat).toBe('stereo');
    expect(arch.auxRoutingAvailability).toBe('general');
    expect(arch.auxBusOwnership).toBe('integrated');

    expect(FOSTEX_250_HARDWARE_CONFIG.busesAndInserts.auxFormat).toBe('mono');
    expect(FOSTEX_250_HARDWARE_CONFIG.busesAndInserts.auxSendFormat).toBe('mono');
    expect(FOSTEX_250_HARDWARE_CONFIG.busesAndInserts.auxCompositeBusFormat).toBe('stereo');
    expect(getAuxSendFormat(arch, FOSTEX_250_HARDWARE_CONFIG.busesAndInserts.auxFormat)).toBe('mono');

    // No se inventa formato de retorno no respaldado por evidencia suficiente
    expect('auxReturnFormat' in arch).toBe(false);
    expect('auxReturnFormat' in rom.physicalArchitecture).toBe(false);

    expect(rom.physicalArchitecture.auxSendFormat).toBe('mono');
    expect(rom.physicalArchitecture.auxCompositeBusFormat).toBe('stereo');
    expect(rom.physicalArchitecture.auxRoutingAvailability).toBe('general');

    const auxPoint = FOSTEX_250_CAPABILITIES.insertionPoints.find(
      (p) => p.id === 'machine-aux-bus:aux-bus'
    );
    expect(auxPoint?.availableInSignalPath).toBe(true);
    expect(auxPoint?.channelFormat).toBe('stereo');

    expect(hasAvailableGeneralAuxSend(FOSTEX_250_CAPABILITIES)).toBe(true);
    expect(hasHardwareConfigGeneralAuxSend(FOSTEX_250_HARDWARE_CONFIG)).toBe(true);

    const routing = createDefaultUniversalRoutingConfig(FOSTEX_250_CAPABILITIES);
    const nodes = buildRoutingNodesForMachine(FOSTEX_250_CAPABILITIES, routing);
    const auxSendNode = nodes.find((n) => n.id === 'machine-aux-send');
    expect(auxSendNode).toBeDefined();
    expect(auxSendNode?.channelFormat).toBe('mono');
  });

  it('YAMAHA MT44 / MM30 mantiene propiedad exclusiva del MM30 sobre Echo/AUX y preserva Mixer Bay + MTR 6-4-2 PENDING', () => {
    const rom = defaultRomRegistry.getRom('yamaha-mt44');
    const arch = YAMAHA_MT44_CAPABILITIES.signalArchitecture!;

    expect(arch.auxSends).toBe(1);
    expect(arch.auxReturns).toBe(1);
    expect(arch.auxSendFormat).toBe('mono');
    expect(arch.auxCompositeBusFormat).toBe('stereo');
    expect(arch.auxRoutingAvailability).toBe('general');
    expect(arch.auxBusOwnership).toBe('external-mixer');

    expect(YAMAHA_MT44_HARDWARE_CONFIG.busesAndInserts.auxFormat).toBe('mono');
    expect(YAMAHA_MT44_HARDWARE_CONFIG.busesAndInserts.auxSendFormat).toBe('mono');
    expect(YAMAHA_MT44_HARDWARE_CONFIG.busesAndInserts.auxCompositeBusFormat).toBe('stereo');

    expect(rom.physicalArchitecture.auxBusOwnership).toBe('external-mixer');
    expect(rom.physicalArchitecture.auxSendFormat).toBe('mono');
    expect(rom.physicalArchitecture.auxCompositeBusFormat).toBe('stereo');
    expect(rom.physicalArchitecture.sendsAndReturnsDescription).toMatch(/MM30/);
    expect(rom.physicalArchitecture.sendsAndReturnsDescription).toMatch(/no al grabador MT44/i);

    const routing = createDefaultUniversalRoutingConfig(YAMAHA_MT44_CAPABILITIES);
    const nodes = buildRoutingNodesForMachine(YAMAHA_MT44_CAPABILITIES, routing);
    expect(nodes.find((n) => n.id === 'machine-aux-send')?.channelFormat).toBe('mono');

    // Las 4 combinaciones de Mixer Bay permanecen intactas (2 para R504 + 2 para MT44)
    expect(listAuthorizedProfilesForRecorder('aria-r504')).toHaveLength(2);
    expect(listAuthorizedProfilesForRecorder('yamaha-mt44')).toHaveLength(2);

    // MTR 6-4-2 mantiene los 6 inserts físicos TRS en PENDING
    const mtr642 = getRegisteredMixer('mtr-642');
    expect(mtr642.documentedInsertCount).toBe(6);
    expect(mtr642.insertCertainty).toBe('PENDING');
  });

  it('Clarion XD-5500 + XA-5500 mantiene auxSends = 1 físico pero cerrado/no disponible en routing general y consumidores', () => {
    const rom = defaultRomRegistry.getRom('clarion-5500');
    const arch = CLARION_5500_CAPABILITIES.signalArchitecture!;

    expect(arch.auxSends).toBe(1);
    expect(arch.auxReturns).toBe(1);
    expect(arch.auxSendFormat).toBe('mono');
    expect(arch.auxRoutingAvailability).toBe('internal-closed');
    expect(rom.physicalArchitecture.auxSends).toBe(1);
    expect(rom.physicalArchitecture.auxSendFormat).toBe('mono');
    expect(rom.physicalArchitecture.auxRoutingAvailability).toBe('internal-closed');

    const auxPoint = CLARION_5500_CAPABILITIES.insertionPoints.find(
      (p) => p.id === 'machine-aux-bus:aux-bus'
    );
    expect(auxPoint?.availableInSignalPath).toBe(false);

    expect(hasAvailableGeneralAuxSend(CLARION_5500_CAPABILITIES)).toBe(false);
    expect(hasHardwareConfigGeneralAuxSend(CLARION_5500_HARDWARE_CONFIG)).toBe(false);

    // Consumidor: RomEffectCompatibility rechaza aux-send y fx-return pero conserva inserts activos
    expect(
      validateEffectConnectionForRom('clarion-5500', 'boss-rv3', { kind: 'aux-send', auxIndex: 1 })
        .compatible
    ).toBe(false);
    expect(
      validateEffectConnectionForRom('clarion-5500', 'boss-rv3', { kind: 'fx-return' }).compatible
    ).toBe(false);
    expect(
      validateEffectConnectionForRom('clarion-5500', 'boss-dm2', {
        kind: 'insert',
        pointId: 'ch-1:post-eq',
      }).compatible
    ).toBe(true);
    expect(
      validateEffectConnectionForRom('clarion-5500', 'boss-rv3', {
        kind: 'master-bus',
      }).compatible
    ).toBe(true);

    // Consumidor: UniversalModuleRegistry no trata auxSends = 1 interno como routing general
    const hostCtx = buildHostContextFromHardwareConfig(CLARION_5500_HARDWARE_CONFIG, {
      machineId: 'clarion-5500',
      audioContextAvailable: true,
      audioBackend: 'audioworklet',
    });
    const oscDecision = defaultUniversalModuleRegistry.evaluateCompatibility(
      UNIVERSAL_MODULE_CALIBRATION_OSCILLATOR,
      hostCtx
    );
    expect(oscDecision.compatible).toBe(false);
    expect(oscDecision.reasons.some((r) => /lazo interno cerrado/i.test(r))).toBe(true);

    // Consumidor: CaseAutomation omite y rechaza targets bus:<aux>:*
    const routing = createDefaultUniversalRoutingConfig(CLARION_5500_CAPABILITIES);
    const session = {
      ...createInitialSessionForMachine({
        id: 'test-clarion-aux-session',
        cassetteId: 'test-cassette',
        machineId: 'clarion-5500',
      }),
      universalRouting: routing,
    };
    const listedTargets = listAutomatableTargetsForSession(session, CLARION_5500_HARDWARE_CONFIG);
    expect(listedTargets.some((t) => t.target.startsWith('bus:aux-bus-1:'))).toBe(false);
    expect(
      isAutomationTargetSupportedForSession(
        'bus:aux-bus-1:gain',
        session,
        CLARION_5500_HARDWARE_CONFIG
      )
    ).toBe(false);

    // Grafo: no se anuncia nodo machine-aux-send ni conexiones por defecto desde él
    expect(routing.connections.some((c) => c.id === 'conn-send-machine-aux-fx1')).toBe(false);
    expect(routing.connections.some((c) => c.id === 'conn-send-machine-aux-fx2')).toBe(false);
    const nodes = buildRoutingNodesForMachine(CLARION_5500_CAPABILITIES, routing);
    expect(nodes.some((n) => n.id === 'machine-aux-send')).toBe(false);

    const badConn = validateRoutingConnection(CLARION_5500_CAPABILITIES, routing, {
      id: 'test-clarion-aux-send',
      type: 'send',
      sourceNodeId: 'machine-aux-send',
      destinationNodeId: 'fx-bus-1',
      signalType: 'aux-feed',
      channelFormat: 'mono',
      conversionMode: 'auto',
      enabled: true,
      virtualExternal: false,
      params: { gain: 1, pan: 0, preFader: false, insertTap: 'post-insert' },
    });
    expect(badConn.valid).toBe(false);
  });
});
