import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  CANONICAL_BASE_PACKAGE_ID,
  CANONICAL_BASE_TIER_ID,
  REEL_TAPE_COMMERCIAL_MATRIX,
  REEL_TAPE_INCLUDED_FORMULATIONS,
  REEL_TAPE_INCLUDED_MACHINES,
  getCatalogItemById,
  getCommercialPackagesForItem,
  isLegacyEmptyPackageAlias,
  isLegacyEmptyTierAlias,
  normalizeCommercialPackageId,
  normalizeCommercialTierId,
  normalizePersistedEntitlementRecord,
  resolveCaseReelTapeEntitlement,
} from '../../catalog';
import { DEFAULT_REEL_TAPE_PARAMS } from '../../dsp/effects/ReelTapeMachinesProcessor';
import { TASCAM_244_CAPABILITIES } from '../../machines/tascam244/Tascam244Config';
import {
  REEL_TAPE_PROCESSOR_TYPE,
} from '../../routing/ReelTapeGroupManager';
import {
  ReelTapeMonoSumAdapter,
  getReelTapeSignalModeContract,
  normalizeReelTapeSlotSignalModes,
  resolveReelTapeInsertionContext,
} from '../../routing/ReelTapeSignalMode';
import { sanitizeRoutingGraph } from '../../routing/RoutingGraphValidator';
import { UniversalRoutingEngine } from '../../routing/UniversalRoutingEngine';
import {
  cloneUniversalRoutingConfig,
  type ProcessorRackSlotConfig,
} from '../../routing/UniversalRoutingTypes';
import { ReelTapeMachinesEditor } from '../../ui/routing/ReelTapeMachinesEditor';

