import { contextBridge, ipcRenderer } from 'electron';

export interface Teac144DesktopRuntimeInfo {
  readonly appName: string;
  readonly appVersion: string;
  readonly electronVersion: string;
  readonly platform: NodeJS.Platform;
  readonly arch: string;
  readonly isPackaged: boolean;
}

export interface Teac144DesktopBridge {
  readonly isDesktop: true;
  readonly platform: NodeJS.Platform;
  readonly arch: string;
  readonly getRuntimeInfo: () => Promise<Teac144DesktopRuntimeInfo>;
}

const desktopBridge: Teac144DesktopBridge = Object.freeze({
  isDesktop: true as const,
  platform: process.platform,
  arch: process.arch,
  getRuntimeInfo: (): Promise<Teac144DesktopRuntimeInfo> =>
    ipcRenderer.invoke('teac144:get-runtime-info') as Promise<Teac144DesktopRuntimeInfo>,
});

// Safe renderer mirror of __CASE_NATIVE_AUDIO_BRIDGE__ (zero Node/native modules exposed).
let cachedStatus: Record<string, unknown> | null = null;
let cachedCapabilities: Record<string, unknown> | null = null;

const statusListeners = new Set<(status: Record<string, unknown>) => void>();
const dspOutboundListeners = new Set<(msg: unknown) => void>();

ipcRenderer.on('teac144:asio:status', (_event, status: Record<string, unknown>) => {
  cachedStatus = status;
  if (!status || status.state !== 'running') {
    cachedCapabilities = null;
  }
  for (const listener of statusListeners) {
    try {
      listener(status);
    } catch {
      // Isolate renderer listener errors
    }
  }
});

ipcRenderer.on('teac144:asio:dsp-outbound', (_event, msg: unknown) => {
  for (const listener of dspOutboundListeners) {
    try {
      listener(msg);
    } catch {
      // Isolate renderer listener errors
    }
  }
});

async function refreshSnapshot(): Promise<void> {
  try {
    const [st, caps] = await Promise.all([
      ipcRenderer.invoke('teac144:asio:status') as Promise<Record<string, unknown> | null>,
      ipcRenderer.invoke('teac144:asio:capabilities') as Promise<Record<string, unknown> | null>,
    ]);
    if (st) cachedStatus = st;
    cachedCapabilities = caps;
  } catch {
    // Keep cached state during shutdown
  }
}

void refreshSnapshot();

