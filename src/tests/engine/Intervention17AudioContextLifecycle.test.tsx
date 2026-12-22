// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SharedMediaStreamManager } from '../../audio/SharedMediaStreamManager';
import { AudioEngine, type MediaDevicesLike } from '../../engine/AudioEngine';
import { cloneUniversalRoutingConfig } from '../../routing/UniversalRoutingTypes';
import { MixdownDialog } from '../../ui/dialogs/MixdownDialog';

interface TrackedAudioNode {
  kind: 'source' | 'gain';
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  start?: ReturnType<typeof vi.fn>;
  stop?: ReturnType<typeof vi.fn>;
  stopped: boolean;
  disconnected: boolean;
  triggerEnded?: () => void;
}

function createMockStreamWithTrack(id: string, deviceId: string, channelCount = 2) {
  let trackState: MediaStreamTrackState = 'live';
  const listeners = new Map<string, Set<() => void>>();
  const stopSpy = vi.fn(() => {
    trackState = 'ended';
    listeners.get('ended')?.forEach((fn) => fn());
  });
  const track = {
    id: `${id}-track`,
    label: `Mock Mic (${deviceId})`,
    kind: 'audio',
    get readyState() {
      return trackState;
    },
    stop: stopSpy,
    getSettings: () => ({
      deviceId,
      channelCount,
      sampleRate: 48000,
      latency: 0.005,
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

function createControlledWebAudioHarness(options?: {
  initialState?: AudioContextState;
  rejectResumeOnContextIndices?: Set<number>;
  addModuleImpl?: (ctxIdx: number, url: string, attempt: number) => Promise<void> | void;
}) {
  let ctxCounter = 0;
  let workletNodeCounter = 0;
  const contexts: Array<{
    idx: number;
    ctx: AudioContext;
    sampleRate: number;
    getState: () => AudioContextState;
    setStateExternal: (next: AudioContextState) => void;
    resumeSpy: ReturnType<typeof vi.fn>;
    closeSpy: ReturnType<typeof vi.fn>;
    addModuleSpy: ReturnType<typeof vi.fn>;
    workletNodes: Array<{
      id: number;
      node: AudioWorkletNode;
      triggerProcessorError: () => void;
      disconnectSpy: ReturnType<typeof vi.fn>;
    }>;
    bufferSources: TrackedAudioNode[];
    gains: TrackedAudioNode[];
    sourceNodes: Array<{ disconnect: ReturnType<typeof vi.fn> }>;
  }> = [];

  const createAudioContext = vi.fn((ctxOpts?: AudioContextOptions): AudioContext => {
    const idx = ctxCounter++;
    const sr = ctxOpts?.sampleRate ?? 48000;
    let state: AudioContextState = options?.initialState ?? 'running';
    let addModuleAttempts = 0;
    const listeners = new Map<string, Set<() => void>>();
    const bufferSources: TrackedAudioNode[] = [];
    const gains: TrackedAudioNode[] = [];
    const sourceNodes: Array<{ disconnect: ReturnType<typeof vi.fn> }> = [];
    const workletNodes: (typeof contexts)[number]['workletNodes'] = [];

    const setStateExternal = (next: AudioContextState) => {
      state = next;
    };

    const resumeSpy = vi.fn(async () => {
      if (options?.rejectResumeOnContextIndices?.has(idx)) {
        throw new Error(`Simulated resume failure on ctx #${idx}`);
      }
      if ((state as string) === 'closed') {
        throw new Error('Cannot resume closed AudioContext');
      }
      state = 'running';
    });

    const closeSpy = vi.fn(async () => {
      state = 'closed';
    });

    const addModuleSpy = vi.fn((url: string) => {
      addModuleAttempts += 1;
      if (options?.addModuleImpl) {
        return Promise.resolve(options.addModuleImpl(idx, url, addModuleAttempts));
      }
      return Promise.resolve();
    });

    const makeSimpleNode = () => ({
      connect: vi.fn(),
      disconnect: vi.fn(),
      channelCount: 2,
      channelCountMode: 'explicit',
      channelInterpretation: 'discrete',
    });

    const ctx = {
      sampleRate: sr,
      get state() {
        return state;
      },
      currentTime: 0.5,
      baseLatency: 0.01,
      outputLatency: 0.02,
      destination: { connect: vi.fn(), disconnect: vi.fn() },
      audioWorklet: {
        addModule: addModuleSpy,
      },
      resume: resumeSpy,
      close: closeSpy,
      setSinkId: vi.fn(async () => {}),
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
      createBuffer: vi.fn((channels: number, length: number, sampleRate: number) => {
        const channelData = Array.from({ length: channels }, () => new Float32Array(length));
        return {
          numberOfChannels: channels,
          length,
          sampleRate,
          duration: length / Math.max(1, sampleRate),
          copyToChannel: vi.fn((src: Float32Array, ch: number) => {
            channelData[ch]?.set(src.subarray(0, length));
          }),
          getChannelData: (ch: number) => channelData[ch],
        };
      }),
      createBufferSource: vi.fn(() => {
        const tracked: TrackedAudioNode = {
          kind: 'source',
          stopped: false,
          disconnected: false,
          connect: vi.fn(),
          disconnect: vi.fn(() => {
            tracked.disconnected = true;
          }),
          start: vi.fn(),
          stop: vi.fn(() => {
            tracked.stopped = true;
          }),
        };
        const sourceObj = {
          buffer: null as AudioBuffer | null,
          onended: null as (() => void) | null,
          connect: tracked.connect,
          disconnect: tracked.disconnect,
          start: tracked.start,
          stop: tracked.stop,
        };
        tracked.triggerEnded = () => {
          sourceObj.onended?.();
        };
        bufferSources.push(tracked);
        return sourceObj;
      }),
      createGain: vi.fn(() => {
        const tracked: TrackedAudioNode = {
          kind: 'gain',
          stopped: false,
          disconnected: false,
          connect: vi.fn(),
          disconnect: vi.fn(() => {
            tracked.disconnected = true;
          }),
        };
        gains.push(tracked);
        return {
          gain: {
            value: 1,
            setTargetAtTime: vi.fn(),
          },
          channelCount: 2,
          channelCountMode: 'explicit',
          channelInterpretation: 'discrete',
          connect: tracked.connect,
          disconnect: tracked.disconnect,
        };
      }),
      createScriptProcessor: vi.fn(() => ({
        ...makeSimpleNode(),
        onaudioprocess: null,
      })),
    } as unknown as AudioContext;

    contexts.push({
      idx,
      ctx,
      sampleRate: sr,
      getState: () => state,
      setStateExternal,
      resumeSpy,
      closeSpy,
      addModuleSpy,
      workletNodes,
      bufferSources,
      gains,
      sourceNodes,
    });

    return ctx;
  });

  const createWorkletNode = vi.fn((ctx: AudioContext): AudioWorkletNode => {
    const id = workletNodeCounter++;
    const disconnectSpy = vi.fn();
    const port = {
      onmessage: null as ((ev: MessageEvent<unknown>) => void) | null,
      postMessage: vi.fn(),
    };
    const nodeObj = {
      port,
      onprocessorerror: null as ((ev: Event) => void) | null,
      connect: vi.fn(),
      disconnect: disconnectSpy,
    } as unknown as AudioWorkletNode;

    const record = contexts.find((c) => c.ctx === ctx);
    record?.workletNodes.push({
      id,
      node: nodeObj,
      disconnectSpy,
      triggerProcessorError: () => {
        nodeObj.onprocessorerror?.(new ErrorEvent('processorerror'));
      },
    });
    return nodeObj;
  });

  return {
    createAudioContext,
    createWorkletNode,
    contexts,
  };
}

describe('Intervención 17 — Persistencia de AudioContext, Mixdown A/B en contexto principal, sesiones seguras y cache de AudioWorklet', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('A. recoverAudioEngineChain() con audioEngineError y contexto abierto conserva la misma instancia, no llama close() y recupera en sitio', async () => {
    const harness = createControlledWebAudioHarness({ initialState: 'suspended' });
    const mockStream = createMockStreamWithTrack('stream-a-1', 'dev-a-1', 2);
    const getUserMediaSpy = vi.fn(async () => mockStream.stream);
    const mediaDevices: MediaDevicesLike = {
      enumerateDevices: vi.fn(async () => [
        {
          deviceId: 'dev-a-1',
          kind: 'audioinput',
          label: 'AudioBox USB 1-2',
          groupId: 'grp-1',
          toJSON: () => ({}),
        } as MediaDeviceInfo,
      ]),
      getUserMedia: getUserMediaSpy,
    };

    const engine = new AudioEngine(undefined, {
      machineId: 'tascam-244',
      sampleRate: 48000,
      createAudioContext: harness.createAudioContext,
      createWorkletNode: harness.createWorkletNode,
      workletModuleUrl: 'mock://worklet-a.js',
      mediaDevices,
    });

    await engine.connectAudioInputDevice('dev-a-1', true);
    const ctx0 = await engine.ensureAudioContext();
    expect(harness.contexts).toHaveLength(1);
    const ctxRecord0 = harness.contexts[0];
    const workletCountBefore = ctxRecord0.workletNodes.length;
    const getUserMediaCountBefore = getUserMediaSpy.mock.calls.length;

    // Preservar estado de transporte, armado y routing antes de simular error recuperable
    engine.seekToMeters(1.75);
    const ch0 = engine.getSnapshot().session.mixer.channels[0];
    engine.updateChannel(0, { ...ch0, recArmed: true, busLAssign: 1 });
    engine.pressRecordReady(true);
    const routing = cloneUniversalRoutingConfig(engine.getSnapshot().universalRouting);
    routing.buses[0].gain = 0.65;
    engine.updateUniversalRouting(routing);

    // Simular estado suspended + audioEngineError en un AudioContext todavía abierto
    ctxRecord0.setStateExternal('suspended');
    (engine as unknown as { audioEngineError: string | null }).audioEngineError =
      'Error transitorio recuperable de prueba';

    const recovery = await engine.recoverAudioEngineChain();
    expect(recovery.ok).toBe(true);
    expect(engine.getMainAudioContext()).toBe(ctx0);
    expect(harness.contexts).toHaveLength(1);
    expect(ctxRecord0.closeSpy).not.toHaveBeenCalled();
    expect(ctxRecord0.resumeSpy).toHaveBeenCalled();
    expect(ctxRecord0.workletNodes.length).toBeGreaterThan(workletCountBefore);
    expect(engine.getConnectionDiagnostics().audioEngine.error).toBeNull();

    // Integridad: stream, lease, transporte, armado y routing preservados sin reabrir getUserMedia
    expect(getUserMediaSpy).toHaveBeenCalledTimes(getUserMediaCountBefore);
    expect(mockStream.stopSpy).not.toHaveBeenCalled();
    expect(engine.getSnapshot().session.transport.positionMeters).toBeCloseTo(1.75, 4);
    expect(engine.getSnapshot().session.mixer.channels[0].recArmed).toBe(true);
    expect(engine.getSnapshot().universalRouting.buses[0].gain).toBeCloseTo(0.65, 4);

    engine.dispose();
  });

  it('A2. recoverAudioEngineChain() cierra el contexto anterior antes de reemplazarlo si el contexto abierto demuestra ser irrecuperable', async () => {
    const harness = createControlledWebAudioHarness({
      initialState: 'running',
      rejectResumeOnContextIndices: new Set([0]),
    });
    const mockStream = createMockStreamWithTrack('stream-a2', 'dev-a2', 2);
    const mediaDevices: MediaDevicesLike = {
      enumerateDevices: vi.fn(async () => [
        {
          deviceId: 'dev-a2',
          kind: 'audioinput',
          label: 'Interface A2',
          groupId: 'grp-a2',
          toJSON: () => ({}),
        } as MediaDeviceInfo,
      ]),
      getUserMedia: vi.fn(async () => mockStream.stream),
    };

    const engine = new AudioEngine(undefined, {
      machineId: 'tascam-244',
      sampleRate: 48000,
      createAudioContext: harness.createAudioContext,
      createWorkletNode: harness.createWorkletNode,
      workletModuleUrl: 'mock://worklet-a2.js',
      mediaDevices,
    });

    await engine.connectAudioInputDevice('dev-a2', true);
    const ctx0 = await engine.ensureAudioContext();
    engine.seekToMeters(2.5);

    // El contexto 0 pasa a suspended y su resume() falla -> irrecuperable
    harness.contexts[0].setStateExternal('suspended');
    (engine as unknown as { audioEngineError: string | null }).audioEngineError =
      'Contexto bloqueado';

    const recovery = await engine.recoverAudioEngineChain();
    expect(recovery.ok).toBe(true);
    expect(harness.contexts).toHaveLength(2);
    expect(harness.contexts[0].closeSpy).toHaveBeenCalledTimes(1);
    expect(engine.getMainAudioContext()).toBe(harness.contexts[1].ctx);
    expect(engine.getMainAudioContext()).not.toBe(ctx0);
    expect(mockStream.stopSpy).not.toHaveBeenCalled();
    expect(engine.getSnapshot().session.transport.positionMeters).toBeCloseTo(2.5, 4);

    engine.dispose();
  });

  it('B. Contexto cerrado externamente: recupera sin llamar resume() ni close() sobre el contexto terminal', async () => {
    const harness = createControlledWebAudioHarness({ initialState: 'running' });
    const mockStream = createMockStreamWithTrack('stream-b-1', 'dev-b-1', 2);
    const getUserMediaSpy = vi.fn(async () => mockStream.stream);
    const mediaDevices: MediaDevicesLike = {
      enumerateDevices: vi.fn(async () => [
        {
          deviceId: 'dev-b-1',
          kind: 'audioinput',
          label: 'Interface B',
          groupId: 'grp-b',
          toJSON: () => ({}),
        } as MediaDeviceInfo,
      ]),
      getUserMedia: getUserMediaSpy,
    };

    const engine = new AudioEngine(undefined, {
      machineId: 'tascam-244',
      sampleRate: 48000,
      createAudioContext: harness.createAudioContext,
      createWorkletNode: harness.createWorkletNode,
      workletModuleUrl: 'mock://worklet-b.js',
      mediaDevices,
    });

    await engine.connectAudioInputDevice('dev-b-1', true);
    const ctx0 = await engine.ensureAudioContext();
    engine.seekToMeters(0.85);
    const resumeCallsBeforeClose = harness.contexts[0].resumeSpy.mock.calls.length;
    const closeCallsBefore = harness.contexts[0].closeSpy.mock.calls.length;

    // Cierre externo terminal sin disparar close() del motor
    harness.contexts[0].setStateExternal('closed');

    const recovery = await engine.recoverAudioEngineChain();
    expect(recovery.ok).toBe(true);
    expect(harness.contexts).toHaveLength(2);
    expect(harness.contexts[0].resumeSpy).toHaveBeenCalledTimes(resumeCallsBeforeClose);
    expect(harness.contexts[0].closeSpy).toHaveBeenCalledTimes(closeCallsBefore);
    expect(engine.getMainAudioContext()).toBe(harness.contexts[1].ctx);
    expect(engine.getMainAudioContext()).not.toBe(ctx0);
    expect(getUserMediaSpy).toHaveBeenCalledTimes(1);
    expect(mockStream.stopSpy).not.toHaveBeenCalled();
    expect(engine.getSnapshot().session.transport.positionMeters).toBeCloseTo(0.85, 4);

    engine.dispose();
  });

  it('C. Mixdown A/B reutiliza el AudioContext principal sin crear contextos secundarios, evita superposición con PLAY/RECORD y limpia todos los nodos temporales', async () => {
    if (typeof URL.createObjectURL !== 'function') {
      URL.createObjectURL = vi.fn(() => 'blob:case-ab-test');
      URL.revokeObjectURL = vi.fn();
    }
    const harness = createControlledWebAudioHarness({ initialState: 'running' });
    const engine = new AudioEngine(undefined, {
      machineId: 'tascam-244',
      sampleRate: 48000,
      createAudioContext: harness.createAudioContext,
      createWorkletNode: harness.createWorkletNode,
      workletModuleUrl: 'mock://worklet-c.js',
    });
    const mainCtx = await engine.ensureAudioContext();
    const mainCtxRec = harness.contexts[0];

    // Asegurar que MixdownDialog jamás instancie window.AudioContext por su cuenta
    const rogueAudioCtxSpy = vi.fn(() => {
      throw new Error('MixdownDialog NO debe crear un AudioContext secundario');
    });
    vi.stubGlobal('AudioContext', rogueAudioCtxSpy);
    vi.stubGlobal('webkitAudioContext', rogueAudioCtxSpy);

    const tone = new Float32Array(48000);
    for (let i = 0; i < tone.length; i++) {
      tone[i] = 0.25 * Math.sin((2 * Math.PI * 220 * i) / 48000);
    }
    engine.importFloat32ToTrack(0, tone, 48000, 'Tone A/B', {
      replaceFullTrack: true,
      setInputSelectTape: true,
    });

    let registeredStopFn: (() => void) | null = null;
    const onStopTransportSpy = vi.fn();

    const { rerender, unmount } = render(
      <MixdownDialog
        open
        hardwareConfig={engine.getSnapshot().hardwareConfig}
        sessionId={engine.getSnapshot().session.id}
        cassetteId={engine.getSnapshot().cassette.id}
        sessionSampleRate={48000}
        onClose={() => {}}
        onRenderMixdown={(dev, opts) => engine.renderStereoMixdown(dev, opts)}
        getMainAudioContext={() => engine.getMainAudioContext()}
        ensureMainAudioContext={() => engine.ensureAudioContext()}
        onStopTransport={onStopTransportSpy}
        transportState="STOP"
        isTransportActive={false}
        onRegisterStopAbAudition={(fn) => {
          registeredStopFn = fn;
        }}
        onReRecordExternalToTracks={(sup, pair) => engine.importExternalMixdownToTrackPair(sup, pair)}
      />
    );

    // Capturar versión A y versión B offline
    fireEvent.click(screen.getByTestId('export-offline-mixdown-btn'));
    await waitFor(() => expect(screen.getByTestId('mixdown-tab-versions')).toBeTruthy());
    fireEvent.click(screen.getByTestId('export-offline-mixdown-btn'));

    fireEvent.click(screen.getByTestId('mixdown-tab-versions'));
    await waitFor(() => {
      expect(screen.getByTestId('ab-play-pause-btn')).toBeTruthy();
      expect(screen.getByTestId('ab-toggle-slot-btn')).toBeTruthy();
    });

    // Reproducir versión activa en A/B
    fireEvent.click(screen.getByTestId('ab-play-pause-btn'));
    await waitFor(() => {
      expect(mainCtxRec.bufferSources).toHaveLength(1);
      expect(mainCtxRec.gains).toHaveLength(1);
    });

    const src0 = mainCtxRec.bufferSources[0];
    const gain0 = mainCtxRec.gains[0];
    expect(src0.connect).toHaveBeenCalledTimes(1);
    expect(gain0.connect).toHaveBeenCalledWith(mainCtx.destination);
    expect(src0.start).toHaveBeenCalledTimes(1);
    expect(rogueAudioCtxSpy).not.toHaveBeenCalled();
    expect(mainCtxRec.closeSpy).not.toHaveBeenCalled();

    // Alternar A <-> B debe detener y desconectar src0/gain0 antes de crear src1/gain1
    fireEvent.click(screen.getByTestId('ab-toggle-slot-btn'));
    await waitFor(() => {
      expect(mainCtxRec.bufferSources).toHaveLength(2);
      expect(mainCtxRec.gains).toHaveLength(2);
    });
    expect(src0.stopped).toBe(true);
    expect(src0.disconnected).toBe(true);
    expect(gain0.disconnected).toBe(true);

    const src1 = mainCtxRec.bufferSources[1];
    const gain1 = mainCtxRec.gains[1];
    expect(src1.stopped).toBe(false);
    expect(src1.disconnected).toBe(false);

    // Respetar STOP registrado desde transporte principal
    expect(registeredStopFn).toBeTypeOf('function');
    registeredStopFn!();
    expect(src1.stopped).toBe(true);
    expect(src1.disconnected).toBe(true);
    expect(gain1.disconnected).toBe(true);

    // Evitar superposición con RECORD: mientras transportState === 'RECORD', no inicia audición
    rerender(
      <MixdownDialog
        open
        hardwareConfig={engine.getSnapshot().hardwareConfig}
        sessionId={engine.getSnapshot().session.id}
        cassetteId={engine.getSnapshot().cassette.id}
        sessionSampleRate={48000}
        onClose={() => {}}
        onRenderMixdown={(dev, opts) => engine.renderStereoMixdown(dev, opts)}
        getMainAudioContext={() => engine.getMainAudioContext()}
        ensureMainAudioContext={() => engine.ensureAudioContext()}
        onStopTransport={onStopTransportSpy}
        transportState="RECORD"
        isTransportActive
        onRegisterStopAbAudition={(fn) => {
          registeredStopFn = fn;
        }}
        onReRecordExternalToTracks={(sup, pair) => engine.importExternalMixdownToTrackPair(sup, pair)}
      />
    );
    fireEvent.click(screen.getByTestId('ab-play-pause-btn'));
    expect(mainCtxRec.bufferSources).toHaveLength(2);

    // Volver a STOP, reproducir A/B y verificar limpieza al cerrar el diálogo (open={false})
    rerender(
      <MixdownDialog
        open
        hardwareConfig={engine.getSnapshot().hardwareConfig}
        sessionId={engine.getSnapshot().session.id}
        cassetteId={engine.getSnapshot().cassette.id}
        sessionSampleRate={48000}
        onClose={() => {}}
        onRenderMixdown={(dev, opts) => engine.renderStereoMixdown(dev, opts)}
        getMainAudioContext={() => engine.getMainAudioContext()}
        ensureMainAudioContext={() => engine.ensureAudioContext()}
        onStopTransport={onStopTransportSpy}
        transportState="STOP"
        isTransportActive={false}
        onRegisterStopAbAudition={(fn) => {
          registeredStopFn = fn;
        }}
        onReRecordExternalToTracks={(sup, pair) => engine.importExternalMixdownToTrackPair(sup, pair)}
      />
    );
    fireEvent.click(screen.getByTestId('ab-play-pause-btn'));
    await waitFor(() => expect(mainCtxRec.bufferSources).toHaveLength(3));
    const src2 = mainCtxRec.bufferSources[2];
    const gain2 = mainCtxRec.gains[2];

    rerender(
      <MixdownDialog
        open={false}
        hardwareConfig={engine.getSnapshot().hardwareConfig}
        sessionId={engine.getSnapshot().session.id}
        cassetteId={engine.getSnapshot().cassette.id}
        sessionSampleRate={48000}
        onClose={() => {}}
        onRenderMixdown={(dev, opts) => engine.renderStereoMixdown(dev, opts)}
        getMainAudioContext={() => engine.getMainAudioContext()}
        ensureMainAudioContext={() => engine.ensureAudioContext()}
        onStopTransport={onStopTransportSpy}
        transportState="STOP"
        isTransportActive={false}
        onRegisterStopAbAudition={(fn) => {
          registeredStopFn = fn;
        }}
        onReRecordExternalToTracks={(sup, pair) => engine.importExternalMixdownToTrackPair(sup, pair)}
      />
    );
    expect(src2.stopped).toBe(true);
    expect(src2.disconnected).toBe(true);
    expect(gain2.disconnected).toBe(true);

    // Reabrir, reproducir y verificar limpieza en unmount y en onended natural
    rerender(
      <MixdownDialog
        open
        hardwareConfig={engine.getSnapshot().hardwareConfig}
        sessionId={engine.getSnapshot().session.id}
        cassetteId={engine.getSnapshot().cassette.id}
        sessionSampleRate={48000}
        onClose={() => {}}
        onRenderMixdown={(dev, opts) => engine.renderStereoMixdown(dev, opts)}
        getMainAudioContext={() => engine.getMainAudioContext()}
        ensureMainAudioContext={() => engine.ensureAudioContext()}
        onStopTransport={onStopTransportSpy}
        transportState="STOP"
        isTransportActive={false}
        onRegisterStopAbAudition={(fn) => {
          registeredStopFn = fn;
        }}
        onReRecordExternalToTracks={(sup, pair) => engine.importExternalMixdownToTrackPair(sup, pair)}
      />
    );
    fireEvent.click(screen.getByTestId('ab-play-pause-btn'));
    await waitFor(() => expect(mainCtxRec.bufferSources).toHaveLength(4));
    const src3 = mainCtxRec.bufferSources[3];
    const gain3 = mainCtxRec.gains[3];
    src3.triggerEnded?.();
    expect(src3.disconnected).toBe(true);
    expect(gain3.disconnected).toBe(true);
    await waitFor(() =>
      expect(screen.getByTestId('ab-play-pause-btn').textContent).toContain('Reproducir')
    );

    fireEvent.click(screen.getByTestId('ab-play-pause-btn'));
    await waitFor(() => expect(mainCtxRec.bufferSources).toHaveLength(5));
    const src4 = mainCtxRec.bufferSources[4];
    const gain4 = mainCtxRec.gains[4];
    unmount();
    expect(src4.stopped).toBe(true);
    expect(src4.disconnected).toBe(true);
    expect(gain4.disconnected).toBe(true);

    expect(rogueAudioCtxSpy).not.toHaveBeenCalled();
    expect(harness.contexts).toHaveLength(1);
    expect(mainCtxRec.closeSpy).not.toHaveBeenCalled();

    engine.dispose();
  });

  it('D. Cambios de máquina, sesión y cassette: misma frecuencia conserva instancia; diferente frecuencia serializa de forma segura sin fire-and-forget', async () => {
    const harness = createControlledWebAudioHarness({ initialState: 'running' });
    const engine = new AudioEngine(undefined, {
      machineId: 'tascam-244',
      sampleRate: 48000,
      createAudioContext: harness.createAudioContext,
      createWorkletNode: harness.createWorkletNode,
      workletModuleUrl: 'mock://worklet-d.js',
    });

    const ctx0 = await engine.ensureAudioContext();
    expect(ctx0.sampleRate).toBe(48000);

    // 1. Misma frecuencia (48 kHz): selectMachineAsync, resetToDemoCassetteAsync, createNewSession, loadFullSessionAsync, changeSessionSampleRate
    await engine.selectMachineAsync('teac-144');
    await engine.resetToDemoCassetteAsync(48000);
    await engine.createNewSession({ title: 'S48', sampleRate: 48000, seedDemo: false });
    const snap48 = JSON.parse(JSON.stringify(engine.getSnapshot().session));
    await engine.loadFullSessionAsync(snap48);
    const sameRateRes = await engine.changeSessionSampleRate(48000, { createBackupCassette: false });

    expect(sameRateRes.ok).toBe(true);
    expect(engine.getMainAudioContext()).toBe(ctx0);
    expect(harness.contexts).toHaveLength(1);
    expect(engine.getAudioContextRebuildCount()).toBe(0);

    // 2. Condición insegura (MON ON): cancela/difiere sin reconstruir ni cargar sesión parcialmente
    const ch0 = engine.getSnapshot().session.mixer.channels[0];
    engine.updateChannel(0, { ...ch0, monitorEnabled: true });
    const sessionBeforeBlocked = engine.getSnapshot().session;

    const blockedLoad = await engine.loadFullSessionAsync({
      ...snap48,
      id: 'blocked-44100-session',
      sampleRate: 44100,
    });
    expect(blockedLoad.ok).toBe(false);
    expect(engine.getMainAudioContext()).toBe(ctx0);
    expect(engine.getSnapshot().session.id).toBe(sessionBeforeBlocked.id);
    expect(engine.getSnapshot().session.sampleRate).toBe(48000);

    await expect(
      engine.createNewSession({ title: 'Blocked 44.1', sampleRate: 44100 })
    ).rejects.toThrow();
    expect(engine.getMainAudioContext()).toBe(ctx0);
    expect(engine.getSnapshot().session.id).toBe(sessionBeforeBlocked.id);

    const blockedDemo = await engine.resetToDemoCassetteAsync(44100);
    expect(blockedDemo.ok).toBe(false);
    expect(engine.getSnapshot().session.sampleRate).toBe(48000);

    // Condición insegura durante PLAY: bloquea transición
    engine.updateChannel(0, { ...ch0, monitorEnabled: false });
    await engine.play();
    const blockedRateDuringPlay = await engine.changeSessionSampleRate(44100, {
      createBackupCassette: false,
    });
    expect(blockedRateDuringPlay.ok).toBe(false);
    expect(engine.getMainAudioContext()).toBe(ctx0);
    engine.stop();

    // 3. Llamadas síncronas NO ejecutan reconstrucción fire-and-forget
    engine.selectMachine('tascam-246');
    engine.resetToDemoCassette();
    await Promise.resolve();
    await Promise.resolve();
    expect(harness.contexts).toHaveLength(1);
    expect(engine.getAudioContextRebuildCount()).toBe(0);

    // 4. Transición explícita y serializada a 44.1 kHz en condiciones seguras (llamadas concurrentes producen UNA sola reconstrucción)
    const [r1, r2] = await Promise.all([
      engine.loadFullSessionAsync({
        ...snap48,
        id: 'sess-44100-a',
        sampleRate: 44100,
      }),
      engine.loadFullSessionAsync({
        ...snap48,
        id: 'sess-44100-b',
        sampleRate: 44100,
      }),
    ]);
    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(true);
    expect(harness.contexts).toHaveLength(2);
    expect(engine.getAudioContextRebuildCount()).toBe(1);
    expect(harness.contexts[0].closeSpy).toHaveBeenCalledTimes(1);
    expect(engine.getMainAudioContext()?.sampleRate).toBe(44100);
    expect(engine.getSnapshot().session.sampleRate).toBe(44100);

    // 5. Cambio explícito de frecuencia de sesión de vuelta a 48 kHz
    const backTo48 = await engine.changeSessionSampleRate(48000, {
      createBackupCassette: false,
    });
    expect(backTo48.ok).toBe(true);
    expect(harness.contexts).toHaveLength(3);
    expect(engine.getMainAudioContext()?.sampleRate).toBe(48000);
    expect(engine.getSnapshot().session.sampleRate).toBe(48000);

    engine.dispose();
  }, 20000);

  it('E. AudioWorklet cachea por instancia de AudioContext, aísla contextos distintos y permite reintentar tras fallo', async () => {
    const addModulePlans: Array<{ fail: boolean; syncThrow?: boolean }> = [
      { fail: true }, // ctx0 intento 1: falla async -> permite reintento
      { fail: false }, // ctx0 intento 2: éxito -> queda cacheado en ctx0
      { fail: false }, // ctx1 intento 1: nuevo contexto -> carga independiente una sola vez
    ];
    let planIdx = 0;

    const harness = createControlledWebAudioHarness({
      initialState: 'running',
      addModuleImpl: (_ctxIdx, _url) => {
        const plan = addModulePlans[planIdx] ?? { fail: false };
        planIdx += 1;
        if (plan.syncThrow) {
          throw new Error('Sync addModule failure');
        }
        if (plan.fail) {
          return Promise.reject(new Error('Simulated addModule network error'));
        }
        return Promise.resolve();
      },
    });

    const engine = new AudioEngine(undefined, {
      machineId: 'tascam-244',
      sampleRate: 48000,
      createAudioContext: harness.createAudioContext,
      createWorkletNode: harness.createWorkletNode,
      workletModuleUrl: 'mock://shared-worklet.js',
    });

    // Intento 1 falla -> fallback a ScriptProcessor sin dejar Promise fallida cacheada
    const ctx0 = await engine.ensureAudioContext();
    expect(harness.contexts[0].addModuleSpy).toHaveBeenCalledTimes(1);
    expect(engine.getAudioBackendStatus().backend).toBe('scriptprocessor-fallback');

    // Reintento en ctx0 -> ahora addModule tiene éxito (llamada #2 en ctx0)
    const retryRes = await engine.reinitializeAudioWorklet();
    expect(retryRes.ok).toBe(true);
    expect(retryRes.backend).toBe('audioworklet');
    expect(harness.contexts[0].addModuleSpy).toHaveBeenCalledTimes(2);

    // Múltiples reinicializaciones (secuenciales y concurrentes) sobre el MISMO ctx0 NO vuelven a llamar addModule
    await engine.reinitializeAudioWorklet();
    await Promise.all([engine.reinitializeAudioWorklet(), engine.reinitializeAudioWorklet()]);
    expect(harness.contexts[0].addModuleSpy).toHaveBeenCalledTimes(2);

    // Simular fallo de procesador AudioWorkletNode -> recuperación real sigue creando nuevo AudioWorkletNode sin recargar módulo
    const nodesBeforeErr = harness.contexts[0].workletNodes.length;
    harness.contexts[0].workletNodes[nodesBeforeErr - 1].triggerProcessorError();
    expect(engine.getAudioBackendStatus().backend).toBe('scriptprocessor-fallback');

    const postErrorRec = await engine.recoverAudioEngineChain();
    expect(postErrorRec.ok).toBe(true);
    expect(postErrorRec.backend).toBe('audioworklet');
    expect(engine.getMainAudioContext()).toBe(ctx0);
    expect(harness.contexts[0].addModuleSpy).toHaveBeenCalledTimes(2);
    expect(harness.contexts[0].workletNodes.length).toBeGreaterThan(nodesBeforeErr);

    // Nuevo AudioContext (ctx1) mantiene su propio estado de carga independiente
    const rebuildRes = await engine.reconstructAudioContextControlled({
      reason: 'explicit-reinit',
    });
    expect(rebuildRes.ok).toBe(true);
    expect(harness.contexts).toHaveLength(2);
    expect(harness.contexts[1].addModuleSpy).toHaveBeenCalledTimes(1);
    await engine.reinitializeAudioWorklet();
    expect(harness.contexts[1].addModuleSpy).toHaveBeenCalledTimes(1);

    engine.dispose();
  });

  it('F. Integridad de SharedMediaStreamManager, transporte, grabación, monitorización y routing tras múltiples recuperaciones y transiciones', async () => {
    const sharedMgr = new SharedMediaStreamManager();
    expect(sharedMgr.listManagedStreams()).toHaveLength(0);

    const harness = createControlledWebAudioHarness({ initialState: 'running' });
    const mockStream = createMockStreamWithTrack('stream-f-1', 'dev-f-1', 2);
    const getUserMediaSpy = vi.fn(async () => mockStream.stream);
    const mediaDevices: MediaDevicesLike = {
      enumerateDevices: vi.fn(async () => [
        {
          deviceId: 'dev-f-1',
          kind: 'audioinput',
          label: 'PreSonus AudioBox',
          groupId: 'grp-f',
          toJSON: () => ({}),
        } as MediaDeviceInfo,
      ]),
      getUserMedia: getUserMediaSpy,
    };

    const engine = new AudioEngine(undefined, {
      machineId: 'tascam-244',
      sampleRate: 48000,
      createAudioContext: harness.createAudioContext,
      createWorkletNode: harness.createWorkletNode,
      workletModuleUrl: 'mock://worklet-f.js',
      mediaDevices,
    });

    await engine.connectAudioInputDevice('dev-f-1', true);
    const ch0 = engine.getSnapshot().session.mixer.channels[0];
    engine.updateChannel(0, {
      ...ch0,
      inputSelect: 'mic-line',
      audioInputDeviceId: 'dev-f-1',
      audioInputChannel: 1,
      monitorEnabled: false,
      recArmed: true,
      fader: 0.8,
    });
    const routingBefore = cloneUniversalRoutingConfig(engine.getSnapshot().universalRouting);
    routingBefore.buses[0].gain = 0.42;
    engine.updateUniversalRouting(routingBefore);

    // Recuperación in-place + transición explícita a 44.1 kHz
    (engine as unknown as { audioEngineError: string | null }).audioEngineError = 'Glitch transitorio';
    expect((await engine.recoverAudioEngineChain()).ok).toBe(true);
    expect((await engine.changeSessionSampleRate(44100, { createBackupCassette: false })).ok).toBe(
      true
    );

    const audit = engine.getInputRoutingAuditReport();
    expect(audit.distinctStreamIdsInUse).toEqual(['stream-f-1']);
    expect(getUserMediaSpy).toHaveBeenCalledTimes(1);
    expect(mockStream.stopSpy).not.toHaveBeenCalled();
    expect(engine.getSnapshot().session.mixer.channels[0].recArmed).toBe(true);
    expect(engine.getSnapshot().universalRouting.buses[0].gain).toBeCloseTo(0.42, 4);

    // Limpieza final al dispose: no quedan streams huérfanos activos
    engine.dispose();
    expect(mockStream.stopSpy).toHaveBeenCalled();
    expect(mockStream.track.readyState).toBe('ended');
  });
});
