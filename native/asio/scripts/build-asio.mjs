import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const asioRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = path.resolve(asioRoot, '..', '..');
const rawSdkDir = (process.env.ASIO_SDK_DIR ?? '').trim();
const requireSdk = process.env.ASIO_REQUIRE_SDK === '1';
const targetElectron = process.env.ASIO_TARGET_ELECTRON === '1';
const rawBackend = (process.env.ASIO_BACKEND ?? '').trim().toLowerCase();
const useCwAsio = rawBackend === 'cwasio' || process.env.ASIO_USE_CWASIO === '1';

let validatedSdkDir = '';
let enableCwAsio = false;
if (process.platform === 'win32') {
  if (useCwAsio) {
    enableCwAsio = true;
    if (rawSdkDir) {
      console.warn(
        '[build-asio] ASIO_BACKEND=cwasio activo: se ignorará ASIO_SDK_DIR para compilar exclusivamente con cwASIO.'
      );
    } else {
      console.log(
        '[build-asio] Backend seleccionado: cwASIO (API nativa C, sin Steinberg ASIO SDK).'
      );
    }
  } else if (rawSdkDir) {
    const requiredHeaders = [
      path.join('common', 'asio.h'),
      path.join('common', 'iasiodrv.h'),
      path.join('host', 'asiosys.h'),
    ];
    const missing = requiredHeaders.filter(
      (rel) => !fs.existsSync(path.join(rawSdkDir, rel))
    );
    if (missing.length === 0) {
      validatedSdkDir = path.resolve(rawSdkDir);
      console.log(`[build-asio] Steinberg ASIO SDK detectado en: ${validatedSdkDir}`);
    } else {
      const msg = `[build-asio] ASIO_SDK_DIR=${rawSdkDir} no contiene: ${missing.join(', ')}.`;
      if (requireSdk) {
        throw new Error(msg);
      }
      console.warn(`${msg} Se compilará sin soporte COM ASIO.`);
    }
  } else {
    const msg =
      '[build-asio] ASIO_SDK_DIR no está definido. Se compilará el addon Node-API sin SDK ASIO (asioSdkCompiled: false).';
    if (requireSdk) {
      throw new Error(msg);
    }
    console.warn(msg);
  }
} else {
  if (useCwAsio) {
    console.log(
      `[build-asio] Plataforma ${process.platform}/${process.arch}: cwASIO Win32 no aplica fuera de Windows; compilando núcleo Node-API/SAB.`
    );
  } else {
    console.log(
      `[build-asio] Plataforma ${process.platform}/${process.arch}: compilando núcleo Node-API/SAB (sin COM ASIO de Windows).`
    );
  }
}

const gypArgs = [
  'rebuild',
  `--use_cwasio=${enableCwAsio ? 1 : 0}`,
];
if (!enableCwAsio && validatedSdkDir) {
  gypArgs.push(`--asio_sdk_dir=${validatedSdkDir.replace(/\\/g, '/')}`);
}
if (process.platform === 'win32') {
  gypArgs.push('--arch=x64');
}

if (targetElectron) {
  const electronPkgPath = path.join(repoRoot, 'node_modules', 'electron', 'package.json');
  if (!fs.existsSync(electronPkgPath)) {
    throw new Error('[build-asio] ASIO_TARGET_ELECTRON=1 pero no se encontró node_modules/electron/package.json.');
  }
  const electronVersion = String(
    JSON.parse(fs.readFileSync(electronPkgPath, 'utf8')).version ?? ''
  ).trim();
  if (!electronVersion) {
    throw new Error('[build-asio] No se pudo leer la versión de Electron desde node_modules/electron/package.json.');
  }
  gypArgs.push(
    `--target=${electronVersion}`,
    '--dist-url=https://electronjs.org/headers',
    '--runtime=electron'
  );
  console.log(`[build-asio] Compilando contra headers de Electron ${electronVersion} (NAPI_VERSION=8, ABI estable).`);
}

function resolveNodeGypJs() {
  const envBin = (process.env.NODE_GYP_BIN ?? '').trim();
  if (envBin && fs.existsSync(envBin)) {
    return envBin;
  }
  const localNodeGypJs = path.join(repoRoot, 'node_modules', 'node-gyp', 'bin', 'node-gyp.js');
  if (fs.existsSync(localNodeGypJs)) {
    return localNodeGypJs;
  }
  try {
    const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const globalRoot = execFileSync(npmCmd, ['root', '-g'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      shell: process.platform === 'win32',
    }).trim();
    if (globalRoot) {
      const globalNodeGypJs = path.join(globalRoot, 'node-gyp', 'bin', 'node-gyp.js');
      if (fs.existsSync(globalNodeGypJs)) {
        return globalNodeGypJs;
      }
    }
  } catch {
    // fallback below
  }
  return null;
}

const nodeGypJs = resolveNodeGypJs();
if (nodeGypJs) {
  execFileSync(process.execPath, [nodeGypJs, ...gypArgs], {
    cwd: asioRoot,
    stdio: 'inherit',
  });
} else {
  const cmd = process.platform === 'win32' ? 'node-gyp.cmd' : 'node-gyp';
  execFileSync(cmd, gypArgs, {
    cwd: asioRoot,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
}

const outNode = path.join(asioRoot, 'build', 'Release', 'teac144_asio.node');
if (fs.existsSync(outNode)) {
  const size = fs.statSync(outNode).size;
  if (size <= 0) {
    throw new Error(`Compiled addon is empty at ${outNode}`);
  }
  console.log(`[build-asio] OK: ${outNode} (${size} bytes)`);
} else {
  throw new Error(`Expected output addon not found at ${outNode}`);
}
