// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { App } from '../../app/App';
import { createIdleTelemetrySnapshot } from '../../dsp/tape/TapeCoreKernel';
import { AudioEngine, type EngineLiveTelemetry } from '../../engine/AudioEngine';
import {
  TASCAM_244_CAPABILITIES,
  TASCAM_244_HARDWARE_CONFIG,
} from '../../machines/tascam244/Tascam244Config';
import { createDefaultUniversalRoutingConfig } from '../../routing/UniversalRoutingEngine';
import { createInitialSessionForMachine } from '../../session/Session';
import { UniversalRoutingDialog } from '../../ui/dialogs/UniversalRoutingDialog';
import { ChannelInputLedMeter } from '../../ui/meters/ChannelInputLedMeter';
import { MeterBridge244 } from '../../ui/meters/MeterBridge244';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

let cachedBaseTelemetry: EngineLiveTelemetry | null = null;
function getBaseLiveTelemetry(): EngineLiveTelemetry {
  if (!cachedBaseTelemetry) {
    const engine = new AudioEngine();
    engine.selectMachine('tascam-244');
    cachedBaseTelemetry = engine.getLiveTelemetry();
    engine.dispose();
  }
  return cachedBaseTelemetry;
}

function buildLiveTelemetry(
  tick: number,
  options?: { masterVuL?: number; masterPeakL?: number; ch1InputClip?: boolean }
): EngineLiveTelemetry {
  const base = getBaseLiveTelemetry();
  const telemetry = createIdleTelemetrySnapshot(4);
  const vuL = options?.masterVuL ?? Math.min(2.0, 0.25 + tick * 0.08);
  const peakL = options?.masterPeakL ?? vuL;
  telemetry.masterMeters = [
    { instant: vuL, vu: vuL, peak: peakL, clip: peakL >= 2.0 },
    { instant: vuL * 0.9, vu: vuL * 0.9, peak: peakL * 0.9, clip: false },
  ];
  telemetry.channelMeters[0].input = {
    instant: options?.ch1InputClip ? 2.4 : 0.7,
    vu: options?.ch1InputClip ? 2.1 : 0.6,
    peak: options?.ch1InputClip ? 2.4 : 0.7,
    clip: Boolean(options?.ch1InputClip),
  };
  return {
    ...base,
    telemetry,
    transport: {
      ...base.transport,
      state: 'PLAY',
      positionMeters: 0.25 + tick * 0.01,
      zeroReferenceMeters: 0,
      memoryMeters: null,
      headEngagement: 1,
    },
  };
}

