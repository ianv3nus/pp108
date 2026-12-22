import React, { useMemo, useState } from 'react';
import type { PortastudioHardwareConfig } from '../../machines/MachineHardwareConfig';
import type { MachineId } from '../../machines/Machine';
import {
  UNIVERSAL_MODULE_CALIBRATION_OSCILLATOR,
  UNIVERSAL_MODULE_COMPATIBILITY_LAB,
  UNIVERSAL_MODULE_LOOPBACK_CALIBRATOR,
  UNIVERSAL_MODULE_MIDI_CONTROL_BRIDGE,
} from '../../modules/BuiltinUniversalModules';
import type {
  UniversalModuleHostMutationResult,
  UniversalModuleRuntimeStats,
} from '../../modules/UniversalModuleHost';
import type {
  SessionUniversalModulesInspectionReport,
  UniversalModuleCompatibilityDecision,
  UniversalModuleCompatibilityStatus,
  UniversalModuleDefinition,
  UniversalModuleInstanceStatus,
  UniversalModuleParameterSchema,
  UniversalModuleRuntimeInstance,
} from '../../modules/UniversalModuleTypes';
import { LinearFader } from '../controls/LinearFader';
import { RotaryKnob } from '../controls/RotaryKnob';

export interface UniversalModulesManagerDialogProps {
  open: boolean;
  hostMachineId: MachineId;
  hardwareConfig: PortastudioHardwareConfig;
  catalog: readonly UniversalModuleDefinition[];
  instances: readonly UniversalModuleRuntimeInstance[];
  inspection: SessionUniversalModulesInspectionReport;
  runtimeStats: UniversalModuleRuntimeStats;
  evaluateCompatibility: (moduleId: string) => UniversalModuleCompatibilityDecision;
  onClose: () => void;
  onCreateInstance: (
    moduleId: string,
    options?: { readonly label?: string }
  ) => UniversalModuleHostMutationResult;
  onSetModuleEnabled: (
    moduleIdOrInstanceId: string,
    enabled: boolean,
    options?: { readonly cascadeDependents?: boolean }
  ) => UniversalModuleHostMutationResult;
  onRemoveInstance: (
    instanceId: string,
    options?: { readonly cascadeDependents?: boolean }
  ) => UniversalModuleHostMutationResult;
  onUpdateParameters: (
    instanceId: string,
    paramsPatch: Readonly<Record<string, number>>,
    options?: { readonly bypassed?: boolean; readonly label?: string }
  ) => UniversalModuleHostMutationResult;
  onOpenMidiSurface?: () => void;
  onOpenDiagnostics?: () => void;
  onOpenCompatLab?: () => void;
  onOpenAutomation?: () => void;
}

const CATEGORY_LABELS: Record<UniversalModuleDefinition['category'], string> = {
  'control-surface': 'Superficie de Control',
  'tape-lab': 'Laboratorio Cabeza/Cinta',
  'diagnostic-calibration': 'Diagnóstico y Calibración',
  'transport-utility': 'Utilidad de Transporte',
};

function getCompatBadge(
  status: UniversalModuleCompatibilityStatus,
  available: boolean
): { label: string; bg: string; fg: string; border: string } {
  if (!available) {
    return {
      label: 'No disponible',
      bg: 'rgba(217, 56, 41, 0.16)',
      fg: '#ff9d92',
      border: 'var(--case-danger)',
    };
  }
  if (status === 'incompatible') {
    return {
      label: 'Incompatible',
      bg: 'rgba(217, 56, 41, 0.16)',
      fg: '#ff9d92',
      border: 'var(--case-danger)',
    };
  }
  if (status === 'compatible-with-constraints') {
    return {
      label: 'Compatible · Restricciones',
      bg: 'rgba(232, 162, 38, 0.16)',
      fg: '#f7c96a',
      border: 'var(--case-accent)',
    };
  }
  return {
    label: 'Compatible',
    bg: 'rgba(69, 197, 141, 0.16)',
    fg: '#7ce4b5',
    border: 'var(--case-ok)',
  };
}

