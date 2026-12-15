// Desktop shell for the Speed 400 encyclopedia: serves the Vite build (dist/) to one window.
//
// The build is served from app://speed400/ rather than file://, because fetch() and
// workers do not work from file:// pages. Relative URLs in the page (the build uses
// base './') then resolve exactly as they do under `vite preview`.
const { app, BrowserWindow, net, protocol, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const TITLE = 'Triumph Speed 400 — 3D Interactive Encyclopedia';
const DIST = path.join(__dirname, '..', 'dist');
const ORIGIN = 'app://speed400';
/** Set to a file path to run the self-test: load, exercise the viewer, write a JSON report, quit. */
const SMOKE_REPORT = process.env.SPEED400_SMOKE;

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } },
]);

// Native Wayland where the session offers it, X11 otherwise.
app.commandLine.appendSwitch('ozone-platform-hint', 'auto');
app.commandLine.appendSwitch('enable-features', 'WaylandWindowDecorations');
// The viewer needs WebGL 2; do not let a conservative driver blocklist drop it to software.
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('enable-gpu-rasterization');

function serveDist() {
  protocol.handle('app', async (request) => {
    const { pathname } = new URL(request.url);
    const relative = decodeURIComponent(pathname === '/' ? '/index.html' : pathname);
    const file = path.normalize(path.join(DIST, relative));
    if (!file.startsWith(DIST + path.sep)) return new Response(null, { status: 403 });
    try {
      return await net.fetch(pathToFileURL(file).toString());
    } catch {
      return new Response(null, { status: 404 });
    }
  });
}

const isExternal = (url) => /^https?:/i.test(url);

function createWindow() {
  const window = new BrowserWindow({
    width: 1600,
    height: 960,
    minWidth: 960,
    minHeight: 600,
    title: TITLE,
    backgroundColor: '#0b0f1a',
    autoHideMenuBar: true,
    show: !SMOKE_REPORT || process.env.SPEED400_SMOKE_SHOW === '1',
    // The self-test runs in a hidden window, which must keep rendering.
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: !SMOKE_REPORT },
  });
  window.setMenuBarVisibility(false);

  // Source and price links open in the system browser, never inside the app.
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (isExternal(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith(ORIGIN)) return;
    event.preventDefault();
    if (isExternal(url)) void shell.openExternal(url);
  });

  void window.loadURL(`${ORIGIN}/index.html${SMOKE_REPORT ? '?smoke' : ''}`);
  if (SMOKE_REPORT) void smokeTest(window);
  return window;
}

/** Self-test for CI and release checks. The page exposes `window.__speed400` when loaded with ?smoke. */
async function smokeTest(window) {
  const contents = window.webContents;
  const messages = [];
  contents.on('console-message', (details) => {
    if (details.level === 'warning' || details.level === 'error') messages.push(`${details.level}: ${details.message}`);
  });
  contents.on('render-process-gone', (_event, details) => messages.push(`error: renderer gone (${details.reason})`));
  const failed = [];
  let studioLighting = false;
  contents.session.webRequest.onCompleted((details) => {
    if (details.url.endsWith('.exr') && details.statusCode === 200) studioLighting = true;
    // The viewer probes for an optional single-file model first; its absence is expected.
    if (details.statusCode >= 400 && !details.url.endsWith('/speed400_master.glb')) failed.push(`${details.statusCode} ${details.url}`);
  });

  const run = (code) => contents.executeJavaScript(`(async () => { ${code} })()`, true);
  const report = { ok: false, title: '', messages, failedRequests: failed };
  try {
    await new Promise((resolve) => contents.once('did-finish-load', resolve));
    report.title = window.getTitle();
    const helpers = `
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const app = () => window.__speed400;
      const compiled = () => [...app().partRegistry.values()].filter((p) => p.compiled).length;
      const click = (label) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === label).click();
      const state = () => app().useShowroom.getState();
    `;
    await run(`${helpers}
      for (let i = 0; i < 240 && !(app() && compiled() === 33 && state().assetSource === 'glb'); i++) await sleep(500);
      await sleep(4000);
    `);
    // A fresh call: each one counts as a user gesture, which unlocking audio needs.
    report.viewer = await run(`${helpers}
      const out = { parts: app().partRegistry.size, compiled: compiled(), assetSource: state().assetSource };
      out.gl = document.querySelector('canvas').getContext('webgl2') ? 'webgl2' : 'unknown';
      out.badge = document.querySelector('.brand__badge')?.textContent ?? '';

      // Audio: a key press unlocks it, then the idle loop must produce signal.
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift' }));
      const audio = app().audioEngine;
      for (let i = 0; i < 40 && audio.buffers.size < 10; i++) await sleep(250);
      out.audioState = audio.ctx?.state ?? 'none';
      out.soundsDecoded = audio.buffers.size;
      const analyser = audio.ctx.createAnalyser();
      analyser.fftSize = 16384;
      audio.master.connect(analyser);
      click('Idle Loop');
      await sleep(1200);
      const data = new Float32Array(analyser.fftSize);
      analyser.getFloatTimeDomainData(data);
      out.idleRmsDb = Math.round(10 * Math.log10(data.reduce((sum, v) => sum + v * v, 0) / data.length + 1e-12) * 10) / 10;
      click('Idle Loop');

      state().select('PART_ENGINE_CYLINDER_HEAD_FINS');
      await sleep(800);
      state().setViewMode('exploded');
      await sleep(1200);
      state().setViewMode('isolate');
      await sleep(1200);
      state().setViewMode('assembled');
      for (const demo of ['Ignition Key-On', 'Suspension Travel', 'Drivetrain Spin']) click(demo);
      await sleep(2500);
      out.demos = { ...state().demos };
      out.demoReady = { ...state().demoReady };
      const wheel = app().partRegistry.get('PART_WHEEL_REAR_17_ALLOY').object.rotation.x;
      let frames = 0;
      const count = () => { frames++; requestAnimationFrame(count); };
      requestAnimationFrame(count);
      await sleep(1000);
      out.framesPerSecond = frames;
      out.wheelTurning = app().partRegistry.get('PART_WHEEL_REAR_17_ALLOY').object.rotation.x !== wheel;
      for (const demo of ['Ignition Key-On', 'Suspension Travel', 'Drivetrain Spin']) click(demo);
      state().select(null);
      await sleep(1500);
      return out;
    `);
    if (process.env.SPEED400_SMOKE_SHOT) fs.writeFileSync(process.env.SPEED400_SMOKE_SHOT, (await contents.capturePage()).toPNG());
    const v = report.viewer;
    v.studioLightingLoaded = studioLighting;
    report.ok =
      v.compiled === 33 && v.assetSource === 'glb' && v.soundsDecoded === 10 && v.audioState === 'running' &&
      v.idleRmsDb > -60 && v.wheelTurning && messages.filter((m) => m.startsWith('error')).length === 0 && failed.length === 0;
  } catch (error) {
    messages.push(`error: self-test threw: ${error && error.message}`);
  }
  fs.writeFileSync(SMOKE_REPORT, JSON.stringify(report, null, 2));
  app.exit(report.ok ? 0 : 1);
}

app.whenReady().then(() => {
  serveDist();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => app.quit());
