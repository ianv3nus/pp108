import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  LEGACY_HIDDEN_DESCRIPTORS,
  UNIVERSAL_PROCESSOR_CATALOG,
} from '../../dsp/effects/UniversalProcessorDescriptors';
import { getDefaultParamsForRoute } from '../../dsp/effects/UniversalProcessorCatalog';
import type { ProcessorRackSlotConfig } from '../../routing/UniversalRoutingTypes';
import { LinearFader } from '../../ui/controls/LinearFader';
import { RotaryKnob } from '../../ui/controls/RotaryKnob';
import {
  buildFxFaderVisualStyle,
  buildFxKnobVisualStyle,
  formatFxParamValue,
  FX_VISUAL_IDENTITY_MAP,
  getEffectiveParamValueLabels,
  getFxVisualIdentity,
  resolveFxParamControlKind,
} from '../../ui/effects/fxVisualRegistry';
import { FxParameterPanel } from '../../ui/effects/FxParameterPanel';
import { ProcessorEditModal } from '../../ui/routing/ProcessorEditModal';
import { Mtr642VirtualFxPanel } from '../../ui/mtr642/Mtr642VirtualFxPanel';
import { createDefaultMtr642SessionState } from '../../machines/mtr642/Mtr642MixerUnit';

const ALL_DESCRIPTORS = [
  ...UNIVERSAL_PROCESSOR_CATALOG,
  ...Object.values(LEGACY_HIDDEN_DESCRIPTORS),
];

function makeSlot(
  processorType: ProcessorRackSlotConfig['processorType'],
  overrides?: Partial<ProcessorRackSlotConfig>
): ProcessorRackSlotConfig {
  const defaultParams = getDefaultParamsForRoute(processorType, 'insert');
  return {
    id: `slot-${processorType}`,
    processorType,
    bypassed: false,
    params: { ...defaultParams },
    ...overrides,
  };
}

