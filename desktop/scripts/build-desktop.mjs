import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const desktopDir = path.join(rootDir, 'desktop');
const outDir = path.join(desktopDir, 'dist');
const tscBin = path.join(rootDir, 'node_modules', 'typescript', 'bin', 'tsc');

// 1. Typecheck Electron main & preload
execFileSync(process.execPath, [tscBin, '-p', path.join(desktopDir, 'tsconfig.json'), '--noEmit'], {
  cwd: rootDir,
  stdio: 'inherit',
});

// 2. Clean and bundle CJS outputs compatible with Electron sandbox: true and root "type": "module"
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

await esbuild.build({
  entryPoints: [path.join(desktopDir, 'main.ts')],
  outfile: path.join(outDir, 'main.cjs'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: ['node22'],
  external: ['electron'],
  sourcemap: false,
  minify: false,
  define: {
    'process.env.NODE_ENV': JSON.stringify('production'),
  },
});

await esbuild.build({
  entryPoints: [path.join(desktopDir, 'preload.ts')],
  outfile: path.join(outDir, 'preload.cjs'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: ['node22'],
  external: ['electron'],
  sourcemap: false,
  minify: false,
});

await esbuild.build({
  entryPoints: [path.join(desktopDir, 'asioDspWorker.ts')],
  outfile: path.join(outDir, 'asioDspWorker.cjs'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: ['node22'],
  external: ['electron'],
  sourcemap: false,
  minify: false,
  define: {
    'process.env.NODE_ENV': JSON.stringify('production'),
  },
});

console.log('[build-desktop] Built desktop/dist/main.cjs, preload.cjs, and asioDspWorker.cjs');
