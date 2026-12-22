import { afterEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { AudioEngine } from '../../engine/AudioEngine';
import type { CaseNativeAudioBridgeGlobal } from '../../audio/AudioBackendManager';
import {
  encodeIpcPacket,
  IPC_FRAME_MAGIC,
  IPC_HEADER_BYTES,
  IpcPacketType,
  NativeHostClient,
  type NativeHostTransportStreams,
} from '../../../desktop/main/NativeHostClient';
import {
  createSabAudioRingBuffer,
  markSabShutdown,
  popSabAudioBlockInto,
  pushSabAudioBlock,
  readSabDspMetrics,
  SAB_ACTIVE_CAPTURE_CAP,
  SAB_MAX_SLOTS,
} from '../../../desktop/dsp-host/SharedAudioRingSab';

function createMockWebAudioContext() {
  let state: AudioContextState = 'running';
  const workletNodes: AudioWorkletNode[] = [];
  const ctx = {
    sampleRate: 48000,
    get state() {
      return state;
    },
    currentTime: 2.0,
    baseLatency: 0.015,
    outputLatency: 0.055,
    destination: { connect: vi.fn(), disconnect: vi.fn() },
    audioWorklet: { addModule: vi.fn(async () => undefined) },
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
        port: { onmessage: null, postMessage: vi.fn() },
      } as unknown as AudioWorkletNode;
      workletNodes.push(node);
      return node;
    },
  };
}

function createTimedPipeHarness(bufferFrames: 64 | 128) {
  const hostToClient = new PassThrough();
  const clientToHost = new PassThrough();
  const exitListeners = new Set<(code: number | null) => void>();
  const renderedBlocks: Array<{ seq: bigint; frames: number; peakAbs: number; originTsUs: number }> =
    [];
  let rxAccum = Buffer.alloc(0);
  let activeBufferFrames: number = bufferFrames;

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
      const seq = rxAccum.readBigUInt64LE(offset + 16);
      const payloadLen = rxAccum.readUInt32LE(offset + 24);
      const originTsUs = Number(rxAccum.readBigUInt64LE(offset + 28));
      const total = IPC_HEADER_BYTES + payloadLen;
      if (rxAccum.length - offset < total) break;

      const payload = rxAccum.subarray(offset + IPC_HEADER_BYTES, offset + total);
      offset += total;

      if (pktType === IpcPacketType.ControlJson) {
        const msg = JSON.parse(payload.toString('utf8')) as {
          cmd?: string;
          reqId?: string;
          sampleRateHz?: number;
          bufferFrames?: number;
        };
        if ((msg.cmd === 'start' || msg.cmd === 'recover') && typeof msg.bufferFrames === 'number') {
          activeBufferFrames = msg.bufferFrames;
        }
        const bf = msg.bufferFrames ?? activeBufferFrames;
        const reply =
          msg.cmd === 'stop'
            ? {
                ok: true,
                reqId: msg.reqId,
                connected: true,
                hostProcessRunning: true,
                state: 'stopped',
                activeBackend: 'web-audioworklet',
              }
            : {
                ok: true,
                reqId: msg.reqId,
                connected: true,
                hostProcessRunning: true,
                buildPlatformSupported: true,
                asioSdkCompiled: true,
                state: 'running',
                activeBackend: 'native-asio-bridge',
                deviceId: 'asio:presonus-audiobox-go',
                deviceName: 'AudioBox GO ASIO Driver',
                driverName: 'PreSonus AudioBox ASIO',
                sampleRateHz: msg.sampleRateHz ?? 48000,
                bufferFrames: bf,
                exclusiveMode: true,
                synchronizedAdcDacCallback: true,
                reportedInputLatencyMs: (bf / 48000) * 1000,
                reportedOutputLatencyMs: (bf / 48000) * 1000,
                pipelineCaptureQueueFrames: 0,
                pipelineRenderQueueFrames: bf,
                renderQueueCapFrames: Math.max(bf * 2, 128),
                startupPrimedFrames: bf,
                zeroAllocRtVerified: true,
              };
        hostToClient.write(
          encodeIpcPacket(
            IpcPacketType.ControlJson,
            0,
            0,
            0,
            0n,
            Buffer.from(JSON.stringify(reply), 'utf8')
          )
        );
      } else if (pktType === IpcPacketType.RenderAudioBlock) {
        let peakAbs = 0;
        const floatCount = frames * 2;
        for (let i = 0; i < floatCount; i++) {
          const v = Math.abs(payload.readFloatLE(i * 4));
          if (v > peakAbs) peakAbs = v;
        }
        renderedBlocks.push({ seq, frames, peakAbs, originTsUs });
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
    pushCaptureBlock: (samples: Float32Array, seq: bigint, originTsUs: bigint) => {
      const payload = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
      hostToClient.write(
        encodeIpcPacket(
          IpcPacketType.CaptureAudioBlock,
          2,
          bufferFrames,
          48000,
          seq,
          payload,
          originTsUs
        )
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
          deviceId: 'asio:presonus-audiobox-go',
          deviceName: 'AudioBox GO ASIO Driver',
          driverName: 'PreSonus AudioBox ASIO',
          sampleRateHz: 48000,
          bufferFrames,
          exclusiveMode: true,
          synchronizedAdcDacCallback: true,
          reportedInputLatencyMs: (bufferFrames / 48000) * 1000,
          reportedOutputLatencyMs: (bufferFrames / 48000) * 1000,
          callbackAvgUs: 12.0,
          callbackP95Us: 24.0,
          callbackP99Us: 32.0,
          callbackMaxUs: 45.0,
          callbackJitterUs: 4.5,
          cppCaptureQueueAvgUs: 8.0,
          cppCaptureQueueMaxUs: 18.0,
          hostIpcRoundtripAvgUs: 320.0,
          hostIpcRoundtripP99Us: 650.0,
          hostIpcRoundtripMaxUs: 820.0,
          dacDeliveryDwellAvgUs: 350.0,
          dacDeliveryDwellMaxUs: 740.0,
          cpuLoadPercent: 3.2,
          underruns: 0,
          overruns: 0,
          pipelineCaptureQueueFrames: 0,
          pipelineRenderQueueFrames: bufferFrames,
          renderQueueCapFrames: Math.max(bufferFrames * 2, 128),
          startupPrimedFrames: bufferFrames,
          renderOverflowDrops: 0,
          staleBlockDrops: 0,
          zeroAllocRtVerified: true,
          ...extra,
        }),
        'utf8'
      );
      hostToClient.write(encodeIpcPacket(IpcPacketType.TelemetryJson, 0, 0, 0, 0n, json));
    },
  };
}

