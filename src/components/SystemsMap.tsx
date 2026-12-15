import { useMemo } from 'react';
import { LINKS, PARTS, SUBSYSTEMS, SUBSYSTEM_LABEL, linkedIdsOf, type Part } from '../store/catalog';
import { useShowroom } from '../store/useShowroom';

/** Schematic geometry in SVG user units; the drawing scales to the panel width. */
const WIDTH = 400;
const NODE_W = 152;
const NODE_H = 24;
const ROW = 30;
const HEADER = 30;
const COLUMN_X = [30, WIDTH - 30 - NODE_W] as const;
const LABEL_CHARS = 25;

interface Node {
  part: Part;
  column: 0 | 1;
  x: number;
  y: number;
}

interface Layout {
  nodes: Map<string, Node>;
  headers: { label: string; count: number; y: number }[];
  height: number;
}

/** Sub-assemblies stacked top to bottom, each a two-column grid of its parts in catalog order. */
function buildLayout(): Layout {
  const nodes = new Map<string, Node>();
  const headers: Layout['headers'] = [];
  let y = 6;
  for (const subsystem of SUBSYSTEMS) {
    const parts = PARTS.filter((part) => part.subsystem === subsystem);
    headers.push({ label: SUBSYSTEM_LABEL[subsystem], count: parts.length, y: y + 15 });
    y += HEADER;
    parts.forEach((part, index) => {
      const column = (index % 2) as 0 | 1;
      nodes.set(part.id, { part, column, x: COLUMN_X[column], y: y + Math.floor(index / 2) * ROW });
    });
    y += Math.ceil(parts.length / 2) * ROW + 4;
  }
  return { nodes, headers, height: y + 4 };
}

const LAYOUT = buildLayout();

/** Links leave a node on its outer edge when both ends share a column, and cross the centre otherwise. */
function linkPath(from: Node, to: Node): string {
  const y1 = from.y + NODE_H / 2;
  const y2 = to.y + NODE_H / 2;
  if (from.column === to.column) {
    const outward = from.column === 0 ? -1 : 1;
    const x = from.column === 0 ? from.x : from.x + NODE_W;
    const bulge = outward * Math.min(26, 9 + Math.abs(y2 - y1) * 0.09);
    return `M${x},${y1} C${x + bulge},${y1} ${x + bulge},${y2} ${x},${y2}`;
  }
  const [left, right, ly, ry] = from.column === 0 ? [from, to, y1, y2] : [to, from, y2, y1];
  const x1 = left.x + NODE_W;
  const x2 = right.x;
  const mid = (x1 + x2) / 2;
  return `M${x1},${ly} C${mid},${ly} ${mid},${ry} ${x2},${ry}`;
}

function shortName(name: string): string {
  return name.length > LABEL_CHARS ? `${name.slice(0, LABEL_CHARS - 1).trimEnd()}…` : name;
}

/**
 * Mechanical systems map: every part grouped by sub-assembly, with one line per
 * interacting pair. It shares selection and hover with the 3D view in both directions.
 */
export function SystemsMap() {
  const open = useShowroom((state) => state.mapOpen);
  const selectedId = useShowroom((state) => state.selectedId);
  const hoveredId = useShowroom((state) => state.hoveredId);
  const activeSubsystems = useShowroom((state) => state.activeSubsystems);
  const select = useShowroom((state) => state.select);
  const hover = useShowroom((state) => state.hover);
  const toggleMap = useShowroom((state) => state.toggleMap);

  // The selected part's chain: its direct links, then the parts one further step out.
  const { direct, second } = useMemo(() => {
    const first = linkedIdsOf(selectedId);
    const next = new Set<string>();
    for (const id of first) for (const far of linkedIdsOf(id)) if (far !== selectedId && !first.has(far)) next.add(far);
    return { direct: first, second: next };
  }, [selectedId]);

  if (!open) return null;

  const choose = (id: string) => {
    hover(null);
    select(id);
    // On a narrow screen the map covers the 3D view, so get out of its way.
    if (window.innerWidth < 900) toggleMap();
  };

  const nodeState = (id: string): string => {
    if (id === selectedId) return 'selected';
    if (direct.has(id)) return 'direct';
    if (second.has(id)) return 'second';
    return selectedId ? 'rest' : 'idle';
  };

  const selected = selectedId ? LAYOUT.nodes.get(selectedId)?.part : undefined;

  return (
    <aside className="sysmap glass" aria-label="Mechanical systems map">
      <header className="sysmap__head">
        <div>
          <p className="eyebrow">Mechanical systems map</p>
          <p className="sysmap__sub">
            {selected
              ? `${selected.display_name}: ${direct.size} direct link${direct.size === 1 ? '' : 's'}, ${second.size} one step further`
              : `${PARTS.length} parts, ${LINKS.length} links. Select a part to trace its chain.`}
          </p>
        </div>
        <button type="button" className="drawer__close" onClick={toggleMap} aria-label="Close systems map (M)" title="Close (M)">
          ×
        </button>
      </header>

      <div className="sysmap__body">
        <svg viewBox={`0 0 ${WIDTH} ${LAYOUT.height}`} role="group" aria-label="Parts and their links">
          <g className="sysmap__links" aria-hidden="true">
            {LINKS.map(({ a, b }) => {
              const from = LAYOUT.nodes.get(a);
              const to = LAYOUT.nodes.get(b);
              if (!from || !to) return null;
              const touchesSelected = a === selectedId || b === selectedId;
              const touchesHover = a === hoveredId || b === hoveredId;
              const inChain = !touchesSelected && (direct.has(a) || direct.has(b)) && selectedId !== null;
              const state = touchesSelected ? 'selected' : touchesHover ? 'hover' : inChain ? 'second' : selectedId ? 'rest' : 'idle';
              return <path key={`${a}|${b}`} d={linkPath(from, to)} data-state={state} />;
            })}
          </g>

          {LAYOUT.headers.map(({ label, count, y }) => (
            <text key={label} className="sysmap__group" x={COLUMN_X[0]} y={y}>
              {label.toUpperCase()}
              <tspan dx="6">{count}</tspan>
            </text>
          ))}

          {[...LAYOUT.nodes.values()].map(({ part, x, y }) => (
            <g
              key={part.id}
              className="sysmap__node"
              data-state={nodeState(part.id)}
              data-hover={part.id === hoveredId || undefined}
              data-hidden={!activeSubsystems.includes(part.subsystem) || undefined}
              role="button"
              tabIndex={0}
              aria-pressed={part.id === selectedId}
              aria-label={`${part.display_name}, ${SUBSYSTEM_LABEL[part.subsystem]}`}
              onClick={() => choose(part.id)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  choose(part.id);
                }
              }}
              onMouseEnter={() => hover(part.id)}
              onMouseLeave={() => hover(null)}
              onFocus={() => hover(part.id)}
              onBlur={() => hover(null)}
            >
              <title>{part.display_name}</title>
              <rect x={x} y={y} width={NODE_W} height={NODE_H} rx={5} />
              <text x={x + 9} y={y + NODE_H / 2}>
                {shortName(part.display_name)}
              </text>
            </g>
          ))}
        </svg>
      </div>

      <footer className="sysmap__legend">
        <span data-key="selected">Selected</span>
        <span data-key="direct">Linked</span>
        <span data-key="second">One step further</span>
      </footer>
    </aside>
  );
}
