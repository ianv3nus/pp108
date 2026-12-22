import React, { useEffect, useMemo, useState } from 'react';
import type { PortastudioHardwareConfig } from '../../machines/MachineHardwareConfig';
import {
  defaultComponentRegistry,
  type ComponentCompatibilityDecision,
  type EqConnectionMode,
} from '../../machines/components/InterchangeableComponentRegistry';
import { defaultRomRegistry } from '../../machines/rom/RomRegistry';
import type { InitialRomMachineId, Stage5CompatibilityStatus } from '../../machines/rom/RomTypes';
import type { ChannelMixerState } from '../../session/Session';

export interface PreampEqManagerDialogProps {
  open: boolean;
  hostMachineId: InitialRomMachineId;
  hardwareConfig: PortastudioHardwareConfig;
  channels: readonly ChannelMixerState[];
  initialChannelIndex?: number;
  onClose: () => void;
  onInstallPreamp: (
    channelIndex: number,
    componentIdOrModelId: string
  ) => { ok: boolean; decision: ComponentCompatibilityDecision };
  onInstallEq: (
    channelIndex: number,
    componentIdOrModelId: string,
    options?: { readonly connectionMode?: EqConnectionMode }
  ) => { ok: boolean; decision: ComponentCompatibilityDecision };
  onSetPreampBypass: (channelIndex: number, bypassed: boolean) => void;
  onSetEqBypass: (channelIndex: number, bypassed: boolean) => void;
  onRestoreChannelFactory: (channelIndex: number) => void;
  onRestoreAllFactory: () => void;
}

function getCompatStatusLabel(
  status: Stage5CompatibilityStatus,
  isAvailable: boolean,
  isFactory: boolean
): string {
  if (!isAvailable) return 'No disponible';
  if (isFactory) return 'De fábrica (ROM)';
  if (status === 'compatible') return 'Compatible';
  if (status === 'compatible-with-adapter-warning') return 'Compatible · Con adaptador';
  return 'Incompatible';
}

function getCompatStatusColors(
  status: Stage5CompatibilityStatus,
  isAvailable: boolean
): { bg: string; fg: string; border: string } {
  if (!isAvailable || status === 'incompatible') {
    return {
      bg: 'rgba(217, 56, 41, 0.16)',
      fg: '#ff9d92',
      border: 'var(--case-danger)',
    };
  }
  if (status === 'compatible-with-adapter-warning') {
    return {
      bg: 'rgba(232, 162, 38, 0.16)',
      fg: '#f7c96a',
      border: 'var(--case-accent)',
    };
  }
  return {
    bg: 'rgba(69, 197, 141, 0.16)',
    fg: '#7ce4b5',
    border: 'var(--case-ok)',
  };
}

