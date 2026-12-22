import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCassetteState } from '../../cassette/Cassette';
import { AudioEngine, type MediaDevicesLike } from '../../engine/AudioEngine';
import type { MachineId } from '../../machines/Machine';
import { resolveMachineHardwareConfig } from '../../machines/MachineRegistry';
import { cloneUniversalRoutingConfig } from '../../routing/UniversalRoutingTypes';
import type { CaseProjectManifest } from '../../session/ProjectManager';
import { createInitialSessionForMachine } from '../../session/Session';

function createDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createMockStream(id: string, deviceId: string, channelCount = 2) {
  let readyState: MediaStreamTrackState = 'live';
  const listeners = new Map<string, Set<() => void>>();
  const stopSpy = vi.fn(() => {
    readyState = 'ended';
    listeners.get('ended')?.forEach((fn) => fn());
  });
  const track = {
    id: `${id}-track`,
    label: `Mock Interface (${deviceId})`,
    kind: 'audio',
    get readyState() {
      return readyState;
    },
    stop: stopSpy,
    getSettings: () => ({
      deviceId,
      channelCount,
      sampleRate: 48000,
      latency: 0.004,
    }),
    getCapabilities: () => ({
      channelCount: { min: 1, max: channelCount },
    }),
    addEventListener: vi.fn((ev: string, fn: () => void) => {
      if (!listeners.has(ev)) listeners.set(ev, new Set());
      listeners.get(ev)!.add(fn);
    }),
    removeEventListener: vi.fn((ev: string, fn: () => void) => {
      listeners.get(ev)?.delete(fn);
    }),
  } as unknown as MediaStreamTrack;

  const stream = {
    id,
    getAudioTracks: () => [track],
    getTracks: () => [track],
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  } as unknown as MediaStream;

  return { stream, track, stopSpy };
}

