// Browser-only Web Audio approximation of the immersive mix. Create it from an event handler.
import { BED_POSITIONS } from "./speakers";
import type { BinauralMode, Element, Pose, Stem } from "./types";

const DIST: Record<BinauralMode, number> = { off: 2, near: 1, mid: 2, far: 4 };
const dbToGain = (db: number) => (db <= -60 ? 0 : Math.pow(10, db / 20));

/** Room coords -> Web Audio coords (listener faces -Z, Y is up). */
export function toAudioPos(x: number, y: number, z: number, scale: number) {
  return { X: x * scale, Y: z * scale, Z: -y * scale };
}

interface Voice {
  el: Element;
  gain: GainNode;
  panner: PannerNode | null;
  source: AudioBufferSourceNode;
}

export class PreviewEngine {
  ctx: AudioContext;
  master: GainNode;
  analyser: AnalyserNode;
  buffers = new Map<string, AudioBuffer>();
  loadedKey = "";
  voices: Voice[] = [];
  startedAt = 0;
  regionStart = 0;
  regionLength = 0;
  playing = false;
  loop = true;
  private raf = 0;
  private meterBuf: Float32Array<ArrayBuffer>;

  constructor() {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.meterBuf = new Float32Array(this.analyser.fftSize);
    this.master.connect(this.analyser);
    this.analyser.connect(this.ctx.destination);
  }

  /** Fetch and decode stems ONE AT A TIME, keeping only the region slice of each. */
  async load(stems: Stem[], start: number, length: number, signedUrl: (path: string) => Promise<string>, onProgress: (done: number, total: number, name: string) => void) {
    const key = `${start}:${length}:${stems.map((s) => s.id + (s.proxy_path ?? "")).join(",")}`;
    if (key === this.loadedKey) return;
    this.buffers.clear();
    const withProxy = stems.filter((s) => s.proxy_path);
    let done = 0;
    for (const s of withProxy) {
      onProgress(done, withProxy.length, s.file_name);
      try {
        const url = await signedUrl(s.proxy_path!);
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const full = await this.ctx.decodeAudioData(await res.arrayBuffer());
        const sr = full.sampleRate;
        const from = Math.min(full.length, Math.floor(start * sr));
        const to = Math.min(full.length, Math.floor((start + length) * sr));
        const n = Math.max(1, to - from);
        const slice = this.ctx.createBuffer(full.numberOfChannels, n, sr);
        for (let c = 0; c < full.numberOfChannels; c++) slice.copyToChannel(full.getChannelData(c).subarray(from, from + n), c);
        this.buffers.set(s.id, slice);
      } catch (err) {
        console.warn("preview: could not load", s.file_name, err);
      }
      done++;
    }
    onProgress(done, withProxy.length, "");
    this.regionStart = start;
    this.regionLength = length;
    this.loadedKey = key;
  }

  play(elements: Element[], loop: boolean) {
    this.stop();
    if (this.ctx.state === "suspended") void this.ctx.resume();
    this.loop = loop;
    const when = this.ctx.currentTime + 0.08;
    for (const el of elements) {
      if (!el.stem_id) continue;
      const buf = this.buffers.get(el.stem_id);
      if (!buf) continue;
      const source = this.ctx.createBufferSource();
      source.buffer = buf;
      source.loop = loop;
      const gain = this.ctx.createGain();
      if ((el.stem_channel === "L" || el.stem_channel === "R") && buf.numberOfChannels > 1) {
        const split = this.ctx.createChannelSplitter(buf.numberOfChannels);
        source.connect(split);
        split.connect(gain, el.stem_channel === "L" ? 0 : 1);
      } else source.connect(gain);
      let panner: PannerNode | null = null;
      if (el.kind === "bed" && el.bed_channel === "LFE") {
        const lp = this.ctx.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.value = 120;
        gain.connect(lp);
        lp.connect(this.master);
      } else {
        panner = this.ctx.createPanner();
        panner.panningModel = el.binaural_mode === "off" ? "equalpower" : "HRTF";
        panner.distanceModel = "inverse";
        panner.refDistance = 1;
        panner.channelCount = 1;
        panner.channelCountMode = "explicit";
        const p = el.kind === "bed" && el.bed_channel ? BED_POSITIONS[el.bed_channel] : el;
        const a = toAudioPos(p.x, p.y, p.z, DIST[el.binaural_mode]);
        panner.positionX.value = a.X;
        panner.positionY.value = a.Y;
        panner.positionZ.value = a.Z;
        gain.connect(panner);
        panner.connect(this.master);
      }
      source.start(when);
      this.voices.push({ el, gain, panner, source });
    }
    this.startedAt = when;
    this.playing = true;
  }

  /** Current song time while playing. */
  songTime(): number {
    const el = Math.max(0, this.ctx.currentTime - this.startedAt);
    const off = this.loop ? el % Math.max(0.001, this.regionLength) : Math.min(el, this.regionLength);
    return this.regionStart + off;
  }

  ended(): boolean {
    return !this.loop && this.ctx.currentTime - this.startedAt >= this.regionLength;
  }

  /** Update gains and object positions live. */
  update(elements: Element[], poseOf: (el: Element) => Pose) {
    const byId = new Map(elements.map((e) => [e.id, e]));
    const anySolo = elements.some((e) => e.solo);
    const t = this.ctx.currentTime;
    for (const v of this.voices) {
      const el = byId.get(v.el.id) ?? v.el;
      const pose = poseOf(el);
      const audible = !el.mute && (!anySolo || el.solo);
      v.gain.gain.setTargetAtTime(audible ? dbToGain(pose.gain_db) : 0, t, 0.02);
      if (v.panner && el.kind === "object") {
        const a = toAudioPos(pose.x, pose.y, pose.z, DIST[el.binaural_mode]);
        v.panner.positionX.setTargetAtTime(a.X, t, 0.02);
        v.panner.positionY.setTargetAtTime(a.Y, t, 0.02);
        v.panner.positionZ.setTargetAtTime(a.Z, t, 0.02);
      }
    }
  }

  /** Peak level of the master in dBFS. */
  level(): number {
    this.analyser.getFloatTimeDomainData(this.meterBuf);
    let peak = 0;
    for (const v of this.meterBuf) peak = Math.max(peak, Math.abs(v));
    return peak <= 0 ? -90 : 20 * Math.log10(peak);
  }

  stop() {
    cancelAnimationFrame(this.raf);
    for (const v of this.voices) {
      try {
        v.source.stop();
      } catch {
        /* already stopped */
      }
      v.source.disconnect();
    }
    this.voices = [];
    this.playing = false;
  }

  dispose() {
    this.stop();
    void this.ctx.close();
  }
}
