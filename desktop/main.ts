import { app, BrowserWindow, dialog, ipcMain, protocol, session, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { DesktopAsioManager } from './asioManager';

const APP_ID = 'com.teac144.autonomo';
const APP_NAME = 'TEAC 144 Autónomo';
const APP_SCHEME = 'app';
const APP_HOST = 'teac144';
const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`;
const APP_ENTRY_URL = `${APP_ORIGIN}/index.html`;

const ALLOWED_AUDIO_MIDI_PERMISSIONS = new Set<string>([
  'media',
  'audioCapture',
  'mediaKeySystem',
  'speaker-selection',
  'midi',
  'midiSysex',
]);

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.cjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.flac': 'audio/flac',
};

// Debe ejecutarse antes de app.whenReady(): evita el bloqueo CORS de origin 'null'
// que Chromium aplica a ES modules, CSS y AudioWorklet sobre file://, sin usar servidores locales.
protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

app.setName(APP_NAME);
app.setAppUserModelId(APP_ID);

// Permite inicializar Web Audio y AudioWorklet sin bloqueos de política de autoplay en escritorio.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

function getDevServerUrl(): string | null {
  if (app.isPackaged) {
    return null;
  }
  const raw = process.env.TEAC144_DEV_URL?.trim();
  if (!raw) {
    return null;
  }
  try {
    const parsed = new URL(raw);
    if (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

function resolveDistDir(): string {
  return path.join(app.getAppPath(), 'dist');
}

function resolveSafeDistFile(distDir: string, requestUrl: string): string | null {
  let pathname: string;
  try {
    const parsed = new URL(requestUrl);
    if (parsed.protocol !== `${APP_SCHEME}:` || parsed.host !== APP_HOST) {
      return null;
    }
    pathname = decodeURIComponent(parsed.pathname);
  } catch {
    return null;
  }
  const relative = pathname.replace(/^\/+/, '') || 'index.html';
  const normalizedDist = path.resolve(distDir);
  const resolved = path.resolve(normalizedDist, relative);
  const relCheck = path.relative(normalizedDist, resolved);
  if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) {
    return null;
  }
  return resolved;
}

function registerDistProtocol(distDir: string): void {
  protocol.handle(APP_SCHEME, async (request) => {
    const targetPath = resolveSafeDistFile(distDir, request.url);
    if (!targetPath) {
      return new Response('Forbidden', { status: 403 });
    }
    try {
      const data = await fs.promises.readFile(targetPath);
      const ext = path.extname(targetPath).toLowerCase();
      const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
      return new Response(new Uint8Array(data), {
        status: 200,
        headers: {
          'Content-Type': contentType,
          'Cache-Control': 'no-cache',
        },
      });
    } catch {
      return new Response('Not Found', { status: 404 });
    }
  });
}

function isAllowedAppOrigin(requestingUrl: string, devServerUrl: string | null): boolean {
  if (!requestingUrl || requestingUrl === 'null') {
    return false;
  }
  try {
    // Node's WHATWG URL.origin returns "null" for non-special schemes like app://,
    // which previously caused every permission check/request for app://teac144 to be denied.
    const parsed = new URL(requestingUrl);
    if (parsed.protocol === `${APP_SCHEME}:` && parsed.host === APP_HOST) {
      return true;
    }
    if (devServerUrl) {
      const devParsed = new URL(devServerUrl);
      if (parsed.protocol === devParsed.protocol && parsed.host === devParsed.host) {
        return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}

function configurePermissions(devServerUrl: string | null): void {
  const defaultSession = session.defaultSession;

  defaultSession.setPermissionCheckHandler((webContents, permission, requestingOrigin, details) => {
    const candidateUrl =
      requestingOrigin && requestingOrigin !== 'null'
        ? requestingOrigin
        : details.securityOrigin && details.securityOrigin !== 'null'
          ? details.securityOrigin
          : details.requestingUrl || (details.isMainFrame ? (webContents?.getURL() ?? '') : '');
    if (!isAllowedAppOrigin(candidateUrl, devServerUrl)) {
      return false;
    }
    if (!ALLOWED_AUDIO_MIDI_PERMISSIONS.has(permission)) {
      return false;
    }
    if (permission === 'media' && details.mediaType === 'video') {
      return false;
    }
    return true;
  });

  defaultSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const securityOrigin =
      'securityOrigin' in details && typeof details.securityOrigin === 'string'
        ? details.securityOrigin
        : '';
    const candidateUrl =
      details.requestingUrl && details.requestingUrl !== 'null'
        ? details.requestingUrl
        : securityOrigin && securityOrigin !== 'null'
          ? securityOrigin
          : details.isMainFrame
            ? webContents.getURL()
            : '';
    if (!isAllowedAppOrigin(candidateUrl, devServerUrl)) {
      callback(false);
      return;
    }
    if (!ALLOWED_AUDIO_MIDI_PERMISSIONS.has(permission)) {
      callback(false);
      return;
    }
    if (permission === 'media' && 'mediaTypes' in details && Array.isArray(details.mediaTypes)) {
      const onlyAudio =
        details.mediaTypes.length === 0 || details.mediaTypes.every((t) => t === 'audio');
      callback(onlyAudio);
      return;
    }
    callback(true);
  });

  defaultSession.setDevicePermissionHandler((details) => {
    if (!isAllowedAppOrigin(details.origin, devServerUrl)) {
      return false;
    }
    return details.deviceType !== 'hid' && details.deviceType !== 'usb';
  });
}

let asioManager: DesktopAsioManager | null = null;

function ensureAsioManager(): DesktopAsioManager {
  if (!asioManager) {
    asioManager = new DesktopAsioManager(
      app.getAppPath(),
      process.resourcesPath,
      {
        onDspOutbound: (msg) => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('teac144:asio:dsp-outbound', msg);
          }
        },
        onStatusChange: (status) => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('teac144:asio:status', status);
          }
        },
      },
      app.getPath('userData')
    );
  }
  return asioManager;
}

function registerIpcHandlers(): void {
  ipcMain.removeHandler('teac144:get-runtime-info');
  ipcMain.handle('teac144:get-runtime-info', () => ({
    appName: APP_NAME,
    appVersion: app.getVersion(),
    electronVersion: process.versions.electron,
    platform: process.platform,
    arch: process.arch,
    isPackaged: app.isPackaged,
  }));

  const channels = [
    'teac144:asio:host-info',
    'teac144:asio:enumerate',
    'teac144:asio:capabilities',
    'teac144:asio:status',
    'teac144:asio:start',
    'teac144:asio:stop',
    'teac144:asio:recover',
    'teac144:asio:control-panel',
    'teac144:asio:loopback-probe',
    'teac144:asio:diag-info',
    'teac144:asio:open-log-folder',
    'teac144:asio:open-log-file',
  ];
  for (const ch of channels) {
    ipcMain.removeHandler(ch);
  }
  ipcMain.removeAllListeners('teac144:asio:dsp-inbound');

  ipcMain.handle('teac144:asio:host-info', () => ensureAsioManager().getHostInfo());
  ipcMain.handle('teac144:asio:enumerate', () => ensureAsioManager().enumerateDevices());
  ipcMain.handle('teac144:asio:capabilities', () => ensureAsioManager().getCapabilities());
  ipcMain.handle('teac144:asio:status', () => ensureAsioManager().getStatus());
  ipcMain.handle(
    'teac144:asio:start',
    (_event, config: { deviceId?: string; sampleRateHz: number; preferredBufferFrames: number; channelCount?: number }) =>
      ensureAsioManager().configureAndStart(config)
  );
  ipcMain.handle('teac144:asio:stop', () => ensureAsioManager().stopStream());
  ipcMain.handle('teac144:asio:recover', () => ensureAsioManager().recoverDevice());
  ipcMain.handle('teac144:asio:control-panel', () => ensureAsioManager().openControlPanel());
  ipcMain.handle(
    'teac144:asio:loopback-probe',
    (
      _event,
      req: {
        inputChannelIndex: number;
        outputChannelIndex: number;
        probeSignal: Float32Array;
        sampleRateHz: number;
        preSilenceSamples: number;
        totalCaptureSamples: number;
      }
    ) => ensureAsioManager().runNativeLoopbackProbe(req)
  );
  ipcMain.handle('teac144:asio:diag-info', () => ensureAsioManager().getDiagnosticLogInfo(150));
  ipcMain.handle('teac144:asio:open-log-folder', async () => {
    const dir = ensureAsioManager().getDiagnosticLogsDir();
    try {
      fs.mkdirSync(dir, { recursive: true });
      const err = await shell.openPath(dir);
      return { ok: err === '', path: dir, error: err || null };
    } catch (e) {
      return { ok: false, path: dir, error: e instanceof Error ? e.message : String(e) };
    }
  });
  ipcMain.handle('teac144:asio:open-log-file', async () => {
    const file = ensureAsioManager().getDiagnosticLogPath();
    try {
      const err = await shell.openPath(file);
      return { ok: err === '', path: file, error: err || null };
    } catch (e) {
      return { ok: false, path: file, error: e instanceof Error ? e.message : String(e) };
    }
  });
  ipcMain.on('teac144:asio:dsp-inbound', (_event, msg: unknown) => {
    ensureAsioManager().sendDspMessage(msg);
  });
}

let mainWindow: BrowserWindow | null = null;

function createMainWindow(): BrowserWindow {
  const devServerUrl = getDevServerUrl();
  const preloadPath = path.join(__dirname, 'preload.cjs');

  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    title: APP_NAME,
    backgroundColor: '#111215',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      backgroundThrottling: false,
    },
  });

  win.once('ready-to-show', () => {
    win.show();
  });

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  win.webContents.on('will-navigate', (event, targetUrl) => {
    if (!isAllowedAppOrigin(targetUrl, devServerUrl)) {
      event.preventDefault();
    }
  });

  win.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
    if (errorCode === -3) {
      return;
    }
    dialog.showErrorBox(
      APP_NAME,
      `No se pudo cargar la aplicación (${errorCode}: ${errorDescription}).\nOrigen: ${validatedURL}`
    );
  });

  win.on('closed', () => {
    mainWindow = null;
  });

  if (devServerUrl) {
    void win.loadURL(devServerUrl);
  } else {
    const distDir = resolveDistDir();
    const distIndexPath = path.join(distDir, 'index.html');
    if (!fs.existsSync(distIndexPath)) {
      dialog.showErrorBox(
        APP_NAME,
        `No se encontró el archivo compilado dist/index.html en:\n${distIndexPath}`
      );
      app.quit();
      return win;
    }
    void win.loadURL(APP_ENTRY_URL);
  }

  mainWindow = win;
  return win;
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) {
      return;
    }
    if (mainWindow.isMinimized()) {
      mainWindow.restore();
    }
    mainWindow.focus();
  });

  app.whenReady().then(() => {
    const devServerUrl = getDevServerUrl();
    if (!devServerUrl) {
      registerDistProtocol(resolveDistDir());
    }
    configurePermissions(devServerUrl);
    registerIpcHandlers();
    createMainWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createMainWindow();
      }
    });
  });

  app.on('before-quit', () => {
    asioManager?.dispose();
    asioManager = null;
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
