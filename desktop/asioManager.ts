import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import {
  ASIO_MAX_INPUT_CHANNELS,
  ASIO_RING_CAPACITY_FRAMES,
  ASIO_STEREO_OUTPUT_CHANNELS,
  SAB_CTRL,
  type AsioWorkerCommand,
  type AsioWorkerEvent,
  type AsioWorkerInitData,
  type AsioWorkerStats,
} from './asioSharedLayout';

export interface AsioHostInfo {
  platform: 'windows' | 'macos' | 'linux' | 'unknown';
  arch: string;
  buildPlatformSupported: boolean;
  asioSdkCompiled: boolean;
  unavailableReason: string | null;
  candidateBufferSizes: number[];
}

export interface AsioNativeAddon {
  getHostInfo(): AsioHostInfo;
  enumerateDrivers(): Array<Record<string, unknown>>;
  attachSharedBuffers(
    ctrlView: Int32Array,
    captureView: Float32Array,
    renderView: Float32Array,
    inputChannels: number,
    outputChannels: number,
    capacityFrames: number
  ): boolean;
  start(config: {
    deviceId?: string;
    sampleRateHz: number;
    preferredBufferFrames: number;
    channelCount?: number;
  }): {
    ok: boolean;
    error?: string;
    status: Record<string, unknown>;
    capabilities?: Record<string, unknown>;
  };
  stop(): { ok: boolean; error?: string; status: Record<string, unknown> };
  recover(): {
    ok: boolean;
    error?: string;
    status: Record<string, unknown>;
    capabilities?: Record<string, unknown>;
  };
  openControlPanel(): { ok: boolean; error?: string; status: Record<string, unknown> };
  getCapabilities(): Record<string, unknown> | null;
  getStatus(): Record<string, unknown>;
  waitForCaptureBlock(lastSeq: number, timeoutMs: number): boolean;
  consumeResetRequested(): boolean;
  refreshLatenciesIfNeeded?(): boolean;
  armLoopbackProbe(req: {
    inputChannelIndex: number;
    outputChannelIndex: number;
    probeSignal: Float32Array;
    sampleRateHz: number;
    preSilenceSamples: number;
    totalCaptureSamples: number;
  }): boolean;
  pollLoopbackProbe(): {
    state: number;
    sampleRateHz: number;
    emitStartSampleIndex: number;
    underrunsDuringProbe: number;
    overrunsDuringProbe: number;
    activeCaptureQueueFrames?: number;
    activeRenderQueueFrames?: number;
    measurementScope?: string;
    captured: Float32Array | null;
  };
  dispose(): boolean;
}

export interface AsioManagerCallbacks {
  onDspOutbound: (msg: unknown) => void;
  onStatusChange: (status: Record<string, unknown>) => void;
}

function detectPlatform(): 'windows' | 'macos' | 'linux' | 'unknown' {
  switch (process.platform) {
    case 'win32':
      return 'windows';
    case 'darwin':
      return 'macos';
    case 'linux':
      return 'linux';
    default:
      return 'unknown';
  }
}

export class DesktopAsioManager {
  private readonly appPath: string;
  private readonly resourcesPath: string;
  private readonly callbacks: AsioManagerCallbacks;

  private addon: AsioNativeAddon | null = null;
  private addonPath: string | null = null;
  private addonLoadError: string | null = null;

  private ctrlSab: SharedArrayBuffer | null = null;
  private captureSab: SharedArrayBuffer | null = null;
  private renderSab: SharedArrayBuffer | null = null;
  private ctrlView: Int32Array | null = null;
  private captureView: Float32Array | null = null;
  private renderView: Float32Array | null = null;

  private worker: Worker | null = null;
  private workerReady = false;
  private pendingWorkerCommands: AsioWorkerCommand[] = [];
  private latestWorkerStats: AsioWorkerStats = {
    dspAvgUs: 0,
    dspP95Us: 0,
    dspP99Us: 0,
    dspMaxUs: 0,
    dspJitterUs: 0,
    sabCaptureWaitAvgUs: 0,
    sabCaptureWaitP99Us: 0,
    sabCaptureWaitMaxUs: 0,
    processedBlocks: 0,
    captureSabStaleDrops: 0,
    renderSabOverflowDrops: 0,
    workerDeadlineMisses: 0,
  };
  private monitorTimer: NodeJS.Timeout | null = null;
  private recoveringFromReset = false;
  private dspNeedsResync = false;
  private stopAckWaiters: Array<() => void> = [];

