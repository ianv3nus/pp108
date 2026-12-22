import { useMemo, useState } from 'react';
import { X, Disc3, ShieldAlert, CheckCircle2, AlertTriangle, HelpCircle, BookOpen } from 'lucide-react';
import {
  type CompactCassetteCompatibilityStatus,
  type CompactCassetteFormulationCategory,
  type CompactCassetteProfile,
  defaultCompactCassetteLibrary,
  getFormulationCategoryLabel,
  ROM_CASSETTE_HARDWARE_CONTEXTS,
} from '../../cassette/CompactCassetteLibrary';
import type { CassetteState } from '../../cassette/Cassette';
import { INITIAL_ROM_MACHINE_IDS, type InitialRomMachineId } from '../../machines/rom/RomTypes';
import type { MachineId } from '../../machines/Machine';

interface CompactCassetteLibraryModalProps {
  open: boolean;
  onClose: () => void;
  machineId: MachineId;
  activeCassette: CassetteState;
  onSelectProfile: (profileId: string) => { applied: boolean; reason?: string };
}

function compatibilityBadgeMeta(status: CompactCassetteCompatibilityStatus): {
  label: string;
  color: string;
  icon: typeof CheckCircle2;
} {
  switch (status) {
    case 'COMPATIBLE':
      return { label: 'COMPATIBLE', color: 'var(--case-ok)', icon: CheckCircle2 };
    case 'COMPATIBLE_WITH_LIMITATIONS':
      return { label: 'CON LIMITACIONES', color: 'var(--case-accent)', icon: AlertTriangle };
    case 'NOT_COMPATIBLE':
      return { label: 'INCOMPATIBLE', color: '#dc2626', icon: ShieldAlert };
    case 'PENDING_VERIFICATION':
    default:
      return { label: 'PENDIENTE', color: 'var(--case-ink-muted)', icon: HelpCircle };
  }
}

function recommendationKindLabel(kind: string): string {
  switch (kind) {
    case 'manual-model':
      return 'Recomendación directa del manual original';
    case 'manual-generic-formulation':
      return 'Formulación genérica del manual original';
    case 'period-documentation':
      return 'Documentación técnica de época';
    case 'pending-manual-evidence':
    default:
      return 'Evidencia de manual pendiente (aproximación)';
  }
}