function createLifecycleHarness(options?: {
  initialState?: AudioContextState;
  forcedHardwareSampleRate?: number;
  closeDeferredOnContextIndex?: Map<number, ReturnType<typeof createDeferred<void>>>;
  rejectResumeOnContextIndices?: Set<number>;
}) {
  let ctxCounter = 0;
  let workletCounter = 0;

  const contexts: Array<{
    idx: number;
    ctx: AudioContext;
    requestedSampleRate: number | undefined;
    sampleRate: number;
    getState: () => AudioContextState;
    setStateExternal: (next: AudioContextState) => void;
    triggerStateChange: (next?: AudioContextState) => void;
    resumeSpy: ReturnType<typeof vi.fn>;
    closeSpy: ReturnType<typeof vi.fn>;
    addModuleSpy: ReturnType<typeof vi.fn>;
    workletNodes: Array<{
      id: number;
      node: AudioWorkletNode;
      disconnected: boolean;
      triggerProcessorError: () => void;
    }>;
    sourceNodes: Array<{ disconnect: ReturnType<typeof vi.fn> }>;
  }> = [];

  const createAudioContext = vi.fn((ctxOpts?: AudioContextOptions): AudioContext => {
    const idx = ctxCounter++;
    const requestedSampleRate = ctxOpts?.sampleRate;
    const actualSampleRate = options?.forcedHardwareSampleRate ?? requestedSampleRate ?? 48000;
    let state: AudioContextState = options?.initialState ?? 'running';
    const listeners = new Map<string, Set<() => void>>();
    const sourceNodes: Array<{ disconnect: ReturnType<typeof vi.fn> }> = [];
    const workletNodes: (typeof contexts)[number]['workletNodes'] = [];

    const setStateExternal = (next: AudioContextState) => {
      state = next;
    };

    const triggerStateChange = (next?: AudioContextState) => {
      if (next) state = next;
      listeners.get('statechange')?.forEach((fn) => fn());
    };

    const resumeSpy = vi.fn(async () => {
      if (options?.rejectResumeOnContextIndices?.has(idx)) {
        throw new Error(`Resume rejected on ctx #${idx}`);
      }
      if ((state as string) === 'closed') {
        throw new Error('Cannot resume closed AudioContext');
      }
      state = 'running';
    });

    const closeSpy = vi.fn(async () => {
      const deferred = options?.closeDeferredOnContextIndex?.get(idx);
      if (deferred) {
        await deferred.promise;
      }
      state = 'closed';
    });

    const addModuleSpy = vi.fn(async () => undefined);

    const makeSimpleNode = () => ({
      connect: vi.fn(),
      disconnect: vi.fn(),
      channelCount: 2,
      channelCountMode: 'explicit',
      channelInterpretation: 'discrete',
    });

    const ctx = {
      sampleRate: actualSampleRate,
      get state() {
        return state;
      },
      currentTime: 0.25,
      baseLatency: 0.008,
      outputLatency: 0.032,
      destination: { connect: vi.fn(), disconnect: vi.fn() },
      audioWorklet: {
        addModule: addModuleSpy,
      },
      resume: resumeSpy,
      close: closeSpy,
      setSinkId: vi.fn(async () => undefined),
      addEventListener: vi.fn((ev: string, fn: () => void) => {
        if (!listeners.has(ev)) listeners.set(ev, new Set());
        listeners.get(ev)!.add(fn);
      }),
      removeEventListener: vi.fn((ev: string, fn: () => void) => {
        listeners.get(ev)?.delete(fn);
      }),
      createChannelMerger: vi.fn(() => makeSimpleNode()),
      createChannelSplitter: vi.fn(() => makeSimpleNode()),
      createMediaStreamSource: vi.fn(() => {
        const node = makeSimpleNode();
        sourceNodes.push(node);
        return node;
      }),
      createAnalyser: vi.fn(() => ({
        ...makeSimpleNode(),
        fftSize: 256,
        smoothingTimeConstant: 0,
        getFloatTimeDomainData: (arr: Float32Array) => arr.fill(0),
      })),
      createGain: vi.fn(() => ({
        ...makeSimpleNode(),
        gain: { value: 1, setTargetAtTime: vi.fn() },
      })),
      createScriptProcessor: vi.fn(() => ({
        ...makeSimpleNode(),
        onaudioprocess: null,
      })),
    } as unknown as AudioContext;

    contexts.push({
      idx,
      ctx,
      requestedSampleRate,
      sampleRate: actualSampleRate,
      getState: () => state,
      setStateExternal,
      triggerStateChange,
      resumeSpy,
      closeSpy,
      addModuleSpy,
      workletNodes,
      sourceNodes,
    });

    return ctx;
  });

  const createWorkletNode = vi.fn((ctx: AudioContext): AudioWorkletNode => {
    const id = workletCounter++;
    const record = contexts.find((c) => c.ctx === ctx);
    const tracked = {
      id,
      node: null as unknown as AudioWorkletNode,
      disconnected: false,
      triggerProcessorError: () => {
        tracked.node.onprocessorerror?.(new Event('processorerror') as unknown as ErrorEvent);
      },
    };
    const port = {
      onmessage: null as ((ev: MessageEvent<unknown>) => void) | null,
      postMessage: vi.fn(),
    };
    const nodeObj = {
      port,
      onprocessorerror: null as ((ev: Event) => void) | null,
      connect: vi.fn(),
      disconnect: vi.fn(() => {
        tracked.disconnected = true;
      }),
    } as unknown as AudioWorkletNode;
    tracked.node = nodeObj;
    record?.workletNodes.push(tracked);
    return nodeObj;
  });

  return {
    createAudioContext,
    createWorkletNode,
    contexts,
  };
}

function createMediaDevicesHarness(streamId = 'stream-audiobox-1', deviceId = 'audiobox-go-1') {
  const mock = createMockStream(streamId, deviceId, 2);
  const getUserMediaSpy = vi.fn(async () => mock.stream);
  const mediaDevices: MediaDevicesLike = {
    enumerateDevices: vi.fn(async () => [
      {
        deviceId,
        kind: 'audioinput' as MediaDeviceKind,
        label: 'PreSonus AudioBox GO USB',
        groupId: 'grp-abgo',
        toJSON: () => ({}),
      } as MediaDeviceInfo,
    ]),
    getUserMedia: getUserMediaSpy,
  };
  return { ...mock, getUserMediaSpy, mediaDevices };
}

