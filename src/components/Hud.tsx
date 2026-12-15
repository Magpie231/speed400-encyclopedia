import { useEffect, useRef, useState } from 'react';
import { bindAudio } from '../app/audio/bindAudio';
import { downloadSnapshot } from '../app/snapshot';
import { SUBSYSTEMS, SUBSYSTEM_LABEL, getPart } from '../store/catalog';
import { useShowroom, type AssetSource } from '../store/useShowroom';
import { InspectionDrawer } from './InspectionDrawer';
import { SystemsMap } from './SystemsMap';
import { Toolbar } from './Toolbar';

const SOURCE_BADGE: Record<AssetSource, { label: string; title: string; glb: boolean } | null> = {
  probing: null,
  proxy: {
    label: 'Dev proxy geometry',
    title: 'Placeholder volumes — no compiled .glb found in public/assets/models/ yet',
    glb: false,
  },
  mixed: {
    label: 'Partial models + proxy',
    title: 'Some sub-assembly .glb files are loaded; the rest are placeholder volumes',
    glb: false,
  },
  glb: { label: 'Production models', title: 'Compiled .glb assets loaded', glb: true },
};

/** Name tag that follows the cursor while a part is hovered in the 3D view. */
function HoverTag() {
  const hoveredId = useShowroom((state) => state.hoveredId);
  const selectedId = useShowroom((state) => state.selectedId);
  const tag = useRef<HTMLDivElement>(null);
  const pointer = useRef({ x: 0, y: 0, overCanvas: false });

  const place = () => {
    const el = tag.current;
    if (!el) return;
    const { x, y } = pointer.current;
    const flip = x + 18 + el.offsetWidth > window.innerWidth - 8;
    el.style.transform = `translate(${flip ? x - 14 - el.offsetWidth : x + 16}px, ${y + 18}px)`;
  };

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      pointer.current = {
        x: event.clientX,
        y: event.clientY,
        overCanvas: (event.target as HTMLElement | null)?.tagName === 'CANVAS',
      };
      place();
    };
    window.addEventListener('pointermove', onMove);
    return () => window.removeEventListener('pointermove', onMove);
  }, []);

  // Also after the selection changes: the tag is unmounted while its part is selected.
  useEffect(place, [hoveredId, selectedId]);

  const part = getPart(hoveredId);
  // Only for hovers in the 3D view (chip hovers already name the part), and not for the open part.
  if (!part || part.id === selectedId || !pointer.current.overCanvas) return null;

  return (
    <div className="hover-tag" ref={tag} role="tooltip">
      {part.display_name}
      <span>{SUBSYSTEM_LABEL[part.subsystem]}</span>
    </div>
  );
}

const PILL_LINGER_MS = 1800;

/** Photo mode's only control: a small pill that appears while the pointer moves, then fades again. */
function PhotoPill() {
  const setPhotoMode = useShowroom((state) => state.setPhotoMode);
  const [awake, setAwake] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let timer = 0;
    const wake = () => {
      setAwake(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setAwake(false), PILL_LINGER_MS);
    };
    // pointerdown as well: a tap on a touch screen produces no pointermove.
    window.addEventListener('pointermove', wake);
    window.addEventListener('pointerdown', wake);
    return () => {
      window.removeEventListener('pointermove', wake);
      window.removeEventListener('pointerdown', wake);
      window.clearTimeout(timer);
    };
  }, []);

  const capture = async () => {
    if (!(await downloadSnapshot())) return;
    setSaved(true);
    window.setTimeout(() => setSaved(false), 1600);
  };

  return (
    <div className="photo-pill" data-awake={awake || undefined} role="toolbar" aria-label="Photo mode">
      <button type="button" onClick={() => void capture()}>
        {saved ? 'Saved' : 'Capture PNG'}
      </button>
      <button type="button" onClick={() => setPhotoMode(false)}>
        <kbd>Esc</kbd> / <kbd>P</kbd> exit
      </button>
    </div>
  );
}

export function Hud() {
  const hasSelection = useShowroom((state) => state.selectedId !== null);
  const inTour = useShowroom((state) => state.tour !== null);
  const mapOpen = useShowroom((state) => state.mapOpen);
  const photoMode = useShowroom((state) => state.photoMode);
  const assetSource = useShowroom((state) => state.assetSource);
  const badge = SOURCE_BADGE[assetSource];

  useEffect(() => bindAudio(), []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const store = useShowroom.getState();
      // Escape backs out one layer at a time: photo mode, then the map, then the selection.
      if (event.key === 'Escape') {
        if (store.photoMode) return store.setPhotoMode(false);
        if (store.mapOpen && !store.selectedId) return store.toggleMap();
        return store.select(null);
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      // A held key must not flip a toggle back and forth; only tour stepping repeats.
      if (event.repeat && !event.key.startsWith('Arrow')) return;

      // Typing in the search box is never a shortcut; a focused slider keeps its arrow keys.
      const target = event.target as HTMLElement | null;
      const field = target?.tagName === 'INPUT' ? (target as HTMLInputElement).type : target?.isContentEditable ? 'text' : null;
      if (field && field !== 'range') return;

      const key = event.key.toLowerCase();
      const subsystem = SUBSYSTEMS[Number(key) - 1];
      if (subsystem) store.toggleSubsystem(subsystem);
      else if (key === 'e') store.toggleExplode();
      else if (key === 'x') store.toggleIsolate();
      else if (key === 'r') store.resetView();
      else if (key === 'm') {
        if (store.photoMode) store.setPhotoMode(false);
        store.toggleMap();
      } else if (key === 'p') store.setPhotoMode(!store.photoMode);
      else if (key === 's') store.toggleMute();
      else if (store.tour && !field && key === 'arrowright') store.stepTour(1);
      else if (store.tour && !field && key === 'arrowleft') store.stepTour(-1);
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div
      className={`hud${hasSelection ? ' has-selection' : ''}${inTour ? ' in-tour' : ''}${mapOpen ? ' map-open' : ''}${
        photoMode ? ' hud--photo' : ''
      }`}
    >
      {/* All panels fade out together in photo mode; `inert` also takes them out of the tab order. */}
      <div className="hud__chrome" inert={photoMode}>
      <header className="brand">
        <p className="eyebrow">3D Interactive Encyclopedia</p>
        <h1 className="brand__title">Triumph Speed 400</h1>
        {badge && (
          <span className={badge.glb ? 'brand__badge brand__badge--glb' : 'brand__badge'} title={badge.title}>
            {badge.label}
          </span>
        )}
      </header>

      <Toolbar />
      <SystemsMap />
      <InspectionDrawer />
      <HoverTag />
      </div>
      {photoMode && <PhotoPill />}
    </div>
  );
}
