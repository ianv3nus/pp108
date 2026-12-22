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
import { AsioDiagnosticLogger, type AsioDiagnosticLogInfo } from './asioDiagnosticLogger';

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
  setDiagnosticLogPath?(filePath: string): boolean;
  consumeDiagnosticEvents?(): string[];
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
  private readonly logger: AsioDiagnosticLogger;

  private addon: AsioNativeAddon | null = null;
  private addonPath: string | null = null;
  private addonLoadError: string | null = null;
  private addonLoadAttempted = false;

  private ctrlSab: SharedArrayBuffer | null = null;
  private captureSab: SharedArrayBuffer | null = null;
  private renderSab: SharedArrayBuffer | null = null;
  private ctrlView: Int32Array | null = null;
  private captureView: Float32Array | null = null;
  private renderView: Float32Array | null = null;

  private worker: Worker | null = null;
  private workerReady = false;
  private workerNativeWaitAvailable = false;
  private workerNativeWaitError: string | null = null;
  private pendingWorkerCommands: AsioWorkerCommand[] = [];
  private latestWorkerStats: AsioWorkerStats = {
    dspAvgUs: 0,
    dspP95Us: 0,
    dspP99Us: 0,
    dspMaxUs: 0,
    dspWindowMaxUs: 0,
    dspBudgetUs: 0,
    dspCpuLoadPercent: 0,
    dspJitterUs: 0,
    sabCaptureWaitAvgUs: 0,
    sabCaptureWaitP99Us: 0,
    sabCaptureWaitMaxUs: 0,
    processedBlocks: 0,
    captureSabStaleDrops: 0,
    renderSabOverflowDrops: 0,
    workerDeadlineMisses: 0,
    nativeWaitAvailable: false,
    nativeWaitError: null,
  };
  private monitorTimer: NodeJS.Timeout | null = null;
  private recoveringFromReset = false;
  private dspNeedsResync = false;
  private stopAckWaiters: Array<() => void> = [];
  private inFlightEnumeratePromise: Promise<Array<Record<string, unknown>>> | null = null;
  private activeControlOp: 'enumerate' | 'start' | 'recover' | 'stop' | 'controlPanel' | null = null;
  private lastEnumerateError: string | null = null;

  constructor(
    appPath: string,
    resourcesPath: string,
    callbacks: AsioManagerCallbacks,
    userDataPath?: string
  ) {
    this.appPath = appPath;
    this.resourcesPath = resourcesPath;
    this.callbacks = callbacks;
    this.logger = new AsioDiagnosticLogger(userDataPath || process.cwd());
    this.logger.log('INFO', 'session', 'TEAC 144 Desktop ASIO manager created (lazy addon loading)', {
      platform: process.platform,
      arch: process.arch,
      electronVersion: process.versions.electron ?? null,
      nodeVersion: process.versions.node,
      appPath,
      resourcesPath,
      logFilePath: this.logger.getLogFilePath(),
    });
  }

  private ensureAddonLoaded(): AsioNativeAddon | null {
    if (this.addon) return this.addon;
    if (this.addonLoadAttempted) return null;
    this.addonLoadAttempted = true;
    this.tryLoadAddon();
    return this.addon;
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
    const candidates = this.resolveAddonCandidates();
    this.logger.log('INFO', 'addon-load', 'Scanning native addon candidates', { candidates });
    for (const candidate of candidates) {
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
          'waitForCaptureBlock',
          'dispose',
        ];
        const missingExports = requiredExports.filter((fn) => typeof mod[fn] !== 'function');
        if (missingExports.length === 0) {
          this.addon = mod;
          this.addonPath = candidate;
          this.addonLoadError = null;
          if (typeof mod.setDiagnosticLogPath === 'function') {
            try {
              mod.setDiagnosticLogPath(this.logger.getLogFilePath());
            } catch (err) {
              this.logger.log('WARN', 'addon-load', 'setDiagnosticLogPath failed', {
                error: err instanceof Error ? err.message : String(err),
              });
            }
          }
          let hostInfo: AsioHostInfo | null = null;
          try {
            hostInfo = mod.getHostInfo();
          } catch (err) {
            this.logger.log('WARN', 'addon-load', 'getHostInfo threw', {
              error: err instanceof Error ? err.message : String(err),
            });
          }
          this.logger.log('INFO', 'addon-load', 'Native addon loaded successfully', {
            addonPath: candidate,
            hasDiagnosticHooks: typeof mod.setDiagnosticLogPath === 'function',
            nativeWaitAvailable: true,
            hostInfo,
          });
          return;
        }
        this.addonLoadError = `Addon ASIO incompleto en ${candidate}: faltan funciones requeridas (${missingExports.join(', ')}).`;
        this.logger.log('ERROR', 'addon-load', this.addonLoadError, {
          candidate,
          missingExports,
        });
      } catch (err) {
        this.addonLoadError = err instanceof Error ? err.message : String(err);
        this.logger.log('ERROR', 'addon-load', 'Failed to load native addon candidate', {
          candidate,
          error: this.addonLoadError,
        });
      }
    }
    if (!this.addonLoadError) {
      this.addonLoadError =
        'Addon nativo teac144_asio.node no encontrado. Compilalo en Windows x64 con ASIO_SDK_DIR y "npm run build:asio".';
      this.logger.log('WARN', 'addon-load', this.addonLoadError);
    }
  }

  public getDiagnosticLogInfo(maxLines = 120): AsioDiagnosticLogInfo {
    return this.logger.getInfo(maxLines);
  }

  public getDiagnosticLogPath(): string {
    return this.logger.getLogFilePath();
  }

  public getDiagnosticLogsDir(): string {
    return this.logger.getLogsDir();
  }

  public logDiagnostic(
    level: 'INFO' | 'WARN' | 'ERROR',
    stage: string,
    message: string,
    details?: Record<string, unknown>
  ): void {
    this.logger.log(level, stage, message, details);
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
      requireNativeWait: true,
    };

    const worker = new Worker(workerEntry, { workerData });
    this.workerReady = false;
    this.workerNativeWaitAvailable = false;
    this.workerNativeWaitError = null;
    worker.on('message', (ev: AsioWorkerEvent) => {
      if (ev.type === 'ready') {
        this.workerReady = true;
        this.workerNativeWaitAvailable = ev.nativeWaitAvailable;
        this.workerNativeWaitError = ev.nativeWaitError;
        this.latestWorkerStats = {
          ...this.latestWorkerStats,
          nativeWaitAvailable: ev.nativeWaitAvailable,
          nativeWaitError: ev.nativeWaitError,
        };
        if (!ev.nativeWaitAvailable) {
          const reason =
            ev.nativeWaitError ??
            'El worker ASIO no pudo inicializar waitForCaptureBlock(); se detiene el stream para evitar busy-spin.';
          this.pendingWorkerCommands = [];
          this.logger.log('ERROR', 'dsp-worker', reason);
          this.stopMonitorTimer();
          if (this.addon) {
            try {
              this.addon.stop();
            } catch (err) {
              this.logger.log('ERROR', 'stop', 'Exception during addon.stop() after native wait failure', {
                error: err instanceof Error ? err.message : String(err),
              });
            }
          }
          const status = this.getStatus();
          status.state = 'error';
          status.nativeWaitAvailable = false;
          status.nativeWaitError = reason;
          status.lastError = reason;
          this.callbacks.onStatusChange(status);
          return;
        }
        while (this.pendingWorkerCommands.length > 0) {
          const cmd = this.pendingWorkerCommands.shift();
          if (cmd) worker.postMessage(cmd);
        }
      } else if (ev.type === 'outbound') {
        this.callbacks.onDspOutbound(ev.message);
      } else if (ev.type === 'stats') {
        this.latestWorkerStats = ev.stats;
        this.workerNativeWaitAvailable = ev.stats.nativeWaitAvailable;
        this.workerNativeWaitError = ev.stats.nativeWaitError;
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
        this.logger.log('ERROR', 'dsp-worker', ev.message);
        const status = this.getStatus();
        status.lastError = ev.message;
        this.callbacks.onStatusChange(status);
      }
    });
    worker.on('error', (err) => {
      this.logger.log('ERROR', 'dsp-worker', `Uncaught worker error: ${err.message}`);
      const status = this.getStatus();
      status.state = 'error';
      status.lastError = `Error en worker DSP ASIO: ${err.message}`;
      this.callbacks.onStatusChange(status);
    });
    worker.on('exit', (code) => {
      if (code !== 0) {
        this.logger.log('WARN', 'dsp-worker', `DSP worker exited with code ${code}`);
      }
      this.worker = null;
      this.workerReady = false;
      this.workerNativeWaitAvailable = false;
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
      nativeWaitAvailable: false,
      nativeWaitError: this.workerNativeWaitError ?? this.addonLoadError ?? reason,
      lastError: reason,
      diagnosticLogPath: this.logger.getLogFilePath(),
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
    const resolvedLastError =
      base.lastError ??
      (base.state !== 'running' && this.lastEnumerateError ? this.lastEnumerateError : undefined);
    const addonHasNativeWait = typeof this.addon.waitForCaptureBlock === 'function';
    const nativeWaitAvailable =
      this.worker && this.workerReady ? this.workerNativeWaitAvailable : addonHasNativeWait;
    const nativeWaitError =
      this.workerNativeWaitError ??
      (addonHasNativeWait ? null : 'Falta waitForCaptureBlock en el addon nativo ASIO.');
    return {
      ...base,
      ...(resolvedLastError !== undefined ? { lastError: resolvedLastError } : {}),
      dspSynced: this.dspNeedsResync ? false : Boolean(base.dspSynced),
      dspAvgUs: this.latestWorkerStats.dspAvgUs,
      dspP95Us: this.latestWorkerStats.dspP95Us,
      dspP99Us: this.latestWorkerStats.dspP99Us,
      dspMaxUs: this.latestWorkerStats.dspMaxUs,
      dspWindowMaxUs: this.latestWorkerStats.dspWindowMaxUs,
      dspBudgetUs: this.latestWorkerStats.dspBudgetUs,
      dspCpuLoadPercent: this.latestWorkerStats.dspCpuLoadPercent,
      dspJitterUs: this.latestWorkerStats.dspJitterUs,
      sabCaptureWaitAvgUs: this.latestWorkerStats.sabCaptureWaitAvgUs,
      sabCaptureWaitP99Us: this.latestWorkerStats.sabCaptureWaitP99Us,
      sabCaptureWaitMaxUs: this.latestWorkerStats.sabCaptureWaitMaxUs,
      captureSabStaleDrops: this.latestWorkerStats.captureSabStaleDrops,
      renderSabOverflowDrops: this.latestWorkerStats.renderSabOverflowDrops,
      workerDeadlineMisses: this.latestWorkerStats.workerDeadlineMisses,
      nativeWaitAvailable,
      nativeWaitError,
      dspExecutionLocation: 'dedicated-dsp-worker-thread',
      diagnosticLogPath: this.logger.getLogFilePath(),
    };
  }

  public async enumerateDevices(): Promise<Array<Record<string, unknown>>> {
    if (this.inFlightEnumeratePromise) {
      this.logger.log('INFO', 'enumerate', 'Coalescing concurrent enumerateDevices() into in-flight request');
      return this.inFlightEnumeratePromise;
    }
    if (this.activeControlOp) {
      const msg = `Ya hay una operación ASIO en curso (${this.activeControlOp}). Esperá a que finalice antes de re-enumerar.`;
      this.lastEnumerateError = msg;
      this.logger.log('WARN', 'enumerate', msg);
      return [];
    }

    this.activeControlOp = 'enumerate';
    let runPromise: Promise<Array<Record<string, unknown>>> | null = null;
    runPromise = (async (): Promise<Array<Record<string, unknown>>> => {
      // Yield a microtask so inFlightEnumeratePromise is assigned before any synchronous addon call.
      await Promise.resolve();
      if (this.activeControlOp !== 'enumerate') {
        return [];
      }
      const t0 = Date.now();
      this.lastEnumerateError = null;
      const addon = this.ensureAddonLoaded();
      if (!addon) {
        this.lastEnumerateError = this.addonLoadError ?? 'Addon nativo ASIO no disponible.';
        this.logger.log('WARN', 'enumerate', 'enumerateDevices called without native addon', {
          error: this.addonLoadError,
        });
        this.callbacks.onStatusChange(this.getStatus());
        return [];
      }
      this.logger.log('INFO', 'enumerate', 'Starting ASIO driver enumeration (single-flight)');
      try {
        const list = addon.enumerateDrivers();
        const elapsedMs = Date.now() - t0;
        const postStatus = addon.getStatus();
        if (postStatus.state === 'error' && postStatus.lastError) {
          this.lastEnumerateError = String(postStatus.lastError);
          this.logger.log('ERROR', 'enumerate', 'ASIO driver enumeration entered error state', {
            elapsedMs,
            error: this.lastEnumerateError,
            errorStage: postStatus.errorStage ?? null,
            errorCode: postStatus.errorCode ?? null,
            detectedDialogs: postStatus.detectedDialogs ?? [],
          });
          this.callbacks.onStatusChange(this.getStatus());
        }
        const presonus = list.filter((d) => {
          const hay = `${d.name ?? ''} ${d.driverName ?? ''} ${d.manufacturerHint ?? ''}`.toLowerCase();
          return hay.includes('presonus') || hay.includes('audiobox');
        });
        this.logger.log('INFO', 'enumerate', `Enumerated ${list.length} ASIO driver(s)`, {
          elapsedMs,
          presonusDetected: presonus.length > 0,
          presonusDrivers: presonus.map((d) => ({
            id: d.id,
            name: d.name,
            driverName: d.driverName,
            available: d.available,
            unavailableReason: d.unavailableReason ?? null,
          })),
          drivers: list.map((d) => ({
            id: d.id,
            name: d.name,
            driverName: d.driverName,
            available: d.available,
            in: d.maxInputChannels,
            out: d.maxOutputChannels,
            rates: d.supportedSampleRatesHz,
            buffers: d.supportedBufferFrames,
            unavailableReason: d.unavailableReason ?? null,
          })),
        });
        return list;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this.lastEnumerateError = msg;
        this.logger.log('ERROR', 'enumerate', 'Exception during enumerateDrivers()', {
          elapsedMs: Date.now() - t0,
          error: msg,
        });
        this.callbacks.onStatusChange(this.getStatus());
        return [];
      } finally {
        if (this.inFlightEnumeratePromise === runPromise) {
          this.inFlightEnumeratePromise = null;
        }
        if (this.activeControlOp === 'enumerate') {
          this.activeControlOp = null;
        }
      }
    })();

    this.inFlightEnumeratePromise = runPromise;
    return runPromise;
  }

  public async configureAndStart(config: {
    deviceId?: string;
    sampleRateHz: number;
    preferredBufferFrames: number;
    channelCount?: number;
  }): Promise<{ ok: boolean; status: Record<string, unknown>; error?: string }> {
    if (this.activeControlOp) {
      const error = `Ya hay una operación ASIO en curso (${this.activeControlOp}). Esperá a que finalice.`;
      this.logger.log('WARN', 'start', error);
      return { ok: false, status: this.getStatus(), error };
    }
    this.activeControlOp = 'start';
    try {
      this.logger.log('INFO', 'start', 'configureAndStart requested', {
        deviceId: config.deviceId ?? null,
        requestedSampleRateHz: config.sampleRateHz,
        requestedBufferFrames: config.preferredBufferFrames,
        channelCount: config.channelCount ?? null,
      });

      const addon = this.ensureAddonLoaded();
      if (!addon) {
        const error = this.addonLoadError ?? 'Addon nativo ASIO no disponible.';
        this.logger.log('ERROR', 'start', `Native addon unavailable; Web Audio fallback remains active: ${error}`);
        const status = this.buildUnavailableStatus(error);
        this.callbacks.onStatusChange(status);
        return { ok: false, status, error };
      }
      if (typeof addon.waitForCaptureBlock !== 'function') {
        const error = 'El addon ASIO no exporta waitForCaptureBlock(); no se puede iniciar el stream sin espera nativa eficiente.';
        this.logger.log('ERROR', 'start', error);
        const status = this.buildUnavailableStatus(error);
        this.callbacks.onStatusChange(status);
        return { ok: false, status, error };
      }
      if (!this.ensureSharedBuffers()) {
        const error = 'No se pudieron vincular los SharedArrayBuffers lock-free con el addon ASIO.';
        this.logger.log('ERROR', 'start', error);
        const status = this.buildUnavailableStatus(error);
        this.callbacks.onStatusChange(status);
        return { ok: false, status, error };
      }

      // Ensure any running worker finishes its in-flight drain before addon.start() resets SAB rings.
      await this.stopWorkerAndWaitAck();
      let res: ReturnType<AsioNativeAddon['start']>;
      try {
        res = addon.start({
          deviceId: config.deviceId,
          sampleRateHz: config.sampleRateHz,
          preferredBufferFrames: config.preferredBufferFrames,
          channelCount: config.channelCount,
        });
      } catch (err) {
        const error = `Excepción al iniciar ASIO: ${err instanceof Error ? err.message : String(err)}`;
        this.logger.log('ERROR', 'start', `${error} (Web Audio fallback remains active)`);
        const status = this.getStatus();
        status.state = 'error';
        status.lastError = error;
        this.callbacks.onStatusChange(status);
        return { ok: false, status, error };
      }

      if (res.ok) {
        this.lastEnumerateError = null;
        const activeSr = Number(res.status.sampleRateHz) || config.sampleRateHz;
        const activeBuf = Number(res.status.bufferFrames) || config.preferredBufferFrames;
        this.logger.log('INFO', 'start', 'ASIO stream started successfully', {
          deviceName: res.status.deviceName ?? null,
          driverName: res.status.driverName ?? null,
          requestedSampleRateHz: config.sampleRateHz,
          actualSampleRateHz: activeSr,
          requestedBufferFrames: config.preferredBufferFrames,
          actualBufferFrames: activeBuf,
          reportedInputLatencyMs: res.status.reportedInputLatencyMs ?? null,
          reportedOutputLatencyMs: res.status.reportedOutputLatencyMs ?? null,
        });
        this.ensureWorker(activeSr, activeBuf);
        this.postWorker({ type: 'resetStats' });
        this.postWorker({ type: 'start' });
        this.startMonitorTimer();
      } else {
        this.logger.log('ERROR', 'start', 'ASIO start failed; Web Audio fallback remains active', {
          error: res.error ?? null,
          errorStage: res.status.errorStage ?? null,
          errorCode: res.status.errorCode ?? null,
          detectedDialogs: res.status.detectedDialogs ?? [],
        });
      }

      const merged = this.getStatus();
      this.callbacks.onStatusChange(merged);
      return { ok: res.ok, status: merged, error: res.error };
    } finally {
      if (this.activeControlOp === 'start') {
        this.activeControlOp = null;
      }
    }
  }

  public async stopStream(): Promise<Record<string, unknown>> {
    this.logger.log('INFO', 'stop', 'stopStream requested');
    const prevOp = this.activeControlOp;
    this.activeControlOp = 'stop';
    try {
      this.stopMonitorTimer();
      await this.stopWorkerAndWaitAck();
      if (this.addon) {
        try {
          const stopRes = this.addon.stop();
          this.logger.log(stopRes.ok ? 'INFO' : 'WARN', 'stop', 'addon.stop() finished', {
            ok: stopRes.ok,
            error: stopRes.error ?? null,
            prevOp,
          });
        } catch (err) {
          this.logger.log('ERROR', 'stop', 'Exception during addon.stop()', {
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
      const merged = this.getStatus();
      this.callbacks.onStatusChange(merged);
      return merged;
    } finally {
      if (this.activeControlOp === 'stop') {
        this.activeControlOp = null;
      }
    }
  }

  public async recoverDevice(): Promise<{
    ok: boolean;
    status: Record<string, unknown>;
    error?: string;
  }> {
    if (this.activeControlOp) {
      const error = `Ya hay una operación ASIO en curso (${this.activeControlOp}). Esperá a que finalice antes de reconectar.`;
      this.logger.log('WARN', 'recover', error);
      return { ok: false, status: this.getStatus(), error };
    }
    this.activeControlOp = 'recover';
    try {
      this.logger.log('INFO', 'recover', 'recoverDevice requested');
      const addon = this.ensureAddonLoaded();
      if (!addon) {
        const error = this.addonLoadError ?? 'Addon nativo ASIO no disponible.';
        this.logger.log('ERROR', 'recover', error);
        return { ok: false, status: this.buildUnavailableStatus(error), error };
      }
      if (typeof addon.waitForCaptureBlock !== 'function') {
        const error = 'El addon ASIO no exporta waitForCaptureBlock(); no se puede recuperar el stream sin espera nativa eficiente.';
        this.logger.log('ERROR', 'recover', error);
        return { ok: false, status: this.buildUnavailableStatus(error), error };
      }
      // Wait until worker finishes any in-flight drain before native recover resets SAB rings.
      await this.stopWorkerAndWaitAck();
      let res: ReturnType<AsioNativeAddon['recover']>;
      try {
        res = addon.recover();
      } catch (err) {
        const error = `Excepción al recuperar ASIO: ${err instanceof Error ? err.message : String(err)}`;
        this.logger.log('ERROR', 'recover', error);
        const status = this.getStatus();
        status.state = 'error';
        status.lastError = error;
        this.callbacks.onStatusChange(status);
        return { ok: false, status, error };
      }
      if (res.ok) {
        const activeSr = Number(res.status.sampleRateHz) || 48000;
        const activeBuf = Number(res.status.bufferFrames) || 128;
        this.logger.log('INFO', 'recover', 'ASIO device recovered', { activeSr, activeBuf });
        this.ensureWorker(activeSr, activeBuf);
        this.postWorker({ type: 'start' });
        this.startMonitorTimer();
      } else {
        this.logger.log('ERROR', 'recover', 'ASIO recover failed', {
          error: res.error ?? null,
          errorStage: res.status.errorStage ?? null,
          errorCode: res.status.errorCode ?? null,
          detectedDialogs: res.status.detectedDialogs ?? [],
        });
      }
      const merged = this.getStatus();
      this.callbacks.onStatusChange(merged);
      return { ok: res.ok, status: merged, error: res.error };
    } finally {
      if (this.activeControlOp === 'recover') {
        this.activeControlOp = null;
      }
    }
  }

  public async openControlPanel(): Promise<{
    ok: boolean;
    status: Record<string, unknown>;
    error?: string;
  }> {
    this.logger.log('INFO', 'controlPanel', 'openControlPanel requested');
    // Never load the native addon or spawn the STA thread just to fail when no ASIO driver is active.
    if (!this.addon || !this.isConnected()) {
      const error = this.addon
        ? 'No hay ningún driver ASIO activo para abrir el panel de control.'
        : (this.addonLoadError ?? 'No hay ningún driver ASIO activo para abrir el panel de control.');
      this.logger.log('WARN', 'controlPanel', error);
      return { ok: false, status: this.getStatus(), error };
    }
    if (this.activeControlOp) {
      const error = `Ya hay una operación ASIO en curso (${this.activeControlOp}). Esperá a que finalice.`;
      this.logger.log('WARN', 'controlPanel', error);
      return { ok: false, status: this.getStatus(), error };
    }
    this.activeControlOp = 'controlPanel';
    try {
      const res = this.addon.openControlPanel();
      this.logger.log(res.ok ? 'INFO' : 'WARN', 'controlPanel', 'openControlPanel completed', {
        ok: res.ok,
        error: res.error ?? null,
      });
      return { ok: res.ok, status: this.getStatus(), error: res.error };
    } catch (err) {
      const error = `Excepción al abrir panel ASIO: ${err instanceof Error ? err.message : String(err)}`;
      this.logger.log('ERROR', 'controlPanel', error);
      return { ok: false, status: this.getStatus(), error };
    } finally {
      if (this.activeControlOp === 'controlPanel') {
        this.activeControlOp = null;
      }
    }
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
