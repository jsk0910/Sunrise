// Audio is unlocked only by the sound button; a saved preference never autoplays.
class Sound {
  enabled = localStorage.getItem("sunrise.sound") === "true";
  volume = Math.max(0, Math.min(1, Number(localStorage.getItem("sunrise.volume") ?? 0.35) || 0));
  failed = false;
  private unlocked = false;
  get active() { return this.enabled && this.unlocked; }
  private context?: AudioContext;
  private master?: GainNode;
  private ocean?: AudioBufferSourceNode;
  private buffers = new Map<string, AudioBuffer>();
  private loading?: Promise<void>;
  private lastClick = 0;
  private voices = new Set<AudioBufferSourceNode>();
  constructor() {
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) void this.context?.suspend();
      else if (this.enabled && this.unlocked) void this.context?.resume();
    });
  }
  async toggle() {
    // First activation after reload unlocks a saved enabled preference.
    if (this.unlocked) this.enabled = !this.enabled;
    else this.enabled = true;
    this.unlocked = true;
    localStorage.setItem("sunrise.sound", String(this.enabled));
    if (!this.enabled) { await this.context?.suspend(); return; }
    this.context ??= new AudioContext();
    if (!this.master) {
      this.master = this.context.createGain();
      this.master.connect(this.context.destination);
    }
    this.master.gain.value = this.volume;
    this.failed = false;
    try {
      await this.context.resume();
      this.loading ??= this.load();
      await this.loading;
      if (!this.ocean) {
        this.ocean = this.context.createBufferSource();
        this.ocean.buffer = this.buffers.get("ocean")!;
        this.ocean.loop = true;
        const gain = this.context.createGain();
        gain.gain.value = 0.5;
        this.ocean.connect(gain).connect(this.master);
        this.ocean.start();
      }
    } catch {
      this.failed = true;
      this.enabled = false;
      this.loading = undefined;
      localStorage.setItem("sunrise.sound", "false");
      await this.context.suspend();
    }
  }
  private async load() {
    await Promise.all(["ocean", "click", "purchase", "firework", "ritual", "solidarity", "equip", "sunrise"].map(async name => {
      if (this.buffers.has(name)) return;
      const r = await fetch(`/audio/${name}.mp3`);
      if (!r.ok) throw new Error("Audio unavailable");
      this.buffers.set(name, await this.context!.decodeAudioData(await r.arrayBuffer()));
    }));
  }
  setVolume(v: number) {
    this.volume = v;
    localStorage.setItem("sunrise.volume", String(v));
    if (this.master) this.master.gain.value = v;
  }
  play(name: string) {
    if (!this.enabled || !this.unlocked || document.hidden || !this.context || !this.master) return;
    const buffer = this.buffers.get(name);
    if (!buffer || this.voices.size >= 4) return;
    const now = performance.now();
    if (name === "click" && now - this.lastClick < 100) return;
    if (name === "click") this.lastClick = now;
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    const gain = this.context.createGain();
    gain.gain.value = name === "click" ? 0.3 : 0.65;
    source.connect(gain).connect(this.master);
    this.voices.add(source);
    source.onended = () => { this.voices.delete(source); source.disconnect(); gain.disconnect(); };
    source.start();
  }
}
export const sound = new Sound();
