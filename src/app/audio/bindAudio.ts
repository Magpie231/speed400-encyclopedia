import { useShowroom } from '../../store/useShowroom';
import { drivetrainState } from '../drivetrain';
import { suspensionState } from '../kinematics';
import { audioEngine } from './AudioEngine';

const GESTURES = ['pointerdown', 'pointerup', 'keydown'] as const;
const HOVER_GAP_MS = 70;
const DETENT_GAP_MS = 55;
/** One detent every 5 % of explode travel. */
const DETENTS = 20;

/**
 * Connect the showroom state to sound. The context is created on the first pointer or
 * key press; hovering before that is silent. Returns a function that undoes the binding.
 */
export function bindAudio(): () => void {
  const level = () => {
    const { audioMuted, audioVolume } = useShowroom.getState();
    return audioMuted ? 0 : audioVolume;
  };

  const unlock = () => {
    // Only some events count as a user gesture (a touch counts on release, Escape never
    // does). Creating the context on any other event leaves it suspended with a console
    // warning, so wait for one the browser accepts.
    if (navigator.userActivation && !navigator.userActivation.isActive) return;
    const first = !audioEngine.unlocked;
    audioEngine.unlock();
    if (!first) return;
    const state = useShowroom.getState();
    audioEngine.setLevel(level());
    audioEngine.setIdle(state.engineIdle);
    audioEngine.setSuspension(state.demos.suspension);
    audioEngine.setDrivetrain(state.demos.drivetrain);
  };
  for (const type of GESTURES) window.addEventListener(type, unlock, true);
  audioEngine.setTravelSource(() => suspensionState.travel);
  audioEngine.setSpinSource(() => drivetrainState.speed);

  let lastHover = 0;
  let lastDetent = 0;
  const unsubscribe = useShowroom.subscribe((state, previous) => {
    if (state.audioMuted !== previous.audioMuted || state.audioVolume !== previous.audioVolume) audioEngine.setLevel(level());

    const now = performance.now();
    if (state.selectedId !== previous.selectedId && state.selectedId) audioEngine.select();
    else if (state.homeNonce !== previous.homeNonce) audioEngine.focusSweep();
    else if (state.hoveredId !== previous.hoveredId && state.hoveredId && state.hoveredId !== state.selectedId && now - lastHover > HOVER_GAP_MS) {
      lastHover = now;
      audioEngine.hover();
    }

    // The slider can report dozens of values a second; a detent sounds only when the
    // amount crosses a 5 % step, and never closer together than DETENT_GAP_MS.
    if (Math.round(state.explode * DETENTS) !== Math.round(previous.explode * DETENTS) && now - lastDetent > DETENT_GAP_MS) {
      lastDetent = now;
      audioEngine.detent();
    }

    // The sound starts with the key; the lights and instruments follow at its relay click.
    if (state.ignitionKey !== previous.ignitionKey) audioEngine.setIgnition(state.ignitionKey);
    if (state.demos.suspension !== previous.demos.suspension) audioEngine.setSuspension(state.demos.suspension);
    if (state.demos.drivetrain !== previous.demos.drivetrain) audioEngine.setDrivetrain(state.demos.drivetrain);
    if (state.engineIdle !== previous.engineIdle) audioEngine.setIdle(state.engineIdle);
  });

  return () => {
    unsubscribe();
    for (const type of GESTURES) window.removeEventListener(type, unlock, true);
  };
}
