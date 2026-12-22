import { afterEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  AudioEngine,
  type ConnectionDiagnosticsSnapshot,
} from '../../engine/AudioEngine';
import {
  inspectAudioBackendArchitecture,
  PLATFORM_BACKEND_ROADMAP,
  type CaseNativeAudioBridgeGlobal,
  type NativeAudioDeviceDescriptor,
  type NativeAudioEngineStatus,
  type NativeBackendSelectionMode,
  type NativeLoopbackProbeRequest,
  type NativeLoopbackProbeResponse,
} from '../../audio/AudioBackendManager';
import { PhysicalLoopbackLatencyTester } from '../../audio/PhysicalLoopbackLatencyTester';
import type { WorkletInboundMessage, WorkletOutboundMessage } from '../../engine/WorkletProcessorCore';
import { NativeHostClient } from '../../../desktop/main/NativeHostClient';
import { CaseNativeDspSession } from '../../../desktop/dsp-host/CaseNativeDspSession';

function createMockWebAudioContext(): {
  ctx: AudioContext;
  workletNodes: AudioWorkletNode[];
  createAudioContext: (opts?: AudioContextOptions) => AudioContext;
  createWorkletNode: (
    ctx: AudioContext,
    name: string,
    opts?: AudioWorkletNodeOptions
  ) => AudioWorkletNode;
} {
  const workletNodes: AudioWorkletNode[] = [];
  const ctx = {
    sampleRate: 48000,
    state: 'running' as AudioContextState,
    currentTime: 0.1,
    baseLatency: 0.01,
    outputLatency: 0.04,
    destination: { connect: vi.fn(), disconnect: vi.fn() },
    audioWorklet: {
      addModule: vi.fn(async () => undefined),
    },
    resume: vi.fn(async () => undefined),
    close: vi.fn(async () => undefined),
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

function createInMemoryDesktopBridgeHarness(opts?: {
  asioAvailable?: boolean;
  simulatedLoopbackDelaySamples?: number;
}) {
  const asioAvailable = opts?.asioAvailable ?? true;
  const delaySamples = opts?.simulatedLoopbackDelaySamples ?? 192; // 4.00 ms @ 48 kHz
  const dspSession = new CaseNativeDspSession({
    sampleRateHz: 48000,
    projectSampleRateHz: 48000,
  });

  const asioDevices: NativeAudioDeviceDescriptor[] = [
    {
      id: 'asio:focusrite-usb',
      name: 'Focusrite USB ASIO',
      backend: 'native-asio-bridge',
      driverName: 'Focusrite USB ASIO',
      manufacturerHint: 'Focusrite',
      maxInputChannels: 4,
      maxOutputChannels: 4,
      supportedSampleRatesHz: [44100, 48000, 88200, 96000],
      supportedBufferFrames: [64, 128, 256],
      isDefault: false,
      isExclusiveCapable: true,
      available: true,
      unavailableReason: null,
    },
    {
      id: 'asio:presonus-audiobox',
      name: 'AudioBox ASIO Driver',
      backend: 'native-asio-bridge',
      driverName: 'PreSonus AudioBox ASIO',
      manufacturerHint: 'PreSonus',
      maxInputChannels: 2,
      maxOutputChannels: 2,
      supportedSampleRatesHz: [44100, 48000, 96000],
      supportedBufferFrames: [64, 128, 256],
      isDefault: true,
      isExclusiveCapable: true,
      available: true,
      unavailableReason: null,
    },
  ];

  const wasapiDevices: NativeAudioDeviceDescriptor[] = [
    {
      id: 'wasapi-excl:motu-m2',
      name: 'MOTU M2 (In/Out 1-2)',
      backend: 'native-wasapi-exclusive',
      driverName: 'WASAPI Exclusive (Event-Driven)',
      manufacturerHint: 'MOTU',
      maxInputChannels: 2,
      maxOutputChannels: 2,
      supportedSampleRatesHz: [44100, 48000],
      supportedBufferFrames: [64, 128, 256],
      isDefault: !asioAvailable,
      isExclusiveCapable: true,
      available: true,
      unavailableReason: null,
    },
    {
      id: 'wasapi-shared:realtek',
      name: 'Altavoces / Línea (Genérico SO)',
      backend: 'native-wasapi-shared',
      driverName: 'WASAPI Shared',
      manufacturerHint: 'Generic',
      maxInputChannels: 2,
      maxOutputChannels: 2,
      supportedSampleRatesHz: [48000],
      supportedBufferFrames: [128, 256],
      isDefault: false,
      isExclusiveCapable: false,
      available: true,
      unavailableReason: null,
    },
  ];

  const multiVendorDevices: NativeAudioDeviceDescriptor[] = [
    ...(asioAvailable ? asioDevices : []),
    ...wasapiDevices,
  ];

  const outboundListeners = new Set<(msg: WorkletOutboundMessage) => void>();
  const statusListeners = new Set<(status: NativeAudioEngineStatus) => void>();

  dspSession.setOutboundListener((msg) => {
    for (const cb of outboundListeners) cb(msg);
  });

  let status: NativeAudioEngineStatus = {
    connected: true,
    hostProcessRunning: true,
    platform: 'windows',
    buildPlatformSupported: true,
    asioSdkCompiled: asioAvailable,
    state: 'stopped',
    selectionMode: 'auto',
    activeBackend: 'web-audioworklet',
    deviceId: null,
    deviceName: null,
    driverName: null,
    sampleRateHz: 48000,
    bufferFrames: 64,
    exclusiveMode: false,
    synchronizedAdcDacCallback: false,
    reportedInputLatencyMs: null,
    reportedOutputLatencyMs: null,
    callbackAvgUs: 0,
    callbackMaxUs: 0,
    cpuLoadPercent: 0,
    underruns: 0,
    overruns: 0,
    xrunRecoveryCount: 0,
    deviceDisconnectCount: 0,
    dspSynced: false,
    lastError: null,
  };

  const emitStatus = (patch: Partial<NativeAudioEngineStatus>) => {
    status = { ...status, ...patch };
    for (const cb of statusListeners) cb({ ...status });
  };

  const bridge: CaseNativeAudioBridgeGlobal = {
    isConnected: () => status.connected,
    getStatus: () => ({ ...status }),
    getCapabilities: () => {
      if (
        !status.connected ||
        status.activeBackend === 'web-audioworklet' ||
        status.activeBackend === 'web-scriptprocessor-fallback'
      ) {
        return null;
      }
      return {
        backend: status.activeBackend,
        driverName: status.driverName ?? 'Native Driver',
        deviceName: status.deviceName ?? 'Audio Device',
        deviceId: status.deviceId ?? undefined,
        sampleRateHz: status.sampleRateHz,
        bufferFrames: status.bufferFrames,
        exclusiveMode: status.exclusiveMode,
        synchronizedAdcDacCallback: status.synchronizedAdcDacCallback,
        reportedInputLatencyMs: status.reportedInputLatencyMs,
        reportedOutputLatencyMs: status.reportedOutputLatencyMs,
      };
    },
    enumerateDevices: async (preferredBackend?: NativeBackendSelectionMode) => {
      if (!preferredBackend || preferredBackend === 'auto' || preferredBackend === 'web-audioworklet') {
        return multiVendorDevices;
      }
      return multiVendorDevices.filter((d) => d.backend === preferredBackend);
    },
    configureAndStart: async (params) => {
      const pref = params.backendPreference ?? 'auto';
      let chosen: NativeAudioDeviceDescriptor | undefined;
      if (params.deviceId) {
        chosen = multiVendorDevices.find((d) => d.id === params.deviceId && d.available);
      }
      if (!chosen) {
        if (pref === 'auto') {
          chosen =
            multiVendorDevices.find((d) => d.backend === 'native-asio-bridge' && d.available) ??
            multiVendorDevices.find((d) => d.backend === 'native-wasapi-exclusive' && d.available) ??
            multiVendorDevices.find((d) => d.backend === 'native-wasapi-shared' && d.available);
        } else {
          chosen = multiVendorDevices.find((d) => d.backend === pref && d.available);
        }
      }
      if (!chosen) {
        const error = `No hay dispositivo disponible para ${pref}.`;
        emitStatus({ state: 'error', lastError: error });
        return { ok: false, status: { ...status }, error };
      }

      dspSession.reconfigureSampleRate(params.sampleRateHz, params.sampleRateHz);
      emitStatus({
        state: 'running',
        selectionMode: pref,
        activeBackend: chosen.backend,
        deviceId: chosen.id,
        deviceName: chosen.name,
        driverName: chosen.driverName,
        sampleRateHz: params.sampleRateHz,
        bufferFrames: params.preferredBufferFrames,
        exclusiveMode: chosen.isExclusiveCapable,
        synchronizedAdcDacCallback: true,
        reportedInputLatencyMs: (params.preferredBufferFrames / params.sampleRateHz) * 1000,
        reportedOutputLatencyMs: (params.preferredBufferFrames / params.sampleRateHz) * 1000,
        callbackAvgUs: 145,
        callbackMaxUs: 290,
        cpuLoadPercent: 10.9,
        lastError: null,
      });
      return { ok: true, status: { ...status } };
    },
    stopStream: async () => {
      emitStatus({
        state: 'stopped',
        activeBackend: 'web-audioworklet',
        exclusiveMode: false,
        synchronizedAdcDacCallback: false,
      });
      return { ...status };
    },
    recoverDevice: async () => {
      emitStatus({
        state: 'running',
        lastError: null,
        xrunRecoveryCount: status.xrunRecoveryCount + 1,
      });
      return { ok: true, status: { ...status } };
    },
    sendDspMessage: (msg: WorkletInboundMessage) => {
      dspSession.handleInboundMessage(msg);
      status = { ...status, dspSynced: true };
    },
    onDspOutbound: (listener) => {
      outboundListeners.add(listener);
      return () => outboundListeners.delete(listener);
    },
    onStatusChange: (listener) => {
      statusListeners.add(listener);
      return () => statusListeners.delete(listener);
    },
    runNativeLoopbackProbe: async (
      req: NativeLoopbackProbeRequest
    ): Promise<NativeLoopbackProbeResponse> => {
      const cap = new Float32Array(req.totalCaptureSamples);
      const startAt = req.preSilenceSamples + delaySamples;
      for (let i = 0; i < req.probeSignal.length; i++) {
        if (startAt + i < cap.length) {
          cap[startAt + i] = req.probeSignal[i] * 0.88;
        }
      }
      return {
        ok: true,
        captured: cap,
        sampleRateHz: status.sampleRateHz,
        bufferFrames: status.bufferFrames,
        backend: status.activeBackend,
        driverName: status.driverName ?? 'ASIO',
        deviceName: status.deviceName ?? 'Audio Interface',
        emitStartSampleIndex: req.preSilenceSamples,
        underrunsDuringProbe: 0,
        overrunsDuringProbe: 0,
      };
    },
  };

  return {
    bridge,
    dspSession,
    simulateDisconnect: () => {
      emitStatus({
        state: 'disconnected',
        deviceDisconnectCount: status.deviceDisconnectCount + 1,
        lastError: 'Dispositivo USB desconectado (AUDCLNT_E_DEVICE_INVALIDATED).',
      });
    },
  };
}

describe('C.A.S.E. Intervención 21 — Motor Nativo Desktop + Separación Web/Desktop', () => {
  const engines: AudioEngine[] = [];
  const tempBinaries: string[] = [];

  afterEach(async () => {
    delete (globalThis as { __CASE_NATIVE_AUDIO_BRIDGE__?: CaseNativeAudioBridgeGlobal })
      .__CASE_NATIVE_AUDIO_BRIDGE__;
    while (engines.length > 0) {
      engines.pop()?.dispose();
    }
    while (tempBinaries.length > 0) {
      const bin = tempBinaries.pop();
      if (bin && fs.existsSync(bin)) {
        fs.rmSync(bin, { force: true });
      }
    }
  });

  it('compila el host C++17 real, aprueba --self-test y completa handshake IPC binario con NativeHostClient', async () => {
    const tmpBin = path.join(
      os.tmpdir(),
      `case_native_host_test_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
    );
    tempBinaries.push(tmpBin);

    execFileSync(
      'g++',
      [
        '-std=c++17',
        '-O2',
        '-Wall',
        '-Wextra',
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

    const selfTestOut = execFileSync(tmpBin, ['--self-test'], { encoding: 'utf8' });
    expect(selfTestOut.trim()).toBe('SELF_TEST_OK');

    const client = new NativeHostClient({ executablePath: tmpBin, useWorkerThread: false });
    expect(client.startHostProcess()).toBe(true);

    const devices = await client.enumerateDevices('auto');
    expect(Array.isArray(devices)).toBe(true);

    const startRes = await client.configureAndStart({
      backendPreference: 'auto',
      sampleRateHz: 48000,
      preferredBufferFrames: 64,
    });
    // On Linux sandbox build, Windows ASIO/WASAPI host honestly refuses opening Windows drivers
    expect(startRes.ok).toBe(false);
    expect(startRes.status.buildPlatformSupported).toBe(false);
    expect(startRes.error).toContain('Windows');

    await client.shutdown();
  }, 15000);

  it('mantiene la versión Web 100% libre de dependencias Electron/nativas y plataforma macOS/Linux honesta', () => {
    const rootPkg = JSON.parse(
      fs.readFileSync(path.resolve('package.json'), 'utf8')
    ) as {
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
    };
    const allRootPkgs = [
      ...Object.keys(rootPkg.dependencies ?? {}),
      ...Object.keys(rootPkg.devDependencies ?? {}),
    ];
    expect(allRootPkgs.some((p) => /electron|asio|wasapi|ffi|napi/i.test(p))).toBe(false);

    const webArch = inspectAudioBackendArchitecture({
      runtimeBackend: 'audioworklet',
      sampleRateHz: 48000,
      performanceProfile: 'low-latency',
      requestedLatencyHint: 'interactive',
      appliedLatencyHint: 'interactive',
      captureConstraints: null,
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
      platformStr: 'Win32',
    });
    expect(webArch.distributionMode).toBe('web-browser');
    expect(webArch.activeBackend).toBe('web-audioworklet');
    expect(webArch.nativeBridgeDetected).toBe(false);

    const winPlat = PLATFORM_BACKEND_ROADMAP.find((p) => p.platform === 'windows');
    const macPlat = PLATFORM_BACKEND_ROADMAP.find((p) => p.platform === 'macos');
    const linPlat = PLATFORM_BACKEND_ROADMAP.find((p) => p.platform === 'linux');
    expect(winPlat?.backends.map((b) => b.backend)).toEqual([
      'native-asio-bridge',
      'native-wasapi-exclusive',
      'native-wasapi-shared',
      'web-audioworklet',
    ]);
    expect(macPlat?.backends[0].implemented).toBe(false);
    expect(linPlat?.backends[0].implemented).toBe(false);
  });

  it('ejecuta el DSP existente de C.A.S.E. (PRE/EQ/routing/cinta/mixdown/telemetría) a través del puente nativo sin duplicar modelos', async () => {
    const mockAudio = createMockWebAudioContext();
    const harness = createInMemoryDesktopBridgeHarness({ asioAvailable: true });
    (globalThis as { __CASE_NATIVE_AUDIO_BRIDGE__?: CaseNativeAudioBridgeGlobal }).__CASE_NATIVE_AUDIO_BRIDGE__ =
      harness.bridge;

    const engine = new AudioEngine(undefined, {
      machineId: 'tascam-246',
      sampleRate: 48000,
      createAudioContext: mockAudio.createAudioContext,
      createWorkletNode: mockAudio.createWorkletNode,
      workletModuleUrl: 'mock://worklet-i21.js',
    });
    engines.push(engine);

    await engine.ensureAudioContext();
    expect(mockAudio.workletNodes.length).toBe(1);
    expect(mockAudio.workletNodes[0].connect).toHaveBeenCalledTimes(1);

    // Enumerate manufacturer-agnostic devices (Focusrite, PreSonus, MOTU, Generic)
    const allDevices = await engine.getNativeAudioDevices('auto');
    expect(allDevices.some((d) => d.manufacturerHint === 'Focusrite')).toBe(true);
    expect(allDevices.some((d) => d.manufacturerHint === 'MOTU')).toBe(true);
    expect(allDevices.some((d) => d.manufacturerHint === 'PreSonus')).toBe(true);

    // Engage native backend -> ASIO selected automatically (Priority 1) & Web destination muted
    const startRes = await engine.configureNativeAudioBackend({
      backendPreference: 'auto',
      sampleRateHz: 48000,
      preferredBufferFrames: 64,
    });
    expect(startRes.ok).toBe(true);
    expect(startRes.status.activeBackend).toBe('native-asio-bridge');
    expect(startRes.status.bufferFrames).toBe(64);
    expect(engine.isNativeAudioEngaged()).toBe(true);
    expect(mockAudio.workletNodes[0].disconnect).toHaveBeenCalled();

    // Configure CH 1 -> mic-line -> arm Track 1 -> enable live monitoring & master fader
    const snapshot0 = engine.getSnapshot();
    const ch0 = snapshot0.session.mixer.channels[0];
    engine.updateChannel(0, {
      ...ch0,
      inputSelect: 'mic-line',
      trimDb: 8,
      eqHighGainDb: 3.0,
      fader: 0.85,
      pgmAssign: [true, false, false, false],
      monitorEnabled: true,
      monitorSource: 'channel',
      monitorLevel: 0.8,
      recArmed: true,
    });
    engine.setMasterFader(0.9);
    const recStart = await engine.startOrPunchInRecord(true);
    expect(recStart.ok).toBe(true);

    // Feed real 48 kHz 1 kHz sine capture buffer (16 blocks of 64 samples) through CaseNativeDspSession
    const blockFrames = 64;
    const stereoIn = new Float32Array(blockFrames * 2);
    let maxOutAbs = 0;
    for (let blk = 0; blk < 24; blk++) {
      for (let i = 0; i < blockFrames; i++) {
        const sampleIndex = blk * blockFrames + i;
        const s = 0.28 * Math.sin((2 * Math.PI * 1000 * sampleIndex) / 48000);
        stereoIn[i * 2] = s;
        stereoIn[i * 2 + 1] = 0;
      }
      const stereoOut = harness.dspSession.processInterleavedBlock(stereoIn, blockFrames, 2);
      for (let j = 0; j < stereoOut.length; j++) {
        const a = Math.abs(stereoOut[j]);
        if (a > maxOutAbs) maxOutAbs = a;
      }
    }

    // Prove genuine C.A.S.E. DSP output (preamp + EQ + routing + tape) and telemetry update
    expect(maxOutAbs).toBeGreaterThan(0.01);
    await engine.syncWorkletTapeToMain(true, 300);
    engine.stop();

    const diag: ConnectionDiagnosticsSnapshot = engine.getConnectionDiagnostics();
    expect(diag.audioEngine.status).toBe('green');
    expect(diag.audioEngine.backendArchitecture?.distributionMode).toBe('desktop-native-host');
    expect(diag.audioEngine.backendArchitecture?.activeBackend).toBe('native-asio-bridge');
    expect(diag.audioEngine.backendArchitecture?.canControlHardwareBufferSize).toBe(true);
    expect(diag.audioEngine.backendArchitecture?.canBypassOsSharedMixer).toBe(true);

    // Switch backend to WASAPI Exclusive (Focusrite / MOTU) and preserve tape & session cleanly
    const wasapiRes = await engine.configureNativeAudioBackend({
      backendPreference: 'native-wasapi-exclusive',
      sampleRateHz: 48000,
      preferredBufferFrames: 64,
    });
    expect(wasapiRes.ok).toBe(true);
    expect(wasapiRes.status.activeBackend).toBe('native-wasapi-exclusive');
    expect(engine.getSnapshot().session.mixer.channels[0].inputSelect).toBe('mic-line');

    // Simulate USB disconnect -> engine surfaces error -> recover resumes running cleanly
    harness.simulateDisconnect();
    expect(engine.getConnectionDiagnostics().lastError).toContain('desconectado');
    const recRes = await engine.recoverNativeAudioBackend();
    expect(recRes.ok).toBe(true);
    expect(engine.isNativeAudioEngaged()).toBe(true);

    // Stop native backend -> returns cleanly to Web Audio AudioWorklet reconnection
    await engine.stopNativeAudioBackend();
    expect(engine.isNativeAudioEngaged()).toBe(false);
    expect(mockAudio.workletNodes[0].connect).toHaveBeenCalledTimes(2);
  });

  it('selecciona WASAPI Exclusive automáticamente como Prioridad 2 cuando no hay driver ASIO disponible', async () => {
    const mockAudio = createMockWebAudioContext();
    const harness = createInMemoryDesktopBridgeHarness({ asioAvailable: false });
    (globalThis as { __CASE_NATIVE_AUDIO_BRIDGE__?: CaseNativeAudioBridgeGlobal }).__CASE_NATIVE_AUDIO_BRIDGE__ =
      harness.bridge;

    const engine = new AudioEngine(undefined, {
      machineId: 'tascam-246',
      sampleRate: 48000,
      createAudioContext: mockAudio.createAudioContext,
      createWorkletNode: mockAudio.createWorkletNode,
      workletModuleUrl: 'mock://worklet-i21-noasio.js',
    });
    engines.push(engine);

    const startRes = await engine.configureNativeAudioBackend({
      backendPreference: 'auto',
      sampleRateHz: 48000,
      preferredBufferFrames: 64,
    });
    expect(startRes.ok).toBe(true);
    expect(startRes.status.activeBackend).toBe('native-wasapi-exclusive');
    expect(startRes.status.deviceName).toContain('MOTU M2');
  });

  it('ejecuta la medición física RTL sobre el puente nativo y calcula correlación exacta sin usar baseLatency/outputLatency', async () => {
    const mockAudio = createMockWebAudioContext();
    // 192 samples = 4.00 ms physical RTL at 48 kHz
    const harness = createInMemoryDesktopBridgeHarness({
      asioAvailable: true,
      simulatedLoopbackDelaySamples: 192,
    });
    (globalThis as { __CASE_NATIVE_AUDIO_BRIDGE__?: CaseNativeAudioBridgeGlobal }).__CASE_NATIVE_AUDIO_BRIDGE__ =
      harness.bridge;

    const engine = new AudioEngine(undefined, {
      machineId: 'tascam-246',
      sampleRate: 48000,
      createAudioContext: mockAudio.createAudioContext,
      createWorkletNode: mockAudio.createWorkletNode,
      workletModuleUrl: 'mock://worklet-i21-probe.js',
    });
    engines.push(engine);

    await engine.configureNativeAudioBackend({
      backendPreference: 'native-asio-bridge',
      sampleRateHz: 48000,
      preferredBufferFrames: 64,
    });

    const tester = new PhysicalLoopbackLatencyTester();
    const report = await tester.measure({
      audioContext: mockAudio.ctx,
      trialCount: 3,
      stabilizationWindowMs: 50,
      interTrialPauseMs: 40,
      nativeBridge: harness.bridge,
    });

    expect(report.status).toBe('MEDICIÓN COMPLETADA');
    expect(report.workletQuantumFrames).toBe(64);
    expect(report.measurement?.valid).toBe(true);
    expect(report.measurement?.averageRoundTripMs).toBeCloseTo(4.0, 1);
    expect(report.measurement?.maxRoundTripMs).toBeLessThanOrEqual(5.0);
    // Note: mock WebAudio ctx had outputLatency=40ms+baseLatency=10ms (50ms), proving tester did NOT substitute API estimates
    expect(report.measurement?.averageRoundTripMs).toBeLessThan(10.0);
  });
});