const nativeAudioBridge = Object.freeze({
  isConnected: (): boolean =>
    Boolean(cachedStatus && cachedStatus.connected && cachedStatus.state === 'running'),
  getCapabilities: (): Record<string, unknown> | null => cachedCapabilities,
  getStatus: (): Record<string, unknown> =>
    cachedStatus ?? {
      connected: false,
      hostProcessRunning: true,
      platform:
        process.platform === 'win32'
          ? 'windows'
          : process.platform === 'darwin'
            ? 'macos'
            : process.platform === 'linux'
              ? 'linux'
              : 'unknown',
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
      callbackMaxUs: 0,
      cpuLoadPercent: 0,
      underruns: 0,
      overruns: 0,
      xrunRecoveryCount: 0,
      deviceDisconnectCount: 0,
      dspSynced: false,
      lastError: null,
    },
  getHostInfo: (): Promise<Record<string, unknown>> =>
    ipcRenderer.invoke('teac144:asio:host-info') as Promise<Record<string, unknown>>,
  enumerateDevices: (): Promise<Array<Record<string, unknown>>> =>
    ipcRenderer.invoke('teac144:asio:enumerate') as Promise<Array<Record<string, unknown>>>,
  configureAndStart: async (params: {
    deviceId?: string;
    backendPreference?: string;
    sampleRateHz: number;
    preferredBufferFrames: number;
    channelCount?: number;
  }): Promise<{ ok: boolean; status: Record<string, unknown>; error?: string }> => {
    const res = (await ipcRenderer.invoke('teac144:asio:start', params)) as {
      ok: boolean;
      status: Record<string, unknown>;
      error?: string;
    };
    cachedStatus = res.status;
    cachedCapabilities = res.ok
      ? ((await ipcRenderer.invoke('teac144:asio:capabilities')) as Record<string, unknown> | null)
      : null;
    return res;
  },
  stopStream: async (): Promise<Record<string, unknown>> => {
    const status = (await ipcRenderer.invoke('teac144:asio:stop')) as Record<string, unknown>;
    cachedStatus = status;
    cachedCapabilities = null;
    return status;
  },
  recoverDevice: async (): Promise<{
    ok: boolean;
    status: Record<string, unknown>;
    error?: string;
  }> => {
    const res = (await ipcRenderer.invoke('teac144:asio:recover')) as {
      ok: boolean;
      status: Record<string, unknown>;
      error?: string;
    };
    cachedStatus = res.status;
    cachedCapabilities = res.ok
      ? ((await ipcRenderer.invoke('teac144:asio:capabilities')) as Record<string, unknown> | null)
      : null;
    return res;
  },
  openControlPanel: (): Promise<{
    ok: boolean;
    status: Record<string, unknown>;
    error?: string;
  }> =>
    ipcRenderer.invoke('teac144:asio:control-panel') as Promise<{
      ok: boolean;
      status: Record<string, unknown>;
      error?: string;
    }>,
  requestLowLatencyConfiguration: async (params: {
    deviceId?: string;
    sampleRateHz: number;
    preferredBufferFrames: number;
    exclusiveMode: boolean;
  }): Promise<Record<string, unknown> | null> => {
    const res = (await ipcRenderer.invoke('teac144:asio:start', {
      deviceId: params.deviceId,
      sampleRateHz: params.sampleRateHz,
      preferredBufferFrames: params.preferredBufferFrames,
    })) as { ok: boolean; status: Record<string, unknown> };
    cachedStatus = res.status;
    cachedCapabilities = res.ok
      ? ((await ipcRenderer.invoke('teac144:asio:capabilities')) as Record<string, unknown> | null)
      : null;
    return cachedCapabilities;
  },
  sendDspMessage: (msg: unknown): void => {
    ipcRenderer.send('teac144:asio:dsp-inbound', msg);
  },
  onDspOutbound: (listener: (msg: unknown) => void): (() => void) => {
    dspOutboundListeners.add(listener);
    return () => {
      dspOutboundListeners.delete(listener);
    };
  },
  onStatusChange: (listener: (status: Record<string, unknown>) => void): (() => void) => {
    statusListeners.add(listener);
    return () => {
      statusListeners.delete(listener);
    };
  },
  runNativeLoopbackProbe: (params: {
    inputChannelIndex: number;
    outputChannelIndex: number;
    probeSignal: Float32Array;
    sampleRateHz: number;
    preSilenceSamples: number;
    totalCaptureSamples: number;
  }): Promise<Record<string, unknown>> =>
    ipcRenderer.invoke('teac144:asio:loopback-probe', params) as Promise<Record<string, unknown>>,
  getDiagnosticLogInfo: (): Promise<{
    logFilePath: string;
    logsDir: string;
    exists: boolean;
    sizeBytes: number;
    recentLines: string[];
  }> =>
    ipcRenderer.invoke('teac144:asio:diag-info') as Promise<{
      logFilePath: string;
      logsDir: string;
      exists: boolean;
      sizeBytes: number;
      recentLines: string[];
    }>,
  openDiagnosticLogFolder: (): Promise<{ ok: boolean; path: string; error: string | null }> =>
    ipcRenderer.invoke('teac144:asio:open-log-folder') as Promise<{
      ok: boolean;
      path: string;
      error: string | null;
    }>,
  openDiagnosticLogFile: (): Promise<{ ok: boolean; path: string; error: string | null }> =>
    ipcRenderer.invoke('teac144:asio:open-log-file') as Promise<{
      ok: boolean;
      path: string;
      error: string | null;
    }>,
});

contextBridge.exposeInMainWorld('teac144Desktop', desktopBridge);
contextBridge.exposeInMainWorld('__CASE_NATIVE_AUDIO_BRIDGE__', nativeAudioBridge);
