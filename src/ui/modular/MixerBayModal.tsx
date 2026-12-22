import React from 'react';

export interface MixerBayModalProps {
  open: boolean;
  onClose: () => void;
  [key: string]: unknown;
}

export const MixerBayModal: React.FC<MixerBayModalProps> = ({ open, onClose }) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="max-w-md rounded border border-stone-700 bg-stone-900 p-4 text-stone-200">
        <h2 className="text-sm font-semibold">Bahía modular de mezcladores</h2>
        <p className="mt-2 text-xs text-stone-400">
          La extracción autónoma de TEAC 144 utiliza únicamente su mezclador integrado de 4 canales.
        </p>
        <button
          type="button"
          onClick={onClose}
          className="mt-4 rounded bg-stone-700 px-3 py-1 text-xs font-medium text-white hover:bg-stone-600"
        >
          Cerrar
        </button>
      </div>
    </div>
  );
};
