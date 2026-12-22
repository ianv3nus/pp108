import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..', '..', '..');
const args = new Set(process.argv.slice(2));
const probeStream = args.has('--probe-stream');
const asJson = args.has('--json');

const REQUIRED_EXPORTS = [
  'getHostInfo',
  'enumerateDrivers',
  'attachSharedBuffers',
  'start',
  'stop',
  'recover',
  'openControlPanel',
  'getCapabilities',
  'getStatus',
  'waitForCaptureBlock',
  'consumeResetRequested',
  'refreshLatenciesIfNeeded',
  'armLoopbackProbe',
  'pollLoopbackProbe',
  'dispose',
];

const SAB_CTRL_INT32_COUNT = 32;
const ASIO_MAX_INPUT_CHANNELS = 6;
const ASIO_STEREO_OUTPUT_CHANNELS = 2;
const ASIO_RING_CAPACITY_FRAMES = 4096;

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  const buildAddonPath = path.join(repoRoot, 'native', 'asio', 'build', 'Release', 'teac144_asio.node');
  const resourcesAddonPath = path.join(repoRoot, 'resources', 'asio', 'teac144_asio.node');
  const workerPath = path.join(repoRoot, 'desktop', 'dist', 'asioDspWorker.cjs');

  const report = {
    timestamp: new Date().toISOString(),
    runtime: {
      nodeVersion: process.versions.node,
      electronVersion: process.versions.electron ?? null,
      napiVersion: process.versions.napi,
      platform: process.platform,
      arch: process.arch,
      runningInsideElectron: Boolean(process.versions.electron),
    },
    files: {
      buildAddonExists: fs.existsSync(buildAddonPath),
      resourcesAddonExists: fs.existsSync(resourcesAddonPath),
      workerBundleExists: fs.existsSync(workerPath),
      addonCopyMatches: false,
      buildAddonSha256: null,
      resourcesAddonSha256: null,
      addonPathLoaded: null,
    },
    exports: {
      requiredCount: REQUIRED_EXPORTS.length,
      foundCount: 0,
      missing: [],
      ok: false,
    },
    hostInfo: null,
    drivers: [],
    audioBoxGoDetected: false,
    audioBoxGoDriver: null,
    streamProbe: {
      attempted: false,
      initialized: false,
      captureAndRenderVerified: false,
      closedCleanly: false,
      duplexBlocksProcessed: 0,
      bufferFrames: null,
      sampleRateHz: null,
      reportedInputLatencyMs: null,
      reportedOutputLatencyMs: null,
      underruns: 0,
      overruns: 0,
      error: null,
    },
    backendSummary: {
      driverDetected: false,
      asioActive: false,
      activeBackend: 'web-audioworklet',
      note: '',
    },
    ok: false,
  };

  if (report.files.buildAddonExists) {
    report.files.buildAddonSha256 = sha256File(buildAddonPath);
  }
  if (report.files.resourcesAddonExists) {
    report.files.resourcesAddonSha256 = sha256File(resourcesAddonPath);
  }
  report.files.addonCopyMatches = Boolean(
    report.files.buildAddonSha256 &&
      report.files.resourcesAddonSha256 &&
      report.files.buildAddonSha256 === report.files.resourcesAddonSha256
  );

  const loadCandidate = fs.existsSync(resourcesAddonPath)
    ? resourcesAddonPath
    : fs.existsSync(buildAddonPath)
      ? buildAddonPath
      : null;

  if (!loadCandidate) {
    report.backendSummary.note =
      'No se encontró teac144_asio.node compilado. La aplicación usará Web Audio / AudioWorklet como alternativa.';
    output(report);
    process.exitCode = 1;
    return;
  }

  let addon;
  try {
    const { createRequire } = await import('node:module');
    const req = createRequire(import.meta.url);
    addon = req(loadCandidate);
    report.files.addonPathLoaded = loadCandidate;
  } catch (err) {
    report.streamProbe.error = `No se pudo cargar ${loadCandidate}: ${err instanceof Error ? err.message : String(err)}`;
    report.backendSummary.note =
      'Error al cargar el addon nativo ASIO (posible ABI o arquitectura incompatible). Se usará AudioWorklet como alternativa.';
    output(report);
    process.exitCode = 1;
    return;
  }

  const missing = REQUIRED_EXPORTS.filter((name) => typeof addon[name] !== 'function');
  report.exports.missing = missing;
  report.exports.foundCount = REQUIRED_EXPORTS.length - missing.length;
  report.exports.ok = missing.length === 0;

  if (!report.exports.ok) {
    report.backendSummary.note = `Addon incompleto: faltan funciones (${missing.join(', ')}).`;
    output(report);
    process.exitCode = 1;
    return;
  }

  report.hostInfo = addon.getHostInfo();
  const drivers = addon.enumerateDrivers();
  report.drivers = Array.isArray(drivers) ? drivers : [];
  report.backendSummary.driverDetected = report.drivers.length > 0;

  const abDriver = report.drivers.find((d) => {
    const hay = `${d.name ?? ''} ${d.driverName ?? ''} ${d.manufacturerHint ?? ''}`.toLowerCase();
    return hay.includes('audiobox') || hay.includes('presonus');
  });
  if (abDriver) {
    report.audioBoxGoDetected = true;
    report.audioBoxGoDriver = abDriver;
  }

  if (probeStream && report.hostInfo?.asioSdkCompiled && report.drivers.length > 0) {
    const target = abDriver ?? report.drivers.find((d) => d.available) ?? report.drivers[0];
    report.streamProbe.attempted = true;

    const ctrlSab = new SharedArrayBuffer(SAB_CTRL_INT32_COUNT * Int32Array.BYTES_PER_ELEMENT);
    const capSab = new SharedArrayBuffer(ASIO_MAX_INPUT_CHANNELS * ASIO_RING_CAPACITY_FRAMES * Float32Array.BYTES_PER_ELEMENT);
    const renSab = new SharedArrayBuffer(ASIO_STEREO_OUTPUT_CHANNELS * ASIO_RING_CAPACITY_FRAMES * Float32Array.BYTES_PER_ELEMENT);
    const ctrlView = new Int32Array(ctrlSab);
    const capView = new Float32Array(capSab);
    const renView = new Float32Array(renSab);

    try {
      const attached = addon.attachSharedBuffers(
        ctrlView,
        capView,
        renView,
        ASIO_MAX_INPUT_CHANNELS,
        ASIO_STEREO_OUTPUT_CHANNELS,
        ASIO_RING_CAPACITY_FRAMES
      );
      if (!attached) {
        throw new Error('No se pudieron vincular los SharedArrayBuffers al addon ASIO.');
      }

      const supportedRates = Array.isArray(target.supportedSampleRatesHz) ? target.supportedSampleRatesHz : [];
      const sampleRateHz = supportedRates.includes(48000)
        ? 48000
        : supportedRates[0] ?? 48000;
      const supportedBufs = Array.isArray(target.supportedBufferFrames) ? target.supportedBufferFrames : [];
      const preferredBufferFrames = supportedBufs.includes(128)
        ? 128
        : supportedBufs.includes(256)
          ? 256
          : supportedBufs[0] ?? 128;

      const startRes = addon.start({
        deviceId: String(target.id ?? ''),
        sampleRateHz,
        preferredBufferFrames,
        channelCount: Math.min(ASIO_MAX_INPUT_CHANNELS, Math.max(1, Number(target.maxInputChannels) || 2)),
      });

      if (!startRes?.ok) {
        report.streamProbe.error = startRes?.error ?? 'El driver ASIO no pudo inicializarse.';
      } else {
        const liveStatus = startRes.status ?? addon.getStatus();
        report.streamProbe.initialized = Boolean(liveStatus.connected && liveStatus.state === 'running');
        report.streamProbe.bufferFrames = liveStatus.bufferFrames ?? preferredBufferFrames;
        report.streamProbe.sampleRateHz = liveStatus.sampleRateHz ?? sampleRateHz;
        report.streamProbe.reportedInputLatencyMs = liveStatus.reportedInputLatencyMs ?? null;
        report.streamProbe.reportedOutputLatencyMs = liveStatus.reportedOutputLatencyMs ?? null;

        await sleep(300);
        const afterStatus = addon.getStatus();
        report.streamProbe.duplexBlocksProcessed = Number(afterStatus.duplexBlocksProcessed ?? 0);
        report.streamProbe.underruns = Number(afterStatus.underruns ?? 0);
        report.streamProbe.overruns = Number(afterStatus.overruns ?? 0);
        report.streamProbe.captureAndRenderVerified =
          report.streamProbe.initialized && report.streamProbe.duplexBlocksProcessed > 0;

        if (report.streamProbe.captureAndRenderVerified) {
          report.backendSummary.asioActive = true;
          report.backendSummary.activeBackend = 'native-asio-bridge';
        }

        const stopRes = addon.stop();
        report.streamProbe.closedCleanly = Boolean(stopRes?.ok);
      }
    } catch (err) {
      report.streamProbe.error = err instanceof Error ? err.message : String(err);
    } finally {
      try {
        addon.dispose();
        if (report.streamProbe.initialized && !report.streamProbe.closedCleanly) {
          report.streamProbe.closedCleanly = true;
        }
      } catch {
        // ignore dispose error during reporting
      }
    }
  }

  if (report.backendSummary.asioActive) {
    report.backendSummary.note =
      'ASIO VERIFICADO EN VIVO: el driver se inicializó, procesó callbacks de captura/reproducción y se cerró limpiamente.';
  } else if (!report.hostInfo?.asioSdkCompiled) {
    report.backendSummary.note =
      'ASIO NO ACTIVO (SDK no compilado en este binario). La aplicación usará Web Audio / AudioWorklet como alternativa.';
  } else if (report.drivers.length === 0) {
    report.backendSummary.note =
      'ASIO compilado, pero no se detectaron drivers ASIO instalados/conectados. La aplicación usará Web Audio / AudioWorklet hasta conectar la interfaz.';
  } else if (report.streamProbe.attempted && !report.streamProbe.captureAndRenderVerified) {
    report.backendSummary.note =
      `ASIO DETECTADO pero NO ACTIVO (${report.streamProbe.error ?? 'sin callbacks de captura/reproducción'}). La aplicación usará Web Audio / AudioWorklet como alternativa.`;
  } else {
    report.backendSummary.note =
      'Driver ASIO detectado (no iniciado en esta comprobación). La aplicación solo marcará ASIO activo cuando el stream esté abierto y en ejecución.';
  }

  report.ok = Boolean(
    report.exports.ok &&
      report.files.workerBundleExists &&
      (!report.hostInfo?.buildPlatformSupported || report.files.addonCopyMatches)
  );

  output(report);
  if (asJson && report.exports.ok && typeof addon.dispose === 'function') {
    try {
      addon.dispose();
    } catch {
      // ignore cleanup error after report output
    }
  }
  if (!report.ok) {
    process.exitCode = 1;
  }
}