  constructor(appPath: string, resourcesPath: string, callbacks: AsioManagerCallbacks) {
    this.appPath = appPath;
    this.resourcesPath = resourcesPath;
    this.callbacks = callbacks;
    this.tryLoadAddon();
  }

  private resolveAddonCandidates(): string[] {
    return [
      path.join(this.resourcesPath, 'asio', 'teac144_asio.node'),
      path.join(this.appPath, 'native', 'asio', 'build', 'Release', 'teac144_asio.node'),
      path.join(process.cwd(), 'native', 'asio', 'build', 'Release', 'teac144_asio.node'),
    ];
  }

  private tryLoadAddon(): void {
    const req = createRequire(__filename);
    for (const candidate of this.resolveAddonCandidates()) {
      if (!fs.existsSync(candidate)) continue;
      try {
        const mod = req(candidate) as AsioNativeAddon;
        const requiredExports: Array<keyof AsioNativeAddon> = [
          'getHostInfo',
          'enumerateDrivers',
          'attachSharedBuffers',
          'start',
          'stop',
          'recover',
          'dispose',
        ];
        if (requiredExports.every((fn) => typeof mod[fn] === 'function')) {
          this.addon = mod;
          this.addonPath = candidate;
          this.addonLoadError = null;
          return;
        }
        this.addonLoadError = `Addon ASIO incompleto en ${candidate}: faltan funciones requeridas.`;
      } catch (err) {
        this.addonLoadError = err instanceof Error ? err.message : String(err);
      }
    }
    if (!this.addonLoadError) {
      this.addonLoadError =
        'Addon nativo teac144_asio.node no encontrado. Compilalo en Windows x64 con ASIO_SDK_DIR y "npm run build:asio".';
    }
  }

  private ensureSharedBuffers(): boolean {
    if (!this.addon) return false;
    if (this.ctrlSab && this.captureSab && this.renderSab && this.ctrlView && this.captureView && this.renderView) {
      return true;
    }
    this.ctrlSab = new SharedArrayBuffer(SAB_CTRL.INT32_COUNT * Int32Array.BYTES_PER_ELEMENT);
    this.captureSab = new SharedArrayBuffer(
      ASIO_MAX_INPUT_CHANNELS * ASIO_RING_CAPACITY_FRAMES * Float32Array.BYTES_PER_ELEMENT
    );
    this.renderSab = new SharedArrayBuffer(
      ASIO_STEREO_OUTPUT_CHANNELS * ASIO_RING_CAPACITY_FRAMES * Float32Array.BYTES_PER_ELEMENT
    );
    this.ctrlView = new Int32Array(this.ctrlSab);
    this.captureView = new Float32Array(this.captureSab);
    this.renderView = new Float32Array(this.renderSab);

    return this.addon.attachSharedBuffers(
      this.ctrlView,
      this.captureView,
      this.renderView,
      ASIO_MAX_INPUT_CHANNELS,
      ASIO_STEREO_OUTPUT_CHANNELS,
      ASIO_RING_CAPACITY_FRAMES
    );
  }

  private ensureWorker(sampleRateHz: number, blockFrames: number): void {
    if (this.worker) {
      this.postWorker({ type: 'configure', sampleRateHz, blockFrames });
      return;
    }
    if (!this.ctrlSab || !this.captureSab || !this.renderSab) {
      return;
    }
    const rawWorkerEntry = path.join(__dirname, 'asioDspWorker.cjs');
    const unpackedWorkerEntry = rawWorkerEntry.replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
    const workerEntry =
      unpackedWorkerEntry !== rawWorkerEntry && fs.existsSync(unpackedWorkerEntry)
        ? unpackedWorkerEntry
        : rawWorkerEntry;
    if (!fs.existsSync(workerEntry)) {
      throw new Error(`Falta worker DSP compilado: ${workerEntry}`);
    }
    const projectSampleRate: 44100 | 48000 = sampleRateHz === 44100 ? 44100 : 48000;
    const workerData: AsioWorkerInitData = {
      ctrlSab: this.ctrlSab,
      captureSab: this.captureSab,
      renderSab: this.renderSab,
      inputChannels: ASIO_MAX_INPUT_CHANNELS,
      outputChannels: ASIO_STEREO_OUTPUT_CHANNELS,
      capacityFrames: ASIO_RING_CAPACITY_FRAMES,
      deviceSampleRate: sampleRateHz,
      projectSampleRate,
      blockFrames,
      addonPath: this.addonPath,
    };

    const worker = new Worker(workerEntry, { workerData });
    this.workerReady = false;
    worker.on('message', (ev: AsioWorkerEvent) => {
      if (ev.type === 'ready') {
        this.workerReady = true;
        while (this.pendingWorkerCommands.length > 0) {
          const cmd = this.pendingWorkerCommands.shift();
          if (cmd) worker.postMessage(cmd);
        }
      } else if (ev.type === 'outbound') {
        this.callbacks.onDspOutbound(ev.message);
      } else if (ev.type === 'stats') {
        this.latestWorkerStats = ev.stats;
      } else if (ev.type === 'stopAck') {
        while (this.stopAckWaiters.length > 0) {
          this.stopAckWaiters.shift()?.();
        }
      } else if (ev.type === 'coreReset') {
        this.dspNeedsResync = true;
        const status = this.getStatus();
        status.dspSynced = false;
        this.callbacks.onStatusChange(status);
      } else if (ev.type === 'error') {
        const status = this.getStatus();
        status.lastError = ev.message;
        this.callbacks.onStatusChange(status);
      }
    });
    worker.on('error', (err) => {
      const status = this.getStatus();
      status.state = 'error';
      status.lastError = `Error en worker DSP ASIO: ${err.message}`;
      this.callbacks.onStatusChange(status);
    });
    worker.on('exit', () => {
      this.worker = null;
      this.workerReady = false;
      while (this.stopAckWaiters.length > 0) {
        this.stopAckWaiters.shift()?.();
      }
    });
    this.worker = worker;
  }

