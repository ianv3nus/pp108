import { afterEach, describe, expect, it, vi } from 'vitest';
import { AudioEngine, type MediaDevicesLike } from '../../engine/AudioEngine';
import { SharedMediaStreamManager } from '../../audio/SharedMediaStreamManager';
import { PhysicalLoopbackLatencyTester } from '../../audio/PhysicalLoopbackLatencyTester';
import {
  LoopbackCaptureProcessorCore,
  LoopbackGeneratorProcessorCore,
  type LoopbackCaptureInboundMessage,
  type LoopbackCaptureOutboundMessage,
  type LoopbackGeneratorInboundMessage,
  type LoopbackGeneratorOutboundMessage,
} from '../../audio/loopbackProbeCore';

interface MockTrackHandle {
  track: MediaStreamTrack;
  stopSpy: ReturnType<typeof vi.fn>;
  triggerEnded: () => void;
}

function createMockTrack(opts: {
  id: string;
  deviceId: string;
  label?: string;
  channelCount?: number;
  sampleRate?: number;
  echoCancellation?: boolean;
  readyState?: MediaStreamTrackState;
}): MockTrackHandle {
  let state: MediaStreamTrackState = opts.readyState ?? 'live';
  const listeners = new Map<string, Set<() => void>>();
  const stopSpy = vi.fn(() => {
    state = 'ended';
    const set = listeners.get('ended');
    if (set) {
      for (const fn of Array.from(set)) fn();
    }
  });
  const track = {
    id: opts.id,
    label: opts.label ?? `Mock Input (${opts.deviceId})`,
    kind: 'audio',
    get readyState() {
      return state;
    },
    stop: stopSpy,
    getSettings: () => ({
      deviceId: opts.deviceId,
      channelCount: opts.channelCount ?? 2,
      ...(opts.sampleRate !== undefined ? { sampleRate: opts.sampleRate } : {}),
      ...(opts.echoCancellation !== undefined ? { echoCancellation: opts.echoCancellation } : {}),
      latency: 0.005,
    }),
    getCapabilities: () => ({
      channelCount: { min: 1, max: opts.channelCount ?? 2 },
    }),
    addEventListener: vi.fn((ev: string, fn: () => void) => {
      if (!listeners.has(ev)) listeners.set(ev, new Set());
      listeners.get(ev)!.add(fn);
    }),
    removeEventListener: vi.fn((ev: string, fn: () => void) => {
      listeners.get(ev)?.delete(fn);
    }),
  } as unknown as MediaStreamTrack;

  return {
    track,
    stopSpy,
    triggerEnded: () => {
      state = 'ended';
      const set = listeners.get('ended');
      if (set) {
        for (const fn of Array.from(set)) fn();
      }
    },
  };
}

function createMockStream(opts: {
  id: string;
  deviceId: string;
  channelCount?: number;
  sampleRate?: number;
  echoCancellation?: boolean;
}): {
  stream: MediaStream;
  trackHandle: MockTrackHandle;
} {
  const trackHandle = createMockTrack({
    id: `${opts.id}-trk`,
    deviceId: opts.deviceId,
    channelCount: opts.channelCount,
    sampleRate: opts.sampleRate,
    echoCancellation: opts.echoCancellation,
  });
  const stream = {
    id: opts.id,
    getAudioTracks: () => [trackHandle.track],
    getTracks: () => [trackHandle.track],
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  } as unknown as MediaStream;
  return { stream, trackHandle };
}

