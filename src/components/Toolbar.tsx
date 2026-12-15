import { SUBSYSTEMS, SUBSYSTEM_LABEL } from '../store/catalog';
import { downloadSnapshot } from '../app/snapshot';
import { DEMOS } from '../store/demos';
import { AudioControls } from './AudioControls';
import { useShowroom, type ViewMode } from '../store/useShowroom';
import { SearchBox } from './SearchBox';
import { TourPanel } from './TourPanel';

const VIEW_MODES: { mode: ViewMode; label: string; hint: string }[] = [
  { mode: 'assembled', label: 'Assembled', hint: 'The bike as built' },
  { mode: 'exploded', label: 'Exploded', hint: 'Parts spread along their explode vectors (E)' },
  { mode: 'isolate', label: 'Isolate', hint: 'X-ray everything except the selected part and its neighbours (X)' },
];

export function Toolbar() {
  const activeSubsystems = useShowroom((state) => state.activeSubsystems);
  const viewMode = useShowroom((state) => state.viewMode);
  const explode = useShowroom((state) => state.explode);
  const demos = useShowroom((state) => state.demos);
  const demoReady = useShowroom((state) => state.demoReady);
  const ignitionKey = useShowroom((state) => state.ignitionKey);
  const drivetrainSpin = useShowroom((state) => state.drivetrainSpin);
  const switches = { ignition: ignitionKey, drivetrain: drivetrainSpin, suspension: demos.suspension };
  const turntable = useShowroom((state) => state.turntable);
  const toggleSubsystem = useShowroom((state) => state.toggleSubsystem);
  const setViewMode = useShowroom((state) => state.setViewMode);
  const setExplode = useShowroom((state) => state.setExplode);
  const toggleDemo = useShowroom((state) => state.toggleDemo);
  const setTurntable = useShowroom((state) => state.setTurntable);
  const resetView = useShowroom((state) => state.resetView);
  const toggleMap = useShowroom((state) => state.toggleMap);
  const setPhotoMode = useShowroom((state) => state.setPhotoMode);

  return (
    <nav className="toolbar glass" aria-label="Showroom controls">
      <SearchBox />

      {/* Everything below scrolls when the viewport is too short for the whole panel. */}
      <div className="toolbar__scroll">
      <div className="toolbar__row" role="group" aria-label="Show sub-assemblies">
        {SUBSYSTEMS.map((subsystem, index) => (
          <button
            key={subsystem}
            type="button"
            className="pill"
            title={`Show or hide (${index + 1})`}
            aria-pressed={activeSubsystems.includes(subsystem)}
            onClick={() => toggleSubsystem(subsystem)}
          >
            {SUBSYSTEM_LABEL[subsystem]}
          </button>
        ))}
      </div>

      <div className="segmented" role="radiogroup" aria-label="View mode">
        {VIEW_MODES.map(({ mode, label, hint }) => (
          <button
            key={mode}
            type="button"
            role="radio"
            aria-checked={viewMode === mode}
            title={hint}
            onClick={() => setViewMode(mode)}
          >
            {label}
          </button>
        ))}
      </div>

      <label className="explode">
        <span className="eyebrow">Explode</span>
        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={Math.round(explode * 100)}
          aria-valuetext={`${Math.round(explode * 100)}%`}
          onChange={(event) => setExplode(Number(event.target.value) / 100)}
        />
        <output>{Math.round(explode * 100)}%</output>
      </label>

      <TourPanel />

      <div className="toolbar__group toolbar__group--demos">
        <p className="eyebrow">Kinematic demos</p>
        <div className="toolbar__row">
          {DEMOS.map(({ key, label, hint }) => (
            <button
              key={key}
              type="button"
              role="switch"
              className={demoReady[key] ? 'pill demo' : 'pill demo demo--pending'}
              aria-checked={switches[key]}
              title={demoReady[key] ? hint : `${hint}. No animation rig is loaded yet, so only its sound plays.`}
              onClick={() => toggleDemo(key)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <AudioControls />

      <p className="keys" aria-label="Keyboard shortcuts">
        <kbd>1</kbd>–<kbd>5</kbd> sub-assemblies <kbd>E</kbd> explode <kbd>X</kbd> x-ray <kbd>M</kbd> map <kbd>P</kbd> photo <kbd>S</kbd> sound{' '}
        <kbd>R</kbd> reset <kbd>/</kbd> search
      </p>

      <div className="toolbar__row">
        <button type="button" className="pill" title="Parts and their links as a schematic (M)" onClick={toggleMap}>
          Systems map
        </button>
        <button type="button" className="pill" title="Hide every panel for a clear view (P)" onClick={() => setPhotoMode(true)}>
          Photo mode
        </button>
        <button type="button" className="pill" title="Save the 3D view as a PNG, without the panels" onClick={() => void downloadSnapshot()}>
          Capture PNG
        </button>
      </div>

      <div className="toolbar__foot">
        <button type="button" className="link-btn" aria-pressed={turntable} onClick={() => setTurntable(!turntable)}>
          {turntable ? 'Stop turntable' : 'Turntable'}
        </button>
        <button type="button" className="link-btn" title="Clear the selection and return the camera home (R)" onClick={resetView}>
          Reset view
        </button>
      </div>
      </div>
    </nav>
  );
}
