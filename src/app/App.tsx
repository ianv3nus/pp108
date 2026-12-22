import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  getSessionSampleRateInfo,
  resolveSessionSampleRate,
  type SessionSampleRate,
} from '../audio/AudioStandard';
import {
  buildProjectSaveArtifactsAsync,
  deleteLocalProjectRecord,
  getLocalProjectRecord,
  listLocalProjectRecords,
  openProjectFromDirectory,
  parsePortableProjectBundle,
  pickProjectDirectoryWithBrowserUi,
  ProjectAutosaveCoordinator,
  type ProjectDirectoryAdapter,
  type ProjectOpenInspection,
  ProjectSaveIncrementalCache,
  saveLocalProjectRecord,
  saveProjectCopyToDirectory,
  saveProjectToDirectory,
  serializePortableProjectBundleAsync,
  type StoredLocalProjectRecord,
} from '../session/ProjectManager';
import type { CassetteLengthCode } from '../cassette/CassetteFormat';
import type { ActiveProjectUiState, ProjectDialogMode } from '../ui/dialogs/ProjectManagerDialog';
import {
  AudioEngine,
  EngineLiveTelemetry,
  EngineUiSnapshot,
} from '../engine/AudioEngine';
import {
  DEFAULT_PERFORMANCE_PROFILE,
  isPerformanceProfileId,
  type PerformanceProfileId,
} from '../engine/PerformanceProfile';
import {
  FostexMeterMode,
  FostexPhonesSource,
  MachineId,
  MonitoringMode,
  RecordingMode,
  TrackRecordState,
} from '../machines/Machine';
import {
  formatChronologicalMachineMenuLabel,
  listRegisteredMachinesWithExpansions,
} from '../machines/MachineRegistry';
import { resolveEqualizerModuleConfig } from '../machines/HardwareModuleCatalog';
import { defaultRomRegistry } from '../machines/rom/RomRegistry';
import type { InitialRomMachineId } from '../machines/rom/RomTypes';
import { ChannelMixerState, isExternalChannelInput } from '../session/Session';
import {
  getDefaultParamsForRoute,
  getProcessorDescriptor,
  isProcessorCompatibleWithFormat,
  UniversalProcessorType,
} from '../dsp/effects/UniversalProcessorCatalog';
import {
  cloneUniversalRoutingConfig,
  ProcessorRackSlotConfig,
  SendInsertTap,
  SignalChannelFormat,
  UniversalRoutingGraphConfig,
} from '../routing/UniversalRoutingTypes';
import { ensureThreeChannelInsertSlots } from '../routing/UniversalRoutingEngine';
import { TAPE_PROFILES, TapeFormulationId } from '../dsp/tape/TapeProfiles';
import { CassetteBay244 } from '../ui/cassette/CassetteBay244';
import { UiDragCoalesceProvider } from '../ui/controls/UiDragCoalesceContext';
import { MeterBridge244 } from '../ui/meters/MeterBridge244';
import { ChannelStrip244 } from '../ui/mixer/ChannelStrip244';
import { MasterCuePanel244 } from '../ui/mixer/MasterCuePanel244';
import { TransportPanel244 } from '../ui/transport/TransportPanel244';
import {
  AudioImportAssignmentDialog,
  type ChannelAudioImportDialogState,
} from '../ui/dialogs/AudioImportAssignmentDialog';

import type { CassetteSessionDialogTab } from '../ui/dialogs/CassetteSessionDialog';
import {
  type AutomationMode,
  type AutomationTargetKey,
  describeAutomationTarget,
  parseChannelNumberFromTarget,
} from '../session/CaseAutomation';
import {
  CaseMidiControllerBridge,
  CaseMidiControllerStatus,
  CaseMidiControlTarget,
} from '../midi/MidiControllerBridge';
import {
  loadMidiPersistedConfig,
  saveMidiPersistedConfig,
} from '../midi/MidiPersistence';
import {
  areChannelRoutingFieldsEqual,
  areSlotListsEqual,
  createUiSnapshot,
  deepValueEqual,
  patchSnapshotLiveTransport,
  patchSnapshotOverloadLeds,
  reconcileUiSnapshot,
} from './snapshotReconciler';
import { createUiLiveTelemetrySubscriber } from './useUiLiveTelemetry';
import {
  useInputSignalFeed,
  type ChannelInputSignalSubscriber,
} from './useInputSignalFeed';
import { ChannelInputSignalDot } from '../ui/meters/ChannelInputSignalDot';
import {
  createDefaultMixerBayState,
  normalizeMixerBayState,
  selectMixerForRecorder,
  serializeMixerBayState,
  type MixerBaySessionState,
  type MixerSwitchResult,
} from '../machines/modular/MixerBaySession';
import type { RegisteredMixerId } from '../machines/modular/MixerRegistry';
import { MixerBaySlotSelector } from '../ui/modular/MixerBaySlotSelector';
import { CaseErrorBoundary } from '../ui/common/CaseErrorBoundary';
import { ViewportFitFrame } from '../ui/common/ViewportFitFrame';
import { getSafeLocalStorage } from '../utils/safeBrowserStorage';

const BounceDialog = React.lazy(() =>
  import('../ui/dialogs/BounceDialog').then((m) => ({ default: m.BounceDialog }))
);
const CaseAutomationDialog = React.lazy(() =>
  import('../ui/automation/CaseAutomationDialog').then((m) => ({ default: m.CaseAutomationDialog }))
);
const CassetteSessionDialog = React.lazy(() =>
  import('../ui/dialogs/CassetteSessionDialog').then((m) => ({ default: m.CassetteSessionDialog }))
);
const ConfirmFourChEraseModal = React.lazy(() =>
  import('../ui/dialogs/ConfirmFourChEraseModal').then((m) => ({ default: m.ConfirmFourChEraseModal }))
);
const MixdownDialog = React.lazy(() =>
  import('../ui/dialogs/MixdownDialog').then((m) => ({ default: m.MixdownDialog }))
);
const TechnicalAuditDialog = React.lazy(() =>
  import('../ui/dialogs/TechnicalAuditDialog').then((m) => ({ default: m.TechnicalAuditDialog }))
);
const UniversalRoutingDialog = React.lazy(() =>
  import('../ui/dialogs/UniversalRoutingDialog').then((m) => ({ default: m.UniversalRoutingDialog }))
);
const ConnectionDiagnosticDialog = React.lazy(() =>
  import('../ui/dialogs/ConnectionDiagnosticDialog').then((m) => ({
    default: m.ConnectionDiagnosticDialog,
  }))
);
const MidiControllerDialog = React.lazy(() =>
  import('../ui/dialogs/MidiControllerDialog').then((m) => ({
    default: m.MidiControllerDialog,
  }))
);
const ProjectManagerDialog = React.lazy(() =>
  import('../ui/dialogs/ProjectManagerDialog').then((m) => ({
    default: m.ProjectManagerDialog,
  }))
);
const PreampEqManagerDialog = React.lazy(() =>
  import('../ui/components/PreampEqManagerDialog').then((m) => ({
    default: m.PreampEqManagerDialog,
  }))
);
const UniversalModulesManagerDialog = React.lazy(() =>
  import('../ui/components/UniversalModulesManagerDialog').then((m) => ({
    default: m.UniversalModulesManagerDialog,
  }))
);
const CompactCassetteLibraryModal = React.lazy(() =>
  import('../ui/dialogs/CompactCassetteLibraryModal').then((m) => ({
    default: m.CompactCassetteLibraryModal,
  }))
);
const MixerBayModal = React.lazy(() =>
  import('../ui/modular/MixerBayModal').then((m) => ({
    default: m.MixerBayModal,
  }))
);


const HardwareInterfaceFallback: React.FC<{ machineLabel: string }> = ({
  machineLabel,
}) => (
  <div
    data-testid="hardware-interface-loading-fallback"
    style={{
      backgroundColor: 'var(--case-panel-2)',
      color: 'var(--case-ink-muted)',
      borderColor: 'var(--case-border)',
    }}
    className="flex-1 min-h-[340px] flex items-center justify-center px-4 py-8 font-mono text-[11px] tracking-[0.08em] uppercase"
  >
    <div
      style={{
        backgroundColor: 'var(--case-well)',
        borderColor: 'var(--case-border)',
        color: 'var(--case-well-ink)',
      }}
      className="px-4 py-2.5 border rounded-[3px] flex items-center gap-2.5"
    >
      <span
        style={{ backgroundColor: 'var(--case-accent)' }}
        className="w-2 h-2 rounded-full shrink-0"
      />
      <span>Cargando panel · {machineLabel}</span>
    </div>
  </div>
);

type MobileModuleTab = 'mixer' | 'transport' | 'master' | 'fx';

interface FostexFrontJackButtonProps {
  channel: ChannelMixerState;
  channelIndex: number;
  subscribeChannelInputSignal: ChannelInputSignalSubscriber;
  onChange: (next: ChannelMixerState) => void;
}

const FostexFrontJackButton: React.FC<FostexFrontJackButtonProps> = React.memo(
  ({ channel, channelIndex, subscribeChannelInputSignal, onChange }) => {
    const micLineActive = channel.inputSelect === 'mic-line';
    const handleClick = useCallback(() => {
      onChange({
        ...channel,
        inputSelect: micLineActive ? 'tape' : 'mic-line',
      });
    }, [channel, micLineActive, onChange]);

    return (
      <button
        type="button"
        onClick={handleClick}
        title={`Conector frontal 1/4" MIC/LINE IN ${channel.id} (50 kΩ) — Clic para conmutar MIC/LINE ↔ TAPE`}
        className="flex items-center justify-center gap-1.5 py-0 rounded-[2px] cursor-pointer"
      >
        <ChannelInputSignalDot
          channelIndex={channelIndex}
          disabled={!micLineActive}
          subscribeChannelInputSignal={subscribeChannelInputSignal}
          outerClassName="w-3.5 h-3.5 rounded-full border-[2px] bg-[#0b0c0e] flex items-center justify-center shrink-0"
          outerActiveBorderColor="var(--case-ok)"
          outerIdleBorderColor={micLineActive ? 'var(--case-accent)' : '#6b7280'}
          className="w-1.5 h-1.5 rounded-full"
          activeBackgroundColor="var(--case-ok)"
          idleBackgroundColor={micLineActive ? 'var(--case-accent)' : '#1f2329'}
        />
        <span
          style={{
            color: micLineActive
              ? 'var(--case-face-ink)'
              : 'var(--case-face-ink-muted)',
          }}
          className="font-bold tracking-wider whitespace-nowrap"
        >
          IN {channel.id} MIC/LINE
        </span>
      </button>
    );
  }
);

const PERFORMANCE_PROFILE_STORAGE_KEY = 'case.audio.performanceProfile.v1';

function loadPersistedPerformanceProfile(): PerformanceProfileId {
  const storage = getSafeLocalStorage();
  if (!storage) {
    return DEFAULT_PERFORMANCE_PROFILE;
  }
  try {
    const raw = storage.getItem(PERFORMANCE_PROFILE_STORAGE_KEY);
    return isPerformanceProfileId(raw) ? raw : DEFAULT_PERFORMANCE_PROFILE;
  } catch {
    return DEFAULT_PERFORMANCE_PROFILE;
  }
}

function savePersistedPerformanceProfile(profile: PerformanceProfileId): void {
  const storage = getSafeLocalStorage();
  if (!storage) return;
  try {
    storage.setItem(PERFORMANCE_PROFILE_STORAGE_KEY, profile);
  } catch {
    // Ignore storage quota or privacy mode errors
  }
}