describe('C.A.S.E. Rediseño global de controles de efectos', () => {
  it('cubre los 73 descriptores (57 activos + 16 legacy) con identidad propia independiente del chasis', () => {
    expect(UNIVERSAL_PROCESSOR_CATALOG.length).toBe(57);
    expect(Object.values(LEGACY_HIDDEN_DESCRIPTORS).length).toBe(16);
    expect(ALL_DESCRIPTORS.length).toBe(73);
    expect(Object.keys(FX_VISUAL_IDENTITY_MAP).length).toBe(73);

    for (const desc of ALL_DESCRIPTORS) {
      const id = getFxVisualIdentity(desc.type);
      expect(FX_VISUAL_IDENTITY_MAP[desc.type]).toBeDefined();
      expect(id.type).toBe(desc.type);
      expect(id.chassis.chassisBg.length).toBeGreaterThan(0);
      expect(id.chassis.accent.length).toBeGreaterThan(0);
      expect(id.chassis.badgeText.length).toBeGreaterThan(0);
      expect(id.knob.capBg.length).toBeGreaterThan(0);
      expect(id.fader.capBg.length).toBeGreaterThan(0);
      // Ningún color principal depende de --case-accent / .chassis-*
      expect(id.chassis.chassisBg).not.toContain('var(--case-');
      expect(id.chassis.accent).not.toContain('var(--case-');
    }

    // Fallback seguro para un tipo desconocido
    const fallback = getFxVisualIdentity('unknown-experimental-unit');
    expect(fallback.chassis.badgeText.length).toBeGreaterThan(0);
  });

  it('clasifica correctamente parámetros continuos, niveles/mix, 2 estados, bancos y selectores rotativos', () => {
    const rat = ALL_DESCRIPTORS.find((d) => d.type === 'proco-rat')!;
    const ratId = getFxVisualIdentity('proco-rat');
    expect(
      resolveFxParamControlKind(rat.params.find((p) => p.key === 'dist')!, ratId, 'insert')
    ).toBe('knob');
    expect(
      resolveFxParamControlKind(rat.params.find((p) => p.key === 'mix')!, ratId, 'insert')
    ).toBe('fader');
    expect(
      resolveFxParamControlKind(rat.params.find((p) => p.key === 'levelDb')!, ratId, 'insert')
    ).toBe('knob');
    expect(
      resolveFxParamControlKind(rat.params.find((p) => p.key === 'version')!, ratId, 'insert')
    ).toBe('rotary-selector');

    const ps3 = ALL_DESCRIPTORS.find((d) => d.type === 'boss-ps3')!;
    const ps3Id = getFxVisualIdentity('boss-ps3');
    expect(
      resolveFxParamControlKind(ps3.params.find((p) => p.key === 'mode')!, ps3Id, 'insert')
    ).toBe('rotary-selector');

    const lineTx = ALL_DESCRIPTORS.find((d) => d.type === 'line-transformer')!;
    const lineTxId = getFxVisualIdentity('line-transformer');
    expect(
      resolveFxParamControlKind(lineTx.params.find((p) => p.key === 'voicing')!, lineTxId, 'insert')
    ).toBe('rotary-selector');
    expect(
      resolveFxParamControlKind(lineTx.params.find((p) => p.key === 'crushX2')!, lineTxId, 'insert')
    ).toBe('toggle');
    expect(getEffectiveParamValueLabels(lineTx.params.find((p) => p.key === 'voicing')!, lineTxId))
      .toEqual(['108X (UTC)', '4001B', 'V178', '111C', '1166', 'O-12']);
    expect(getEffectiveParamValueLabels(lineTx.params.find((p) => p.key === 'oversampling')!, lineTxId))
      .toEqual(['1×', '2×', '4×', '8×', '16×', '32×']);

    const ds2 = ALL_DESCRIPTORS.find((d) => d.type === 'boss-ds2')!;
    const ds2Id = getFxVisualIdentity('boss-ds2');
    expect(
      getEffectiveParamValueLabels(ds2.params.find((p) => p.key === 'turboMode')!, ds2Id)?.length
    ).toBe(2);

    const pog = ALL_DESCRIPTORS.find((d) => d.type === 'ehx-pog')!;
    const pogId = getFxVisualIdentity('ehx-pog');
    expect(
      resolveFxParamControlKind(pog.params.find((p) => p.key === 'dryLevel')!, pogId, 'insert')
    ).toMatch(/^fader/);

    // Regresión: parámetros continuos con step entero (Hz, ms, dB, st) deben usar fader, nunca docenas de botones
    const eq3 = ALL_DESCRIPTORS.find((d) => d.type === 'console-3band-eq')!;
    expect(
      resolveFxParamControlKind(eq3.params.find((p) => p.key === 'midFreqHz')!, getFxVisualIdentity('console-3band-eq'), 'insert')
    ).toBe('fader');
    const comp = ALL_DESCRIPTORS.find((d) => d.type === 'studio-compressor')!;
    expect(
      resolveFxParamControlKind(comp.params.find((p) => p.key === 'releaseMs')!, getFxVisualIdentity('studio-compressor'), 'insert')
    ).toBe('fader');
    const dd3 = ALL_DESCRIPTORS.find((d) => d.type === 'boss-dd3')!;
    expect(
      resolveFxParamControlKind(dd3.params.find((p) => p.key === 'timeMs')!, getFxVisualIdentity('boss-dd3'), 'insert')
    ).toBe('fader');
    const gate = ALL_DESCRIPTORS.find((d) => d.type === 'noise-gate')!;
    expect(
      resolveFxParamControlKind(gate.params.find((p) => p.key === 'thresholdDb')!, getFxVisualIdentity('noise-gate'), 'insert')
    ).toBe('fader');
    expect(
      resolveFxParamControlKind(ps3.params.find((p) => p.key === 'pitchA')!, ps3Id, 'insert')
    ).toBe('fader');
    for (const d of ALL_DESCRIPTORS) {
      const id = getFxVisualIdentity(d.type);
      for (const p of d.params) {
        const k = resolveFxParamControlKind(p, id, 'insert');
        if (k === 'button-bank' || k === 'rotary-selector') {
          const count = Math.round((p.max - p.min) / Math.max(1e-6, p.step)) + 1;
          expect(count).toBeLessThanOrEqual(12);
        }
      }
    }
  });

  it('mantiene retrocompatibilidad de RotaryKnob y LinearFader y añade modo FX parametrizado seguro', () => {
    const legacyKnobHtml = renderToStaticMarkup(
      React.createElement(RotaryKnob, {
        label: 'GAIN',
        value: 5,
        min: 0,
        max: 10,
        onChange: vi.fn(),
      })
    );
    expect(legacyKnobHtml).toContain('aria-valuemin="0"');
    expect(legacyKnobHtml).toContain('aria-valuemax="10"');
    expect(legacyKnobHtml).toContain('aria-valuenow="5"');

    // Guarda max === min (no NaN en DOM ni estilos)
    const zeroSpanKnobHtml = renderToStaticMarkup(
      React.createElement(RotaryKnob, {
        label: 'FIXED',
        value: 3,
        min: 3,
        max: 3,
        valueDisplayMode: 'always',
        dataTestId: 'fixed-knob',
        valueTestId: 'fixed-knob-val',
        onChange: vi.fn(),
      })
    );
    expect(zeroSpanKnobHtml).not.toContain('NaN');
    expect(zeroSpanKnobHtml).toContain('data-testid="fixed-knob"');
    expect(zeroSpanKnobHtml).toContain('data-testid="fixed-knob-val"');

    // LinearFader legacy 0..1 mantiene escala 0..10
    const legacyFaderHtml = renderToStaticMarkup(
      React.createElement(LinearFader, {
        label: 'CH 1',
        value: 0.7,
        onChange: vi.fn(),
      })
    );
    expect(legacyFaderHtml).toContain('aria-valuemin="0"');
    expect(legacyFaderHtml).toContain('aria-valuemax="10"');
    expect(legacyFaderHtml).toContain('aria-valuenow="7"');

    // LinearFader horizontal parametrizado para FX
    const fxFaderHtml = renderToStaticMarkup(
      React.createElement(LinearFader, {
        label: 'MIX',
        orientation: 'horizontal',
        min: 0,
        max: 1,
        step: 0.01,
        value: 0.45,
        disabled: true,
        dataTestId: 'fx-fader-test',
        valueTestId: 'fx-fader-val',
        valueDisplayMode: 'header',
        formatValue: (v) => `${Math.round(v * 100)}%`,
        visualStyle: buildFxFaderVisualStyle(getFxVisualIdentity('boss-sd1')),
        onChange: vi.fn(),
      })
    );
    expect(fxFaderHtml).toContain('data-testid="fx-fader-test"');
    expect(fxFaderHtml).toContain('data-testid="fx-fader-val"');
    expect(fxFaderHtml).toContain('aria-disabled="true"');
    expect(fxFaderHtml).toContain('45%');

    // RotaryKnob stepped visualStyle
    const steppedHtml = renderToStaticMarkup(
      React.createElement(RotaryKnob, {
        label: 'MODE',
        value: 2,
        min: 0,
        max: 5,
        step: 1,
        stepped: true,
        stepCount: 6,
        visualStyle: buildFxKnobVisualStyle(getFxVisualIdentity('proco-rat')),
        onChange: vi.fn(),
      })
    );
    expect(steppedHtml).toContain('chickenhead');
  });

  it('conserva contratos data-testid, bypass, identidad visual y estado deshabilitado en ProcessorEditModal', () => {
    const cases: Array<{
      type: ProcessorRackSlotConfig['processorType'];
      expectedBadge: string;
      extraTestIds: string[];
    }> = [
      {
        type: 'proco-rat',
        expectedBadge: 'JHS PACK RAT',
        extraTestIds: [
          'fx-editor-param-version-opt-0',
          'fx-editor-param-version-opt-8',
          'fx-editor-param-dist-value',
          'fx-editor-param-filter-value',
          'fx-editor-param-levelDb-value',
        ],
      },
      {
        type: 'boss-sd1',
        expectedBadge: 'SD-1',
        extraTestIds: ['fx-editor-param-drive-value', 'fx-editor-param-tone-value'],
      },
      {
        type: 'boss-ps3',
        expectedBadge: 'PS-3',
        extraTestIds: ['fx-editor-param-mode-opt-0', 'fx-editor-param-mode-opt-10'],
      },
      {
        type: 'ehx-pog',
        expectedBadge: 'POG',
        extraTestIds: ['fx-editor-param-dryLevel-value', 'fx-editor-param-subOctLevel-value'],
      },
      {
        type: 'line-transformer',
        expectedBadge: 'LINE TX',
        extraTestIds: [
          'fx-editor-param-voicing-opt-0',
          'fx-editor-param-oversampling-opt-5',
          'fx-editor-param-crushX2-opt-0',
          'fx-editor-param-crushX2-opt-1',
        ],
      },
      {
        type: 'case-reel-tape',
        expectedBadge: 'REEL TAPE',
        extraTestIds: [
          'reel-tape-input-slider',
          'reel-tape-output-slider',
          'reel-tape-calibration-slider',
          'reel-tape-bass-slider',
          'reel-tape-wow-slider',
          'reel-tape-nr-slider',
        ],
      },
    ];

    for (const c of cases) {
      const slot = makeSlot(c.type, { bypassed: false });
      const html = renderToStaticMarkup(
        React.createElement(ProcessorEditModal, {
          open: true,
          slot,
          target: { slotId: slot.id, routeLabel: 'CH 1 INS', routeKind: 'insert' },
          onUpdateSlotParams: vi.fn(),
          onAutomationTouch: vi.fn(),
          onClose: vi.fn(),
        })
      );

      expect(html).toContain(`data-fx-identity="${c.type}"`);
      expect(html).toContain(c.expectedBadge);
      expect(html).toContain('data-testid="fx-editor-bypass-btn"');
      expect(html).toContain('ACTIVO (ON)');
      expect(html).toContain('data-testid="fx-editor-wetdry-slider"');
      expect(html).toContain('data-testid="fx-editor-wetdry-value"');
      for (const tid of c.extraTestIds) {
        expect(html).toContain(`data-testid="${tid}"`);
      }

      // Bypassed state renders BYPASS (OFF)
      const bypassedSlot = makeSlot(c.type, { bypassed: true });
      const bypassedHtml = renderToStaticMarkup(
        React.createElement(ProcessorEditModal, {
          open: true,
          slot: bypassedSlot,
          target: { slotId: bypassedSlot.id, routeLabel: 'CH 1 INS', routeKind: 'insert' },
          onUpdateSlotParams: vi.fn(),
          onClose: vi.fn(),
        })
      );
      expect(bypassedHtml).toContain('BYPASS (OFF)');
    }
  });

  it('mantiene la identidad visual del efecto independiente del chasis activo del portaestudio', () => {
    const slot = makeSlot('proco-rat');
    const renderInChassis = (chassisClass: string) =>
      renderToStaticMarkup(
        React.createElement(
          'div',
          { className: chassisClass },
          React.createElement(ProcessorEditModal, {
            open: true,
            slot,
            target: { slotId: slot.id, routeLabel: 'CH 1', routeKind: 'insert' },
            onUpdateSlotParams: vi.fn(),
            onClose: vi.fn(),
          })
        )
      );

    const a = renderInChassis('chassis-tascam-244');
    const b = renderInChassis('chassis-clarion-5500');
    const modalA = a.slice(a.indexOf('data-fx-identity="proco-rat"'));
    const modalB = b.slice(b.indexOf('data-fx-identity="proco-rat"'));
    expect(modalA).toBe(modalB);
  });

  it('formatea valores y renderiza FxParameterPanel y Mtr642VirtualFxPanel sin sliders nativos', () => {
    const ratDesc = ALL_DESCRIPTORS.find((d) => d.type === 'proco-rat')!;
    const ratId = getFxVisualIdentity('proco-rat');
    const versionSpec = ratDesc.params.find((p) => p.key === 'version')!;
    expect(formatFxParamValue(0, versionSpec, getEffectiveParamValueLabels(versionSpec, ratId)))
      .toBe(versionSpec.valueLabels![0]);

    const panelHtml = renderToStaticMarkup(
      React.createElement(FxParameterPanel, {
        descriptor: ratDesc,
        params: getDefaultParamsForRoute('proco-rat', 'insert'),
        routeKind: 'insert',
        slotId: 'slot-1',
        variant: 'compact',
        onUpdateParam: vi.fn(),
        onAutomationTouch: vi.fn(),
      })
    );
    expect(panelHtml).not.toContain('<input type="range"');
    expect(panelHtml).toContain('case-fx-knob-outer');

    const mtrState = createDefaultMtr642SessionState();
    const mtrHtml = renderToStaticMarkup(
      React.createElement(Mtr642VirtualFxPanel, {
        state: mtrState,
        onChangeState: vi.fn(),
        activeTab: 'master-fx',
      })
    );
    expect(mtrHtml).not.toContain('<input type="range"');
    expect(mtrHtml).toContain('mtr-master-fx-a-return');
  });
});
