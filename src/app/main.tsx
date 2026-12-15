import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../components/hud.css';
import { createViewerDriver } from '../shaders/fx/viewerDriver.mjs';
import { App } from './App';
import { setPartVisualDriver } from './partVisuals';

// Selection rim, scan sweep and X-ray ghost come from the asset pipeline's shader.
// Registered before the first parts scan, as the driver requires.
setPartVisualDriver(createViewerDriver());

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
