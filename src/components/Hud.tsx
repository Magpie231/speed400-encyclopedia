import { useEffect, useRef } from 'react';
import { SUBSYSTEM_LABEL, getPart } from '../store/catalog';
import { useShowroom, type AssetSource } from '../store/useShowroom';
import { InspectionDrawer } from './InspectionDrawer';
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

  useEffect(place, [hoveredId]);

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

export function Hud() {
  const hasSelection = useShowroom((state) => state.selectedId !== null);
  const assetSource = useShowroom((state) => state.assetSource);
  const badge = SOURCE_BADGE[assetSource];

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') useShowroom.getState().select(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className={hasSelection ? 'hud has-selection' : 'hud'}>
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
      <InspectionDrawer />
      <HoverTag />
    </div>
  );
}