function getInstanceStatusBadge(status: UniversalModuleInstanceStatus): {
  label: string;
  bg: string;
  fg: string;
  border: string;
} {
  switch (status) {
    case 'active':
      return {
        label: 'Activo',
        bg: 'rgba(69, 197, 141, 0.16)',
        fg: '#7ce4b5',
        border: 'var(--case-ok)',
      };
    case 'inactive':
      return {
        label: 'Inactivo',
        bg: 'var(--case-panel)',
        fg: 'var(--case-ink-muted)',
        border: 'var(--case-border-muted)',
      };
    case 'unavailable-preserved':
      return {
        label: 'No disponible · Preservado',
        bg: 'rgba(232, 162, 38, 0.16)',
        fg: '#f7c96a',
        border: 'var(--case-accent)',
      };
    case 'incompatible-blocked':
      return {
        label: 'Bloqueado por ROM/Conflicto',
        bg: 'rgba(217, 56, 41, 0.16)',
        fg: '#ff9d92',
        border: 'var(--case-danger)',
      };
  }
}

function formatParamValue(schema: UniversalModuleParameterSchema, value: number): string {
  if (schema.valueLabels && schema.valueLabels.length > 0) {
    const idx = Math.max(0, Math.min(schema.valueLabels.length - 1, Math.round(value)));
    return schema.valueLabels[idx] ?? String(value);
  }
  if (schema.type === 'boolean') {
    return value >= 0.5 ? 'ON' : 'OFF';
  }
  const rounded =
    typeof schema.step === 'number' && schema.step < 1
      ? Number(value.toFixed(2))
      : Math.round(value * 100) / 100;
  return schema.unit ? `${rounded} ${schema.unit}` : String(rounded);
}