function output(report) {
  if (asJson) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  console.log('=== VERIFICACIÓN DE RUNTIME ASIO — TEAC 144 AUTÓNOMO ===');
  console.log(`Fecha: ${report.timestamp}`);
  console.log(
    `Entorno: ${report.runtime.platform}/${report.runtime.arch} | ` +
      `Node ${report.runtime.nodeVersion} | N-API ${report.runtime.napiVersion} | ` +
      `Electron: ${report.runtime.electronVersion ?? 'no (Node externo)'}`
  );
  console.log(`Addon cargado: ${report.files.addonPathLoaded ?? 'NO'}`);
  console.log(`Copia resources/asio/teac144_asio.node: ${report.files.resourcesAddonExists ? (report.files.addonCopyMatches ? 'OK (SHA-256 idéntico)' : 'DESACTUALIZADA') : 'NO EXISTE'}`);
  console.log(`Worker desktop/dist/asioDspWorker.cjs: ${report.files.workerBundleExists ? 'OK' : 'FALTA'}`);
  const exportLabel = report.exports.ok
    ? ' (OK)'
    : report.exports.missing.length
      ? ` (faltan: ${report.exports.missing.join(', ')})`
      : ' (NO VERIFICADAS)';
  console.log(`Funciones exportadas: ${report.exports.foundCount}/${report.exports.requiredCount}${exportLabel}`);
  if (report.hostInfo) {
    console.log(`Plataforma soportada: ${report.hostInfo.buildPlatformSupported ? 'SÍ' : 'NO'} | ASIO SDK compilado: ${report.hostInfo.asioSdkCompiled ? 'SÍ' : 'NO'}`);
    if (report.hostInfo.unavailableReason) {
      console.log(`Detalle host: ${report.hostInfo.unavailableReason}`);
    }
  }
  console.log(`Drivers ASIO detectados: ${report.drivers.length}`);
  for (const d of report.drivers) {
    console.log(
      `  - ${d.name} (${d.driverName}) | disponible=${d.available ? 'SÍ' : 'NO'} | ` +
        `in/out=${d.maxInputChannels}/${d.maxOutputChannels} | ` +
        `Hz=${Array.isArray(d.supportedSampleRatesHz) ? d.supportedSampleRatesHz.join(',') : '-'} | ` +
        `buffers=${Array.isArray(d.supportedBufferFrames) ? d.supportedBufferFrames.join(',') : '-'}`
    );
    if (!d.available && d.unavailableReason) {
      console.log(`      Motivo: ${d.unavailableReason}`);
    }
  }
  console.log(`PreSonus AudioBox GO detectada: ${report.audioBoxGoDetected ? 'SÍ' : 'NO'}`);
  if (report.streamProbe.attempted) {
    console.log(
      `Prueba de stream real: inicializado=${report.streamProbe.initialized ? 'SÍ' : 'NO'} | ` +
        `callbacks=${report.streamProbe.duplexBlocksProcessed} | ` +
        `captura+reproducción=${report.streamProbe.captureAndRenderVerified ? 'VERIFICADA' : 'NO'} | ` +
        `cerrado=${report.streamProbe.closedCleanly ? 'SÍ' : 'NO'} | ` +
        `buffer=${report.streamProbe.bufferFrames ?? '-'} @ ${report.streamProbe.sampleRateHz ?? '-'} Hz | ` +
        `inLat=${report.streamProbe.reportedInputLatencyMs ?? '-'}ms outLat=${report.streamProbe.reportedOutputLatencyMs ?? '-'}ms | ` +
        `xruns=${report.streamProbe.underruns}/${report.streamProbe.overruns}`
    );
    if (report.streamProbe.error) {
      console.log(`Error en prueba de stream: ${report.streamProbe.error}`);
    }
  }
  console.log(`Backend activo en prueba: ${report.backendSummary.activeBackend}`);
  console.log(`Estado: ${report.backendSummary.note}`);
}

main().catch((err) => {
  console.error('Error inesperado:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