  private async stopWorkerAndWaitAck(timeoutMs = 150): Promise<void> {
    if (!this.worker || !this.workerReady) return;
    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(done, timeoutMs);
      this.stopAckWaiters.push(done);
      this.postWorker({ type: 'stop' });
    });
  }

  private postWorker(cmd: AsioWorkerCommand): void {
    if (!this.worker) return;
    if (this.workerReady) {
      this.worker.postMessage(cmd);
    } else {
      this.pendingWorkerCommands.push(cmd);
    }
  }

  private startMonitorTimer(): void {
    this.stopMonitorTimer();
    this.monitorTimer = setInterval(() => {
      if (!this.addon) return;
      if (typeof this.addon.refreshLatenciesIfNeeded === 'function') {
        this.addon.refreshLatenciesIfNeeded();
      }
      if (!this.recoveringFromReset && this.addon.consumeResetRequested()) {
        this.recoveringFromReset = true;
        void this.recoverDevice().finally(() => {
          this.recoveringFromReset = false;
        });
        return;
      }
      const status = this.getStatus();
      if (status.state === 'running') {
        this.callbacks.onStatusChange(status);
      }
    }, 150);
  }

  private stopMonitorTimer(): void {
    if (this.monitorTimer) {
      clearInterval(this.monitorTimer);
      this.monitorTimer = null;
    }
  }

  private buildUnavailableStatus(reason: string): Record<string, unknown> {
    return {
      connected: false,
      hostProcessRunning: true,
      platform: detectPlatform(),
      buildPlatformSupported: process.platform === 'win32',
      asioSdkCompiled: false,
      state: 'uninitialized',
      selectionMode: 'native-asio-bridge',
      activeBackend: 'web-audioworklet',
      deviceId: null,
      deviceName: null,
      driverName: null,
      sampleRateHz: 48000,
      bufferFrames: 128,
      exclusiveMode: false,
      synchronizedAdcDacCallback: false,
      reportedInputLatencyMs: null,
      reportedOutputLatencyMs: null,
      callbackAvgUs: 0,
      callbackP95Us: 0,
      callbackP99Us: 0,
      callbackMaxUs: 0,
      callbackJitterUs: 0,
      cpuLoadPercent: 0,
      underruns: 0,
      overruns: 0,
      xrunRecoveryCount: 0,
      deviceDisconnectCount: 0,
      dspSynced: false,
      dspExecutionLocation: 'dedicated-dsp-worker-thread',
      zeroAllocRtVerified: true,
      lastError: reason,
    };
  }

  public getHostInfo(): AsioHostInfo {
    if (!this.addon) {
      return {
        platform: detectPlatform(),
        arch: process.arch,
        buildPlatformSupported: process.platform === 'win32',
        asioSdkCompiled: false,
        unavailableReason: this.addonLoadError,
        candidateBufferSizes: [32, 64, 128, 256, 512, 1024],
      };
    }
    return this.addon.getHostInfo();
  }

  public isConnected(): boolean {
    if (!this.addon) return false;
    const status = this.addon.getStatus();
    return Boolean(status.connected && status.state === 'running');
  }

  public getCapabilities(): Record<string, unknown> | null {
    if (!this.addon) return null;
    return this.addon.getCapabilities();
  }

  public getStatus(): Record<string, unknown> {
    if (!this.addon) {
      return this.buildUnavailableStatus(
        this.addonLoadError ?? 'Addon nativo ASIO no disponible.'
      );
    }
    const base = this.addon.getStatus();
    return {
      ...base,
      dspSynced: this.dspNeedsResync ? false : Boolean(base.dspSynced),
      dspAvgUs: this.latestWorkerStats.dspAvgUs,
      dspP95Us: this.latestWorkerStats.dspP95Us,
      dspP99Us: this.latestWorkerStats.dspP99Us,
      dspMaxUs: this.latestWorkerStats.dspMaxUs,
      dspJitterUs: this.latestWorkerStats.dspJitterUs,
      sabCaptureWaitAvgUs: this.latestWorkerStats.sabCaptureWaitAvgUs,
      sabCaptureWaitP99Us: this.latestWorkerStats.sabCaptureWaitP99Us,
      sabCaptureWaitMaxUs: this.latestWorkerStats.sabCaptureWaitMaxUs,
      captureSabStaleDrops: this.latestWorkerStats.captureSabStaleDrops,
      renderSabOverflowDrops: this.latestWorkerStats.renderSabOverflowDrops,
      workerDeadlineMisses: this.latestWorkerStats.workerDeadlineMisses,
      dspExecutionLocation: 'dedicated-dsp-worker-thread',
    };
  }

  public async enumerateDevices(): Promise<Array<Record<string, unknown>>> {
    if (!this.addon) return [];
    return this.addon.enumerateDrivers();
  }

  public async configureAndStart(config: {
    deviceId?: string;
    sampleRateHz: number;
    preferredBufferFrames: number;
    channelCount?: number;
  }): Promise<{ ok: boolean; status: Record<string, unknown>; error?: string }> {
    if (!this.addon) {
      const error = this.addonLoadError ?? 'Addon nativo ASIO no disponible.';
      const status = this.buildUnavailableStatus(error);
      this.callbacks.onStatusChange(status);
      return { ok: false, status, error };
    }
    if (!this.ensureSharedBuffers()) {
      const error = 'No se pudieron vincular los SharedArrayBuffers lock-free con el addon ASIO.';
      const status = this.buildUnavailableStatus(error);
      this.callbacks.onStatusChange(status);
      return { ok: false, status, error };
    }

    // Ensure any running worker finishes its in-flight drain before addon.start() resets SAB rings.
    await this.stopWorkerAndWaitAck();
    const res = this.addon.start({
      deviceId: config.deviceId,
      sampleRateHz: config.sampleRateHz,
      preferredBufferFrames: config.preferredBufferFrames,
      channelCount: config.channelCount,
    });

    if (res.ok) {
      const activeSr = Number(res.status.sampleRateHz) || config.sampleRateHz;
      const activeBuf = Number(res.status.bufferFrames) || config.preferredBufferFrames;
      this.ensureWorker(activeSr, activeBuf);
      this.postWorker({ type: 'resetStats' });
      this.postWorker({ type: 'start' });
      this.startMonitorTimer();
    }

    const merged = this.getStatus();
    this.callbacks.onStatusChange(merged);
    return { ok: res.ok, status: merged, error: res.error };
  }

  public async stopStream(): Promise<Record<string, unknown>> {
    this.stopMonitorTimer();
    await this.stopWorkerAndWaitAck();
    if (this.addon) {
      this.addon.stop();
    }
    const merged = this.getStatus();
    this.callbacks.onStatusChange(merged);
    return merged;
  }

  public async recoverDevice(): Promise<{
    ok: boolean;
    status: Record<string, unknown>;
    error?: string;
  }> {
    if (!this.addon) {
      const error = this.addonLoadError ?? 'Addon nativo ASIO no disponible.';
      return { ok: false, status: this.buildUnavailableStatus(error), error };
    }
    // Wait until worker finishes any in-flight drain before native recover resets SAB rings.
    await this.stopWorkerAndWaitAck();
    const res = this.addon.recover();
    if (res.ok) {
      const activeSr = Number(res.status.sampleRateHz) || 48000;
      const activeBuf = Number(res.status.bufferFrames) || 128;
      this.ensureWorker(activeSr, activeBuf);
      this.postWorker({ type: 'start' });
      this.startMonitorTimer();
    }
    const merged = this.getStatus();
    this.callbacks.onStatusChange(merged);
    return { ok: res.ok, status: merged, error: res.error };
  }

  public async openControlPanel(): Promise<{
    ok: boolean;
    status: Record<string, unknown>;
    error?: string;
  }> {
    if (!this.addon) {
      const error = this.addonLoadError ?? 'Addon nativo ASIO no disponible.';
      return { ok: false, status: this.buildUnavailableStatus(error), error };
    }
    const res = this.addon.openControlPanel();
    return { ok: res.ok, status: this.getStatus(), error: res.error };
  }

  public sendDspMessage(msg: unknown): void {
    if (
      msg &&
      typeof msg === 'object' &&
      (msg as { type?: unknown }).type === 'initState'
    ) {
      this.dspNeedsResync = false;
    }
    this.postWorker({ type: 'dspMessage', message: msg });
  }

  public async runNativeLoopbackProbe(req: {
    inputChannelIndex: number;
    outputChannelIndex: number;
    probeSignal: Float32Array;
    sampleRateHz: number;
    preSilenceSamples: number;
    totalCaptureSamples: number;
  }): Promise<{
    ok: boolean;
    captured: Float32Array;
    sampleRateHz: number;
    bufferFrames: number;
    backend: 'native-asio-bridge';
    driverName: string;
    deviceName: string;
    emitStartSampleIndex: number;
    underrunsDuringProbe: number;
    overrunsDuringProbe: number;
    activeCaptureQueueFrames?: number;
    activeRenderQueueFrames?: number;
    measurementScope?: string;
    error?: string;
  }> {
    const empty = new Float32Array(0);
    if (!this.addon || !this.isConnected()) {
      return {
        ok: false,
        captured: empty,
        sampleRateHz: req.sampleRateHz,
        bufferFrames: 128,
        backend: 'native-asio-bridge',
        driverName: '',
        deviceName: '',
        emitStartSampleIndex: 0,
        underrunsDuringProbe: 0,
        overrunsDuringProbe: 0,
        error: 'El stream ASIO no está activo para ejecutar el loopback físico.',
      };
    }

    const caps = this.getCapabilities();
    const armed = this.addon.armLoopbackProbe(req);
    if (!armed) {
      return {
        ok: false,
        captured: empty,
        sampleRateHz: req.sampleRateHz,
        bufferFrames: Number(caps?.bufferFrames) || 128,
        backend: 'native-asio-bridge',
        driverName: String(caps?.driverName ?? ''),
        deviceName: String(caps?.deviceName ?? ''),
        emitStartSampleIndex: 0,
        underrunsDuringProbe: 0,
        overrunsDuringProbe: 0,
        error: 'No se pudo armar el loopback RT (ya hay una prueba en curso o parámetros inválidos).',
      };
    }

    const timeoutMs = Math.max(2000, Math.ceil((req.totalCaptureSamples / Math.max(8000, req.sampleRateHz)) * 1000) + 1500);
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const snap = this.addon.pollLoopbackProbe();
      if (snap.state === 3 && snap.captured) {
        return {
          ok: true,
          captured: snap.captured,
          sampleRateHz: snap.sampleRateHz,
          bufferFrames: Number(caps?.bufferFrames) || 128,
          backend: 'native-asio-bridge',
          driverName: String(caps?.driverName ?? ''),
          deviceName: String(caps?.deviceName ?? ''),
          emitStartSampleIndex: snap.emitStartSampleIndex,
          underrunsDuringProbe: snap.underrunsDuringProbe,
          overrunsDuringProbe: snap.overrunsDuringProbe,
          activeCaptureQueueFrames: snap.activeCaptureQueueFrames,
          activeRenderQueueFrames: snap.activeRenderQueueFrames,
          measurementScope: snap.measurementScope,
        };
      }
      await new Promise((r) => setTimeout(r, 10));
    }

    return {
      ok: false,
      captured: empty,
      sampleRateHz: req.sampleRateHz,
      bufferFrames: Number(caps?.bufferFrames) || 128,
      backend: 'native-asio-bridge',
      driverName: String(caps?.driverName ?? ''),
      deviceName: String(caps?.deviceName ?? ''),
      emitStartSampleIndex: 0,
      underrunsDuringProbe: 0,
      overrunsDuringProbe: 0,
      error: 'Tiempo de espera agotado durante el loopback ASIO.',
    };
  }

  public dispose(): void {
    this.stopMonitorTimer();
    if (this.worker) {
      this.postWorker({ type: 'shutdown' });
      const w = this.worker;
      this.worker = null;
      this.workerReady = false;
      void w.terminate();
    }
    if (this.addon) {
      this.addon.dispose();
    }
    this.ctrlSab = null;
    this.captureSab = null;
    this.renderSab = null;
    this.ctrlView = null;
    this.captureView = null;
    this.renderView = null;
  }
}
