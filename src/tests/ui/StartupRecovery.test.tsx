// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../../app/App';
import { CaseErrorBoundary } from '../../ui/common/CaseErrorBoundary';

const originalLocalStorageDesc = Object.getOwnPropertyDescriptor(window, 'localStorage');
const originalMediaDevicesDesc = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');

afterEach(() => {
  cleanup();
  if (originalLocalStorageDesc) {
    Object.defineProperty(window, 'localStorage', originalLocalStorageDesc);
  }
  if (originalMediaDevicesDesc) {
    Object.defineProperty(navigator, 'mediaDevices', originalMediaDevicesDesc);
  }
  vi.restoreAllMocks();
});

describe('Recuperación de Arranque C.A.S.E. (post-Intervención 07)', () => {
  it('arranca normalmente sin PreSonus AudioBox GO conectada y no ejecuta el validador automáticamente', () => {
    const getUserMediaSpy = vi.fn().mockRejectedValue(new Error('No device'));
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        enumerateDevices: vi.fn().mockResolvedValue([]),
        getUserMedia: getUserMediaSpy,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });

    const { container } = render(<App />);

    expect(screen.getByTestId('active-session-machine-label').textContent).toContain('TEAC 144 (1979)');
    expect(container.querySelector('.chassis-teac-144')).not.toBeNull();
    expect(screen.queryByTestId('auto-validator-live-status')).toBeNull();
    expect(screen.queryByTestId('physical-loopback-section')).toBeNull();
    expect(getUserMediaSpy).not.toHaveBeenCalled();
  });

  it('arranca normalmente aunque window.localStorage lance SecurityError en iframe cross-origin', () => {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException(
          "Failed to read the 'localStorage' property from 'Window': Access is denied for this document.",
          'SecurityError'
        );
      },
    });

    render(<App />);

    expect(screen.getByTestId('active-session-machine-label').textContent).toContain('TEAC 144 (1979)');
    expect(screen.getByTestId('channel-1-mute-btn')).toBeTruthy();
  });

  it('arranca normalmente con PreSonus AudioBox GO enumerada y abre Diagnóstico + Panel Físico solo bajo demanda', async () => {
    const getUserMediaSpy = vi.fn().mockRejectedValue(new Error('Manual consent only'));
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        enumerateDevices: vi.fn().mockResolvedValue([
          {
            deviceId: 'audiobox-go-in',
            kind: 'audioinput',
            label: 'PreSonus AudioBox GO',
            groupId: 'grp-audiobox',
          },
          {
            deviceId: 'audiobox-go-out',
            kind: 'audiooutput',
            label: 'Speakers (PreSonus AudioBox GO)',
            groupId: 'grp-audiobox',
          },
        ]),
        getUserMedia: getUserMediaSpy,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });

    render(<App />);
    expect(screen.getByTestId('active-session-machine-label').textContent).toContain('TEAC 144 (1979)');
    expect(getUserMediaSpy).not.toHaveBeenCalled();

    const diagButtons = screen.getAllByRole('button', { name: /Diagnóstico/i });
    fireEvent.click(diagButtons[0]);

    await waitFor(
      () => {
        expect(screen.getByTestId('physical-loopback-section')).toBeTruthy();
      },
      { timeout: 5000 }
    );

    const startAutoBtn = screen.getByTestId('auto-validator-start-btn') as HTMLButtonElement;
    expect(startAutoBtn).toBeTruthy();
    expect(screen.queryByTestId('auto-validator-live-status')).toBeNull();
    expect(getUserMediaSpy).not.toHaveBeenCalled();
  });

  it('CaseErrorBoundary raíz muestra interfaz recuperable sin dejar pantalla en blanco ante fallo de montaje', () => {
    const consoleErrSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    let shouldThrow = true;
    const FlakyChild: React.FC = () => {
      if (shouldThrow) {
        throw new Error('Fallo simulado de arranque');
      }
      return <div data-testid="recovered-child">Consola recuperada</div>;
    };

    render(
      <CaseErrorBoundary variant="root">
        <FlakyChild />
      </CaseErrorBoundary>
    );

    expect(screen.getByTestId('case-root-error-boundary')).toBeTruthy();
    expect(screen.getByTestId('case-root-error-message').textContent).toContain(
      'Fallo simulado de arranque'
    );

    shouldThrow = false;
    fireEvent.click(screen.getByTestId('case-error-retry-btn'));
    expect(screen.getByTestId('recovered-child')).toBeTruthy();
    consoleErrSpy.mockRestore();
  });

  it('CaseErrorBoundary de panel aísla fallos de diálogo/hardware manteniendo el resto de C.A.S.E. operativo', () => {
    const consoleErrSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const BrokenPanel: React.FC = () => {
      throw new Error('Fallo simulado del panel diagnóstico');
    };

    render(
      <div>
        <div data-testid="case-console-shell">C.A.S.E. activo</div>
        <CaseErrorBoundary variant="panel" title="Panel de prueba">
          <BrokenPanel />
        </CaseErrorBoundary>
      </div>
    );

    expect(screen.getByTestId('case-console-shell')).toBeTruthy();
    expect(screen.getByTestId('case-panel-error-boundary').textContent).toContain(
      'Fallo simulado del panel diagnóstico'
    );
    consoleErrSpy.mockRestore();
  });
});