export function CompactCassetteLibraryModal({
  open,
  onClose,
  machineId,
  activeCassette,
  onSelectProfile,
}: CompactCassetteLibraryModalProps) {
  const [manufacturerFilter, setManufacturerFilter] = useState<string>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [scopeFilter, setScopeFilter] = useState<'ALL' | 'DEFAULT' | 'EXPANDED'>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [inspectedId, setInspectedId] = useState<string>(
    activeCassette.cassetteProfileId ?? activeCassette.formulationId
  );
  const [feedback, setFeedback] = useState<string | null>(null);

  const romContext =
    ROM_CASSETTE_HARDWARE_CONTEXTS[machineId as InitialRomMachineId] ??
    ROM_CASSETTE_HARDWARE_CONTEXTS['teac-144'];
  const romDefaultSelection = useMemo(
    () => defaultCompactCassetteLibrary.getDefaultSelectionForRom(machineId),
    [machineId]
  );
  const defaultProfiles = useMemo(
    () => defaultCompactCassetteLibrary.getDefaultProfilesForRom(machineId),
    [machineId]
  );
  const allProfiles = useMemo(() => defaultCompactCassetteLibrary.listAll(), []);
  const manufacturers = useMemo(() => defaultCompactCassetteLibrary.listManufacturers(), []);
  const categories = useMemo(() => defaultCompactCassetteLibrary.listCategories(), []);

  const defaultIdSet = useMemo(() => {
    const s = new Set<string>([romDefaultSelection.primaryRecommendedProfileId]);
    for (const id of romDefaultSelection.alternativeProfileIds) s.add(id);
    return s;
  }, [romDefaultSelection]);

  const filteredProfiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allProfiles.filter((p) => {
      if (manufacturerFilter !== 'ALL' && p.manufacturer !== manufacturerFilter) return false;
      if (categoryFilter !== 'ALL' && p.formulationCategory !== categoryFilter) return false;
      const isDefault = defaultIdSet.has(p.id);
      if (scopeFilter === 'DEFAULT' && !isDefault) return false;
      if (scopeFilter === 'EXPANDED' && isDefault) return false;
      const evalRes = defaultCompactCassetteLibrary.evaluateCompatibility(p.id, machineId);
      if (statusFilter !== 'ALL' && evalRes.status !== statusFilter) return false;
      if (q) {
        const hay = `${p.manufacturer} ${p.commercialModel} ${p.displayName} ${p.formulationLabel} ${p.generation}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allProfiles, defaultIdSet, machineId, manufacturerFilter, categoryFilter, statusFilter, scopeFilter, searchQuery]);

  const inspectedProfile: CompactCassetteProfile | undefined = useMemo(
    () =>
      defaultCompactCassetteLibrary.getById(inspectedId) ??
      defaultProfiles[0] ??
      allProfiles[0],
    [inspectedId, defaultProfiles, allProfiles]
  );

  if (!open) return null;

  const activeProfileId = activeCassette.cassetteProfileId ?? activeCassette.formulationId;
  const missingSnap = activeCassette.missingCassetteProfileSnapshot;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/65"
      role="dialog"
      aria-modal="true"
      aria-label="Biblioteca Compact Cassette"
      data-testid="compact-cassette-library-modal"
    >
      <div
        className="case-panel w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden"
        style={{ borderColor: 'var(--case-border)' }}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between gap-3 px-4 py-2.5 border-b"
          style={{ borderColor: 'var(--case-border-muted)' }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Disc3 className="w-4 h-4 shrink-0" style={{ color: 'var(--case-accent)' }} />
            <div className="min-w-0">
              <div className="text-xs font-display font-bold tracking-wider uppercase truncate">
                Biblioteca Compact Cassette — C.A.S.E.
              </div>
              <div className="text-[10px] font-mono truncate" style={{ color: 'var(--case-ink-muted)' }}>
                ROM activa: {romContext.shortName} · Bias fijo Type II (70 µs) · {romContext.nominalSpeedIps} ips · {romContext.noiseReductionSummary}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar biblioteca de cassettes"
            className="case-drawn-btn p-1 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-3 space-y-3">
          {/* Missing Profile Non-Destructive Warning */}
          {missingSnap && (
            <div
              className="border rounded p-2 text-[10px] font-mono flex items-start gap-2"
              style={{ borderColor: '#d97706', color: 'var(--case-accent)' }}
              data-testid="missing-cassette-profile-warning"
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <div>
                <div className="font-bold">
                  Perfil Compact Cassette ausente preservado: {missingSnap.profileId}
                </div>
                <div style={{ color: 'var(--case-ink-muted)' }}>
                  {missingSnap.note} (formulación almacenada: {missingSnap.storedFormulationId}).
                </div>
              </div>
            </div>
          )}

          {/* Nivel A — Selección predeterminada de la ROM */}
          <section
            className="border rounded p-2.5 space-y-2"
            style={{ borderColor: 'var(--case-border-muted)' }}
            data-testid="rom-default-cassettes-section"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <BookOpen className="w-3.5 h-3.5" style={{ color: 'var(--case-ok)' }} />
                <span className="text-[11px] font-display font-bold tracking-wider uppercase">
                  Nivel A — Selección predeterminada de {romContext.shortName}
                </span>
              </div>
              <span
                className="text-[9.5px] font-mono px-1.5 py-0.5 border rounded-[2px]"
                style={{ borderColor: 'var(--case-border-muted)', color: 'var(--case-ink-muted)' }}
              >
                {recommendationKindLabel(romDefaultSelection.manualRecommendationKind)}
              </span>
            </div>

            <div className="text-[10px] font-mono" style={{ color: 'var(--case-ink-muted)' }}>
              {romDefaultSelection.primaryRecommendationSummary} · {romDefaultSelection.lengthGuidance}
            </div>
            {romDefaultSelection.pendingEvidenceNote && (
              <div className="text-[9.5px] font-mono" style={{ color: 'var(--case-accent)' }}>
                Nota documental: {romDefaultSelection.pendingEvidenceNote}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              {defaultProfiles.map((prof) => {
                const ev = defaultCompactCassetteLibrary.evaluateCompatibility(prof.id, machineId);
                const badge = compatibilityBadgeMeta(ev.status);
                const isActive = activeProfileId === prof.id;
                return (
                  <div
                    key={prof.id}
                    onClick={() => setInspectedId(prof.id)}
                    className="border rounded p-2 cursor-pointer space-y-1"
                    style={{
                      borderColor: isActive
                        ? 'var(--case-accent)'
                        : inspectedId === prof.id
                        ? 'var(--case-ok)'
                        : 'var(--case-border-muted)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[10.5px] font-mono font-bold truncate">
                        {prof.shortName}
                      </span>
                      <span
                        className="text-[8px] font-mono px-1 border rounded-[2px] whitespace-nowrap"
                        style={{ color: ev.isPrimaryRecommended ? 'var(--case-ok)' : 'var(--case-ink-muted)', borderColor: 'var(--case-border-muted)' }}
                      >
                        {ev.isPrimaryRecommended ? 'PRINCIPAL' : 'ALTERNATIVA'}
                      </span>
                    </div>
                    <div className="text-[9px] font-mono truncate" style={{ color: 'var(--case-ink-muted)' }}>
                      {prof.manufacturer} · {prof.tapeEqMicroseconds ?? '—'} µs · {prof.verificationStatus}
                    </div>
                    <div className="flex items-center justify-between gap-1 pt-0.5">
                      <span className="text-[8.5px] font-mono font-bold" style={{ color: badge.color }}>
                        {badge.label}
                      </span>
                      <button
                        type="button"
                        disabled={!ev.isSelectable || Boolean(activeCassette.isPermanentReference)}
                        onClick={(e) => {
                          e.stopPropagation();
                          const res = onSelectProfile(prof.id);
                          setFeedback(
                            res.applied
                              ? `Cinta seleccionada: ${prof.displayName}`
                              : res.reason ?? 'No fue posible seleccionar este perfil.'
                          );
                        }}
                        className="case-drawn-btn px-1.5 py-0.5 text-[8.5px] font-mono cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {isActive ? 'ACTIVA' : 'CARGAR'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Nivel B — Biblioteca ampliada de C.A.S.E. completo */}
          <section
            className="border rounded p-2.5 space-y-2.5"
            style={{ borderColor: 'var(--case-border-muted)' }}
            data-testid="case-expanded-cassette-library-section"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-display font-bold tracking-wider uppercase">
                Nivel B — Biblioteca ampliada de C.A.S.E. completo ({allProfiles.length} perfiles Compact Cassette)
              </span>
              <span className="text-[9.5px] font-mono" style={{ color: 'var(--case-ink-muted)' }}>
                Incluye las selecciones predeterminadas + modelos adicionales compatibles, pendientes e incompatibles documentados
              </span>
            </div>

            {/* Filters */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar modelo / fabricante..."
                aria-label="Buscar cassette"
                className="case-input px-2 py-1 text-[10px] font-mono"
              />
              <select
                value={manufacturerFilter}
                onChange={(e) => setManufacturerFilter(e.target.value)}
                aria-label="Filtrar por fabricante"
                className="case-select px-2 py-1 text-[10px] font-mono"
              >
                <option value="ALL">Fabricante: Todos</option>
                {manufacturers.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                aria-label="Filtrar por formulación"
                className="case-select px-2 py-1 text-[10px] font-mono"
              >
                <option value="ALL">Formulación: Todas</option>
                {categories.map((c: CompactCassetteFormulationCategory) => (
                  <option key={c} value={c}>
                    {getFormulationCategoryLabel(c)}
                  </option>
                ))}
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                aria-label="Filtrar por compatibilidad"
                className="case-select px-2 py-1 text-[10px] font-mono"
              >
                <option value="ALL">Estado: Todos</option>
                <option value="COMPATIBLE">Compatibles</option>
                <option value="COMPATIBLE_WITH_LIMITATIONS">Con limitaciones</option>
                <option value="PENDING_VERIFICATION">Pendientes</option>
                <option value="NOT_COMPATIBLE">Incompatibles (bloqueados)</option>
              </select>
              <select
                value={scopeFilter}
                onChange={(e) => setScopeFilter(e.target.value as 'ALL' | 'DEFAULT' | 'EXPANDED')}
                aria-label="Filtrar por origen"
                className="case-select px-2 py-1 text-[10px] font-mono"
              >
                <option value="ALL">Nivel: Todos</option>
                <option value="DEFAULT">Solo predeterminados ROM</option>
                <option value="EXPANDED">Solo biblioteca adicional</option>
              </select>
            </div>

            {feedback && (
              <div
                className="text-[10px] font-mono px-2 py-1 border rounded-[2px]"
                style={{ borderColor: 'var(--case-border-muted)', color: 'var(--case-ok)' }}
              >
                {feedback}
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-5 gap-3">
              {/* List */}
              <div className="lg:col-span-3 max-h-64 overflow-y-auto border rounded divide-y" style={{ borderColor: 'var(--case-border-muted)' }}>
                {filteredProfiles.map((prof) => {
                  const ev = defaultCompactCassetteLibrary.evaluateCompatibility(prof.id, machineId);
                  const badge = compatibilityBadgeMeta(ev.status);
                  const BadgeIcon = badge.icon;
                  const isActive = activeProfileId === prof.id;
                  const isDefault = defaultIdSet.has(prof.id);
                  return (
                    <div
                      key={prof.id}
                      onClick={() => setInspectedId(prof.id)}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 cursor-pointer"
                      style={{
                        background:
                          inspectedProfile?.id === prof.id
                            ? 'rgba(255,255,255,0.04)'
                            : 'transparent',
                      }}
                      data-testid={`cassette-lib-row-${prof.id}`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="inline-block w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: prof.labelAccent }}
                          />
                          <span className="text-[10.5px] font-mono font-bold truncate">
                            {prof.manufacturer} {prof.commercialModel}
                          </span>
                          <span
                            className="text-[8px] font-mono px-1 border rounded-[2px] whitespace-nowrap"
                            style={{ borderColor: 'var(--case-border-muted)', color: 'var(--case-ink-muted)' }}
                          >
                            {isDefault ? 'ROM DEF' : 'GLOBAL'}
                          </span>
                        </div>
                        <div className="text-[9px] font-mono truncate" style={{ color: 'var(--case-ink-muted)' }}>
                          {prof.formulationCategory.toUpperCase()} · {prof.tapeEqMicroseconds ?? '—'} µs · {prof.generation}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="flex items-center gap-1 text-[8.5px] font-mono font-bold whitespace-nowrap" style={{ color: badge.color }}>
                          <BadgeIcon className="w-3 h-3" />
                          {badge.label}
                        </span>
                        <button
                          type="button"
                          disabled={!ev.isSelectable || Boolean(activeCassette.isPermanentReference)}
                          onClick={(e) => {
                            e.stopPropagation();
                            const res = onSelectProfile(prof.id);
                            setFeedback(
                              res.applied
                                ? `Cinta seleccionada: ${prof.displayName}`
                                : res.reason ?? 'Perfil no seleccionable para esta ROM.'
                            );
                          }}
                          className="case-drawn-btn px-1.5 py-0.5 text-[8.5px] font-mono cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          {isActive ? 'ACTIVA' : ev.isSelectable ? 'USAR' : 'BLOQ.'}
                        </button>
                      </div>
                    </div>
                  );
                })}
                {filteredProfiles.length === 0 && (
                  <div className="p-3 text-[10px] font-mono text-center" style={{ color: 'var(--case-ink-muted)' }}>
                    Ningún perfil coincide con los filtros actuales.
                  </div>
                )}
              </div>

              {/* Inspector */}
              {inspectedProfile && (() => {
                const ev = defaultCompactCassetteLibrary.evaluateCompatibility(inspectedProfile.id, machineId);
                const badge = compatibilityBadgeMeta(ev.status);
                return (
                  <div
                    className="lg:col-span-2 border rounded p-2.5 space-y-2 text-[9.5px] font-mono"
                    style={{ borderColor: 'var(--case-border-muted)' }}
                  >
                    <div>
                      <div className="text-[11px] font-bold">{inspectedProfile.displayName}</div>
                      <div style={{ color: 'var(--case-ink-muted)' }}>
                        ID: {inspectedProfile.id} · v{inspectedProfile.profileVersion} · {inspectedProfile.productionPeriod}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <span className="px-1.5 py-0.5 border rounded-[2px]" style={{ borderColor: 'var(--case-border-muted)', color: badge.color }}>
                        {badge.label}
                      </span>
                      <span className="px-1.5 py-0.5 border rounded-[2px]" style={{ borderColor: 'var(--case-border-muted)', color: 'var(--case-ink-muted)' }}>
                        Verificación: {inspectedProfile.verificationStatus}
                      </span>
                      <span className="px-1.5 py-0.5 border rounded-[2px]" style={{ borderColor: 'var(--case-border-muted)', color: 'var(--case-ink-muted)' }}>
                        DSP base: {inspectedProfile.dspProfileId}
                      </span>
                    </div>
                    <div style={{ color: 'var(--case-ink-muted)' }}>
                      <div>Formulación: {inspectedProfile.formulationLabel}</div>
                      <div>
                        Sensibilidad: {inspectedProfile.magneticSpecs.sensitivityDb.value ?? 'PENDING'} dB · MOL 315 Hz: {inspectedProfile.magneticSpecs.mol315HzDb.value ?? 'PENDING'} dB · SOL 10 kHz: {inspectedProfile.magneticSpecs.sol10kHzDb.value ?? 'PENDING'} dB
                      </div>
                      <div>
                        Coercitividad: {inspectedProfile.magneticSpecs.coercivityOersted.value ?? 'PENDING'} Oe · Longitudes: {inspectedProfile.physicalSpecs.recommendedLengths.join(', ')} (evitar: {inspectedProfile.physicalSpecs.avoidedLengths.join(', ')})
                      </div>
                    </div>
                    {ev.limitations.length > 0 && (
                      <div style={{ color: 'var(--case-accent)' }}>
                        <div className="font-bold">Limitaciones en {romContext.shortName}:</div>
                        <ul className="list-disc pl-4 space-y-0.5">
                          {ev.limitations.map((l, i) => (
                            <li key={i}>{l}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {ev.reasons.length > 0 && (
                      <div style={{ color: 'var(--case-ink-muted)' }}>
                        {ev.reasons.join(' ')}
                      </div>
                    )}
                    <div>
                      <div className="font-bold mb-1">Matriz de compatibilidad (8 ROMs):</div>
                      <div className="grid grid-cols-2 gap-1">
                        {INITIAL_ROM_MACHINE_IDS.map((mid) => {
                          const mEval = defaultCompactCassetteLibrary.evaluateCompatibility(inspectedProfile.id, mid);
                          const mBadge = compatibilityBadgeMeta(mEval.status);
                          return (
                            <div
                              key={mid}
                              className="flex items-center justify-between gap-1 px-1.5 py-0.5 border rounded-[2px]"
                              style={{ borderColor: mid === machineId ? 'var(--case-accent)' : 'var(--case-border-muted)' }}
                            >
                              <span className="truncate">{ROM_CASSETTE_HARDWARE_CONTEXTS[mid].shortName}</span>
                              <span style={{ color: mBadge.color }} className="text-[7.5px] font-bold whitespace-nowrap">
                                {mEval.status === 'COMPATIBLE'
                                  ? 'OK'
                                  : mEval.status === 'COMPATIBLE_WITH_LIMITATIONS'
                                  ? 'LIM'
                                  : mEval.status === 'NOT_COMPATIBLE'
                                  ? 'NO'
                                  : 'PEND'}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                    <div style={{ color: 'var(--case-ink-muted)' }} className="text-[8.5px]">
                      Fuentes: {inspectedProfile.sources.map((s) => s.title).join('; ')}.
                    </div>
                  </div>
                );
              })()}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
