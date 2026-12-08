import { rate, type Stereo } from './stem-audio';

// Every lane starts at the same sample offset on the same Web Audio clock.
// Audition, solo and mute only change gains; they never restart playback.
export class StemPlayer {
  readonly context = new AudioContext();
  private readonly buffers: AudioBuffer[];
  private readonly gains: GainNode[];
  private sources: AudioBufferSourceNode[] = [];
  private offset = 0;
  private started = 0;
  private generation = 0;
  private playing = false;
  readonly duration: number;

  constructor(lanes: Stereo[], private readonly ended: () => void) {
    this.duration = lanes[0][0].length / rate;
    this.buffers = lanes.map(lane => {
      const buffer = this.context.createBuffer(2, lane[0].length, rate);
      for (let ch = 0; ch < 2; ch++) buffer.getChannelData(ch).set(lane[ch]);
      return buffer;
    });
    this.gains = lanes.map(() => {
      const gain = this.context.createGain();
      gain.gain.value = 0;
      gain.connect(this.context.destination);
      return gain;
    });
  }
  get active() { return this.playing; }
  get time() { return Math.min(this.duration, this.offset + (this.playing ? Math.max(0, this.context.currentTime - this.started) : 0)); }
  mix(levels: number[]) {
    this.gains.forEach((gain, i) => gain.gain.setTargetAtTime(levels[i] ?? 0, this.context.currentTime, .008));
  }
  async play() {
    const generation = ++this.generation;
    await this.context.resume();
    if (generation !== this.generation || this.playing) return;
    if (this.offset >= this.duration) this.offset = 0;
    this.start();
  }
  private start() {
    this.started = this.context.currentTime + .015;
    this.playing = true;
    this.sources = this.buffers.map((buffer, i) => {
      const source = this.context.createBufferSource();
      source.buffer = buffer;
      source.connect(this.gains[i]);
      source.start(this.started, this.offset);
      if (i === 0) source.onended = () => {
        if (this.sources[0] !== source) return;
        this.pause();
        this.offset = this.duration;
        this.ended();
      };
      return source;
    });
  }
  pause() {
    ++this.generation;
    this.offset = this.time;
    this.playing = false;
    for (const source of this.sources) {
      source.onended = null;
      source.stop();
      source.disconnect();
    }
    this.sources = [];
  }
  seek(seconds: number) {
    const playing = this.playing;
    this.pause();
    this.offset = Math.max(0, Math.min(this.duration, seconds));
    if (playing && this.offset < this.duration) this.start();
    else if (playing) this.ended();
  }
  close() { this.pause(); void this.context.close().catch(() => undefined); }
}
