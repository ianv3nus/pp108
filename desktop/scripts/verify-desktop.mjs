import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const pkgPath = path.join(rootDir, 'package.json');
const builderConfigPath = path.join(rootDir, 'electron-builder.yml');
const mainBundlePath = path.join(rootDir, 'desktop', 'dist', 'main.cjs');
const preloadBundlePath = path.join(rootDir, 'desktop', 'dist', 'preload.cjs');
const distDir = path.join(rootDir, 'dist');
const distIndexPath = path.join(distDir, 'index.html');
const distAssetsDir = path.join(distDir, 'assets');

// 1. package.json checks
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
assert.equal(pkg.main, 'desktop/dist/main.cjs', 'package.json main must point to desktop/dist/main.cjs');
assert.ok(pkg.devDependencies?.electron, 'electron must be installed in devDependencies');
assert.ok(pkg.devDependencies?.['electron-builder'], 'electron-builder must be installed in devDependencies');

// 2. Desktop bundles exist and enforce security
assert.ok(fs.existsSync(mainBundlePath), 'Missing desktop/dist/main.cjs');
assert.ok(fs.existsSync(preloadBundlePath), 'Missing desktop/dist/preload.cjs');
assert.ok(fs.existsSync(path.join(rootDir, 'desktop', 'dist', 'asioDspWorker.cjs')), 'Missing desktop/dist/asioDspWorker.cjs');
const mainCode = fs.readFileSync(mainBundlePath, 'utf8');
const preloadCode = fs.readFileSync(preloadBundlePath, 'utf8');
assert.ok(/contextIsolation:\s*true/.test(mainCode), 'main.cjs must set contextIsolation: true');
assert.ok(/nodeIntegration:\s*false/.test(mainCode), 'main.cjs must set nodeIntegration: false');
assert.ok(/sandbox:\s*true/.test(mainCode), 'main.cjs must set sandbox: true');
assert.ok(/webSecurity:\s*true/.test(mainCode), 'main.cjs must set webSecurity: true');
assert.ok(/registerSchemesAsPrivileged/.test(mainCode), 'main.cjs must register privileged app:// scheme');
assert.ok(/protocol\.handle\(/.test(mainCode), 'main.cjs must serve dist/ via protocol.handle');
assert.ok(/relative\(/.test(mainCode), 'main.cjs must guard against path traversal in protocol handler');
assert.ok(/index\.html/.test(mainCode), 'main.cjs must resolve dist/index.html');
assert.ok(/\.protocol\s*===/.test(mainCode) && /\.host\s*===/.test(mainCode), 'main.cjs must validate app:// origin using protocol and host (not Node URL.origin which returns "null")');
assert.ok(/speaker-selection/.test(mainCode), 'main.cjs must allow speaker-selection permission for output routing');
assert.ok(!/new URL\([^)]+\)\.origin/.test(mainCode), 'main.cjs must not use new URL(...).origin for custom app:// scheme');
assert.ok(!/\/app\/applet/.test(mainCode), 'main.cjs must not contain local dev path /app/applet');
assert.ok(!/\/app\/applet/.test(preloadCode), 'preload.cjs must not contain local dev path /app/applet');
assert.ok(/exposeInMainWorld\(["']teac144Desktop["']/.test(preloadCode), 'preload.cjs must expose teac144Desktop bridge');
assert.ok(/exposeInMainWorld\(["']__CASE_NATIVE_AUDIO_BRIDGE__["']/.test(preloadCode), 'preload.cjs must expose __CASE_NATIVE_AUDIO_BRIDGE__ bridge');
assert.ok(!/\b(fs|child_process|net|http|https)\b/.test(preloadCode), 'preload.cjs must not expose Node IO modules');

// 3. dist/index.html uses relative URLs only
assert.ok(fs.existsSync(distIndexPath), 'Missing dist/index.html (run build:web first)');
const html = fs.readFileSync(distIndexPath, 'utf8');
assert.ok(!/(src|href)=["']\/(assets|docs)\//.test(html), 'dist/index.html must not contain root-absolute /assets/ or /docs/ URLs');
assert.ok(/src=["']\.\/assets\/index-.*\.js["']/.test(html), 'dist/index.html must reference relative ./assets/index-*.js');

// 4. AudioWorklets exist, are self-contained, and use import.meta.url relative resolution
const assetFiles = fs.readdirSync(distAssetsDir);
const teacWorklet = assetFiles.find((f) => /^tascam244Worklet-.*\.js$/.test(f));
const loopbackWorklet = assetFiles.find((f) => /^loopbackProbeWorklet-.*\.js$/.test(f));
assert.ok(teacWorklet, 'Missing bundled tascam244Worklet-*.js in dist/assets/');
assert.ok(loopbackWorklet, 'Missing bundled loopbackProbeWorklet-*.js in dist/assets/');

for (const wf of [teacWorklet, loopbackWorklet]) {
  const wfCode = fs.readFileSync(path.join(distAssetsDir, wf), 'utf8');
  assert.ok(!/\b(import|export)\s*[^;]{0,80}\bfrom\s*["']/.test(wfCode), `${wf} must be self-contained without external imports`);
}

// 5. Required docs copied
assert.ok(fs.existsSync(path.join(distDir, 'docs', 'CASE_v1.0_DOCUMENTO_MAESTRO.pdf')), 'Missing dist/docs/CASE_v1.0_DOCUMENTO_MAESTRO.pdf');
assert.ok(fs.existsSync(path.join(distDir, 'docs', 'CASE_v1.0_DOCUMENTO_MAESTRO.txt')), 'Missing dist/docs/CASE_v1.0_DOCUMENTO_MAESTRO.txt');

// 6. Zero local dev paths or localhost refs in dist/
function scanDir(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      scanDir(full);
    } else if (/\.(html|js|css|json)$/i.test(entry.name)) {
      const text = fs.readFileSync(full, 'utf8');
      assert.ok(!text.includes('/app/applet'), `Found /app/applet in ${path.relative(rootDir, full)}`);
      assert.ok(!/localhost:3000|127\.0\.0\.1:3000/.test(text), `Found localhost dev URL in ${path.relative(rootDir, full)}`);
    }
  }
}
scanDir(distDir);

// 7. electron-builder.yml defines shared NSIS + Portable x64 targets
assert.ok(fs.existsSync(builderConfigPath), 'Missing electron-builder.yml');
const builderCfg = fs.readFileSync(builderConfigPath, 'utf8');
assert.ok(/appId:\s*com\.teac144\.autonomo/.test(builderCfg), 'electron-builder.yml missing appId');
assert.ok(/productName:\s*TEAC 144 Autónomo/.test(builderCfg), 'electron-builder.yml missing productName');
assert.ok(/target:\s*nsis/.test(builderCfg), 'electron-builder.yml missing nsis target');
assert.ok(/target:\s*portable/.test(builderCfg), 'electron-builder.yml missing portable target');
assert.ok(/artifactName:\s*TEAC144_SETUP\.exe/.test(builderCfg), 'electron-builder.yml missing TEAC144_SETUP.exe');
assert.ok(/artifactName:\s*TEAC144_PORTABLE\.exe/.test(builderCfg), 'electron-builder.yml missing TEAC144_PORTABLE.exe');
assert.ok(/- dist\/\*\*\/\*/.test(builderCfg), 'electron-builder.yml must include dist/**/*');
assert.ok(/- desktop\/dist\/\*\*\/\*/.test(builderCfg), 'electron-builder.yml must include desktop/dist/**/*');
assert.ok(/asarUnpack:[\s\S]*desktop\/dist\/asioDspWorker\.cjs/.test(builderCfg), 'electron-builder.yml must unpack desktop/dist/asioDspWorker.cjs');
const x64Matches = builderCfg.match(/- x64/g) || [];
assert.ok(x64Matches.length >= 2, 'Both nsis and portable targets must explicitly specify x64');

console.log('[verify-desktop] OK:', JSON.stringify({
  version: pkg.version,
  main: pkg.main,
  teacWorklet,
  loopbackWorklet,
  targets: ['nsis:x64 (TEAC144_SETUP.exe)', 'portable:x64 (TEAC144_PORTABLE.exe)'],
  security: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  devPathsInDist: 0,
}));
