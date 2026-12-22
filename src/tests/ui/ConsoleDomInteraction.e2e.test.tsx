// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { App } from '../../app/App';
import { SELECTABLE_TAPE_FORMULATIONS, TAPE_PROFILES } from '../../dsp/tape/TapeProfiles';
import { VuMeter } from '../../ui/meters/VuMeter';

afterEach(() => {
  cleanup();
});

describe('Step 5 — Pruebas DOM/E2E reales de consola, FX multi-slot, cintas y VU meter', () => {
  it('monta App directamente en TEAC 144 (1979) sin pantalla previa y actualiza estado de Mute en DOM', () => {
    const { container } = render(<App />);

    expect(screen.getByTestId('active-session-machine-label').textContent).toContain('TEAC 144 (1979)');
    expect(container.querySelector('.chassis-teac-144')).not.toBeNull();
    expect(container.querySelector('.chassis-tascam-244')).toBeNull();

    const muteBtn144 = screen.getByTestId('channel-1-mute-btn');
    expect(muteBtn144.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(muteBtn144);
    expect(muteBtn144.getAttribute('aria-pressed')).toBe('true');
  });

  it('cambia entre las 7 formulaciones Type II y Type I en el DOM y actualiza badge EQ', () => {
    render(<App />);

    const formSelect = screen.getByTestId('cassette-formulation-select') as HTMLSelectElement;
    const eqBadge = screen.getByTestId('cassette-eq-badge');

    for (const formId of SELECTABLE_TAPE_FORMULATIONS) {
      fireEvent.change(formSelect, { target: { value: formId } });
      expect(formSelect.value).toBe(formId);
      const prof = TAPE_PROFILES[formId];
      if (prof.tapeType === 'I') {
        expect(eqBadge.textContent).toContain('I · 120→70µs');
      } else {
        expect(eqBadge.textContent).toContain('II · 70µs');
      }
    }
  });

  it('cambia de TEAC 144 a TASCAM 244 y vuelve a TEAC 144 en el DOM manteniendo aislamiento', () => {
    const { container } = render(<App />);

    const muteBtn144 = screen.getByTestId('channel-1-mute-btn');
    fireEvent.click(muteBtn144);
    expect(muteBtn144.getAttribute('aria-pressed')).toBe('true');

    // Cambiar manualmente a TASCAM 244 (1982) vía select real
    const switcher = screen.getByTestId('machine-switcher-select') as HTMLSelectElement;
    fireEvent.change(switcher, { target: { value: 'tascam-244' } });

    expect(screen.getByTestId('active-session-machine-label').textContent).toContain('TASCAM 244 (1982)');
    expect(container.querySelector('.chassis-tascam-244')).not.toBeNull();
    expect(container.querySelector('.chassis-teac-144')).toBeNull();
    // La sesión aislada de TASCAM 244 arranca con Mute=false
    expect(screen.getByTestId('channel-1-mute-btn').getAttribute('aria-pressed')).toBe('false');

    // Cambiar de vuelta a TEAC 144 debe conservar su estado previo (Mute=true)
    fireEvent.change(switcher, { target: { value: 'teac-144' } });
    expect(screen.getByTestId('active-session-machine-label').textContent).toContain('TEAC 144 (1979)');
    expect(screen.getByTestId('channel-1-mute-btn').getAttribute('aria-pressed')).toBe('true');
  });

  it('sincroniza cadenas multi-slot en ChannelStrip, MasterCuePanel, UniversalFxDock y ProcessorEditModal vía interacción DOM', () => {
    render(<App />);

    // Cambiar a TASCAM 244 para probar ACCESS INS + POST EQ 1/2 + FX A multi-slot
    fireEvent.change(screen.getByTestId('machine-switcher-select'), {
      target: { value: 'tascam-244' },
    });

    // Expandir Rack Universal FX
    fireEvent.click(screen.getByTestId('rack-fx-toggle-btn'));
    fireEvent.click(screen.getByTestId('rack-tab-inserts'));

    // Seleccionar ProCo RAT en CH 1 IN dentro del Dock y verificar reflejo en ChannelStrip
    const dockInSelect = screen.getByTestId('rack-ch1-input-select') as HTMLSelectElement;
    fireEvent.focus(dockInSelect);
    fireEvent.change(dockInSelect, { target: { value: 'proco-rat' } });
    expect((screen.getByTestId('channel-1-insert-select') as HTMLSelectElement).value).toBe('proco-rat');
    expect(screen.getByTestId('channel-1-insert-select').getAttribute('data-bypass')).toBe('false');

    // Configurar POST EQ 1 y POST EQ 2 en ChannelStrip e intercambiar orden con el botón 1⇄2
    const postEq1Select = screen.getByTestId('channel-1-posteq-1-select');
    fireEvent.focus(postEq1Select);
    fireEvent.change(postEq1Select, {
      target: { value: 'boss-sd1' },
    });
    const postEq2Select = screen.getByTestId('channel-1-posteq-2-select');
    fireEvent.focus(postEq2Select);
    fireEvent.change(postEq2Select, {
      target: { value: 'boss-ph3' },
    });
    fireEvent.click(screen.getByTestId('channel-1-posteq-swap-btn'));
    expect((screen.getByTestId('channel-1-posteq-1-select') as HTMLSelectElement).value).toBe('boss-ph3');
    expect((screen.getByTestId('channel-1-posteq-2-select') as HTMLSelectElement).value).toBe('boss-sd1');
    expect((screen.getByTestId('rack-ch1-posteq1-select') as HTMLSelectElement).value).toBe('boss-ph3');
    expect((screen.getByTestId('rack-ch1-posteq2-select') as HTMLSelectElement).value).toBe('boss-sd1');

    // Abrir editor modal de CH 1 IN y activar bypass
    fireEvent.click(screen.getByTestId('channel-1-insert-edit-0'));
    const modal = screen.getByTestId('processor-edit-modal');
    expect(modal.textContent).toContain('RAT');
    fireEvent.click(within(modal).getByTestId('fx-editor-bypass-btn'));
    expect(screen.getByTestId('channel-1-insert-select').getAttribute('data-bypass')).toBe('true');

    // Cerrar modal con botón cerrar
    fireEvent.click(within(modal).getByRole('button', { name: 'Cerrar editor de efecto' }));
    expect(screen.queryByTestId('processor-edit-modal')).toBeNull();

    // Tab FX A/B: seleccionar efecto base en FX A y añadir segundo procesador para verificar badge +1
    const masterFxaSelect = screen.getByTestId('master-fxa-select');
    fireEvent.focus(masterFxaSelect);
    fireEvent.change(masterFxaSelect, {
      target: { value: 'yamaha-spx90' },
    });
    fireEvent.click(screen.getByTestId('rack-tab-master-fx'));
    const fxAPanel = screen.getByTestId('rack-master-fxa-panel');
    const addFxaSelect = within(fxAPanel).getByLabelText('Añadir procesador estéreo a FX A');
    fireEvent.focus(addFxaSelect);
    fireEvent.change(addFxaSelect, {
      target: { value: 'studio-compressor' },
    });
    fireEvent.click(within(fxAPanel).getByRole('button', { name: '+ Añadir FX A' }));

    expect(screen.getByTestId('master-fxa-chain-badge').textContent).toContain('+1');
    expect(screen.getByTestId('rack-fxa-chip-label').textContent).toContain('+1');
  });

  it('renderiza la aguja VU y LED PEAK en DOM con transformación y transición hardware esperada', () => {
    const { container, rerender } = render(
      <VuMeter label="CANAL 1" level={0} peak={false} stageTag="IN" />
    );

    const getNeedleGroup = () => container.querySelector('g[transform^="rotate("]') as SVGGElement;
    expect(getNeedleGroup()).not.toBeNull();
    expect(getNeedleGroup().getAttribute('transform')).toBe('rotate(-45.00, 60, 74)');
    expect(getNeedleGroup().style.transition).toBe('');

    // 0 VU nominal -> +18 deg
    rerender(<VuMeter label="CANAL 1" level={1.0} peak={false} stageTag="IN" />);
    expect(getNeedleGroup().getAttribute('transform')).toBe('rotate(18.00, 60, 74)');

    // Sobrecarga +6 VU -> tope mecánico +44 deg y LED PEAK encendido
    rerender(<VuMeter label="CANAL 1" level={2.5} peak={true} stageTag="IN" />);
    expect(getNeedleGroup().getAttribute('transform')).toBe('rotate(44.00, 60, 74)');
  });
});
