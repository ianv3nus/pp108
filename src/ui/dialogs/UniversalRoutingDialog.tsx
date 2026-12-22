import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  getDefaultParamsForProcessor,
  getDefaultParamsForRoute,
  getProcessorDescriptor,
  getRegisteredUniversalCatalog,
  isProcessorCompatibleWithFormat,
  UniversalProcessorType,
} from '../../dsp/effects/UniversalProcessorCatalog';
import { KernelTelemetrySnapshot } from '../../dsp/tape/TapeCoreKernel';
import type { EngineLiveTelemetry } from '../../engine/AudioEngine';
import { MachineCapabilityProfile, RecordingMode } from '../../machines/Machine';
import { ChannelMixerState } from '../../session/Session';
import {
  validateRoutingConnection,
  wouldCreateRoutingCycle,
} from '../../routing/RoutingGraphValidator';
import {
  buildRoutingNodesForMachine,
  canBusAssignToRecordTrack,
} from '../../routing/UniversalRoutingEngine';
import {
  BusCategory,
  ChannelConversionMode,
  cloneUniversalRoutingConfig,
  ProcessorRackSlotConfig,
  RoutingConnection,
  RoutingConnectionType,
  SendInsertTap,
  SignalChannelFormat,
  UniversalBusConfig,
  UniversalReturnChannelConfig,
  UniversalRoutingGraphConfig,
} from '../../routing/UniversalRoutingTypes';
import {
  formatPanDisplayText,
  formatPanEditValue,
  InlineNumericValue,
  parsePanInput,
  parsePercentToUnit,
} from '../controls/InlineNumericValue';
import { LinearFader } from '../controls/LinearFader';

interface UniversalRoutingDialogProps {
  open: boolean;
  routing: UniversalRoutingGraphConfig;
  machineProfile: MachineCapabilityProfile;
  telemetry?: KernelTelemetrySnapshot;
  subscribeLiveTelemetry?: (cb: (live: EngineLiveTelemetry) => void) => () => void;
  channels?: readonly ChannelMixerState[];
  recordingMode?: RecordingMode;
  onClose: () => void;
  onChangeRouting: (next: UniversalRoutingGraphConfig) => void;
  onUpdateSlotParams?: (
    slotId: string,
    params: Record<string, number>,
    bypassed?: boolean
  ) => void;
  onUpdateConnectionParams?: (
    connId: string,
    patch: {
      enabled?: boolean;
      gain?: number;
      pan?: number;
      preFader?: boolean;
      insertTap?: SendInsertTap;
      chainBypassed?: boolean;
    }
  ) => void;
  onUpdateReturnState?: (
    retId: string,
    patch: {
      volume?: number;
      pan?: number;
      mute?: boolean;
      solo?: boolean;
      chainBypassed?: boolean;
    }
  ) => void;
  onResetRouting: () => void;
  onAutomationTouch?: (target: string, touched: boolean) => void;
}

type RoutingTab = 'overview' | 'inserts' | 'catalog' | 'graph' | 'buses' | 'returns' | 'master';

const PROCESSOR_CATEGORY_LABELS: Record<string, string> = {
  all: 'Todos',
  utility: 'Utilidad',
};

const BUS_CATEGORY_LABELS: Record<BusCategory, string> = {
  machine: 'Machine Buses (Originales)',
  auxiliary: 'Auxiliary Buses',
  subgroup: 'Subgroup Buses',
  fx: 'FX Buses (Efectos Compartidos)',
};

const CONVERSION_LABELS: Record<ChannelConversionMode, string> = {
  auto: 'Automática (Mono/Estéreo)',
  'mono-to-stereo-pan': 'Mono → Estéreo (Pan)',
  'stereo-to-mono-sum': 'Estéreo → Mono (Suma L+R)',
  'left-only': 'Solo Canal L',
  'right-only': 'Solo Canal R',
};

let uiUniqueCounter = 1;
function nextUiId(prefix: string): string {
  uiUniqueCounter += 1;
  return `${prefix}-${Date.now()}-${uiUniqueCounter}`;
}

function levelToMeterPct(vuRatio: number): number {
  if (vuRatio <= 0.0005) return 0;
  // 0 VU (ratio = 1.0) maps to ~76% bar width, peak +3/+6 VU fills 100%
  const db = 20 * Math.log10(Math.max(0.0005, vuRatio));
  const norm = (db + 42) / 50; // -42 dB -> 0%, +8 dB -> 100%
  return Math.max(0, Math.min(100, norm * 100));
}

function formatVuDb(vuRatio: number): string {
  if (vuRatio <= 0.0005) return '-∞ dB';
  const db = 20 * Math.log10(vuRatio);
  return `${db >= 0 ? '+' : ''}${db.toFixed(1)} dB`;
}

const ROUTING_METER_THROTTLE_MS = 42;
const CATALOG_INITIAL_PAGE_SIZE = 12;

interface MasterTelemetryLevels {
  masterLevelL: number;
  masterLevelR: number;
  masterInputLevelL: number;
  masterInputLevelR: number;
}

function extractMasterTelemetryLevels(
  telemetry?: KernelTelemetrySnapshot
): MasterTelemetryLevels {
  return {
    masterLevelL: telemetry?.masterLevelL ?? 0,
    masterLevelR: telemetry?.masterLevelR ?? 0,
    masterInputLevelL: telemetry?.masterInputLevelL ?? 0,
    masterInputLevelR: telemetry?.masterInputLevelR ?? 0,
  };
}

function masterTelemetryEqual(a: MasterTelemetryLevels, b: MasterTelemetryLevels): boolean {
  return (
    Math.round(levelToMeterPct(a.masterLevelL) * 2) ===
      Math.round(levelToMeterPct(b.masterLevelL) * 2) &&
    Math.round(levelToMeterPct(a.masterLevelR) * 2) ===
      Math.round(levelToMeterPct(b.masterLevelR) * 2) &&
    Math.round(levelToMeterPct(a.masterInputLevelL) * 2) ===
      Math.round(levelToMeterPct(b.masterInputLevelL) * 2) &&
    Math.round(levelToMeterPct(a.masterInputLevelR) * 2) ===
      Math.round(levelToMeterPct(b.masterInputLevelR) * 2) &&
    (a.masterLevelL > 1.05) === (b.masterLevelL > 1.05) &&
    (a.masterLevelR > 1.05) === (b.masterLevelR > 1.05) &&
    (a.masterInputLevelL > 1.05) === (b.masterInputLevelL > 1.05) &&
    (a.masterInputLevelR > 1.05) === (b.masterInputLevelR > 1.05)
  );
}

function useThrottledMasterTelemetry(
  telemetry?: KernelTelemetrySnapshot,
  subscribeLiveTelemetry?: (cb: (live: EngineLiveTelemetry) => void) => () => void
): MasterTelemetryLevels {
  const [levels, setLevels] = useState<MasterTelemetryLevels>(() =>
    extractMasterTelemetryLevels(telemetry)
  );
  const lastCommitAtRef = useRef<number>(0);

  useEffect(() => {
    const next = extractMasterTelemetryLevels(telemetry);
    setLevels((prev) => (masterTelemetryEqual(prev, next) ? prev : next));
  }, [telemetry]);

  useEffect(() => {
    if (!subscribeLiveTelemetry) return;
    return subscribeLiveTelemetry((live) => {
      const next = extractMasterTelemetryLevels(live.telemetry);
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const isClip =
        next.masterLevelL > 1.05 ||
        next.masterLevelR > 1.05 ||
        next.masterInputLevelL > 1.05 ||
        next.masterInputLevelR > 1.05;
      if (!isClip && lastCommitAtRef.current !== 0 && now - lastCommitAtRef.current < ROUTING_METER_THROTTLE_MS) {
        return;
      }
      setLevels((prev) => {
        if (masterTelemetryEqual(prev, next)) return prev;
        lastCommitAtRef.current = now;
        return next;
      });
    });
  }, [subscribeLiveTelemetry]);

  return levels;
}

const RoutingOverviewMasterTelemetry: React.FC<{
  telemetry?: KernelTelemetrySnapshot;
  subscribeLiveTelemetry?: (cb: (live: EngineLiveTelemetry) => void) => () => void;
}> = React.memo(({ telemetry, subscribeLiveTelemetry }) => {
  const levels = useThrottledMasterTelemetry(telemetry, subscribeLiveTelemetry);
  return (
    <span style={{ color: 'var(--case-accent)' }} className="font-bold">
      Out: {formatVuDb(levels.masterLevelL)} / {formatVuDb(levels.masterLevelR)}
    </span>
  );
});
RoutingOverviewMasterTelemetry.displayName = 'RoutingOverviewMasterTelemetry';

