'use client';

// Sound system:
//  - SFX are synthesized with WebAudio (zero asset files, always available)
//  - Music slots stream /assets/audio/music/<slot>.ogg when the file exists
//    (drop converted MIDIs there later; see SETUP.md)

const MUSIC_SLOTS = ['main_theme', 'battle_good', 'battle_bad', 'victory', 'gameover', 'game_complete'] as const;
export type MusicSlot = (typeof MUSIC_SLOTS)[number];

export type SfxName =
  | 'hit'
  | 'counter'
  | 'death'
  | 'levelup'
  | 'capture'
  | 'buy'
  | 'turn'
  | 'coin'
  | 'error'
  | 'victory'
  | 'defeat';

const SETTINGS_KEY = 'trs-audio';

interface AudioSettings {
  music: boolean;
  sound: boolean;
}

function loadSettings(): AudioSettings {
  if (typeof window === 'undefined') return { music: true, sound: true };
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) return { music: true, sound: true, ...JSON.parse(raw) };
  } catch {
    // fall through
  }
  return { music: true, sound: true };
}

class SoundManager {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private currentMusic: HTMLAudioElement | null = null;
  private currentSlot: MusicSlot | null = null;
  private available = new Set<MusicSlot>();
  private probed = false;
  private unlocked = false;
  private settings: AudioSettings = loadSettings();

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.32;
      this.master.connect(this.ctx.destination);
      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = 0.5;
      this.musicGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }

  /** Call from any user gesture to satisfy browser autoplay policies. */
  unlock(): void {
    if (this.unlocked) return;
    this.unlocked = true;
    this.ensureContext();
    void this.probeMusic();
    if (this.currentSlot) void this.playMusic(this.currentSlot, true);
  }

  private async probeMusic(): Promise<void> {
    if (this.probed) return;
    this.probed = true;
    await Promise.all(
      MUSIC_SLOTS.map(async (slot) => {
        try {
          const response = await fetch(`/assets/audio/music/${slot}.ogg`, { method: 'HEAD' });
          if (response.ok) this.available.add(slot);
        } catch {
          // not shipped
        }
      }),
    );
  }

  // ------------------------------------------------------------- synthesis

  private tone(options: {
    type?: OscillatorType;
    from: number;
    to?: number;
    duration: number;
    volume?: number;
    delay?: number;
  }): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.master) return;
    const start = ctx.currentTime + (options.delay ?? 0);
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = options.type ?? 'square';
    oscillator.frequency.setValueAtTime(options.from, start);
    if (options.to !== undefined) {
      oscillator.frequency.exponentialRampToValueAtTime(Math.max(30, options.to), start + options.duration);
    }
    const volume = (options.volume ?? 0.5) * 0.5;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + options.duration);
    oscillator.connect(gain).connect(this.master);
    oscillator.start(start);
    oscillator.stop(start + options.duration + 0.05);
  }

  private noise(duration: number, volume = 0.4): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.master) return;
    const frames = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, frames, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frames; i += 1) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / frames);
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.value = volume * 0.5;
    source.connect(gain).connect(this.master);
    source.start();
  }

  playSfx(name: SfxName): void {
    if (!this.settings.sound) return;
    switch (name) {
      case 'hit':
        this.noise(0.14, 0.5);
        this.tone({ type: 'square', from: 220, to: 90, duration: 0.12, volume: 0.35 });
        break;
      case 'counter':
        this.tone({ type: 'square', from: 180, to: 80, duration: 0.14, volume: 0.4 });
        this.noise(0.1, 0.35);
        break;
      case 'death':
        this.tone({ type: 'sawtooth', from: 300, to: 40, duration: 0.4, volume: 0.45 });
        this.noise(0.25, 0.4);
        break;
      case 'levelup':
        this.tone({ type: 'triangle', from: 440, duration: 0.09, volume: 0.4 });
        this.tone({ type: 'triangle', from: 554, duration: 0.09, volume: 0.4, delay: 0.09 });
        this.tone({ type: 'triangle', from: 659, duration: 0.12, volume: 0.4, delay: 0.18 });
        this.tone({ type: 'triangle', from: 880, duration: 0.16, volume: 0.4, delay: 0.27 });
        break;
      case 'capture':
        this.tone({ type: 'square', from: 392, duration: 0.1, volume: 0.35 });
        this.tone({ type: 'square', from: 523, duration: 0.14, volume: 0.35, delay: 0.1 });
        break;
      case 'buy':
        this.tone({ type: 'square', from: 660, to: 880, duration: 0.08, volume: 0.3 });
        this.tone({ type: 'square', from: 990, duration: 0.06, volume: 0.25, delay: 0.07 });
        break;
      case 'coin':
        this.tone({ type: 'square', from: 988, duration: 0.05, volume: 0.25 });
        this.tone({ type: 'square', from: 1319, duration: 0.09, volume: 0.25, delay: 0.05 });
        break;
      case 'turn':
        this.tone({ type: 'sine', from: 523, duration: 0.1, volume: 0.35 });
        this.tone({ type: 'sine', from: 659, duration: 0.16, volume: 0.35, delay: 0.1 });
        break;
      case 'error':
        this.tone({ type: 'square', from: 160, to: 110, duration: 0.16, volume: 0.3 });
        break;
      case 'victory':
        [523, 659, 784, 1047].forEach((frequency, index) => {
          this.tone({ type: 'triangle', from: frequency, duration: 0.18, volume: 0.4, delay: index * 0.14 });
        });
        break;
      case 'defeat':
        [392, 330, 262, 196].forEach((frequency, index) => {
          this.tone({ type: 'sawtooth', from: frequency, duration: 0.22, volume: 0.35, delay: index * 0.17 });
        });
        break;
      default:
        break;
    }
  }

  // --------------------------------------------------------------- music

  async playMusic(slot: MusicSlot, force = false): Promise<void> {
    if (!this.settings.music) return;
    if (this.currentSlot === slot && this.currentMusic && !force) return;
    await this.probeMusic();
    if (!this.available.has(slot)) return;
    if (this.currentMusic) {
      this.currentMusic.pause();
      this.currentMusic = null;
    }
    const audio = new Audio(`/assets/audio/music/${slot}.ogg`);
    audio.loop = true;
    audio.volume = 0.5;
    const ctx = this.ensureContext();
    if (ctx && this.musicGain) {
      try {
        const node = ctx.createMediaElementSource(audio);
        node.connect(this.musicGain);
      } catch {
        // element source can only be created once per element
      }
    }
    this.currentMusic = audio;
    this.currentSlot = slot;
    try {
      await audio.play();
    } catch {
      // autoplay blocked until first gesture; unlock() retries
    }
  }

  stopMusic(): void {
    if (this.currentMusic) {
      this.currentMusic.pause();
      this.currentMusic = null;
    }
    this.currentSlot = null;
  }

  // ------------------------------------------------------------ settings

  getSettings(): AudioSettings {
    return { ...this.settings };
  }

  setSettings(patch: Partial<AudioSettings>): void {
    this.settings = { ...this.settings, ...patch };
    if (typeof window !== 'undefined') {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings));
    }
    if (!this.settings.music) this.stopMusic();
    if (this.settings.music && this.currentSlot) void this.playMusic(this.currentSlot, true);
  }
}

let manager: SoundManager | null = null;

export function sound(): SoundManager {
  if (!manager) manager = new SoundManager();
  return manager;
}