export const UniversalModulesManagerDialog: React.FC<UniversalModulesManagerDialogProps> = ({
  open,
  hostMachineId,
  hardwareConfig,
  catalog,
  instances,
  inspection,
  runtimeStats,
  evaluateCompatibility,
  onClose,
  onCreateInstance,
  onSetModuleEnabled,
  onRemoveInstance,
  onUpdateParameters,
  onOpenMidiSurface,
  onOpenDiagnostics,
  onOpenCompatLab,
  onOpenAutomation,
}) => {
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'warn' | 'err'; text: string } | null>(
    null
  );

  const definitionById = useMemo(() => {
    const map = new Map<string, UniversalModuleDefinition>();
    for (const def of catalog) {
      map.set(def.moduleId, def);
    }
    return map;
  }, [catalog]);

  if (!open) return null;

  const signalArch =
    hardwareConfig.signalArchitecture ?? hardwareConfig.capabilities?.signalArchitecture;
  const auxSendsCount = signalArch?.auxSends ?? hardwareConfig.controls.auxSendCount ?? 0;
  const isInternalClosedAux =
    auxSendsCount > 0 && signalArch?.auxRoutingAvailability === 'internal-closed';

  const handleEnableOrCreate = (def: UniversalModuleDefinition) => {
    const existingForMod = instances.filter((i) => i.moduleId === def.moduleId);
    let res: UniversalModuleHostMutationResult;
    if (def.multiInstance.policy === 'singleton' && existingForMod.length === 1) {
      res = onSetModuleEnabled(existingForMod[0].instanceId, true);
    } else {
      const nextNum = existingForMod.length + 1;
      res = onCreateInstance(def.moduleId, {
        ...(def.multiInstance.policy === 'multi' ? { label: `${def.shortName} #${nextNum}` } : {}),
      });
    }
    if (!res.ok) {
      setFeedback({
        kind: 'err',
        text: res.error ?? `No se pudo activar "${def.shortName}".`,
      });
      return;
    }
    const warn = res.decision?.warnings?.[0];
    setFeedback({
      kind: warn ? 'warn' : 'ok',
      text: warn
        ? `${def.shortName} activado con restricciones: ${warn}`
        : `${def.shortName} activado sobre ${hardwareConfig.identity.shortName}.`,
    });
  };

  const handleToggleInstance = (inst: UniversalModuleRuntimeInstance) => {
    const nextEnabled = !inst.enabled;
    const res = onSetModuleEnabled(inst.instanceId, nextEnabled, { cascadeDependents: true });
    if (!res.ok) {
      setFeedback({
        kind: 'err',
        text: res.error ?? `No se pudo cambiar el estado de "${inst.instanceId}".`,
      });
      return;
    }
    setFeedback({
      kind: 'ok',
      text: nextEnabled
        ? `Instancia "${inst.label ?? inst.instanceId}" habilitada (runtime cargado bajo demanda).`
        : `Instancia "${inst.label ?? inst.instanceId}" deshabilitada y runtime liberado (0 B).`,
    });
  };

  const handleRemove = (inst: UniversalModuleRuntimeInstance) => {
    const res = onRemoveInstance(inst.instanceId, { cascadeDependents: true });
    if (!res.ok) {
      setFeedback({
        kind: 'err',
        text: res.error ?? `No se pudo eliminar "${inst.instanceId}".`,
      });
      return;
    }
    setFeedback({
      kind: 'ok',
      text: `Instancia "${inst.label ?? inst.instanceId}" retirada de la sesión y recursos liberados.`,
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="stage6-universal-modules-title"
      data-testid="stage6-universal-modules-dialog"
      style={{ backgroundColor: 'var(--case-modal-backdrop)' }}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4"
    >
      <div
        style={{ color: 'var(--case-ink)' }}
        className="case-chassis w-full max-w-6xl max-h-[92vh] overflow-y-auto p-4 sm:p-5 flex flex-col gap-3"
      >
        {/* Cabecera */}
        <div
          style={{ borderColor: 'var(--case-border-muted)' }}
          className="flex flex-wrap items-start justify-between gap-2 pb-2.5 border-b"
        >
          <div className="flex flex-col gap-0.5 min-w-0">
            <h2
              id="stage6-universal-modules-title"
              className="text-base font-display font-bold tracking-wide"
            >
              Módulos Universales · {hardwareConfig.identity.displayName}
            </h2>
            <p
              style={{ color: 'var(--case-ink-muted)' }}
              className="text-[11px] font-mono tabular-nums"
            >
              ROM anfitriona: <strong style={{ color: 'var(--case-ink)' }}>{hostMachineId}</strong> ·{' '}
              {hardwareConfig.controls.channelCount} CH / {hardwareConfig.controls.trackCount} pistas ·{' '}
              {isInternalClosedAux
                ? `${auxSendsCount} Aux interno cerrado`
                : `${auxSendsCount} Aux Send`}{' '}
              ·{' '}
              <span style={{ color: 'var(--case-accent)' }}>
                Desacoplado de ROMs, Núcleo DSP, PRE/EQ (Etapa 5) y Efectos (Etapa 4)
              </span>
            </p>
          </div>
          <button
            type="button"
            data-testid="stage6-close-btn"
            onClick={onClose}
            className="case-drawn-btn-accent px-2.5 py-1 text-[11px] font-mono font-bold cursor-pointer shrink-0"
          >
            Cerrar
          </button>
        </div>

        {/* Telemetría de recursos lazy y estado de sesión */}
        <div
          data-testid="stage6-runtime-stats-bar"
          className="case-well px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums"
        >
          <div className="flex flex-wrap items-center gap-3">
            <span>
              En sesión: <strong>{runtimeStats.totalSessionRecords}</strong>
            </span>
            <span>
              Activos: <strong style={{ color: '#7ce4b5' }}>{runtimeStats.activeCount}</strong>
            </span>
            <span>
              Runtimes cargados (lazy): <strong>{runtimeStats.loadedRuntimeCount}</strong>
            </span>
            <span>
              Buffers asignados: <strong>{runtimeStats.totalAllocatedBufferBytes} B</strong>
            </span>
            {inspection.hasUnavailableModules && (
              <span style={{ color: '#f7c96a' }}>
                No disponibles preservados: <strong>{inspection.unavailableCount}</strong>
              </span>
            )}
          </div>
          <span style={{ color: 'var(--case-ink-muted)' }} className="text-[10px]">
            Cero costo DSP/memoria en módulos desactivados o incompatibles
          </span>
        </div>

        {/* Banner de feedback */}
        {feedback && (
          <div
            role="status"
            data-testid="stage6-feedback-banner"
            style={{
              backgroundColor:
                feedback.kind === 'err'
                  ? 'rgba(217, 56, 41, 0.16)'
                  : feedback.kind === 'warn'
                  ? 'rgba(232, 162, 38, 0.16)'
                  : 'rgba(69, 197, 141, 0.14)',
              borderColor:
                feedback.kind === 'err'
                  ? 'var(--case-danger)'
                  : feedback.kind === 'warn'
                  ? 'var(--case-accent)'
                  : 'var(--case-ok)',
              color: 'var(--case-ink)',
            }}
            className="px-3 py-1.5 border rounded-[3px] text-[11px] font-mono"
          >
            {feedback.text}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {/* Columna izquierda: Catálogo de Módulos Universales */}
          <div
            data-testid="stage6-catalog-panel"
            style={{
              backgroundColor: 'var(--case-panel-2)',
              borderColor: 'var(--case-border-muted)',
            }}
            className="border rounded-[3px] p-3 flex flex-col gap-2"
          >
            <div className="flex items-center justify-between border-b border-black/25 pb-1.5">
              <h3 className="text-xs font-display font-bold uppercase tracking-wider">
                Catálogo Registrado ({catalog.length})
              </h3>
              <span style={{ color: 'var(--case-ink-muted)' }} className="text-[10px] font-mono">
                Compatibilidad explícita por ROM
              </span>
            </div>

            <div className="flex flex-col gap-2 max-h-[56vh] overflow-y-auto pr-0.5">
              {catalog.map((def) => {
                const decision = evaluateCompatibility(def.moduleId);
                const badge = getCompatBadge(decision.status, decision.available);
                const existingCount = instances.filter((i) => i.moduleId === def.moduleId).length;
                const singletonInst =
                  def.multiInstance.policy === 'singleton'
                    ? instances.find((i) => i.moduleId === def.moduleId)
                    : undefined;
                const canAddOrEnable =
                  decision.compatible &&
                  (def.multiInstance.policy === 'multi'
                    ? existingCount < def.multiInstance.maxInstances
                    : !singletonInst || !singletonInst.enabled);

                const actionLabel =
                  def.multiInstance.policy === 'multi'
                    ? existingCount >= def.multiInstance.maxInstances
                      ? `Máx. (${def.multiInstance.maxInstances})`
                      : `Añadir (#${existingCount + 1})`
                    : singletonInst?.enabled
                    ? 'Activo'
                    : singletonInst
                    ? 'Habilitar'
                    : 'Instalar y activar';

                return (
                  <div
                    key={def.moduleId}
                    data-testid={`stage6-module-card-${def.moduleId}`}
                    style={{
                      backgroundColor: 'var(--case-panel)',
                      borderColor: decision.compatible
                        ? 'var(--case-border-muted)'
                        : 'rgba(217, 56, 41, 0.45)',
                    }}
                    className="border rounded-[2px] p-2.5 flex flex-col gap-1.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[12px] font-mono font-bold">{def.name}</span>
                          <span
                            style={{ color: 'var(--case-ink-muted)' }}
                            className="text-[10px] font-mono"
                          >
                            v{def.version}
                          </span>
                        </div>
                        <div
                          style={{ color: 'var(--case-ink-muted)' }}
                          className="text-[10px] font-mono"
                        >
                          {CATEGORY_LABELS[def.category]} ·{' '}
                          {def.multiInstance.policy === 'singleton'
                            ? 'Instancia única'
                            : `Multi (máx. ${def.multiInstance.maxInstances})`}{' '}
                          · {def.requirements.requiresDsp ? 'DSP integrado' : 'Sin DSP (0 B)'}
                          {def.automatable ? ' · Automatizable Etapa 3' : ''}
                        </div>
                      </div>
                      <span
                        data-testid={`stage6-compat-badge-${def.moduleId}`}
                        style={{
                          backgroundColor: badge.bg,
                          color: badge.fg,
                          borderColor: badge.border,
                        }}
                        className="px-1.5 py-0.5 border rounded-[2px] text-[10px] font-mono font-bold whitespace-nowrap shrink-0"
                      >
                        {badge.label}
                      </span>
                    </div>

                    <p
                      style={{ color: 'var(--case-ink-muted)' }}
                      className="text-[10.5px] leading-snug"
                    >
                      {def.description}
                    </p>

                    <div
                      style={{ color: 'var(--case-ink-muted)' }}
                      className="text-[9.5px] font-mono flex flex-wrap gap-x-3 gap-y-0.5"
                    >
                      <span>ID: {def.moduleId}</span>
                      <span>Infraestructura: {def.sharedInfrastructureUsed.join(', ')}</span>
                    </div>

                    {decision.reasons.map((r, i) => (
                      <div
                        key={i}
                        className="text-[10px] font-mono text-[#ff9d92] bg-black/20 px-2 py-1 rounded-[2px]"
                      >
                        {r}
                      </div>
                    ))}
                    {decision.warnings.map((w, i) => (
                      <div
                        key={i}
                        className="text-[10px] font-mono text-[#f7c96a] bg-black/20 px-2 py-1 rounded-[2px]"
                      >
                        {w}
                      </div>
                    ))}

                    <div className="flex items-center justify-end gap-1.5 pt-1">
                      {def.moduleId === UNIVERSAL_MODULE_MIDI_CONTROL_BRIDGE &&
                        onOpenMidiSurface && (
                          <button
                            type="button"
                            onClick={onOpenMidiSurface}
                            className="case-drawn-btn px-2 py-0.5 text-[10px] font-mono cursor-pointer"
                          >
                            Panel MIDI
                          </button>
                        )}
                      {def.moduleId === UNIVERSAL_MODULE_LOOPBACK_CALIBRATOR &&
                        onOpenDiagnostics && (
                          <button
                            type="button"
                            onClick={onOpenDiagnostics}
                            className="case-drawn-btn px-2 py-0.5 text-[10px] font-mono cursor-pointer"
                          >
                            Diagnóstico RTL
                          </button>
                        )}
                      {def.moduleId === UNIVERSAL_MODULE_COMPATIBILITY_LAB && onOpenCompatLab && (
                        <button
                          type="button"
                          onClick={onOpenCompatLab}
                          className="case-drawn-btn px-2 py-0.5 text-[10px] font-mono cursor-pointer"
                        >
                          Lab Cassettes
                        </button>
                      )}
                      <button
                        type="button"
                        data-testid={`stage6-enable-${def.moduleId}`}
                        disabled={!canAddOrEnable}
                        onClick={() => handleEnableOrCreate(def)}
                        className="case-drawn-btn-accent px-2.5 py-0.5 text-[10px] font-mono font-bold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                      >
                        {actionLabel}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Columna derecha: Instancias activas / persistidas en la sesión */}
          <div
            data-testid="stage6-instances-panel"
            style={{
              backgroundColor: 'var(--case-panel-2)',
              borderColor: 'var(--case-border-muted)',
            }}
            className="border rounded-[3px] p-3 flex flex-col gap-2"
          >
            <div className="flex items-center justify-between border-b border-black/25 pb-1.5">
              <h3 className="text-xs font-display font-bold uppercase tracking-wider">
                Instancias en Sesión ({instances.length})
              </h3>
              <span style={{ color: 'var(--case-ink-muted)' }} className="text-[10px] font-mono">
                Persistencia portable y ciclo lazy
              </span>
            </div>

            {instances.length === 0 ? (
              <div
                data-testid="stage6-empty-instances"
                style={{
                  backgroundColor: 'var(--case-panel)',
                  borderColor: 'var(--case-border-muted)',
                  color: 'var(--case-ink-muted)',
                }}
                className="border border-dashed rounded-[3px] p-4 text-[11px] font-mono text-center"
              >
                No hay módulos universales instanciados en esta sesión.
                <br />
                Runtimes cargados: 0 · Buffers asignados: 0 B.
              </div>
            ) : (
              <div className="flex flex-col gap-2.5 max-h-[56vh] overflow-y-auto pr-0.5">
                {instances.map((inst) => {
                  const def = definitionById.get(inst.moduleId);
                  const stBadge = getInstanceStatusBadge(inst.status);
                  const isMissing = inst.status === 'unavailable-preserved';

                  return (
                    <div
                      key={inst.instanceId}
                      data-testid={`stage6-instance-${inst.instanceId}`}
                      style={{
                        backgroundColor: 'var(--case-panel)',
                        borderColor:
                          inst.status === 'active'
                            ? 'var(--case-ok)'
                            : inst.status === 'incompatible-blocked'
                            ? 'var(--case-danger)'
                            : 'var(--case-border-muted)',
                      }}
                      className="border rounded-[2px] p-2.5 flex flex-col gap-2"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[12px] font-mono font-bold truncate">
                            {inst.label ?? def?.name ?? inst.moduleId}
                          </div>
                          <div
                            style={{ color: 'var(--case-ink-muted)' }}
                            className="text-[10px] font-mono tabular-nums"
                          >
                            Instancia: {inst.instanceId} ·{' '}
                            {inst.loadedRuntime ? 'Runtime activo (lazy)' : 'Runtime descargado'} ·{' '}
                            {inst.allocatedBufferBytes} B
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1 shrink-0">
                          <span
                            style={{
                              backgroundColor: stBadge.bg,
                              color: stBadge.fg,
                              borderColor: stBadge.border,
                            }}
                            className="px-1.5 py-0.5 border rounded-[2px] text-[9.5px] font-mono font-bold"
                          >
                            {stBadge.label}
                          </span>
                          {!isMissing && (
                            <>
                              <button
                                type="button"
                                data-testid={`stage6-toggle-${inst.instanceId}`}
                                onClick={() => handleToggleInstance(inst)}
                                className="case-drawn-btn px-2 py-0.5 text-[10px] font-mono font-bold cursor-pointer"
                              >
                                {inst.enabled ? 'Desactivar' : 'Habilitar'}
                              </button>
                              <button
                                type="button"
                                data-testid={`stage6-bypass-${inst.instanceId}`}
                                onClick={() =>
                                  onUpdateParameters(inst.instanceId, {}, { bypassed: !inst.bypassed })
                                }
                                style={
                                  inst.bypassed
                                    ? {
                                        backgroundColor: 'var(--case-accent)',
                                        color: 'var(--case-accent-ink)',
                                        borderColor: 'var(--case-border)',
                                      }
                                    : undefined
                                }
                                className={`${
                                  inst.bypassed ? 'border rounded-[2px]' : 'case-drawn-btn'
                                } px-2 py-0.5 text-[10px] font-mono font-bold cursor-pointer`}
                              >
                                {inst.bypassed ? 'Bypass ON' : 'Bypass'}
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            data-testid={`stage6-remove-${inst.instanceId}`}
                            onClick={() => handleRemove(inst)}
                            className="case-drawn-btn px-2 py-0.5 text-[10px] font-mono text-[#ff9d92] cursor-pointer"
                          >
                            Quitar
                          </button>
                        </div>
                      </div>

                      {isMissing && (
                        <div className="px-2 py-1 border border-[var(--case-accent)] bg-black/25 rounded-[2px] text-[10px] font-mono text-[#f7c96a]">
                          Módulo guardado en sesión no disponible actualmente ({inst.moduleId}). Sus
                          parámetros se preservan de forma no destructiva hasta volver a estar
                          disponible.
                        </div>
                      )}

                      {inst.compatibility.reasons.length > 0 && !isMissing && (
                        <div className="px-2 py-1 border border-[var(--case-danger)] bg-black/25 rounded-[2px] text-[10px] font-mono text-[#ff9d92]">
                          {inst.compatibility.reasons.join(' ')}
                        </div>
                      )}

                      {def && def.parameters.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-black/25">
                          {def.parameters.map((schema) => {
                            const currentVal = inst.params[schema.key] ?? schema.defaultValue;
                            const isMixOrLevel = /(mix|level|gain|trim|volume|output)/i.test(schema.key);
                            return (
                              <div key={schema.key} className="flex flex-col gap-1 min-w-0">
                                {schema.type === 'boolean' ? (
                                  <div className="flex items-center justify-between gap-2">
                                    <span
                                      style={{ color: 'var(--case-ink)' }}
                                      className="text-[10px] font-display font-bold uppercase truncate"
                                    >
                                      {schema.label}
                                    </span>
                                    <button
                                      type="button"
                                      role="switch"
                                      aria-checked={currentVal >= 0.5}
                                      aria-label={schema.label}
                                      data-testid={`stage6-param-${inst.instanceId}-${schema.key}`}
                                      onClick={() =>
                                        onUpdateParameters(inst.instanceId, {
                                          [schema.key]: currentVal >= 0.5 ? 0 : 1,
                                        })
                                      }
                                      style={
                                        currentVal >= 0.5
                                          ? {
                                              backgroundColor: 'var(--case-ok)',
                                              color: 'var(--case-ok-ink)',
                                              borderColor: 'var(--case-border)',
                                            }
                                          : undefined
                                      }
                                      className={`${
                                        currentVal >= 0.5 ? 'border rounded-[2px]' : 'case-drawn-btn'
                                      } px-2 py-0.5 text-[9px] font-mono font-bold cursor-pointer shrink-0`}
                                    >
                                      {currentVal >= 0.5 ? 'ON' : 'OFF'}
                                    </button>
                                  </div>
                                ) : schema.type === 'discrete' && schema.valueLabels ? (
                                  <div className="flex flex-col gap-1">
                                    <span
                                      style={{ color: 'var(--case-ink)' }}
                                      className="text-[10px] font-display font-bold uppercase truncate"
                                    >
                                      {schema.label}
                                    </span>
                                    <div
                                      role="group"
                                      aria-label={schema.label}
                                      className="flex flex-wrap gap-1"
                                    >
                                      {schema.valueLabels.map((lbl, idx) => {
                                        const selected =
                                          Math.max(
                                            0,
                                            Math.min(schema.valueLabels!.length - 1, Math.round(currentVal))
                                          ) === idx;
                                        return (
                                          <button
                                            key={idx}
                                            type="button"
                                            aria-pressed={selected}
                                            onClick={() =>
                                              onUpdateParameters(inst.instanceId, {
                                                [schema.key]: idx,
                                              })
                                            }
                                            style={
                                              selected
                                                ? {
                                                    backgroundColor: 'var(--case-accent)',
                                                    color: 'var(--case-accent-ink)',
                                                    borderColor: 'var(--case-accent)',
                                                  }
                                                : undefined
                                            }
                                            className={`${
                                              selected ? 'border rounded-[2px]' : 'case-drawn-btn'
                                            } px-1.5 py-0.5 text-[9px] font-mono font-bold cursor-pointer`}
                                          >
                                            {lbl}
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>
                                ) : isMixOrLevel ? (
                                  <LinearFader
                                    label={schema.label}
                                    ariaLabel={schema.label}
                                    dataTestId={`stage6-param-${inst.instanceId}-${schema.key}`}
                                    value={currentVal}
                                    min={schema.min}
                                    max={schema.max}
                                    step={schema.step}
                                    defaultValue={schema.defaultValue}
                                    compact
                                    orientation="horizontal"
                                    valueDisplayMode="header"
                                    formatValue={(v) => formatParamValue(schema, v)}
                                    onChange={(nextVal) =>
                                      onUpdateParameters(inst.instanceId, {
                                        [schema.key]: nextVal,
                                      })
                                    }
                                  />
                                ) : (
                                  <div className="flex items-center gap-2">
                                    <RotaryKnob
                                      label={schema.label}
                                      ariaLabel={schema.label}
                                      dataTestId={`stage6-param-${inst.instanceId}-${schema.key}`}
                                      value={currentVal}
                                      min={schema.min}
                                      max={schema.max}
                                      step={schema.step}
                                      defaultValue={schema.defaultValue}
                                      size="sm"
                                      valueDisplayMode="always"
                                      formatValue={(v) => formatParamValue(schema, v)}
                                      onChange={(nextVal) =>
                                        onUpdateParameters(inst.instanceId, {
                                          [schema.key]: nextVal,
                                        })
                                      }
                                    />
                                  </div>
                                )}

                                  {schema.automatable && (
                                    <div
                                      style={{ color: 'var(--case-ink-muted)' }}
                                      className="text-[9px] font-mono truncate"
                                    >
                                      Target Etapa 3: um:{inst.instanceId}:{schema.key}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                      )}

                      {inst.moduleId === UNIVERSAL_MODULE_CALIBRATION_OSCILLATOR &&
                        onOpenAutomation && (
                          <div className="flex justify-end pt-1">
                            <button
                              type="button"
                              onClick={onOpenAutomation}
                              className="case-drawn-btn px-2 py-0.5 text-[10px] font-mono cursor-pointer"
                            >
                              Automatizar en Etapa 3
                            </button>
                          </div>
                        )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
