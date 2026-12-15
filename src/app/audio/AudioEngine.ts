/**
 * Showroom sound. Every sound is a pre-rendered file (see scripts/audio/build_sfx.py);
 * this module only plays, mixes and modulates them. No oscillators are used.
 *
 *   ui one-shots ───────────────────────────────┐
 *   engine + mechanical ─┬─ dry ────────────────┼─ master ─ output
 *                        └─ room convolver ─ wet┘
 *
 * The AudioContext is created by `unlock()`, which must be called from a user
 * gesture. Until then every method is a no-op, so nothing can trip a browser's
 * autoplay policy.
 */

export const SOUNDS = [
  'tr400_idle_loop',
  'tr400_rev_blip',
  'ignition_key_on',
  'susp_fork_damping',
  'drivetrain_xring_spin',
  'ui_hover',
  'ui_select',
  'ui_explode_detent',
  'ui_focus_sweep',
  'studio_room_ir',
] as const;
export type SoundName = (typeof SOUNDS)[number];

const stem = (path: string) => path.slice(path.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '');
const byStem = (modules: Record<string, string>) =>
  Object.fromEntries(Object.entries(modules).map(([path, url]) => [stem(path), url]));

const SYNTHESISED = byStem(import.meta.glob<string>('./assets/*.ogg', { eager: true, query: '?url', import: 'default' }));
/** Real recordings: a file in assets/real/ replaces the synthesised sound of the same name. */
const RECORDED = byStem(
  import.meta.glob<string>('./assets/real/*.{ogg,opus,wav,flac,mp3,m4a}', { eager: true, query: '?url', import: 'default' }),
);

export function soundUrl(name: SoundName): string | undefined {
  return RECORDED[name] ?? SYNTHESISED[name];
}

/** Which sounds are currently served from assets/real/. */
export const recordedSounds: readonly SoundName[] = SOUNDS.filter((name) => name in RECORDED);

/** Mix levels. The sustained files are all mastered to -16 LUFS, so these are the balance. */
const LEVEL = {
  idle: 0.5,
  blip: 0.62,
  ignition: 0.4,
  fork: 0.3,
  chain: 0.3,
  hover: 0.22,
  select: 0.5,
  detent: 0.34,
  sweep: 0.3,
  roomDry: 0.85,
  roomWet: 0.32,
} as const;

/** Peak rate of change of the suspension demo's travel fraction, per second (cosine cycle of 3.2 s). */
const SUSPENSION_PEAK_SPEED = Math.PI / 3.2;

interface Loop {
  source: AudioBufferSourceNode;
  gain: GainNode;
  filter?: BiquadFilterNode;
}

