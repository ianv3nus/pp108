import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const asioRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = path.resolve(asioRoot, '..', '..');
const rawSdkDir = (process.env.ASIO_SDK_DIR ?? '').trim();
const requireSdk = process.env.ASIO_REQUIRE_SDK === '1';
const targetElectron = process.env.ASIO_TARGET_ELECTRON === '1';

let validatedSdkDir = '';
if (process.platform === 'win32') {
  if (rawSdkDir) {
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
  console.log(
    `[build-asio] Plataforma ${process.platform}/${process.arch}: compilando núcleo Node-API/SAB (sin COM ASIO de Windows).`
  );
}

const gypArgs = ['rebuild', `--asio_sdk_dir=${validatedSdkDir}`];
if (process.platform === 'win32') {
  gypArgs.push('--arch=x64');
}

if (targetElectron) {
  const electronPkgPath = path.join(repoRoot, 'node_modules', 'electron', 'package.json');
  if (!fs.existsSync(electronPkgPath)) {
    throw new Error('[build-asio] ASIO_TARGET_ELECTRON=1 pero no se encontró node_modules/electron/package.json.');
  }
  const electronVersion = JSON.parse(fs.readFileSync(electronPkgPath, 'utf8')).version;
  gypArgs.push(
    `--target=${electronVersion}`,
    '--dist-url=https://electronjs.org/headers',
    '--runtime=electron'
  );
  console.log(`[build-asio] Compilando contra headers de Electron ${electronVersion} (NAPI_VERSION=8, ABI estable).`);
}

const localNodeGypJs = path.join(repoRoot, 'node_modules', 'node-gyp', 'bin', 'node-gyp.js');
if (fs.existsSync(localNodeGypJs)) {
  execFileSync(process.execPath, [localNodeGypJs, ...gypArgs], {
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
  console.log(`[build-asio] OK: ${outNode} (${size} bytes)`);
} else {
  throw new Error(`Expected output addon not found at ${outNode}`);
}
