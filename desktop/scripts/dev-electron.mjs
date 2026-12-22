import { execFileSync, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const devUrl = process.env.TEAC144_DEV_URL || 'http://127.0.0.1:3000/';

execFileSync(process.execPath, [path.join(rootDir, 'desktop', 'scripts', 'build-desktop.mjs')], {
  cwd: rootDir,
  stdio: 'inherit',
});

async function isServerReady(url) {
  try {
    const res = await fetch(url);
    return res.ok;
  } catch {
    return false;
  }
}

let viteProc = null;
if (!(await isServerReady(devUrl))) {
  const viteBin = path.join(rootDir, 'node_modules', 'vite', 'bin', 'vite.js');
  viteProc = spawn(process.execPath, [viteBin, '--port=3000', '--host=127.0.0.1'], {
    cwd: rootDir,
    stdio: 'inherit',
  });
  let ready = false;
  for (let i = 0; i < 60; i++) {
    if (await isServerReady(devUrl)) {
      ready = true;
      break;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  if (!ready) {
    viteProc.kill('SIGTERM');
    throw new Error(`Dev server did not start on ${devUrl}`);
  }
}

const electronBin = require('electron');
const electronProc = spawn(electronBin, [path.join(rootDir, 'desktop', 'dist', 'main.cjs')], {
  cwd: rootDir,
  stdio: 'inherit',
  env: {
    ...process.env,
    TEAC144_DEV_URL: devUrl,
  },
});

const cleanup = () => {
  if (viteProc && !viteProc.killed) {
    viteProc.kill('SIGTERM');
  }
};

electronProc.on('exit', (code) => {
  cleanup();
  process.exit(code ?? 0);
});
process.on('SIGINT', () => {
  electronProc.kill('SIGTERM');
  cleanup();
});
process.on('SIGTERM', () => {
  electronProc.kill('SIGTERM');
  cleanup();
});
