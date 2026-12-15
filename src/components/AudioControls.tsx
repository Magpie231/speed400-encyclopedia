import { audioEngine } from '../app/audio/AudioEngine';
import { useShowroom } from '../store/useShowroom';

/** Idle Loop and Rev Blip. Used in the toolbar and in the drawer for the engine and silencer. */
export function EngineSoundButtons() {
  const engineIdle = useShowroom((state) => state.engineIdle);
  const setEngineIdle = useShowroom((state) => state.setEngineIdle);
  return (
    <div className="toolbar__row">
      <button
        type="button"
        role="switch"
        className="pill demo"
        aria-checked={engineIdle}
        title="Engine idling at 1,500 rpm, heard in the studio"
        onClick={() => setEngineIdle(!engineIdle)}
      >
        Idle Loop
      </button>
      <button type="button" className="pill" title="One rev: 1,500 to 6,800 rpm and back" onClick={() => audioEngine.revBlip()}>
        Rev Blip
      </button>
    </div>
  );
}

/** Mute, volume and the engine sounds: the toolbar's audio group. */
export function AudioControls() {
  const muted = useShowroom((state) => state.audioMuted);
  const volume = useShowroom((state) => state.audioVolume);
  const toggleMute = useShowroom((state) => state.toggleMute);
  const setVolume = useShowroom((state) => state.setVolume);
  const percent = Math.round(volume * 100);
  const silent = muted || volume === 0;

  return (
    <div className="toolbar__group">
      <p className="eyebrow">Sound</p>
      <div className="audio">
        <button type="button" className="pill" aria-pressed={silent} title="Mute or unmute (S)" onClick={toggleMute}>
          {silent ? 'Muted' : 'Sound on'}
        </button>
        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={muted ? 0 : percent}
          aria-label="Volume"
          aria-valuetext={muted ? 'Muted' : `${percent}%`}
          onChange={(event) => setVolume(Number(event.target.value) / 100)}
        />
      </div>
      <EngineSoundButtons />
    </div>
  );
}