const RoutingMasterTelemetryMeters: React.FC<{
  telemetry?: KernelTelemetrySnapshot;
  subscribeLiveTelemetry?: (cb: (live: EngineLiveTelemetry) => void) => () => void;
}> = React.memo(({ telemetry, subscribeLiveTelemetry }) => {
  const levels = useThrottledMasterTelemetry(telemetry, subscribeLiveTelemetry);
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <div className="case-well p-3 flex flex-col gap-2">
        <span
          style={{ color: 'var(--case-well-muted)' }}
          className="text-[11px] font-mono font-bold"
        >
          ENTRADA CADENA MASTER (PRE-INSERTS)
        </span>
        {[
          { ch: 'L', val: levels.masterInputLevelL },
          { ch: 'R', val: levels.masterInputLevelR },
        ].map((row) => (
          <div key={row.ch} className="flex items-center gap-2 text-[11px] font-mono">
            <span style={{ color: 'var(--case-well-muted)' }} className="w-4">
              {row.ch}
            </span>
            <div
              style={{
                backgroundColor: 'var(--case-panel-2)',
                borderColor: 'var(--case-border)',
              }}
              className="flex-1 h-2.5 rounded-[1px] overflow-hidden border"
            >
              <div
                className="h-full"
                style={{
                  width: `${levelToMeterPct(row.val)}%`,
                  backgroundColor: row.val > 1.05 ? 'var(--case-danger)' : 'var(--case-ok)',
                }}
              />
            </div>
            <span className="w-16 text-right tabular-nums">
              {formatVuDb(row.val)}
            </span>
          </div>
        ))}
      </div>

      <div className="case-well p-3 flex flex-col gap-2">
        <span
          style={{ color: 'var(--case-accent)' }}
          className="text-[11px] font-mono font-bold"
        >
          SALIDA MASTER L/R (POST-CADENA / MIXDOWN)
        </span>
        {[
          { ch: 'L', val: levels.masterLevelL },
          { ch: 'R', val: levels.masterLevelR },
        ].map((row) => (
          <div key={row.ch} className="flex items-center gap-2 text-[11px] font-mono">
            <span style={{ color: 'var(--case-well-muted)' }} className="w-4">
              {row.ch}
            </span>
            <div
              style={{
                backgroundColor: 'var(--case-panel-2)',
                borderColor: 'var(--case-border)',
              }}
              className="flex-1 h-2.5 rounded-[1px] overflow-hidden border"
            >
              <div
                className="h-full"
                style={{
                  width: `${levelToMeterPct(row.val)}%`,
                  backgroundColor: row.val > 1.05 ? 'var(--case-danger)' : 'var(--case-accent)',
                }}
              />
            </div>
            <span
              style={{ color: 'var(--case-accent)' }}
              className="w-16 text-right tabular-nums font-bold"
            >
              {formatVuDb(row.val)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
});
RoutingMasterTelemetryMeters.displayName = 'RoutingMasterTelemetryMeters';

export const UniversalRoutingDialog: React.FC<UniversalRoutingDialogProps> = ({
  open,
  routing,
  machineProfile,
  telemetry,
  subscribeLiveTelemetry,
  channels,
  recordingMode,
  onClose,
  onChangeRouting,
  onUpdateSlotParams,
  onUpdateConnectionParams,
  onUpdateReturnState,
  onResetRouting,
  onAutomationTouch,
}) => {
  const activeTouchTargetRef = useRef<string | null>(null);
  const onAutomationTouchRef = useRef(onAutomationTouch);
  onAutomationTouchRef.current = onAutomationTouch;

  const beginTouch = (target: string) => {
    if (activeTouchTargetRef.current && activeTouchTargetRef.current !== target) {
      onAutomationTouchRef.current?.(activeTouchTargetRef.current, false);
    }
    activeTouchTargetRef.current = target;
    onAutomationTouchRef.current?.(target, true);
  };

  const endTouch = () => {
    if (activeTouchTargetRef.current) {
      const target = activeTouchTargetRef.current;
      activeTouchTargetRef.current = null;
      onAutomationTouchRef.current?.(target, false);
    }
  };

  useEffect(() => {
    if (!open) endTouch();
    return () => endTouch();
  }, [open]);
  const [tab, setTab] = useState<RoutingTab>('overview');
  const [selectedPointId, setSelectedPointId] = useState<string>(
    machineProfile.insertionPoints[1]?.id ?? 'ch-1:post-preamp'
  );
  const [busAssignError, setBusAssignError] = useState<string | null>(null);
  const [graphError, setGraphError] = useState<string | null>(null);
  const [masterAddProcType, setMasterAddProcType] =
    useState<UniversalProcessorType>('bypass');
  const [insertAddProcType, setInsertAddProcType] =
    useState<UniversalProcessorType>('bypass');

  // Catalog browser state
  const [catalogCategory, setCatalogCategory] = useState<string>('all');
  const [catalogSearch, setCatalogSearch] = useState<string>('');
  const [catalogShowAll, setCatalogShowAll] = useState<boolean>(false);
  const [catalogTarget, setCatalogTarget] = useState<string>('point:master:master-bus');
  const [catalogNotice, setCatalogNotice] = useState<string | null>(null);

  // New connection builder state
  const [newConnType, setNewConnType] = useState<RoutingConnectionType>('send');
  const [newSrcId, setNewSrcId] = useState<string>('ch-1');
  const [newDstId, setNewDstId] = useState<string>('fx-bus-1');
  const [newFmt, setNewFmt] = useState<SignalChannelFormat>('stereo');
  const [newConv, setNewConv] = useState<ChannelConversionMode>('mono-to-stereo-pan');
  const [newPreFader, setNewPreFader] = useState<boolean>(false);
  const [newInsertTap, setNewInsertTap] = useState<SendInsertTap>('post-fx2');

  // New bus builder state
  const [newBusCat, setNewBusCat] = useState<Exclude<BusCategory, 'machine'>>('subgroup');
  const [newBusFmt, setNewBusFmt] = useState<SignalChannelFormat>('stereo');
  const [newBusLabel, setNewBusLabel] = useState<string>('Subgrupo Vocal/Coros');

  const catalog = useMemo(() => getRegisteredUniversalCatalog(), []);
  const monoAllItems = useMemo(
    () => catalog.filter((p) => isProcessorCompatibleWithFormat(p, 'mono')),
    [catalog]
  );
  const stereoAllItems = useMemo(
    () => catalog.filter((p) => isProcessorCompatibleWithFormat(p, 'stereo')),
    [catalog]
  );
  const monoInsertItems = useMemo(
    () => monoAllItems.filter((p) => p.type !== 'bypass'),
    [monoAllItems]
  );
  const stereoInsertItems = useMemo(
    () => stereoAllItems.filter((p) => p.type !== 'bypass'),
    [stereoAllItems]
  );

  const allNodes = useMemo(
    () => buildRoutingNodesForMachine(machineProfile, routing),
    [machineProfile, routing]
  );

  const graphDestNodesWithCycle = useMemo(() => {
    if (tab !== 'graph') return [];
    return allNodes
      .filter(
        (n) =>
          n.kind === 'bus' ||
          n.kind === 'master' ||
          (newConnType === 'output' && n.kind === 'output')
      )
      .map((n) => ({
        node: n,
        isCyclic: wouldCreateRoutingCycle(routing, newSrcId, n.id),
      }));
  }, [tab, allNodes, routing, newSrcId, newConnType]);

  const returnValidDestBusesByRetId = useMemo(() => {
    const map = new Map<string, UniversalBusConfig[]>();
    if (tab !== 'returns') return map;
    for (let i = 0; i < routing.returns.length; i++) {
      const ret = routing.returns[i];
      map.set(
        ret.id,
        routing.buses.filter(
          (b) =>
            b.id !== ret.sourceBusId &&
            (b.category === 'subgroup' || b.category === 'auxiliary' || b.category === 'fx') &&
            !wouldCreateRoutingCycle(routing, ret.id, b.id)
        )
      );
    }
    return map;
  }, [tab, routing]);

  const catalogTargetFormat = useMemo<SignalChannelFormat>(() => {
    if (catalogTarget.startsWith('point:')) {
      const pid = catalogTarget.slice('point:'.length);
      return machineProfile.insertionPoints.find((p) => p.id === pid)?.channelFormat ?? 'mono';
    }
    if (catalogTarget.startsWith('bus:')) {
      const bid = catalogTarget.slice('bus:'.length);
      return routing.buses.find((b) => b.id === bid)?.channelFormat ?? 'stereo';
    }
    if (catalogTarget.startsWith('return:')) {
      const rid = catalogTarget.slice('return:'.length);
      return routing.returns.find((r) => r.id === rid)?.channelFormat ?? 'stereo';
    }
    return 'mono';
  }, [catalogTarget, machineProfile.insertionPoints, routing.buses, routing.returns]);

  const filteredCatalogCards = useMemo(() => {
    if (tab !== 'catalog') return [];
    const needle = catalogSearch.trim().toLowerCase();
    return catalog.filter((p) => {
      if (p.type === 'bypass') return false;
      if (!isProcessorCompatibleWithFormat(p, catalogTargetFormat)) return false;
      if (catalogCategory !== 'all' && p.category !== catalogCategory) return false;
      if (!needle) return true;
      return (
        p.name.toLowerCase().includes(needle) ||
        p.description.toLowerCase().includes(needle) ||
        (PROCESSOR_CATEGORY_LABELS[p.category] ?? p.category).toLowerCase().includes(needle)
      );
    });
  }, [tab, catalog, catalogTargetFormat, catalogCategory, catalogSearch]);

  if (!open) return null;

  const cloneRouting = (): UniversalRoutingGraphConfig =>
    cloneUniversalRoutingConfig(routing);

  const cleanupOrphanSlots = (next: UniversalRoutingGraphConfig, candidateSlotId: string) => {
    const stillUsed =
      next.connections.some((c) => c.processorSlotIds?.includes(candidateSlotId)) ||
      next.buses.some((b) => b.insertSlotIds.includes(candidateSlotId)) ||
      next.returns.some((r) => r.insertSlotIds.includes(candidateSlotId));
    if (!stillUsed && !candidateSlotId.startsWith('slot-ch')) {
      next.processorSlots = next.processorSlots.filter((s) => s.id !== candidateSlotId);
    }
  };

  const selectedPoint =
    machineProfile.insertionPoints.find((p) => p.id === selectedPointId) ??
    machineProfile.insertionPoints[0];

  const getInsertConnectionForPoint = (pointId: string): RoutingConnection | undefined =>
    routing.connections.find((c) => c.type === 'insert' && c.sourceNodeId === pointId);

  const getSlotById = (slotId: string): ProcessorRackSlotConfig | undefined =>
    routing.processorSlots.find((s) => s.id === slotId);

  const ensureInsertConnection = (
    next: UniversalRoutingGraphConfig,
    pointId: string
  ): RoutingConnection => {
    let conn = next.connections.find((c) => c.type === 'insert' && c.sourceNodeId === pointId);
    const pointMeta = machineProfile.insertionPoints.find((p) => p.id === pointId);
    if (!conn) {
      conn = {
        id: nextUiId(`conn-insert-${pointId}`),
        type: 'insert',
        sourceNodeId: pointId,
        destinationNodeId: pointId,
        signalType: 'insert-chain',
        channelFormat: pointMeta?.channelFormat ?? 'mono',
        conversionMode: 'auto',
        enabled: true,
        chainBypassed: false,
        virtualExternal: pointMeta?.virtualExternal ?? true,
        params: { gain: 1, pan: 0 },
        processorSlotIds: [],
      };
      next.connections.push(conn);
    }
    if (!conn.processorSlotIds) conn.processorSlotIds = [];
    return conn;
  };

  const handleAddProcessorToInsertPoint = (
    pointId: string,
    processorType: UniversalProcessorType
  ) => {
    const next = cloneRouting();
    const slotId = nextUiId('slot');
    const desc = getProcessorDescriptor(processorType);
    next.processorSlots.push({
      id: slotId,
      label: desc.name,
      processorType,
      bypassed: false,
      params: getDefaultParamsForProcessor(processorType),
    });

    const conn = ensureInsertConnection(next, pointId);
    conn.processorSlotIds!.push(slotId);
    conn.enabled = true;
    onChangeRouting(next);
  };

  const handleToggleInsertChainBypass = (pointId: string) => {
    const next = cloneRouting();
    const conn = ensureInsertConnection(next, pointId);
    conn.chainBypassed = !conn.chainBypassed;
    onChangeRouting(next);
  };

  const handleReorderInsertPointSlot = (
    pointId: string,
    index: number,
    delta: -1 | 1
  ) => {
    const next = cloneRouting();
    const conn = next.connections.find((c) => c.type === 'insert' && c.sourceNodeId === pointId);
    const list = conn?.processorSlotIds;
    if (!list) return;
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= list.length) return;
    const tmp = list[index];
    list[index] = list[targetIdx];
    list[targetIdx] = tmp;
    onChangeRouting(next);
  };

  const handleRemoveSlotFromInsertPoint = (pointId: string, slotId: string) => {
    const next = cloneRouting();
    const conn = next.connections.find((c) => c.type === 'insert' && c.sourceNodeId === pointId);
    if (conn?.processorSlotIds) {
      conn.processorSlotIds = conn.processorSlotIds.filter((id) => id !== slotId);
    }
    cleanupOrphanSlots(next, slotId);
    onChangeRouting(next);
  };

  const handleUpdateSlot = (
    slotId: string,
    patch: Partial<ProcessorRackSlotConfig>,
    replaceParamsOnTypeChange = true
  ) => {
    const existing = routing.processorSlots.find((s) => s.id === slotId);
    if (!existing) return;
    const isTypeChange =
      replaceParamsOnTypeChange &&
      Boolean(patch.processorType) &&
      patch.processorType !== existing.processorType;

    if (!isTypeChange && onUpdateSlotParams && (patch.params || patch.bypassed !== undefined)) {
      onUpdateSlotParams(slotId, patch.params ?? {}, patch.bypassed);
      return;
    }

    const next = cloneRouting();
    const slot = next.processorSlots.find((s) => s.id === slotId);
    if (!slot) return;
    if (isTypeChange && patch.processorType) {
      slot.processorType = patch.processorType;
      slot.params = getDefaultParamsForProcessor(patch.processorType);
      slot.bypassed = false;
    }
    if (patch.bypassed !== undefined) slot.bypassed = patch.bypassed;
    if (patch.params) slot.params = { ...slot.params, ...patch.params };
    onChangeRouting(next);
  };

  const handlePatchConnection = (
    connId: string,
    patch: {
      enabled?: boolean;
      gain?: number;
      pan?: number;
      preFader?: boolean;
      insertTap?: SendInsertTap;
      chainBypassed?: boolean;
    }
  ) => {
    if (onUpdateConnectionParams) {
      onUpdateConnectionParams(connId, patch);
      return;
    }
    const next = cloneRouting();
    const target = next.connections.find((c) => c.id === connId);
    if (!target) return;
    if (patch.enabled !== undefined) target.enabled = patch.enabled;
    if (patch.gain !== undefined) target.params.gain = patch.gain;
    if (patch.pan !== undefined) target.params.pan = patch.pan;
    if (patch.preFader !== undefined) target.params.preFader = patch.preFader;
    if (patch.insertTap !== undefined) target.params.insertTap = patch.insertTap;
    if (patch.chainBypassed !== undefined) target.chainBypassed = patch.chainBypassed;
    onChangeRouting(next);
  };

  const handlePatchReturn = (
    retId: string,
    patch: {
      volume?: number;
      pan?: number;
      mute?: boolean;
      solo?: boolean;
      chainBypassed?: boolean;
    }
  ) => {
    if (onUpdateReturnState) {
      onUpdateReturnState(retId, patch);
      return;
    }
    const next = cloneRouting();
    const target = next.returns.find((r) => r.id === retId);
    if (!target) return;
    if (patch.volume !== undefined) target.volume = patch.volume;
    if (patch.pan !== undefined) target.pan = patch.pan;
    if (patch.mute !== undefined) target.mute = patch.mute;
    if (patch.solo !== undefined) target.solo = patch.solo;
    if (patch.chainBypassed !== undefined) target.chainBypassed = patch.chainBypassed;
    onChangeRouting(next);
  };

  const handleInsertFromCatalog = (processorType: UniversalProcessorType) => {
    const desc = getProcessorDescriptor(processorType);
    if (catalogTarget.startsWith('point:')) {
      const pointId = catalogTarget.slice('point:'.length);
      handleAddProcessorToInsertPoint(pointId, processorType);
      const ptLabel =
        machineProfile.insertionPoints.find((p) => p.id === pointId)?.label ?? pointId;
      setCatalogNotice(`"${desc.name}" insertado en ${ptLabel}.`);
    } else if (catalogTarget.startsWith('bus:')) {
      const busId = catalogTarget.slice('bus:'.length);
      handleAddProcessorToTargetList('bus', busId, processorType);
      const bLabel = routing.buses.find((b) => b.id === busId)?.label ?? busId;
      setCatalogNotice(`"${desc.name}" insertado en bus ${bLabel}.`);
    } else if (catalogTarget.startsWith('return:')) {
      const retId = catalogTarget.slice('return:'.length);
      handleAddProcessorToTargetList('return', retId, processorType);
      const rLabel = routing.returns.find((r) => r.id === retId)?.label ?? retId;
      setCatalogNotice(`"${desc.name}" insertado en ${rLabel}.`);
    }
  };

  const handleAddConnection = () => {
    setGraphError(null);
    const srcNode = allNodes.find((n) => n.id === newSrcId);
    const dstNode = allNodes.find((n) => n.id === newDstId);
    const candidate: RoutingConnection = {
      id: nextUiId(`conn-${newConnType}`),
      type: newConnType,
      sourceNodeId: newSrcId,
      destinationNodeId: newDstId,
      signalType:
        newConnType === 'send'
          ? 'aux-feed'
          : newConnType === 'return'
          ? 'fx-return'
          : newConnType === 'output'
          ? 'master-feed'
          : 'bus-sum',
      channelFormat: newFmt,
      conversionMode: newConv,
      enabled: true,
      virtualExternal: Boolean(
        srcNode?.virtualExternal || dstNode?.virtualExternal || newConnType === 'send'
      ),
      params: {
        gain: 0.75,
        pan: 0,
        preFader: newPreFader,
        insertTap: newInsertTap,
      },
    };

    const check = validateRoutingConnection(machineProfile, routing, candidate);
    if (!check.valid) {
      setGraphError(check.reason ?? 'Conexión inválida o cíclica.');
      return;
    }

    const next = cloneRouting();
    next.connections.push(candidate);
    onChangeRouting(next);
  };

  const handleAddUniversalBus = () => {
    const next = cloneRouting();
    const id = nextUiId(newBusCat);
    const defaultSlotId = nextUiId(`slot-${id}`);
    const defaultType: UniversalProcessorType = 'bypass';

    next.processorSlots.push({
      id: defaultSlotId,
      label: 'Sin efecto (Bypass)',
      processorType: defaultType,
      bypassed: true,
      params: {},
    });

    const newBus: UniversalBusConfig = {
      id,
      label: newBusLabel.trim() || `${newBusCat.toUpperCase()} Bus`,
      category: newBusCat,
      channelFormat: newBusFmt,
      assignToRecordTrack: null,
      targetNodeId: newBusCat === 'fx' ? 'return-1' : 'master-bus',
      gain: 1,
      pan: 0,
      muted: false,
      chainBypassed: false,
      insertSlotIds: [defaultSlotId],
      virtualExternal: true,
    };
    next.buses.push(newBus);

    if (newBusCat === 'fx') {
      next.returns.push({
        id: nextUiId('return'),
        label: `RTN · ${newBus.label}`,
        sourceBusId: id,
        destinationNodeId: 'master-bus',
        channelFormat: newBusFmt,
        volume: 0.75,
        pan: 0,
        mute: false,
        solo: false,
        chainBypassed: false,
        insertSlotIds: [],
      });
    }

    setNewBusLabel('Nuevo Bus Universal');
    onChangeRouting(next);
  };

  const handleAddProcessorToTargetList = (
    targetKind: 'bus' | 'return',
    targetId: string,
    processorType: UniversalProcessorType
  ) => {
    const next = cloneRouting();
    const slotId = nextUiId(`slot-${targetKind}`);
    const desc = getProcessorDescriptor(processorType);
    const isParallelFx =
      targetKind === 'bus' &&
      next.buses.find((b) => b.id === targetId)?.category === 'fx';
    next.processorSlots.push({
      id: slotId,
      label: desc.name,
      processorType,
      bypassed: false,
      params: getDefaultParamsForRoute(
        processorType,
        isParallelFx ? 'parallel-fx' : 'insert'
      ),
    });
    if (targetKind === 'bus') {
      const bus = next.buses.find((b) => b.id === targetId);
      if (bus) bus.insertSlotIds.push(slotId);
    } else {
      const ret = next.returns.find((r) => r.id === targetId);
      if (ret) ret.insertSlotIds.push(slotId);
    }
    onChangeRouting(next);
  };

  const handleReorderTargetList = (
    targetKind: 'bus' | 'return',
    targetId: string,
    index: number,
    delta: -1 | 1
  ) => {
    const next = cloneRouting();
    const list =
      targetKind === 'bus'
        ? next.buses.find((b) => b.id === targetId)?.insertSlotIds
        : next.returns.find((r) => r.id === targetId)?.insertSlotIds;
    if (!list) return;
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= list.length) return;
    const tmp = list[index];
    list[index] = list[targetIdx];
    list[targetIdx] = tmp;
    onChangeRouting(next);
  };

  const handleAddReturnChannel = () => {
    const next = cloneRouting();
    const firstFxBus = next.buses.find((b) => b.category === 'fx' || b.category === 'auxiliary');
    next.returns.push({
      id: nextUiId('return'),
      label: `RTN ${next.returns.length + 1} · Aux/FX`,
      sourceBusId: firstFxBus?.id ?? 'fx-bus-1',
      destinationNodeId: 'master-bus',
      channelFormat: 'stereo',
      volume: 0.75,
      pan: 0,
      mute: false,
      solo: false,
      chainBypassed: false,
      insertSlotIds: [],
    });
    onChangeRouting(next);
  };

  const renderSlotEditor = (
    slot: ProcessorRackSlotConfig,
    index: number,
    totalInChain: number,
    onMoveUp?: () => void,
    onMoveDown?: () => void,
    onRemove?: () => void,
    channelFormat?: SignalChannelFormat
  ) => {
    const desc = getProcessorDescriptor(slot.processorType);
    const filteredCatalog =
      channelFormat === 'mono'
        ? monoAllItems
        : channelFormat === 'stereo'
        ? stereoAllItems
        : catalog;
    return (
      <div
        key={slot.id}
        className={`case-panel p-3 flex flex-col gap-2.5 ${slot.bypassed ? 'opacity-65' : ''}`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              style={{ color: 'var(--case-ink-muted)' }}
              className="text-[10px] font-mono tabular-nums shrink-0"
            >
              #{index + 1}
            </span>
            <span
              style={{ color: 'var(--case-ink)' }}
              className="text-xs font-mono font-bold"
            >
              Bypass (Directo)
            </span>
            <span
              style={{ color: 'var(--case-ink-muted)' }}
              className="text-[11px] font-mono truncate"
            >
              {desc.description}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onRemove && (
              <button
                type="button"
                onClick={onRemove}
                style={{ color: 'var(--case-danger)' }}
                className="case-drawn-btn px-2 py-1 text-[11px] font-mono font-bold cursor-pointer"
              >
                Quitar
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  const activePointConn = selectedPoint ? getInsertConnectionForPoint(selectedPoint.id) : undefined;
  const activePointSlots = (activePointConn?.processorSlotIds ?? [])
    .map(getSlotById)
    .filter((s): s is ProcessorRackSlotConfig => Boolean(s));

  const masterConn = getInsertConnectionForPoint('master:master-bus');
  const masterSlots = (masterConn?.processorSlotIds ?? [])
    .map(getSlotById)
    .filter((s): s is ProcessorRackSlotConfig => Boolean(s));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="universal-routing-title"
      style={{ backgroundColor: 'var(--case-modal-backdrop)' }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div
        style={{ color: 'var(--case-ink)' }}
        className="case-chassis w-full max-w-5xl p-5 max-h-[92vh] flex flex-col gap-4"
      >
        {/* Header */}
        <div
          style={{ borderColor: 'var(--case-border-muted)' }}
          className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b shrink-0"
        >
          <div>
            <h2
              id="universal-routing-title"
              className="text-base font-display font-bold"
            >
              Sistema Universal de Ruteo de Audio y Rack DSP
            </h2>
            <p style={{ color: 'var(--case-ink-muted)' }} className="text-xs font-mono mt-0.5">
              {machineProfile.displayName} · {machineProfile.channelCount} canales ·{' '}
              {machineProfile.trackCount} pistas · Ruteo modular con compensación PDC y rampas sin clics
            </p>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onResetRouting}
              className="case-drawn-btn px-3 py-1.5 text-xs font-mono whitespace-nowrap cursor-pointer"
            >
              Restaurar Ruteo Base
            </button>
            <button
              type="button"
              onClick={onClose}
              className="case-drawn-btn-accent px-3 py-1.5 text-xs font-display font-bold whitespace-nowrap cursor-pointer"
            >
              Cerrar
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="case-well flex flex-wrap items-center gap-1 p-1 w-fit shrink-0">
          {(
            [
              { id: 'overview', label: 'Vista General y Flujo' },
              { id: 'inserts', label: 'Inserciones (Rack)' },
              { id: 'catalog', label: 'Catálogo DSP' },
              { id: 'graph', label: 'Conexiones y Envíos' },
              { id: 'buses', label: 'Buses (4 Categorías)' },
              { id: 'returns', label: 'Retornos FX' },
              { id: 'master', label: 'Master y Medidores' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              style={
                tab === t.id
                  ? { backgroundColor: 'var(--case-accent)', color: 'var(--case-accent-ink)' }
                  : { color: 'var(--case-well-muted)' }
              }
              className="px-3 py-1.5 text-xs font-bold rounded-[2px] whitespace-nowrap shrink-0 cursor-pointer"
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto pr-1 flex flex-col gap-4">
          {tab === 'overview' && (
            <div className="flex flex-col gap-4">
              {/* Clear Signal Isolation Strip */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="case-panel p-3 flex flex-col gap-1.5">
                  <div className="flex items-center justify-between">
                    <span
                      style={{ color: 'var(--case-danger)' }}
                      className="text-xs font-display font-bold"
                    >
                      A. ENTRADA / GRABACIÓN
                    </span>
                    <span style={{ color: 'var(--case-ink-muted)' }} className="text-[10px] font-mono">
                      {recordingMode === 'four-channel' ? 'MODO 4 CH REC' : 'MODO SYNC'}
                    </span>
                  </div>
                  <p className="text-[11px] font-mono">
                    Solo las entradas asignadas a pistas o buses con{' '}
                    <span style={{ color: 'var(--case-accent)' }} className="font-bold">
                      Grabar en Pista
                    </span>{' '}
                    quedan registradas en la cinta magnética.
                  </p>
                  <div
                    style={{
                      borderColor: 'var(--case-border-muted)',
                      color: 'var(--case-ink-muted)',
                    }}
                    className="text-[10px] font-mono pt-1 border-t border-dashed"
                  >
                    Buses grabando en pista:{' '}
                    <span style={{ color: 'var(--case-ink)' }} className="tabular-nums font-bold">
                      {routing.buses.filter((b) => b.assignToRecordTrack !== null).length}
                    </span>{' '}
                    · FX de monitorización aislados de cinta
                  </div>
                </div>

                <div className="case-panel p-3 flex flex-col gap-1.5">
                  <div className="flex items-center justify-between">
                    <span
                      style={{ color: 'var(--case-accent)' }}
                      className="text-xs font-display font-bold"
                    >
                      B. REPRODUCCIÓN / MONITORIZACIÓN
                    </span>
                    <span
                      style={{ color: 'var(--case-ink-muted)' }}
                      className="text-[10px] font-mono tabular-nums"
                    >
                      {routing.connections.filter((c) => c.type === 'send' && c.enabled).length} envíos
                    </span>
                  </div>
                  <p className="text-[11px] font-mono">
                    Las inserciones de canal, envíos Aux/FX, subgrupos y retornos procesan la mezcla en vivo sin sobrescribir la cinta.
                  </p>
                  <div
                    style={{
                      borderColor: 'var(--case-border-muted)',
                      color: 'var(--case-ink-muted)',
                    }}
                    className="text-[10px] font-mono pt-1 border-t border-dashed"
                  >
                    Buses activos:{' '}
                    <span style={{ color: 'var(--case-ink)' }} className="tabular-nums font-bold">
                      {routing.buses.filter((b) => !b.muted).length}/{routing.buses.length}
                    </span>{' '}
                    · Retornos:{' '}
                    <span style={{ color: 'var(--case-ink)' }} className="tabular-nums font-bold">
                      {routing.returns.length}
                    </span>
                  </div>
                </div>

                <div className="case-panel p-3 flex flex-col gap-1.5">
                  <div className="flex items-center justify-between">
                    <span
                      style={{ color: 'var(--case-ok)' }}
                      className="text-xs font-display font-bold"
                    >
                      C. MIXDOWN / MASTER ESTÉREO
                    </span>
                    <button
                      type="button"
                      onClick={() => setTab('master')}
                      style={{ color: 'var(--case-accent)' }}
                      className="text-[10px] font-mono font-bold hover:underline cursor-pointer"
                    >
                      Abrir Master →
                    </button>
                  </div>
                  <p className="text-[11px] font-mono">
                    Cadena estéreo compartida por la salida en tiempo real y el render offline de mixdown.
                  </p>
                  <div
                    style={{
                      borderColor: 'var(--case-border-muted)',
                      color: 'var(--case-ink-muted)',
                    }}
                    className="text-[10px] font-mono pt-1 border-t border-dashed flex items-center justify-between tabular-nums"
                  >
                    <span>
                      Procesadores Master: {masterSlots.filter((s) => !s.bypassed).length}/
                      {masterSlots.length}
                    </span>
                    <RoutingOverviewMasterTelemetry
                      telemetry={telemetry}
                      subscribeLiveTelemetry={subscribeLiveTelemetry}
                    />
                  </div>
                </div>
              </div>

              {/* Channels 1..N + Insert Chains + Active Sends */}
              <div className="case-panel p-3.5 flex flex-col gap-3">
                <div
                  style={{ borderColor: 'var(--case-border-muted)' }}
                  className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b"
                >
                  <span className="text-xs font-display font-bold">
                    Canales (1–{machineProfile.channelCount}): Cadenas de Inserción y Envíos Activos
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setTab('catalog')}
                      className="case-drawn-btn-accent px-2.5 py-1 text-[11px] font-mono font-bold cursor-pointer"
                    >
                      Abrir Catálogo DSP
                    </button>
                    <button
                      type="button"
                      onClick={() => setTab('graph')}
                      className="case-drawn-btn px-2.5 py-1 text-[11px] font-mono cursor-pointer"
                    >
                      + Nuevo Envío / Conexión
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {Array.from({ length: machineProfile.channelCount }, (_, chIdx) => {
                    const chNum = chIdx + 1;
                    const chNodeId = `ch-${chNum}`;
                    const mixerCh = channels?.[chIdx];
                    const chPoints = machineProfile.insertionPoints.filter(
                      (pt) =>
                        pt.id.startsWith(`ch-${chNum}:`) || pt.id.startsWith(`tape-${chNum}:`)
                    );
                    const chSends = routing.connections.filter(
                      (c) =>
                        (c.type === 'send' || c.type === 'bus') && c.sourceNodeId === chNodeId
                    );

                    return (
                      <div key={chNodeId} className="case-panel-soft p-3 flex flex-col gap-2.5">
                        <div
                          style={{ borderColor: 'var(--case-border-muted)' }}
                          className="flex items-center justify-between gap-2 pb-1.5 border-b"
                        >
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-display font-bold">
                              CANAL {chNum}
                            </span>
                            {mixerCh && (
                              <span
                                style={{ color: 'var(--case-accent)' }}
                                className="case-well text-[10px] font-mono px-1.5 py-0.5 uppercase font-bold"
                              >
                                {mixerCh.inputSelect === 'mic-line'
                                  ? 'MIC/LINE'
                                  : mixerCh.inputSelect === 'line-b'
                                  ? 'LINE B'
                                  : mixerCh.inputSelect === 'line'
                                  ? 'LINE'
                                  : mixerCh.inputSelect === 'tape'
                                  ? 'TAPE'
                                  : 'OFF'}
                              </span>
                            )}
                          </div>
                          {mixerCh && (
                            <span
                              style={{ color: 'var(--case-ink-muted)' }}
                              className="text-[10px] font-mono tabular-nums"
                            >
                              Fader {Math.round(mixerCh.fader * 100)}% ·{' '}
                              {mixerCh.pgmAssign?.some(Boolean)
                                ? `PGM: ${mixerCh.pgmAssign
                                    .map((on, i) => (on ? `T${i + 1}` : null))
                                    .filter(Boolean)
                                    .join('+')}`
                                : mixerCh.busLAssign !== 'off' || mixerCh.busRAssign !== 'off'
                                ? `Rec Bus: ${mixerCh.busLAssign !== 'off' ? `L→T${mixerCh.busLAssign} ` : ''}${mixerCh.busRAssign !== 'off' ? `R→T${mixerCh.busRAssign}` : ''}`
                                : 'Solo Mix'}
                            </span>
                          )}
                        </div>

                        {/* Insert chains on this channel */}
                        <div className="flex flex-col gap-1">
                          <span
                            style={{ color: 'var(--case-ink-muted)' }}
                            className="text-[10px] font-mono uppercase"
                          >
                            Puntos de Inserción
                          </span>
                          {chPoints.map((pt) => {
                            const conn = getInsertConnectionForPoint(pt.id);
                            const slots = (conn?.processorSlotIds ?? [])
                              .map(getSlotById)
                              .filter((s): s is ProcessorRackSlotConfig => Boolean(s));
                            return (
                              <div
                                key={pt.id}
                                className="case-panel-soft flex items-center justify-between gap-2 text-[11px] font-mono px-2 py-1"
                              >
                                <span className="truncate">
                                  {pt.label.replace(`Canal ${chNum} · `, '')}:{' '}
                                  <span style={{ color: 'var(--case-accent)' }} className="font-semibold">
                                    {slots.length === 0
                                      ? 'Directo'
                                      : slots
                                          .map((s) =>
                                            s.bypassed
                                              ? `[${getProcessorDescriptor(s.processorType).name} (OFF)]`
                                              : getProcessorDescriptor(s.processorType).name
                                          )
                                          .join(' → ')}
                                  </span>
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedPointId(pt.id);
                                    setTab('inserts');
                                  }}
                                  style={{ color: 'var(--case-accent)' }}
                                  className="text-[10px] font-bold hover:underline shrink-0 cursor-pointer"
                                >
                                  Editar
                                </button>
                              </div>
                            );
                          })}
                        </div>

                        {/* Active sends & buses from this channel */}
                        <div
                          style={{ borderColor: 'var(--case-border-muted)' }}
                          className="flex flex-col gap-1 pt-1 border-t border-dashed"
                        >
                          <div className="flex items-center justify-between">
                            <span
                              style={{ color: 'var(--case-ink-muted)' }}
                              className="text-[10px] font-mono uppercase"
                            >
                              Envíos y Buses ({chSends.length})
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setNewConnType('send');
                                setNewSrcId(chNodeId);
                                setTab('graph');
                              }}
                              style={{ color: 'var(--case-accent)' }}
                              className="text-[10px] font-mono font-bold hover:underline cursor-pointer"
                            >
                              + Enviar a Bus
                            </button>
                          </div>
                          {chSends.length === 0 ? (
                            <span style={{ color: 'var(--case-ink-muted)' }} className="text-[10px] font-mono">
                              Sin envíos universales asignados.
                            </span>
                          ) : (
                            chSends.map((conn) => {
                              const dstLabel =
                                allNodes.find((n) => n.id === conn.destinationNodeId)?.label ??
                                conn.destinationNodeId;
                              return (
                                <div
                                  key={conn.id}
                                  className="case-panel-soft flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono px-2 py-1"
                                >
                                  <span className="truncate">
                                    → {dstLabel}{' '}
                                    {conn.type === 'send' && (
                                      <span style={{ color: 'var(--case-ink-muted)' }} className="text-[10px]">
                                        ({conn.params.preFader ? 'Pre' : 'Post'} /{' '}
                                        {conn.params.insertTap === 'pre-insert'
                                          ? 'PRE FX'
                                          : conn.params.insertTap === 'post-fx1'
                                          ? 'POST FX1'
                                          : 'POST FX2'}
                                        )
                                      </span>
                                    )}
                                  </span>
                                  <div className="flex items-center gap-1.5">
                                    <div className="w-16 shrink-0">
                                      <LinearFader
                                        label={`Nivel envío ${conn.id}`}
                                        ariaLabel={`Nivel envío ${conn.id}`}
                                        value={conn.params.gain}
                                        min={0}
                                        max={1.5}
                                        step={0.05}
                                        defaultValue={0}
                                        compact
                                        orientation="horizontal"
                                        valueDisplayMode="hidden"
                                        hideLabel
                                        visualStyle={{ hardwareClass: true, accentColor: '#e09a42', fillColor: '#e09a42' }}
                                        onChange={(gain) => handlePatchConnection(conn.id, { gain })}
                                        onTouchChange={(touched) => {
                                          const m = /^conn-send-ch(\d+)-fx-bus-(1|2)$/.exec(conn.id);
                                          if (!m) return;
                                          const key = `ch:${m[1]}:${m[2] === '1' ? 'fxSendA' : 'fxSendB'}`;
                                          if (touched) beginTouch(key);
                                          else endTouch();
                                        }}
                                      />
                                    </div>
                                    <InlineNumericValue
                                      value={conn.params.gain}
                                      min={0}
                                      max={1.5}
                                      ariaLabel={`Nivel envío ${conn.id}`}
                                      displayText={`${Math.round(conn.params.gain * 100)}%`}
                                      formatEditValue={(v) => String(Math.round(v * 100))}
                                      parseEditValue={parsePercentToUnit}
                                      style={{ color: 'var(--case-accent)' }}
                                      className="text-[10px] font-bold w-9 text-right"
                                      inputClassName="w-12 text-[10px]"
                                      onCommit={(gain) =>
                                        handlePatchConnection(conn.id, { gain })
                                      }
                                    />
                                  </div>
                                </div>
                              );
                            })
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Buses, Returns & Master Quick Control Summary */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                <div className="case-panel p-3.5 flex flex-col gap-2">
                  <div
                    style={{ borderColor: 'var(--case-border-muted)' }}
                    className="flex items-center justify-between pb-1.5 border-b"
                  >
                    <span className="text-xs font-display font-bold">
                      Buses Auxiliares, Subgrupos y FX
                    </span>
                    <button
                      type="button"
                      onClick={() => setTab('buses')}
                      style={{ color: 'var(--case-accent)' }}
                      className="text-[11px] font-mono font-bold hover:underline cursor-pointer"
                    >
                      Gestionar Buses →
                    </button>
                  </div>
                  {routing.buses.map((b) => (
                    <div
                      key={b.id}
                      className="case-panel-soft flex items-center justify-between gap-2 text-[11px] font-mono px-2.5 py-1.5"
                    >
                      <span className="truncate">
                        {b.label}{' '}
                        <span style={{ color: 'var(--case-ink-muted)' }} className="text-[10px]">
                          ({b.insertSlotIds.length} FX)
                        </span>
                      </span>
                      <span style={{ color: 'var(--case-ink-muted)' }} className="text-[10px] shrink-0">
                        {b.assignToRecordTrack !== null
                          ? `REC → Pista ${b.assignToRecordTrack}`
                          : b.muted
                          ? 'MUTED'
                          : 'Monitor / Mix'}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="case-panel p-3.5 flex flex-col gap-2">
                  <div
                    style={{ borderColor: 'var(--case-border-muted)' }}
                    className="flex items-center justify-between pb-1.5 border-b"
                  >
                    <span className="text-xs font-display font-bold">
                      Retornos Independientes y Master
                    </span>
                    <button
                      type="button"
                      onClick={() => setTab('returns')}
                      style={{ color: 'var(--case-accent)' }}
                      className="text-[11px] font-mono font-bold hover:underline cursor-pointer"
                    >
                      Configurar Retornos →
                    </button>
                  </div>
                  {routing.returns.map((ret) => (
                    <div
                      key={ret.id}
                      className="case-panel-soft flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono px-2.5 py-1.5"
                    >
                      <span className="truncate">{ret.label}</span>
                      <div className="flex items-center gap-2">
                        <div className="w-20 shrink-0">
                          <LinearFader
                            label={`Volumen rápido ${ret.label}`}
                            ariaLabel={`Volumen rápido ${ret.label}`}
                            value={ret.volume}
                            min={0}
                            max={1.5}
                            step={0.02}
                            defaultValue={1}
                            compact
                            orientation="horizontal"
                            valueDisplayMode="hidden"
                            hideLabel
                            visualStyle={{ hardwareClass: true, accentColor: '#e09a42', fillColor: '#e09a42' }}
                            onChange={(volume) => handlePatchReturn(ret.id, { volume })}
                            onTouchChange={(touched) => {
                              if (touched) beginTouch(`return:${ret.id}:volume`);
                              else endTouch();
                            }}
                          />
                        </div>
                        <InlineNumericValue
                          value={ret.volume}
                          min={0}
                          max={1.5}
                          ariaLabel={`Volumen rápido ${ret.label}`}
                          displayText={`${Math.round(ret.volume * 100)}%`}
                          formatEditValue={(v) => String(Math.round(v * 100))}
                          parseEditValue={parsePercentToUnit}
                          style={{ color: 'var(--case-accent)' }}
                          className="font-bold w-9 text-right text-[11px]"
                          inputClassName="w-12 text-[11px]"
                          onCommit={(volume) => handlePatchReturn(ret.id, { volume })}
                        />
                        <button
                          type="button"
                          onClick={() => handlePatchReturn(ret.id, { mute: !ret.mute })}
                          style={
                            ret.mute
                              ? {
                                  backgroundColor: 'var(--case-danger)',
                                  color: 'var(--case-danger-ink)',
                                  borderColor: 'var(--case-border)',
                                }
                              : undefined
                          }
                          className={`${
                            ret.mute ? 'border-[1.5px] rounded-[2px]' : 'case-drawn-btn'
                          } px-1.5 py-0.5 text-[10px] font-bold cursor-pointer`}
                        >
                          M
                        </button>
                      </div>
                    </div>
                  ))}
                  <div
                    style={{ borderColor: 'var(--case-border-muted)' }}
                    className="mt-1 pt-2 border-t flex items-center justify-between text-[11px] font-mono"
                  >
                    <span>
                      Cadena Master:{' '}
                      <span style={{ color: 'var(--case-accent)' }} className="font-semibold">
                        {masterSlots.length === 0
                          ? 'Directo'
                          : masterSlots
                              .map((s) => getProcessorDescriptor(s.processorType).name)
                              .join(' → ')}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setTab('master')}
                      style={{ color: 'var(--case-accent)' }}
                      className="font-bold hover:underline shrink-0 cursor-pointer"
                    >
                      Editar Master
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'catalog' && (
            <div className="flex flex-col gap-4">
              {/* Target selector & Category filter */}
              <div className="case-panel p-3.5 flex flex-wrap items-end justify-between gap-3">
                <label
                  style={{ color: 'var(--case-ink-muted)' }}
                  className="flex-1 min-w-[240px] text-[11px] font-mono"
                >
                  Destino donde insertar el procesador seleccionado:
                  <select
                    aria-label="Destino del catálogo DSP"
                    value={catalogTarget}
                    onChange={(e) => {
                      setCatalogNotice(null);
                      setCatalogTarget(e.target.value);
                    }}
                    className="case-select mt-1 w-full px-2.5 py-1.5 text-xs"
                  >
                    <optgroup label="Puntos de Inserción (Canales, Cinta y Master)">
                      {machineProfile.insertionPoints.map((pt) => (
                        <option key={pt.id} value={`point:${pt.id}`}>
                          {pt.label}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Buses Auxiliares, Subgrupos y FX">
                      {routing.buses
                        .filter((b) => b.category !== 'machine')
                        .map((b) => (
                          <option key={b.id} value={`bus:${b.id}`}>
                            Bus · {b.label}
                          </option>
                        ))}
                    </optgroup>
                    <optgroup label="Retornos Independientes">
                      {routing.returns.map((r) => (
                        <option key={r.id} value={`return:${r.id}`}>
                          Retorno · {r.label}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                </label>

                <div className="flex flex-wrap items-center gap-1.5 w-full lg:w-auto">
                  <input
                    type="search"
                    aria-label="Buscar procesador en catálogo DSP"
                    data-testid="catalog-search-input"
                    value={catalogSearch}
                    onChange={(e) => setCatalogSearch(e.target.value)}
                    placeholder="Buscar procesador..."
                    className="case-input px-2 py-1 text-[11px] font-mono w-full sm:w-44"
                  />
                  {(
                    [
                      'all',
                      'tape-saturation-color',
                      'amps-speakers-sim',
                      'eq',
                      'dynamics',
                      'saturation',
                      'time',
                      'modulation',
                    ] as const
                  ).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      data-testid={`catalog-cat-${cat}`}
                      onClick={() => {
                        setCatalogCategory(cat);
                        setCatalogShowAll(false);
                      }}
                      className={`${
                        catalogCategory === cat ? 'case-drawn-btn-accent font-bold' : 'case-drawn-btn'
                      } px-2.5 py-1.5 text-[11px] font-mono cursor-pointer`}
                    >
                      {PROCESSOR_CATEGORY_LABELS[cat] ?? cat}
                    </button>
                  ))}
                </div>
              </div>

              {catalogNotice && (
                <div
                  style={{ color: 'var(--case-ok)', borderColor: 'var(--case-ok)' }}
                  className="case-panel px-3 py-2 text-xs font-mono flex items-center justify-between gap-2"
                >
                  <span className="font-semibold">{catalogNotice}</span>
                  <button
                    type="button"
                    onClick={() => {
                      if (catalogTarget.startsWith('point:master')) {
                        setTab('master');
                      } else if (catalogTarget.startsWith('point:')) {
                        setSelectedPointId(catalogTarget.slice('point:'.length));
                        setTab('inserts');
                      } else if (catalogTarget.startsWith('bus:')) {
                        setTab('buses');
                      } else if (catalogTarget.startsWith('return:')) {
                        setTab('returns');
                      }
                    }}
                    style={{ color: 'var(--case-accent)' }}
                    className="hover:underline font-bold cursor-pointer"
                  >
                    Ajustar Parámetros →
                  </button>
                </div>
              )}

              {(() => {
                const shouldTruncate =
                  catalogCategory === 'all' &&
                  !catalogSearch.trim() &&
                  !catalogShowAll &&
                  filteredCatalogCards.length > CATALOG_INITIAL_PAGE_SIZE;
                const visibleCards = shouldTruncate
                  ? filteredCatalogCards.slice(0, CATALOG_INITIAL_PAGE_SIZE)
                  : filteredCatalogCards;
                return (
                  <>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                      {visibleCards.map((proc) => (
                        <div
                          key={proc.type}
                          className="case-panel p-3.5 flex flex-col justify-between gap-3"
                        >
                          <div className="flex flex-col gap-1.5">
                            <div className="flex items-start justify-between gap-2">
                              <span className="text-xs font-display font-bold">
                                {proc.name}
                              </span>
                              <span
                                style={{ color: 'var(--case-accent)' }}
                                className="case-well text-[10px] font-mono px-1.5 py-0.5 shrink-0 uppercase font-bold"
                              >
                                {PROCESSOR_CATEGORY_LABELS[proc.category] ?? proc.category}
                              </span>
                            </div>
                            <p style={{ color: 'var(--case-ink-muted)' }} className="text-[11px] font-mono">
                              {proc.description}
                            </p>
                            <div style={{ color: 'var(--case-ink-muted)' }} className="text-[10px] font-mono pt-1">
                              Parámetros: {proc.params.map((pm) => pm.label).join(', ')} ·{' '}
                              {proc.channelCompatibility === 'mono-only'
                                ? 'Solo Mono'
                                : proc.channelCompatibility === 'stereo-only'
                                ? 'Solo Estéreo'
                                : 'Mono / Estéreo'}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleInsertFromCatalog('bypass')}
                            className="case-drawn-btn-accent w-full py-1.5 text-xs font-display font-bold cursor-pointer"
                          >
                            + Insertar en Destino
                          </button>
                        </div>
                      ))}
                    </div>
                    {shouldTruncate && (
                      <div className="flex items-center justify-center pt-1">
                        <button
                          type="button"
                          data-testid="catalog-show-all-btn"
                          onClick={() => setCatalogShowAll(true)}
                          className="case-drawn-btn px-4 py-1.5 text-xs font-mono font-bold cursor-pointer"
                        >
                          Mostrar todos los procesadores ({filteredCatalogCards.length})
                        </button>
                      </div>
                    )}
                  </>
                );
              })()}
            </div>
          )}

          {tab === 'inserts' && (
            <div className="grid grid-cols-1 lg:grid-cols-[310px_1fr] gap-4 items-start">
              {/* Left: Declared Machine Insertion Points */}
              <div className="case-panel flex flex-col gap-1.5 p-2.5 max-h-[58vh] overflow-y-auto">
                <span
                  style={{ borderColor: 'var(--case-border-muted)' }}
                  className="text-[11px] font-display font-bold px-1 pb-1 border-b"
                >
                  Puntos Declarados por {machineProfile.displayName}
                </span>
                {machineProfile.insertionPoints.map((pt) => {
                  const conn = getInsertConnectionForPoint(pt.id);
                  const activeCount = (conn?.processorSlotIds ?? []).filter((sid) => {
                    const sl = getSlotById(sid);
                    return sl && !sl.bypassed && sl.processorType !== 'bypass';
                  }).length;
                  const isSel = selectedPoint?.id === pt.id;
                  return (
                    <button
                      key={pt.id}
                      type="button"
                      onClick={() => setSelectedPointId(pt.id)}
                      className={`${
                        isSel ? 'case-drawn-btn-accent font-bold' : 'case-drawn-btn'
                      } text-left px-2.5 py-2 cursor-pointer`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs font-medium">
                        <span className="truncate">{pt.label}</span>
                        {conn?.chainBypassed ? (
                          <span className="text-[10px] font-mono opacity-75 shrink-0">
                            BYPASS
                          </span>
                        ) : (
                          activeCount > 0 && (
                            <span className="text-[10px] font-mono tabular-nums font-bold shrink-0">
                              {activeCount} FX
                            </span>
                          )
                        )}
                      </div>
                      <div className="text-[10px] font-mono opacity-80 mt-0.5">
                        {pt.channelFormat.toUpperCase()} ·{' '}
                        {pt.virtualExternal ? 'Conexión Externa Virtual' : 'Jack Físico Original'}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Right: Serial Insert Rack for Selected Insertion Point */}
              {selectedPoint && (
                <div className="case-panel flex flex-col gap-3 p-4">
                  <div
                    style={{ borderColor: 'var(--case-border-muted)' }}
                    className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b"
                  >
                    <div>
                      <h3 className="text-sm font-display font-bold">
                        {selectedPoint.label}
                      </h3>
                      <p style={{ color: 'var(--case-ink-muted)' }} className="text-xs font-mono mt-0.5">
                        {selectedPoint.signalPositionDescription} ·{' '}
                        {selectedPoint.virtualExternal
                          ? 'Parche externo virtual (arquitectura histórica preservada)'
                          : 'Punto físico real del equipo'}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleToggleInsertChainBypass(selectedPoint.id)}
                        style={
                          !activePointConn?.chainBypassed
                            ? {
                                backgroundColor: 'var(--case-ok)',
                                color: 'var(--case-ok-ink)',
                                borderColor: 'var(--case-border)',
                              }
                            : undefined
                        }
                        className={`${
                          activePointConn?.chainBypassed ? 'case-drawn-btn' : 'border-[1.5px] rounded-[3px]'
                        } px-2.5 py-1.5 text-[11px] font-mono font-bold cursor-pointer whitespace-nowrap`}
                      >
                        {activePointConn?.chainBypassed ? 'CADENA BYPASSED' : 'CADENA ACTIVA'}
                      </button>

                      <span
                        style={{ color: 'var(--case-ink-muted)' }}
                        className="text-[11px] font-mono"
                      >
                        Efectos externos eliminados (Bypass directo)
                      </span>
                    </div>
                  </div>

                  {activePointSlots.length === 0 ? (
                    <p style={{ color: 'var(--case-ink-muted)' }} className="text-xs font-mono py-4">
                      Sin procesadores en cadena para este punto. Seleccioná cualquier procesador del catálogo universal arriba para insertarlo en audio real.
                    </p>
                  ) : (
                    <div className="flex flex-col gap-2.5">
                      {activePointSlots.map((slot, idx) =>
                        renderSlotEditor(
                          slot,
                          idx,
                          activePointSlots.length,
                          () => handleReorderInsertPointSlot(selectedPoint.id, idx, -1),
                          () => handleReorderInsertPointSlot(selectedPoint.id, idx, 1),
                          () => handleRemoveSlotFromInsertPoint(selectedPoint.id, slot.id),
                          selectedPoint.channelFormat
                        )
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {tab === 'graph' && (
            <div className="flex flex-col gap-4">
              {graphError && (
                <div
                  style={{
                    backgroundColor: 'var(--case-danger)',
                    color: 'var(--case-danger-ink)',
                    borderColor: 'var(--case-border)',
                  }}
                  className="px-3 py-2 text-xs font-mono border-[1.5px] rounded-[3px]"
                >
                  {graphError}
                </div>
              )}

              {/* Quick Connection Builder */}
              <div className="case-panel p-3.5 flex flex-col gap-3">
                <div className="text-xs font-display font-bold">
                  Crear Nueva Conexión en el Grafo (SEND / RETURN / BUS / OUTPUT)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 items-end">
                  <label style={{ color: 'var(--case-ink-muted)' }} className="text-[11px] font-mono">
                    Tipo
                    <select
                      value={newConnType}
                      onChange={(e) => {
                        setGraphError(null);
                        setNewConnType(e.target.value as RoutingConnectionType);
                      }}
                      className="case-select mt-1 w-full px-2 py-1.5 text-xs"
                    >
                      <option value="send">SEND (Envío paralelo)</option>
                      <option value="bus">BUS (Suma / Subgrupo)</option>
                      <option value="return">RETURN (Retorno)</option>
                      <option value="output">OUTPUT (Salida)</option>
                    </select>
                  </label>
                  <label style={{ color: 'var(--case-ink-muted)' }} className="text-[11px] font-mono">
                    Origen
                    <select
                      value={newSrcId}
                      onChange={(e) => {
                        setGraphError(null);
                        setNewSrcId(e.target.value);
                      }}
                      className="case-select mt-1 w-full px-2 py-1.5 text-xs"
                    >
                      {allNodes
                        .filter((n) => n.kind !== 'output' && n.kind !== 'insert-point')
                        .map((n) => (
                          <option key={n.id} value={n.id}>
                            {n.label}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label style={{ color: 'var(--case-ink-muted)' }} className="text-[11px] font-mono">
                    Destino
                    <select
                      value={newDstId}
                      onChange={(e) => {
                        setGraphError(null);
                        setNewDstId(e.target.value);
                      }}
                      className="case-select mt-1 w-full px-2 py-1.5 text-xs"
                    >
                      {graphDestNodesWithCycle.map(({ node: n, isCyclic }) => (
                        <option key={n.id} value={n.id}>
                          {n.label}
                          {isCyclic ? ' (Ciclo bloqueado)' : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label style={{ color: 'var(--case-ink-muted)' }} className="text-[11px] font-mono">
                    Formato
                    <select
                      value={newFmt}
                      onChange={(e) => setNewFmt(e.target.value as SignalChannelFormat)}
                      className="case-select mt-1 w-full px-2 py-1.5 text-xs"
                    >
                      <option value="mono">Mono</option>
                      <option value="stereo">Estéreo</option>
                    </select>
                  </label>
                  <label style={{ color: 'var(--case-ink-muted)' }} className="text-[11px] font-mono">
                    Conversión
                    <select
                      value={newConv}
                      onChange={(e) => setNewConv(e.target.value as ChannelConversionMode)}
                      className="case-select mt-1 w-full px-2 py-1.5 text-xs"
                    >
                      {Object.entries(CONVERSION_LABELS).map(([k, lbl]) => (
                        <option key={k} value={k}>
                          {lbl}
                        </option>
                      ))}
                    </select>
                  </label>

                  {newConnType === 'send' && (
                    <>
                      <label style={{ color: 'var(--case-ink-muted)' }} className="text-[11px] font-mono">
                        Toma Fader
                        <select
                          value={newPreFader ? 'pre' : 'post'}
                          onChange={(e) => setNewPreFader(e.target.value === 'pre')}
                          className="case-select mt-1 w-full px-2 py-1.5 text-xs"
                        >
                          <option value="post">Post-Fader</option>
                          <option value="pre">Pre-Fader</option>
                        </select>
                      </label>
                      <label style={{ color: 'var(--case-ink-muted)' }} className="text-[11px] font-mono">
                        Toma Inserciones
                        <select
                          value={newInsertTap === 'post-insert' ? 'post-fx2' : newInsertTap}
                          onChange={(e) =>
                            setNewInsertTap(e.target.value as SendInsertTap)
                          }
                          className="case-select mt-1 w-full px-2 py-1.5 text-xs"
                        >
                          <option value="post-fx2">POST FX2 (Tras Post EQ 2)</option>
                          <option value="post-fx1">POST FX1 (Tras Post EQ 1)</option>
                          <option value="pre-insert">PRE FX (Antes de Inserts)</option>
                        </select>
                      </label>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={handleAddConnection}
                    className="case-drawn-btn-accent px-3 py-1.5 text-xs font-display font-bold whitespace-nowrap cursor-pointer"
                  >
                    Conectar
                  </button>
                </div>
              </div>

              {/* Active Connections Table */}
              <div className="case-panel p-3.5 overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr
                      style={{
                        borderColor: 'var(--case-border)',
                        color: 'var(--case-ink-muted)',
                      }}
                      className="border-b-[1.5px] font-mono"
                    >
                      <th className="py-2 pr-3">Estado</th>
                      <th className="py-2 pr-3">Tipo</th>
                      <th className="py-2 pr-3">Origen → Destino</th>
                      <th className="py-2 pr-3">Toma / Formato</th>
                      <th className="py-2 pr-3">Ganancia</th>
                      <th className="py-2 pr-3">Pan</th>
                      <th className="py-2">Acción</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--case-border-muted)] font-mono">
                    {routing.connections.map((conn) => {
                      const srcLabel =
                        allNodes.find((n) => n.id === conn.sourceNodeId)?.label ?? conn.sourceNodeId;
                      const dstLabel =
                        allNodes.find((n) => n.id === conn.destinationNodeId)?.label ??
                        conn.destinationNodeId;
                      return (
                        <tr key={conn.id}>
                          <td className="py-2 pr-3">
                            <button
                              type="button"
                              onClick={() => {
                                setGraphError(null);
                                const next = cloneRouting();
                                const target = next.connections.find((c) => c.id === conn.id);
                                if (!target) return;
                                const desired = !target.enabled;
                                if (desired) {
                                  const check = validateRoutingConnection(machineProfile, next, {
                                    ...target,
                                    enabled: true,
                                  });
                                  if (!check.valid) {
                                    setGraphError(check.reason ?? 'No se puede activar esta conexión.');
                                    return;
                                  }
                                }
                                target.enabled = desired;
                                onChangeRouting(next);
                              }}
                              style={
                                conn.enabled
                                  ? {
                                      backgroundColor: 'var(--case-ok)',
                                      color: 'var(--case-ok-ink)',
                                      borderColor: 'var(--case-border)',
                                    }
                                  : undefined
                              }
                              className={`${
                                conn.enabled ? 'border-[1.5px] rounded-[2px]' : 'case-drawn-btn'
                              } px-2 py-0.5 text-[10px] font-bold cursor-pointer`}
                            >
                              {conn.enabled ? 'ACTIVA' : 'OFF'}
                            </button>
                          </td>
                          <td style={{ color: 'var(--case-accent)' }} className="py-2 pr-3 font-bold uppercase">
                            {conn.type}
                          </td>
                          <td className="py-2 pr-3">
                            <div>
                              {srcLabel} → {dstLabel}
                            </div>
                            <div style={{ color: 'var(--case-ink-muted)' }} className="text-[10px]">
                              {conn.signalType} · {conn.virtualExternal ? 'Virtual Externo' : 'Hardware'}
                            </div>
                          </td>
                          <td className="py-2 pr-3">
                            <div>
                              {conn.channelFormat.toUpperCase()} ·{' '}
                              {CONVERSION_LABELS[conn.conversionMode]}
                            </div>
                            {conn.type === 'send' && (
                              <div className="flex flex-wrap gap-1.5 mt-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    handlePatchConnection(conn.id, {
                                      preFader: !conn.params.preFader,
                                    })
                                  }
                                  className="case-drawn-btn px-1.5 py-0.5 text-[10px] cursor-pointer"
                                >
                                  {conn.params.preFader ? 'PRE-FADER' : 'POST-FADER'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const cur = conn.params.insertTap;
                                    const nextTap: SendInsertTap =
                                      cur === 'pre-insert'
                                        ? 'post-fx1'
                                        : cur === 'post-fx1'
                                        ? 'post-fx2'
                                        : 'pre-insert';
                                    handlePatchConnection(conn.id, {
                                      insertTap: nextTap,
                                    });
                                  }}
                                  className="case-drawn-btn px-1.5 py-0.5 text-[10px] cursor-pointer"
                                >
                                  {conn.params.insertTap === 'pre-insert'
                                    ? 'PRE FX'
                                    : conn.params.insertTap === 'post-fx1'
                                    ? 'POST FX1'
                                    : 'POST FX2'}
                                </button>
                              </div>
                            )}
                          </td>
                          <td className="py-2 pr-3 tabular-nums">
                            <div className="flex items-center gap-1.5">
                              <div className="w-20 shrink-0">
                                <LinearFader
                                  label={`Ganancia ${conn.id}`}
                                  ariaLabel={`Ganancia ${conn.id}`}
                                  value={conn.params.gain}
                                  min={0}
                                  max={1.5}
                                  step={0.05}
                                  defaultValue={0}
                                  compact
                                  orientation="horizontal"
                                  valueDisplayMode="hidden"
                                  hideLabel
                                  visualStyle={{ hardwareClass: true, accentColor: '#e09a42', fillColor: '#e09a42' }}
                                  onChange={(gain) => handlePatchConnection(conn.id, { gain })}
                                  onTouchChange={(touched) => {
                                    const m = /^conn-send-ch(\d+)-fx-bus-(1|2)$/.exec(conn.id);
                                    if (!m) return;
                                    const key = `ch:${m[1]}:${m[2] === '1' ? 'fxSendA' : 'fxSendB'}`;
                                    if (touched) beginTouch(key);
                                    else endTouch();
                                  }}
                                />
                              </div>
                              <InlineNumericValue
                                value={conn.params.gain}
                                min={0}
                                max={1.5}
                                ariaLabel={`Ganancia ${conn.id}`}
                                displayText={`${Math.round(conn.params.gain * 100)}%`}
                                formatEditValue={(v) => String(Math.round(v * 100))}
                                parseEditValue={parsePercentToUnit}
                                className="text-[11px]"
                                inputClassName="w-12 text-[11px]"
                                onCommit={(gain) => handlePatchConnection(conn.id, { gain })}
                              />
                            </div>
                          </td>
                          <td className="py-2 pr-3 tabular-nums">
                            <div className="flex items-center gap-1.5">
                              <div className="w-16 shrink-0">
                                <LinearFader
                                  label={`Pan ${conn.id}`}
                                  ariaLabel={`Pan ${conn.id}`}
                                  value={conn.params.pan}
                                  min={-1}
                                  max={1}
                                  step={0.05}
                                  snapValue={0}
                                  defaultValue={0}
                                  compact
                                  orientation="horizontal"
                                  valueDisplayMode="hidden"
                                  hideLabel
                                  visualStyle={{ hardwareClass: true, accentColor: '#75b8e8', fillColor: '#75b8e8' }}
                                  onChange={(pan) => handlePatchConnection(conn.id, { pan })}
                                />
                              </div>
                              <InlineNumericValue
                                value={conn.params.pan}
                                min={-1}
                                max={1}
                                ariaLabel={`Pan ${conn.id}`}
                                displayText={formatPanDisplayText(conn.params.pan)}
                                formatEditValue={formatPanEditValue}
                                parseEditValue={parsePanInput}
                                className="text-[11px] w-7 text-right"
                                inputClassName="w-11 text-[11px]"
                                onCommit={(pan) => handlePatchConnection(conn.id, { pan })}
                              />
                            </div>
                          </td>
                          <td className="py-2">
                            {conn.type !== 'insert' && conn.type !== 'output' && (
                              <button
                                type="button"
                                onClick={() => {
                                  const next = cloneRouting();
                                  next.connections = next.connections.filter((c) => c.id !== conn.id);
                                  onChangeRouting(next);
                                }}
                                style={{ color: 'var(--case-danger)' }}
                                className="font-bold hover:underline cursor-pointer"
                              >
                                Borrar
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'buses' && (
            <div className="flex flex-col gap-4">
              {busAssignError && (
                <div
                  style={{
                    backgroundColor: 'var(--case-danger)',
                    color: 'var(--case-danger-ink)',
                    borderColor: 'var(--case-border)',
                  }}
                  className="px-3 py-2 text-xs font-mono border-[1.5px] rounded-[3px]"
                >
                  {busAssignError}
                </div>
              )}

              {/* Create New Universal Bus */}
              <div className="case-panel p-3.5 flex flex-wrap items-end gap-3">
                <label style={{ color: 'var(--case-ink-muted)' }} className="text-[11px] font-mono">
                  Categoría
                  <select
                    value={newBusCat}
                    onChange={(e) =>
                      setNewBusCat(e.target.value as Exclude<BusCategory, 'machine'>)
                    }
                    className="case-select mt-1 block px-2 py-1.5 text-xs"
                  >
                    <option value="auxiliary">Auxiliary Bus</option>
                    <option value="subgroup">Subgroup Bus</option>
                    <option value="fx">FX Bus (Efectos)</option>
                  </select>
                </label>
                <label style={{ color: 'var(--case-ink-muted)' }} className="text-[11px] font-mono">
                  Formato
                  <select
                    value={newBusFmt}
                    onChange={(e) => setNewBusFmt(e.target.value as SignalChannelFormat)}
                    className="case-select mt-1 block px-2 py-1.5 text-xs"
                  >
                    <option value="stereo">Estéreo</option>
                    <option value="mono">Mono</option>
                  </select>
                </label>
                <label style={{ color: 'var(--case-ink-muted)' }} className="flex-1 min-w-[180px] text-[11px] font-mono">
                  Nombre del Bus
                  <input
                    type="text"
                    value={newBusLabel}
                    onChange={(e) => setNewBusLabel(e.target.value)}
                    className="case-input mt-1 w-full px-2 py-1.5 text-xs"
                  />
                </label>
                <button
                  type="button"
                  onClick={handleAddUniversalBus}
                  className="case-drawn-btn-accent px-3 py-1.5 text-xs font-display font-bold whitespace-nowrap cursor-pointer"
                >
                  + Crear Bus Universal
                </button>
              </div>

              {/* 4 Bus Categories */}
              {(['machine', 'auxiliary', 'subgroup', 'fx'] as const).map((category) => {
                const catBuses = routing.buses.filter((b) => b.category === category);
                return (
                  <div key={category} className="case-panel p-3.5 flex flex-col gap-3">
                    <div
                      style={{ borderColor: 'var(--case-border-muted)' }}
                      className="flex items-center justify-between border-b pb-2"
                    >
                      <span
                        style={{ color: 'var(--case-accent)' }}
                        className="text-xs font-display font-bold"
                      >
                        {BUS_CATEGORY_LABELS[category]}
                      </span>
                      <span style={{ color: 'var(--case-ink-muted)' }} className="text-[11px] font-mono">
                        {catBuses.length} bus(es) · No consumen pistas salvo asignación explícita
                      </span>
                    </div>

                    {catBuses.map((bus) => {
                      const busSlots = bus.insertSlotIds
                        .map(getSlotById)
                        .filter((s): s is ProcessorRackSlotConfig => Boolean(s));
                      return (
                        <div key={bus.id} className="case-panel-soft p-3 flex flex-col gap-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div>
                              <div className="text-xs font-display font-bold">
                                {bus.label}
                              </div>
                              <div style={{ color: 'var(--case-ink-muted)' }} className="text-[10px] font-mono">
                                {bus.channelFormat.toUpperCase()} ·{' '}
                                {bus.virtualExternal ? 'Bus Universal Virtual' : 'Bus Hardware'}
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                              <label className="flex items-center gap-1.5 text-[11px]">
                                Grabar en Pista:
                                <select
                                  value={bus.assignToRecordTrack ?? ''}
                                  onChange={(e) => {
                                    setBusAssignError(null);
                                    const val =
                                      e.target.value === '' ? null : Number(e.target.value);
                                    const check = canBusAssignToRecordTrack(
                                      machineProfile,
                                      bus,
                                      routing.buses,
                                      val
                                    );
                                    if (!check.allowed) {
                                      setBusAssignError(
                                        check.reason ?? 'Asignación inválida para esta máquina.'
                                      );
                                      return;
                                    }
                                    const next = cloneRouting();
                                    const target = next.buses.find((b) => b.id === bus.id);
                                    if (target) target.assignToRecordTrack = val;
                                    onChangeRouting(next);
                                  }}
                                  className="case-select px-2 py-1 text-[11px]"
                                >
                                  <option value="">Ninguna (Sin pista)</option>
                                  {[1, 2, 3, 4].slice(0, machineProfile.trackCount).map((t) => (
                                    <option key={t} value={t}>
                                      Pista {t}
                                    </option>
                                  ))}
                                </select>
                              </label>

                              <button
                                type="button"
                                onClick={() => {
                                  const next = cloneRouting();
                                  const target = next.buses.find((b) => b.id === bus.id);
                                  if (target) target.muted = !target.muted;
                                  onChangeRouting(next);
                                }}
                                style={
                                  bus.muted
                                    ? {
                                        backgroundColor: 'var(--case-danger)',
                                        color: 'var(--case-danger-ink)',
                                        borderColor: 'var(--case-border)',
                                      }
                                    : undefined
                                }
                                className={`${
                                  bus.muted ? 'border-[1.5px] rounded-[2px]' : 'case-drawn-btn'
                                } px-2 py-1 text-[11px] font-bold cursor-pointer`}
                              >
                                {bus.muted ? 'MUTED' : 'ON'}
                              </button>

                              {category !== 'machine' && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const next = cloneRouting();
                                      const target = next.buses.find((b) => b.id === bus.id);
                                      if (target) target.chainBypassed = !target.chainBypassed;
                                      onChangeRouting(next);
                                    }}
                                    style={
                                      !bus.chainBypassed
                                        ? {
                                            backgroundColor: 'var(--case-ok)',
                                            color: 'var(--case-ok-ink)',
                                            borderColor: 'var(--case-border)',
                                          }
                                        : undefined
                                    }
                                    className={`${
                                      bus.chainBypassed ? 'case-drawn-btn' : 'border-[1.5px] rounded-[2px]'
                                    } px-2 py-1 text-[11px] font-bold cursor-pointer`}
                                  >
                                    {bus.chainBypassed ? 'CADENA OFF' : 'CADENA ON'}
                                  </button>

                                </>
                              )}
                            </div>
                          </div>

                          {busSlots.length > 0 && (
                            <div className="flex flex-col gap-2">
                              {busSlots.map((slot, idx) =>
                                renderSlotEditor(
                                  slot,
                                  idx,
                                  busSlots.length,
                                  () => handleReorderTargetList('bus', bus.id, idx, -1),
                                  () => handleReorderTargetList('bus', bus.id, idx, 1),
                                  () => {
                                    const next = cloneRouting();
                                    const b = next.buses.find((x) => x.id === bus.id);
                                    if (b) {
                                      b.insertSlotIds = b.insertSlotIds.filter(
                                        (id) => id !== slot.id
                                      );
                                    }
                                    cleanupOrphanSlots(next, slot.id);
                                    onChangeRouting(next);
                                  },
                                  bus.channelFormat
                                )
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          )}

          {tab === 'returns' && (
            <div className="flex flex-col gap-4">
              <div className="case-panel flex flex-wrap items-center justify-between gap-2 p-3">
                <span style={{ color: 'var(--case-ink-muted)' }} className="text-xs font-mono">
                  Cada retorno se comporta como un canal independiente (Volumen, Pan, Mute, Solo, cadena de inserciones y envío a otros buses o Master).
                </span>
                <button
                  type="button"
                  onClick={handleAddReturnChannel}
                  className="case-drawn-btn-accent px-3 py-1.5 text-xs font-display font-bold whitespace-nowrap cursor-pointer"
                >
                  + Añadir Retorno FX
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {routing.returns.map((ret: UniversalReturnChannelConfig) => {
                  const retSlots = ret.insertSlotIds
                    .map(getSlotById)
                    .filter((s): s is ProcessorRackSlotConfig => Boolean(s));
                  return (
                    <div key={ret.id} className="case-panel p-3.5 flex flex-col gap-3">
                      <div
                        style={{ borderColor: 'var(--case-border-muted)' }}
                        className="flex items-center justify-between gap-2 pb-2 border-b"
                      >
                        <span className="text-sm font-display font-bold">
                          {ret.label}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handlePatchReturn(ret.id, { mute: !ret.mute })}
                            style={
                              ret.mute
                                ? {
                                    backgroundColor: 'var(--case-danger)',
                                    color: 'var(--case-danger-ink)',
                                    borderColor: 'var(--case-border)',
                                  }
                                : undefined
                            }
                            className={`${
                              ret.mute ? 'border-[1.5px] rounded-[2px]' : 'case-drawn-btn'
                            } px-2 py-1 text-[11px] font-mono font-bold cursor-pointer`}
                          >
                            MUTE
                          </button>
                          <button
                            type="button"
                            onClick={() => handlePatchReturn(ret.id, { solo: !ret.solo })}
                            className={`${
                              ret.solo ? 'case-drawn-btn-accent' : 'case-drawn-btn'
                            } px-2 py-1 text-[11px] font-mono font-bold cursor-pointer`}
                          >
                            SOLO
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handlePatchReturn(ret.id, { chainBypassed: !ret.chainBypassed })
                            }
                            style={
                              !ret.chainBypassed
                                ? {
                                    backgroundColor: 'var(--case-ok)',
                                    color: 'var(--case-ok-ink)',
                                    borderColor: 'var(--case-border)',
                                  }
                                : undefined
                            }
                            className={`${
                              ret.chainBypassed ? 'case-drawn-btn' : 'border-[1.5px] rounded-[2px]'
                            } px-2 py-1 text-[11px] font-mono font-bold cursor-pointer`}
                          >
                            {ret.chainBypassed ? 'FX OFF' : 'FX ON'}
                          </button>
                        </div>
                      </div>

                      <div
                        style={{ color: 'var(--case-ink-muted)' }}
                        className="grid grid-cols-2 gap-2 text-[11px] font-mono"
                      >
                        <label>
                          Recibe Bus:
                          <select
                            value={ret.sourceBusId}
                            onChange={(e) => {
                              const next = cloneRouting();
                              const target = next.returns.find((r) => r.id === ret.id);
                              if (target) target.sourceBusId = e.target.value;
                              onChangeRouting(next);
                            }}
                            className="case-select mt-1 w-full px-2 py-1 text-xs"
                          >
                            {routing.buses.map((b) => (
                              <option key={b.id} value={b.id}>
                                {b.label}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          Envía a:
                          <select
                            value={ret.destinationNodeId}
                            onChange={(e) => {
                              const next = cloneRouting();
                              const target = next.returns.find((r) => r.id === ret.id);
                              if (target) target.destinationNodeId = e.target.value;
                              onChangeRouting(next);
                            }}
                            className="case-select mt-1 w-full px-2 py-1 text-xs"
                          >
                            <option value="master-bus">Bus Master L/R</option>
                            {(returnValidDestBusesByRetId.get(ret.id) ?? []).map((b) => (
                              <option key={b.id} value={b.id}>
                                {b.label}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>

                      <div className="grid grid-cols-2 gap-3 text-[11px] font-mono">
                        <div className="flex flex-col gap-1">
                          <div className="flex justify-between items-center">
                            <span style={{ color: 'var(--case-ink-muted)' }}>Volumen</span>
                            <InlineNumericValue
                              value={ret.volume}
                              min={0}
                              max={1.5}
                              ariaLabel={`Volumen ${ret.label}`}
                              displayText={`${Math.round(ret.volume * 100)}%`}
                              formatEditValue={(v) => String(Math.round(v * 100))}
                              parseEditValue={parsePercentToUnit}
                              style={{ color: 'var(--case-accent)' }}
                              className="font-bold text-[11px] px-0.5"
                              inputClassName="w-14 text-[11px]"
                              onCommit={(volume) => handlePatchReturn(ret.id, { volume })}
                            />
                          </div>
                          <LinearFader
                            label={`Volumen ${ret.label}`}
                            ariaLabel={`Volumen ${ret.label}`}
                            value={ret.volume}
                            min={0}
                            max={1.5}
                            step={0.02}
                            defaultValue={1}
                            compact
                            orientation="horizontal"
                            valueDisplayMode="hidden"
                            hideLabel
                            visualStyle={{ hardwareClass: true, accentColor: '#e09a42', fillColor: '#e09a42' }}
                            onChange={(volume) => handlePatchReturn(ret.id, { volume })}
                            onTouchChange={(touched) => {
                              if (touched) beginTouch(`return:${ret.id}:volume`);
                              else endTouch();
                            }}
                          />
                        </div>

                        <div className="flex flex-col gap-1">
                          <div className="flex justify-between items-center">
                            <span style={{ color: 'var(--case-ink-muted)' }}>Panorama</span>
                            <InlineNumericValue
                              value={ret.pan}
                              min={-1}
                              max={1}
                              ariaLabel={`Panorama ${ret.label}`}
                              displayText={formatPanDisplayText(ret.pan)}
                              formatEditValue={formatPanEditValue}
                              parseEditValue={parsePanInput}
                              style={{ color: 'var(--case-accent)' }}
                              className="font-bold text-[11px] px-0.5"
                              inputClassName="w-14 text-[11px]"
                              onCommit={(pan) => handlePatchReturn(ret.id, { pan })}
                            />
                          </div>
                          <LinearFader
                            label={`Panorama ${ret.label}`}
                            ariaLabel={`Panorama ${ret.label}`}
                            value={ret.pan}
                            min={-1}
                            max={1}
                            step={0.05}
                            snapValue={0}
                            defaultValue={0}
                            compact
                            orientation="horizontal"
                            valueDisplayMode="hidden"
                            hideLabel
                            visualStyle={{ hardwareClass: true, accentColor: '#75b8e8', fillColor: '#75b8e8' }}
                            onChange={(pan) => handlePatchReturn(ret.id, { pan })}
                            onTouchChange={(touched) => {
                              if (touched) beginTouch(`return:${ret.id}:pan`);
                              else endTouch();
                            }}
                          />
                        </div>
                      </div>

                      <div
                        style={{ borderColor: 'var(--case-border-muted)' }}
                        className="pt-2 border-t flex flex-col gap-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span style={{ color: 'var(--case-ink-muted)' }} className="text-[11px] font-mono">
                            Inserciones propias del Retorno
                          </span>
                          <span style={{ color: 'var(--case-ink-muted)' }} className="text-[11px] font-mono">
                            Retorno directo (sin efectos externos)
                          </span>
                        </div>

                        {retSlots.map((slot, idx) =>
                          renderSlotEditor(
                            slot,
                            idx,
                            retSlots.length,
                            () => handleReorderTargetList('return', ret.id, idx, -1),
                            () => handleReorderTargetList('return', ret.id, idx, 1),
                            () => {
                              const next = cloneRouting();
                              const target = next.returns.find((r) => r.id === ret.id);
                              if (target) {
                                target.insertSlotIds = target.insertSlotIds.filter(
                                  (id) => id !== slot.id
                                );
                              }
                              cleanupOrphanSlots(next, slot.id);
                              onChangeRouting(next);
                            },
                            ret.channelFormat
                          )
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {tab === 'master' && (
            <div className="flex flex-col gap-4">
              {/* Master Input & Output Stereo Telemetry Meters */}
              <div className="case-panel p-4 flex flex-col gap-3">
                <div
                  style={{ borderColor: 'var(--case-border-muted)' }}
                  className="flex flex-wrap items-center justify-between gap-2 border-b pb-2"
                >
                  <div>
                    <h3 className="text-sm font-display font-bold">
                      Medidores Estéreo del Bus Master (Entrada vs Salida)
                    </h3>
                    <p style={{ color: 'var(--case-ink-muted)' }} className="text-[11px] font-mono">
                      Preservación de imagen estéreo L/R en cadena de masterización y protección anti-clipping.
                    </p>
                  </div>
                </div>

                <RoutingMasterTelemetryMeters
                  telemetry={telemetry}
                  subscribeLiveTelemetry={subscribeLiveTelemetry}
                />
              </div>

              {/* Master Serial Insert Chain */}
              <div className="case-panel p-4 flex flex-col gap-3">
                <div
                  style={{ borderColor: 'var(--case-border-muted)' }}
                  className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b"
                >
                  <div>
                    <h3 className="text-sm font-display font-bold">
                      Cadena de Inserciones del Bus Master (Estéreo)
                    </h3>
                    <p style={{ color: 'var(--case-ink-muted)' }} className="text-xs font-mono mt-0.5">
                      Slots en paso directo (bypass) — sin efectos externos activos.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleToggleInsertChainBypass('master:master-bus')}
                      style={
                        !masterConn?.chainBypassed
                          ? {
                              backgroundColor: 'var(--case-ok)',
                              color: 'var(--case-ok-ink)',
                              borderColor: 'var(--case-border)',
                            }
                          : undefined
                      }
                      className={`${
                        masterConn?.chainBypassed ? 'case-drawn-btn' : 'border-[1.5px] rounded-[3px]'
                      } px-2.5 py-1.5 text-[11px] font-mono font-bold cursor-pointer whitespace-nowrap`}
                    >
                      {masterConn?.chainBypassed ? 'CADENA MASTER BYPASSED' : 'CADENA MASTER ACTIVA'}
                    </button>

                    <span
                      style={{ color: 'var(--case-ink-muted)' }}
                      className="text-[11px] font-mono"
                    >
                      Bus Master directo (sin efectos externos)
                    </span>
                  </div>
                </div>

                {masterSlots.length === 0 ? (
                  <p style={{ color: 'var(--case-ink-muted)' }} className="text-xs font-mono py-3">
                    Sin procesadores en el Master. Seleccioná cualquier procesador arriba para añadirlo en serie.
                  </p>
                ) : (
                  <div className="flex flex-col gap-2.5">
                    {masterSlots.map((slot, idx) =>
                      renderSlotEditor(
                        slot,
                        idx,
                        masterSlots.length,
                        () => handleReorderInsertPointSlot('master:master-bus', idx, -1),
                        () => handleReorderInsertPointSlot('master:master-bus', idx, 1),
                        () => handleRemoveSlotFromInsertPoint('master:master-bus', slot.id),
                        'stereo'
                      )
                    )}
                  </div>
                )}
              </div>

              {/* Print / Render Behavior Flags */}
              <div className="case-panel p-4 flex flex-col gap-2">
                <h3 className="text-sm font-display font-bold">
                  Opciones de Impresión (Mixdown &amp; Grabación)
                </h3>
                <p style={{ color: 'var(--case-ink-muted)' }} className="text-xs font-mono">
                  Controla qué etapas del ruteo universal se imprimen en la salida Master/Mixdown y en la grabación a cinta.
                </p>
                <div className="flex flex-wrap gap-4 pt-1 text-xs font-mono">
                  {[
                    {
                      key: 'printReturnsToMixdown' as const,
                      label: 'Imprimir Retornos FX en Mixdown',
                    },
                    {
                      key: 'printMasterInsertsToMixdown' as const,
                      label: 'Imprimir Inserts Master en Mixdown',
                    },
                    {
                      key: 'printChannelInsertsToRecord' as const,
                      label: 'Imprimir Inserts de Canal al Grabar',
                    },
                  ].map((item) => {
                    const checked = routing.outputConfig ? routing.outputConfig[item.key] !== false : true;
                    return (
                      <label key={item.key} className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            const next = cloneRouting();
                            next.outputConfig = {
                              printReturnsToMixdown:
                                next.outputConfig?.printReturnsToMixdown !== false,
                              printMasterInsertsToMixdown:
                                next.outputConfig?.printMasterInsertsToMixdown !== false,
                              printChannelInsertsToRecord:
                                next.outputConfig?.printChannelInsertsToRecord !== false,
                              [item.key]: e.target.checked,
                            };
                            onChangeRouting(next);
                          }}
                        />
                        <span>{item.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