export const PreampEqManagerDialog: React.FC<PreampEqManagerDialogProps> = ({
  open,
  hostMachineId,
  hardwareConfig,
  channels,
  initialChannelIndex = 0,
  onClose,
  onInstallPreamp,
  onInstallEq,
  onSetPreampBypass,
  onSetEqBypass,
  onRestoreChannelFactory,
  onRestoreAllFactory,
}) => {
  const [selectedIdx, setSelectedIdx] = useState<number>(initialChannelIndex);
  const [virtualExternalInsertEnabled, setVirtualExternalInsertEnabled] = useState<boolean>(false);
  const [feedbackMsg, setFeedbackMsg] = useState<{ kind: 'ok' | 'warn' | 'err'; text: string } | null>(
    null
  );

  useEffect(() => {
    if (open) {
      const clampedIdx = Math.max(0, Math.min(Math.max(0, channels.length - 1), initialChannelIndex));
      setSelectedIdx(clampedIdx);
      const ch = channels[clampedIdx];
      setVirtualExternalInsertEnabled(
        ch?.eqConnectionMode === 'virtual-external-insert' ||
          (hostMachineId === ('cutec-mr402' as string) &&
            Boolean(ch?.eqModelId) &&
            ch?.eqModelId !== ('cutec-mr402' as string))
      );
      setFeedbackMsg(null);
    }
  }, [open, initialChannelIndex, channels.length, hostMachineId]);

  const hostRom = useMemo(() => defaultRomRegistry.getRom(hostMachineId), [hostMachineId]);
  const preampCatalog = useMemo(() => defaultComponentRegistry.listComponents('preamp'), []);
  const eqCatalog = useMemo(() => defaultComponentRegistry.listComponents('equalizer'), []);

  if (!open) return null;

  const safeIdx = Math.max(0, Math.min(Math.max(0, channels.length - 1), selectedIdx));
  const activeChannel = channels[safeIdx];
  if (!activeChannel) return null;

  const hasNativeEqSlot = hostRom.equalizer.stage5Compatibility.hasCircuitSlot;
  const activeEqConnectionMode: EqConnectionMode =
    activeChannel.eqConnectionMode ??
    (!hasNativeEqSlot && (activeChannel.eqModelId ?? hostMachineId) !== hostMachineId
      ? 'virtual-external-insert'
      : 'native-circuit-slot');

  const preSafe = defaultComponentRegistry.resolveChannelPreampSafe(
    hostMachineId,
    activeChannel.preampModelId,
    Boolean(activeChannel.preampBypassed)
  );
  const eqSafe = defaultComponentRegistry.resolveChannelEqSafe(
    hostMachineId,
    activeChannel.eqModelId,
    Boolean(activeChannel.eqBypassed),
    activeEqConnectionMode
  );

  const evalEqMode: EqConnectionMode = hasNativeEqSlot
    ? 'native-circuit-slot'
    : virtualExternalInsertEnabled
    ? 'virtual-external-insert'
    : 'native-circuit-slot';

  const handleSelectChannelTab = (idx: number) => {
    setSelectedIdx(idx);
    const ch = channels[idx];
    setVirtualExternalInsertEnabled(
      ch?.eqConnectionMode === 'virtual-external-insert' ||
        (hostMachineId === ('cutec-mr402' as string) && Boolean(ch?.eqModelId) && ch?.eqModelId !== ('cutec-mr402' as string))
    );
    setFeedbackMsg(null);
  };

  const handleInstallPre = (componentId: string) => {
    const res = onInstallPreamp(safeIdx, componentId);
    if (!res.ok) {
      setFeedbackMsg({
        kind: 'err',
        text: res.decision.reasons[0] ?? 'No se pudo instalar el módulo PRE.',
      });
      return;
    }
    setFeedbackMsg({
      kind: res.decision.warnings.length > 0 ? 'warn' : 'ok',
      text:
        res.decision.warnings.length > 0
          ? `PRE instalado con adaptador en CH ${activeChannel.id}: ${res.decision.warnings[0]}`
          : `PRE instalado en CH ${activeChannel.id}: ${res.decision.reasons[0] ?? componentId}`,
    });
  };

  const handleInstallEqualizer = (componentId: string) => {
    const isHostFactory =
      defaultComponentRegistry.resolveByModelOrComponentId('equalizer', componentId)?.originMachineId ===
      hostMachineId;
    const mode: EqConnectionMode = isHostFactory ? 'native-circuit-slot' : evalEqMode;
    const res = onInstallEq(safeIdx, componentId, { connectionMode: mode });
    if (!res.ok) {
      setFeedbackMsg({
        kind: 'err',
        text: res.decision.reasons[0] ?? 'No se pudo instalar el módulo EQ.',
      });
      return;
    }
    setFeedbackMsg({
      kind: res.decision.warnings.length > 0 ? 'warn' : 'ok',
      text:
        res.decision.warnings.length > 0
          ? `EQ conectado en CH ${activeChannel.id}: ${res.decision.warnings[0]}`
          : `EQ instalado en CH ${activeChannel.id}: ${res.decision.reasons[0] ?? componentId}`,
    });
  };

  const preColors = getCompatStatusColors(preSafe.compatibility.status, preSafe.isAvailable);
  const eqColors = getCompatStatusColors(eqSafe.compatibility.status, eqSafe.isAvailable);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="stage5-components-title"
      data-testid="stage5-components-dialog"
      style={{ backgroundColor: 'var(--case-modal-backdrop)' }}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4"
    >
      <div
        style={{ color: 'var(--case-ink)' }}
        className="case-chassis w-full max-w-5xl max-h-[92vh] overflow-y-auto p-4 sm:p-5 flex flex-col gap-3"
      >
        {/* Header + Immutable ROM Identity */}
        <div
          style={{ borderColor: 'var(--case-border-muted)' }}
          className="flex flex-wrap items-start justify-between gap-2 pb-2.5 border-b"
        >
          <div className="flex flex-col gap-0.5 min-w-0">
            <h2 id="stage5-components-title" className="text-base font-display font-bold tracking-wide">
              Componentes Intercambiables PRE / EQ · {hardwareConfig.identity.displayName}
            </h2>
            <p
              style={{ color: 'var(--case-ink-muted)' }}
              className="text-[11px] font-mono tabular-nums"
            >
              ROM anfitriona: <strong style={{ color: 'var(--case-ink)' }}>{hostRom.identity.machineId}</strong> ·{' '}
              {hostRom.physicalArchitecture.channelCount} CH / {hostRom.physicalArchitecture.trackCount} pistas ·{' '}
              {hostRom.physicalArchitecture.tapeSpeeds.nominalSpeedIps} ips ·{' '}
              {hostRom.physicalArchitecture.noiseReduction.system.toUpperCase()} ·{' '}
              <span style={{ color: 'var(--case-accent)' }}>
                Cabezales magnéticos fijos ({hostRom.heads.recordHead.coreMaterial.value}) — exclusivos de la ROM
              </span>
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-testid="stage5-restore-all-btn"
              onClick={() => {
                onRestoreAllFactory();
                setFeedbackMsg({
                  kind: 'ok',
                  text: `PRE y EQ originales de ${hardwareConfig.identity.shortName} restaurados en todos los canales.`,
                });
              }}
              className="case-drawn-btn px-2.5 py-1 text-[11px] font-mono font-bold cursor-pointer"
            >
              Restaurar consola
            </button>
            <button
              type="button"
              data-testid="stage5-close-btn"
              onClick={onClose}
              className="case-drawn-btn-accent px-2.5 py-1 text-[11px] font-mono font-bold cursor-pointer"
            >
              Cerrar
            </button>
          </div>
        </div>

        {/* Channel Selector Strip */}
        <div className="case-well p-1.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1">
            {channels.map((ch, idx) => {
              const isSelected = idx === safeIdx;
              const chPreSafe = defaultComponentRegistry.resolveChannelPreampSafe(
                hostMachineId,
                ch.preampModelId,
                Boolean(ch.preampBypassed)
              );
              const chEqSafe = defaultComponentRegistry.resolveChannelEqSafe(
                hostMachineId,
                ch.eqModelId,
                Boolean(ch.eqBypassed),
                ch.eqConnectionMode ?? 'native-circuit-slot'
              );
              const modified =
                !chPreSafe.isFactoryOriginal ||
                !chEqSafe.isFactoryOriginal ||
                Boolean(ch.preampBypassed) ||
                Boolean(ch.eqBypassed) ||
                !chPreSafe.isAvailable ||
                !chEqSafe.isAvailable;

              return (
                <button
                  key={ch.id}
                  type="button"
                  data-testid={`stage5-ch-tab-${ch.id}`}
                  onClick={() => handleSelectChannelTab(idx)}
                  style={
                    isSelected
                      ? {
                          backgroundColor: 'var(--case-accent)',
                          color: 'var(--case-accent-ink)',
                          borderColor: 'var(--case-border)',
                        }
                      : {
                          backgroundColor: 'var(--case-panel-2)',
                          color: 'var(--case-ink)',
                          borderColor: modified ? 'var(--case-accent-2)' : 'var(--case-border-muted)',
                        }
                  }
                  className="px-2.5 py-1 border rounded-[2px] text-[11px] font-mono font-bold cursor-pointer tabular-nums"
                >
                  CH {ch.id}
                  {!chPreSafe.isAvailable || !chEqSafe.isAvailable
                    ? ' [!]'
                    : modified
                    ? ' *'
                    : ''}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            data-testid={`stage5-restore-ch-${activeChannel.id}-btn`}
            onClick={() => {
              onRestoreChannelFactory(safeIdx);
              setFeedbackMsg({
                kind: 'ok',
                text: `CH ${activeChannel.id} restaurado a los componentes PRE y EQ originales de ${hardwareConfig.identity.shortName}.`,
              });
            }}
            className="case-drawn-btn px-2 py-1 text-[11px] font-mono font-semibold cursor-pointer"
          >
            Restaurar originales CH {activeChannel.id}
          </button>
        </div>

        {/* Action Feedback Banner */}
        {feedbackMsg && (
          <div
            role="status"
            data-testid="stage5-feedback-banner"
            style={{
              backgroundColor:
                feedbackMsg.kind === 'err'
                  ? 'rgba(217, 56, 41, 0.16)'
                  : feedbackMsg.kind === 'warn'
                  ? 'rgba(232, 162, 38, 0.16)'
                  : 'rgba(69, 197, 141, 0.14)',
              borderColor:
                feedbackMsg.kind === 'err'
                  ? 'var(--case-danger)'
                  : feedbackMsg.kind === 'warn'
                  ? 'var(--case-accent)'
                  : 'var(--case-ok)',
              color: 'var(--case-ink)',
            }}
            className="px-3 py-1.5 border rounded-[3px] text-[11px] font-mono"
          >
            {feedbackMsg.text}
          </div>
        )}

        {/* Active Slot Cards (PRE + EQ) */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {/* Active PRE Card */}
          <div
            data-testid="stage5-active-pre-card"
            style={{
              backgroundColor: 'var(--case-panel-2)',
              borderColor: 'var(--case-border-muted)',
            }}
            className="border rounded-[3px] p-3 flex flex-col gap-2"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div
                  style={{ color: 'var(--case-ink-muted)' }}
                  className="text-[10px] font-mono uppercase tracking-wider"
                >
                  Ranura PRE · CH {activeChannel.id} · {hostRom.preamp.stage5Compatibility.chainPosition}
                </div>
                <div className="text-sm font-display font-bold">
                  {preSafe.definition.name}
                </div>
                <div
                  style={{ color: 'var(--case-ink-muted)' }}
                  className="text-[10.5px] font-mono tabular-nums"
                >
                  {preSafe.definition.manufacturer} · {preSafe.definition.releaseYear} · ID:{' '}
                  {preSafe.preservedUnavailableId ?? preSafe.definition.componentId}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <span
                  style={{
                    backgroundColor: preColors.bg,
                    color: preColors.fg,
                    borderColor: preColors.border,
                  }}
                  className="px-1.5 py-0.5 border rounded-[2px] text-[10px] font-mono font-bold whitespace-nowrap"
                >
                  {getCompatStatusLabel(
                    preSafe.compatibility.status,
                    preSafe.isAvailable,
                    preSafe.isFactoryOriginal
                  )}
                </span>
                <button
                  type="button"
                  data-testid={`stage5-pre-bypass-btn-${activeChannel.id}`}
                  aria-pressed={Boolean(activeChannel.preampBypassed)}
                  onClick={() => onSetPreampBypass(safeIdx, !activeChannel.preampBypassed)}
                  style={
                    activeChannel.preampBypassed
                      ? {
                          backgroundColor: 'var(--case-accent)',
                          color: 'var(--case-accent-ink)',
                          borderColor: 'var(--case-border)',
                        }
                      : undefined
                  }
                  className={`${
                    activeChannel.preampBypassed ? 'border rounded-[2px]' : 'case-drawn-btn'
                  } px-2 py-0.5 text-[10px] font-mono font-bold cursor-pointer`}
                >
                  {activeChannel.preampBypassed ? 'PRE: BYPASS' : 'PRE: ACTIVO'}
                </button>
              </div>
            </div>

            {preSafe.preservedUnavailableId && (
              <div
                style={{
                  backgroundColor: 'rgba(217, 56, 41, 0.14)',
                  borderColor: 'var(--case-danger)',
                  color: '#ffb7af',
                }}
                className="px-2 py-1 border rounded-[2px] text-[10px] font-mono"
              >
                Componente guardado no disponible ({preSafe.preservedUnavailableId}). Identidad y parámetros
                preservados; operando con respaldo seguro ({preSafe.definition.shortName}).
              </div>
            )}

            <div
              style={{ color: 'var(--case-ink-muted)' }}
              className="text-[10.5px] font-mono tabular-nums grid grid-cols-3 gap-1 pt-1 border-t border-black/25"
            >
              <span>Línea: {preSafe.definition.electricalRequirements.nominalLineDbv} dBV</span>
              <span>
                Trim:{' '}
                {preSafe.definition.electricalRequirements.hasContinuousTrim
                  ? `0..+${preSafe.definition.electricalRequirements.trimRangeDb} dB`
                  : 'Fijo'}
              </span>
              <span>
                LED OL:{' '}
                {preSafe.definition.electricalRequirements.hasOverloadLed ? 'Sí' : 'No'}
              </span>
            </div>

            {/* Catalog of PRE candidates */}
            <div className="flex flex-col gap-1 max-h-[260px] overflow-y-auto pr-0.5 pt-1">
              {preampCatalog.map((item) => {
                const decision = defaultComponentRegistry.evaluatePreampInstallation(
                  hostMachineId,
                  item.componentId
                );
                const isInstalledHere =
                  preSafe.isAvailable && preSafe.resolvedComponentId === item.componentId;
                const c = getCompatStatusColors(decision.status, decision.isAvailable);
                return (
                  <div
                    key={item.componentId}
                    data-testid={`stage5-pre-option-${item.modelId}`}
                    style={{
                      backgroundColor: isInstalledHere ? 'rgba(69, 197, 141, 0.08)' : 'var(--case-panel)',
                      borderColor: isInstalledHere ? 'var(--case-ok)' : 'var(--case-border-muted)',
                    }}
                    className="border rounded-[2px] px-2 py-1.5 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-mono font-bold truncate">
                          {item.shortName} ({item.releaseYear})
                        </span>
                        <span
                          style={{ backgroundColor: c.bg, color: c.fg, borderColor: c.border }}
                          className="px-1 py-0 border rounded-[2px] text-[9px] font-mono"
                        >
                          {getCompatStatusLabel(
                            decision.status,
                            decision.isAvailable,
                            decision.isFactoryOriginal
                          )}
                        </span>
                      </div>
                      <div
                        style={{ color: 'var(--case-ink-muted)' }}
                        className="text-[9.5px] font-mono tabular-nums truncate"
                      >
                        {item.electricalRequirements.nominalLineDbv} dBV · Max{' '}
                        {item.electricalRequirements.maxInputVolts} V ·{' '}
                        {item.electricalRequirements.hasContinuousTrim
                          ? `Trim +${item.electricalRequirements.trimRangeDb} dB`
                          : 'Sin TRIM'}
                      </div>
                      {decision.warnings.length > 0 && (
                        <div className="text-[9.5px] font-mono text-[#f7c96a]">
                          {decision.warnings[0]}
                        </div>
                      )}
                      {!decision.compatible && decision.reasons.length > 0 && (
                        <div className="text-[9.5px] font-mono text-[#ff9d92]">
                          {decision.reasons[0]}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={isInstalledHere || !decision.compatible}
                      onClick={() => handleInstallPre(item.componentId)}
                      className={`${
                        isInstalledHere ? 'case-drawn-btn-accent' : 'case-drawn-btn'
                      } px-2 py-0.5 text-[10px] font-mono font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shrink-0`}
                    >
                      {isInstalledHere ? 'Instalado' : 'Instalar'}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Active EQ Card */}
          <div
            data-testid="stage5-active-eq-card"
            style={{
              backgroundColor: 'var(--case-panel-2)',
              borderColor: 'var(--case-border-muted)',
            }}
            className="border rounded-[3px] p-3 flex flex-col gap-2"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div
                  style={{ color: 'var(--case-ink-muted)' }}
                  className="text-[10px] font-mono uppercase tracking-wider"
                >
                  Ranura EQ · CH {activeChannel.id} ·{' '}
                  {eqSafe.connectionMode === 'virtual-external-insert'
                    ? 'Inserción virtual externa'
                    : hostRom.equalizer.stage5Compatibility.chainPosition}
                </div>
                <div className="text-sm font-display font-bold">
                  {eqSafe.definition.name}
                </div>
                <div
                  style={{ color: 'var(--case-ink-muted)' }}
                  className="text-[10.5px] font-mono tabular-nums"
                >
                  {eqSafe.definition.manufacturer} · {eqSafe.definition.releaseYear} · ID:{' '}
                  {eqSafe.preservedUnavailableId ?? eqSafe.definition.componentId}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <span
                  style={{
                    backgroundColor: eqColors.bg,
                    color: eqColors.fg,
                    borderColor: eqColors.border,
                  }}
                  className="px-1.5 py-0.5 border rounded-[2px] text-[10px] font-mono font-bold whitespace-nowrap"
                >
                  {getCompatStatusLabel(
                    eqSafe.compatibility.status,
                    eqSafe.isAvailable,
                    eqSafe.isFactoryOriginal
                  )}
                </span>
                <button
                  type="button"
                  data-testid={`stage5-eq-bypass-btn-${activeChannel.id}`}
                  aria-pressed={Boolean(activeChannel.eqBypassed)}
                  onClick={() => onSetEqBypass(safeIdx, !activeChannel.eqBypassed)}
                  style={
                    activeChannel.eqBypassed
                      ? {
                          backgroundColor: 'var(--case-accent)',
                          color: 'var(--case-accent-ink)',
                          borderColor: 'var(--case-border)',
                        }
                      : undefined
                  }
                  className={`${
                    activeChannel.eqBypassed ? 'border rounded-[2px]' : 'case-drawn-btn'
                  } px-2 py-0.5 text-[10px] font-mono font-bold cursor-pointer`}
                >
                  {activeChannel.eqBypassed ? 'EQ: BYPASS' : 'EQ: ACTIVO'}
                </button>
              </div>
            </div>

            {!hasNativeEqSlot && (
              <div
                style={{
                  backgroundColor: 'rgba(232, 162, 38, 0.12)',
                  borderColor: 'var(--case-accent)',
                }}
                className="px-2.5 py-1.5 border rounded-[2px] flex flex-col gap-1"
              >
                <div className="text-[10px] font-mono text-[#f7c96a]">
                  La ROM <strong>{hostRom.identity.shortName}</strong> no posee ranura física EQ nativa en sus
                  canales (topología original directa). Para conectar un EQ externo se requiere habilitar
                  explícitamente la ruta virtual externa:
                </div>
                <label className="flex items-center gap-2 text-[10.5px] font-mono font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    data-testid="stage5-cutec-virtual-insert-toggle"
                    checked={virtualExternalInsertEnabled}
                    onChange={(e) => setVirtualExternalInsertEnabled(e.target.checked)}
                  />
                  <span>Habilitar inserción virtual externa explícita (EQ externo sin alterar ROM)</span>
                </label>
              </div>
            )}

            {eqSafe.preservedUnavailableId && (
              <div
                style={{
                  backgroundColor: 'rgba(217, 56, 41, 0.14)',
                  borderColor: 'var(--case-danger)',
                  color: '#ffb7af',
                }}
                className="px-2 py-1 border rounded-[2px] text-[10px] font-mono"
              >
                EQ guardado no disponible ({eqSafe.preservedUnavailableId}). Identidad y parámetros
                preservados; operando con respaldo seguro ({eqSafe.definition.shortName}).
              </div>
            )}

            <div
              style={{ color: 'var(--case-ink-muted)' }}
              className="text-[10.5px] font-mono tabular-nums grid grid-cols-3 gap-1 pt-1 border-t border-black/25"
            >
              <span>Bandas: {eqSafe.definition.electricalRequirements.bandCount ?? 0}</span>
              <span>
                Rango: ±{eqSafe.definition.electricalRequirements.gainRangeDb ?? 0} dB
              </span>
              <span>
                Modo:{' '}
                {eqSafe.connectionMode === 'virtual-external-insert'
                  ? 'Insert virtual'
                  : 'Circuito nativo'}
              </span>
            </div>

            {/* Catalog of EQ candidates */}
            <div className="flex flex-col gap-1 max-h-[260px] overflow-y-auto pr-0.5 pt-1">
              {eqCatalog.map((item) => {
                const isHostFactory = item.originMachineId === hostMachineId;
                const decision = defaultComponentRegistry.evaluateEqInstallation(
                  hostMachineId,
                  item.componentId,
                  { connectionMode: isHostFactory ? 'native-circuit-slot' : evalEqMode }
                );
                const isInstalledHere =
                  eqSafe.isAvailable && eqSafe.resolvedComponentId === item.componentId;
                const c = getCompatStatusColors(decision.status, decision.isAvailable);
                return (
                  <div
                    key={item.componentId}
                    data-testid={`stage5-eq-option-${item.modelId}`}
                    style={{
                      backgroundColor: isInstalledHere ? 'rgba(69, 197, 141, 0.08)' : 'var(--case-panel)',
                      borderColor: isInstalledHere ? 'var(--case-ok)' : 'var(--case-border-muted)',
                    }}
                    className="border rounded-[2px] px-2 py-1.5 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-mono font-bold truncate">
                          {item.shortName} ({item.releaseYear})
                        </span>
                        <span
                          style={{ backgroundColor: c.bg, color: c.fg, borderColor: c.border }}
                          className="px-1 py-0 border rounded-[2px] text-[9px] font-mono"
                        >
                          {getCompatStatusLabel(
                            decision.status,
                            decision.isAvailable,
                            decision.isFactoryOriginal
                          )}
                        </span>
                      </div>
                      <div
                        style={{ color: 'var(--case-ink-muted)' }}
                        className="text-[9.5px] font-mono tabular-nums truncate"
                      >
                        {item.electricalRequirements.topology} ·{' '}
                        {item.electricalRequirements.bandCount ?? 0} bandas · ±
                        {item.electricalRequirements.gainRangeDb ?? 0} dB
                      </div>
                      {decision.warnings.length > 0 && (
                        <div className="text-[9.5px] font-mono text-[#f7c96a]">
                          {decision.warnings[0]}
                        </div>
                      )}
                      {!decision.compatible && decision.reasons.length > 0 && (
                        <div className="text-[9.5px] font-mono text-[#ff9d92]">
                          {decision.reasons[0]}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      data-testid={`stage5-install-eq-${item.modelId}`}
                      disabled={isInstalledHere || !decision.compatible}
                      onClick={() => handleInstallEqualizer(item.componentId)}
                      className={`${
                        isInstalledHere ? 'case-drawn-btn-accent' : 'case-drawn-btn'
                      } px-2 py-0.5 text-[10px] font-mono font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shrink-0`}
                    >
                      {isInstalledHere ? 'Instalado' : decision.compatible ? 'Instalar' : 'Bloqueado'}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
