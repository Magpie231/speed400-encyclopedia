import { create } from 'zustand';
import { SUBSYSTEMS, getPart, type Subsystem } from './catalog';
import { getTour } from './tours';

export type ViewMode = 'assembled' | 'exploded' | 'isolate';

export const DEMO_KEYS = ['ignition', 'drivetrain', 'suspension'] as const;
export type DemoKey = (typeof DEMO_KEYS)[number];
type DemoFlags = Readonly<Record<DemoKey, boolean>>;
const NO_DEMOS: DemoFlags = { ignition: false, drivetrain: false, suspension: false };

/** Where the geometry on screen comes from. */
export type AssetSource = 'probing' | 'proxy' | 'mixed' | 'glb';

interface ShowroomState {
  selectedId: string | null;
  hoveredId: string | null;
  viewMode: ViewMode;
  /** Explode amount, 0 (assembled) to 1 (fully exploded). Above 0 the view mode is 'exploded'. */
  explode: number;
  activeSubsystems: readonly Subsystem[];
  turntable: boolean;
  assetSource: AssetSource;
  /** Bumped whenever the camera should (re)frame the current selection. */
  focusNonce: number;
  /** Bumped when the camera should also return to its home angle. */
  homeNonce: number;
  /** The guided tour in progress, if any. */
  tour: { id: string; step: number } | null;
  tourRestore: { viewMode: ViewMode; explode: number } | null;
  /** Kinematic demo toggles (see demos.ts). */
  demos: DemoFlags;
  /** Which demos have an animation driver registered. */
  demoReady: DemoFlags;
  /**
   * Ignition key position. `demos.ignition` (the electrics, which the lighting and
   * instrument rig follows) comes on a moment after the key, at the relay click.
   */
  ignitionKey: boolean;
  /**
   * Drivetrain Spin switch. `demos.drivetrain` stays false: the pipeline's built-in driver
   * reads that flag and would spin the gear at a fixed speed with no run-up, on top of the
   * viewer's own driver (src/app/runningGearDriver.ts).
   */
  drivetrainSpin: boolean;
  /** The mechanical systems map panel. */
  mapOpen: boolean;
  /** Photo mode: every HUD panel hidden, no selection accents. */
  photoMode: boolean;
  /** Sound: mute and master volume (0..1) are remembered between visits. */
  audioMuted: boolean;
  audioVolume: number;
  /** The engine idle loop is playing. */
  engineIdle: boolean;

  select: (id: string | null) => void;
  hover: (id: string | null) => void;
  setViewMode: (mode: ViewMode) => void;
  setExplode: (amount: number) => void;
  toggleExplode: () => void;
  toggleIsolate: () => void;
  startTour: (id: string) => void;
  /** Move the tour by `delta` steps (clamped to its ends). */
  stepTour: (delta: number) => void;
  endTour: () => void;
  toggleDemo: (key: DemoKey) => void;
  toggleMap: () => void;
  toggleMute: () => void;
  setVolume: (volume: number) => void;
  setEngineIdle: (on: boolean) => void;
  setPhotoMode: (on: boolean) => void;
  setDemoReady: (key: DemoKey, ready: boolean) => void;
  toggleSubsystem: (subsystem: Subsystem) => void;
  setTurntable: (on: boolean) => void;
  setAssetSource: (source: AssetSource) => void;
  resetView: () => void;
}

/** Deep link: `?part=PART_...&view=exploded|isolate&explode=0..100` opens straight onto a part. */
function initialFromUrl(): Pick<ShowroomState, 'selectedId' | 'viewMode' | 'explode'> {
  const params = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
  const view = params.get('view');
  const percent = Number(params.get('explode'));
  const explode =
    view === 'isolate' ? 0 : percent > 0 ? Math.min(percent, 100) / 100 : view === 'exploded' ? 1 : 0;
  return {
    selectedId: getPart(params.get('part'))?.id ?? null,
    viewMode: explode > 0 ? 'exploded' : view === 'isolate' ? 'isolate' : 'assembled',
    explode,
  };
}

/**
 * Time from turning the key to the electrics coming alive. `ignition_key_on` spends this
 * long on the key barrel before its relay click (0.42 s in scripts/audio/build_sfx.py), so
 * the DRL sweep, LCD and needle self-test start on that click. A real recording dropped
 * into src/app/audio/assets/real/ should put its relay click at the same time.
 */
export const IGNITION_RELAY_DELAY_MS = 420;
let relayTimer = 0;

/** State changes that end a running tour and put the view back as it was before it. */
function leaveTour(state: ShowroomState): Partial<ShowroomState> {
  return state.tour ? { tour: null, tourRestore: null, ...(state.tourRestore ?? {}) } : {};
}

const AUDIO_KEY = 'speed400.audio';

function storedAudio(): Pick<ShowroomState, 'audioMuted' | 'audioVolume'> {
  try {
    const saved = JSON.parse(localStorage.getItem(AUDIO_KEY) ?? '{}') as { muted?: unknown; volume?: unknown };
    const volume = typeof saved.volume === 'number' && saved.volume >= 0 && saved.volume <= 1 ? saved.volume : 0.8;
    return { audioMuted: saved.muted === true, audioVolume: volume };
  } catch {
    return { audioMuted: false, audioVolume: 0.8 };
  }
}