describe('C.A.S.E. Phase 2 — UI performance, drag decoupling, on-demand FX catalogs, and telemetry isolation', () => {
  it('1. Desacopla arrastres continuos de faders de renders raíz de <App />, actualiza DOM inmediato y hace flush al soltar', () => {
    let appCommits = 0;
    const { container } = render(
      <React.Profiler
        id="app-drag-perf"
        onRender={() => {
          appCommits += 1;
        }}
      >
        <App />
      </React.Profiler>
    );

    const ch1Slider = screen.getByRole('slider', { name: 'CH 1' });
    vi.spyOn(ch1Slider, 'getBoundingClientRect').mockReturnValue({
      top: 100,
      left: 0,
      right: 40,
      bottom: 300,
      width: 40,
      height: 200,
      x: 0,
      y: 100,
      toJSON: () => ({}),
    } as DOMRect);

    const commitsBeforeDrag = appCommits;

    act(() => {
      fireEvent.pointerDown(ch1Slider, {
        pointerId: 1,
        button: 0,
        clientX: 20,
        clientY: 160,
      });
    });

    // 30 pasos continuos rápidos deben actualizar el slider en DOM sin disparar 30 reconciliaciones raíz de App
    act(() => {
      for (let step = 1; step <= 30; step++) {
        const y = 160 + step * 3; // baja el fader desde 7.0 hacia ~2.5
        fireEvent.pointerMove(ch1Slider, {
          pointerId: 1,
          clientX: 20,
          clientY: y,
        });
      }
    });

    const commitsDuringBurst = appCommits - commitsBeforeDrag;
    // Antes: 31 commits de <App /> (1 por paso + down/up). Con coalescing: máximo 2 commits durante la ráfaga síncrona.
    expect(commitsDuringBurst).toBeLessThanOrEqual(2);

    // El feedback local en DOM del fader es inmediato aunque App no haya re-renderizado en cada paso
    const valAfterBurst = Number(ch1Slider.getAttribute('aria-valuenow'));
    expect(valAfterBurst).toBeCloseTo(2.5, 1);

    const carrierEl = container.querySelector('[aria-label="CH 1"] div[style*="translate3d"]');
    expect(carrierEl).not.toBeNull();

    // Al soltar, App sincroniza el snapshot final exacto
    act(() => {
      fireEvent.pointerUp(ch1Slider, {
        pointerId: 1,
        button: 0,
        clientX: 20,
        clientY: 250,
      });
    });

    expect(Number(screen.getByRole('slider', { name: 'CH 1' }).getAttribute('aria-valuenow'))).toBeCloseTo(
      2.5,
      1
    );
  });

  it('2. Carga opciones FX bajo demanda (OnDemandProcessorSelect), reduce DOM inicial y expande al interactuar', () => {
    const { container } = render(<App />);

    // Estado inicial TEAC 144: drásticamente menor al baseline de 963 <option>
    const teacInitialOptions = container.querySelectorAll('option').length;
    expect(teacInitialOptions).toBeLessThan(180);

    // Cambiar a TASCAM 244 y abrir Rack FX -> Inserts Mono
    fireEvent.change(screen.getByTestId('machine-switcher-select'), {
      target: { value: 'tascam-244' },
    });
    const tascamInitialOptions = container.querySelectorAll('option').length;
    expect(tascamInitialOptions).toBeLessThan(200);

    fireEvent.click(screen.getByTestId('rack-fx-toggle-btn'));
    fireEvent.click(screen.getByTestId('rack-tab-inserts'));

    const dockInSelect = screen.getByTestId('rack-ch1-input-select') as HTMLSelectElement;
    // En reposo solo monta opción inicial/bypass (<= 2)
    expect(dockInSelect.querySelectorAll('option').length).toBeLessThanOrEqual(2);

    // Al enfocar o pulsar, expande síncronamente todo el catálogo mono
    fireEvent.focus(dockInSelect);
    expect(dockInSelect.querySelectorAll('option').length).toBeGreaterThan(10);

    fireEvent.change(dockInSelect, { target: { value: 'proco-rat' } });
    expect((screen.getByTestId('channel-1-insert-select') as HTMLSelectElement).value).toBe('proco-rat');

    // Al perder foco vuelve a colapsar DOM preservando el procesador seleccionado
    fireEvent.blur(dockInSelect);
    expect(dockInSelect.querySelectorAll('option').length).toBeLessThanOrEqual(2);
    expect(dockInSelect.value).toBe('proco-rat');
  });

  it('3. UniversalRoutingDialog pagina Catálogo DSP (12 tarjetas iniciales + búsqueda) y aisla telemetría viva en overview', () => {
    const session = createInitialSessionForMachine({
      id: 'ui-perf-sess',
      cassetteId: 'ui-perf-cas',
      machineId: 'tascam-244',
    });
    const routing = createDefaultUniversalRoutingConfig(TASCAM_244_CAPABILITIES);
    const listeners = new Set<(live: EngineLiveTelemetry) => void>();
    const subscribe = (cb: (live: EngineLiveTelemetry) => void) => {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    };

    let dialogCommits = 0;
    render(
      <React.Profiler
        id="routing-dialog-perf"
        onRender={() => {
          dialogCommits += 1;
        }}
      >
        <UniversalRoutingDialog
          open
          routing={routing}
          machineProfile={TASCAM_244_CAPABILITIES}
          telemetry={createIdleTelemetrySnapshot(4)}
          subscribeLiveTelemetry={subscribe}
          channels={session.mixer.channels}
          recordingMode={session.recordingMode}
          onClose={vi.fn()}
          onChangeRouting={vi.fn()}
          onResetRouting={vi.fn()}
        />
      </React.Profiler>
    );

    // En Overview, 20 ticks rápidos de telemetría NO deben provocar re-renders del árbol del diálogo
    const commitsBeforeTelemetry = dialogCommits;
    act(() => {
      for (let t = 1; t <= 20; t++) {
        const live = buildLiveTelemetry(t);
        for (const cb of listeners) cb(live);
      }
    });
    expect(dialogCommits - commitsBeforeTelemetry).toBe(0);

    // Abrir pestaña Catálogo DSP: paginación inicial de 12 tarjetas + botón "Mostrar todos"
    fireEvent.click(screen.getByRole('button', { name: 'Catálogo DSP' }));
    expect(screen.getAllByRole('button', { name: '+ Insertar en Destino' }).length).toBe(12);
    const showAllBtn = screen.getByTestId('catalog-show-all-btn');
    expect(showAllBtn).toBeTruthy();

    // Búsqueda filtra en caliente
    const searchInput = screen.getByTestId('catalog-search-input');
    fireEvent.change(searchInput, { target: { value: 'RAT' } });
    const filteredButtons = screen.getAllByRole('button', { name: '+ Insertar en Destino' });
    expect(filteredButtons.length).toBeGreaterThanOrEqual(1);
    expect(filteredButtons.length).toBeLessThan(12);

    // Limpiar búsqueda y expandir todos los procesadores
    fireEvent.change(searchInput, { target: { value: '' } });
    fireEvent.click(screen.getByTestId('catalog-show-all-btn'));
    expect(screen.getAllByRole('button', { name: '+ Insertar en Destino' }).length).toBeGreaterThan(12);
  });

  it('4. Simplifica capas GPU permanentes en medidores y mantiene respuesta inmediata ante transiciones de CLIP', () => {
    const idle = createIdleTelemetrySnapshot(4);
    const session244 = createInitialSessionForMachine({
      id: 'm-perf',
      cassetteId: 'c-perf',
      machineId: 'tascam-244',
    });
    const { container, rerender } = render(
      <MeterBridge244
        telemetry={idle}
        dbxEnabled={false}
        recordingMode={session244.recordingMode}
        micConnected={false}
        availablePhysicalInputs={4}
        hardwareConfig={TASCAM_244_HARDWARE_CONFIG}
        channels={session244.mixer.channels}
        transportState="PLAY"
        onToggleDbx={vi.fn()}
        onChangeRecordingMode={vi.fn()}
        onConnectMicrophone={vi.fn()}
        onTriggerSynthNote={vi.fn()}
      />
    );

    const nodesWithWillChangeTransform = Array.from(
      container.querySelectorAll<HTMLElement>('[style]')
    ).filter((el) => el.style.willChange === 'transform');
    expect(nodesWithWillChangeTransform.length).toBe(0);

    cleanup();

    // Verificar respuesta inmediata de CLIP en ChannelInputLedMeter aunque llegue en la misma ventana < 42 ms
    const ledListeners = new Set<(live: EngineLiveTelemetry) => void>();
    const subscribeLed = (cb: (live: EngineLiveTelemetry) => void) => {
      ledListeners.add(cb);
      return () => {
        ledListeners.delete(cb);
      };
    };

    const { container: ledContainer } = render(
      <ChannelInputLedMeter
        channelNumber={1}
        sourceLabel="MIC/LINE"
        initialMeter={{ instant: 0.4, vu: 0.4, peak: 0.4, clip: false }}
        subscribeLiveTelemetry={subscribeLed}
      />
    );
    expect(screen.getByTestId('channel-1-input-led-meter').getAttribute('data-clip')).toBe('false');

    act(() => {
      const f1 = buildLiveTelemetry(1, { ch1InputClip: false });
      for (const cb of ledListeners) cb(f1);
      const f2 = buildLiveTelemetry(2, { ch1InputClip: true });
      for (const cb of ledListeners) cb(f2);
    });
    expect(screen.getByTestId('channel-1-input-led-meter').getAttribute('data-clip')).toBe('true');
    const clipLed = ledContainer.querySelector('[data-led-id="clip"]');
    expect(clipLed?.getAttribute('data-lit')).toBe('true');
    void rerender;
  });

  it('5. En viewport móvil compacto (<1024px) desmonta pestañas ocultas en lugar de mantenerlas montadas y restaura desktop >=1024px', () => {
    const origMatchMedia = window.matchMedia;
    let isCompact = true;
    const listeners = new Set<() => void>();
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn().mockImplementation(() => ({
        get matches() {
          return isCompact;
        },
        media: '(max-width: 1023px)',
        addEventListener: (_evt: string, cb: () => void) => listeners.add(cb),
        removeEventListener: (_evt: string, cb: () => void) => listeners.delete(cb),
      })),
    });

    try {
      render(<App />);

      // Pestaña activa por defecto en móvil es 'mixer'; el panel de Transporte compacto debe desmontarse
      expect(screen.getByRole('slider', { name: 'CH 1' })).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'PLAY' })).toBeNull();

      // Al restaurar ancho desktop (>=1024px) vuelven a convivir mezclador y transporte
      isCompact = false;
      act(() => {
        for (const cb of listeners) cb();
      });
      expect(screen.getByRole('slider', { name: 'CH 1' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'PLAY' })).toBeTruthy();
    } finally {
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        configurable: true,
        value: origMatchMedia,
      });
    }
  });

  it('6. Al abrir todas las pestañas de efectos acota nodos <option>, desacopla sliders de retorno FX y elimina transición CSS en agujas VU', () => {
    let appCommits = 0;
    const { container } = render(
      <React.Profiler
        id="app-fx-tabs-perf"
        onRender={() => {
          appCommits += 1;
        }}
      >
        <App />
      </React.Profiler>
    );

    // Cambia a TASCAM 244 y recorre las 3 pestañas del Rack FX verificando cota estricta de <option>
    fireEvent.change(screen.getByTestId('machine-switcher-select'), {
      target: { value: 'tascam-244' },
    });
    fireEvent.click(screen.getByTestId('rack-fx-toggle-btn'));

    const t0 = performance.now();
    fireEvent.click(screen.getByTestId('rack-tab-inserts'));
    expect(container.querySelectorAll('option').length).toBeLessThan(220);

    fireEvent.click(screen.getByTestId('rack-tab-master-lr'));
    expect(container.querySelectorAll('option').length).toBeLessThan(220);

    fireEvent.click(screen.getByTestId('rack-tab-master-fx'));
    expect(container.querySelectorAll('option').length).toBeLessThan(220);
    const tabSwitchElapsedMs = performance.now() - t0;
    expect(tabSwitchElapsedMs).toBeLessThan(2500);

    // Arrastrar slider de Nivel Retorno FX A en UniversalFxDock debe coalescer commits de <App />
    const returnSlider = screen.getByRole('slider', { name: /Nivel retorno FX A/i }) as HTMLInputElement;
    const commitsBeforeDrag = appCommits;
    act(() => {
      fireEvent.pointerDown(returnSlider, { pointerId: 2, button: 0 });
      for (let i = 1; i <= 20; i++) {
        fireEvent.change(returnSlider, { target: { value: (0.2 + i * 0.05).toFixed(2) } });
      }
      fireEvent.pointerUp(returnSlider, { pointerId: 2, button: 0 });
    });
    expect(appCommits - commitsBeforeDrag).toBeLessThanOrEqual(3);

    // Ninguna aguja VU en DOM debe conservar transition: transform 55ms linear
    const vuNeedleGroups = Array.from(container.querySelectorAll('g[transform^="rotate("]'));
    expect(vuNeedleGroups.length).toBeGreaterThan(0);
    for (const g of vuNeedleGroups) {
      expect((g as SVGGElement).style.transition).toBe('');
    }
  });
});
