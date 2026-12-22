import React from 'react';

export interface CaseErrorBoundaryProps {
  children: React.ReactNode;
  variant?: 'root' | 'panel';
  title?: string;
  onClose?: () => void;
  resetKey?: string | number;
}

interface CaseErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class CaseErrorBoundary extends React.Component<
  CaseErrorBoundaryProps,
  CaseErrorBoundaryState
> {
  constructor(props: CaseErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
    };
  }

  static getDerivedStateFromError(error: unknown): CaseErrorBoundaryState {
    const message =
      error instanceof Error && error.message
        ? error.message
        : typeof error === 'string' && error
          ? error
          : 'Error inesperado al renderizar la interfaz.';
    return {
      hasError: true,
      errorMessage: message,
    };
  }

  componentDidUpdate(prevProps: CaseErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, errorMessage: '' });
    }
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    if (typeof console !== 'undefined' && typeof console.error === 'function') {
      console.error('[C.A.S.E. ErrorBoundary]', error, info?.componentStack ?? '');
    }
  }

  private handleRetry = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  private handleReload = () => {
    if (typeof window !== 'undefined' && typeof window.location?.reload === 'function') {
      window.location.reload();
    }
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const variant = this.props.variant ?? 'panel';
    const title =
      this.props.title ??
      (variant === 'root'
        ? 'No se pudo inicializar la interfaz principal de C.A.S.E.'
        : 'Este módulo encontró un error inesperado');

    if (variant === 'root') {
      return (
        <div
          data-testid="case-root-error-boundary"
          role="alert"
          className="min-h-screen w-full bg-[#111215] text-stone-100 flex items-center justify-center p-6 font-mono"
        >
          <div className="max-w-lg w-full border border-stone-700 bg-[#1a1c21] rounded-[4px] p-5 flex flex-col gap-3">
            <div className="text-xs uppercase tracking-[0.12em] text-amber-400 font-bold">
              C.A.S.E. — Recuperación de Arranque
            </div>
            <h1 className="text-base font-bold text-stone-100">{title}</h1>
            <p className="text-xs text-stone-300 leading-relaxed">
              Ocurrió una excepción durante el montaje inicial de la aplicación. Podés reintentar el
              montaje o recargar el entorno sin perder las configuraciones válidas del sistema.
            </p>
            <div
              data-testid="case-root-error-message"
              className="text-[11px] bg-[#111215] border border-stone-800 rounded-[3px] p-2.5 text-rose-300 break-words"
            >
              {this.state.errorMessage}
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                data-testid="case-error-retry-btn"
                onClick={this.handleRetry}
                className="px-3 py-1.5 text-xs font-bold rounded-[3px] bg-amber-500 text-stone-950 hover:bg-amber-400 cursor-pointer"
              >
                Reintentar montaje
              </button>
              <button
                type="button"
                data-testid="case-error-reload-btn"
                onClick={this.handleReload}
                className="px-3 py-1.5 text-xs font-bold rounded-[3px] border border-stone-600 text-stone-200 hover:bg-stone-800 cursor-pointer"
              >
                Recargar página
              </button>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div
        data-testid="case-panel-error-boundary"
        role="alert"
        style={{
          borderColor: 'var(--case-danger, #ef4444)',
          backgroundColor: 'var(--case-panel-2, #1a1c21)',
          color: 'var(--case-ink, #f5f5f4)',
        }}
        className="mt-3 p-3 border rounded-[3px] flex flex-col gap-2 font-mono text-xs"
      >
        <div className="font-bold uppercase text-[11px]" style={{ color: 'var(--case-danger, #f87171)' }}>
          {title}
        </div>
        <div className="text-[11px] break-words" style={{ color: 'var(--case-ink-muted, #d6d3d1)' }}>
          {this.state.errorMessage}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="case-panel-error-retry-btn"
            onClick={this.handleRetry}
            className="case-drawn-btn px-2.5 py-1 text-[10.5px] font-bold cursor-pointer"
          >
            Reintentar módulo
          </button>
          {this.props.onClose && (
            <button
              type="button"
              data-testid="case-panel-error-close-btn"
              onClick={this.props.onClose}
              className="case-drawn-btn px-2.5 py-1 text-[10.5px] cursor-pointer"
            >
              Cerrar
            </button>
          )}
        </div>
      </div>
    );
  }
}