function storeAudio(muted: boolean, volume: number): void {
  try {
    localStorage.setItem(AUDIO_KEY, JSON.stringify({ muted, volume }));
  } catch {
    // Storage can be unavailable (private browsing); the setting then lasts for this visit only.
  }
}

export const useShowroom = create<ShowroomState>((set, get) => ({
  hoveredId: null,
  ...initialFromUrl(),
  activeSubsystems: SUBSYSTEMS,
  turntable: false,
  assetSource: 'probing',
  focusNonce: 0,
  homeNonce: 0,
  tour: null,
  tourRestore: null,
  demos: NO_DEMOS,
  demoReady: NO_DEMOS,
  ignitionKey: false,
  drivetrainSpin: false,
  mapOpen: false,
  photoMode: false,
  ...storedAudio(),
  engineIdle: false,

  select: (id) => {
    const part = getPart(id);
    if (id && !part) return;
    const { activeSubsystems, focusNonce } = get();
    set({
      // A tour is about its current part: clearing the selection ends it.
      ...(part ? {} : leaveTour(get())),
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

  setViewMode: (viewMode) =>
    set({ viewMode, explode: viewMode === 'exploded' ? 1 : 0, focusNonce: get().focusNonce + 1 }),

  setExplode: (amount) => {
    const explode = Math.min(Math.max(Number.isFinite(amount) ? amount : 0, 0), 1);
    const { viewMode } = get();
    // The camera follows `explode` directly, so no focus bump is needed per slider tick.
    set({ explode, viewMode: explode > 0 ? 'exploded' : viewMode === 'exploded' ? 'assembled' : viewMode });
  },

  toggleExplode: () => get().setViewMode(get().explode > 0 ? 'assembled' : 'exploded'),
  toggleIsolate: () => get().setViewMode(get().viewMode === 'isolate' ? 'assembled' : 'isolate'),

  startTour: (id) => {
    const tour = getTour(id);
    if (!tour) return;
    const { viewMode, explode, tourRestore } = get();
    // Tours run assembled with everything but the current part and its neighbours X-rayed.
    set({ tour: { id: tour.id, step: 0 }, tourRestore: tourRestore ?? { viewMode, explode }, viewMode: 'isolate', explode: 0 });
    get().select(tour.steps[0].part_id);
  },

  stepTour: (delta) => {
    const current = get().tour;
    const tour = getTour(current?.id);
    if (!current || !tour) return;
    const step = Math.min(Math.max(current.step + delta, 0), tour.steps.length - 1);
    set({ tour: { id: tour.id, step } });
    get().select(tour.steps[step].part_id);
  },

  endTour: () => {
    if (!get().tour) return;
    set({ ...leaveTour(get()), focusNonce: get().focusNonce + 1 });
  },

  toggleMute: () => {
    // Volume zero counts as muted: the toggle then restores sound, not a second kind of silence.
    const silent = get().audioMuted || get().audioVolume === 0;
    const audioMuted = !silent;
    const audioVolume = get().audioVolume || 0.8;
    storeAudio(audioMuted, audioVolume);
    set({ audioMuted, audioVolume });
  },
  setVolume: (volume) => {
    const audioVolume = Math.min(Math.max(Number.isFinite(volume) ? volume : 0, 0), 1);
    // Moving the slider off zero is a clear request for sound.
    const audioMuted = audioVolume === 0 ? get().audioMuted : false;
    storeAudio(audioMuted, audioVolume);
    set({ audioVolume, audioMuted });
  },
  setEngineIdle: (engineIdle) => set({ engineIdle }),
  toggleMap: () => set({ mapOpen: !get().mapOpen, focusNonce: get().focusNonce + 1 }),
  setPhotoMode: (photoMode) => set({ photoMode, focusNonce: get().focusNonce + 1 }),
  toggleDemo: (key) => {
    if (key === 'drivetrain') return set({ drivetrainSpin: !get().drivetrainSpin });
    if (key !== 'ignition') return set({ demos: { ...get().demos, [key]: !get().demos[key] } });
    // Key first, electrics at the relay click; key off kills both at once.
    window.clearTimeout(relayTimer);
    const ignitionKey = !get().ignitionKey;
    if (!ignitionKey) return set({ ignitionKey, demos: { ...get().demos, ignition: false } });
    set({ ignitionKey });
    relayTimer = window.setTimeout(() => {
      if (get().ignitionKey) set({ demos: { ...get().demos, ignition: true } });
    }, IGNITION_RELAY_DELAY_MS);
  },
  setDemoReady: (key, ready) => {
    if (get().demoReady[key] !== ready) set({ demoReady: { ...get().demoReady, [key]: ready } });
  },

  toggleSubsystem: (subsystem) => {
    const { activeSubsystems, selectedId } = get();
    const next = activeSubsystems.includes(subsystem)
      ? activeSubsystems.filter((s) => s !== subsystem)
      : SUBSYSTEMS.filter((s) => s === subsystem || activeSubsystems.includes(s));
    const selected = getPart(selectedId);
    set({
      activeSubsystems: next,
      // A hidden part cannot stay selected, and a tour cannot go on without its part.
      ...(selected && !next.includes(selected.subsystem) ? { ...leaveTour(get()), selectedId: null } : {}),
    });
  },

  setTurntable: (turntable) => set({ turntable }),
  setAssetSource: (assetSource) => set({ assetSource }),
  resetView: () =>
    set({ ...leaveTour(get()), selectedId: null, focusNonce: get().focusNonce + 1, homeNonce: get().homeNonce + 1 }),
}));
