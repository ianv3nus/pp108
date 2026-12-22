import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const asioRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rawSdkDir = (process.env.ASIO_SDK_DIR ?? '').trim();

let validatedSdkDir = '';
if (process.platform === 'win32') {
  if (rawSdkDir) {
    const asioHeader = path.join(rawSdkDir, 'common', 'asio.h');
    const iasioHeader = path.join(rawSdkDir, 'common', 'iasiodrv.h');
    const sysHeader = path.join(rawSdkDir, 'host', 'asiosys.h');
    if (fs.existsSync(asioHeader) && fs.existsSync(iasioHeader) && fs.existsSync(sysHeader)) {
      validatedSdkDir = path.resolve(rawSdkDir);
      console.log(`[build-asio] Steinberg ASIO SDK detectado en: ${validatedSdkDir}`);
    } else {
      console.warn(
        `[build-asio] ASIO_SDK_DIR=${rawSdkDir} no contiene common/asio.h, common/iasiodrv.h y host/asiosys.h. Se compilará sin soporte COM ASIO.`
      );
    }
  } else {
    console.warn(
      '[build-asio] ASIO_SDK_DIR no está definido. Se compilará el addon Node-API sin SDK ASIO (asioSdkCompiled: false).'
    );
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

const cmd = process.platform === 'win32' ? 'node-gyp.cmd' : 'node-gyp';
execFileSync(cmd, gypArgs, {
  cwd: asioRoot,
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

const outNode = path.join(asioRoot, 'build', 'Release', 'teac144_asio.node');
if (fs.existsSync(outNode)) {
  const size = fs.statSync(outNode).size;
  console.log(`[build-asio] OK: ${outNode} (${size} bytes)`);
} else {
  throw new Error(`Expected output addon not found at ${outNode}`);
}