function buildManifest(machineId: MachineId, sampleRate: 44100 | 48000): CaseProjectManifest {
  const hw = resolveMachineHardwareConfig(machineId).hardwareConfig;
  const cassette = createCassetteState({
    id: `cas-${machineId}-${sampleRate}`,
    label: `Proyecto ${machineId} ${sampleRate}`,
    hardwareConfig: hw,
  });
  const session = createInitialSessionForMachine({
    id: `sess-${machineId}-${sampleRate}`,
    cassetteId: cassette.id,
    machineId,
    sampleRate,
    title: `Proyecto ${machineId}`,
  });
  return {
    packageType: 'case-project-manifest',
    schemaVersion: 1,
    projectId: `proj-${machineId}-${sampleRate}`,
    name: `Proyecto ${machineId}`,
    machineId,
    sampleRate,
    storageMode: 'indexeddb',
    autosaveEnabled: false,
    createdAtIso: '2026-01-01T00:00:00.000Z',
    updatedAtIso: '2026-01-01T00:00:00.000Z',
    contentHash: 'hash-test',
    cassette,
    session,
    trackFiles: [],
    audioRoutingSnapshot: [],
  };
}

describe('Intervención 19 — Persistencia del AudioContext principal y eliminación de reconstrucciones innecesarias', () => {
  const enginesToDispose: AudioEngine[] = [];

  afterEach(() => {
    while (enginesToDispose.length > 0) {
      enginesToDispose.pop()?.dispose();
    }
    vi.restoreAllMocks();
  });

  it('1 y 2. Cambio de modelo (8 modelos), carga de sesión, cassette demo, nuevo proyecto y openProjectState entre modelos conservan UNA única instancia de AudioContext sin doble reconstrucción', async () => {
    const harness = createLifecycleHarness();
    const md = createMediaDevicesHarness('stream-p1', 'dev-p1');
    const engine = new AudioEngine(undefined, {
      machineId: 'teac-144',
      sampleRate: 48000,
      createAudioContext: harness.createAudioContext,
      createWorkletNode: harness.createWorkletNode,
      workletModuleUrl: 'mock://worklet-p1.js',
      mediaDevices: md.mediaDevices,
    });
    enginesToDispose.push(engine);

    await engine.connectAudioInputDevice('dev-p1', true);
    const ctx0 = await engine.ensureAudioContext();
    expect(harness.contexts).toHaveLength(1);

    // 1. Recorrer los 8 modelos de portaestudio a 48 kHz sin reconstruir el AudioContext
    const machineIds = [
      'tascam-244',
      'tascam-246',
      'yamaha-mt44',
      'fostex-x15',
      'clarion-5500',
      'cutec-mr402',
      'marantz-pmd740',
      'teac-144',
    ] as const;
    for (const mId of machineIds) {
      const sw = await engine.selectMachineAsync(mId);
      expect(sw.ok).toBe(true);
      expect(engine.getMainAudioContext()).toBe(ctx0);
    }
    expect(harness.contexts).toHaveLength(1);
    expect(engine.getAudioContextRebuildCount()).toBe(0);
    expect(harness.contexts[0].closeSpy).not.toHaveBeenCalled();

    // 2. Dejar un workspace previo de tascam-244 marcado a 44100 Hz en sesión, luego volver a teac-144 (48000 Hz)
    await engine.changeSessionSampleRate(44100, { createBackupCassette: false });
    expect(harness.contexts).toHaveLength(2);
    const ctx44 = engine.getMainAudioContext()!;
    await engine.selectMachineAsync('tascam-244');
    // Simular regreso explícito a teac-144 48kHz
    await engine.changeSessionSampleRate(48000, { createBackupCassette: false });
    expect(harness.contexts).toHaveLength(3);
    const ctx48 = engine.getMainAudioContext()!;
    const rebuildsBeforeProjectOps = engine.getAudioContextRebuildCount();

    // openProjectState hacia tascam-244 @ 48000 Hz: NO debe leer la tasa obsoleta (44100) del workspace previo ni reconstruir 2 veces
    const openSameRate = await engine.openProjectState({
      manifest: buildManifest('tascam-244', 48000),
      trackBuffers: [null, null, null, null],
    });
    expect(openSameRate.ok).toBe(true);
    expect(engine.getMainAudioContext()).toBe(ctx48);
    expect(harness.contexts).toHaveLength(3);
    expect(engine.getAudioContextRebuildCount()).toBe(rebuildsBeforeProjectOps);

    // createNewProjectSession, createNewSession, resetToDemoCassetteAsync, loadFullSessionAsync a 48000 -> 0 reconstrucciones
    await engine.createNewProjectSession({
      name: 'Nuevo Proyecto Misma Hz',
      machineId: 'clarion-5500',
      sampleRate: 48000,
    });
    await engine.createNewSession({ title: 'Sesión 48', sampleRate: 48000 });
    await engine.resetToDemoCassetteAsync(48000);
    await engine.loadFullSessionAsync(JSON.parse(JSON.stringify(engine.getSnapshot().session)));
    expect(engine.getMainAudioContext()).toBe(ctx48);
    expect(harness.contexts).toHaveLength(3);
    expect(engine.getAudioContextRebuildCount()).toBe(rebuildsBeforeProjectOps);

    // openProjectState con cambio REAL de frecuencia (48000 -> 44100) cambiando también de máquina: exactamente 1 reconstrucción
    const openDiffRate = await engine.openProjectState({
      manifest: buildManifest('teac-144', 44100),
      trackBuffers: [null, null, null, null],
    });
    expect(openDiffRate.ok).toBe(true);
    expect(harness.contexts).toHaveLength(4);
    expect(engine.getAudioContextRebuildCount()).toBe(rebuildsBeforeProjectOps + 1);
    expect(engine.getMainAudioContext()).not.toBe(ctx44);
    expect(engine.getMainAudioContext()?.sampleRate).toBe(44100);
    expect(md.stopSpy).not.toHaveBeenCalled();
    expect(md.getUserMediaSpy).toHaveBeenCalledTimes(1);
  });

  it('3 y 4. Recuperación de AudioWorklet / error recuperable y cambio de perfil de rendimiento conservan el mismo AudioContext sin reconstruir', async () => {
    const harness = createLifecycleHarness({ initialState: 'running' });
    const md = createMediaDevicesHarness('stream-p3', 'dev-p3');
    const engine = new AudioEngine(undefined, {
      machineId: 'teac-144',
      sampleRate: 48000,
      createAudioContext: harness.createAudioContext,
      createWorkletNode: harness.createWorkletNode,
      workletModuleUrl: 'mock://worklet-p3.js',
      mediaDevices: md.mediaDevices,
    });
    enginesToDispose.push(engine);

    await engine.connectAudioInputDevice('dev-p3', true);
    const ctx0 = await engine.ensureAudioContext();

    // 4. Cambio de perfil BALANCED <-> LOW LATENCY <-> HIGH QUALITY sin reconstrucción automática
    await engine.setPerformanceProfile('low-latency');
    await engine.setPerformanceProfile('high-quality');
    await engine.setPerformanceProfile('balanced');
    expect(harness.contexts).toHaveLength(1);
    expect(engine.getMainAudioContext()).toBe(ctx0);
    expect(harness.contexts[0].closeSpy).not.toHaveBeenCalled();

    // 3. Error de AudioWorklet + estado suspended + audioEngineError recuperados en sitio
    const firstWorklet = harness.contexts[0].workletNodes[0];
    firstWorklet.triggerProcessorError();
    expect(engine.getAudioBackendStatus().backend).toBe('scriptprocessor-fallback');
    harness.contexts[0].setStateExternal('suspended');
    (engine as unknown as { audioEngineError: string | null }).audioEngineError =
      'Error transitorio en AudioWorklet';

    const rec = await engine.recoverAudioEngineChain();
    expect(rec.ok).toBe(true);
    expect(rec.backend).toBe('audioworklet');
    expect(engine.getMainAudioContext()).toBe(ctx0);
    expect(harness.contexts).toHaveLength(1);
    expect(harness.contexts[0].closeSpy).not.toHaveBeenCalled();
    expect(harness.contexts[0].resumeSpy).toHaveBeenCalled();
    expect(firstWorklet.disconnected).toBe(true);
    expect(md.stopSpy).not.toHaveBeenCalled();
  });

  it('5. Operaciones concurrentes: ensureAudioContext durante close() de reconstrucción/recuperación y ráfagas paralelas NO crean contextos duplicados ni nodos huérfanos', async () => {
    const closeGate0 = createDeferred<void>();
    const closeGate1 = createDeferred<void>();
    const harness = createLifecycleHarness({
      initialState: 'suspended',
      closeDeferredOnContextIndex: new Map([
        [0, closeGate0],
        [1, closeGate1],
      ]),
    });
    const md = createMediaDevicesHarness('stream-p5', 'dev-p5');
    const engine = new AudioEngine(undefined, {
      machineId: 'teac-144',
      sampleRate: 48000,
      createAudioContext: harness.createAudioContext,
      createWorkletNode: harness.createWorkletNode,
      workletModuleUrl: 'mock://worklet-p5.js',
      mediaDevices: md.mediaDevices,
    });
    enginesToDispose.push(engine);

    // 5a. Múltiples ensureAudioContext() concurrentes sobre ctx0 suspended -> 1 solo resume() y 1 solo contexto
    await engine.connectAudioInputDevice('dev-p5', true);
    const initialCtx = harness.contexts[0];
    initialCtx.setStateExternal('suspended');
    const resumeCountBefore = initialCtx.resumeSpy.mock.calls.length;
    const [cA, cB, cC] = await Promise.all([
      engine.ensureAudioContext(),
      engine.ensureAudioContext(),
      engine.ensureAudioContext(),
    ]);
    expect(cA).toBe(initialCtx.ctx);
    expect(cB).toBe(initialCtx.ctx);
    expect(cC).toBe(initialCtx.ctx);
    expect(initialCtx.resumeSpy).toHaveBeenCalledTimes(resumeCountBefore + 1);
    expect(harness.contexts).toHaveLength(1);

    // 5b. Carrera crítica: reconstructAudioContextControlled() pausada mientras await previousCtx.close() + ensureAudioContext() concurrentes
    const transitionPromise = engine.reconstructAudioContextControlled({
      reason: 'diagnostic-mode-c',
      targetProfile: 'low-latency',
    });
    await Promise.resolve();
    await Promise.resolve();

    const concurrentEnsure1 = engine.ensureAudioContext();
    const concurrentEnsure2 = engine.ensureAudioContext();
    // Antes de resolver close(), NO debe haber creado contexto duplicado ni drenado el stream
    expect(harness.contexts).toHaveLength(1);

    closeGate0.resolve();
    const [transitionRes, ensured1, ensured2] = await Promise.all([
      transitionPromise,
      concurrentEnsure1,
      concurrentEnsure2,
    ]);
    expect(transitionRes.ok).toBe(true);
    expect(harness.contexts).toHaveLength(2);
    expect(ensured1).toBe(harness.contexts[1].ctx);
    expect(ensured2).toBe(harness.contexts[1].ctx);
    expect(harness.contexts[1].sourceNodes).toHaveLength(1);

    // 5c. Carrera crítica en recuperación de contexto irrecuperable + ensureAudioContext() y recoverAudioEngineChain() concurrentes
    harness.contexts[1].setStateExternal('closed');
    const [recA, recB, ensuredDuringRec] = await Promise.all([
      engine.recoverAudioEngineChain(),
      engine.recoverAudioEngineChain(),
      engine.ensureAudioContext(),
    ]);
    expect(recA.ok).toBe(true);
    expect(recB.ok).toBe(true);
    expect(harness.contexts).toHaveLength(3);
    expect(ensuredDuringRec).toBe(harness.contexts[2].ctx);
    expect(harness.contexts[2].sourceNodes).toHaveLength(1);

    // 5d. Operaciones paralelas de máquina, sesión y worklet quedan serializadas/coalesced con 0 contextos extra
    const activeNodesBeforeWorkletBurst = harness.contexts[2].workletNodes.filter((w) => !w.disconnected).length;
    expect(activeNodesBeforeWorkletBurst).toBe(1);

    const [sw1, sw2, w1, w2] = await Promise.all([
      engine.selectMachineAsync('tascam-244'),
      engine.selectMachineAsync('teac-144'),
      engine.reinitializeAudioWorklet(),
      engine.reinitializeAudioWorklet(),
    ]);
    expect(sw1.ok).toBe(true);
    expect(sw2.ok).toBe(true);
    expect(w1.ok).toBe(true);
    expect(w2.ok).toBe(true);
    expect(harness.contexts).toHaveLength(3);
    expect(engine.getSnapshot().machineProfile.machineId).toBe('teac-144');
    // Solo un AudioWorkletNode activo sin nodos huérfanos conectados
    expect(harness.contexts[2].workletNodes.filter((w) => !w.disconnected)).toHaveLength(1);
    expect(md.stopSpy).not.toHaveBeenCalled();
  });

  it('6. Frecuencia fijada por hardware (OS ignora 44100 y responde 48000) NO entra en bucles de reconstrucción repetida', async () => {
    const harness = createLifecycleHarness({ forcedHardwareSampleRate: 48000 });
    const md = createMediaDevicesHarness('stream-p6', 'dev-p6');
    const engine = new AudioEngine(undefined, {
      machineId: 'teac-144',
      sampleRate: 48000,
      createAudioContext: harness.createAudioContext,
      createWorkletNode: harness.createWorkletNode,
      workletModuleUrl: 'mock://worklet-p6.js',
      mediaDevices: md.mediaDevices,
    });
    enginesToDispose.push(engine);

    await engine.connectAudioInputDevice('dev-p6', true);
    expect(harness.contexts).toHaveLength(1);

    // Primera conversión a 44100 intenta construir contexto con sampleRate: 44100, aunque el hardware devuelve 48000
    const conv = await engine.changeSessionSampleRate(44100, { createBackupCassette: false });
    expect(conv.ok).toBe(true);
    expect(harness.contexts).toHaveLength(2);
    expect(harness.contexts[1].requestedSampleRate).toBe(44100);
    expect(harness.contexts[1].sampleRate).toBe(48000);
    const ctxFixed = engine.getMainAudioContext()!;

    // Operaciones posteriores a 44100 (cambio de máquina, carga de sesión, demo, abrir proyecto a 44100) NO deben seguir reconstruyendo
    await engine.selectMachineAsync('tascam-244');
    await engine.resetToDemoCassetteAsync(44100);
    await engine.loadFullSessionAsync(JSON.parse(JSON.stringify(engine.getSnapshot().session)));
    await engine.openProjectState({
      manifest: buildManifest('teac-144', 44100),
      trackBuffers: [null, null, null, null],
    });
    expect(engine.getMainAudioContext()).toBe(ctxFixed);
    expect(harness.contexts).toHaveLength(2);
    expect(md.stopSpy).not.toHaveBeenCalled();
  });

  it('7, 8 y 9. Contexto irrecuperable/cerrado externamente, cero fugas de streams/leases/nodos, integridad de grabación/routing y preservación de Control A/A', async () => {
    const harness = createLifecycleHarness({
      initialState: 'running',
      rejectResumeOnContextIndices: new Set([0]),
    });
    const md = createMediaDevicesHarness('stream-p7', 'dev-p7');
    const engine = new AudioEngine(undefined, {
      machineId: 'teac-144',
      sampleRate: 48000,
      createAudioContext: harness.createAudioContext,
      createWorkletNode: harness.createWorkletNode,
      workletModuleUrl: 'mock://worklet-p7.js',
      mediaDevices: md.mediaDevices,
    });
    enginesToDispose.push(engine);

    await engine.connectAudioInputDevice('dev-p7', true);
    const ch0 = engine.getSnapshot().session.mixer.channels[0];
    engine.updateChannel(0, {
      ...ch0,
      inputSelect: 'mic-line',
      audioInputDeviceId: 'dev-p7',
      audioInputChannel: 1,
      busLAssign: 1,
      recArmed: true,
      fader: 0.85,
    });
    const routingBefore = cloneUniversalRoutingConfig(engine.getSnapshot().universalRouting);
    routingBefore.buses[0].gain = 0.72;
    engine.updateUniversalRouting(routingBefore);
    engine.seekToMeters(2.25);

    // 7a. Contexto abierto irrecuperable (resume falla en ctx0): cierra ctx0 antes de reconstruir ctx1
    harness.contexts[0].setStateExternal('suspended');
    (engine as unknown as { audioEngineError: string | null }).audioEngineError = 'Falló resume';
    const r0 = await engine.recoverAudioEngineChain();
    expect(r0.ok).toBe(true);
    expect(harness.contexts).toHaveLength(2);
    expect(harness.contexts[0].closeSpy).toHaveBeenCalledTimes(1);
    expect(engine.getMainAudioContext()).toBe(harness.contexts[1].ctx);

    // 7b. Contexto cerrado externamente en ctx1: NO llama close() ni resume() sobre ctx1, reconstruye ctx2
    const closeCallsCtx1Before = harness.contexts[1].closeSpy.mock.calls.length;
    const resumeCallsCtx1Before = harness.contexts[1].resumeSpy.mock.calls.length;
    harness.contexts[1].triggerStateChange('closed');
    const r1 = await engine.recoverAudioEngineChain();
    expect(r1.ok).toBe(true);
    expect(harness.contexts).toHaveLength(3);
    expect(harness.contexts[1].closeSpy).toHaveBeenCalledTimes(closeCallsCtx1Before);
    expect(harness.contexts[1].resumeSpy).toHaveBeenCalledTimes(resumeCallsCtx1Before);

    // 9a. Control A/A / reconstructAudioContextControlled sigue creando contexto distinto cuando se solicita explícitamente
    const prevCtx = engine.getMainAudioContext();
    const controlReinit = await engine.reconstructAudioContextControlled({
      reason: 'diagnostic-mode-c',
      targetProfile: 'balanced',
    });
    expect(controlReinit.ok).toBe(true);
    expect(controlReinit.rebuilt).toBe(true);
    expect(controlReinit.audioContext).not.toBe(prevCtx);
    expect(harness.contexts).toHaveLength(4);

    // 9b. Integridad de estado, audio routing, posición, grabación y streams únicos
    expect(engine.getSnapshot().session.transport.positionMeters).toBeCloseTo(2.25, 4);
    expect(engine.getSnapshot().session.mixer.channels[0].recArmed).toBe(true);
    expect(engine.getSnapshot().session.mixer.channels[0].fader).toBeCloseTo(0.85, 4);
    expect(engine.getSnapshot().universalRouting.buses[0].gain).toBeCloseTo(0.72, 4);

    const recStart = await engine.startOrPunchInRecord(true);
    expect(recStart.ok).toBe(true);
    expect(engine.getSnapshot().session.transport.state).toBe('RECORD');
    engine.stop();
    expect(engine.getSnapshot().session.transport.state).toBe('STOP');

    // 8. Cero streams duplicados ni consumidores residuales en SharedMediaStreamManager
    const managedStreams = engine.getSharedMediaStreamManager().listManagedStreams();
    expect(managedStreams).toHaveLength(1);
    expect(managedStreams[0].streamId).toBe('stream-p7');
    expect(md.getUserMediaSpy).toHaveBeenCalledTimes(1);
    expect(md.stopSpy).not.toHaveBeenCalled();

    // Limpieza total tras dispose()
    engine.dispose();
    expect(engine.getSharedMediaStreamManager().listManagedStreams()).toHaveLength(0);
    expect(md.stopSpy).toHaveBeenCalled();
    expect(md.track.readyState).toBe('ended');
  });
});