export const App: React.FC = () => {
  const engineRef = useRef<AudioEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new AudioEngine(undefined, {
      machineId: 'teac-144',
      performanceProfile: loadPersistedPerformanceProfile(),
    });
  }
  const engine = engineRef.current;

  const [snapshot, setSnapshot] = useState<EngineUiSnapshot>(() =>
    createUiSnapshot(engine.getSnapshot())
  );
  const snapshotRef = useRef<EngineUiSnapshot>(snapshot);
  snapshotRef.current = snapshot;
  const [mobileTab, setMobileTab] = useState<MobileModuleTab>('mixer');
  const [isCompactMobileViewport, setIsCompactMobileViewport] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 1023px)');
    const syncViewport = () => setIsCompactMobileViewport(Boolean(mq.matches));
    syncViewport();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', syncViewport);
      return () => mq.removeEventListener('change', syncViewport);
    }
    return undefined;
  }, []);
  const [recordingError, setRecordingError] = useState<string | null>(null);

  const [confirmEraseState, setConfirmEraseState] = useState<{
    open: boolean;
    message: string;
    pendingAction: 'record' | 'ready' | 'punch';
  }>({ open: false, message: '', pendingAction: 'record' });

  const [openDialog, setOpenDialog] = useState<
    | null
    | 'cassettes'
    | 'bounce'
    | 'mixdown'
    | 'audit'
    | 'routing'
    | 'diagnostics'
    | 'automation'
    | 'midi'
    | 'projects'
    | 'components'
    | 'universalModules'
    | 'cassetteLibrary'
    | 'mixerBay'
  >(null);
  const mixerBayState = useMemo<MixerBaySessionState>(() => {
    const sessionBay = snapshot.session.machineExtensions?.mixerBay;
    if (sessionBay) {
      const normalized = normalizeMixerBayState(sessionBay);
      if (
        (snapshot.session.machineId === 'aria-r504' ||
          snapshot.session.machineId === 'yamaha-mt44') &&
        normalized.activeRecorderId !== snapshot.session.machineId
      ) {
        const isAuthorizedCrossMixer =
          normalized.activeMixerId === 'mtr-642' ||
          normalized.activeMixerId === 'yamaha-mm30';
        const nextActiveMixerId =
          snapshot.session.machineId === 'yamaha-mt44'
            ? isAuthorizedCrossMixer
              ? normalized.activeMixerId
              : 'yamaha-mm30'
            : normalized.activeMixerId === null || isAuthorizedCrossMixer
            ? normalized.activeMixerId
            : null;
        return normalizeMixerBayState({
          ...normalized,
          activeRecorderId: snapshot.session.machineId,
          activeMixerId: nextActiveMixerId,
          activeConnectionProfileId: null,
        });
      }
      return normalized;
    }
    if (snapshot.session.machineId === 'aria-r504') {
      const base = createDefaultMixerBayState('aria-r504');
      return normalizeMixerBayState({
        ...base,
        ariaR504State: (snapshot.session.machineExtensions as any)?.['aria-r504'] ?? (base as any).ariaR504State,
      });
    }
    if (snapshot.session.machineId === 'yamaha-mt44') {
      const legacyMm30 = (snapshot.session.machineExtensions as any)?.['yamaha-mt44']?.mm30;
      const base = createDefaultMixerBayState('yamaha-mt44');
      return normalizeMixerBayState({
        ...base,
        yamahaMm30State: legacyMm30 ?? (base as any).yamahaMm30State,
      });
    }
    return createDefaultMixerBayState(snapshot.session.machineId);
  }, [
    snapshot.session.machineExtensions?.mixerBay,
    snapshot.session.machineExtensions?.['aria-r504'],
    snapshot.session.machineExtensions?.['yamaha-mt44'],
    snapshot.session.machineId,
  ]);
  const [mixerBayInitialView, setMixerBayInitialView] = useState<'bay' | 'r504' | 'mtr642' | 'mm30' | 'dual'>('bay');
  const [mixerBayNotice, setMixerBayNotice] = useState<string | null>(null);
  const refreshSnapshotRef = useRef<() => void>(() => {});
  const handleUpdateMixerBayState = useCallback(
    (next: MixerBaySessionState): MixerSwitchResult => {
      const res = engine.applyMixerBayChange(next);
      if (res.accepted) {
        if (
          (res.state.resolutionStatus as string) === 'ok' ||
          res.state.resolutionStatus === 'detached'
        ) {
          try {
            getSafeLocalStorage()?.setItem(
              'case.mixerBay.v1',
              serializeMixerBayState(res.state)
            );
          } catch {
            // ignore storage errors
          }
        }
        refreshSnapshotRef.current();
      }
      return res;
    },
    [engine]
  );
  const handleSelectMixerFromMainWorkspace = useCallback(
    (mixerId: RegisteredMixerId | null) => {
      const guard = engine.getMixerExchangeGuardContext();
      const attempt = selectMixerForRecorder(mixerBayState, mixerId, guard);
      if (!attempt.accepted) {
        setMixerBayNotice(attempt.reason);
        return;
      }
      const applied = handleUpdateMixerBayState(attempt.state);
      setMixerBayNotice(applied.accepted ? null : applied.reason);
    },
    [engine, mixerBayState, handleUpdateMixerBayState]
  );
  useEffect(() => {
    setMixerBayNotice(null);
  }, [snapshot.session.machineId]);
  const [componentManagerChannel, setComponentManagerChannel] = useState<number>(0);
  const openDialogRef = useRef(openDialog);
  openDialogRef.current = openDialog;
  const [projectDialogMode, setProjectDialogMode] = useState<ProjectDialogMode>('new');
  const [cassetteDialogInitialTab, setCassetteDialogInitialTab] =
    useState<CassetteSessionDialogTab>('cassettes');
  const [importDialogState, setImportDialogState] =
    useState<ChannelAudioImportDialogState | null>(null);
  const [diagnosticsTick, setDiagnosticsTick] = useState(0);

  const projectDirectoryAdapterRef = useRef<ProjectDirectoryAdapter | null>(null);
  const autosaveCoordinatorRef = useRef<ProjectAutosaveCoordinator | null>(null);
  if (!autosaveCoordinatorRef.current) {
    autosaveCoordinatorRef.current = new ProjectAutosaveCoordinator();
  }
  const autosaveCoordinator = autosaveCoordinatorRef.current;
  const [localProjects, setLocalProjects] = useState<StoredLocalProjectRecord[]>([]);
  const [lastProjectInspection, setLastProjectInspection] = useState<ProjectOpenInspection | null>(null);
  const [activeProject, setActiveProject] = useState<ActiveProjectUiState>(() => ({
    projectId: `proj-init-${Date.now()}`,
    name: snapshot.session.productionMetadata?.title || 'Sesión TEAC 144 (1979)',
    storageMode: 'indexeddb',
    directoryName: null,
    autosaveEnabled: true,
    dirty: false,
    lastSavedAtIso: null,
    lastBackupAtIso: null,
    lastBackupStatusNote: null,
  }));
  const activeProjectRef = useRef(activeProject);
  activeProjectRef.current = activeProject;

  useEffect(() => {
    if (openDialog !== 'diagnostics') return;
    void engine.ensureAudioInputDevices();
    const timer = window.setInterval(() => {
      setDiagnosticsTick((t) => t + 1);
    }, 250);
    return () => window.clearInterval(timer);
  }, [engine, openDialog]);

  const activeDragTokensRef = useRef<Set<object>>(new Set());
  const activeAutomationTouchesRef = useRef<Set<string>>(new Set());
  const pendingContinuousRefreshRef = useRef(false);
  const continuousRefreshTimerRef = useRef<number | null>(null);

  const isContinuousDragActive = useCallback(
    () => activeDragTokensRef.current.size > 0 || activeAutomationTouchesRef.current.size > 0,
    []
  );

  const clearContinuousRefreshTimer = useCallback(() => {
    if (continuousRefreshTimerRef.current !== null) {
      window.clearTimeout(continuousRefreshTimerRef.current);
      continuousRefreshTimerRef.current = null;
    }
  }, []);

  const refreshSnapshot = useCallback(() => {
    clearContinuousRefreshTimer();
    pendingContinuousRefreshRef.current = false;
    setSnapshot((prev) => reconcileUiSnapshot(prev, engine.getSnapshot()));
    autosaveCoordinator.markDirty();
    setActiveProject((prev) => (prev.dirty ? prev : { ...prev, dirty: true }));
  }, [autosaveCoordinator, clearContinuousRefreshTimer, engine]);
  refreshSnapshotRef.current = refreshSnapshot;

  const flushContinuousRefresh = useCallback(() => {
    clearContinuousRefreshTimer();
    if (!pendingContinuousRefreshRef.current) return;
    refreshSnapshot();
  }, [clearContinuousRefreshTimer, refreshSnapshot]);

  const scheduleContinuousRefresh = useCallback(() => {
    if (!isContinuousDragActive()) {
      refreshSnapshot();
      return;
    }
    pendingContinuousRefreshRef.current = true;
    if (typeof window !== 'undefined' && continuousRefreshTimerRef.current === null) {
      continuousRefreshTimerRef.current = window.setTimeout(() => {
        continuousRefreshTimerRef.current = null;
        if (pendingContinuousRefreshRef.current) {
          setSnapshot((prev) => reconcileUiSnapshot(prev, engine.getSnapshot()));
        }
      }, 50);
    }
  }, [engine, isContinuousDragActive, refreshSnapshot]);

  const uiDragCoalesceValue = useMemo(
    () => ({
      beginDrag: (token: object) => {
        activeDragTokensRef.current.add(token);
      },
      endDrag: (token: object) => {
        if (!activeDragTokensRef.current.delete(token)) return;
        if (!isContinuousDragActive()) {
          flushContinuousRefresh();
        }
      },
    }),
    [flushContinuousRefresh, isContinuousDragActive]
  );

  useEffect(() => {
    return () => {
      clearContinuousRefreshTimer();
    };
  }, [clearContinuousRefreshTimer]);

  const continuousMidiRefreshRafRef = useRef<number | null>(null);
  const scheduleContinuousMidiRefresh = useCallback(() => {
    if (typeof requestAnimationFrame !== 'function') {
      refreshSnapshot();
      return;
    }
    if (continuousMidiRefreshRafRef.current !== null) return;
    continuousMidiRefreshRafRef.current = requestAnimationFrame(() => {
      continuousMidiRefreshRafRef.current = null;
      refreshSnapshot();
    });
  }, [refreshSnapshot]);

  const refreshLocalProjects = useCallback(async () => {
    try {
      const list = await listLocalProjectRecords();
      setLocalProjects(list);
    } catch {
      // ignore if IndexedDB unavailable
    }
  }, []);

  const handleSaveCurrentProject = useCallback(
    async (options?: {
      createBackup?: boolean;
      pickDirectoryIfUnlinked?: boolean;
      reason?: 'manual' | 'autosave' | 'lifecycle';
    }) => {
      await autosaveCoordinator.requestSave(
        async ({ capturedRevision, options: runOpts, incrementalCache, isCurrentEpoch }) => {
          const proj = activeProjectRef.current;
          let dirAdapter = projectDirectoryAdapterRef.current;
          if (runOpts.pickDirectoryIfUnlinked && !dirAdapter) {
            dirAdapter = await pickProjectDirectoryWithBrowserUi();
            if (!isCurrentEpoch()) return;
            if (dirAdapter) {
              projectDirectoryAdapterRef.current = dirAdapter;
            }
          }

          const snap = engine.getSnapshot();
          const pcm = await engine.getTrackPcmBuffers();
          if (!isCurrentEpoch()) return;

          const payload = {
            projectId: proj.projectId,
            name: proj.name,
            machineId: snap.machineProfile.machineId,
            sampleRate: resolveSessionSampleRate(snap.session.sampleRate),
            storageMode: dirAdapter ? ('directory' as const) : ('indexeddb' as const),
            autosaveEnabled: proj.autosaveEnabled,
            lastBackupId: incrementalCache.lastBackupId,
            lastBackupContentHash: incrementalCache.lastBackupContentHash,
            session: snap.session,
            cassette: snap.cassette,
            secondaryCassette: engine.getSecondaryCassetteBundle(),
            trackBuffers: pcm.tracks,
            tapeInstanceId: pcm.tapeInstanceId,
            trackRevisions: pcm.trackRevisions,
            incrementalCache,
            detectedDevices: snap.audioInputDevices,
            createBackup: runOpts.createBackup ?? true,
            shouldAbort:
              runOpts.reason === 'autosave'
                ? () => engine.isTransportActiveOrRecording() || !isCurrentEpoch()
                : undefined,
          };

          let backupCreated = false;
          let skippedDuplicateBackup = false;
          let savedAtIso = new Date().toISOString();

          if (dirAdapter) {
            const res = await saveProjectToDirectory(dirAdapter, payload);
            if (!isCurrentEpoch()) return;
            backupCreated = res.backupCreated;
            skippedDuplicateBackup = res.skippedDuplicateBackup;
            savedAtIso = res.manifest.updatedAtIso;
          }

          const localRes = await saveLocalProjectRecord(payload);
          if (!isCurrentEpoch()) return;
          if (!dirAdapter) {
            backupCreated = localRes.backupCreated;
            skippedDuplicateBackup = localRes.skippedDuplicateBackup;
            savedAtIso = localRes.record.updatedAtIso;
          }

          const dirtyAfterWrite =
            autosaveCoordinator.getStatus().mutationRevision !== capturedRevision;

          setActiveProject((prev) => ({
            ...prev,
            storageMode: dirAdapter ? 'directory' : 'indexeddb',
            directoryName: dirAdapter?.name ?? prev.directoryName,
            dirty: dirtyAfterWrite,
            lastSavedAtIso: savedAtIso,
            lastBackupAtIso: backupCreated ? savedAtIso : prev.lastBackupAtIso,
            lastBackupStatusNote: backupCreated
              ? `Respaldo creado (${new Date(savedAtIso).toLocaleTimeString()})`
              : skippedDuplicateBackup
                ? 'Sin cambios desde el último respaldo (duplicado evitado)'
                : prev.lastBackupStatusNote,
          }));
          await refreshLocalProjects();
        },
        options,
        () => engine.isTransportActiveOrRecording()
      );
      setActiveProject((prev) => {
        const coordinatorDirty = autosaveCoordinator.isDirty();
        return prev.dirty === coordinatorDirty ? prev : { ...prev, dirty: coordinatorDirty };
      });
    },
    [autosaveCoordinator, engine, refreshLocalProjects]
  );

  useEffect(() => {
    if (!activeProject.autosaveEnabled) return;
    const timer = window.setInterval(() => {
      if (!activeProjectRef.current.dirty && !autosaveCoordinator.isDirty()) return;
      if (engine.isTransportActiveOrRecording()) return;
      if (autosaveCoordinator.isSaving()) return;
      void handleSaveCurrentProject({
        createBackup: true,
        pickDirectoryIfUnlinked: false,
        reason: 'autosave',
      }).catch(() => {});
    }, 30000);
    return () => window.clearInterval(timer);
  }, [activeProject.autosaveEnabled, autosaveCoordinator, engine, handleSaveCurrentProject]);

  const wasTransportBusyForAutosaveRef = useRef(false);
  const deferredRecoveryTimerRef = useRef<number | null>(null);
  const isTransportBusyForAutosave =
    snapshot.session.transport.state !== 'STOP' &&
    snapshot.session.transport.state !== 'PAUSE';

  useEffect(() => {
    const wasBusy = wasTransportBusyForAutosaveRef.current;
    wasTransportBusyForAutosaveRef.current = isTransportBusyForAutosave;
    if (isTransportBusyForAutosave) {
      if (deferredRecoveryTimerRef.current !== null) {
        window.clearTimeout(deferredRecoveryTimerRef.current);
        deferredRecoveryTimerRef.current = null;
      }
      return;
    }
    if (!activeProject.autosaveEnabled) return;
    if (!wasBusy && !autosaveCoordinator.hasDeferredAutosave()) return;
    if (!autosaveCoordinator.hasDeferredAutosave() && !autosaveCoordinator.isDirty()) return;
    if (deferredRecoveryTimerRef.current !== null) {
      window.clearTimeout(deferredRecoveryTimerRef.current);
    }
    deferredRecoveryTimerRef.current = window.setTimeout(() => {
      deferredRecoveryTimerRef.current = null;
      if (engine.isTransportActiveOrRecording() || autosaveCoordinator.isSaving()) return;
      if (!autosaveCoordinator.hasDeferredAutosave() && !autosaveCoordinator.isDirty()) return;
      void handleSaveCurrentProject({
        createBackup: true,
        pickDirectoryIfUnlinked: false,
        reason: 'autosave',
      }).catch(() => {});
    }, 180);
    return () => {
      if (deferredRecoveryTimerRef.current !== null) {
        window.clearTimeout(deferredRecoveryTimerRef.current);
        deferredRecoveryTimerRef.current = null;
      }
    };
  }, [
    activeProject.autosaveEnabled,
    autosaveCoordinator,
    engine,
    handleSaveCurrentProject,
    isTransportBusyForAutosave,
  ]);

  const handleCreateNewProject = useCallback(
    async (params: {
      name: string;
      machineId: MachineId;
      sampleRate: SessionSampleRate;
      formulationId: TapeFormulationId;
      lengthCode: CassetteLengthCode;
      seedDemo: boolean;
      pickDirectory: boolean;
    }) => {
      let chosenDir: ProjectDirectoryAdapter | null = null;
      if (params.pickDirectory) {
        chosenDir = await pickProjectDirectoryWithBrowserUi();
      }
      projectDirectoryAdapterRef.current = chosenDir;

      await engine.createNewProjectSession({
        name: params.name,
        machineId: params.machineId,
        sampleRate: params.sampleRate,
        formulationId: params.formulationId,
        lengthCode: params.lengthCode,
        seedDemo: params.seedDemo,
        preserveHardwareRouting: true,
      });

      const nextId = `proj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      autosaveCoordinator.resetForProject(nextId, false);
      setLastProjectInspection(null);
      const nextProjState: ActiveProjectUiState = {
        projectId: nextId,
        name: params.name,
        storageMode: chosenDir ? 'directory' : 'indexeddb',
        directoryName: chosenDir?.name ?? null,
        autosaveEnabled: true,
        dirty: false,
        lastSavedAtIso: null,
        lastBackupAtIso: null,
        lastBackupStatusNote: null,
      };
      setActiveProject(nextProjState);
      activeProjectRef.current = nextProjState;
      setSnapshot((prev) => reconcileUiSnapshot(prev, engine.getSnapshot()));
      await handleSaveCurrentProject({
        createBackup: true,
        pickDirectoryIfUnlinked: false,
        reason: 'lifecycle',
      });
    },
    [autosaveCoordinator, engine, handleSaveCurrentProject]
  );

  const handleSaveProjectCopy = useCallback(
    async (newName: string, useDirectory: boolean) => {
      const snap = engine.getSnapshot();
      const pcm = await engine.getTrackPcmBuffers();
      const basePayload = {
        name: newName,
        machineId: snap.machineProfile.machineId,
        sampleRate: resolveSessionSampleRate(snap.session.sampleRate),
        storageMode: useDirectory ? ('directory' as const) : ('indexeddb' as const),
        autosaveEnabled: activeProjectRef.current.autosaveEnabled,
        session: snap.session,
        cassette: snap.cassette,
        secondaryCassette: engine.getSecondaryCassetteBundle(),
        trackBuffers: pcm.tracks,
        tapeInstanceId: pcm.tapeInstanceId,
        trackRevisions: pcm.trackRevisions,
        detectedDevices: snap.audioInputDevices,
        createBackup: true,
      };
      if (useDirectory) {
        const targetDir = await pickProjectDirectoryWithBrowserUi();
        if (!targetDir) return;
        await saveProjectCopyToDirectory(targetDir, { ...basePayload, newName });
      }
      const copyId = `proj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      await saveLocalProjectRecord({
        ...basePayload,
        incrementalCache: new ProjectSaveIncrementalCache(),
        projectId: copyId,
      });
      await refreshLocalProjects();
    },
    [engine, refreshLocalProjects]
  );

  const handleOpenProjectFromDirectory = useCallback(async () => {
    const adapter = await pickProjectDirectoryWithBrowserUi();
    if (!adapter) return;
    await engine.ensureAudioInputDevices().catch(() => {});
    const { inspection, trackBuffers } = await openProjectFromDirectory(
      adapter,
      engine.listAudioInputDevices()
    );
    await engine.openProjectState({
      manifest: inspection.manifest,
      trackBuffers,
    });
    projectDirectoryAdapterRef.current = adapter;
    autosaveCoordinator.resetForProject(inspection.manifest.projectId, false);
    autosaveCoordinator.incrementalCache.lastBackupId = inspection.manifest.lastBackupId;
    autosaveCoordinator.incrementalCache.lastBackupContentHash =
      inspection.manifest.lastBackupContentHash;
    setLastProjectInspection(inspection);
    const nextProjState: ActiveProjectUiState = {
      projectId: inspection.manifest.projectId,
      name: inspection.manifest.name,
      storageMode: 'directory',
      directoryName: adapter.name,
      autosaveEnabled: inspection.manifest.autosaveEnabled ?? true,
      dirty: false,
      lastSavedAtIso: inspection.manifest.updatedAtIso,
      lastBackupAtIso: inspection.availableBackups[inspection.availableBackups.length - 1]?.createdAtIso ?? null,
      lastBackupStatusNote: `${inspection.availableBackups.length} respaldo(s) en carpeta`,
    };
    setActiveProject(nextProjState);
    activeProjectRef.current = nextProjState;
    setSnapshot((prev) => reconcileUiSnapshot(prev, engine.getSnapshot()));
  }, [autosaveCoordinator, engine]);

  const handleImportPortableProject = useCallback(
    async (file: File) => {
      const text = await file.text();
      await engine.ensureAudioInputDevices().catch(() => {});
      const { inspection, trackBuffers } = parsePortableProjectBundle(
        text,
        engine.listAudioInputDevices()
      );
      await engine.openProjectState({
        manifest: inspection.manifest,
        trackBuffers,
      });
      projectDirectoryAdapterRef.current = null;
      autosaveCoordinator.resetForProject(inspection.manifest.projectId, false);
      autosaveCoordinator.incrementalCache.lastBackupId = inspection.manifest.lastBackupId;
      autosaveCoordinator.incrementalCache.lastBackupContentHash =
        inspection.manifest.lastBackupContentHash;
      setLastProjectInspection(inspection);
      const nextProjState: ActiveProjectUiState = {
        projectId: inspection.manifest.projectId,
        name: inspection.manifest.name,
        storageMode: 'indexeddb',
        directoryName: null,
        autosaveEnabled: inspection.manifest.autosaveEnabled ?? true,
        dirty: false,
        lastSavedAtIso: inspection.manifest.updatedAtIso,
        lastBackupAtIso: null,
        lastBackupStatusNote: 'Importado desde paquete .caseproj.json',
      };
      setActiveProject(nextProjState);
      activeProjectRef.current = nextProjState;
      setSnapshot((prev) => reconcileUiSnapshot(prev, engine.getSnapshot()));
    },
    [autosaveCoordinator, engine]
  );

  const handleExportPortableProject = useCallback(async () => {
    const proj = activeProjectRef.current;
    const snap = engine.getSnapshot();
    const pcm = await engine.getTrackPcmBuffers();
    const { manifest, wavFiles } = await buildProjectSaveArtifactsAsync({
      projectId: proj.projectId,
      name: proj.name,
      machineId: snap.machineProfile.machineId,
      sampleRate: resolveSessionSampleRate(snap.session.sampleRate),
      storageMode: 'portable',
      autosaveEnabled: proj.autosaveEnabled,
      session: snap.session,
      cassette: snap.cassette,
      secondaryCassette: engine.getSecondaryCassetteBundle(),
      trackBuffers: pcm.tracks,
      tapeInstanceId: pcm.tapeInstanceId,
      trackRevisions: pcm.trackRevisions,
      incrementalCache: autosaveCoordinator.incrementalCache,
      detectedDevices: snap.audioInputDevices,
    });
    const bundle = await serializePortableProjectBundleAsync(
      manifest,
      wavFiles,
      autosaveCoordinator.incrementalCache
    );
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${proj.name.replace(/[^\w.-]+/g, '_')}.caseproj.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, [autosaveCoordinator, engine]);

  const handleOpenLocalProject = useCallback(
    async (projectId: string, backupId?: string) => {
      const rec = await getLocalProjectRecord(projectId);
      if (!rec) {
        throw new Error('No se encontró el proyecto en almacenamiento local.');
      }
      const targetBundle = backupId
        ? rec.backups.find((b) => b.entry.id === backupId)?.bundle ?? rec.bundle
        : rec.bundle;
      await engine.ensureAudioInputDevices().catch(() => {});
      const { inspection, trackBuffers } = parsePortableProjectBundle(
        JSON.stringify(targetBundle),
        engine.listAudioInputDevices()
      );
      await engine.openProjectState({
        manifest: inspection.manifest,
        trackBuffers,
      });
      projectDirectoryAdapterRef.current = null;
      autosaveCoordinator.resetForProject(rec.projectId, false);
      autosaveCoordinator.incrementalCache.lastBackupId = inspection.manifest.lastBackupId;
      autosaveCoordinator.incrementalCache.lastBackupContentHash =
        inspection.manifest.lastBackupContentHash;
      setLastProjectInspection(inspection);
      const nextProjState: ActiveProjectUiState = {
        projectId: rec.projectId,
        name: rec.name,
        storageMode: 'indexeddb',
        directoryName: null,
        autosaveEnabled: inspection.manifest.autosaveEnabled ?? true,
        dirty: false,
        lastSavedAtIso: inspection.manifest.updatedAtIso,
        lastBackupAtIso: rec.backups[rec.backups.length - 1]?.entry.createdAtIso ?? null,
        lastBackupStatusNote: `${rec.backups.length} respaldo(s) disponibles`,
      };
      setActiveProject(nextProjState);
      activeProjectRef.current = nextProjState;
      setSnapshot((prev) => reconcileUiSnapshot(prev, engine.getSnapshot()));
    },
    [autosaveCoordinator, engine]
  );

  const handleDeleteLocalProject = useCallback(
    async (projectId: string) => {
      await deleteLocalProjectRecord(projectId);
      await refreshLocalProjects();
    },
    [refreshLocalProjects]
  );

  useEffect(() => {
    if (
      openDialog !== 'cassettes' &&
      openDialog !== 'bounce' &&
      openDialog !== 'mixdown' &&
      openDialog !== 'audit'
    ) {
      return;
    }
    let cancelled = false;
    void engine.syncWorkletTapeToMain().then(() => {
      if (!cancelled) refreshSnapshot();
    });
    return () => {
      cancelled = true;
    };
  }, [engine, openDialog, refreshSnapshot]);

  const subscribeLiveTelemetry = useMemo(
    () => createUiLiveTelemetrySubscriber((cb) => engine.subscribeLiveTelemetry(cb)),
    [engine]
  );

  // Sync discrete App snapshot ONLY when transport state or channel overload LEDs transition
  useEffect(() => {
    const computeOverloadMask = (leds: readonly boolean[]) =>
      leds.reduce((mask, lit, i) => (lit ? mask | (1 << i) : mask), 0);

    const unsubscribe = engine.subscribeLiveTelemetry((live) => {
      const cur = snapshotRef.current;
      const prevState = cur.session.transport.state;
      const prevMask = computeOverloadMask(cur.telemetry.channelOverloadLeds);
      const nextState = live.transport.state;
      const nextMask = computeOverloadMask(live.telemetry.channelOverloadLeds);
      if (nextState === prevState && nextMask === prevMask) return;

      if (nextState !== prevState) {
        if (
          prevState === 'RECORD' ||
          prevState === 'ZERO_RETURN' ||
          prevState === 'SEARCH_MEMORY'
        ) {
          setSnapshot((prev) => reconcileUiSnapshot(prev, engine.getSnapshot()));
          if (prevState === 'RECORD') {
            autosaveCoordinator.markDirty();
            setActiveProject((prev) => (prev.dirty ? prev : { ...prev, dirty: true }));
          }
        } else {
          setSnapshot((prev) => patchSnapshotLiveTransport(prev, live));
        }
        return;
      }

      setSnapshot((prev) => patchSnapshotOverloadLeds(prev, live.telemetry.channelOverloadLeds));
    });

    const unsubscribeCatalog = engine.subscribeAudioDeviceCatalog(() => {
      setSnapshot((prev) => reconcileUiSnapshot(prev, engine.getSnapshot()));
    });

    return () => {
      unsubscribe();
      unsubscribeCatalog();
      engine.dispose();
    };
  }, [autosaveCoordinator, engine]);

  const mixdownStopAbCallbackRef = useRef<(() => void) | null>(null);

  const handleRecordAction = useCallback(
    async (kind: 'record' | 'ready' | 'punch', destructiveConfirmed = false) => {
      mixdownStopAbCallbackRef.current?.();
      setRecordingError(null);
      if (kind === 'ready') {
        const res = engine.pressRecordReady(destructiveConfirmed);
        if (!res.ok) {
          if (res.requiresDestructiveConfirmation && res.warningMessage) {
            setConfirmEraseState({
              open: true,
              message: res.warningMessage,
              pendingAction: 'ready',
            });
          } else {
            setRecordingError(res.errorMessage ?? 'No se pudo armar la grabación.');
          }
        }
        refreshSnapshot();
        return;
      }

      const res =
        kind === 'punch'
          ? await engine.togglePunchInOut(destructiveConfirmed)
          : await engine.startOrPunchInRecord(destructiveConfirmed);

      if (!res.ok) {
        if (res.requiresDestructiveConfirmation && res.warningMessage) {
          setConfirmEraseState({
            open: true,
            message: res.warningMessage,
            pendingAction: kind,
          });
        } else {
          setRecordingError(res.errorMessage ?? 'No se pudo iniciar la grabación.');
        }
      }
      refreshSnapshot();
    },
    [engine, refreshSnapshot]
  );

  // Keyboard shortcut [P] + extensible Portastudio MIDI Controller Bridge (CC, MMC, Touch, Pedal CC64)
  const midiBridgeRef = useRef<CaseMidiControllerBridge | null>(null);
  if (!midiBridgeRef.current) {
    const initialPersistedMidi = loadMidiPersistedConfig();
    midiBridgeRef.current = new CaseMidiControllerBridge(
      {
        getMachineId: () => engine.getSnapshot().hardwareConfig.identity.machineId,
        getChannelCount: () => engine.getSnapshot().session.mixer.channels.length,
        getTrackChannelCount: () => engine.getSnapshot().hardwareConfig.controls.trackCount,
        isChannelRecArmSupported: (channelIndex) => {
          const snap = engine.getSnapshot();
          const chNum = channelIndex + 1;
          return (
            channelIndex >= 0 &&
            channelIndex < snap.hardwareConfig.controls.trackCount &&
            !snap.hardwareConfig.controls.lineBChannelNumbers?.includes(chNum)
          );
        },
        getHardwareParameterDescriptor: (target) => {
          const snap = engine.getSnapshot();
          const chNum = parseChannelNumberFromTarget(target);
          const ch = chNum !== null ? snap.session.mixer.channels[chNum - 1] : undefined;
          const desc = describeAutomationTarget(
            target,
            snap.universalRouting,
            snap.hardwareConfig,
            ch?.eqModelId ?? snap.hardwareConfig.identity.machineId,
            ch?.preampModelId ?? snap.hardwareConfig.identity.machineId
          );
          return desc;
        },
        getChannelState: (index) => {
          const snap = engine.getSnapshot();
          const ch = snap.session.mixer.channels[index];
          return ch
            ? {
                fader: ch.fader,
                pan: ch.pan,
                mute: Boolean(ch.mute),
                solo: Boolean(ch.solo),
                auxGain: ch.auxGain,
                aux2Gain: ch.aux2Gain,
                trimDb: ch.trimDb,
                eqLowMidGainDb: ch.eqLowMidGainDb,
                eqMidHighGainDb: ch.eqMidHighGainDb,
                recArmed: Boolean(ch.recArmed),
              }
            : null;
        },
        setChannelFader: (index, value) => {
          if (engine.setAutomationTargetValue(`ch:${index + 1}:fader`, value)) {
            scheduleContinuousMidiRefresh();
          }
        },
        setChannelPan: (index, value) => {
          if (engine.setAutomationTargetValue(`ch:${index + 1}:pan`, value)) {
            scheduleContinuousMidiRefresh();
          }
        },
        setChannelMute: (index, mute) => {
          if (engine.setAutomationTargetValue(`ch:${index + 1}:mute`, mute ? 1 : 0)) {
            refreshSnapshot();
          }
        },
        setChannelSolo: (index, solo) => {
          if (engine.setAutomationTargetValue(`ch:${index + 1}:solo`, solo ? 1 : 0)) {
            refreshSnapshot();
          }
        },
        setChannelAux1: (index, auxGain) => {
          if (engine.setAutomationTargetValue(`ch:${index + 1}:auxGain`, auxGain)) {
            scheduleContinuousMidiRefresh();
          }
        },
        setChannelAux2: (index, aux2Gain) => {
          if (engine.setAutomationTargetValue(`ch:${index + 1}:aux2Gain`, aux2Gain)) {
            scheduleContinuousMidiRefresh();
          }
        },
        setChannelTrimDb: (index, trimDb) => {
          if (engine.setAutomationTargetValue(`ch:${index + 1}:trimDb`, trimDb)) {
            scheduleContinuousMidiRefresh();
          }
        },
        setChannelEqLowGainDb: (index, eqLowMidGainDb) => {
          if (engine.setAutomationTargetValue(`ch:${index + 1}:eqLowMidGainDb`, eqLowMidGainDb)) {
            scheduleContinuousMidiRefresh();
          }
        },
        setChannelEqHighGainDb: (index, eqMidHighGainDb) => {
          if (engine.setAutomationTargetValue(`ch:${index + 1}:eqMidHighGainDb`, eqMidHighGainDb)) {
            scheduleContinuousMidiRefresh();
          }
        },
        toggleChannelRecArm: (index) => {
          const snap = engine.getSnapshot();
          if (snap.hardwareConfig.identity.machineId === 'clarion-5500' && index >= 0 && index < 4) {
            engine.updateClarion5500Extension((ext: any) => ({
              ...ext,
              xd5500: {
                ...ext.xd5500,
                channels: ext.xd5500.channels.map((c: any, idx: any) =>
                  idx === index ? { ...c, mode: c.mode === 'rec' ? 'play' : 'rec' } : c
                ) as typeof ext.xd5500.channels,
              },
            }));
            refreshSnapshot();
            return;
          }
          if (snap.hardwareConfig.identity.machineId === 'cutec-mr402' && index >= 0 && index < 4) {
            engine.updateCutecMr402Extension((ext: any) => ({
              ...ext,
              channels: ext.channels.map((c: any, idx: any) =>
                idx === index ? { ...c, status: c.status === 'record' ? 'play' : 'record' } : c
              ) as typeof ext.channels,
            }));
            refreshSnapshot();
            return;
          }
          const ch = snap.session.mixer.channels[index];
          if (!ch) return;
          engine.updateChannel(index, { ...ch, recArmed: !ch.recArmed });
          refreshSnapshot();
        },
        setMasterFader: (val) => {
          engine.setMasterFader(val);
          scheduleContinuousMidiRefresh();
        },
        setAuxReturnGain: (val) => {
          engine.setAuxReturnGain(val);
          scheduleContinuousMidiRefresh();
        },
        setPhonesLevel: (val) => {
          engine.setPhonesLevel(val);
          scheduleContinuousMidiRefresh();
        },
        setAutomationTouch: (target, touched) => {
          engine.setAutomationTouch(target, touched);
          refreshSnapshot();
        },
        toggleAutomationEnabled: () => {
          engine.setAutomationEnabled(!engine.getAutomationState().enabled);
          refreshSnapshot();
        },
        cycleAutomationMode: () => {
          const order: AutomationMode[] = ['off', 'read', 'write', 'touch', 'latch'];
          const cur = engine.getAutomationState().globalMode;
          const next = order[(order.indexOf(cur) + 1) % order.length];
          engine.setAutomationMode(next);
          refreshSnapshot();
        },
        setAutomationMode: (mode) => {
          engine.setAutomationMode(mode);
          refreshSnapshot();
        },
        getAutomationStateSnapshot: () => {
          const a = engine.getAutomationState();
          return { enabled: a.enabled, globalMode: a.globalMode };
        },
        getTransportStateSnapshot: () => {
          const tr = engine.getSnapshot().session.transport;
          const mappedState: 'STOP' | 'PLAY' | 'PAUSE' | 'FF' | 'REW' | 'RECORD' =
            tr.state === 'RECORD'
              ? 'RECORD'
              : tr.state === 'PLAY' || tr.state === 'STARTING' || tr.state === 'SETTLING'
              ? 'PLAY'
              : tr.state === 'PAUSE' || tr.state === 'RECORD_PAUSE'
              ? 'PAUSE'
              : tr.state === 'FAST_FORWARD'
              ? 'FF'
              : tr.state === 'REWIND' || tr.state === 'ZERO_RETURN' || tr.state === 'SEARCH_MEMORY'
              ? 'REW'
              : 'STOP';
          return { state: mappedState, punchActive: tr.state === 'RECORD' };
        },
        listAutomatableTargets: () => engine.listAutomatableTargets(),
        isAutomationTargetSupported: (target) => engine.isAutomationTargetSupported(target),
        getParameterValue: (target) => engine.getAutomationTargetValue(target),
        setParameterValue: (target, value) => {
          const ok = engine.setAutomationTargetValue(target, value);
          if (ok) scheduleContinuousMidiRefresh();
          return ok;
        },
        play: () => {
          mixdownStopAbCallbackRef.current?.();
          void engine.play();
          refreshSnapshot();
        },
        stop: () => {
          mixdownStopAbCallbackRef.current?.();
          engine.stop();
          refreshSnapshot();
        },
        pause: () => {
          engine.pause();
          refreshSnapshot();
        },
        rewind: () => {
          engine.rewind();
          refreshSnapshot();
        },
        fastForward: () => {
          engine.fastForward();
          refreshSnapshot();
        },
        zeroReturn: () => {
          engine.zeroReturn();
          refreshSnapshot();
        },
        startRecord: () => {
          void handleRecordAction('record');
        },
        togglePunch: () => {
          void handleRecordAction('punch');
        },
      },
      initialPersistedMidi
    );
  }
  const midiBridge = midiBridgeRef.current;
  const [midiStatus, setMidiStatus] = useState<CaseMidiControllerStatus>(() =>
    midiBridge.getStatus()
  );
  const lastSavedMidiRevisionRef = useRef<number>(midiBridge.getPersistenceRevision());
  const lastMidiStructureRevisionRef = useRef<number>(midiBridge.getStatusStructureRevision());
  const midiStatusRafRef = useRef<number | null>(null);
  const midiUserDisabledRef = useRef<boolean>(false);

  useEffect(() => {
    let pendingMidiPersistTimer: number | null = null;
    const flushMidiPersistence = () => {
      if (pendingMidiPersistTimer !== null) {
        window.clearTimeout(pendingMidiPersistTimer);
        pendingMidiPersistTimer = null;
      }
      const nextRev = midiBridge.getPersistenceRevision();
      if (nextRev !== lastSavedMidiRevisionRef.current) {
        lastSavedMidiRevisionRef.current = nextRev;
        saveMidiPersistedConfig(midiBridge.exportPersistenceState());
      }
    };
    const scheduleMidiPersistence = () => {
      if (pendingMidiPersistTimer !== null) return;
      pendingMidiPersistTimer = window.setTimeout(() => {
        pendingMidiPersistTimer = null;
        flushMidiPersistence();
      }, 120);
    };

    const unsubMidi = midiBridge.subscribe(() => {
      const nextPersistedRev = midiBridge.getPersistenceRevision();
      const persistedChanged = nextPersistedRev !== lastSavedMidiRevisionRef.current;
      if (persistedChanged) {
        scheduleMidiPersistence();
      }

      const nextStructureRev = midiBridge.getStatusStructureRevision();
      const structuralChanged = nextStructureRev !== lastMidiStructureRevisionRef.current;
      if (structuralChanged) {
        lastMidiStructureRevisionRef.current = nextStructureRev;
      }

      if (persistedChanged || structuralChanged) {
        if (midiStatusRafRef.current !== null && typeof cancelAnimationFrame === 'function') {
          cancelAnimationFrame(midiStatusRafRef.current);
          midiStatusRafRef.current = null;
        }
        setMidiStatus(midiBridge.getStatus());
        return;
      }

      // Transient MIDI telemetry (lastEventLabel / pickupWaiting): only sync when inspected in UI, coalesced per frame
      const dlg = openDialogRef.current;
      if (dlg !== 'midi' && dlg !== 'diagnostics') {
        return;
      }
      if (typeof requestAnimationFrame !== 'function') {
        setMidiStatus(midiBridge.getStatus());
        return;
      }
      if (midiStatusRafRef.current !== null) return;
      midiStatusRafRef.current = requestAnimationFrame(() => {
        midiStatusRafRef.current = null;
        setMidiStatus(midiBridge.getStatus());
      });
    });
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (e.code === 'KeyP' && !e.repeat && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        void handleRecordAction('punch');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pagehide', flushMidiPersistence);

    return () => {
      unsubMidi();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pagehide', flushMidiPersistence);
      flushMidiPersistence();
      if (midiStatusRafRef.current !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(midiStatusRafRef.current);
        midiStatusRafRef.current = null;
      }
      if (continuousMidiRefreshRafRef.current !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(continuousMidiRefreshRafRef.current);
        continuousMidiRefreshRafRef.current = null;
      }
      midiBridge.disconnectWebMidi();
    };
  }, [handleRecordAction, midiBridge]);

  useEffect(() => {
    if (openDialog !== 'midi' && openDialog !== 'diagnostics') return;
    setMidiStatus(midiBridge.getStatus());
    if (openDialog === 'midi' && !midiUserDisabledRef.current) {
      void midiBridge.ensureWebMidiConnected().catch(() => {});
    }
  }, [openDialog, midiBridge]);

  useEffect(() => {
    if (midiStatus.outputs.length > 0 && midiStatus.feedbackEnabled) {
      midiBridge.syncFeedbackToController();
    }
  }, [
    snapshot.session.mixer,
    snapshot.session.transport.state,
    snapshot.auxReturnGain,
    snapshot.phonesLevel,
    snapshot.universalRouting,
    snapshot.automation,
    midiBridge,
    midiStatus.outputs.length,
    midiStatus.feedbackEnabled,
  ]);

  const activeMachineIdForMidi = snapshot.hardwareConfig.identity.machineId;
  const prevMachineIdForMidiRef = useRef<string>(activeMachineIdForMidi);
  useEffect(() => {
    if (prevMachineIdForMidiRef.current !== activeMachineIdForMidi) {
      prevMachineIdForMidiRef.current = activeMachineIdForMidi;
      midiBridge.notifyMachineChanged();
    }
  }, [activeMachineIdForMidi, midiBridge]);

  const { session, cassette, reelGeometry, telemetry, hardwareConfig } = snapshot;
  const midiAssignableTargets = useMemo(() => {
    void hardwareConfig.identity.machineId;
    void session.universalRouting;
    void session.mixer.channels.length;
    return midiBridge.listAssignableTargets();
  }, [midiBridge, hardwareConfig.identity.machineId, session.universalRouting, session.mixer.channels.length]);
  // Already chronologically ordered by releaseYear ascending inside MachineRegistry
  const availableMachines = useMemo(
    () => listRegisteredMachinesWithExpansions().filter((m) => m.implementationStatus === 'full-dsp'),
    []
  );
  const activeMachineId = hardwareConfig.identity.machineId;
  const isTeac144 = activeMachineId === 'teac-144';
  const isTascam246 = activeMachineId === 'tascam-246';
  const isFostex250 = activeMachineId === 'fostex-250';
  const isFostexX15 = activeMachineId === 'fostex-x15';
  const isYamahaMt44 = activeMachineId === 'yamaha-mt44';
  const isClarion5500 = activeMachineId === 'clarion-5500';
  const isCutecMr402 = activeMachineId === 'cutec-mr402';
  const isAriaR504 = activeMachineId === 'aria-r504';
  const channelCount = session.mixer.channels.length;
  const chassisThemeClass = isTeac144
    ? 'chassis-teac-144'
    : isTascam246
    ? 'chassis-tascam-246'
    : isFostex250
    ? 'chassis-fostex-250'
    : isFostexX15
    ? 'chassis-fostex-x15'
    : isYamahaMt44
    ? 'chassis-yamaha-mt44'
    : isClarion5500
    ? 'chassis-clarion-5500'
    : isCutecMr402
    ? 'chassis-cutec-mr402'
    : 'chassis-tascam-244';
  const activeSpeedIps = session.transport.tapeSpeedIps ?? hardwareConfig.tapeSpeed.nominalSpeedIps;
  const speedText = Math.abs(activeSpeedIps - 1.875) < 0.05 ? '1⅞ ips' : '3¾ ips';

  const activeMachineEntry = useMemo(
    () => availableMachines.find((m) => m.machineId === activeMachineId),
    [availableMachines, activeMachineId]
  );
  const activeMachineMenuLabel = activeMachineEntry
    ? formatChronologicalMachineMenuLabel(activeMachineEntry)
    : `${hardwareConfig.identity.shortName} (${hardwareConfig.identity.releaseYear})`;

  const channelIndices = useMemo(
    () => Array.from({ length: channelCount }, (_, idx) => idx),
    [channelCount]
  );

  const channelRoutingPeerStatesRef = useRef<readonly ChannelMixerState[]>(session.mixer.channels);
  const channelRoutingPeerStates = useMemo(() => {
    const prev = channelRoutingPeerStatesRef.current;
    const next = session.mixer.channels;
    if (
      prev.length === next.length &&
      prev.every((ch, i) => areChannelRoutingFieldsEqual(ch, next[i]))
    ) {
      return prev;
    }
    channelRoutingPeerStatesRef.current = next;
    return next;
  }, [session.mixer.channels]);

  const channelFxCountsRef = useRef<number[]>([]);
  const channelFxCounts = useMemo(() => {
    const counts = Array.from({ length: channelCount }, () => 0);
    for (let ch = 1; ch <= channelCount; ch++) {
      let n = 0;
      for (const conn of snapshot.universalRouting.connections) {
        if (
          conn.type === 'insert' &&
          !conn.chainBypassed &&
          (conn.sourceNodeId.startsWith(`ch-${ch}:`) || conn.sourceNodeId === `tape-${ch}:tape-playback`)
        ) {
          for (const sid of conn.processorSlotIds ?? []) {
            const slot = snapshot.universalRouting.processorSlots.find((s) => s.id === sid);
            if (slot && !slot.bypassed && slot.processorType !== 'bypass') n++;
          }
        }
      }
      counts[ch - 1] = n;
    }
    const prev = channelFxCountsRef.current;
    if (prev.length === counts.length && counts.every((v, i) => v === prev[i])) {
      return prev;
    }
    channelFxCountsRef.current = counts;
    return counts;
  }, [channelCount, snapshot.universalRouting]);

  const channelInputInsertSlotListsRef = useRef<ProcessorRackSlotConfig[][]>([]);
  const channelInputInsertSlotLists = useMemo(() => {
    const prevLists = channelInputInsertSlotListsRef.current;
    let changed = prevLists.length !== channelIndices.length;
    const nextLists = channelIndices.map((idx) => {
      const chNum = idx + 1;
      const pointId = `ch-${chNum}:post-preamp`;
      const conn = snapshot.universalRouting.connections.find(
        (c) => c.type === 'insert' && c.sourceNodeId === pointId
      );
      const slotIds = conn?.processorSlotIds?.length
        ? conn.processorSlotIds
        : [`slot-ch${chNum}-access`];
      const computed = slotIds.map(
        (sid, sIdx) =>
          snapshot.universalRouting.processorSlots.find((s) => s.id === sid) ?? {
            id: sid,
            label: sIdx === 0 ? `CH ${chNum} · Insert Input` : `CH ${chNum} · Insert Input ${sIdx + 1}`,
            processorType: sIdx === 0 ? (snapshot.accessInserts[idx] ?? 'bypass') : ('bypass' as UniversalProcessorType),
            bypassed: false,
            params: {},
          }
      );
      const prevList = prevLists[idx];
      if (prevList && areSlotListsEqual(prevList, computed)) {
        return prevList;
      }
      changed = true;
      return computed;
    });
    if (!changed) return prevLists;
    channelInputInsertSlotListsRef.current = nextLists;
    return nextLists;
  }, [channelIndices, snapshot.universalRouting, snapshot.accessInserts]);

  const channelInputInsertSlotsRef = useRef<ProcessorRackSlotConfig[]>([]);
  const channelInputInsertSlots = useMemo(() => {
    const next = channelInputInsertSlotLists.map((list) => list[0]);
    const prev = channelInputInsertSlotsRef.current;
    if (prev.length === next.length && next.every((s, i) => s === prev[i])) {
      return prev;
    }
    channelInputInsertSlotsRef.current = next;
    return next;
  }, [channelInputInsertSlotLists]);

  const channelPostEqSlotListsRef = useRef<ProcessorRackSlotConfig[][]>([]);
  const channelPostEqSlotLists = useMemo(() => {
    const prevLists = channelPostEqSlotListsRef.current;
    let changed = prevLists.length !== channelIndices.length;
    const nextLists = channelIndices.map((idx) => {
      const chNum = idx + 1;
      const pointId = `ch-${chNum}:post-eq`;
      const conn = snapshot.universalRouting.connections.find(
        (c) => c.type === 'insert' && c.sourceNodeId === pointId
      );
      const slotIds = conn?.processorSlotIds?.length
        ? conn.processorSlotIds
        : [`slot-ch${chNum}-posteq-1`, `slot-ch${chNum}-posteq-2`];
      const computed = slotIds.map(
        (sid, sIdx) =>
          snapshot.universalRouting.processorSlots.find((s) => s.id === sid) ?? {
            id: sid,
            label: `CH ${chNum} · Insert Post EQ ${sIdx + 1}`,
            processorType: 'bypass' as UniversalProcessorType,
            bypassed: false,
            params: {},
          }
      );
      const prevList = prevLists[idx];
      if (prevList && areSlotListsEqual(prevList, computed)) {
        return prevList;
      }
      changed = true;
      return computed;
    });
    if (!changed) return prevLists;
    channelPostEqSlotListsRef.current = nextLists;
    return nextLists;
  }, [channelIndices, snapshot.universalRouting]);

  const tapePlaybackSlotListsRef = useRef<ProcessorRackSlotConfig[][]>([]);
  const tapePlaybackSlotLists = useMemo(() => {
    const prevLists = tapePlaybackSlotListsRef.current;
    let changed = prevLists.length !== 4;
    const nextLists = [0, 1, 2, 3].map((idx) => {
      const trackNum = idx + 1;
      const pointId = `tape-${trackNum}:tape-playback`;
      const conn = snapshot.universalRouting.connections.find(
        (c) => c.type === 'insert' && c.sourceNodeId === pointId
      );
      const slotIds = conn?.processorSlotIds?.length
        ? conn.processorSlotIds
        : [`slot-tape${trackNum}-playback`];
      const computed = slotIds.map(
        (sid, sIdx) =>
          snapshot.universalRouting.processorSlots.find((s) => s.id === sid) ?? {
            id: sid,
            label:
              sIdx === 0
                ? `Pista ${trackNum} · Insert Salida`
                : `Pista ${trackNum} · Insert Salida ${sIdx + 1}`,
            processorType: 'bypass' as UniversalProcessorType,
            bypassed: false,
            params: {},
          }
      );
      const prevList = prevLists[idx];
      if (prevList && areSlotListsEqual(prevList, computed)) {
        return prevList;
      }
      changed = true;
      return computed;
    });
    if (!changed) return prevLists;
    tapePlaybackSlotListsRef.current = nextLists;
    return nextLists;
  }, [snapshot.universalRouting]);

  const channelFxSendsRef = useRef<
    Array<{
      fxA: { gain: number; insertTap: SendInsertTap };
      fxB: { gain: number; insertTap: SendInsertTap };
    }>
  >([]);
  const channelFxSends = useMemo(() => {
    const prevSends = channelFxSendsRef.current;
    let changed = prevSends.length !== channelIndices.length;
    const nextSends = channelIndices.map((idx) => {
      const srcId = `ch-${idx + 1}`;
      const connA = snapshot.universalRouting.connections.find(
        (c) => c.type === 'send' && c.sourceNodeId === srcId && c.destinationNodeId === 'fx-bus-1'
      );
      const connB = snapshot.universalRouting.connections.find(
        (c) => c.type === 'send' && c.sourceNodeId === srcId && c.destinationNodeId === 'fx-bus-2'
      );
      const normalizeTap = (tap?: SendInsertTap): SendInsertTap =>
        tap === 'pre-insert'
          ? 'pre-insert'
          : tap === 'post-fx1'
          ? 'post-fx1'
          : 'post-fx2';
      const gainA = connA?.enabled ? connA.params.gain : 0;
      const tapA = normalizeTap(connA?.params.insertTap);
      const gainB = connB?.enabled ? connB.params.gain : 0;
      const tapB = normalizeTap(connB?.params.insertTap);
      const prevItem = prevSends[idx];
      if (
        prevItem &&
        prevItem.fxA.gain === gainA &&
        prevItem.fxA.insertTap === tapA &&
        prevItem.fxB.gain === gainB &&
        prevItem.fxB.insertTap === tapB
      ) {
        return prevItem;
      }
      changed = true;
      return {
        fxA: { gain: gainA, insertTap: tapA },
        fxB: { gain: gainB, insertTap: tapB },
      };
    });
    if (!changed) return prevSends;
    channelFxSendsRef.current = nextSends;
    return nextSends;
  }, [channelIndices, snapshot.universalRouting.connections]);

  const resolveMasterFxBusInfo = useCallback(
    (busId: 'fx-bus-1' | 'fx-bus-2') => {
      const bus = snapshot.universalRouting.buses.find((b) => b.id === busId);
      const slots = (bus?.insertSlotIds ?? [])
        .map((sid) => snapshot.universalRouting.processorSlots.find((s) => s.id === sid))
        .filter((s): s is ProcessorRackSlotConfig => Boolean(s));
      const nonBypass = slots.filter((s) => s.processorType !== 'bypass');
      const active = bus?.chainBypassed ? [] : nonBypass.filter((s) => !s.bypassed);
      return {
        slots,
        primary: active[0] ?? nonBypass[0] ?? slots[0] ?? null,
        chainBypassed: Boolean(bus?.chainBypassed),
      };
    },
    [snapshot.universalRouting]
  );

  type MasterFxInfo = ReturnType<typeof resolveMasterFxBusInfo>;
  const masterFxAInfoRef = useRef<MasterFxInfo | null>(null);
  const masterFxAInfo = useMemo(() => {
    const next = resolveMasterFxBusInfo('fx-bus-1');
    const prev = masterFxAInfoRef.current;
    if (
      prev &&
      prev.chainBypassed === next.chainBypassed &&
      prev.primary === next.primary &&
      areSlotListsEqual(prev.slots, next.slots)
    ) {
      return prev;
    }
    masterFxAInfoRef.current = next;
    return next;
  }, [resolveMasterFxBusInfo]);

  const masterFxBInfoRef = useRef<MasterFxInfo | null>(null);
  const masterFxBInfo = useMemo(() => {
    const next = resolveMasterFxBusInfo('fx-bus-2');
    const prev = masterFxBInfoRef.current;
    if (
      prev &&
      prev.chainBypassed === next.chainBypassed &&
      prev.primary === next.primary &&
      areSlotListsEqual(prev.slots, next.slots)
    ) {
      return prev;
    }
    masterFxBInfoRef.current = next;
    return next;
  }, [resolveMasterFxBusInfo]);

  const masterFxA = masterFxAInfo.primary;
  const masterFxB = masterFxBInfo.primary;

  const masterFxAReturn = useMemo(
    () => snapshot.universalRouting.returns.find((r) => r.id === 'return-1') ?? null,
    [snapshot.universalRouting.returns]
  );

  const masterFxBReturn = useMemo(
    () => snapshot.universalRouting.returns.find((r) => r.id === 'return-2') ?? null,
    [snapshot.universalRouting.returns]
  );

  const masterInsertInfoRef = useRef<{
    slots: ProcessorRackSlotConfig[];
    chainBypassed: boolean;
  } | null>(null);
  const masterInsertInfo = useMemo(() => {
    const conn = snapshot.universalRouting.connections.find(
      (c) => c.type === 'insert' && c.sourceNodeId === 'master:master-bus'
    );
    const slotIds = conn?.processorSlotIds?.length
      ? conn.processorSlotIds
      : ['slot-master-eq', 'slot-master-sat', 'slot-master-3'];
    const slots = slotIds.map(
      (sid, idx) =>
        snapshot.universalRouting.processorSlots.find((s) => s.id === sid) ?? {
          id: sid,
          label: `Master Slot ${idx + 1}`,
          processorType: 'bypass' as UniversalProcessorType,
          bypassed: true,
          params: {},
        }
    );
    const next = {
      slots,
      chainBypassed: Boolean(conn?.chainBypassed),
    };
    const prev = masterInsertInfoRef.current;
    if (
      prev &&
      prev.chainBypassed === next.chainBypassed &&
      areSlotListsEqual(prev.slots, next.slots)
    ) {
      return prev;
    }
    masterInsertInfoRef.current = next;
    return next;
  }, [snapshot.universalRouting]);

  const clarionExtensionRef = useRef<any | null>(null);
  const activeClarionExtension = useMemo(() => {
    if (!isClarion5500) {
      clarionExtensionRef.current = null;
      return null;
    }
    const next = engine.getClarion5500Extension();
    if (clarionExtensionRef.current && deepValueEqual(clarionExtensionRef.current, next)) {
      return clarionExtensionRef.current;
    }
    clarionExtensionRef.current = next;
    return next;
  }, [engine, isClarion5500, session.machineExtensions]);

  const yamahaExtensionRef = useRef<any | null>(null);
  const activeYamahaExtension = useMemo(() => {
    if (!isYamahaMt44) {
      yamahaExtensionRef.current = null;
      return null;
    }
    const next = engine.getYamahaMt44Extension();
    if (yamahaExtensionRef.current && deepValueEqual(yamahaExtensionRef.current, next)) {
      return yamahaExtensionRef.current;
    }
    yamahaExtensionRef.current = next;
    return next;
  }, [engine, isYamahaMt44, session.machineExtensions, snapshot.phonesLevel, session.mixer.masterFader]);

  const fostexX15ExtensionRef = useRef<any | null>(null);
  const activeFostexX15Extension = useMemo(() => {
    if (!isFostexX15) {
      fostexX15ExtensionRef.current = null;
      return null;
    }
    const next = engine.getFostexX15Extension();
    if (fostexX15ExtensionRef.current && deepValueEqual(fostexX15ExtensionRef.current, next)) {
      return fostexX15ExtensionRef.current;
    }
    fostexX15ExtensionRef.current = next;
    return next;
  }, [engine, isFostexX15, session.machineExtensions, snapshot.phonesLevel, session.transport.pitchFraction]);

  const cutecExtensionRef = useRef<any | null>(null);
  const activeCutecExtension = useMemo(() => {
    if (!isCutecMr402) {
      cutecExtensionRef.current = null;
      return null;
    }
    const next = engine.getCutecMr402Extension();
    if (cutecExtensionRef.current && deepValueEqual(cutecExtensionRef.current, next)) {
      return cutecExtensionRef.current;
    }
    cutecExtensionRef.current = next;
    return next;
  }, [
    engine,
    isCutecMr402,
    session.machineExtensions,
    session.mixer.masterFader,
    snapshot.phonesLevel,
    session.transport.pitchFraction,
  ]);

  const secondaryCassetteState = snapshot.secondaryCassette ?? null;

  const handleSwitchMachine = useCallback(
    (targetId: MachineId, opts?: { keepMixerBayOpen?: boolean }) => {
      const applyResult = (res: { ok: boolean; reason?: string }) => {
        if (!res.ok && res.reason) {
          setRecordingError(res.reason);
          refreshSnapshot();
          return;
        }
        if (opts?.keepMixerBayOpen) {
          setOpenDialog('mixerBay');
        } else {
          setOpenDialog(null);
        }
        setRecordingError(null);
        refreshSnapshot();
      };

      if (engine.canSelectMachineSynchronously(targetId)) {
        applyResult(engine.selectMachine(targetId));
        return;
      }

      const run = async () => {
        if (engine.getAudioBackendStatus().backend === 'audioworklet') {
          await engine.syncWorkletTapeToMain();
        }
        const res = await engine.selectMachineAsync(targetId);
        applyResult(res);
      };
      void run();
    },
    [engine, refreshSnapshot]
  );

  const handleRestoreFactoryModules = useCallback(() => {
    engine.restoreFactoryPreampAndEq();
    refreshSnapshot();
  }, [engine, refreshSnapshot]);

  const handleFocusChannelFx = useCallback((_channelIndex: number) => {
    // External FX dock removed.
  }, []);

  const handleSelectChannelSlotProcessor = useCallback(
    (channelIndex: number, slotId: string, procType: UniversalProcessorType) => {
      if (procType !== 'bypass' && !isProcessorCompatibleWithFormat(procType, 'mono')) return;
      const chNum = channelIndex + 1;
      const snap = engine.getSnapshot();
      const next = ensureThreeChannelInsertSlots(
        cloneUniversalRoutingConfig(snap.universalRouting),
        snap.machineProfile
      );
      const desc = getProcessorDescriptor(procType);
      const slot = next.processorSlots.find((s) => s.id === slotId);
      if (slot) {
        slot.processorType = procType;
        slot.label = desc.name;
        slot.bypassed = false;
        slot.params = getDefaultParamsForRoute(procType, 'insert');
      } else {
        next.processorSlots.push({
          id: slotId,
          label: desc.name,
          processorType: procType,
          bypassed: false,
          params: getDefaultParamsForRoute(procType, 'insert'),
        });
      }

      const preConn = next.connections.find(
        (c) => c.type === 'insert' && c.sourceNodeId === `ch-${chNum}:post-preamp`
      );
      const postConn = next.connections.find(
        (c) => c.type === 'insert' && c.sourceNodeId === `ch-${chNum}:post-eq`
      );
      const targetConn =
        preConn?.processorSlotIds?.includes(slotId) || slotId === `slot-ch${chNum}-access`
          ? preConn
          : postConn;
      if (targetConn) {
        targetConn.enabled = true;
        targetConn.chainBypassed = false;
        if (!targetConn.processorSlotIds) targetConn.processorSlotIds = [];
        if (!targetConn.processorSlotIds.includes(slotId)) {
          targetConn.processorSlotIds.push(slotId);
        }
      }

      engine.updateUniversalRouting(next);
      refreshSnapshot();
    },
    [engine, refreshSnapshot]
  );

  const handleSwapChannelPostEqInserts = useCallback(
    (channelIndex: number) => {
      const chNum = channelIndex + 1;
      const snap = engine.getSnapshot();
      const next = ensureThreeChannelInsertSlots(
        cloneUniversalRoutingConfig(snap.universalRouting),
        snap.machineProfile
      );
      const conn = next.connections.find(
        (c) => c.type === 'insert' && c.sourceNodeId === `ch-${chNum}:post-eq`
      );
      if (!conn?.processorSlotIds || conn.processorSlotIds.length < 2) return;
      const tmp = conn.processorSlotIds[0];
      conn.processorSlotIds[0] = conn.processorSlotIds[1];
      conn.processorSlotIds[1] = tmp;
      engine.updateUniversalRouting(next);
      refreshSnapshot();
    },
    [engine, refreshSnapshot]
  );

  const handleSelectTapePlaybackSlotProcessor = useCallback(
    (trackIndex: number, slotId: string, procType: UniversalProcessorType) => {
      if (procType !== 'bypass' && !isProcessorCompatibleWithFormat(procType, 'mono')) return;
      const trackNum = trackIndex + 1;
      const pointId = `tape-${trackNum}:tape-playback`;
      const snap = engine.getSnapshot();
      const next = ensureThreeChannelInsertSlots(
        cloneUniversalRoutingConfig(snap.universalRouting),
        snap.machineProfile
      );
      const desc = getProcessorDescriptor(procType);
      const slot = next.processorSlots.find((s) => s.id === slotId);
      if (slot) {
        slot.processorType = procType;
        slot.label = desc.name;
        slot.bypassed = false;
        slot.params = getDefaultParamsForRoute(procType, 'insert');
      } else {
        next.processorSlots.push({
          id: slotId,
          label: desc.name,
          processorType: procType,
          bypassed: false,
          params: getDefaultParamsForRoute(procType, 'insert'),
        });
      }
      let conn = next.connections.find((c) => c.type === 'insert' && c.sourceNodeId === pointId);
      if (!conn) {
        conn = {
          id: `conn-insert-tape${trackNum}-playback`,
          type: 'insert',
          sourceNodeId: pointId,
          destinationNodeId: pointId,
          signalType: 'insert-chain',
          channelFormat: 'mono',
          conversionMode: 'auto',
          enabled: true,
          chainBypassed: false,
          virtualExternal: false,
          params: { gain: 1, pan: 0 },
          processorSlotIds: [slotId],
        };
        next.connections.push(conn);
      } else {
        conn.enabled = true;
        conn.chainBypassed = false;
        if (!conn.processorSlotIds) conn.processorSlotIds = [];
        if (!conn.processorSlotIds.includes(slotId)) {
          conn.processorSlotIds.push(slotId);
        }
      }
      engine.updateUniversalRouting(next);
      refreshSnapshot();
    },
    [engine, refreshSnapshot]
  );

  const handleAddChannelInsert = useCallback(
    (channelIndex: number, procType: UniversalProcessorType) => {
      if (procType === 'bypass' || !isProcessorCompatibleWithFormat(procType, 'mono')) return;
      const chNum = channelIndex + 1;
      const pointId = `ch-${chNum}:post-preamp`;
      const next = cloneUniversalRoutingConfig(engine.getSnapshot().universalRouting);
      const desc = getProcessorDescriptor(procType);

      let conn = next.connections.find((c) => c.type === 'insert' && c.sourceNodeId === pointId);
      if (!conn) {
        conn = {
          id: `conn-insert-ch${chNum}-post-preamp`,
          type: 'insert',
          sourceNodeId: pointId,
          destinationNodeId: pointId,
          signalType: 'insert-chain',
          channelFormat: 'mono',
          conversionMode: 'auto',
          enabled: true,
          chainBypassed: false,
          virtualExternal: false,
          params: { gain: 1, pan: 0 },
          processorSlotIds: [],
        };
        next.connections.push(conn);
      }
      if (!conn.processorSlotIds) conn.processorSlotIds = [];
      conn.enabled = true;
      conn.chainBypassed = false;

      if (conn.processorSlotIds.length === 1) {
        const onlySlot = next.processorSlots.find((s) => s.id === conn!.processorSlotIds![0]);
        if (onlySlot && onlySlot.processorType === 'bypass') {
          onlySlot.processorType = procType;
          onlySlot.label = desc.name;
          onlySlot.bypassed = false;
          onlySlot.params = getDefaultParamsForRoute(procType, 'insert');
          engine.updateUniversalRouting(next);
          refreshSnapshot();
          return;
        }
      }

      const slotId = `slot-ch${chNum}-ins-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
      next.processorSlots.push({
        id: slotId,
        label: desc.name,
        processorType: procType,
        bypassed: false,
        params: getDefaultParamsForRoute(procType, 'insert'),
      });
      conn.processorSlotIds.push(slotId);
      engine.updateUniversalRouting(next);
      refreshSnapshot();
    },
    [engine, refreshSnapshot]
  );

  const handleToggleChannelInsertBypass = useCallback(
    (slotId: string) => {
      const slot = engine
        .getSnapshot()
        .universalRouting.processorSlots.find((s) => s.id === slotId);
      if (!slot || slot.processorType === 'bypass') return;
      engine.updateUniversalSlotParams(slotId, {}, !slot.bypassed);
      refreshSnapshot();
    },
    [engine, refreshSnapshot]
  );

  const handleReorderChannelInsert = useCallback(
    (channelIndex: number, slotId: string, delta: -1 | 1) => {
      const chNum = channelIndex + 1;
      const pointId = `ch-${chNum}:post-preamp`;
      const next = cloneUniversalRoutingConfig(engine.getSnapshot().universalRouting);
      const conn = next.connections.find((c) => c.type === 'insert' && c.sourceNodeId === pointId);
      const list = conn?.processorSlotIds;
      if (!list) return;
      const idx = list.indexOf(slotId);
      const targetIdx = idx + delta;
      if (idx < 0 || targetIdx < 0 || targetIdx >= list.length) return;
      const tmp = list[idx];
      list[idx] = list[targetIdx];
      list[targetIdx] = tmp;
      engine.updateUniversalRouting(next);
      refreshSnapshot();
    },
    [engine, refreshSnapshot]
  );

  const handleRemoveChannelInsert = useCallback(
    (channelIndex: number, slotId: string) => {
      const chNum = channelIndex + 1;
      const pointId = `ch-${chNum}:post-preamp`;
      const next = cloneUniversalRoutingConfig(engine.getSnapshot().universalRouting);
      const conn = next.connections.find((c) => c.type === 'insert' && c.sourceNodeId === pointId);
      if (conn?.processorSlotIds) {
        conn.processorSlotIds = conn.processorSlotIds.filter((id) => id !== slotId);
      }
      if (slotId === `slot-ch${chNum}-access`) {
        const legacy = next.processorSlots.find((s) => s.id === slotId);
        if (legacy) {
          legacy.processorType = 'bypass';
          legacy.bypassed = false;
          legacy.params = {};
        }
      } else {
        next.processorSlots = next.processorSlots.filter((s) => s.id !== slotId);
      }
      engine.updateUniversalRouting(next);
      refreshSnapshot();
    },
    [engine, refreshSnapshot]
  );

  const handleChannelFxSendChange = useCallback(
    (
      channelIndex: number,
      busId: 'fx-bus-1' | 'fx-bus-2',
      patch: { gain?: number; insertTap?: SendInsertTap }
    ) => {
      const chNum = channelIndex + 1;
      const srcId = `ch-${chNum}`;
      const currentRouting = engine.getSnapshot().universalRouting;
      const existing = currentRouting.connections.find(
        (c) => c.type === 'send' && c.sourceNodeId === srcId && c.destinationNodeId === busId
      );
      if (existing) {
        const nextGain = patch.gain ?? existing.params.gain;
        engine.updateUniversalConnectionParams(existing.id, {
          enabled: nextGain > 0.005,
          gain: nextGain,
          preFader: false,
          ...(patch.insertTap !== undefined ? { insertTap: patch.insertTap } : {}),
        });
        refreshSnapshot();
        return;
      }

      const next = cloneUniversalRoutingConfig(currentRouting);
      const gain = patch.gain ?? 0;
      next.connections.push({
        id: `conn-send-ch${chNum}-${busId}-${Date.now()}`,
        type: 'send',
        sourceNodeId: srcId,
        destinationNodeId: busId,
        signalType: 'aux-feed',
        channelFormat: 'stereo',
        conversionMode: 'mono-to-stereo-pan',
        enabled: gain > 0.005,
        virtualExternal: true,
        params: {
          gain,
          pan: 0,
          preFader: false,
          insertTap: patch.insertTap ?? 'post-fx2',
        },
      });
      engine.updateUniversalRouting(next);
      refreshSnapshot();
    },
    [engine, refreshSnapshot]
  );

  const handleChangeMasterFxProcessor = useCallback(
    (busId: 'fx-bus-1' | 'fx-bus-2', processorType: UniversalProcessorType) => {
      if (processorType !== 'bypass' && !isProcessorCompatibleWithFormat(processorType, 'stereo')) {
        return;
      }
      const next = cloneUniversalRoutingConfig(engine.getSnapshot().universalRouting);
      const bus = next.buses.find((b) => b.id === busId);
      if (!bus) return;
      const desc = getProcessorDescriptor(processorType);
      const isBypassSelection = processorType === 'bypass';
      bus.chainBypassed = false;

      const busSlots = bus.insertSlotIds
        .map((sid) => next.processorSlots.find((s) => s.id === sid))
        .filter((s): s is ProcessorRackSlotConfig => Boolean(s));

      if (isBypassSelection) {
        const primaryId = bus.insertSlotIds[0] ?? (busId === 'fx-bus-1' ? 'slot-fx1-reverb' : 'slot-fx2-delay');
        const removedIds = new Set(bus.insertSlotIds.filter((id) => id !== primaryId));
        let primarySlot = next.processorSlots.find((s) => s.id === primaryId);
        if (!primarySlot) {
          primarySlot = {
            id: primaryId,
            label: desc.name,
            processorType: 'bypass',
            bypassed: true,
            params: {},
          };
          next.processorSlots.push(primarySlot);
        } else {
          primarySlot.processorType = 'bypass';
          primarySlot.label = desc.name;
          primarySlot.bypassed = true;
          primarySlot.params = {};
        }
        bus.insertSlotIds = [primaryId];
        if (removedIds.size > 0) {
          next.processorSlots = next.processorSlots.filter(
            (s) =>
              !removedIds.has(s.id) ||
              next.connections.some((c) => c.processorSlotIds?.includes(s.id)) ||
              next.buses.some((b) => b.id !== busId && b.insertSlotIds.includes(s.id)) ||
              next.returns.some((r) => r.insertSlotIds.includes(s.id))
          );
        }
        engine.updateUniversalRouting(next);
        refreshSnapshot();
        return;
      }

      const activePrimary =
        busSlots.find((s) => s.processorType !== 'bypass' && !s.bypassed) ??
        busSlots.find((s) => s.processorType !== 'bypass') ??
        busSlots[0];

      let slot = activePrimary;
      if (!slot) {
        const slotId = busId === 'fx-bus-1' ? 'slot-fx1-reverb' : 'slot-fx2-delay';
        slot = {
          id: slotId,
          label: desc.name,
          processorType,
          bypassed: false,
          params: getDefaultParamsForRoute(processorType, 'parallel-fx'),
        };
        next.processorSlots.push(slot);
        bus.insertSlotIds.unshift(slotId);
      } else {
        slot.processorType = processorType;
        slot.label = desc.name;
        slot.bypassed = false;
        slot.params = getDefaultParamsForRoute(processorType, 'parallel-fx');
      }

      engine.updateUniversalRouting(next);
      refreshSnapshot();
    },
    [engine, refreshSnapshot]
  );

  const handleToggleMasterFxBypass = useCallback(
    (busId: 'fx-bus-1' | 'fx-bus-2') => {
      const next = cloneUniversalRoutingConfig(engine.getSnapshot().universalRouting);
      const bus = next.buses.find((b) => b.id === busId);
      if (!bus) return;
      const nonBypassSlots = bus.insertSlotIds
        .map((sid) => next.processorSlots.find((s) => s.id === sid))
        .filter((s): s is ProcessorRackSlotConfig => Boolean(s))
        .filter((s) => s.processorType !== 'bypass');
      if (nonBypassSlots.length === 0) return;

      const hasAnyActive = !bus.chainBypassed && nonBypassSlots.some((s) => !s.bypassed);
      bus.chainBypassed = false;
      for (const s of nonBypassSlots) {
        s.bypassed = hasAnyActive;
      }
      engine.updateUniversalRouting(next);
      refreshSnapshot();
    },
    [engine, refreshSnapshot]
  );

  const handleEditMasterFx = useCallback(
    (_busId: 'fx-bus-1' | 'fx-bus-2') => {
      // External FX editor removed.
    },
    []
  );

  const handleSelectMasterInsertProcessor = useCallback(
    (slotId: string, processorType: UniversalProcessorType) => {
      if (processorType !== 'bypass' && !isProcessorCompatibleWithFormat(processorType, 'stereo')) {
        return;
      }
      const snap = engine.getSnapshot();
      const next = ensureThreeChannelInsertSlots(
        cloneUniversalRoutingConfig(snap.universalRouting),
        snap.machineProfile
      );
      const desc = getProcessorDescriptor(processorType);
      const isBypass = processorType === 'bypass';
      let slot = next.processorSlots.find((s) => s.id === slotId);
      if (!slot) {
        slot = {
          id: slotId,
          label: desc.name,
          processorType,
          bypassed: isBypass,
          params: isBypass ? {} : getDefaultParamsForRoute(processorType, 'insert'),
        };
        next.processorSlots.push(slot);
      } else {
        slot.processorType = processorType;
        slot.label = desc.name;
        slot.bypassed = isBypass;
        slot.params = isBypass ? {} : getDefaultParamsForRoute(processorType, 'insert');
      }
      const conn = next.connections.find(
        (c) => c.type === 'insert' && c.sourceNodeId === 'master:master-bus'
      );
      if (conn) {
        conn.enabled = true;
        if (!isBypass) conn.chainBypassed = false;
        if (!conn.processorSlotIds) conn.processorSlotIds = [];
        if (!conn.processorSlotIds.includes(slotId)) conn.processorSlotIds.push(slotId);
      }
      engine.updateUniversalRouting(next);
      refreshSnapshot();
    },
    [engine, refreshSnapshot]
  );

  const handleToggleMasterInsertBypass = useCallback(
    (slotId: string) => {
      const routing = engine.getSnapshot().universalRouting;
      const conn = routing.connections.find(
        (c) => c.type === 'insert' && c.sourceNodeId === 'master:master-bus'
      );
      const slot = routing.processorSlots.find((s) => s.id === slotId);
      if (!slot || slot.processorType === 'bypass') return;
      if (conn?.chainBypassed) {
        const next = cloneUniversalRoutingConfig(routing);
        const nextConn = next.connections.find(
          (c) => c.type === 'insert' && c.sourceNodeId === 'master:master-bus'
        );
        const nextSlot = next.processorSlots.find((s) => s.id === slotId);
        if (nextConn) nextConn.chainBypassed = false;
        if (nextSlot) nextSlot.bypassed = false;
        engine.updateUniversalRouting(next);
      } else {
        engine.updateUniversalSlotParams(slotId, {}, !slot.bypassed);
      }
      refreshSnapshot();
    },
    [engine, refreshSnapshot]
  );

  const handleToggleMasterChainBypass = useCallback(() => {
    const snap = engine.getSnapshot();
    const next = ensureThreeChannelInsertSlots(
      cloneUniversalRoutingConfig(snap.universalRouting),
      snap.machineProfile
    );
    const conn = next.connections.find(
      (c) => c.type === 'insert' && c.sourceNodeId === 'master:master-bus'
    );
    if (!conn) return;
    conn.chainBypassed = !conn.chainBypassed;
    engine.updateUniversalRouting(next);
    refreshSnapshot();
  }, [engine, refreshSnapshot]);

  const handleEditMasterInsertSlot = useCallback((_slotId: string, _slotIndex: number) => {
    // External FX editor removed.
  }, []);

  const channelHandlers = useMemo(
    () =>
      channelIndices.map((idx) => ({
        onOpenFx: () => handleFocusChannelFx(idx),
        onSelectSlotProcessor: (slotId: string, procType: UniversalProcessorType) =>
          handleSelectChannelSlotProcessor(idx, slotId, procType),
        onSwapPostEq: () => handleSwapChannelPostEqInserts(idx),
        onAddInsert: (procType: UniversalProcessorType) => handleAddChannelInsert(idx, procType),
        onToggleInsertBypass: (slotId: string) => handleToggleChannelInsertBypass(slotId),
        onReorderInsert: (slotId: string, delta: -1 | 1) =>
          handleReorderChannelInsert(idx, slotId, delta),
        onRemoveInsert: (slotId: string) => handleRemoveChannelInsert(idx, slotId),
        onEditInsertSlot: (_slotId: string) => {
          // External FX editor removed.
        },
        onFxSendChange: (
          busId: 'fx-bus-1' | 'fx-bus-2',
          patch: { gain?: number; insertTap?: SendInsertTap }
        ) => handleChannelFxSendChange(idx, busId, patch),
        onChange: (next: ChannelMixerState) => {
          engine.updateChannel(idx, next);
          scheduleContinuousRefresh();
        },
        onAudioInputChange: async (deviceId: string, inputChannel: number) => {
          setRecordingError(null);
          await engine.setChannelAudioInput(idx, deviceId, inputChannel);
          refreshSnapshot();
        },
        onAccessInsertChange: (ins: UniversalProcessorType) => {
          engine.setChannelAccessInsert(idx, ins);
          refreshSnapshot();
        },
        onImportAudioFile: async (file: File) => {
          if (idx >= 4) return;
          setRecordingError(null);
          try {
            const decoded = await engine.decodeAudioFileForChannelImport(file);
            const sourceCh = (idx + 1) as 1 | 2 | 3 | 4;
            if (decoded.numberOfChannels <= 1) {
              if (engine.hasChannelRecordedAudio(idx as 0 | 1 | 2 | 3)) {
                setImportDialogState({
                  mode: 'mono-overwrite',
                  targetChannel: sourceCh,
                  decoded,
                });
              } else {
                engine.importDecodedMonoToChannel(idx as 0 | 1 | 2 | 3, decoded);
                refreshSnapshot();
              }
              return;
            }

            const otherChannels = ([1, 2, 3, 4] as const).filter((ch) => ch !== sourceCh);
            const preferredEmpty =
              otherChannels.find((ch) => !engine.hasChannelRecordedAudio((ch - 1) as 0 | 1 | 2 | 3)) ??
              otherChannels[0];
            setImportDialogState({
              mode: 'stereo',
              leftChannel: sourceCh,
              rightChannel: preferredEmpty,
              decoded,
            });
          } catch (err) {
            setRecordingError(
              err instanceof Error
                ? err.message
                : `No se pudo importar el archivo "${file.name}".`
            );
          }
        },
      })),
    [
      channelIndices,
      engine,
      handleAddChannelInsert,
      handleChannelFxSendChange,
      handleFocusChannelFx,
      handleRemoveChannelInsert,
      handleReorderChannelInsert,
      handleSelectChannelSlotProcessor,
      handleSwapChannelPostEqInserts,
      handleToggleChannelInsertBypass,
      refreshSnapshot,
      scheduleContinuousRefresh,
    ]
  );

  const handleToggleDbx = useCallback(
    (enabled: boolean) => {
      engine.setDbxEnabled(enabled);
      refreshSnapshot();
    },
    [engine, refreshSnapshot]
  );

  const handleChangeDbxSwitches = useCallback(
    (patch: { tracks12?: boolean; tracks34?: boolean; track4SyncBypass?: boolean }) => {
      engine.setDbxTrackSwitches(patch);
      refreshSnapshot();
    },
    [engine, refreshSnapshot]
  );

  const handleToggleDolbyB = useCallback(
    (enabled: boolean) => {
      engine.setDolbyBEnabled(enabled);
      refreshSnapshot();
    },
    [engine, refreshSnapshot]
  );

  const handleToggleDolbyCServiceBypass = useCallback(
    (bypass: boolean) => {
      engine.setDolbyCServiceBypass(bypass);
      refreshSnapshot();
    },
    [engine, refreshSnapshot]
  );

  const handleChangeFostexMeterMode = useCallback(
    (mode: FostexMeterMode) => {
      engine.setFostexMeterMode(mode);
      refreshSnapshot();
    },
    [engine, refreshSnapshot]
  );

  const handleChangeFostexTrackRecordState = useCallback(
    async (trackIndex: 0 | 1 | 2 | 3, nextState: TrackRecordState) => {
      setRecordingError(null);
      const res = await engine.setFostexTrackRecordState(trackIndex, nextState);
      if (!res.ok && res.errorMessage) {
        setRecordingError(res.errorMessage);
      }
      refreshSnapshot();
    },
    [engine, refreshSnapshot]
  );

  const handleChangeFostexPhonesSource = useCallback(
    (source: FostexPhonesSource) => {
      engine.setFostexPhonesSource(source);
      refreshSnapshot();
    },
    [engine, refreshSnapshot]
  );

  const handleChangeFostexAuxInLevels = useCallback(
    (auxIn1: number, auxIn2: number) => {
      engine.setFostexAuxInLevels(auxIn1, auxIn2);
      scheduleContinuousRefresh();
    },
    [engine, scheduleContinuousRefresh]
  );

  const handleChangeRecordingMode = useCallback(
    (mode: RecordingMode) => {
      engine.setRecordingMode(mode);
      setRecordingError(null);
      refreshSnapshot();
    },
    [engine, refreshSnapshot]
  );

  const handleConnectMicrophone = useCallback(async () => {
    setRecordingError(null);
    await engine.connectMicrophone();
    refreshSnapshot();
  }, [engine, refreshSnapshot]);

  const handleEnsureAudioDevices = useCallback(() => {
    void engine.ensureAudioInputDevices();
  }, [engine]);

  const handleEnumerateNativeDevices = useCallback(
    (preferredBackend?: Parameters<AudioEngine['getNativeAudioDevices']>[0]) =>
      engine.getNativeAudioDevices(preferredBackend),
    [engine]
  );

  // Isolate pre-fader input signal polling (~10 Hz) in an external per-channel store so <App /> does not re-render on level ticks
  const hasAnyMicLineChannel = useMemo(
    () =>
      session.mixer.channels.some(
        (c) =>
          isExternalChannelInput(c.inputSelect) ||
          (Boolean(c.monitorEnabled) && c.monitorSource === 'input')
      ),
    [session.mixer.channels]
  );
  const { subscribeChannelInputSignal } = useInputSignalFeed(
    engine,
    hasAnyMicLineChannel || snapshot.micConnected
  );

  const handleTriggerSynthNote = useCallback(
    async (freq: number) => {
      await engine.triggerTestSynthNote(freq, 0.45);
    },
    [engine]
  );

  const handleResetCounter = useCallback(() => {
    engine.resetZeroCounter();
    refreshSnapshot();
  }, [engine, refreshSnapshot]);

  const handleZeroReturn = useCallback(() => {
    engine.zeroReturn();
    refreshSnapshot();
  }, [engine, refreshSnapshot]);

  const handleChangePitch = useCallback(
    (frac: number) => {
      engine.setPitch(frac);
      scheduleContinuousRefresh();
    },
    [engine, scheduleContinuousRefresh]
  );

  const handleTogglePitchEnabled = useCallback(
    (enabled: boolean) => {
      engine.setPitchEnabled(enabled);
      refreshSnapshot();
    },
    [engine, refreshSnapshot]
  );

  const handleChangeTapeSpeed = useCallback(
    (ips: 1.875 | 3.75) => {
      engine.setTapeSpeedIps(ips);
      refreshSnapshot();
    },
    [engine, refreshSnapshot]
  );

  const handleSetMemory = useCallback(() => {
    engine.setMemoryAtCurrentPosition();
    refreshSnapshot();
  }, [engine, refreshSnapshot]);

  const handleClearMemory = useCallback(() => {
    engine.clearMemory();
    refreshSnapshot();
  }, [engine, refreshSnapshot]);

  const handleSearchMemory = useCallback(() => {
    engine.searchMemory();
    refreshSnapshot();
  }, [engine, refreshSnapshot]);

  const handleChangeZeroReturnMode = useCallback(
    (mode: 'stop' | 'play') => {
      engine.setZeroReturnMode(mode);
      refreshSnapshot();
    },
    [engine, refreshSnapshot]
  );

  const handleToggleRehearsal = useCallback(
    (enabled: boolean) => {
      engine.setRehearsalEnabled(enabled);
      refreshSnapshot();
    },
    [engine, refreshSnapshot]
  );

  const handleChangeFormulation = useCallback(
    (formId: TapeFormulationId) => {
      engine.setCassetteFormulation(formId);
      refreshSnapshot();
    },
    [engine, refreshSnapshot]
  );

  const handleSeekMeters = useCallback(
    (targetMeters: number) => {
      engine.seekToMeters(targetMeters);
      refreshSnapshot();
    },
    [engine, refreshSnapshot]
  );

  const handlePlay = useCallback(async () => {
    mixdownStopAbCallbackRef.current?.();
    setRecordingError(null);
    await engine.play();
    refreshSnapshot();
  }, [engine, refreshSnapshot]);

  const handleStop = useCallback(() => {
    mixdownStopAbCallbackRef.current?.();
    setRecordingError(null);
    engine.stop();
    refreshSnapshot();
  }, [engine, refreshSnapshot]);

  const handlePause = useCallback(() => {
    engine.pause();
    refreshSnapshot();
  }, [engine, refreshSnapshot]);

  const handleRewind = useCallback(() => {
    engine.rewind();
    refreshSnapshot();
  }, [engine, refreshSnapshot]);

  const handleFastForward = useCallback(() => {
    engine.fastForward();
    refreshSnapshot();
  }, [engine, refreshSnapshot]);

  const handleRecordReady = useCallback(() => {
    void handleRecordAction('ready');
  }, [handleRecordAction]);

  const handleRecordOrPunchIn = useCallback(() => {
    const curState = engine.getSnapshot().session.transport.state;
    const kind = curState === 'RECORD' || curState === 'PLAY' ? 'punch' : 'record';
    void handleRecordAction(kind);
  }, [engine, handleRecordAction]);

  const handleToggleLoop = useCallback(() => {
    engine.toggleLoop();
    refreshSnapshot();
  }, [engine, refreshSnapshot]);

  const handleSetLoopIn = useCallback(
    (meters: number | null) => {
      engine.setLoopInMeters(meters);
      refreshSnapshot();
    },
    [engine, refreshSnapshot]
  );

  const handleSetLoopOut = useCallback(
    (meters: number | null) => {
      engine.setLoopOutMeters(meters);
      refreshSnapshot();
    },
    [engine, refreshSnapshot]
  );

  const handleClearLoop = useCallback(() => {
    engine.setLoopPoints(null, null);
    refreshSnapshot();
  }, [engine, refreshSnapshot]);


  const handleChangeMonitoringMode = useCallback(
    (mode: MonitoringMode) => {
      engine.setMonitoringMode(mode);
      refreshSnapshot();
    },
    [engine, refreshSnapshot]
  );

  const handleChangeMasterFader = useCallback(
    (val: number) => {
      engine.setMasterFader(val);
      scheduleContinuousRefresh();
    },
    [engine, scheduleContinuousRefresh]
  );

  const handleChangeAuxReturnGain = useCallback(
    (val: number) => {
      engine.setAuxReturnGain(val);
      scheduleContinuousRefresh();
    },
    [engine, scheduleContinuousRefresh]
  );

  const handleToggleAuxLoopback = useCallback(
    (enabled: boolean) => {
      engine.setAuxLoopback(enabled);
      refreshSnapshot();
    },
    [engine, refreshSnapshot]
  );

  const handleChangePhonesLevel = useCallback(
    (val: number) => {
      engine.setPhonesLevel(val);
      scheduleContinuousRefresh();
    },
    [engine, scheduleContinuousRefresh]
  );

  const handleChangeRouting = useCallback(
    (next: UniversalRoutingGraphConfig) => {
      engine.updateUniversalRouting(next);
      refreshSnapshot();
    },
    [engine, refreshSnapshot]
  );

  const handleUpdateSlotParams = useCallback(
    (slotId: string, params: Record<string, number>, bypassed?: boolean) => {
      engine.updateUniversalSlotParams(slotId, params, bypassed);
      scheduleContinuousRefresh();
    },
    [engine, scheduleContinuousRefresh]
  );

  const handleUpdateSlotSignalMode = useCallback(
    (slotId: string, signalMode: SignalChannelFormat) => {
      engine.updateSlotSignalMode(slotId, signalMode);
      refreshSnapshot();
    },
    [engine, refreshSnapshot]
  );

  const handleUpdateConnectionParams = useCallback(
    (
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
      engine.updateUniversalConnectionParams(connId, patch);
      scheduleContinuousRefresh();
    },
    [engine, scheduleContinuousRefresh]
  );

  const handleUpdateReturnState = useCallback(
    (
      retId: string,
      patch: {
        volume?: number;
        pan?: number;
        mute?: boolean;
        solo?: boolean;
        chainBypassed?: boolean;
      }
    ) => {
      engine.updateUniversalReturnState(retId, patch);
      scheduleContinuousRefresh();
    },
    [engine, scheduleContinuousRefresh]
  );

  const handleOpenAdvancedMatrix = useCallback(() => {
    setOpenDialog('routing');
  }, []);

  const handleOpenCassetteDialog = useCallback(() => {
    setCassetteDialogInitialTab('cassettes');
    setOpenDialog('cassettes');
  }, []);

  const handleOpenCompatibilityLab = useCallback(() => {
    setCassetteDialogInitialTab('compat-lab');
    setOpenDialog('cassettes');
  }, []);

  const handleDuplicatePermanentReference = useCallback(() => {
    engine.duplicatePermanentReferenceToEditable();
    refreshSnapshot();
  }, [engine, refreshSnapshot]);

  const handleOpenFxDockFromView = useCallback(() => {
    // External FX dock removed.
  }, []);

  const handleDismissAudioInputError = useCallback(() => {
    engine.clearAudioInputError();
    refreshSnapshot();
  }, [engine, refreshSnapshot]);

  const handlePlaySync = useCallback(() => {
    void handlePlay();
  }, [handlePlay]);

  const handleRecordSync = useCallback(() => {
    void handleRecordAction('record');
  }, [handleRecordAction]);

  const handleRecordReadySync = useCallback(() => {
    void handleRecordAction('ready');
  }, [handleRecordAction]);

  const handleAriaTransportAction = useCallback(
    (
      action:
        | 'rew'
        | 'stop'
        | 'play'
        | 'ff'
        | 'rec'
        | 'pause'
        | 'eject'
        | 'reset-counter'
    ) => {
      switch (action) {
        case 'play':
          handlePlaySync();
          break;
        case 'stop':
          handleStop();
          break;
        case 'pause':
          handlePause();
          break;
        case 'rec':
          handleRecordSync();
          break;
        case 'rew':
          handleRewind();
          break;
        case 'ff':
          handleFastForward();
          break;
        case 'reset-counter':
          handleResetCounter();
          break;
        case 'eject':
          handleOpenCassetteDialog();
          break;
      }
    },
    [
      handlePlaySync,
      handleStop,
      handlePause,
      handleRecordSync,
      handleRewind,
      handleFastForward,
      handleResetCounter,
      handleOpenCassetteDialog,
    ]
  );

  const handleChannelAudioInputChangeByIndex = useCallback(
    (chIdx: number, deviceId: string, inCh: number) => {
      void channelHandlers[chIdx]?.onAudioInputChange(deviceId, inCh);
    },
    [channelHandlers]
  );

  const handleImportAudioFileByChannel = useCallback(
    (chIdx: number, file: File) => {
      void channelHandlers[chIdx]?.onImportAudioFile(file);
    },
    [channelHandlers]
  );

  const handleEditChannelInsertSlotByIndex = useCallback(
    (chIdx: number, slotId: string) => {
      channelHandlers[chIdx]?.onEditInsertSlot(slotId);
    },
    [channelHandlers]
  );

  const handleImportTrackFile = useCallback(
    (trackIdx: number, file: File) => {
      setRecordingError(null);
      void engine
        .importAudioFileToTrack(trackIdx as 0 | 1 | 2 | 3, file)
        .then(() => refreshSnapshot())
        .catch((err) => {
          setRecordingError(
            err instanceof Error
              ? err.message
              : `No se pudo importar "${file.name}".`
          );
        });
    },
    [engine, refreshSnapshot]
  );

  const handleEditTapePlaybackSlot = useCallback(
    (_trackIdx: number, _slotId: string) => {
      // External FX editor removed.
    },
    []
  );

  const handleClarionUpdateExtension = useCallback(
    (updater: (prev: any) => any) => {
      engine.updateClarion5500Extension(updater);
      scheduleContinuousRefresh();
    },
    [engine, scheduleContinuousRefresh]
  );

  const handleClarionDispatchStereoDeckCommand = useCallback(
    (
      cmd: Parameters<AudioEngine['dispatchClarionStereoDeckCommand']>[0],
      val?: Parameters<AudioEngine['dispatchClarionStereoDeckCommand']>[1]
    ) => {
      engine.dispatchClarionStereoDeckCommand(cmd, val);
      refreshSnapshot();
    },
    [engine, refreshSnapshot]
  );

  const handleClarionInsertNewBlankSecondaryCassette = useCallback(
    (params: Parameters<AudioEngine['insertNewBlankSecondaryCassette']>[0]) => {
      engine.insertNewBlankSecondaryCassette(params);
      refreshSnapshot();
    },
    [engine, refreshSnapshot]
  );

  const handleClarionExportSecondaryCassetteJson = useCallback(
    () => engine.exportPortableSecondaryCassetteJson(),
    [engine]
  );

  const handleClarionImportSecondaryCassetteBundle = useCallback(
    (bundle: Parameters<AudioEngine['insertSecondaryCassetteBundle']>[0]) => {
      const res = engine.insertSecondaryCassetteBundle(bundle);
      refreshSnapshot();
      return res;
    },
    [engine, refreshSnapshot]
  );

  const handleYamahaUpdateExtension = useCallback(
    (updater: (prev: any) => any) => {
      engine.updateYamahaMt44Extension(updater);
      scheduleContinuousRefresh();
    },
    [engine, scheduleContinuousRefresh]
  );

  const handleFostexX15UpdateExtension = useCallback(
    (updater: (prev: any) => any) => {
      engine.updateFostexX15Extension(updater);
      scheduleContinuousRefresh();
    },
    [engine, scheduleContinuousRefresh]
  );

  const handleCutecUpdateExtension = useCallback(
    (updater: (prev: any) => any) => {
      engine.updateCutecMr402Extension(updater);
      scheduleContinuousRefresh();
    },
    [engine, scheduleContinuousRefresh]
  );

  const handleCutecPressRecordOnly = useCallback(() => {
    const res = engine.pressCutecRecordKeyOnly();
    setRecordingError(res.errorMessage);
    refreshSnapshot();
  }, [engine, refreshSnapshot]);

  const handleCutecPressPlayAndRecord = useCallback(() => {
    setRecordingError(null);
    void engine.pressCutecPlayAndRecord(false).then((res) => {
      if (!res.ok) {
        if (res.requiresDestructiveConfirmation && res.warningMessage) {
          setConfirmEraseState({
            open: true,
            message: res.warningMessage,
            pendingAction: 'record',
          });
        } else if (res.errorMessage) {
          setRecordingError(res.errorMessage);
        }
      }
      refreshSnapshot();
    });
  }, [engine, refreshSnapshot]);

  const handleCutecToggleRemotePunch = useCallback(() => {
    setRecordingError(null);
    const res = engine.toggleCutecRemotePunchFootswitch();
    if (!res.ok && res.errorMessage) {
      setRecordingError(res.errorMessage);
    }
    refreshSnapshot();
  }, [engine, refreshSnapshot]);

  const handleCutecEjectCassette = useCallback(() => {
    setRecordingError(null);
    engine.ejectCutecCassette();
    refreshSnapshot();
  }, [engine, refreshSnapshot]);

  const handleAutomationTouch = useCallback(
    (target: string, touched: boolean) => {
      if (touched) {
        activeAutomationTouchesRef.current.add(target);
      } else {
        activeAutomationTouchesRef.current.delete(target);
      }
      engine.setAutomationTouch(target as AutomationTargetKey, touched);
      if (!touched && !isContinuousDragActive()) {
        flushContinuousRefresh();
      }
    },
    [engine, flushContinuousRefresh, isContinuousDragActive]
  );

  const resolvedRouting = useMemo(
    () =>
      hardwareConfig.recording.resolveRouting(
        session.recordingMode,
        channelRoutingPeerStates,
        snapshot.availablePhysicalInputs
      ),
    [hardwareConfig.recording, session.recordingMode, channelRoutingPeerStates, snapshot.availablePhysicalInputs]
  );

  const isTrackArmed = (trackIdx: number): boolean => {
    if (hardwareConfig.controls.hasTrackRecStateMachine && session.trackRecStates) {
      const st = session.trackRecStates[trackIdx];
      return st === 'record-ready' || st === 'record';
    }
    return resolvedRouting.armedTrackIndices.includes(trackIdx as 0 | 1 | 2 | 3);
  };

  const hasTestSynthChannel = useMemo(
    () => session.mixer.channels.some((c) => c.audioInputDeviceId === 'test-synth'),
    [session.mixer.channels]
  );

  const connectedDeviceSummary = useMemo(() => {
    const connectedReal = snapshot.audioInputDevices.find((d) => !d.isVirtual && d.connected);
    if (!connectedReal) return null;
    return `${connectedReal.label} (${connectedReal.channelCount} ch)`;
  }, [snapshot.audioInputDevices]);

  const { hasCustomPreOrEq, faceplateEqBadge } = useMemo(() => {
    const custom = session.mixer.channels.some(
      (ch) =>
        (ch.preampModelId ?? activeMachineId) !== activeMachineId ||
        (ch.eqModelId ?? activeMachineId) !== activeMachineId ||
        Boolean(ch.preampBypassed) ||
        Boolean(ch.eqBypassed)
    );
    const activeEqModules = session.mixer.channels.map((ch) =>
      resolveEqualizerModuleConfig(ch.eqModelId ?? activeMachineId, hardwareConfig.equalizer)
    );
    const activeEqKeys = new Set(
      activeEqModules.map((mod) => `${mod.config.topology}:${mod.config.gainRangeDb.value}`)
    );
    const badge =
      activeEqKeys.size > 1
        ? 'PRE/EQ MIXTO'
        : activeEqModules[0]?.config.topology === 'two-band-shelving'
          ? `BAXANDALL ±${activeEqModules[0].config.gainRangeDb.value}dB`
          : activeEqModules[0]?.config.topology === 'two-band-bass-treble'
            ? `BASS/TREBLE ±${activeEqModules[0].config.gainRangeDb.value}dB`
            : activeEqModules[0]?.config.topology === 'two-band-shelf-peak'
              ? `EQ 300Hz/4kHz ±${activeEqModules[0].config.gainRangeDb.value}dB`
              : activeEqModules[0]?.config.topology === 'single-band-high-shelf'
                ? `TONE 10kHz ±${activeEqModules[0].config.gainRangeDb.value}dB`
                : `PARAMÉTRICO ±${activeEqModules[0]?.config.gainRangeDb.value ?? 15}dB`;
    return { hasCustomPreOrEq: custom, faceplateEqBadge: badge };
  }, [session.mixer.channels, activeMachineId, hardwareConfig.equalizer]);

  const automationActiveCount = useMemo(
    () => snapshot.automation.lanes.filter((l) => l.points.length > 0).length,
    [snapshot.automation.lanes]
  );

  return (
    <UiDragCoalesceProvider value={uiDragCoalesceValue}>
    <div
      className={`h-screen w-full overflow-hidden case-backdrop flex flex-col ${chassisThemeClass}`}
    >
      {/* Unified Compact Header: C.A.S.E. v1.0 + Active Machine + Machine Switcher + Nav + CTA */}
      <header
        style={{
          backgroundColor: 'var(--case-header-bg)',
          borderColor: 'var(--case-border)',
          color: 'var(--case-ink)',
        }}
        className="border-b px-2 py-[1px] flex flex-nowrap items-center justify-between gap-1.5 shrink-0 overflow-hidden"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <div className="flex items-baseline gap-1.5 leading-none shrink-0">
            <h1
              style={{ color: 'var(--case-ink)' }}
              className="font-display font-bold text-[12.5px] tracking-wider whitespace-nowrap"
            >
              C.A.S.E. v1.0
            </h1>
            <span
              style={{ color: 'var(--case-ink-muted)' }}
              className="hidden 2xl:inline text-[7.5px] font-mono tracking-tight whitespace-nowrap"
            >
              Classic Analog Studio Emulator
            </span>
          </div>

          {/* Active Session Portastudio + In-App Machine Switcher */}
          <div className="flex items-center gap-1 shrink-0">
            <span
              data-testid="active-session-machine-label"
              style={{
                backgroundColor: 'var(--case-panel-2)',
                borderColor: 'var(--case-border)',
                color: 'var(--case-ink)',
              }}
              className="border rounded-[4px] px-1.5 py-0 text-[9.5px] font-display font-bold tracking-wider whitespace-nowrap leading-tight"
              title="Modelo activo para esta sesión"
            >
              {activeMachineMenuLabel}
            </span>
            <select
              aria-label="Cambiar portaestudio"
              data-testid="machine-switcher-select"
              value=""
              onChange={(e) => {
                const targetId = e.target.value as MachineId;
                if (!targetId || targetId === activeMachineId) return;
                handleSwitchMachine(targetId);
              }}
              title="Cambiar entre portaestudios conservando la sesión y arquitectura aislada de cada modelo"
              className="case-select px-1.5 py-0 text-[9.5px] font-sans font-semibold whitespace-nowrap cursor-pointer leading-tight"
            >
              <option value="" disabled>
                Cambiar portaestudio
              </option>
              {availableMachines.map((entry) => (
                <option key={entry.machineId} value={entry.machineId}>
                  {formatChronologicalMachineMenuLabel(entry)}
                  {entry.machineId === activeMachineId ? ' (activo)' : ''}
                </option>
              ))}
            </select>
          </div>

          <div
            style={{ color: 'var(--case-ink-muted)' }}
            className="hidden xl:flex items-center gap-1 text-[9px] font-mono tabular-nums min-w-0 truncate"
          >
            <span className="truncate max-w-[92px]">
              {session.productionMetadata?.title || cassette.shellState.label}
            </span>
            <span aria-hidden="true">·</span>
            <span className="whitespace-nowrap">
              {TAPE_PROFILES[cassette.formulationId]?.shortName ?? cassette.formulationId.toUpperCase()}
            </span>
            <span aria-hidden="true">·</span>
            <span>{cassette.lengthCode}</span>
            <span aria-hidden="true">·</span>
            <span>{speedText}</span>
            <span aria-hidden="true">·</span>
            <span
              data-testid="topbar-sample-rate-badge"
              title={
                snapshot.sampleRateMismatchWarning ??
                getSessionSampleRateInfo(resolveSessionSampleRate(session.sampleRate)).title
              }
              style={
                snapshot.srcActive
                  ? { color: 'var(--case-warn)' }
                  : undefined
              }
              className="whitespace-nowrap"
            >
              {getSessionSampleRateInfo(resolveSessionSampleRate(session.sampleRate)).badgeLabel}/24b
              {snapshot.srcActive ? ' · SRC' : ''}
            </span>
          </div>
        </div>

        <nav
          aria-label="Navegación principal"
          style={{ color: 'var(--case-ink)' }}
          className="hidden md:flex items-center gap-2 xl:gap-2.5 text-[10.5px] font-semibold"
        >
          <button
            type="button"
            data-testid="open-new-project-btn"
            onClick={() => {
              setProjectDialogMode('new');
              setOpenDialog('projects');
            }}
            className="hover:underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Nuevo proyecto
          </button>
          <button
            type="button"
            data-testid="open-existing-project-btn"
            onClick={() => {
              setProjectDialogMode('open');
              setOpenDialog('projects');
            }}
            className="hover:underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Abrir proyecto
          </button>
          <button
            type="button"
            data-testid="quick-save-project-btn"
            onClick={() => void handleSaveCurrentProject({ createBackup: true })}
            title={
              activeProject.dirty
                ? 'Hay cambios sin guardar en el proyecto actual'
                : 'Proyecto guardado'
            }
            className="hover:underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Guardar{activeProject.dirty ? ' *' : ''}
          </button>
          <button
            type="button"
            onClick={() => {
              setCassetteDialogInitialTab('cassettes');
              setOpenDialog('cassettes');
            }}
            className="hover:underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Cassettes y Sesiones
          </button>
          <button
            type="button"
            onClick={() => setOpenDialog('bounce')}
            className="hover:underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Bounce
          </button>
          <button
            type="button"
            onClick={() => setOpenDialog('routing')}
            className="hover:underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Ruteo Avanzado
          </button>
          <button
            type="button"
            onClick={() => setOpenDialog('audit')}
            className="hover:underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Auditoría Cinta
          </button>
          <button
            type="button"
            onClick={() => setOpenDialog('diagnostics')}
            title="Configuración de Audio, Dispositivos y Latencia"
            className="hover:underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Diagnóstico
          </button>
          <button
            type="button"
            data-testid="open-midi-nav-btn"
            onClick={() => setOpenDialog('midi')}
            className="hover:underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
          >
            MIDI
          </button>
        </nav>

        <button
          type="button"
          onClick={() => setOpenDialog('mixdown')}
          className="case-drawn-btn-accent px-2 py-[1px] text-[10px] font-display font-bold whitespace-nowrap shrink-0 cursor-pointer leading-tight"
        >
          Exportar Mixdown
        </button>
      </header>

      {/* Mobile secondary actions */}
      <div
        style={{
          backgroundColor: 'var(--case-bridge)',
          borderColor: 'var(--case-border)',
          color: 'var(--case-ink)',
        }}
        className="flex md:hidden items-center justify-between gap-2 border-b px-2 py-1 text-[10px] font-semibold flex-wrap overflow-hidden"
      >
        <button
          type="button"
          onClick={() => {
            setProjectDialogMode('new');
            setOpenDialog('projects');
          }}
          className="hover:underline whitespace-nowrap shrink-0 cursor-pointer"
        >
          Nuevo
        </button>
        <button
          type="button"
          onClick={() => {
            setProjectDialogMode('open');
            setOpenDialog('projects');
          }}
          className="hover:underline whitespace-nowrap shrink-0 cursor-pointer"
        >
          Abrir
        </button>
        <button
          type="button"
          onClick={() => {
            setCassetteDialogInitialTab('cassettes');
            setOpenDialog('cassettes');
          }}
          className="hover:underline whitespace-nowrap shrink-0 cursor-pointer"
        >
          Sesiones
        </button>
        <button
          type="button"
          onClick={() => setOpenDialog('bounce')}
          className="hover:underline whitespace-nowrap shrink-0 cursor-pointer"
        >
          Bounce
        </button>
        <button
          type="button"
          onClick={() => setOpenDialog('routing')}
          className="hover:underline whitespace-nowrap shrink-0 cursor-pointer"
        >
          Matriz FX
        </button>
        <button
          type="button"
          onClick={() => setOpenDialog('audit')}
          className="hover:underline whitespace-nowrap shrink-0 cursor-pointer"
        >
          Auditoría
        </button>
        <button
          type="button"
          onClick={() => setOpenDialog('diagnostics')}
          className="hover:underline whitespace-nowrap shrink-0 cursor-pointer"
        >
          Diagnóstico
        </button>
        <button
          type="button"
          onClick={() => setOpenDialog('midi')}
          className="hover:underline whitespace-nowrap shrink-0 cursor-pointer"
        >
          MIDI
        </button>
      </div>

      {/* Unified C.A.S.E. System Strip (Signal Architecture, Compatibility/Lab, Permanent Reference & Automation) */}
      <div
        data-testid="case-workspace-strip"
        style={{
          backgroundColor: 'var(--case-panel)',
          borderColor: 'var(--case-border-muted)',
          color: 'var(--case-ink)',
        }}
        className="border-b px-2 py-[1px] flex flex-nowrap items-center justify-between gap-1 text-[9.5px] font-mono tabular-nums overflow-hidden shrink-0"
      >
        <div className="flex flex-nowrap items-center gap-1.5 min-w-0">
          <span
            data-testid="workspace-arch-summary"
            style={{ color: 'var(--case-ink-muted)' }}
            className="whitespace-nowrap"
          >
            {snapshot.signalArchitecture.mixerChannels} CH MIX · {snapshot.signalArchitecture.recorderTracks} PISTAS REC · {snapshot.signalArchitecture.auxSends} AUX
          </span>
          <span
            data-testid="workspace-compat-summary"
            style={{
              backgroundColor:
                snapshot.cassetteCompatibility.caseType === 'A'
                  ? 'var(--case-panel-2)'
                  : snapshot.cassetteCompatibility.caseType === 'D'
                  ? 'var(--case-danger)'
                  : snapshot.cassetteCompatibility.caseType === 'C'
                  ? 'var(--case-accent-2)'
                  : 'var(--case-accent)',
              color:
                snapshot.cassetteCompatibility.caseType === 'A'
                  ? 'var(--case-ink)'
                  : snapshot.cassetteCompatibility.caseType === 'D'
                  ? 'var(--case-danger-ink)'
                  : snapshot.cassetteCompatibility.caseType === 'C'
                  ? 'var(--case-accent-2-ink)'
                  : 'var(--case-accent-ink)',
              borderColor: 'var(--case-border-muted)',
            }}
            className="px-1.5 py-0 border rounded-[2px] font-bold whitespace-nowrap leading-tight"
          >
            CLASE {snapshot.cassetteCompatibility.caseType}
            {snapshot.cassetteCompatibility.hasSpeedMismatch
              ? ` · ×${snapshot.cassetteCompatibility.playbackRateMultiplier.toFixed(2)}`
              : ''}
          </span>
          {cassette.isPermanentReference && (
            <span
              data-testid="workspace-permanent-ref-tag"
              style={{
                backgroundColor: 'var(--case-accent-2)',
                color: 'var(--case-accent-2-ink)',
              }}
              className="px-1.5 py-0 rounded-[2px] font-bold whitespace-nowrap leading-tight"
            >
              REF. PERMANENTE (~20s)
            </span>
          )}
          <button
            type="button"
            data-testid="workspace-open-compat-lab-btn"
            onClick={() => {
              setCassetteDialogInitialTab('compat-lab');
              setOpenDialog('cassettes');
            }}
            className="case-drawn-btn px-1.5 py-0 text-[9.5px] font-mono font-semibold cursor-pointer whitespace-nowrap leading-tight"
          >
            Compatibilidad y Lab{snapshot.experimentalLabConfig.enabled ? ' (ON)' : ''}
          </button>
          <button
            type="button"
            data-testid="workspace-open-components-btn"
            onClick={() => {
              setComponentManagerChannel(0);
              setOpenDialog('components');
            }}
            style={
              hasCustomPreOrEq
                ? {
                    backgroundColor: 'var(--case-accent)',
                    color: 'var(--case-accent-ink)',
                    borderColor: 'var(--case-border)',
                  }
                : undefined
            }
            className={`${
              hasCustomPreOrEq ? 'border rounded-[2px]' : 'case-drawn-btn'
            } px-1.5 py-0 text-[9.5px] font-mono font-semibold cursor-pointer whitespace-nowrap leading-tight`}
          >
            PRE / EQ{hasCustomPreOrEq ? ' (MOD)' : ''}
          </button>
          <button
            type="button"
            data-testid="workspace-open-mixer-bay-btn"
            onClick={() => {
              setMixerBayInitialView('bay');
              setOpenDialog('mixerBay');
            }}
            className="case-drawn-btn px-1.5 py-0 text-[9.5px] font-mono font-semibold cursor-pointer whitespace-nowrap leading-tight"
          >
            MIXER BAY
          </button>
          <button
            type="button"
            data-testid="workspace-open-universal-modules-btn"
            onClick={() => setOpenDialog('universalModules')}
            style={
              (snapshot.universalModules?.runtimeStats.activeCount ?? 0) > 0
                ? {
                    backgroundColor: 'var(--case-accent)',
                    color: 'var(--case-accent-ink)',
                    borderColor: 'var(--case-border)',
                  }
                : undefined
            }
            className={`${
              (snapshot.universalModules?.runtimeStats.activeCount ?? 0) > 0
                ? 'border rounded-[2px]'
                : 'case-drawn-btn'
            } px-1.5 py-0 text-[9.5px] font-mono font-semibold cursor-pointer whitespace-nowrap leading-tight`}
          >
            Módulos Universales
            {(snapshot.universalModules?.runtimeStats.activeCount ?? 0) > 0
              ? ` (${snapshot.universalModules?.runtimeStats.activeCount})`
              : ''}
          </button>
          <button
            type="button"
            data-testid="workspace-recall-ref-btn"
            onClick={() => {
              engine.recallPermanentReferenceCassette();
              refreshSnapshot();
            }}
            className="case-drawn-btn px-1.5 py-0 text-[9.5px] font-mono cursor-pointer whitespace-nowrap leading-tight"
          >
            Montar Ref. 20s
          </button>
          {cassette.isPermanentReference && (
            <button
              type="button"
              data-testid="workspace-duplicate-ref-btn"
              onClick={() => {
                engine.duplicatePermanentReferenceToEditable();
                refreshSnapshot();
              }}
              className="case-drawn-btn-accent px-1.5 py-0 text-[9.5px] font-mono font-bold cursor-pointer whitespace-nowrap leading-tight"
            >
              Duplicar editable
            </button>
          )}
        </div>

        <div className="flex flex-nowrap items-center gap-1 shrink-0">
          {snapshot.realtimeMixdown.recording && (
            <button
              type="button"
              onClick={() => setOpenDialog('mixdown')}
              style={{
                backgroundColor: 'var(--case-danger)',
                color: 'var(--case-danger-ink)',
              }}
              className="px-1.5 py-0 rounded-[2px] font-bold cursor-pointer whitespace-nowrap leading-tight"
            >
              REC MIXDOWN
            </button>
          )}
          <button
            type="button"
            data-testid="workspace-auto-toggle-btn"
            aria-pressed={snapshot.automation.enabled}
            onClick={() => {
              engine.setAutomationEnabled(!snapshot.automation.enabled);
              refreshSnapshot();
            }}
            style={
              snapshot.automation.enabled
                ? {
                    backgroundColor: 'var(--case-ok)',
                    color: 'var(--case-ok-ink)',
                    borderColor: 'var(--case-border)',
                  }
                : undefined
            }
            className="case-drawn-btn px-1.5 py-0 text-[9.5px] font-mono font-bold cursor-pointer whitespace-nowrap leading-tight"
          >
            AUTO {snapshot.automation.enabled ? 'ON' : 'OFF'}
          </button>

          <div className="case-well flex items-center gap-0.5 p-[1px]">
            {(['off', 'read', 'write', 'touch', 'latch'] as const).map((m) => {
              const active = snapshot.automation.globalMode === m;
              return (
                <button
                  key={m}
                  type="button"
                  data-testid={`workspace-auto-mode-${m}`}
                  onClick={() => {
                    engine.setAutomationMode(m);
                    refreshSnapshot();
                  }}
                  style={
                    active
                      ? { backgroundColor: 'var(--case-accent)', color: 'var(--case-accent-ink)' }
                      : { color: 'var(--case-well-muted)' }
                  }
                  className="px-1 py-0 text-[8.5px] font-mono font-bold rounded-[1px] cursor-pointer uppercase leading-tight"
                >
                  {m}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            data-testid="workspace-open-auto-btn"
            onClick={() => setOpenDialog('automation')}
            className="case-drawn-btn-accent px-1.5 py-0 text-[9.5px] font-mono font-bold cursor-pointer whitespace-nowrap leading-tight"
          >
            Automatización ({automationActiveCount})
          </button>
        </div>
      </div>

      {/* Tablet/Mobile Panel Switcher */}
      <div className="lg:hidden px-3 pt-2">
        <div className="case-well grid grid-cols-4 gap-1 p-1">
          {(
            [
              {
                id: 'mixer',
                label:
                  channelCount > 4
                    ? `Mixer 1–${channelCount}`
                    : channelCount === 2
                    ? 'Mixer A/B'
                    : 'Mixer 1–4',
              },
              { id: 'transport', label: 'Cassette' },
              { id: 'master', label: 'Master' },
              { id: 'fx', label: 'Rack FX' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setMobileTab(t.id)}
              style={
                mobileTab === t.id
                  ? {
                      backgroundColor: 'var(--case-accent)',
                      color: 'var(--case-accent-ink)',
                    }
                  : { color: 'var(--case-well-muted)' }
              }
              className="py-1.5 text-[11px] font-display font-bold rounded-[3px] whitespace-nowrap cursor-pointer"
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Single-Screen Console Chassis */}
      <main
        className="flex-1 w-full min-w-0 min-h-0 px-0 py-0 flex items-stretch overflow-hidden"
      >
        <ViewportFitFrame
          layoutKey={
            isAriaR504
              ? `${activeMachineId}-${mixerBayState.activeMixerId ?? 'none'}`
              : activeMachineId
          }
        >
        <div className="case-chassis flex-1 min-h-full w-full flex overflow-hidden">
          {/* Left Wood / Drawn Side Cheek */}
          <div
            style={{ borderColor: 'var(--case-border)' }}
            className={`hidden sm:block ${
              channelCount > 4 ? 'w-1.5 2xl:w-2.5' : 'w-2.5'
            } machine-cheek border-r-[1.5px] shrink-0`}
          />

          {/* Console Interior: Clarion Modular Rack OR Yamaha RB30 Modular Rack OR Standard 2-Column Hardware Console + Lower Universal FX Rack */}
          <div className="flex-1 flex flex-col min-w-0">
            {isClarion5500 && activeClarionExtension ? (
              <div className="flex-1 flex flex-col min-w-0">
                <Suspense
                  key="clarion-5500"
                  fallback={<HardwareInterfaceFallback machineLabel={activeMachineMenuLabel} />}
                >
                  null
                </Suspense>
              </div>
            ) : isYamahaMt44 && activeYamahaExtension ? (
              <div className="flex-1 flex flex-col min-w-0">
                <Suspense
                  key="yamaha-mt44"
                  fallback={<HardwareInterfaceFallback machineLabel={activeMachineMenuLabel} />}
                >
                  null
                </Suspense>
              </div>
            ) : isFostexX15 && activeFostexX15Extension ? (
              <div className="flex-1 flex flex-col min-w-0">
                <Suspense
                  key="fostex-x15"
                  fallback={<HardwareInterfaceFallback machineLabel={activeMachineMenuLabel} />}
                >
                  null
                </Suspense>
              </div>
            ) : isAriaR504 ? (
              <div className="flex-1 flex flex-col min-w-0 min-h-0">
                <Suspense
                  key="aria-r504"
                  fallback={<HardwareInterfaceFallback machineLabel={activeMachineMenuLabel} />}
                >
                  null
                </Suspense>
              </div>
            ) : isCutecMr402 && activeCutecExtension ? (
              <div className="flex-1 flex flex-col min-w-0">
                <Suspense
                  key="cutec-mr402"
                  fallback={<HardwareInterfaceFallback machineLabel={activeMachineMenuLabel} />}
                >
                  null
                </Suspense>
              </div>
            ) : (
            <div
              className={`grid grid-cols-1 ${
                channelCount > 4
                  ? 'lg:grid-cols-[732px_minmax(0,1fr)] xl:grid-cols-[732px_minmax(0,1fr)] 2xl:grid-cols-[816px_minmax(0,1fr)]'
                  : 'lg:grid-cols-[588px_1fr] xl:grid-cols-[596px_1fr] 2xl:grid-cols-[620px_1fr]'
              } min-w-0 flex-1`}
            >
              {/* LEFT ZONE: Machine Faceplate 4- or 6-Channel Mixer */}
              {(!isCompactMobileViewport || mobileTab === 'mixer') && (
              <div
                style={{ borderColor: 'var(--case-border)' }}
                className={`machine-faceplate border-b-[1.5px] lg:border-b-0 lg:border-r-[1.5px] overflow-hidden flex flex-col ${
                  mobileTab === 'mixer' ? 'flex' : 'hidden lg:flex'
                }`}
              >
                <div
                  style={{
                    backgroundColor: 'var(--case-faceplate-header)',
                    color: 'var(--case-faceplate-header-ink)',
                    borderBottomColor: 'var(--case-faceplate-stripe)',
                  }}
                  className="px-2 py-0 border-b-[2px] flex items-center justify-between gap-2 text-[9px] font-mono shrink-0"
                >
                  {isFostex250 ? (
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        style={{ color: 'var(--case-accent)' }}
                        className="font-display font-extrabold tracking-[0.14em] text-[13px] leading-none"
                      >
                        FOSTEX
                      </span>
                      <span
                        style={{ color: 'var(--case-face-ink)' }}
                        className="font-display font-bold tracking-[0.09em] text-[8.5px] truncate"
                      >
                        RECORDER / MIXER MODEL 250 ({hardwareConfig.identity.releaseYear})
                      </span>
                    </div>
                  ) : (
                    <span className="font-bold truncate">
                      {isTeac144
                        ? `${hardwareConfig.identity.shortName} (${hardwareConfig.identity.releaseYear}) · MEZCLADOR 4 CANALES`
                        : isTascam246
                        ? `${hardwareConfig.identity.shortName} (${hardwareConfig.identity.releaseYear}) · MEZCLADOR 6 CANALES`
                        : `${hardwareConfig.identity.shortName} (${hardwareConfig.identity.releaseYear}) · SECCIÓN DE MEZCLA`}
                    </span>
                  )}
                  <div className="flex items-center gap-2">
                    {hasCustomPreOrEq && (
                      <button
                        type="button"
                        onClick={handleRestoreFactoryModules}
                        aria-label="Restaurar módulos PRE y EQ originales"
                        title={`Restaurar PRE y EQ originales de fábrica de ${hardwareConfig.identity.shortName} en los ${channelCount} canales`}
                        className="case-drawn-btn px-1.5 py-0 text-[8.5px] font-mono font-bold whitespace-nowrap cursor-pointer"
                      >
                        PRE/EQ fábrica
                      </button>
                    )}
                    <span style={{ color: 'var(--case-accent-2)' }} className="whitespace-nowrap font-bold">
                      {faceplateEqBadge}
                      {' · '}
                      {hardwareConfig.noiseReduction.system === 'dolby-c'
                        ? 'DOLBY C'
                        : hardwareConfig.noiseReduction.system === 'dolby-b'
                        ? 'DOLBY B'
                        : 'DBX II'}
                      {' · '}
                      {isFostex250 ? '4 PISTAS' : session.recordingMode === 'sync' ? 'SYNC' : '4 CH REC'}
                    </span>
                  </div>
                </div>

                <div
                  className={`grid ${
                    channelCount === 6 ? 'grid-cols-6 min-w-[732px]' : 'grid-cols-4 min-w-[580px]'
                  } flex-1`}
                >
                  {session.mixer.channels.map((ch, idx) => (
                    <ChannelStrip244
                      key={ch.id}
                      channelIndex={idx}
                      state={ch}
                      allChannels={channelRoutingPeerStates}
                      recordingMode={session.recordingMode}
                      availablePhysicalInputs={snapshot.availablePhysicalInputs}
                      audioInputDevices={snapshot.audioInputDevices}
                      hasEnumeratedAudioDevices={snapshot.hasEnumeratedAudioDevices}
                      subscribeChannelInputSignal={subscribeChannelInputSignal}
                      inputMeter={telemetry.channelMeters[idx]?.input}
                      subscribeLiveTelemetry={subscribeLiveTelemetry}
                      masterFaderZero={session.mixer.masterFader <= 0.01}
                      accessInsert={snapshot.accessInserts[idx] ?? 'bypass'}
                      inputInsertSlot={channelInputInsertSlots[idx]}
                      insertSlots={channelInputInsertSlotLists[idx]}
                      postEqInsertSlots={channelPostEqSlotLists[idx]}
                      fxSendA={channelFxSends[idx].fxA}
                      fxSendB={channelFxSends[idx].fxB}
                      overloadLedLit={Boolean(telemetry.channelOverloadLeds[idx])}
                      isArmedForRec={idx < 4 ? isTrackArmed(idx) : false}
                      isActivelyRecording={
                        idx < 4 &&
                        (isFostex250
                          ? (session.transport.state === 'RECORD' || session.transport.state === 'PLAY') &&
                            session.trackRecStates?.[idx] === 'record'
                          : session.transport.state === 'RECORD' && isTrackArmed(idx))
                      }
                      hasRecordedAudio={idx < 4 ? session.tracks[idx].recordings.length > 0 : false}
                      hardwareConfig={hardwareConfig}
                      activeFxCount={channelFxCounts[idx]}
                      onOpenChannelFx={channelHandlers[idx].onOpenFx}
                      onOpenComponentManager={(chIdx) => {
                        setComponentManagerChannel(chIdx);
                        setOpenDialog('components');
                      }}
                      onSelectChannelSlotProcessor={channelHandlers[idx].onSelectSlotProcessor}
                      onSwapPostEqInserts={channelHandlers[idx].onSwapPostEq}
                      onAddInsert={channelHandlers[idx].onAddInsert}
                      onToggleInsertBypass={channelHandlers[idx].onToggleInsertBypass}
                      onReorderInsert={channelHandlers[idx].onReorderInsert}
                      onRemoveInsert={channelHandlers[idx].onRemoveInsert}
                      onEditInsertSlot={channelHandlers[idx].onEditInsertSlot}
                      onFxSendChange={channelHandlers[idx].onFxSendChange}
                      onChange={channelHandlers[idx].onChange}
                      onAudioInputChange={channelHandlers[idx].onAudioInputChange}
                      onDetectAudioDevices={handleConnectMicrophone}
                      onEnsureAudioDevices={handleEnsureAudioDevices}
                      onRecordingConflict={setRecordingError}
                      onAccessInsertChange={channelHandlers[idx].onAccessInsertChange}
                      onImportAudioFile={channelHandlers[idx].onImportAudioFile}
                      onAutomationTouch={handleAutomationTouch}
                    />
                  ))}
                </div>

                {isFostex250 && (
                  <div
                    aria-hidden="true"
                    className="fostex-orange-strip grid grid-cols-4 px-2 py-[1px] text-[7.5px] font-display font-bold tracking-[0.12em] text-center shrink-0 min-w-[580px]"
                  >
                    <span>CHANNEL 1</span>
                    <span>CHANNEL 2</span>
                    <span>CHANNEL 3</span>
                    <span>CHANNEL 4</span>
                  </div>
                )}

                {isFostex250 && (
                  <div
                    data-testid="fostex-front-jack-ledge"
                    className="fostex-front-lip px-2 py-[2px] flex items-center justify-between gap-2 text-[7px] font-mono shrink-0 min-w-[580px]"
                  >
                    <div className="grid grid-cols-4 gap-2 flex-1">
                      {session.mixer.channels.map((ch, idx) => (
                        <FostexFrontJackButton
                          key={ch.id}
                          channel={ch}
                          channelIndex={idx}
                          subscribeChannelInputSignal={subscribeChannelInputSignal}
                          onChange={channelHandlers[idx].onChange}
                        />
                      ))}
                    </div>

                    <div
                      style={{ borderColor: 'var(--case-border)' }}
                      className="flex items-center gap-2 pl-2 border-l shrink-0"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          handleChangeFostexPhonesSource(
                            session.fostexPhonesSource === 'off' ? 'monmix' : 'off'
                          )
                        }
                        title="Tomas frontales PHONES 1 & 2 (1/4&quot;) — Clic para activar/silenciar auriculares"
                        className="flex items-center gap-1 cursor-pointer"
                      >
                        <span className="w-3 h-3 rounded-full border-[1.5px] border-[#9aa2af] bg-[#0b0c0e] flex items-center justify-center">
                          <span className="w-1 h-1 rounded-full bg-[#374151]" />
                        </span>
                        <span className="w-3 h-3 rounded-full border-[1.5px] border-[#9aa2af] bg-[#0b0c0e] flex items-center justify-center">
                          <span className="w-1 h-1 rounded-full bg-[#374151]" />
                        </span>
                        <span
                          style={{
                            color:
                              session.fostexPhonesSource === 'off'
                                ? 'var(--case-face-ink-muted)'
                                : 'var(--case-face-ink)',
                          }}
                          className="font-bold tracking-wider whitespace-nowrap"
                        >
                          PHONES 1·2
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={handleRecordOrPunchIn}
                        title="Jack PUNCH IN/OUT remoto (pedal [P])"
                        className="flex items-center gap-1 cursor-pointer"
                      >
                        <span
                          style={{
                            borderColor:
                              session.transport.state === 'RECORD'
                                ? 'var(--case-danger)'
                                : '#6b7280',
                          }}
                          className="w-3 h-3 rounded-full border-[1.5px] bg-[#0b0c0e] flex items-center justify-center"
                        >
                          <span className="w-1 h-1 rounded-full bg-[#272b33]" />
                        </span>
                        <span
                          style={{ color: 'var(--case-face-ink-muted)' }}
                          className="font-bold tracking-wider whitespace-nowrap"
                        >
                          PUNCH
                        </span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
              )}

              {/* RIGHT ZONE: Meter Bridge + Cassette Deck + Transport/Master + Universal FX Dock */}
              {(!isCompactMobileViewport || mobileTab !== 'mixer') && (
              <div
                style={{ backgroundColor: 'var(--case-shell)' }}
                className={`${
                  channelCount > 4 ? 'p-[1px] 2xl:p-[2px]' : 'p-[2px]'
                } flex-col gap-[2px] min-w-0 justify-between ${
                  mobileTab === 'mixer' ? 'hidden lg:flex' : 'flex'
                }`}
              >
                {(!isCompactMobileViewport || mobileTab === 'transport') && (
                <div
                  className={`flex flex-col gap-[2px] ${
                    mobileTab === 'transport' ? 'flex' : 'hidden lg:flex'
                  }`}
                >
                  <MeterBridge244
                    telemetry={telemetry}
                    subscribeLiveTelemetry={subscribeLiveTelemetry}
                    dbxEnabled={session.mixer.dbxGlobalEnabled}
                    dbxTracks12Enabled={session.mixer.dbxTracks12Enabled}
                    dbxTracks34Enabled={session.mixer.dbxTracks34Enabled}
                    dbxTrack4SyncBypass={session.mixer.dbxTrack4SyncBypass}
                    fostexMeterMode={session.fostexMeterMode}
                    trackRecStates={session.trackRecStates}
                    dolbyBEnabled={
                      hardwareConfig.identity.machineId === 'teac-144' &&
                      hardwareConfig.noiseReduction.system === 'dolby-b' &&
                      hardwareConfig.noiseReduction.switchable
                        ? typeof session.mixer.dolbyBEnabled === 'boolean'
                          ? session.mixer.dolbyBEnabled
                          : hardwareConfig.noiseReduction.enabledByDefault
                        : undefined
                    }
                    dolbyCServiceBypass={Boolean(session.mixer.dolbyCServiceBypass)}
                    recordingMode={session.recordingMode}
                    micConnected={snapshot.micConnected}
                    connectedDeviceSummary={connectedDeviceSummary}
                    availablePhysicalInputs={snapshot.availablePhysicalInputs}
                    hasTestSynthChannel={hasTestSynthChannel}
                    audioInputError={snapshot.audioInputError}
                    hardwareConfig={hardwareConfig}
                    channels={channelRoutingPeerStates}
                    transportState={session.transport.state}
                    onToggleDolbyB={
                      hardwareConfig.identity.machineId === 'teac-144' &&
                      hardwareConfig.noiseReduction.system === 'dolby-b' &&
                      hardwareConfig.noiseReduction.switchable
                        ? handleToggleDolbyB
                        : undefined
                    }
                    onToggleDbx={handleToggleDbx}
                    onChangeDbxSwitches={handleChangeDbxSwitches}
                    onChangeFostexMeterMode={handleChangeFostexMeterMode}
                    onChangeFostexTrackRecordState={handleChangeFostexTrackRecordState}
                    onChangeRecordingMode={handleChangeRecordingMode}
                    onConnectMicrophone={handleConnectMicrophone}
                    onDismissAudioInputError={handleDismissAudioInputError}
                    onTriggerSynthNote={handleTriggerSynthNote}
                  />

                  <CassetteBay244
                    cassette={cassette}
                    transport={session.transport}
                    reelGeometry={reelGeometry}
                    subscribeLiveTelemetry={subscribeLiveTelemetry}
                    tracks={session.tracks}
                    signalActivity={snapshot.trackSignalActivity}
                    loop={snapshot.loop}
                    loopError={snapshot.loopError}
                    hardwareConfig={hardwareConfig}
                    compatibility={snapshot.cassetteCompatibility}
                    experimentalLabEnabled={snapshot.experimentalLabConfig.enabled}
                    onOpenCompatibilityLab={handleOpenCompatibilityLab}
                    onOpenCassetteLibrary={() => setOpenDialog('cassetteLibrary')}
                    onDuplicatePermanentReference={handleDuplicatePermanentReference}
                    onResetCounter={handleResetCounter}
                    onZeroReturn={handleZeroReturn}
                    onChangePitch={handleChangePitch}
                    onTogglePitchEnabled={handleTogglePitchEnabled}
                    onChangeTapeSpeed={handleChangeTapeSpeed}
                    onChangeFormulation={handleChangeFormulation}
                    onSeekMeters={handleSeekMeters}
                    onSetLoopIn={handleSetLoopIn}
                    onSetLoopOut={handleSetLoopOut}
                    onClearLoop={handleClearLoop}
                  />
                </div>
                )}

                {(!isCompactMobileViewport || mobileTab === 'transport' || mobileTab === 'master') && (
                <div
                  className={`flex-col gap-[2px] ${
                    mobileTab === 'transport' || mobileTab === 'master' ? 'flex' : 'hidden lg:flex'
                  }`}
                >
                  {(!isCompactMobileViewport || mobileTab === 'transport') && (
                  <div
                    className={
                      mobileTab === 'transport' ? 'flex flex-col' : 'hidden lg:flex lg:flex-col'
                    }
                  >
                    <TransportPanel244
                      transport={session.transport}
                      pedalArmed={snapshot.pedalArmed}
                      recordingError={recordingError}
                      loopEnabled={snapshot.loop.enabled}
                      loopError={snapshot.loopError}
                      hardwareConfig={hardwareConfig}
                      onPlay={handlePlay}
                      onStop={handleStop}
                      onPause={handlePause}
                      onRewind={handleRewind}
                      onFastForward={handleFastForward}
                      onRecordReady={handleRecordReady}
                      onRecordOrPunchIn={handleRecordOrPunchIn}
                      onToggleLoop={handleToggleLoop}
                      onZeroReturn={handleZeroReturn}
                      onSetMemory={handleSetMemory}
                      onClearMemory={handleClearMemory}
                      onSearchMemory={handleSearchMemory}
                      onChangeZeroReturnMode={handleChangeZeroReturnMode}
                      onToggleRehearsal={handleToggleRehearsal}
                    />
                  </div>
                  )}

                  {(!isCompactMobileViewport || mobileTab === 'master') && (
                  <div
                    className={
                      mobileTab === 'master' ? 'flex flex-col' : 'hidden lg:flex lg:flex-col'
                    }
                  >
                    <MasterCuePanel244
                      monitoringMode={session.monitoringMode}
                      masterFader={session.mixer.masterFader}
                      auxReturnGain={snapshot.auxReturnGain}
                      auxLoopback={snapshot.auxLoopback}
                      phonesLevel={snapshot.phonesLevel}
                      auxIn1Level={session.mixer.auxIn1Level ?? 1}
                      auxIn2Level={session.mixer.auxIn2Level ?? 1}
                      fostexPhonesSource={session.fostexPhonesSource ?? 'monmix'}
                      hardwareConfig={hardwareConfig}
                      masterMeters={telemetry.masterMeters}
                      masterPreFaderMeters={telemetry.masterPreFaderMeters}
                      subscribeLiveTelemetry={subscribeLiveTelemetry}
                      masterFxA={masterFxA}
                      masterFxB={masterFxB}
                      masterFxASlots={masterFxAInfo.slots}
                      masterFxBSlots={masterFxBInfo.slots}
                      masterFxABusChainBypassed={masterFxAInfo.chainBypassed}
                      masterFxBBusChainBypassed={masterFxBInfo.chainBypassed}
                      masterFxAReturn={masterFxAReturn}
                      masterFxBReturn={masterFxBReturn}
                      onChangeMasterFxProcessor={handleChangeMasterFxProcessor}
                      onToggleMasterFxBypass={handleToggleMasterFxBypass}
                      onEditMasterFx={handleEditMasterFx}
                      onUpdateMasterFxReturn={handleUpdateReturnState}
                      masterInsertSlots={masterInsertInfo.slots}
                      masterInsertChainBypassed={masterInsertInfo.chainBypassed}
                      onSelectMasterInsertProcessor={handleSelectMasterInsertProcessor}
                      onToggleMasterInsertBypass={handleToggleMasterInsertBypass}
                      onEditMasterInsertSlot={handleEditMasterInsertSlot}
                      onToggleMasterChainBypass={handleToggleMasterChainBypass}
                      onChangeMonitoringMode={handleChangeMonitoringMode}
                      onChangeMasterFader={handleChangeMasterFader}
                      onChangeAuxReturnGain={handleChangeAuxReturnGain}
                      onToggleAuxLoopback={handleToggleAuxLoopback}
                      onChangePhonesLevel={handleChangePhonesLevel}
                      onChangeFostexAuxInLevels={handleChangeFostexAuxInLevels}
                      onChangeFostexPhonesSource={handleChangeFostexPhonesSource}
                      onAutomationTouch={handleAutomationTouch}
                    />
                  </div>
                  )}
                </div>
                )}

                {isFostex250 && (
                  <div
                    aria-hidden="true"
                    className="fostex-orange-strip -mx-[3px] -mb-[3px] px-2 py-[1px] flex items-center justify-between text-[7.5px] font-display font-bold tracking-[0.12em] shrink-0"
                  >
                    <span>MASTER 1–2</span>
                    <span>RECORDER / MIXER MODEL 250</span>
                  </div>
                )}
              </div>
              )}
            </div>
            )}
          </div>

          {/* Right Wood / Drawn Side Cheek */}
          <div
            style={{ borderColor: 'var(--case-border)' }}
            className={`hidden sm:block ${
              channelCount > 4 ? 'w-1.5 2xl:w-2.5' : 'w-2.5'
            } machine-cheek border-l-[1.5px] shrink-0`}
          />
        </div>
        </ViewportFitFrame>
      </main>

      {/* Secondary Modals */}
      <CaseErrorBoundary
        variant="panel"
        title="No se pudo abrir el diálogo solicitado"
        resetKey={openDialog ?? 'none'}
        onClose={() => setOpenDialog(null)}
      >
        <Suspense fallback={null}>
        {confirmEraseState.open && (
          <ConfirmFourChEraseModal
            open
            message={confirmEraseState.message}
            onCancel={() => setConfirmEraseState((prev) => ({ ...prev, open: false }))}
            onConfirmEraseAndRecord={() => {
              const action = confirmEraseState.pendingAction;
              setConfirmEraseState((prev) => ({ ...prev, open: false }));
              void handleRecordAction(action, true);
            }}
          />
        )}

        {importDialogState && (
          <AudioImportAssignmentDialog
            state={importDialogState}
            targetSampleRate={resolveSessionSampleRate(session.sampleRate)}
            tracksHasAudio={[
              engine.hasChannelRecordedAudio(0),
              engine.hasChannelRecordedAudio(1),
              engine.hasChannelRecordedAudio(2),
              engine.hasChannelRecordedAudio(3),
            ]}
            onSelectRightChannel={(rightCh) => {
              setImportDialogState((prev) =>
                prev && prev.mode === 'stereo' && rightCh !== prev.leftChannel
                  ? { ...prev, rightChannel: rightCh }
                  : prev
              );
            }}
            onCancel={() => setImportDialogState(null)}
            onConfirm={() => {
              const current = importDialogState;
              if (!current) return;
              if (current.mode === 'mono-overwrite') {
                engine.importDecodedMonoToChannel(
                  (current.targetChannel - 1) as 0 | 1 | 2 | 3,
                  current.decoded
                );
                setImportDialogState(null);
                refreshSnapshot();
                return;
              }
              const res = engine.importDecodedStereoToChannels(
                (current.leftChannel - 1) as 0 | 1 | 2 | 3,
                (current.rightChannel - 1) as 0 | 1 | 2 | 3,
                current.decoded
              );
              if (!res.ok) {
                setRecordingError(res.error ?? 'Error al asignar canales estéreo.');
                return;
              }
              setImportDialogState(null);
              refreshSnapshot();
            }}
          />
        )}

        {openDialog === 'bounce' && (
          <BounceDialog
            open
            tracks={session.tracks}
            recordingMode={session.recordingMode}
            history={session.history}
            hardwareConfig={hardwareConfig}
            onClose={() => setOpenDialog(null)}
            onExecuteBounce={(sources, target) => {
              const res = engine.bounceTracks(sources, target);
              refreshSnapshot();
              return res;
            }}
          />
        )}

        {openDialog === 'mixdown' && (
          <MixdownDialog
            open
            hardwareConfig={hardwareConfig}
            sessionSampleRate={session.sampleRate}
            sessionId={session.id}
            cassetteId={cassette.id}
            projectName={session.productionMetadata.title}
            cassetteLabel={cassette.shellState.label}
            realtimeStatus={snapshot.realtimeMixdown}
            onGetRealtimeStatus={() => engine.getRealtimeMixdownStatus()}
            automationActiveCount={automationActiveCount}
            automationEnabled={snapshot.automation.enabled}
            onClose={() => setOpenDialog(null)}
            onAnalyzeOfflineMixdown={() => engine.analyzeOfflineMixdownReadiness()}
            onRenderMixdown={(deviceUsed, options) => {
              const res = engine.renderStereoMixdown(deviceUsed, options);
              refreshSnapshot();
              return res;
            }}
            onRenderMixdownAsync={async (deviceUsed, options) => {
              const res = await engine.renderStereoMixdownAsync(deviceUsed, options);
              refreshSnapshot();
              return res;
            }}
            onStartRealtimeMixdown={() => {
              const res = engine.startRealtimeMixdown();
              refreshSnapshot();
              return res;
            }}
            onStopRealtimeMixdown={(deviceUsed, options) => {
              const res = engine.stopRealtimeMixdown(deviceUsed, options);
              refreshSnapshot();
              return res;
            }}
            onApplyMixdownVersion={(version) => {
              const res = engine.applyMixdownVersionSnapshot(version);
              refreshSnapshot();
              return res;
            }}
            onCaptureSessionMixSnapshot={() => engine.captureSessionMixStateSnapshot()}
            onRestoreSessionMixSnapshot={(mixSnap) => {
              const res = engine.restoreSessionMixStateSnapshot(mixSnap);
              refreshSnapshot();
              return res;
            }}
            onPlayTransport={handlePlay}
            onStopTransport={handleStop}
            getMainAudioContext={() => engine.getMainAudioContext()}
            ensureMainAudioContext={() => engine.ensureAudioContext()}
            isTransportActive={engine.isTransportActiveOrRecording()}
            transportState={session.transport.state}
            onIsTransportActive={() => engine.isTransportActiveOrRecording()}
            onRegisterStopAbAudition={(stopFn) => {
              mixdownStopAbCallbackRef.current = stopFn;
            }}
            onReRecordExternalToTracks={(support, pair) => {
              const res = engine.importExternalMixdownToTrackPair(support, pair);
              refreshSnapshot();
              return res;
            }}
          />
        )}

        {openDialog === 'cassettes' && (
          <CassetteSessionDialog
            open
            initialTab={cassetteDialogInitialTab}
            currentSession={session}
            currentCassette={cassette}
            currentSecondaryCassette={secondaryCassetteState}
            hardwareConfig={hardwareConfig}
            signalArchitecture={snapshot.signalArchitecture}
            compatibility={snapshot.cassetteCompatibility}
            transferAvailability={snapshot.transferAvailability}
            experimentalLabConfig={snapshot.experimentalLabConfig}
            headCouplerSnapshot={snapshot.headCouplerSnapshot}
            getCurrentCassetteBundle={() => engine.getCassetteBundle()}
            getCurrentSecondaryCassetteBundle={() => engine.getSecondaryCassetteBundle()}
            getCanonicalPermanentReferenceBundle={() =>
              engine.createPermanentReferenceCassetteBundle('tascam-246')
            }
            exportCurrentCassetteJson={() => engine.exportPortableCassetteJson()}
            onClose={() => setOpenDialog(null)}
            onInsertNewBlankCassette={(params) => {
              engine.insertNewBlankCassette(params);
              refreshSnapshot();
            }}
            onInsertCassetteBundle={(bundle) => {
              const res = engine.insertCassetteBundle(bundle);
              refreshSnapshot();
              return res;
            }}
            onSetCassetteWriteProtected={(protectedFlag) => {
              const res = engine.setCassetteWriteProtected(protectedFlag);
              refreshSnapshot();
              return res;
            }}
            onSetSecondaryCassetteWriteProtected={(protectedFlag) => {
              const res = engine.setSecondaryCassetteWriteProtected(protectedFlag);
              refreshSnapshot();
              return res;
            }}
            onLoadFullSession={async (sess, bundle, secondaryBundle) => {
              const res = await engine.loadFullSessionAsync(sess, bundle, secondaryBundle);
              if (!res.ok && res.error) {
                setRecordingError(res.error);
              }
              refreshSnapshot();
              return res;
            }}
            onResetToDemo={async () => {
              const res = await engine.resetToDemoCassetteAsync();
              if (!res.ok && res.error) {
                setRecordingError(res.error);
              }
              refreshSnapshot();
              return res;
            }}
            onRecallPermanentReference={(srcMachineId) => {
              const res = engine.recallPermanentReferenceCassette(srcMachineId);
              refreshSnapshot();
              return res;
            }}
            onDuplicatePermanentReference={(label) => {
              const res = engine.duplicatePermanentReferenceToEditable(label);
              refreshSnapshot();
              return res;
            }}
            onExecuteTransfer={(procedure, options) => {
              const res = engine.executeTapeTransfer(procedure, options);
              refreshSnapshot();
              return res;
            }}
            onUpdateExperimentalLab={(patch) => {
              engine.setExperimentalLabConfig(patch);
              refreshSnapshot();
            }}
            onAnalyzeExternalBundle={(bundle) => engine.analyzeCassetteBundleCompatibility(bundle)}
            onDuplicateSession={async (title) => {
              const dup = await engine.duplicateSession(title);
              refreshSnapshot();
              return dup;
            }}
            isTransportBusy={engine.isTransportActiveOrRecording()}
            onCreateNewSession={async (params) => {
              const created = await engine.createNewSession(params);
              refreshSnapshot();
              return created;
            }}
            onChangeSessionSampleRate={async (targetRate, options) => {
              const res = await engine.changeSessionSampleRate(targetRate, options);
              refreshSnapshot();
              return res;
            }}
            audioBackendStatus={engine.getAudioBackendStatus()}
          />
        )}

        {openDialog === 'automation' && (
          <CaseAutomationDialog
            open
            automation={snapshot.automation}
            session={session}
            cassette={cassette}
            hardwareConfig={hardwareConfig}
            subscribeLiveTelemetry={subscribeLiveTelemetry}
            getAudioClockPositionMeters={() => engine.getAudioClockPositionMeters()}
            onClose={() => setOpenDialog(null)}
            onSetAutomationEnabled={(enabled) => {
              engine.setAutomationEnabled(enabled);
              refreshSnapshot();
            }}
            onSetAutomationMode={(mode) => {
              engine.setAutomationMode(mode);
              refreshSnapshot();
            }}
            onSetTouchReturnSeconds={(sec) => {
              engine.setAutomationTouchReturnSeconds(sec);
              refreshSnapshot();
            }}
            onSetChannelConfig={(chNum, patch) => {
              engine.setAutomationChannelConfig(chNum, patch);
              refreshSnapshot();
            }}
            onSetAutomationTouch={(target, touched) => {
              engine.setAutomationTouch(target, touched);
              refreshSnapshot();
            }}
            onUpsertAutomationPoint={(target, posMeters, val) => {
              engine.upsertAutomationPoint(target, posMeters, val);
              refreshSnapshot();
            }}
            onRemoveAutomationPoint={(target, pointId) => {
              engine.removeAutomationPoint(target, pointId);
              refreshSnapshot();
            }}
            onClearAutomationLane={(target) => {
              engine.clearAutomationLane(target);
              refreshSnapshot();
            }}
            onSetAutomationLaneConfig={(target, patch) => {
              engine.setAutomationLaneConfig(target, patch);
              refreshSnapshot();
            }}
            onReplaceAutomationState={(nextState) => {
              engine.replaceAutomationState(nextState);
              refreshSnapshot();
            }}
          />
        )}

        {openDialog === 'audit' && (
          <TechnicalAuditDialog
            open
            cassette={cassette}
            currentPositionMeters={session.transport.positionMeters}
            hardwareConfig={snapshot.hardwareConfig}
            dolbyCServiceBypass={Boolean(session.mixer.dolbyCServiceBypass)}
            onToggleDolbyCServiceBypass={handleToggleDolbyCServiceBypass}
            onClose={() => setOpenDialog(null)}
            onSimulateStorageAging={(years, tempC, humidityPct) => {
              const res = engine.simulateStorageAging(years, tempC, humidityPct);
              refreshSnapshot();
              return res;
            }}
            onAddPhysicalDefect={(params) => {
              engine.addPhysicalDefectAtCurrentPosition(params);
              refreshSnapshot();
            }}
            onRemovePhysicalDefect={(id) => {
              engine.removePhysicalDefect(id);
              refreshSnapshot();
            }}
          />
        )}

        {openDialog === 'routing' && (
          <UniversalRoutingDialog
            open
            routing={snapshot.universalRouting}
            machineProfile={snapshot.machineProfile}
            telemetry={telemetry}
            subscribeLiveTelemetry={subscribeLiveTelemetry}
            channels={session.mixer.channels}
            recordingMode={session.recordingMode}
            onClose={() => setOpenDialog(null)}
            onChangeRouting={handleChangeRouting}
            onUpdateSlotParams={handleUpdateSlotParams}
            onUpdateConnectionParams={handleUpdateConnectionParams}
            onUpdateReturnState={handleUpdateReturnState}
            onResetRouting={() => {
              engine.resetUniversalRouting();
              refreshSnapshot();
            }}
            onAutomationTouch={handleAutomationTouch}
          />
        )}

        {openDialog === 'diagnostics' && (() => {
          void diagnosticsTick;
          return (
            <ConnectionDiagnosticDialog
              open
              diagnostics={engine.getConnectionDiagnostics()}
              midiStatus={midiStatus}
              midiAssignableTargets={midiAssignableTargets}
              onClose={() => setOpenDialog(null)}
              onRefresh={() => {
                void engine.refreshAudioInputDevices().then(() => {
                  setDiagnosticsTick((t) => t + 1);
                });
              }}
              onConnectAudioDevice={async () => {
                await handleConnectMicrophone();
                setDiagnosticsTick((t) => t + 1);
              }}
              onSelectPerformanceProfile={async (profile) => {
                savePersistedPerformanceProfile(profile);
                await engine.setPerformanceProfile(profile);
                setDiagnosticsTick((t) => t + 1);
              }}
              onReinitializeAudioContext={async () => {
                await engine.reinitializeAudioContextForProfile();
                refreshSnapshot();
                setDiagnosticsTick((t) => t + 1);
              }}
              onTogglePerformanceInstrumentation={(enabled) => {
                engine.setPerformanceInstrumentationEnabled(enabled);
                setDiagnosticsTick((t) => t + 1);
              }}
              onResetPerformanceStats={() => {
                engine.resetPerformanceStats();
                setDiagnosticsTick((t) => t + 1);
              }}
              isTransportBusy={engine.isTransportActiveOrRecording()}
              onChangeSessionSampleRate={async (targetRate) => {
                await engine.changeSessionSampleRate(targetRate, { createBackupCassette: true });
                refreshSnapshot();
                setDiagnosticsTick((t) => t + 1);
              }}
              onConnectMidi={async () => {
                midiUserDisabledRef.current = false;
                await midiBridge.connectWebMidi();
                setDiagnosticsTick((t) => t + 1);
              }}
              onDisconnectMidi={() => {
                midiUserDisabledRef.current = true;
                midiBridge.disconnectWebMidi();
                setDiagnosticsTick((t) => t + 1);
              }}
              onMidiLearn={(target: CaseMidiControlTarget | null) => {
                if (target !== null && !midiUserDisabledRef.current) {
                  void midiBridge.ensureWebMidiConnected().catch(() => {});
                }
                midiBridge.setLearnTarget(target);
              }}
              onResetMidiMappings={() => {
                midiBridge.resetDefaultMappings();
              }}
              onOpenMidiConfigurator={() => setOpenDialog('midi')}
              onUpdateInputCustomLabel={(deviceSignature, inputChannel, customLabel) => {
                engine.setDeviceInputCustomLabel(deviceSignature, inputChannel, customLabel);
                refreshSnapshot();
                setDiagnosticsTick((t) => t + 1);
              }}
              onResetInputCustomLabels={(deviceSignature) => {
                engine.resetDeviceInputCustomLabels(deviceSignature);
                refreshSnapshot();
                setDiagnosticsTick((t) => t + 1);
              }}
              onInspectStreamChannels={(deviceId) => engine.inspectStreamPhysicalChannels(deviceId)}
              onCalibratePhysicalInputs={(cap1, cap2, deviceSignature) => {
                const res = engine.calibratePhysicalInputsFromCaptures(
                  cap1,
                  cap2,
                  deviceSignature
                );
                refreshSnapshot();
                setDiagnosticsTick((t) => t + 1);
                return res;
              }}
              onToggleStereoChannelSwap={(deviceSignature) => {
                engine.toggleStereoPhysicalChannelSwap(deviceSignature);
                refreshSnapshot();
                setDiagnosticsTick((t) => t + 1);
              }}
              onResetPhysicalChannelMapping={(deviceSignature) => {
                engine.resetPhysicalChannelMapping(deviceSignature);
                refreshSnapshot();
                setDiagnosticsTick((t) => t + 1);
              }}
              onMeasureLoopbackLatency={async (deviceId) => {
                const res = await engine.measureDeviceLoopbackLatency(deviceId);
                refreshSnapshot();
                setDiagnosticsTick((t) => t + 1);
                return res;
              }}
              onSetLatencyManualTrim={(deviceId, manualTrimMs, deviceLabel) => {
                engine.setDeviceLatencyManualTrim(deviceId, manualTrimMs, deviceLabel);
                refreshSnapshot();
                setDiagnosticsTick((t) => t + 1);
              }}
              onResetLatencyCalibration={(deviceId) => {
                engine.resetDeviceLatencyCalibration(deviceId);
                refreshSnapshot();
                setDiagnosticsTick((t) => t + 1);
              }}
              onEnumerateNativeDevices={handleEnumerateNativeDevices}
              onConfigureNativeBackend={async (cfg) => {
                const res = await engine.configureNativeAudioBackend(cfg);
                refreshSnapshot();
                setDiagnosticsTick((t) => t + 1);
                return res;
              }}
              onStopNativeBackend={async () => {
                await engine.stopNativeAudioBackend();
                refreshSnapshot();
                setDiagnosticsTick((t) => t + 1);
              }}
              onRecoverNativeBackend={async () => {
                const res = await engine.recoverNativeAudioBackend();
                refreshSnapshot();
                setDiagnosticsTick((t) => t + 1);
                return res;
              }}
              onDisableExternalSoftwareMonitoring={() => {
                engine.getSnapshot().session.mixer.channels.forEach((ch, idx) => {
                  if (ch.monitorEnabled) {
                    engine.updateChannel(idx, { ...ch, monitorEnabled: false });
                  }
                });
                refreshSnapshot();
                setDiagnosticsTick((t) => t + 1);
              }}
              getMainAudioContext={async () => {
                await engine.awaitPendingAudioContextRebuild();
                const existing = engine.getMainAudioContext();
                const ctx = existing ?? (await engine.ensureAudioContext());
                setDiagnosticsTick((t) => t + 1);
                return ctx;
              }}
              onPrepareLoopbackProfile={async (profile) => {
                savePersistedPerformanceProfile(profile);
                await engine.reinitializeAudioContextForProfile(profile);
                const ctx = engine.getMainAudioContext() ?? (await engine.ensureAudioContext());
                const freshDiag = engine.getConnectionDiagnostics();
                refreshSnapshot();
                setDiagnosticsTick((t) => t + 1);
                return {
                  audioContext: ctx,
                  diagnostics: freshDiag,
                };
              }}
              onCheckPhysicalLoopbackSafety={() => engine.checkPhysicalLoopbackSafety()}
              acquireSharedInputStream={(params) => engine.acquireSharedStreamForConsumer(params)}
              getEngineOpenStreamIds={() => engine.getOpenEngineStreamIds()}
              hardwareValidatorController={{
                getDiagnostics: () => engine.getConnectionDiagnostics(),
                getSnapshot: () => engine.getSnapshot(),
                getMainAudioContext: async () => {
                  await engine.awaitPendingAudioContextRebuild();
                  const existing = engine.getMainAudioContext();
                  const ctx = existing ?? (await engine.ensureAudioContext());
                  setDiagnosticsTick((t) => t + 1);
                  return ctx;
                },
                checkSafety: () => engine.checkPhysicalLoopbackSafety(),
                getControlledReinitStatus: () => engine.getControlledReinitStatus(),
                setPerformanceProfile: async (profile) => {
                  savePersistedPerformanceProfile(profile);
                  await engine.setPerformanceProfile(profile);
                  setDiagnosticsTick((t) => t + 1);
                },
                getPerformanceProfile: () => engine.getPerformanceProfile(),
                reconstructAudioContextControlled: async (opts) => {
                  if (opts?.targetProfile) {
                    savePersistedPerformanceProfile(opts.targetProfile);
                  }
                  const res = await engine.reconstructAudioContextControlled(opts);
                  refreshSnapshot();
                  setDiagnosticsTick((t) => t + 1);
                  return res;
                },
                getSharedMediaStreamManager: () => engine.getSharedMediaStreamManager(),
                inspectSharedStreamCompatibility: (params) =>
                  engine.inspectSharedStreamCompatibility(params),
                acquireSharedInputStream: (params) => engine.acquireSharedStreamForConsumer(params),
                getEngineOpenStreamIds: () => engine.getOpenEngineStreamIds(),
                getReconstructCount: () => engine.getAudioContextRebuildCount(),
              }}
            />
          );
        })()}

        {openDialog === 'projects' && (
          <ProjectManagerDialog
            open
            initialMode={projectDialogMode}
            activeProject={activeProject}
            activeMachineId={activeMachineId}
            activeSampleRate={resolveSessionSampleRate(session.sampleRate)}
            hardwareConfig={hardwareConfig}
            isTransportBusy={engine.isTransportActiveOrRecording()}
            localProjects={localProjects}
            lastInspectionReport={lastProjectInspection}
            onClose={() => setOpenDialog(null)}
            onRefreshLocalProjects={refreshLocalProjects}
            onCreateNewProject={handleCreateNewProject}
            onSaveCurrentProject={handleSaveCurrentProject}
            onSaveProjectCopy={handleSaveProjectCopy}
            onToggleAutosave={(enabled) =>
              setActiveProject((prev) => ({ ...prev, autosaveEnabled: enabled }))
            }
            onOpenFromDirectory={handleOpenProjectFromDirectory}
            onImportPortableBundleFile={handleImportPortableProject}
            onExportPortableBundle={handleExportPortableProject}
            onOpenLocalProject={handleOpenLocalProject}
            onDeleteLocalProject={handleDeleteLocalProject}
          />
        )}

        {openDialog === 'midi' && (
          <MidiControllerDialog
            open
            machineName={hardwareConfig.identity.displayName}
            midiStatus={midiStatus}
            assignableTargets={midiAssignableTargets}
            onClose={() => setOpenDialog(null)}
            onConnectMidi={async () => {
              midiUserDisabledRef.current = false;
              await midiBridge.connectWebMidi();
            }}
            onDisconnectMidi={() => {
              midiUserDisabledRef.current = true;
              midiBridge.disconnectWebMidi();
            }}
            onSelectInputPort={(portId) => {
              midiBridge.setSelectedInputPort(portId);
            }}
            onSelectOutputPort={(portId) => {
              midiBridge.setSelectedOutputPort(portId);
            }}
            onToggleFeedback={(enabled) => {
              midiBridge.setFeedbackEnabled(enabled);
            }}
            onSyncFeedback={() => {
              midiBridge.syncFeedbackToController(true);
            }}
            onSetDefaultTakeoverMode={(mode) => {
              midiBridge.setDefaultTakeoverMode(mode);
            }}
            onSetAutoMatchProfiles={(enabled) => {
              midiBridge.setAutoMatchProfiles(enabled);
            }}
            onSetBankSize={(size) => {
              midiBridge.setBankSize(size);
            }}
            onActivateProfile={(profileId) => {
              midiBridge.activateProfile(profileId);
            }}
            onSaveAsProfile={(name) => {
              midiBridge.saveCurrentAsProfile(name);
            }}
            onDeleteProfile={(profileId) => {
              midiBridge.deleteDeviceProfile(profileId);
            }}
            onResetDefaultMappings={() => {
              midiBridge.resetDefaultMappings();
            }}
            onExportPersistedConfig={() => midiBridge.exportPersistenceState()}
            onImportPersistedConfig={(cfg) => {
              midiBridge.importExternalConfig(cfg);
            }}
            onImportProfile={(profile) => {
              midiBridge.importProfile(profile, true);
            }}
            onMidiLearn={(target) => {
              if (target !== null && !midiUserDisabledRef.current) {
                void midiBridge.ensureWebMidiConnected().catch(() => {});
              }
              midiBridge.setLearnTarget(target);
            }}
            onUpsertMapping={(entry) => {
              midiBridge.upsertMapping(entry);
            }}
            onUpdateMappingCalibration={(mappingId, patch) => {
              midiBridge.updateMappingCalibration(mappingId, patch);
            }}
            onRemoveMapping={(mappingId) => {
              midiBridge.removeMapping(mappingId);
            }}
          />
        )}

        {openDialog === 'components' && (
          <PreampEqManagerDialog
            open
            hostMachineId={
              (defaultRomRegistry.isInitialRomMachineId(activeMachineId)
                ? activeMachineId
                : 'teac-144') as InitialRomMachineId
            }
            hardwareConfig={hardwareConfig}
            channels={session.mixer.channels}
            initialChannelIndex={componentManagerChannel}
            onClose={() => setOpenDialog(null)}
            onInstallPreamp={(chIdx, componentId) => {
              const res = engine.installChannelPreamp(chIdx, componentId);
              refreshSnapshot();
              return res;
            }}
            onInstallEq={(chIdx, componentId, options) => {
              const res = engine.installChannelEq(chIdx, componentId, options);
              refreshSnapshot();
              return res;
            }}
            onSetPreampBypass={(chIdx, bypassed) => {
              engine.setChannelPreampBypass(chIdx, bypassed);
              refreshSnapshot();
            }}
            onSetEqBypass={(chIdx, bypassed) => {
              engine.setChannelEqBypass(chIdx, bypassed);
              refreshSnapshot();
            }}
            onRestoreChannelFactory={(chIdx) => {
              engine.restoreFactoryPreampAndEq(chIdx);
              refreshSnapshot();
            }}
            onRestoreAllFactory={() => {
              engine.restoreFactoryPreampAndEq();
              refreshSnapshot();
            }}
          />
        )}

        {openDialog === 'universalModules' && (
          <UniversalModulesManagerDialog
            open
            hostMachineId={hardwareConfig.identity.machineId}
            hardwareConfig={hardwareConfig}
            catalog={engine.listUniversalModules({ includeUnavailable: true })}
            instances={snapshot.universalModules?.instances ?? engine.getUniversalModuleInstances()}
            inspection={snapshot.universalModules?.inspection ?? engine.inspectUniversalModules()}
            runtimeStats={
              snapshot.universalModules?.runtimeStats ?? engine.getUniversalModuleRuntimeStats()
            }
            evaluateCompatibility={(moduleId) => engine.evaluateUniversalModuleCompatibility(moduleId)}
            onClose={() => setOpenDialog(null)}
            onCreateInstance={(moduleId, options) => {
              const res = engine.createUniversalModuleInstance(moduleId, options);
              refreshSnapshot();
              return res;
            }}
            onSetModuleEnabled={(id, enabled, options) => {
              const res = engine.setUniversalModuleEnabled(id, enabled, options);
              refreshSnapshot();
              return res;
            }}
            onRemoveInstance={(instanceId, options) => {
              const res = engine.removeUniversalModuleInstance(instanceId, options);
              refreshSnapshot();
              return res;
            }}
            onUpdateParameters={(instanceId, paramsPatch, options) => {
              const res = engine.setUniversalModuleParameters(instanceId, paramsPatch, options);
              refreshSnapshot();
              return res;
            }}
            onOpenMidiSurface={() => setOpenDialog('midi')}
            onOpenDiagnostics={() => setOpenDialog('diagnostics')}
            onOpenCompatLab={() => {
              setCassetteDialogInitialTab('compat-lab');
              setOpenDialog('cassettes');
            }}
            onOpenAutomation={() => setOpenDialog('automation')}
          />
        )}
        {openDialog === 'cassetteLibrary' && (
          <CompactCassetteLibraryModal
            open
            onClose={() => setOpenDialog(null)}
            machineId={hardwareConfig.identity.machineId}
            activeCassette={cassette}
            onSelectProfile={(profileId) => {
              const res = engine.setCompactCassetteProfile(profileId);
              refreshSnapshot();
              return { applied: res.applied, reason: res.reason };
            }}
          />
        )}
        {openDialog === 'mixerBay' && (
          <MixerBayModal
            open={true}
            key={`${snapshot.session.id}:${mixerBayInitialView}`}
            state={mixerBayState}
            initialView={mixerBayInitialView}
            transportGuard={engine.getMixerExchangeGuardContext()}
            telemetry={telemetry}
            transportLabel={session.transport.state}
            subscribeLiveTelemetry={subscribeLiveTelemetry}
            onAriaTransportAction={handleAriaTransportAction}
            onSelectRecorder={(recorderId: any) =>
              handleSwitchMachine(recorderId, { keepMixerBayOpen: true })
            }
            yamahaDeckProps={
              isYamahaMt44 && activeYamahaExtension
                ? {
                    extension: activeYamahaExtension,
                    primaryCassette: cassette,
                    transport: session.transport,
                    telemetry,
                    subscribeLiveTelemetry,
                    onUpdateExtension: handleYamahaUpdateExtension,
                    onPlay: handlePlaySync,
                    onStop: handleStop,
                    onPause: handlePause,
                    onRecord: handleRecordSync,
                    onRecordReady: handleRecordReadySync,
                    onRewind: handleRewind,
                    onFastForward: handleFastForward,
                    onZeroReturn: handleZeroReturn,
                    onResetCounter: handleResetCounter,
                    onSetPitch: handleChangePitch,
                    onSetZeroReturnMode: handleChangeZeroReturnMode,
                    onSeekMeters: handleSeekMeters,
                    onOpenCassetteDialog: handleOpenCassetteDialog,
                    tracks: session.tracks,
                    signalActivity: snapshot.trackSignalActivity,
                    loop: snapshot.loop,
                    loopError: snapshot.loopError,
                    onSetLoopIn: handleSetLoopIn,
                    onSetLoopOut: handleSetLoopOut,
                    onClearLoop: handleClearLoop,
                    onToggleLoop: handleToggleLoop,
                  }
                : null
            }
            onChangeState={handleUpdateMixerBayState}
            onClose={() => setOpenDialog(null)}
          />
        )}
      </Suspense>
      </CaseErrorBoundary>
    </div>
    </UiDragCoalesceProvider>
  );
};

export default App;