describe('CASE Reel Tape Machines — Commercial Matrix, EMPTY→BASE Normalization & Mono/Stereo Routing', () => {
  it('normaliza C.A.S.E. EMPTY como alias histórico de C.A.S.E. BASE sin pérdida de datos', () => {
    expect(isLegacyEmptyTierAlias('case-empty')).toBe(true);
    expect(isLegacyEmptyTierAlias('C.A.S.E. EMPTY')).toBe(true);
    expect(isLegacyEmptyTierAlias('case-base')).toBe(false);
    expect(normalizeCommercialTierId('case-empty').normalizedTier).toBe(CANONICAL_BASE_TIER_ID);
    expect(normalizeCommercialTierId('case-empty').wasLegacyAlias).toBe(true);

    expect(isLegacyEmptyPackageAlias('pkg:case-empty')).toBe(true);
    expect(normalizeCommercialPackageId('pkg:case-empty').normalizedPackageId).toBe(
      CANONICAL_BASE_PACKAGE_ID
    );

    const migrated = normalizePersistedEntitlementRecord({
      activeTiers: ['case-empty'],
      activePackageIds: ['pkg:case-empty', 'pkg:standalone-tascam-244'],
      acquiredContentIds: ['lic-legacy-001'],
      sessionIds: ['session-001'],
    });
    expect(migrated.activeTiers).toContain('case-base');
    expect(migrated.activeTiers).not.toContain('case-empty');
    expect(migrated.activePackageIds).toContain('pkg:case-base');
    expect(migrated.activePackageIds).not.toContain('pkg:case-empty');
    expect(migrated.acquiredContentIds).toEqual(['lic-legacy-001']);
    expect(migrated.sessionIds).toEqual(['session-001']);
    expect(migrated.legacyNormalizedCount).toBe(2);
  });

  it('aplica la matriz comercial definitiva para BASE, FULL FULL, combos de 3 máquinas y standalone', () => {
    expect(REEL_TAPE_INCLUDED_MACHINES).toHaveLength(3);
    expect(REEL_TAPE_INCLUDED_FORMULATIONS).toHaveLength(3);

    const baseRes = resolveCaseReelTapeEntitlement('case-base');
    expect(baseRes.entitled).toBe(true);
    expect(baseRes.commercialAvailability).toBe('included');

    const emptyRes = resolveCaseReelTapeEntitlement('case-empty');
    expect(emptyRes.normalizedTier).toBe('case-base');
    expect(emptyRes.normalizedPackageId).toBe('pkg:case-base');
    expect(emptyRes.migratedFromLegacyAlias).toBe(true);
    expect(emptyRes.entitled).toBe(true);

    const fullRes = resolveCaseReelTapeEntitlement('case-full-full');
    expect(fullRes.entitled).toBe(true);
    expect(fullRes.commercialAvailability).toBe('included');

    const comboRes = resolveCaseReelTapeEntitlement('three-machine-combo');
    expect(comboRes.entitled).toBe(true);
    expect(comboRes.commercialAvailability).toBe('included-by-package');

    const standaloneRes = resolveCaseReelTapeEntitlement('pkg:standalone-tascam-244');
    expect(standaloneRes.entitled).toBe(false);
    expect(standaloneRes.commercialAvailability).toBe('excluded');
    expect(standaloneRes.technicallyCompatible).toBe(true);
    expect(standaloneRes.routingInstantiationAllowed).toBe(false);
    expect(REEL_TAPE_COMMERCIAL_MATRIX.find((e) => e.modalityKey === 'standalone-model')?.availability).toBe('excluded');

    const item = getCatalogItemById('fx:case-reel-tape')!;
    expect(item.commercialDistribution).toBe('case-base');
    expect(getCommercialPackagesForItem('fx:case-reel-tape').some((p) => p.tier === 'standalone-model')).toBe(false);
  });

  it('impone contratos mono/estéreo por punto de inserción y migración persistente', () => {
    const engine = new UniversalRoutingEngine(48000, TASCAM_244_CAPABILITIES);
    const cfg = cloneUniversalRoutingConfig(engine.getConfig());

    // Master insert por defecto en STEREO y seleccionable
    const masterContract = getReelTapeSignalModeContract(cfg, 'slot-master-sat');
    expect(masterContract.context).toBe('master-insert');
    expect(masterContract.defaultMode).toBe('stereo');
    expect(masterContract.effectiveMode).toBe('stereo');
    expect(masterContract.selectable).toBe(true);

    // Canal individual: forzado MONO y no seleccionable
    const chSlot: ProcessorRackSlotConfig = {
      id: 'slot-ch1-tape',
      label: 'CH1 Tape',
      processorType: REEL_TAPE_PROCESSOR_TYPE,
      params: { ...DEFAULT_REEL_TAPE_PARAMS },
      bypassed: false,
      signalMode: 'stereo',
    };
    cfg.processorSlots.push(chSlot);
    const chInsert = cfg.connections.find((c) => c.type === 'insert' && c.sourceNodeId.startsWith('ch-1:'));
    if (chInsert) {
      chInsert.processorSlotIds = [...(chInsert.processorSlotIds ?? []), chSlot.id];
    }
    expect(resolveReelTapeInsertionContext(cfg, chSlot.id)).toBe('channel-insert');
    const chContract = getReelTapeSignalModeContract(cfg, chSlot.id);
    expect(chContract.effectiveMode).toBe('mono');
    expect(chContract.selectable).toBe(false);

    // FX send: default STEREO, seleccionable
    const fxSlot: ProcessorRackSlotConfig = {
      id: 'slot-fxa-tape',
      label: 'FX A Tape',
      processorType: REEL_TAPE_PROCESSOR_TYPE,
      params: { ...DEFAULT_REEL_TAPE_PARAMS },
      bypassed: false,
    };
    cfg.processorSlots.push(fxSlot);
    const fxBus = cfg.buses.find((b) => b.category === 'fx' || b.id.startsWith('fx-bus-'));
    if (fxBus) {
      fxBus.insertSlotIds = [...fxBus.insertSlotIds, fxSlot.id];
    }
    const fxContract = getReelTapeSignalModeContract(cfg, fxSlot.id);
    expect(fxContract.context).toBe('fx-send');
    expect(fxContract.defaultMode).toBe('stereo');
    expect(fxContract.selectable).toBe(true);

    // Migración no destructiva + clone + sanitize
    const mutated = cloneUniversalRoutingConfig(cfg);
    delete mutated.processorSlots.find((s) => s.id === 'slot-master-sat')!.signalMode;
    normalizeReelTapeSlotSignalModes(mutated);
    expect(mutated.processorSlots.find((s) => s.id === 'slot-master-sat')!.signalMode).toBe('stereo');
    expect(mutated.processorSlots.find((s) => s.id === chSlot.id)!.signalMode).toBe('mono');
    expect(mutated.processorSlots.find((s) => s.id === fxSlot.id)!.signalMode).toBe('stereo');

    const sanitized = sanitizeRoutingGraph(TASCAM_244_CAPABILITIES, mutated);
    expect(sanitized.config.processorSlots.find((s) => s.id === chSlot.id)!.signalMode).toBe('mono');
  });

  it('realiza suma mono explícita 0.5*(L+R) (-6 dB) preservando polaridad y sin duplicar DSP', () => {
    const inner = {
      sampleRate: 48000,
      getType: () => REEL_TAPE_PROCESSOR_TYPE,
      configure: () => {},
      reset: () => {},
      getLatencySamples: () => 0,
      processMono: (x: number) => x,
      processStereo: (l: number, r: number, out: { left: number; right: number }) => {
        out.left = l;
        out.right = r;
      },
    };
    const adapter = new ReelTapeMonoSumAdapter(inner);
    const out = { left: 0, right: 0 };
    adapter.processStereo(0.8, 0.8, out);
    expect(out.left).toBeCloseTo(0.8, 6);
    expect(out.right).toBeCloseTo(0.8, 6);

    adapter.processStereo(0.6, -0.6, out);
    expect(out.left).toBeCloseTo(0, 6);
    expect(out.right).toBeCloseTo(0, 6);

    adapter.processStereo(-0.5, 0.1, out);
    expect(out.left).toBeCloseTo(-0.2, 6);
    expect(out.right).toBeCloseTo(-0.2, 6);
    expect(adapter.getInner()).toBe(inner);
  });

  it('renderiza indicador MONO en canal y selector SIGNAL MODE: STEREO / MONO en FX/máster (Studer y Ampex)', () => {
    const baseSlot: ProcessorRackSlotConfig = {
      id: 'slot-master-sat',
      label: 'Reel Tape',
      processorType: REEL_TAPE_PROCESSOR_TYPE,
      params: { ...DEFAULT_REEL_TAPE_PARAMS, machine: 0 },
      bypassed: false,
      signalMode: 'stereo',
    };

    const studerChannelHtml = renderToStaticMarkup(
      React.createElement(ReelTapeMachinesEditor, {
        slot: { ...baseSlot, id: 'slot-ch1-sat', signalMode: 'mono' },
        routeKind: 'insert',
        signalModeContract: {
          context: 'channel-insert',
          defaultMode: 'mono',
          effectiveMode: 'mono',
          selectable: false,
        },
        onUpdateSlotParams: () => {},
      })
    );
    expect(studerChannelHtml).toContain('reel-tape-signal-mode-badge');
    expect(studerChannelHtml).not.toContain('reel-tape-signal-mode-selector');

    const studerMasterHtml = renderToStaticMarkup(
      React.createElement(ReelTapeMachinesEditor, {
        slot: baseSlot,
        routeKind: 'insert',
        signalModeContract: {
          context: 'master-insert',
          defaultMode: 'stereo',
          effectiveMode: 'stereo',
          selectable: true,
        },
        onUpdateSlotParams: () => {},
      })
    );
    expect(studerMasterHtml).toContain('reel-tape-signal-mode-selector');
    expect(studerMasterHtml).toContain('STEREO');
    expect(studerMasterHtml).toContain('MONO');

    const ampexFxHtml = renderToStaticMarkup(
      React.createElement(ReelTapeMachinesEditor, {
        slot: { ...baseSlot, id: 'slot-fxa-sat', params: { ...DEFAULT_REEL_TAPE_PARAMS, machine: 2 } },
        routeKind: 'parallel-fx',
        signalModeContract: {
          context: 'fx-send',
          defaultMode: 'stereo',
          effectiveMode: 'stereo',
          selectable: true,
        },
        onUpdateSlotParams: () => {},
      })
    );
    expect(ampexFxHtml).toContain('atr102-signal-mode-selector');
    expect(ampexFxHtml).toContain('SIGNAL MODE');
  });
});
