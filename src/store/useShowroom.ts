import { create } from 'zustand';
import { SUBSYSTEMS, getPart, type Subsystem } from './catalog';

export type ViewMode = 'assembled' | 'exploded' | 'isolate';

/** Where the geometry on screen comes from. */
export type AssetSource = 'probing' | 'proxy' | 'mixed' | 'glb';

interface ShowroomState {
  selectedId: string | null;
  hoveredId: string | null;
  viewMode: ViewMode;
  activeSubsystems: readonly Subsystem[];
  turntable: boolean;
  assetSource: AssetSource;
  /** Bumped whenever the camera should (re)frame the current selection. */
  focusNonce: number;

  select: (id: string | null) => void;
  hover: (id: string | null) => void;
  setViewMode: (mode: ViewMode) => void;
  toggleSubsystem: (subsystem: Subsystem) => void;
  setTurntable: (on: boolean) => void;
  setAssetSource: (source: AssetSource) => void;
  resetView: () => void;
}

/** Deep link: `?part=PART_...&view=exploded|isolate` opens straight onto a part. */
function initialFromUrl(): Pick<ShowroomState, 'selectedId' | 'viewMode'> {
  const params = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
  const view = params.get('view');
  return {
    selectedId: getPart(params.get('part'))?.id ?? null,
    viewMode: view === 'exploded' || view === 'isolate' ? view : 'assembled',
  };
}

export const useShowroom = create<ShowroomState>((set, get) => ({
  hoveredId: null,
  ...initialFromUrl(),
  activeSubsystems: SUBSYSTEMS,
  turntable: false,
  assetSource: 'probing',
  focusNonce: 0,

  select: (id) => {
    const part = getPart(id);
    if (id && !part) return;
    const { activeSubsystems, focusNonce } = get();
    set({
      selectedId: part ? part.id : null,
      focusNonce: focusNonce + 1,
      // Selecting a part from search or a chip re-enables its subsystem.
      activeSubsystems:
        part && !activeSubsystems.includes(part.subsystem)
          ? SUBSYSTEMS.filter((s) => s === part.subsystem || activeSubsystems.includes(s))
          : activeSubsystems,
    });
  },

  hover: (id) => {
    if (get().hoveredId !== id) set({ hoveredId: id });
  },

  setViewMode: (viewMode) => set({ viewMode, focusNonce: get().focusNonce + 1 }),

  toggleSubsystem: (subsystem) => {
    const { activeSubsystems, selectedId } = get();
    const next = activeSubsystems.includes(subsystem)
      ? activeSubsystems.filter((s) => s !== subsystem)
      : SUBSYSTEMS.filter((s) => s === subsystem || activeSubsystems.includes(s));
    const selected = getPart(selectedId);
    set({
      activeSubsystems: next,
      // A hidden part cannot stay selected.
      selectedId: selected && !next.includes(selected.subsystem) ? null : selectedId,
    });
  },

  setTurntable: (turntable) => set({ turntable }),
  setAssetSource: (assetSource) => set({ assetSource }),
  resetView: () => set({ selectedId: null, focusNonce: get().focusNonce + 1 }),
}));