function createEngineAndLoopbackHarness(options?: {
  sampleRate?: number;
  failNextContextCreate?: boolean;
}) {
  const baseSampleRate = options?.sampleRate ?? 48000;
  let ctxSeq = 0;
  let failNextCtx = Boolean(options?.failNextContextCreate);
  const createdContexts: Array<{
    idx: number;
    hint: AudioContextLatencyCategory | undefined;
    sampleRate: number;
    ctx: AudioContext;
    closeSpy: ReturnType<typeof vi.fn>;
    sourceNodes: Array<{ disconnect: ReturnType<typeof vi.fn> }>;
    sinkGains: Array<{ disconnect: ReturnType<typeof vi.fn> }>;
  }> = [];

  let activeGeneratorCore: LoopbackGeneratorProcessorCore | null = null;
  let activeCaptureCore: LoopbackCaptureProcessorCore | null = null;
  let testerNodes: Array<{ disconnect: ReturnType<typeof vi.fn> }> = [];
  let engineNodes: Array<{ disconnect: ReturnType<typeof vi.fn> }> = [];
  let pumpTimer: ReturnType<typeof setInterval> | null = null;
  let pumpFrame = 0;
  const loopbackLatencySamples = Math.round(0.02 * baseSampleRate);
  const delayLine = new Float32Array(Math.max(loopbackLatencySamples * 4, baseSampleRate));
  let writeIdx = 0;
  let readIdx = (delayLine.length - loopbackLatencySamples) % delayLine.length;

  const ensurePump = (sr: number) => {
    if (pumpTimer) return;
    const genOutL = new Float32Array(128);
    const genOutR = new Float32Array(128);
    const capInL = new Float32Array(128);
    const capInR = new Float32Array(128);
    const capOutL = new Float32Array(128);
    const capOutR = new Float32Array(128);

    pumpTimer = setInterval(() => {
      if (!activeGeneratorCore && !activeCaptureCore) return;
      genOutL.fill(0);
      genOutR.fill(0);
      if (activeGeneratorCore) {
        activeGeneratorCore.process([genOutL, genOutR], 128, pumpFrame / sr, pumpFrame);
      }
      for (let i = 0; i < 128; i++) {
        delayLine[writeIdx] = genOutL[i];
        writeIdx = (writeIdx + 1) % delayLine.length;
        capInL[i] = delayLine[readIdx];
        capInR[i] = capInL[i];
        readIdx = (readIdx + 1) % delayLine.length;
      }
      capOutL.fill(0);
      capOutR.fill(0);
      if (activeCaptureCore) {
        activeCaptureCore.process(
          [capInL, capInR],
          [capOutL, capOutR],
          128,
          pumpFrame / sr,
          pumpFrame
        );
      }
      pumpFrame += 128;
    }, 2);
  };

  const stopPump = () => {
    if (pumpTimer) {
      clearInterval(pumpTimer);
      pumpTimer = null;
    }
    activeGeneratorCore = null;
    activeCaptureCore = null;
  };

    const createAudioContext = (ctxOpts?: AudioContextOptions): AudioContext => {
    if (failNextCtx) {
      throw new Error('Simulated AudioContext init failure');
    }
    const idx = ctxSeq++;
    const sr = ctxOpts?.sampleRate ?? baseSampleRate;
    const hint = typeof ctxOpts?.latencyHint === 'string' ? ctxOpts.latencyHint : undefined;
    let state: AudioContextState = 'running';
    const sourceNodes: Array<{ disconnect: ReturnType<typeof vi.fn> }> = [];
    const sinkGains: Array<{ disconnect: ReturnType<typeof vi.fn> }> = [];
    const closeSpy = vi.fn(async () => {
      state = 'closed';
    });

    const ctx = {
      sampleRate: sr,
      get state() {
        return state;
      },
      currentTime: 0.25,
      baseLatency: hint === 'interactive' ? 0.003 : 0.01,
      outputLatency: hint === 'interactive' ? 0.006 : 0.04,
      destination: { connect: vi.fn(), disconnect: vi.fn() },
      audioWorklet: { addModule: vi.fn(async () => undefined) },
      resume: vi.fn(async () => {
        state = 'running';
      }),
      close: closeSpy,
      setSinkId: vi.fn(async () => {}),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      createChannelMerger: vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn() })),
      createChannelSplitter: vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn() })),
      createMediaStreamSource: vi.fn(() => {
        const node = {
          channelCount: 2,
          connect: vi.fn(),
          disconnect: vi.fn(),
        };
        sourceNodes.push(node);
        return node;
      }),
      createGain: vi.fn(() => {
        const node = {
          gain: { value: 1 },
          connect: vi.fn(),
          disconnect: vi.fn(),
        };
        sinkGains.push(node);
        return node;
      }),
      createAnalyser: vi.fn(() => ({
        fftSize: 256,
        smoothingTimeConstant: 0,
        connect: vi.fn(),
        disconnect: vi.fn(),
        getFloatTimeDomainData: (arr: Float32Array) => arr.fill(0),
      })),
    } as unknown as AudioContext;

    createdContexts.push({ idx, hint, sampleRate: sr, ctx, closeSpy, sourceNodes, sinkGains });
    return ctx;
  };

  const createWorkletNode = (ctx: AudioContext, name: string): AudioWorkletNode => {
    const sr = ctx.sampleRate || baseSampleRate;
    const disconnectSpy = vi.fn();
    const port: {
      onmessage: ((ev: MessageEvent<unknown>) => void) | null;
      postMessage: (msg: unknown) => void;
    } = {
      onmessage: null,
      postMessage: () => {},
    };

    if (name === 'case-loopback-generator-processor') {
      const core = new LoopbackGeneratorProcessorCore(sr, (msg: LoopbackGeneratorOutboundMessage) => {
        port.onmessage?.({ data: msg } as MessageEvent<unknown>);
      });
      activeGeneratorCore = core;
      port.postMessage = (msg) => core.handleMessage(msg as LoopbackGeneratorInboundMessage);
      ensurePump(sr);
      const node = {
        connect: vi.fn(),
        disconnect: disconnectSpy,
        port,
      } as unknown as AudioWorkletNode;
      testerNodes.push({ disconnect: disconnectSpy });
      return node;
    }

    if (name === 'case-loopback-capture-processor') {
      const core = new LoopbackCaptureProcessorCore(sr, (msg: LoopbackCaptureOutboundMessage) => {
        port.onmessage?.({ data: msg } as MessageEvent<unknown>);
      });
      activeCaptureCore = core;
      port.postMessage = (msg) => core.handleMessage(msg as LoopbackCaptureInboundMessage);
      ensurePump(sr);
      const node = {
        connect: vi.fn(),
        disconnect: disconnectSpy,
        port,
      } as unknown as AudioWorkletNode;
      testerNodes.push({ disconnect: disconnectSpy });
      return node;
    }

    // Main AudioEngine TapeCore worklet node
    const node = {
      connect: vi.fn(),
      disconnect: disconnectSpy,
      onprocessorerror: null,
      port: {
        onmessage: null,
        postMessage: vi.fn(),
      },
    } as unknown as AudioWorkletNode;
    engineNodes.push({ disconnect: disconnectSpy });
    return node;
  };

  return {
    createdContexts,
    testerNodes,
    engineNodes,
    createAudioContext,
    createWorkletNode,
    stopPump,
    setFailNextContextCreate: (v: boolean) => {
      failNextCtx = v;
    },
  };
}