class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private ui!: GainNode;
  private room!: GainNode;
  private buffers = new Map<SoundName, AudioBuffer>();
  private loops = new Map<SoundName, Loop>();
  private oneShots = new Map<SoundName, { source: AudioBufferSourceNode; gain: GainNode }>();
  private level = 1;

  // What should be sounding. Kept separately so it applies as soon as the files are decoded.
  private idleOn = false;
  private suspensionOn = false;
  private drivetrainOn = false;
  private idleDuckedUntil = 0;

  private forkSpeed = 0;
  private lastTravel = 0;
  private lastTick = 0;
  private frame = 0;
  private readTravel: () => number = () => 0;
  private readSpin: () => number = () => 0;

  get unlocked(): boolean {
    return this.ctx !== null;
  }

  /** Create the context and start decoding. Call from a pointer or key event handler. */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended' && !document.hidden) void this.ctx.resume();
      return;
    }
    const Context = window.AudioContext;
    if (!Context) return;
    const ctx = new Context({ latencyHint: 'interactive' });
    this.ctx = ctx;

    this.master = ctx.createGain();
    this.master.gain.value = this.level;
    this.master.connect(ctx.destination);

    this.ui = ctx.createGain();
    this.ui.connect(this.master);

    // Engine and mechanical sounds are placed in the studio: dry signal plus the room's reflections.
    this.room = ctx.createGain();
    const dry = ctx.createGain();
    dry.gain.value = LEVEL.roomDry;
    this.room.connect(dry).connect(this.master);
    const convolver = ctx.createConvolver();
    const wet = ctx.createGain();
    wet.gain.value = LEVEL.roomWet;

    for (const name of SOUNDS) {
      const url = soundUrl(name);
      if (!url) continue;
      fetch(url)
        .then((response) => response.arrayBuffer())
        .then((data) => ctx.decodeAudioData(data))
        .then((buffer) => {
          this.buffers.set(name, buffer);
          if (name === 'studio_room_ir') {
            convolver.buffer = buffer;
            this.room.connect(convolver).connect(wet).connect(this.master);
          }
          this.apply();
        })
        // A browser that cannot decode a file simply goes without that sound.
        .catch(() => undefined);
    }

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) void ctx.suspend();
      else void ctx.resume();
    });
  }

  /** Master level, 0 to 1. Mute is level 0. */
  setLevel(level: number): void {
    this.level = level;
    if (this.ctx) this.master.gain.setTargetAtTime(level, this.ctx.currentTime, 0.02);
  }

  /** Where the drivetrain's speed (0..1 of full spin) is read from each frame. */
  setSpinSource(read: () => number): void {
    this.readSpin = read;
  }

  /** Where the suspension demo's travel fraction (0..1) is read from each frame. */
  setTravelSource(read: () => number): void {
    this.readTravel = read;
  }

  // ------------------------------------------------------------------ one-shots
  private play(name: SoundName, level: number, bus: GainNode, rate = 1): AudioBufferSourceNode | null {
    const buffer = this.buffers.get(name);
    if (!this.ctx || !buffer || this.ctx.state !== 'running') return null;
    this.stop(name, 0.03);
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    const gain = this.ctx.createGain();
    gain.gain.value = level;
    source.connect(gain).connect(bus);
    source.start();
    const entry = { source, gain };
    this.oneShots.set(name, entry);
    source.onended = () => {
      gain.disconnect();
      if (this.oneShots.get(name) === entry) this.oneShots.delete(name);
    };
    return source;
  }

  private stop(name: SoundName, fade: number): void {
    const playing = this.oneShots.get(name);
    if (!this.ctx || !playing) return;
    this.oneShots.delete(name);
    playing.gain.gain.setTargetAtTime(0, this.ctx.currentTime, fade / 3);
    playing.source.stop(this.ctx.currentTime + fade);
  }

  hover(): void {
    this.play('ui_hover', LEVEL.hover, this.ui, 0.97 + Math.random() * 0.06);
  }

  select(): void {
    this.play('ui_select', LEVEL.select, this.ui);
    this.focusSweep();
  }

  focusSweep(): void {
    this.play('ui_focus_sweep', LEVEL.sweep, this.ui);
  }

  detent(): void {
    this.play('ui_explode_detent', LEVEL.detent, this.ui, 0.98 + Math.random() * 0.04);
  }

  setIgnition(on: boolean): void {
    if (on) this.play('ignition_key_on', LEVEL.ignition, this.room);
    else this.stop('ignition_key_on', 0.08);
  }

  /** One rev. The idle loop, if running, makes way for it and returns as the revs settle. */
  revBlip(): void {
    const source = this.play('tr400_rev_blip', LEVEL.blip, this.room);
    if (!source?.buffer || !this.ctx) return;
    this.idleDuckedUntil = this.ctx.currentTime + source.buffer.duration - 0.5;
    this.apply();
  }

  // ---------------------------------------------------------------------- loops
  setIdle(on: boolean): void {
    this.idleOn = on;
    this.apply();
  }

  setSuspension(on: boolean): void {
    this.suspensionOn = on;
    this.apply();
  }

  setDrivetrain(on: boolean): void {
    this.drivetrainOn = on;
    this.apply();
  }

  private loop(name: SoundName, filtered = false): Loop | null {
    const existing = this.loops.get(name);
    if (existing) return existing;
    const buffer = this.buffers.get(name);
    if (!this.ctx || !buffer) return null;
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    let filter: BiquadFilterNode | undefined;
    if (filtered) {
      filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.value = 0.6;
      source.connect(filter).connect(gain);
    } else {
      source.connect(gain);
    }
    gain.connect(this.room);
    source.start();
    const created = { source, gain, filter };
    this.loops.set(name, created);
    return created;
  }

  /** Bring what is sounding in line with what should be. */
  private apply(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;

    if (this.idleOn || this.loops.has('tr400_idle_loop')) {
      const idle = this.loop('tr400_idle_loop');
      if (idle) {
        idle.gain.gain.cancelScheduledValues(now);
        const ducked = this.idleDuckedUntil > now;
        idle.gain.gain.setTargetAtTime(this.idleOn && !ducked ? LEVEL.idle : 0, now, ducked ? 0.02 : 0.06);
        if (this.idleOn && ducked) idle.gain.gain.setTargetAtTime(LEVEL.idle, this.idleDuckedUntil, 0.12);
      }
    }

    if (this.suspensionOn || this.drivetrainOn || this.readSpin() > 0 || this.forkSpeed > 0) this.startTicking();
  }

  // ------------------------------------------------- per-frame motion-driven sounds
  private startTicking(): void {
    if (this.frame) return;
    this.lastTick = performance.now();
    this.lastTravel = this.readTravel();
    const tick = (time: number) => {
      const dt = Math.min((time - this.lastTick) / 1000, 0.1);
      this.lastTick = time;
      this.frame = this.modulate(dt) ? requestAnimationFrame(tick) : 0;
    };
    this.frame = requestAnimationFrame(tick);
  }

  /** Returns false once nothing is moving and the loops have faded out. */
  private modulate(dt: number): boolean {
    const ctx = this.ctx;
    if (!ctx || dt <= 0) return true;
    const now = ctx.currentTime;

    // Fork and shock damping: oil flow noise scales with how fast the suspension is moving.
    const travel = this.readTravel();
    const velocity = (travel - this.lastTravel) / dt;
    this.lastTravel = travel;
    const speed = this.suspensionOn ? Math.min(Math.abs(velocity) / SUSPENSION_PEAK_SPEED, 1) : 0;
    this.forkSpeed += (speed - this.forkSpeed) * Math.min(1, dt * 14);
    if (this.forkSpeed < 0.002 && speed === 0) this.forkSpeed = 0;
    const fork = this.forkSpeed > 0 || this.loops.has('susp_fork_damping') ? this.loop('susp_fork_damping', true) : null;
    if (fork) {
      // Compression forces oil through faster than rebound releases it: louder and brighter.
      const compressing = velocity > 0;
      fork.gain.gain.setTargetAtTime(LEVEL.fork * this.forkSpeed ** 0.8 * (compressing ? 1 : 0.8), now, 0.03);
      fork.filter!.frequency.setTargetAtTime(650 + (compressing ? 2300 : 1700) * this.forkSpeed, now, 0.03);
    }

    // Drivetrain: the loop is recorded at full spin, so playing it at the gear's current
    // fraction of that speed keeps one click per tooth through spin-up and coast-down.
    const spin = this.readSpin();
    const chain = spin > 0 || this.loops.has('drivetrain_xring_spin') ? this.loop('drivetrain_xring_spin') : null;
    if (chain) {
      chain.source.playbackRate.setTargetAtTime(Math.max(spin, 0.02), now, 0.015);
      chain.gain.gain.setTargetAtTime(LEVEL.chain * spin ** 0.7, now, 0.03);
    }

    return this.suspensionOn || this.drivetrainOn || spin > 0 || this.forkSpeed > 0;
  }
}

export const audioEngine = new AudioEngine();