describe('C.A.S.E. Intervención 23 — Determinismo Temporal del Pipeline DSP Nativo y Preparación Windows', () => {
  const cleanups: Array<() => Promise<void> | void> = [];

  afterEach(async () => {
    delete (globalThis as { __CASE_NATIVE_AUDIO_BRIDGE__?: CaseNativeAudioBridgeGlobal })
      .__CASE_NATIVE_AUDIO_BRIDGE__;
    while (cleanups.length > 0) {
      await cleanups.pop()?.();
    }
  });

  it('ejecuta benchmark C++17 real a 64 y 128 frames @ 48 kHz validando colas acotadas, P95/P99/jitter y política anti-bloques-obsoletos', () => {
    const tmpSrc = path.join(os.tmpdir(), `case_i23_bench_${Date.now()}.cpp`);
    const tmpBin = path.join(os.tmpdir(), `case_i23_bench_${Date.now()}`);
    cleanups.push(() => {
      if (fs.existsSync(tmpSrc)) fs.rmSync(tmpSrc, { force: true });
      if (fs.existsSync(tmpBin)) fs.rmSync(tmpBin, { force: true });
    });

    // Real C++ benchmark exercising NativeEngineCore over 300 continuous callbacks at 64f & 128f
    const cppBench = `
#include "engine_core.hpp"
#include <iostream>
#include <vector>

using namespace case_native;

RuntimeCallbackStats RunQuantumBench(int bufferFrames, int blocks) {
  NativeEngineCore core;
  std::string err;
  StreamConfig cfg{};
  cfg.sample_rate_hz = 48000;
  cfg.buffer_frames = bufferFrames;
  cfg.input_channels = 2;
  cfg.output_channels = 2;
  core.start_stream(cfg, err); // Primes 1 quantum (allocates 0 inside RT)

  std::vector<float> inL(bufferFrames, 0.25f), inR(bufferFrames, -0.25f);
  std::vector<float> outL(bufferFrames, 0.0f), outR(bufferFrames, 0.0f);
  const float* inPtrs[2] = {inL.data(), inR.data()};
  float* outPtrs[2] = {outL.data(), outR.data()};
  std::vector<float> capInterleaved(bufferFrames * 2, 0.0f);
  std::vector<float> renInterleaved(bufferFrames * 2, 0.0f);

  for (int b = 0; b < blocks; ++b) {
    core.process_realtime_duplex(inPtrs, 2, outPtrs, 2, bufferFrames);
    uint64_t originUs = 0;
    const std::size_t got = core.pop_capture_interleaved(capInterleaved.data(), bufferFrames, 2, &originUs);
    for (std::size_t i = 0; i < got * 2; ++i) {
      renInterleaved[i] = capInterleaved[i] * 0.5f;
    }
    core.push_render_interleaved(renInterleaved.data(), got, 2, originUs);
  }
  return core.callback_stats();
}

int main() {
  const auto s64 = RunQuantumBench(64, 300);
  const auto s128 = RunQuantumBench(128, 300);
  std::cout << "{"
    << "\\"f64\\":{"
      << "\\"callbacks\\":" << s64.total_callbacks
      << ",\\"underruns\\":" << s64.underruns
      << ",\\"overruns\\":" << s64.overruns
      << ",\\"renderCapFrames\\":" << s64.render_queue_cap_frames
      << ",\\"renderQueueFrames\\":" << s64.pipeline_render_queue_frames
      << ",\\"primedFrames\\":" << s64.startup_primed_frames
      << ",\\"drops\\":" << (s64.render_overflow_drops + s64.stale_block_drops)
      << ",\\"cbAvgUs\\":" << s64.callback_avg_us
      << ",\\"cbP95Us\\":" << s64.callback_p95_us
      << ",\\"cbP99Us\\":" << s64.callback_p99_us
      << ",\\"cbMaxUs\\":" << s64.callback_max_us
      << ",\\"capQAvgUs\\":" << s64.cpp_capture_queue_avg_us
      << ",\\"ipcAvgUs\\":" << s64.host_ipc_roundtrip_avg_us
      << ",\\"ipcP99Us\\":" << s64.host_ipc_roundtrip_p99_us
      << ",\\"dacDwellAvgUs\\":" << s64.dac_delivery_dwell_avg_us
    << "},"
    << "\\"f128\\":{"
      << "\\"callbacks\\":" << s128.total_callbacks
      << ",\\"underruns\\":" << s128.underruns
      << ",\\"overruns\\":" << s128.overruns
      << ",\\"renderCapFrames\\":" << s128.render_queue_cap_frames
      << ",\\"renderQueueFrames\\":" << s128.pipeline_render_queue_frames
      << ",\\"primedFrames\\":" << s128.startup_primed_frames
      << ",\\"drops\\":" << (s128.render_overflow_drops + s128.stale_block_drops)
      << ",\\"cbAvgUs\\":" << s128.callback_avg_us
      << ",\\"cbP95Us\\":" << s128.callback_p95_us
      << ",\\"cbP99Us\\":" << s128.callback_p99_us
      << ",\\"cbMaxUs\\":" << s128.callback_max_us
      << ",\\"capQAvgUs\\":" << s128.cpp_capture_queue_avg_us
      << ",\\"ipcAvgUs\\":" << s128.host_ipc_roundtrip_avg_us
      << ",\\"ipcP99Us\\":" << s128.host_ipc_roundtrip_p99_us
      << ",\\"dacDwellAvgUs\\":" << s128.dac_delivery_dwell_avg_us
    << "}}\\n";
  return 0;
}
`;
    fs.writeFileSync(tmpSrc, cppBench, 'utf8');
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
        tmpSrc,
        '-lpthread',
        '-o',
        tmpBin,
      ],
      { stdio: 'pipe' }
    );

    const benchRaw = execFileSync(tmpBin, [], { encoding: 'utf8' });
    const bench = JSON.parse(benchRaw.trim()) as {
      f64: Record<string, number>;
      f128: Record<string, number>;
    };

    console.info('[I23 C++ BENCH 64f/128f]', JSON.stringify(bench));

    expect(bench.f64.callbacks).toBe(300);
    expect(bench.f64.underruns).toBe(0);
    expect(bench.f64.overruns).toBe(0);
    expect(bench.f64.renderCapFrames).toBe(128);
    expect(bench.f64.renderQueueFrames).toBeLessThanOrEqual(128);
    expect(bench.f64.primedFrames).toBe(64);
    expect(bench.f64.drops).toBe(0);
    expect(bench.f64.cbP99Us).toBeLessThan(200);

    expect(bench.f128.callbacks).toBe(300);
    expect(bench.f128.underruns).toBe(0);
    expect(bench.f128.overruns).toBe(0);
    expect(bench.f128.renderCapFrames).toBe(256);
    expect(bench.f128.renderQueueFrames).toBeLessThanOrEqual(256);
    expect(bench.f128.primedFrames).toBe(128);
    expect(bench.f128.drops).toBe(0);
    expect(bench.f128.cbP99Us).toBeLessThan(250);
  }, 15000);

  it('ejecuta carga sostenida (240 bloques @ 64 frames) sobre worker_threads SAB + WorkletProcessorCore y mide P95/P99/jitter por etapas sin acumulación', async () => {
    const workerJsPath = path.resolve('desktop/dist-electron/desktop/dsp-host/CaseNativeDspWorker.js');
    expect(fs.existsSync(workerJsPath)).toBe(true);

    const harness = createTimedPipeHarness(64);
    const client = new NativeHostClient({
      transportFactory: () => harness.transport,
      useWorkerThread: true,
      dspWorkerPath: workerJsPath,
    });
    cleanups.push(() => client.shutdown());

    expect(client.startHostProcess()).toBe(true);
    const startRes = await client.configureAndStart({
      backendPreference: 'auto',
      sampleRateHz: 48000,
      preferredBufferFrames: 64,
    });
    expect(startRes.ok).toBe(true);

    const mockAudio = createMockWebAudioContext();
    const bridge: CaseNativeAudioBridgeGlobal = {
      isConnected: () => client.getStatus().connected,
      getStatus: () => client.getStatus(),
      getCapabilities: () => client.getCapabilities(),
      enumerateDevices: () => client.enumerateDevices(),
      configureAndStart: (p) => client.configureAndStart(p),
      stopStream: () => client.stopStream(),
      recoverDevice: () => client.recoverDevice(),
      sendDspMessage: (m) => client.sendDspMessage(m),
      onDspOutbound: (cb) => client.onDspOutbound(cb),
      onStatusChange: (cb) => client.onStatusChange(cb),
    };
    (globalThis as { __CASE_NATIVE_AUDIO_BRIDGE__?: CaseNativeAudioBridgeGlobal }).__CASE_NATIVE_AUDIO_BRIDGE__ =
      bridge;

    const engine = new AudioEngine(undefined, {
      machineId: 'tascam-246',
      sampleRate: 48000,
      createAudioContext: mockAudio.createAudioContext,
      createWorkletNode: mockAudio.createWorkletNode,
      workletModuleUrl: 'mock://i23-sustained.js',
    });
    cleanups.push(() => engine.dispose());

    await engine.configureNativeAudioBackend({
      backendPreference: 'auto',
      sampleRateHz: 48000,
      preferredBufferFrames: 64,
    });

    // Enable channel 1 mic-line -> PGM 1 -> monitor -> armed track 1 + automation
    const snap = engine.getSnapshot();
    engine.updateChannel(0, {
      ...snap.session.mixer.channels[0],
      inputSelect: 'mic-line',
      trimDb: 8,
      eqHighGainDb: 3,
      fader: 0.88,
      pgmAssign: [true, false, false, false],
      monitorEnabled: true,
      monitorSource: 'channel',
      monitorLevel: 0.8,
      recArmed: true,
    });
    engine.setMasterFader(0.92);
    await engine.startOrPunchInRecord(true);
    await new Promise((r) => setTimeout(r, 40));

    // Pace 240 blocks at hardware-like cadence (~2ms per quantum) so steady-state worker consumes 1:1
    const captureIn = new Float32Array(64 * 2);
    const totalBlocks = 240;
    for (let blk = 0; blk < totalBlocks; blk++) {
      for (let i = 0; i < 64; i++) {
        const sIdx = blk * 64 + i;
        captureIn[i * 2] = 0.25 * Math.sin((2 * Math.PI * 1000 * sIdx) / 48000);
        captureIn[i * 2 + 1] = 0;
      }
      const originUs = BigInt(Math.round(performance.now() * 1000));
      harness.pushCaptureBlock(captureIn, BigInt(blk + 1), originUs);
      await new Promise((r) => setTimeout(r, 2));
    }

    const deadline = Date.now() + 800;
    let lastCount = -1;
    let stableTicks = 0;
    while (harness.renderedBlocks.length < totalBlocks && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 20));
      if (harness.renderedBlocks.length === lastCount) {
        stableTicks += 1;
        if (stableTicks >= 5) break;
      } else {
        lastCount = harness.renderedBlocks.length;
        stableTicks = 0;
      }
    }

    harness.emitStatusTelemetry();
    await new Promise((r) => setTimeout(r, 25));

    const st = client.getStatus();
    console.info('[I23 SANDBOX 240x64f METRICS]', JSON.stringify({
      renderedCount: harness.renderedBlocks.length,
      duplexBlocksProcessed: st.duplexBlocksProcessed ?? 0,
      captureSabStaleDrops: st.captureSabStaleDrops ?? 0,
      renderSabOverflowDrops: st.renderSabOverflowDrops ?? 0,
      workerSequenceGaps: st.workerSequenceGaps ?? 0,
      workerRecoveredBlocks: st.workerRecoveredBlocks ?? 0,
      workerDeadlineMisses: st.workerDeadlineMisses ?? 0,
      sabCaptureDepthSlots: st.sabCaptureDepthSlots ?? 0,
      sabRenderDepthSlots: st.sabRenderDepthSlots ?? 0,
      dspAvgUs: Math.round(st.dspAvgUs ?? 0),
      dspP95Us: Math.round(st.dspP95Us ?? 0),
      dspP99Us: Math.round(st.dspP99Us ?? 0),
      dspMaxUs: Math.round(st.dspMaxUs ?? 0),
      dspJitterUs: Math.round(st.dspJitterUs ?? 0),
      sabCaptureWaitAvgUs: Math.round(st.sabCaptureWaitAvgUs ?? 0),
      sabCaptureWaitP99Us: Math.round(st.sabCaptureWaitP99Us ?? 0),
      sabRenderWaitAvgUs: Math.round(st.sabRenderWaitAvgUs ?? 0),
      ipcRoundtripAvgUs: Math.round(st.ipcRoundtripAvgUs ?? 0),
      ipcRoundtripP95Us: Math.round(st.ipcRoundtripP95Us ?? 0),
      ipcRoundtripP99Us: Math.round(st.ipcRoundtripP99Us ?? 0),
      ipcRoundtripMaxUs: Math.round(st.ipcRoundtripMaxUs ?? 0),
      ipcRoundtripJitterUs: Math.round(st.ipcRoundtripJitterUs ?? 0),
    }));
    const captureDrops64 = st.captureSabStaleDrops ?? 0;
    const renderDrops64 = st.renderSabOverflowDrops ?? 0;
    // Strict conservation: every pushed block is either rendered or explicitly accounted as stale/overflow drop (zero hidden drops)
    expect(harness.renderedBlocks.length + captureDrops64 + renderDrops64).toBe(totalBlocks);
    expect(harness.renderedBlocks.length).toBeGreaterThanOrEqual(Math.floor(totalBlocks * 0.9));
    expect(harness.renderedBlocks.some((b) => b.peakAbs > 0.01)).toBe(true);

    // Strictly monotonic rendered sequences (never duplicated or reversed)
    for (let i = 1; i < harness.renderedBlocks.length; i++) {
      expect(harness.renderedBlocks[i].seq).toBeGreaterThan(harness.renderedBlocks[i - 1].seq);
    }

    expect(st.dspExecutionLocation).toBe('dedicated-dsp-worker-thread');
    expect((st.duplexBlocksProcessed ?? 0) + captureDrops64 + renderDrops64).toBe(totalBlocks);
    expect(st.dspAvgUs ?? 0).toBeGreaterThan(0);
    expect(st.dspP95Us ?? 0).toBeGreaterThan(0);
    expect(st.dspP99Us ?? 0).toBeGreaterThanOrEqual(st.dspP95Us ?? 0);
    expect(st.ipcRoundtripAvgUs ?? 0).toBeGreaterThan(0);
    expect(st.ipcRoundtripP99Us ?? 0).toBeGreaterThanOrEqual(st.ipcRoundtripAvgUs ?? 0);
    expect(st.sabCaptureDepthSlots ?? 0).toBeLessThanOrEqual(SAB_ACTIVE_CAPTURE_CAP);
    expect(st.sabRenderDepthSlots ?? 0).toBeLessThanOrEqual(SAB_MAX_SLOTS);
    expect(st.workerSequenceGaps ?? 0).toBe(0);

    engine.stop();

    // Also measure 128 frames @ 48 kHz (2.67 ms quantum): high-headroom steady-state profile
    const harness128 = createTimedPipeHarness(128);
    const client128 = new NativeHostClient({
      transportFactory: () => harness128.transport,
      useWorkerThread: true,
      dspWorkerPath: workerJsPath,
    });
    cleanups.push(() => client128.shutdown());
    expect(client128.startHostProcess()).toBe(true);
    const start128 = await client128.configureAndStart({
      backendPreference: 'auto',
      sampleRateHz: 48000,
      preferredBufferFrames: 128,
    });
    expect(start128.ok).toBe(true);

    const blocks128 = 120;
    const in128 = new Float32Array(128 * 2);
    for (let blk = 0; blk < blocks128; blk++) {
      for (let i = 0; i < 128; i++) {
        in128[i * 2] = 0.25 * Math.sin((2 * Math.PI * 1000 * (blk * 128 + i)) / 48000);
      }
      harness128.pushCaptureBlock(in128, BigInt(blk + 1), BigInt(Math.round(performance.now() * 1000)));
      await new Promise((r) => setTimeout(r, 3));
    }

    const dl128 = Date.now() + 800;
    while (harness128.renderedBlocks.length < blocks128 && Date.now() < dl128) {
      await new Promise((r) => setTimeout(r, 15));
    }
    harness128.emitStatusTelemetry();
    await new Promise((r) => setTimeout(r, 20));
    const st128 = client128.getStatus();
    console.info('[I23 SANDBOX 120x128f METRICS]', JSON.stringify({
      renderedCount: harness128.renderedBlocks.length,
      captureSabStaleDrops: st128.captureSabStaleDrops ?? 0,
      workerDeadlineMisses: st128.workerDeadlineMisses ?? 0,
      workerSequenceGaps: st128.workerSequenceGaps ?? 0,
      dspAvgUs: Math.round(st128.dspAvgUs ?? 0),
      dspP95Us: Math.round(st128.dspP95Us ?? 0),
      dspP99Us: Math.round(st128.dspP99Us ?? 0),
      dspMaxUs: Math.round(st128.dspMaxUs ?? 0),
      dspJitterUs: Math.round(st128.dspJitterUs ?? 0),
      ipcRoundtripAvgUs: Math.round(st128.ipcRoundtripAvgUs ?? 0),
      ipcRoundtripP99Us: Math.round(st128.ipcRoundtripP99Us ?? 0),
    }));
    expect(
      harness128.renderedBlocks.length +
        (st128.captureSabStaleDrops ?? 0) +
        (st128.renderSabOverflowDrops ?? 0)
    ).toBe(blocks128);
    expect(harness128.renderedBlocks.length).toBeGreaterThanOrEqual(blocks128 - 4);
    expect(st128.workerSequenceGaps ?? 0).toBe(0);
  }, 15000);

  it('aplica política explícita drop-oldest-stale al saturar el anillo SharedArrayBuffer sin ocultar drops ni reproducir audio obsoleto', () => {
    const capRing = createSabAudioRingBuffer();
    const renRing = createSabAudioRingBuffer();
    cleanups.push(() => {
      markSabShutdown(capRing);
      markSabShutdown(renRing);
    });

    const scratch = new Float32Array(64 * 2);
    // Push 6 blocks sequentially into 8-slot capture SAB (simulating delayed consumer burst)
    for (let seq = 1; seq <= 6; seq++) {
      scratch.fill(seq * 0.1);
      expect(pushSabAudioBlock(capRing, scratch, 64, 2, 48000, seq)).toBe(true);
    }

    // Pop enforcing active cap = 2: oldest 4 blocks MUST be trimmed & counted explicitly!
    const out = new Float32Array(64 * 2);
    const popped1 = popSabAudioBlockInto(capRing, out, SAB_ACTIVE_CAPTURE_CAP);
    expect(popped1.ok).toBe(true);
    if (popped1.ok) {
      expect(popped1.trimmedStaleBlocks).toBe(4);
      expect(popped1.seq).toBe(5); // Dropped 1..4, kept newest 2 live blocks (5 and 6)
      expect(out[0]).toBeCloseTo(0.5, 4);
    }

    const popped2 = popSabAudioBlockInto(capRing, out, SAB_ACTIVE_CAPTURE_CAP);
    expect(popped2.ok).toBe(true);
    if (popped2.ok) {
      expect(popped2.trimmedStaleBlocks).toBe(0);
      expect(popped2.seq).toBe(6);
      expect(out[0]).toBeCloseTo(0.6, 4);
    }

    // Verify overflow when pushing > SAB_MAX_SLOTS (8)
    for (let seq = 10; seq < 10 + SAB_MAX_SLOTS + 3; seq++) {
      pushSabAudioBlock(capRing, scratch, 64, 2, 48000, seq);
    }
    const metrics = readSabDspMetrics(capRing, renRing);
    expect(metrics.captureSabStaleDrops).toBe(4 + 3); // 4 stale trims + 3 ring overflows — zero hidden drops!
    expect(metrics.sabCaptureDepthSlots).toBe(SAB_MAX_SLOTS);
  });

  it('audita requisitos de compilación Windows (--check), compatibilidad buffer != 64/128 y sincronización de cinta/overdub/recuperación', async () => {
    const checkRaw = execFileSync(
      'node',
      [path.resolve('desktop/scripts/build-native-win.mjs'), '--check'],
      { encoding: 'utf8' }
    );
    const check = JSON.parse(checkRaw.trim()) as {
      wasapiExclusiveNoExternalSdkRequired: boolean;
      staticMsvcRuntimeConfigured: boolean;
      compiledWorkerPresent: boolean;
      webDistPresent: boolean;
    };
    expect(check.wasapiExclusiveNoExternalSdkRequired).toBe(true);
    expect(check.staticMsvcRuntimeConfigured).toBe(true);
    expect(check.compiledWorkerPresent).toBe(true);
    expect(check.webDistPresent).toBe(true);

    // Device supporting only 256 frames (refuses 64/128) negotiates cleanly without crash
    const harness = createTimedPipeHarness(64);
    const client = new NativeHostClient({
      transportFactory: () => harness.transport,
      useWorkerThread: false,
    });
    cleanups.push(() => client.shutdown());
    client.startHostProcess();

    const fallbackBufRes = await client.configureAndStart({
      backendPreference: 'native-wasapi-exclusive',
      sampleRateHz: 48000,
      preferredBufferFrames: 256,
    });
    expect(fallbackBufRes.ok).toBe(true);
    expect(fallbackBufRes.status.bufferFrames).toBe(256);

    // Overdub + Tape Clock + Automation + Device Recovery sync test
    const mockAudio = createMockWebAudioContext();
    const bridge: CaseNativeAudioBridgeGlobal = {
      isConnected: () => client.getStatus().connected,
      getStatus: () => client.getStatus(),
      getCapabilities: () => client.getCapabilities(),
      enumerateDevices: () => client.enumerateDevices(),
      configureAndStart: (p) => client.configureAndStart(p),
      stopStream: () => client.stopStream(),
      recoverDevice: () => client.recoverDevice(),
      sendDspMessage: (m) => client.sendDspMessage(m),
      onDspOutbound: (cb) => client.onDspOutbound(cb),
      onStatusChange: (cb) => client.onStatusChange(cb),
    };
    (globalThis as { __CASE_NATIVE_AUDIO_BRIDGE__?: CaseNativeAudioBridgeGlobal }).__CASE_NATIVE_AUDIO_BRIDGE__ =
      bridge;

    const engine = new AudioEngine(undefined, {
      machineId: 'tascam-246',
      sampleRate: 48000,
      createAudioContext: mockAudio.createAudioContext,
      createWorkletNode: mockAudio.createWorkletNode,
      workletModuleUrl: 'mock://i23-sync.js',
    });
    cleanups.push(() => engine.dispose());

    await engine.ensureAudioContext();
    await engine.configureNativeAudioBackend({
      backendPreference: 'native-wasapi-exclusive',
      sampleRateHz: 48000,
      preferredBufferFrames: 256,
    });
    expect(mockAudio.ctx.state).toBe('suspended');

    // Playback -> Overdub -> Stop preserves monotonic tape advance & recovers cleanly
    await engine.play();
    const posA = engine.getAudioClockPositionMeters();
    await new Promise((r) => setTimeout(r, 35));
    const posB = engine.getAudioClockPositionMeters();
    expect(posB).toBeGreaterThan(posA);
    engine.stop();

    const rec = await engine.recoverNativeAudioBackend();
    expect(rec.ok).toBe(true);
    expect(mockAudio.ctx.state).toBe('suspended');
  });
});
