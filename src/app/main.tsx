import { StrictMode } from 'react';
import { setConsoleFunction } from 'three';
import { createRoot } from 'react-dom/client';
import '../components/hud.css';
import { createViewerDriver } from '../shaders/fx/viewerDriver.mjs';
import { useShowroom } from '../store/useShowroom';
import { App } from './App';
import { audioEngine } from './audio/AudioEngine';
import { partRegistry } from './partRegistry';
import { setPartVisualDriver } from './partVisuals';

// Selection rim, scan sweep and X-ray ghost come from the asset pipeline's shader.
// Registered before the first parts scan, as the driver requires.
setPartVisualDriver(createViewerDriver());

// @react-three/fiber 9 still constructs a THREE.Clock, which three r183+ reports as
// deprecated on every start. Nothing in this app can act on that, so that one message
// is dropped; every other three.js log, warning and error passes through unchanged.
setConsoleFunction((level, message, ...rest) => {
  if (level === 'warn' && typeof message === 'string' && message.startsWith('THREE.Clock: This module has been deprecated')) return;
  console[level](message, ...rest);
});

// Self-test hook for the desktop app (electron/main.cjs loads the page with ?smoke).
if (new URLSearchParams(location.search).has('smoke')) {
  Object.assign(window, { __speed400: { partRegistry, audioEngine, useShowroom } });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
