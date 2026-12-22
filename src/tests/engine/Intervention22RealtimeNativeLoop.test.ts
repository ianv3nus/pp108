import { afterEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { AudioEngine } from '../../engine/AudioEngine';
import { computeAudioLatencyPlan } from '../../engine/AudioLatencyManager';
import type { CaseNativeAudioBridgeGlobal } from '../../audio/AudioBackendManager';
import { PERFORMANCE_PROFILES } from '../../engine/PerformanceProfile';
import {
  encodeIpcPacket,
  IPC_FRAME_MAGIC,
  IPC_HEADER_BYTES,
  IpcPacketType,
  NativeHostClient,
  type NativeHostTransportStreams,
} from '../../../desktop/main/NativeHostClient';
import { CaseNativeDspSession } from '../../../desktop/dsp-host/CaseNativeDspSession';

function createMockWebAudioContext(opts?: { baseLatency?: number; outputLatency?: number }) {
  let state: AudioContextState = 'running';
  const workletNodes: AudioWorkletNode[] = [];
  const ctx = {
    sampleRate: 48000,
    get state() {
      return state;
    },
    currentTime: 1.5,
    baseLatency: opts?.baseLatency ?? 0.015,
    outputLatency: opts?.outputLatency ?? 0.055,
    destination: { connect: vi.fn(), disconnect: vi.fn() },
    audioWorklet: {
      addModule: vi.fn(async () => undefined),
    },
    suspend: vi.fn(async () => {
      state = 'suspended';
    }),
    resume: vi.fn(async () => {
      state = 'running';
    }),
    close: vi.fn(async () => {
      state = 'closed';
    }),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    createChannelMerger: vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn() })),
    createChannelSplitter: vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn() })),
    createMediaStreamSource: vi.fn(() => ({
      channelCount: 2,
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createGain: vi.fn(() => ({
      gain: { value: 1 },
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createAnalyser: vi.fn(() => ({
      fftSize: 256,
      smoothingTimeConstant: 0,
      connect: vi.fn(),
      disconnect: vi.fn(),
      getFloatTimeDomainData: (arr: Float32Array) => arr.fill(0),
    })),
  } as unknown as AudioContext;

  return {
    ctx,
    workletNodes,
    createAudioContext: () => ctx,
    createWorkletNode: () => {
      const node = {
        connect: vi.fn(),
        disconnect: vi.fn(),
        onprocessorerror: null,
        port: {
          onmessage: null,
          postMessage: vi.fn(),
        },
      } as unknown as AudioWorkletNode;
      workletNodes.push(node);
      return node;
    },
  };
}

/**
 * Simulates the C++ native audio host stdout/stdin binary pipe framing
 * so NativeHostClient + CaseNativeDspWorker (SharedArrayBuffer + Node worker_threads)
 * run real duplex blocks end-to-end without mocks inside the DSP or SAB transport.
 */
function createBinaryPipeHostHarness() {
  const hostToClient = new PassThrough();
  const clientToHost = new PassThrough();
  const exitListeners = new Set<(code: number | null) => void>();
  const renderedBlocks: Float32Array[] = [];
  let rxAccum = Buffer.alloc(0);

  clientToHost.on('data', (chunk: Buffer) => {
    rxAccum = Buffer.concat([rxAccum, chunk]);
    let offset = 0;
    while (rxAccum.length - offset >= IPC_HEADER_BYTES) {
      const magic = rxAccum.readUInt32LE(offset);
      if (magic !== IPC_FRAME_MAGIC) {
        offset += 1;
        continue;
      }
      const pktType = rxAccum.readUInt16LE(offset + 4) as IpcPacketType;
      const frames = rxAccum.readUInt32LE(offset + 8);
      const payloadLen = rxAccum.readUInt32LE(offset + 24);
      const total = IPC_HEADER_BYTES + payloadLen;
      if (rxAccum.length - offset < total) break;

      const payload = rxAccum.subarray(offset + IPC_HEADER_BYTES, offset + total);
      offset += total;

      if (pktType === IpcPacketType.ControlJson) {
        const msg = JSON.parse(payload.toString('utf8')) as {
          cmd?: string;
          reqId?: string;
          backendPreference?: string;
          sampleRateHz?: number;
          preferredBufferFrames?: number;
        };
        let reply: Record<string, unknown> = { ok: true, reqId: msg.reqId };
        if (msg.cmd === 'recover') {
          reply = {
            ok: true,
            reqId: msg.reqId,
            connected: true,
            hostProcessRunning: true,
            buildPlatformSupported: true,
            asioSdkCompiled: true,
            state: 'running',
            activeBackend: 'native-asio-bridge',
            deviceId: 'asio:focusrite-usb',
            deviceName: 'Focusrite USB ASIO',
            driverName: 'Focusrite USB ASIO',
            sampleRateHz: 48000,
            bufferFrames: 64,
            exclusiveMode: true,
            synchronizedAdcDacCallback: true,
            reportedInputLatencyMs: 1.33,
            reportedOutputLatencyMs: 1.33,
            pipelineRenderQueueFrames: 64,
            renderOverflowDrops: 0,
            zeroAllocRtVerified: true,
            xrunRecoveryCount: 1,
          };
        } else if (msg.cmd === 'start' || msg.cmd === 'status') {
          reply = {
            ok: true,
            reqId: msg.reqId,
            connected: true,
            hostProcessRunning: true,
            buildPlatformSupported: true,
            asioSdkCompiled: true,
            state: 'running',
            activeBackend: 'native-asio-bridge',
            deviceId: 'asio:focusrite-usb',
            deviceName: 'Focusrite USB ASIO',
            driverName: 'Focusrite USB ASIO',
            sampleRateHz: msg.sampleRateHz ?? 48000,
            bufferFrames: msg.preferredBufferFrames ?? 64,
            exclusiveMode: true,
            synchronizedAdcDacCallback: true,
            reportedInputLatencyMs: 1.33,
            reportedOutputLatencyMs: 1.33,
            pipelineRenderQueueFrames: 64,
            renderOverflowDrops: 0,
            zeroAllocRtVerified: true,
          };
        } else if (msg.cmd === 'stop') {
          reply = {
            ok: true,
            reqId: msg.reqId,
            connected: true,
            hostProcessRunning: true,
            buildPlatformSupported: true,
            asioSdkCompiled: true,
            state: 'stopped',
            activeBackend: 'web-audioworklet',
          };
        }
        const replyBuf = Buffer.from(JSON.stringify(reply), 'utf8');
        hostToClient.write(
          encodeIpcPacket(IpcPacketType.ControlJson, 0, 0, 0, 0n, replyBuf)
        );
      } else if (pktType === IpcPacketType.RenderAudioBlock) {
        const floatCount = frames * 2;
        const copy = new Float32Array(floatCount);
        for (let i = 0; i < floatCount; i++) {
          copy[i] = payload.readFloatLE(i * 4);
        }
        renderedBlocks.push(copy);
      }
    }
    rxAccum = rxAccum.subarray(offset);
  });

  const transport: NativeHostTransportStreams = {
    stdin: clientToHost,
    stdout: hostToClient,
    kill: () => {
      for (const cb of exitListeners) cb(0);
    },
    onExit: (cb) => {
      exitListeners.add(cb);
    },
  };

  return {
    transport,
    renderedBlocks,
    pushCaptureBlock: (samplesInterleaved: Float32Array, frames: number, sampleRateHz: number, seq: bigint) => {
      const payload = new Uint8Array(
        samplesInterleaved.buffer,
        samplesInterleaved.byteOffset,
        samplesInterleaved.byteLength
      );
      hostToClient.write(
        encodeIpcPacket(IpcPacketType.CaptureAudioBlock, 2, frames, sampleRateHz, seq, payload)
      );
    },
    emitStatusTelemetry: (extra?: Record<string, unknown>) => {
      const json = Buffer.from(
        JSON.stringify({
          type: 'status',
          connected: true,
          hostProcessRunning: true,
          buildPlatformSupported: true,
          asioSdkCompiled: true,
          state: 'running',
          activeBackend: 'native-asio-bridge',
          deviceId: 'asio:focusrite-usb',
          deviceName: 'Focusrite USB ASIO',
          driverName: 'Focusrite USB ASIO',
          sampleRateHz: 48000,
          bufferFrames: 64,
          exclusiveMode: true,
          synchronizedAdcDacCallback: true,
          reportedInputLatencyMs: 1.33,
          reportedOutputLatencyMs: 1.33,
          callbackAvgUs: 120,
          callbackMaxUs: 245,
          cpuLoadPercent: 9.0,
          underruns: 0,
          overruns: 0,
          pipelineRenderQueueFrames: 64,
          renderOverflowDrops: 0,
          zeroAllocRtVerified: true,
          ...extra,
        }),
        'utf8'
      );
      hostToClient.write(encodeIpcPacket(IpcPacketType.TelemetryJson, 0, 0, 0, 0n, json));
    },
  };
}

describe('C.A.S.E. Intervención 22 — Cierre del Recorrido Dúplex Nativo en Tiempo Real', () => {
  const cleanups: Array<() => Promise<void> | void> = [];

  afterEach(async () => {
    delete (globalThis as { __CASE_NATIVE_AUDIO_BRIDGE__?: CaseNativeAudioBridgeGlobal })
      .__CASE_NATIVE_AUDIO_BRIDGE__;
    while (cleanups.length > 0) {
      await cleanups.pop()?.();
    }
  });

  it('compila C++17 sin warnings (-Werror), valida --self-test-json (dúplex zero-alloc, cola acotada y loopback) y ejecuta build-native-win.mjs', () => {
    const tmpBin = path.join(
      os.tmpdir(),
      `case_i22_native_test_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
    );
    cleanups.push(() => {
      if (fs.existsSync(tmpBin)) fs.rmSync(tmpBin, { force: true });
    });

    execFileSync(
      'g++',
      [
        '-std=c++17',
        '-O2',
        '-Wall',
        '-Wextra',
        '-Werror',
        '-I',
        path.resolve('desktop/native-host/include'),
        path.resolve('desktop/native-host/src/engine_core.cpp'),
        path.resolve('desktop/native-host/src/main.cpp'),
        '-lpthread',
        '-o',
        tmpBin,
      ],
      { stdio: 'pipe' }
    );

    const plainOut = execFileSync(tmpBin, ['--self-test'], { encoding: 'utf8' });
    expect(plainOut.trim()).toBe('SELF_TEST_OK');

    const jsonRaw = execFileSync(tmpBin, ['--self-test-json'], { encoding: 'utf8' });
    const json = JSON.parse(jsonRaw.trim()) as {
      ok: boolean;
      duplexOk: boolean;
      boundedQueueOk: boolean;
      loopbackProbeOk: boolean;
      zeroAllocRtVerified: boolean;
      renderOverflowDrops: number;
    };

    expect(json.ok).toBe(true);
    expect(json.duplexOk).toBe(true);
    expect(json.boundedQueueOk).toBe(true);
    expect(json.loopbackProbeOk).toBe(true);
    expect(json.zeroAllocRtVerified).toBe(true);
    expect(json.renderOverflowDrops).toBeGreaterThan(0);

    // Run desktop/scripts/build-native-win.mjs cleanly in current Linux sandbox
    const scriptOut = execFileSync('node', [path.resolve('desktop/scripts/build-native-win.mjs')], {
      encoding: 'utf8',
    });
    expect(scriptOut).toContain('Self-test local OK');

    // Clean temporary build folder generated by script inside sandbox if created during test
    const localBuildDir = path.resolve('desktop/native-host/build');
    if (fs.existsSync(localBuildDir)) {
      fs.rmSync(localBuildDir, { recursive: true, force: true });
    }
  }, 15000);

  it('ejecuta WorkletProcessorCore aislado en worker_threads dedicado (SharedArrayBuffer) sin bloquear Electron Main y reinyecta estado en recoverDevice()', async () => {
    const workerJsPath = path.resolve('desktop/dist-electron/desktop/dsp-host/CaseNativeDspWorker.js');
    expect(fs.existsSync(workerJsPath)).toBe(true);

    const pipeHarness = createBinaryPipeHostHarness();
    const client = new NativeHostClient({
      transportFactory: () => pipeHarness.transport,
      useWorkerThread: true,
      dspWorkerPath: workerJsPath,
    });
    cleanups.push(async () => {
      await client.shutdown();
    });

    expect(client.startHostProcess()).toBe(true);
    expect(client.getStatus().dspExecutionLocation).toBe('dedicated-dsp-worker-thread');

    const startRes = await client.configureAndStart({
      backendPreference: 'auto',
      sampleRateHz: 48000,
      preferredBufferFrames: 64,
    });
    expect(startRes.ok).toBe(true);

    // Initialize real TASCAM 246 session inside the isolated DSP worker (channel 1 mic-line -> PGM 1 -> monitor)
    const mockAudio = createMockWebAudioContext();
    const bridge: CaseNativeAudioBridgeGlobal = {
      isConnected: () => client.getStatus().connected,
      getStatus: () => client.getStatus(),
      getCapabilities: () => {
        const st = client.getStatus();
        if (
          st.activeBackend === 'web-audioworklet' ||
          st.activeBackend === 'web-scriptprocessor-fallback'
        ) {
          return null;
        }
        return {
          backend: st.activeBackend,
          driverName: st.driverName ?? 'ASIO',
          deviceName: st.deviceName ?? 'Focusrite',
          sampleRateHz: 48000,
          bufferFrames: 64,
          exclusiveMode: true,
          synchronizedAdcDacCallback: true,
          reportedInputLatencyMs: 1.33,
          reportedOutputLatencyMs: 1.33,
        };
      },
      enumerateDevices: () => client.enumerateDevices(),
      configureAndStart: (params) => client.configureAndStart(params),
      stopStream: () => client.stopStream(),
      recoverDevice: () => client.recoverDevice(),
      sendDspMessage: (msg) => client.sendDspMessage(msg),
      onDspOutbound: (cb) => client.onDspOutbound(cb),
      onStatusChange: (cb) => client.onStatusChange(cb),
      runNativeLoopbackProbe: (req) => client.runNativeLoopbackProbe(req),
    };
    (globalThis as { __CASE_NATIVE_AUDIO_BRIDGE__?: CaseNativeAudioBridgeGlobal }).__CASE_NATIVE_AUDIO_BRIDGE__ =
      bridge;

    const engine = new AudioEngine(undefined, {
      machineId: 'tascam-246',
      sampleRate: 48000,
      createAudioContext: mockAudio.createAudioContext,
      createWorkletNode: mockAudio.createWorkletNode,
      workletModuleUrl: 'mock://i22-worker.js',
    });
    cleanups.push(() => engine.dispose());

    await engine.configureNativeAudioBackend({
      backendPreference: 'auto',
      sampleRateHz: 48000,
      preferredBufferFrames: 64,
    });

    const snap = engine.getSnapshot();
    engine.updateChannel(0, {
      ...snap.session.mixer.channels[0],
      inputSelect: 'mic-line',
      trimDb: 10,
      eqHighGainDb: 4,
      fader: 0.9,
      pgmAssign: [true, false, false, false],
      monitorEnabled: true,
      monitorSource: 'channel',
      monitorLevel: 0.85,
      recArmed: true,
    });
    engine.setMasterFader(0.95);
    await engine.startOrPunchInRecord(true);

    // Give worker message queue a brief moment to ingest initState & channel state
    await new Promise((r) => setTimeout(r, 40));

    // Push 24 duplex audio blocks (64 frames @ 48kHz) at paced cadence through C++ capture IPC -> SAB -> CaseNativeDspWorker -> SAB -> stdin
    const frames = 64;
    const captureIn = new Float32Array(frames * 2);
    for (let blk = 0; blk < 24; blk++) {
      for (let i = 0; i < frames; i++) {
        const sIdx = blk * frames + i;
        captureIn[i * 2] = 0.25 * Math.sin((2 * Math.PI * 1000 * sIdx) / 48000);
        captureIn[i * 2 + 1] = 0;
      }
      pipeHarness.pushCaptureBlock(captureIn, frames, 48000, BigInt(blk + 1));
      await new Promise((r) => setTimeout(r, 4));
    }

    // Wait up to 1.5s for worker_threads SAB roundtrip of all non-trimmed blocks
    const waitDeadline = Date.now() + 1500;
    while (pipeHarness.renderedBlocks.length < 24 && Date.now() < waitDeadline) {
      await new Promise((r) => setTimeout(r, 20));
    }

    expect(pipeHarness.renderedBlocks.length).toBeGreaterThanOrEqual(20);
    let maxRenderedAbs = 0;
    for (const blk of pipeHarness.renderedBlocks) {
      for (let i = 0; i < blk.length; i++) {
        const a = Math.abs(blk[i]);
        if (a > maxRenderedAbs) maxRenderedAbs = a;
      }
    }
    // Proves real C.A.S.E. preamp + EQ + monitoring DSP produced real non-zero signal
    expect(maxRenderedAbs).toBeGreaterThan(0.01);

    // Emit telemetry update so SAB worker metrics merge into NativeHostClient status
    pipeHarness.emitStatusTelemetry();
    await new Promise((r) => setTimeout(r, 25));

    const st = client.getStatus();
    expect(st.dspExecutionLocation).toBe('dedicated-dsp-worker-thread');
    expect(st.duplexBlocksProcessed ?? 0).toBeGreaterThanOrEqual(20);
    expect((st.duplexBlocksProcessed ?? 0) + (st.captureSabStaleDrops ?? 0)).toBe(24);
    expect(pipeHarness.renderedBlocks.length + (st.captureSabStaleDrops ?? 0)).toBe(24);
    expect(st.dspAvgUs ?? 0).toBeGreaterThan(0);
    expect(st.ipcRoundtripAvgUs ?? 0).toBeGreaterThan(0);
    expect(st.zeroAllocRtVerified).toBe(true);

    // Recovery must replay state & keep worker session operational
    const rec = await client.recoverDevice();
    expect(rec.ok).toBe(true);
    pipeHarness.pushCaptureBlock(captureIn, frames, 48000, 99n);
    const prevCount = pipeHarness.renderedBlocks.length;
    const waitRec = Date.now() + 800;
    while (pipeHarness.renderedBlocks.length <= prevCount && Date.now() < waitRec) {
      await new Promise((r) => setTimeout(r, 10));
    }
    expect(pipeHarness.renderedBlocks.length).toBeGreaterThan(prevCount);
    engine.stop();
  }, 15000);

  it('conserva el estado de WorkletProcessorCore al reconfigurar sampleRate idéntico (bug de CaseNativeDspSession corregido)', () => {
    const dsp = new CaseNativeDspSession({ sampleRateHz: 48000, projectSampleRateHz: 48000 });
    dsp.reconfigureSampleRate(48000, 48000);
    // Calling configure with equal project rate should NOT throw or lose timing metrics setup
    const stats0 = dsp.getTimingStats();
    expect(stats0.blocksProcessed).toBe(0);
    const buf = new Float32Array(128);
    dsp.processInterleavedBlock(buf, 64, 2);
    expect(dsp.getTimingStats().blocksProcessed).toBe(1);
    // Reconfigure at identical rate must preserve accumulated state & timing counters cleanly
    dsp.reconfigureSampleRate(48000, 48000);
    expect(dsp.getTimingStats().blocksProcessed).toBe(1);
    dsp.dispose();
  });

  it('evita doble monitorización suspendiendo el AudioContext Web durante el motor nativo y usa compensación/reloj nativos reales', async () => {
    const mockAudio = createMockWebAudioContext({
      baseLatency: 0.02, // 20 ms fake Chromium latency (must be ignored while native is engaged!)
      outputLatency: 0.06, // 60 ms fake Chromium latency
    });

    let activeState: 'stopped' | 'running' = 'stopped';
    const readMockStatus = () => ({
      connected: true,
      hostProcessRunning: true,
      platform: 'windows' as const,
      buildPlatformSupported: true,
      asioSdkCompiled: true,
      state: activeState,
      selectionMode: 'auto' as const,
      activeBackend:
        activeState === 'running'
          ? ('native-asio-bridge' as const)
          : ('web-audioworklet' as const),
      deviceId: 'asio:presonus-audiobox',
      deviceName: 'AudioBox ASIO Driver',
      driverName: 'PreSonus AudioBox ASIO',
      sampleRateHz: 48000,
      bufferFrames: 64 as const,
      exclusiveMode: true,
      synchronizedAdcDacCallback: true,
      reportedInputLatencyMs: 1.5,
      reportedOutputLatencyMs: 1.5,
      callbackAvgUs: 110,
      callbackMaxUs: 220,
      cpuLoadPercent: 8.2,
      underruns: 0,
      overruns: 0,
      xrunRecoveryCount: 0,
      deviceDisconnectCount: 0,
      dspSynced: true,
      lastError: null,
      dspExecutionLocation: 'dedicated-dsp-worker-thread' as const,
    });

    const bridge: CaseNativeAudioBridgeGlobal = {
      isConnected: () => true,
      getStatus: readMockStatus,
      getCapabilities: () =>
        activeState === 'running'
          ? {
              backend: 'native-asio-bridge',
              driverName: 'PreSonus AudioBox ASIO',
              deviceName: 'AudioBox ASIO Driver',
              sampleRateHz: 48000,
              bufferFrames: 64,
              exclusiveMode: true,
              synchronizedAdcDacCallback: true,
              reportedInputLatencyMs: 1.5,
              reportedOutputLatencyMs: 1.5,
            }
          : null,
      enumerateDevices: async () => [],
      configureAndStart: async () => {
        activeState = 'running';
        return { ok: true, status: readMockStatus() };
      },
      stopStream: async () => {
        activeState = 'stopped';
        return readMockStatus();
      },
      recoverDevice: async () => {
        activeState = 'running';
        return { ok: true, status: readMockStatus() };
      },
      sendDspMessage: vi.fn(),
      onDspOutbound: () => () => undefined,
      onStatusChange: () => () => undefined,
    };
    (globalThis as { __CASE_NATIVE_AUDIO_BRIDGE__?: CaseNativeAudioBridgeGlobal }).__CASE_NATIVE_AUDIO_BRIDGE__ =
      bridge;

    const engine = new AudioEngine(undefined, {
      machineId: 'tascam-246',
      sampleRate: 48000,
      createAudioContext: mockAudio.createAudioContext,
      createWorkletNode: mockAudio.createWorkletNode,
      workletModuleUrl: 'mock://i22-sync.js',
    });
    cleanups.push(() => engine.dispose());

    await engine.ensureAudioContext();
    expect(mockAudio.ctx.state).toBe('running');

    // Engage native backend -> Web AudioContext must suspend & disconnect workletNode (zero double monitoring)
    await engine.configureNativeAudioBackend({
      backendPreference: 'native-asio-bridge',
      sampleRateHz: 48000,
      preferredBufferFrames: 64,
    });
    expect(mockAudio.ctx.suspend).toHaveBeenCalledTimes(1);
    expect(mockAudio.ctx.state).toBe('suspended');
    expect(mockAudio.workletNodes[0].disconnect).toHaveBeenCalled();

    // Latency plan must use native 1.5 + 1.5 + 1.33 ms internal = ~4.33 ms, NOT Chromium's 80 ms!
    const breakdown = engine.getConnectionDiagnostics().audioEngine.latencyBreakdown;
    expect(breakdown).not.toBeNull();
    expect(breakdown!.totalEstimatedMs).toBeLessThan(10.0);
    expect(breakdown!.hardwareOutputLatencyMs).toBeCloseTo(1.5, 2);
    expect(breakdown!.reportedCaptureLatencyMs).toBeCloseTo(1.5, 2);

    // ComputeAudioLatencyPlan directly confirms zero Chromium outputLatency/baseLatency leak
    const directPlan = computeAudioLatencyPlan({
      ctx: mockAudio.ctx,
      deviceSampleRate: 48000,
      sessionSampleRate: 48000,
      backend: 'audioworklet',
      profileSpec: PERFORMANCE_PROFILES['low-latency'],
      pdcLatencySamples: 0,
      limiterLookaheadSamples: 0,
      activeMonitorPlaybackDelaySamples: 0,
      connectedStreams: [],
      calibrations: new Map(),
      selectedOutputDeviceId: 'asio:presonus-audiobox',
      appliedLatencyHint: 'interactive',
      nativeStreamLatency: {
        active: true,
        backend: 'native-asio-bridge',
        deviceId: 'asio:presonus-audiobox',
        deviceLabel: 'AudioBox ASIO Driver',
        reportedInputLatencyMs: 1.5,
        reportedOutputLatencyMs: 1.5,
        bufferFrames: 64,
        sampleRateHz: 48000,
      },
    });
    expect(directPlan.breakdown.totalEstimatedMs).toBeLessThan(10.0);

    // Monotonic tape clock continues smoothly while Web AudioContext is suspended!
    await engine.play();
    const pos0 = engine.getAudioClockPositionMeters();
    await new Promise((r) => setTimeout(r, 45));
    const pos1 = engine.getAudioClockPositionMeters();
    expect(pos1).toBeGreaterThan(pos0);
    engine.stop();

    // Stopping native backend resumes Web AudioContext & reconnects Web worklet cleanly
    await engine.stopNativeAudioBackend();
    expect(mockAudio.ctx.resume).toHaveBeenCalledTimes(1);
    expect(mockAudio.ctx.state).toBe('running');
  });
});