describe('Intervención 06 — Estabilización del ciclo de vida de AudioContext y MediaStream', () => {
  const enginesToDispose: AudioEngine[] = [];
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (enginesToDispose.length > 0) {
      enginesToDispose.pop()?.dispose();
    }
    while (cleanups.length > 0) {
      cleanups.pop()?.();
    }
  });

  it('1-3. Única instancia principal de AudioContext por sesión, sin rebuilds automáticos en cambios de perfil/UI/STOP/PAUSE y reporting honesto de latencyHint', async () => {
    const h = createEngineAndLoopbackHarness();
    cleanups.push(h.stopPump);

    const engine = new AudioEngine(undefined, {
      machineId: 'teac-144',
      sampleRate: 48000,
      createAudioContext: h.createAudioContext,
      createWorkletNode: h.createWorkletNode,
    });
    enginesToDispose.push(engine);

    const ctx0 = await engine.ensureAudioContext();
    expect(h.createdContexts).toHaveLength(1);
    expect(engine.getMainAudioContext()).toBe(ctx0);

    // Repetidas llamadas a ensureAudioContext, controles y transporte preservan la única instancia
    expect(await engine.ensureAudioContext()).toBe(ctx0);
    await engine.play();
    engine.updateChannel(0, { ...engine.getSnapshot().session.mixer.channels[0], fader: 0.8 });
    engine.pause();
    engine.stop();
    await engine.ensureAudioContext();
    expect(h.createdContexts).toHaveLength(1);
    expect(h.createdContexts[0].closeSpy).not.toHaveBeenCalled();

    // Cambio a LOW LATENCY tras inicialización: NO reconstruye automáticamente ni en STOP ni tras pause()
    await engine.setPerformanceProfile('low-latency');
    await engine.awaitPendingAudioContextRebuild();
    expect(h.createdContexts).toHaveLength(1);
    expect(engine.getMainAudioContext()).toBe(ctx0);

    const diag = engine.getConnectionDiagnostics();
    const lb = diag.audioEngine.latencyBreakdown;
    // Regla 5: nunca informar interactive como aplicado si el AudioContext no fue reconstruido
    expect(lb.requestedLatencyHint).toBe('interactive');
    expect(lb.appliedLatencyHint).toBe('balanced');
    expect(lb.latencyHintRebuildPending).toBe(true);
    expect(lb.latencyHintRequiresControlledReinit).toBe(true);
    expect(engine.getControlledReinitStatus().requiresControlledReinit).toBe(true);

    // Incluso tras ciclos play/pause/stop repetidos, el AudioContext permanece estable sin rebuild automático
    await engine.play();
    engine.pause();
    engine.stop();
    await engine.awaitPendingAudioContextRebuild();
    expect(h.createdContexts).toHaveLength(1);
    expect(engine.getAppliedAudioContextLatencyHint()).toBe('balanced');
  });

  it('4-8. Medidor reutiliza MediaStream de AudioEngine sin llamar getUserMedia, maneja refcounts y nunca corta stream del motor ni cierra AudioContext', async () => {
    const h = createEngineAndLoopbackHarness({ sampleRate: 48000 });
    cleanups.push(h.stopPump);

    const engineStreamObj = createMockStream({
      id: 'engine-audiobox-stream',
      deviceId: 'audiobox-go-in',
      channelCount: 2,
      sampleRate: 48000,
      echoCancellation: false,
    });
    const getUserMediaMock = vi.fn(async () => engineStreamObj.stream);

    const mediaDevices: MediaDevicesLike = {
      enumerateDevices: vi.fn(async () => [
        {
          deviceId: 'audiobox-go-in',
          kind: 'audioinput' as MediaDeviceKind,
          label: 'PreSonus AudioBox GO',
          groupId: 'ab',
        } as MediaDeviceInfo,
      ]),
      getUserMedia: getUserMediaMock,
    };

    const engine = new AudioEngine(undefined, {
      machineId: 'teac-144',
      sampleRate: 48000,
      mediaDevices,
      createAudioContext: h.createAudioContext,
      createWorkletNode: h.createWorkletNode,
    });
    enginesToDispose.push(engine);

    await engine.refreshAudioInputDevices();
    await engine.connectAudioInputDevice('audiobox-go-in');
    const sharedMgr = engine.getSharedMediaStreamManager();

    expect(getUserMediaMock).toHaveBeenCalledTimes(1);
    expect(sharedMgr.getConsumerCount('engine-audiobox-stream')).toBe(1);

    const mainCtx = await engine.ensureAudioContext();
    const tester = new PhysicalLoopbackLatencyTester();
    const diag = engine.getConnectionDiagnostics();
    const lb = diag.audioEngine.latencyBreakdown;

    let observedConsumerCountDuringMeasure = 0;
    const report = await tester.measure({
      audioContext: mainCtx,
      performanceProfile: 'balanced',
      requestedLatencyHint: lb.requestedLatencyHint,
      appliedLatencyHint: lb.appliedLatencyHint,
      inputDeviceId: 'audiobox-go-in',
      inputDeviceLabel: 'PreSonus AudioBox GO',
      inputChannelIndex: 0,
      engineOpenStreamIds: engine.getOpenEngineStreamIds(),
      getEngineOpenStreamIds: () => engine.getOpenEngineStreamIds(),
      acquireSharedInputStream: (params) => engine.acquireSharedStreamForConsumer(params),
      stabilizationWindowMs: 25,
      interTrialPauseMs: 5,
      trialCount: 3,
      workletModuleUrl: '/mock/loopbackProbeWorklet.js',
      createWorkletNode: h.createWorkletNode,
      mediaDevices: { getUserMedia: getUserMediaMock },
      onProgress: (p) => {
        if (p.phase === 'measuring') {
          observedConsumerCountDuringMeasure = Math.max(
            observedConsumerCountDuringMeasure,
            sharedMgr.getConsumerCount('engine-audiobox-stream')
          );
        }
      },
    });

    expect(report.status).toBe('MEDICIÓN COMPLETADA');
    expect(report.streamAcquisitionMode).toBe('shared-engine-stream');
    expect(report.streamReuseFallbackReason).toBeNull();
    expect(report.inputStreamInfo.streamId).toBe('engine-audiobox-stream');
    expect(report.concurrentStreams.diagnosticStreamsOpen).toBe(0);
    // CRÍTICO: el medidor NO invocó getUserMedia porque reutilizó el stream del motor
    expect(getUserMediaMock).toHaveBeenCalledTimes(1);
    // Durante la medición existían 2 consumidores activos (AudioEngine + tester)
    expect(observedConsumerCountDuringMeasure).toBe(2);
    // Al finalizar la medición, el refcount vuelve a 1 (AudioEngine), SIN detener el track ni cerrar el ctx
    expect(sharedMgr.getConsumerCount('engine-audiobox-stream')).toBe(1);
    expect(engineStreamObj.trackHandle.stopSpy).not.toHaveBeenCalled();
    expect(engineStreamObj.trackHandle.track.readyState).toBe('live');
    expect(h.createdContexts[0].closeSpy).not.toHaveBeenCalled();

    // Verifica que solo se desconectaron los nodos del medidor y NO el Worklet principal de AudioEngine
    expect(h.testerNodes).toHaveLength(2);
    for (const tn of h.testerNodes) {
      expect(tn.disconnect).toHaveBeenCalled();
    }
    for (const en of h.engineNodes) {
      expect(en.disconnect).not.toHaveBeenCalled();
    }

    // Multiconsumidor directo en SharedMediaStreamManager: liberar un consumidor nunca corta mientras otro siga activo
    const extraLease = engine.acquireSharedStreamForConsumer({
      consumerId: 'aux-analyzer',
      deviceId: 'audiobox-go-in',
    });
    expect(extraLease.ok).toBe(true);
    expect(sharedMgr.getConsumerCount('engine-audiobox-stream')).toBe(2);
    if (extraLease.ok) {
      const rel1 = extraLease.lease.release();
      expect(rel1.tracksStopped).toBe(false);
      expect(rel1.remainingConsumers).toBe(1);
    }
    expect(engineStreamObj.trackHandle.stopSpy).not.toHaveBeenCalled();
  });

  it('9. Fallback a stream independiente con motivo documentado si el stream del motor no es compatible o en Modo B', async () => {
    const h = createEngineAndLoopbackHarness({ sampleRate: 48000 });
    cleanups.push(h.stopPump);

    // 1) Dispositivo distinto -> device-mismatch
    // 2) Canales insuficientes -> insufficient-channels
    // 3) SampleRate incompatible -> sample-rate-mismatch
    // 4) Constraints incompatibles (echoCancellation=true) -> constraints-incompatible
    const mgr = new SharedMediaStreamManager();
    const monoEngineStream = createMockStream({
      id: 'engine-mono',
      deviceId: 'usb-mic-1',
      channelCount: 1,
      sampleRate: 48000,
      echoCancellation: false,
    });
    mgr.registerStream({
      stream: monoEngineStream.stream,
      deviceId: 'usb-mic-1',
      ownerConsumerId: 'engine:usb-mic-1',
      ownerRole: 'audio-engine',
      permitsOwnerClose: true,
    });

    const diagIndependent1 = createMockStream({
      id: 'diag-indep-1',
      deviceId: 'audiobox-go-in',
      channelCount: 2,
      sampleRate: 48000,
      echoCancellation: false,
    });
    const getUserMediaMock = vi.fn(async () => diagIndependent1.stream);
    const ctx = h.createAudioContext({ sampleRate: 48000 });

    const tester = new PhysicalLoopbackLatencyTester();
    const devMismatchReport = await tester.measure({
      audioContext: ctx,
      inputDeviceId: 'audiobox-go-in',
      inputChannelIndex: 0,
      acquireSharedInputStream: (p) =>
        mgr.acquireLease({ ...p, ownerRoleFilter: 'audio-engine' }),
      stabilizationWindowMs: 20,
      interTrialPauseMs: 5,
      trialCount: 3,
      workletModuleUrl: '/mock/loopbackProbeWorklet.js',
      createWorkletNode: h.createWorkletNode,
      mediaDevices: { getUserMedia: getUserMediaMock },
    });

    expect(devMismatchReport.status).toBe('MEDICIÓN COMPLETADA');
    expect(devMismatchReport.streamAcquisitionMode).toBe('independent-diagnostic-stream');
    expect(devMismatchReport.streamReuseFallbackReason).toContain('audiobox-go-in');
    expect(getUserMediaMock).toHaveBeenCalledTimes(1);
    expect(diagIndependent1.trackHandle.stopSpy).toHaveBeenCalledTimes(1);
    expect(monoEngineStream.trackHandle.stopSpy).not.toHaveBeenCalled();

    // Canales insuficientes para inputChannelIndex=1 (requiere 2 canales, stream tiene 1)
    const chMismatch = mgr.acquireLease({
      consumerId: 'tester-ch2',
      deviceId: 'usb-mic-1',
      minChannels: 2,
      ownerRoleFilter: 'audio-engine',
    });
    expect(chMismatch.ok).toBe(false);
    if (!chMismatch.ok) {
      expect(chMismatch.reason).toBe('insufficient-channels');
    }

    // SampleRate incompatible y constraints incompatibles
    const sr44Stream = createMockStream({
      id: 'engine-44k',
      deviceId: 'dev-44k',
      channelCount: 2,
      sampleRate: 44100,
      echoCancellation: false,
    });
    mgr.registerStream({
      stream: sr44Stream.stream,
      deviceId: 'dev-44k',
      ownerConsumerId: 'engine:dev-44k',
      ownerRole: 'audio-engine',
    });
    const srMismatch = mgr.acquireLease({
      consumerId: 'tester-48k',
      deviceId: 'dev-44k',
      requiredSampleRate: 48000,
      ownerRoleFilter: 'audio-engine',
    });
    expect(srMismatch.ok).toBe(false);
    if (!srMismatch.ok) {
      expect(srMismatch.reason).toBe('sample-rate-mismatch');
    }

    const echoStream = createMockStream({
      id: 'engine-aec',
      deviceId: 'dev-aec',
      channelCount: 2,
      sampleRate: 48000,
      echoCancellation: true,
    });
    mgr.registerStream({
      stream: echoStream.stream,
      deviceId: 'dev-aec',
      ownerConsumerId: 'engine:dev-aec',
      ownerRole: 'audio-engine',
    });
    const aecCheck = mgr.acquireLease({
      consumerId: 'tester-raw',
      deviceId: 'dev-aec',
      requiredSampleRate: 48000,
      requireRawCaptureConstraints: true,
      ownerRoleFilter: 'audio-engine',
    });
    expect(aecCheck.ok).toBe(false);
    if (!aecCheck.ok) {
      expect(aecCheck.reason).toBe('constraints-incompatible');
    }
  });

  it('10-11. Transición controlada en STOP, cambio de dispositivo y sampleRate preservan tomas, posiciones, automatización, modelo y mezcla sin duplicados', async () => {
    const h = createEngineAndLoopbackHarness({ sampleRate: 44100 });
    cleanups.push(h.stopPump);

    const streamA = createMockStream({
      id: 'stream-dev-A',
      deviceId: 'dev-A',
      channelCount: 2,
      sampleRate: 44100,
      echoCancellation: false,
    });
    const streamB = createMockStream({
      id: 'stream-dev-B',
      deviceId: 'dev-B',
      channelCount: 2,
      sampleRate: 48000,
      echoCancellation: false,
    });
    const getUserMediaMock = vi.fn(async (constraints?: MediaStreamConstraints) => {
      const audio = constraints?.audio as MediaTrackConstraints | undefined;
      const devId =
        typeof audio?.deviceId === 'string'
          ? audio.deviceId
          : typeof audio?.deviceId === 'object' && audio.deviceId !== null && 'exact' in audio.deviceId
            ? String((audio.deviceId as { exact: string }).exact)
            : 'dev-A';
      return devId === 'dev-B' ? streamB.stream : streamA.stream;
    });

    const mediaDevices: MediaDevicesLike = {
      enumerateDevices: vi.fn(async () => [
        { deviceId: 'dev-A', kind: 'audioinput' as MediaDeviceKind, label: 'Placa A', groupId: 'gA' } as MediaDeviceInfo,
        { deviceId: 'dev-B', kind: 'audioinput' as MediaDeviceKind, label: 'Placa B', groupId: 'gB' } as MediaDeviceInfo,
      ]),
      getUserMedia: getUserMediaMock,
    };

    const engine = new AudioEngine(undefined, {
      machineId: 'tascam-424',
      sampleRate: 44100,
      mediaDevices,
      createAudioContext: h.createAudioContext,
      createWorkletNode: h.createWorkletNode,
    });
    enginesToDispose.push(engine);

    await engine.refreshAudioInputDevices();
    await engine.connectAudioInputDevice('dev-A');

    // Establecer mezcla, toma grabada (vía test-synth), posición y automatización
    await engine.setExternalSourceMode('test-synth');
    const ch0 = engine.getSnapshot().session.mixer.channels[0];
    engine.updateChannel(0, {
      ...ch0,
      inputSelect: 'mic-line',
      fader: 0.72,
      pan: -0.35,
      busLAssign: 1,
      recArmed: true,
    });
    engine.setAutomationEnabled(true);
    engine.setAutomationTargetValue('ch:1:fader', 0.72);
    const recStart = await engine.startOrPunchInRecord(true);
    expect(recStart.ok).toBe(true);
    await new Promise((r) => setTimeout(r, 20));
    engine.stop();

    const snapBefore = engine.getSnapshot();
    const savedPositionMeters = snapBefore.cassette.currentPositionMeters;
    const savedMachineId = snapBefore.machineProfile.machineId;
    const savedCassetteId = snapBefore.cassette.id;
    const savedMixerFader = snapBefore.session.mixer.channels[0].fader;
    const savedAutomationEnabled = snapBefore.automation.enabled;

    // Cambio de dispositivo de entrada de CH0 a dev-B libera automáticamente dev-A (sin consumidores) y conserva dev-B
    await engine.setChannelAudioInput(0, 'dev-B', 1);
    expect(engine.getOpenEngineStreamIds()).toEqual(['stream-dev-B']);
    expect(streamA.trackHandle.stopSpy).toHaveBeenCalledTimes(1); // stream anterior sin consumidores -> liberado
    expect(streamB.trackHandle.stopSpy).not.toHaveBeenCalled();

    // Cambio de sampleRate (44100 -> 48000) y reinit a low-latency en STOP
    await engine.changeSessionSampleRate(48000);
    await engine.reinitializeAudioContextForProfile('low-latency');

    const ctxAfter = engine.getMainAudioContext();
    expect(ctxAfter?.sampleRate).toBe(48000);
    expect(ctxAfter?.state).toBe('running');
    expect(engine.getAppliedAudioContextLatencyHint()).toBe('interactive');
    expect(engine.isAudioContextLatencyRebuildPending()).toBe(false);
    // dev-B sigue vivo y conectado sin duplicación
    expect(engine.getOpenEngineStreamIds()).toEqual(['stream-dev-B']);
    expect(engine.getSharedMediaStreamManager().listManagedStreams()).toHaveLength(1);
    expect(streamB.trackHandle.stopSpy).not.toHaveBeenCalled();

    // Estado completo de la sesión preservado
    const snapAfter = engine.getSnapshot();
    expect(snapAfter.machineProfile.machineId).toBe(savedMachineId);
    expect(snapAfter.cassette.id).toBe(savedCassetteId);
    expect(snapAfter.session.mixer.channels[0].fader).toBeCloseTo(savedMixerFader, 4);
    expect(snapAfter.automation.enabled).toBe(savedAutomationEnabled);
    expect(snapAfter.cassette.currentPositionMeters).toBeCloseTo(savedPositionMeters, 4);

    // Permite reanudar reproducción tras validar ruta
    await engine.play();
    expect(engine.isTransportActiveOrRecording()).toBe(true);
    engine.stop();
  });

  it('12-13. Cancelación en medio de medición, fallos de init y eliminación de streams huérfanos o muertos', async () => {
    const h = createEngineAndLoopbackHarness({ sampleRate: 48000 });
    cleanups.push(h.stopPump);

    const engineStream = createMockStream({
      id: 'engine-live-cancel',
      deviceId: 'dev-c',
      channelCount: 2,
      sampleRate: 48000,
      echoCancellation: false,
    });
    const mediaDevices: MediaDevicesLike = {
      enumerateDevices: vi.fn(async () => [
        { deviceId: 'dev-c', kind: 'audioinput' as MediaDeviceKind, label: 'Dev C', groupId: 'gC' } as MediaDeviceInfo,
      ]),
      getUserMedia: vi.fn(async () => engineStream.stream),
    };

    const engine = new AudioEngine(undefined, {
      machineId: 'teac-144',
      sampleRate: 48000,
      mediaDevices,
      createAudioContext: h.createAudioContext,
      createWorkletNode: h.createWorkletNode,
    });
    enginesToDispose.push(engine);

    await engine.refreshAudioInputDevices();
    await engine.connectAudioInputDevice('dev-c');
    const sharedMgr = engine.getSharedMediaStreamManager();
    const ctx = await engine.ensureAudioContext();

    // Cancelación en plena estabilización sobre stream compartido
    const tester = new PhysicalLoopbackLatencyTester();
    const measurePromise = tester.measure({
      audioContext: ctx,
      inputDeviceId: 'dev-c',
      acquireSharedInputStream: (p) => engine.acquireSharedStreamForConsumer(p),
      getEngineOpenStreamIds: () => engine.getOpenEngineStreamIds(),
      stabilizationWindowMs: 1200,
      trialCount: 3,
      workletModuleUrl: '/mock/loopbackProbeWorklet.js',
      createWorkletNode: h.createWorkletNode,
      onProgress: (p) => {
        if (p.phase === 'stabilizing') {
          tester.abort();
        }
      },
    });

    const canceledReport = await measurePromise;
    expect(canceledReport.status).toBe('MEDICIÓN INVÁLIDA');
    expect(tester.isActive()).toBe(false);
    // Refcount vuelve exactamente a 1, stream del motor vivo, AudioContext intacto
    expect(sharedMgr.getConsumerCount('engine-live-cancel')).toBe(1);
    expect(engineStream.trackHandle.stopSpy).not.toHaveBeenCalled();
    expect(h.createdContexts[0].closeSpy).not.toHaveBeenCalled();

    // Fallo simulado al reconstruir AudioContext en reconstructAudioContextControlled no deja fugas ni rechazo sin manejar
    h.setFailNextContextCreate(true);
    const failedReinit = await engine.reinitializeAudioContextForProfile('low-latency');
    h.setFailNextContextCreate(false);
    expect(failedReinit.ok).toBe(false);
    expect(failedReinit.error).toContain('Simulated AudioContext init failure');

    // Simular muerte externa de un track ('ended') -> SharedMediaStreamManager depura automáticamente
    engineStream.trackHandle.triggerEnded();
    expect(sharedMgr.listManagedStreams()).toHaveLength(0);
    expect(sharedMgr.sweepOrphanedStreams()).toEqual([]);

    // Conectar otro stream y luego dispose() del engine -> cero streams huérfanos restantes
    const engineStream2 = createMockStream({
      id: 'engine-live-2',
      deviceId: 'dev-c',
      channelCount: 2,
      sampleRate: 48000,
      echoCancellation: false,
    });
    (mediaDevices.getUserMedia as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      engineStream2.stream
    );
    await engine.connectAudioInputDevice('dev-c');
    expect(sharedMgr.listManagedStreams()).toHaveLength(1);

    engine.dispose();
    expect(engineStream2.trackHandle.stopSpy).toHaveBeenCalledTimes(1);
    expect(sharedMgr.listManagedStreams()).toHaveLength(0);
  });
});
