// Plays the separated voices next to the (muted) video while a muted part is on screen, so the review page
// sounds like the saved copy. Keeps itself in step with the video: pause, seek, speed and volume.
export class VoicePlayer {
  constructor() { this.ac = null; this.cur = null; this.bufs = new WeakMap(); }

  #buffer(range) {
    let b = this.bufs.get(range);
    if (!b) {
      b = this.ac.createBuffer(2, range.L.length, range.sr);
      for (const [c, src] of [[0, range.L], [1, range.R]]) {
        const ch = b.getChannelData(c);
        for (let i = 0; i < src.length; i++) ch[i] = src[i] / 32768;
      }
      this.bufs.set(range, b);
    }
    return b;
  }

  /** Phones only start sound from inside a tap: call this from a tap handler once voices exist. */
  unlock() {
    this.ac ??= new (globalThis.AudioContext || globalThis.webkitAudioContext)();
    if (this.ac.state === 'suspended') this.ac.resume();
  }

  stop() {
    if (!this.cur) return;
    const { src, gain } = this.cur;
    try { gain.gain.setTargetAtTime(0, this.ac.currentTime, 0.01); src.stop(this.ac.currentTime + 0.05); } catch { /* already stopped */ }
    this.cur = null;
  }

  /** Call every frame. `range` is the voice that covers the current time (or null), `t` the video time. */
  sync(range, t, playing, rate, volume) {
    if (!range || !playing || !volume) { this.stop(); return; }
    this.ac ??= new (globalThis.AudioContext || globalThis.webkitAudioContext)();
    if (this.ac.state === 'suspended') this.ac.resume();
    const want = t - range.start;
    if (this.cur && this.cur.range === range) {
      const have = this.cur.offset + (this.ac.currentTime - this.cur.at) * this.cur.rate;
      if (Math.abs(have - want) < 0.2 && this.cur.rate === rate) { this.cur.gain.gain.value = volume; return; }
    }
    this.stop();
    const src = this.ac.createBufferSource(), gain = this.ac.createGain();
    src.buffer = this.#buffer(range); src.playbackRate.value = rate;
    gain.gain.setValueAtTime(0, this.ac.currentTime);
    gain.gain.linearRampToValueAtTime(volume, this.ac.currentTime + 0.03);
    src.connect(gain).connect(this.ac.destination);
    src.start(0, Math.max(0, want));
    this.cur = { src, gain, range, offset: want, at: this.ac.currentTime, rate };
  }
}
