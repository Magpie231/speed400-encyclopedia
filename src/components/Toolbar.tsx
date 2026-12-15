import { SUBSYSTEMS, SUBSYSTEM_LABEL } from '../store/catalog';
import { useShowroom, type ViewMode } from '../store/useShowroom';
import { SearchBox } from './SearchBox';

const VIEW_MODES: { mode: ViewMode; label: string; hint: string }[] = [
  { mode: 'assembled', label: 'Assembled', hint: 'The bike as built' },
  { mode: 'exploded', label: 'Exploded', hint: 'Parts spread along their explode vectors' },
  { mode: 'isolate', label: 'Isolate', hint: 'X-ray everything except the selected part and its neighbours' },
];

export function Toolbar() {
  const activeSubsystems = useShowroom((state) => state.activeSubsystems);
  const viewMode = useShowroom((state) => state.viewMode);
  const turntable = useShowroom((state) => state.turntable);
  const toggleSubsystem = useShowroom((state) => state.toggleSubsystem);
  const setViewMode = useShowroom((state) => state.setViewMode);
  const setTurntable = useShowroom((state) => state.setTurntable);
  const resetView = useShowroom((state) => state.resetView);

  return (
    <nav className="toolbar glass" aria-label="Showroom controls">
      <SearchBox />

      <div className="toolbar__row" role="group" aria-label="Show sub-assemblies">
        {SUBSYSTEMS.map((subsystem) => (
          <button
            key={subsystem}
            type="button"
            className="pill"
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

      <div className="toolbar__foot">
        <button type="button" className="link-btn" aria-pressed={turntable} onClick={() => setTurntable(!turntable)}>
          {turntable ? 'Stop turntable' : 'Turntable'}
        </button>
        <button type="button" className="link-btn" onClick={resetView}>
          Reset view
        </button>
      </div>
    </nav>
  );
}
