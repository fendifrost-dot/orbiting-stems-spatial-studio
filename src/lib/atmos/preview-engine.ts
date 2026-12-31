// Browser-only Web Audio approximation of the immersive mix. Create it from an event handler.
import { BED_POSITIONS, ROOM_SPEAKERS, SPEAKER, isSpeakerId } from "./speakers";
import type { BinauralMode, Element, Pose, Send, Space, Stem } from "./types";
import { parseWav, regionByteRange, sliceWav, wrapPcmWav } from "./wav-slice";

const DIST: Record<BinauralMode, number> = { off: 2, near: 1, mid: 2, far: 4 };
export const dbToGain = (db: number) => (db <= -60 ? 0 : Math.pow(10, db / 20));

/** Room coords -> Web Audio coords (listener faces -Z, Y is up). */
export function toAudioPos(x: number, y: number, z: number, scale: number) {
  return { X: x * scale, Y: z * scale, Z: -y * scale };
}

interface Voice {
  el: Element;
  input: GainNode; // after source/channel split
  gain: GainNode; // level + mute
  panner: PannerNode | null; // point mode
  speakerGains: Map<string, GainNode>; // speakers mode
  sub: GainNode;
  sends: Map<string, GainNode>;
  source: AudioBufferSourceNode;
}
interface Return {
  space: Space;
  input: GainNode;
  out: GainNode;
  speakerGains: Map<string, GainNode>;
}

export interface MixState {
  elements: Element[];
  spaces: Space[];
  sends: Send[];
  poseOf: (el: Element) => Pose;
  levelsOf: (el: Element) => Record<string, number>;
  spaceLevelsOf: (sp: Space) => Record<string, number>;
}

/** Simple decaying-noise impulse, the approximate stand-in for the owner's reverb plug-ins. */
function roomImpulse(ctx: BaseAudioContext, seconds = 2.2): AudioBuffer {
  const n = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3);
  }
  return buf;
}

export class PreviewEngine {
  ctx: AudioContext;
  master: GainNode;
  analyserL: AnalyserNode;
  analyserR: AnalyserNode;
  buffers = new Map<string, AudioBuffer>();
  loadedKey = "";
  voices: Voice[] = [];
  returns: Return[] = [];
  startedAt = 0;
  regionStart = 0;
  regionLength = 0;
  playing = false;
  loop = true;
  private buf: Float32Array<ArrayBuffer>;
  private impulse: AudioBuffer | null = null;
  private paramTarget = new WeakMap<AudioParam, number>();

  constructor() {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    const split = this.ctx.createChannelSplitter(2);
    this.analyserL = this.ctx.createAnalyser();
    this.analyserR = this.ctx.createAnalyser();
    this.analyserL.fftSize = this.analyserR.fftSize = 256;
    this.buf = new Float32Array(256);
    this.master.connect(split);
    split.connect(this.analyserL, 0);
    split.connect(this.analyserR, 1);
    this.master.connect(this.ctx.destination);
  }

  get hasAudio() {
    return this.buffers.size > 0;
  }

  /** Fetch and decode stems ONE AT A TIME. WAV proxies are cut to the region before decode. */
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
        const encoded = await fetchRegionBytes(url, start, length);
        let decoded: AudioBuffer | null = await this.ctx.decodeAudioData(encoded);
        const sr = decoded.sampleRate;
        const want = Math.max(1, Math.floor(length * sr));
        if (decoded.length > want + Math.floor(sr * 0.05)) {
          const from = Math.min(decoded.length - 1, Math.floor(start * sr));
          const n = Math.max(1, Math.min(want, decoded.length - from));
          const slice = this.ctx.createBuffer(decoded.numberOfChannels, n, sr);
          for (let c = 0; c < decoded.numberOfChannels; c++) slice.copyToChannel(decoded.getChannelData(c).subarray(from, from + n), c);
          decoded = null;
          this.buffers.set(s.id, slice);
        } else this.buffers.set(s.id, decoded);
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

  private fixedPanner(x: number, y: number, z: number, dest: AudioNode, scale = 2) {
    const p = this.ctx.createPanner();
    p.panningModel = "HRTF";
    p.distanceModel = "inverse";
    p.refDistance = 1;
    const a = toAudioPos(x, y, z, scale);
    p.positionX.value = a.X;
    p.positionY.value = a.Y;
    p.positionZ.value = a.Z;
    p.connect(dest);
    return p;
  }

  /** One gain per room speaker, each into a fixed HRTF panner at that speaker. */
  private speakerBus(input: AudioNode, delayPerSpeaker = 0) {
    const map = new Map<string, GainNode>();
    ROOM_SPEAKERS.forEach((s, i) => {
      const g = this.ctx.createGain();
      g.gain.value = 0;
      let node: AudioNode = g;
      if (delayPerSpeaker > 0) {
        const d = this.ctx.createDelay(0.1);
        d.delayTime.value = (i % 5) * delayPerSpeaker;
        g.connect(d);
        node = d;
      }
      input.connect(g);
      node.connect(this.fixedPanner(s.x, s.y, s.z, this.master));
      map.set(s.id, g);
    });
    return map;
  }

  play(mix: MixState, loop: boolean) {
    this.stop();
    if (this.ctx.state === "suspended") void this.ctx.resume();
    this.loop = loop;
    const when = this.ctx.currentTime + 0.08;
    this.impulse ??= roomImpulse(this.ctx);
    for (const sp of mix.spaces) {
      const input = this.ctx.createGain();
      const conv = this.ctx.createConvolver();
      conv.buffer = this.impulse;
      const out = this.ctx.createGain();
      input.connect(conv);
      conv.connect(out);
      this.returns.push({ space: sp, input, out, speakerGains: this.speakerBus(out, 0.004 * (1 + sp.tail_travel)) });
    }
    for (const el of mix.elements) {
      if (!el.stem_id) continue;
      const b = this.buffers.get(el.stem_id);
      if (!b) continue;
      const source = this.ctx.createBufferSource();
      source.buffer = b;
      source.loop = loop;
      const input = this.ctx.createGain();
      if ((el.stem_channel === "L" || el.stem_channel === "R") && b.numberOfChannels > 1) {
        const split = this.ctx.createChannelSplitter(b.numberOfChannels);
        source.connect(split);
        split.connect(input, el.stem_channel === "L" ? 0 : 1);
      } else source.connect(input);
      const gain = this.ctx.createGain();
      input.connect(gain);
      // Sub: low-passed copy straight to both ears.
      const lp = this.ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 120;
      const sub = this.ctx.createGain();
      sub.gain.value = 0;
      gain.connect(lp);
      lp.connect(sub);
      sub.connect(this.master);
      let panner: PannerNode | null = null;
      let speakerGains = new Map<string, GainNode>();
      if (el.kind === "bed" && el.bed_channel === "LFE") {
        sub.gain.value = 1;
      } else if (el.kind === "bed" && el.bed_channel) {
        const p = BED_POSITIONS[el.bed_channel];
        gain.connect(this.fixedPanner(p.x, p.y, p.z, this.master));
      } else if (el.mode === "speakers") {
        speakerGains = this.speakerBus(gain, el.diffuse * 0.006);
      } else {
        panner = this.ctx.createPanner();
        panner.panningModel = el.binaural_mode === "off" ? "equalpower" : "HRTF";
        panner.distanceModel = "inverse";
        panner.refDistance = 1;
        panner.channelCount = 1;
        panner.channelCountMode = "explicit";
        gain.connect(panner);
        panner.connect(this.master);
      }
      const sends = new Map<string, GainNode>();
      for (const r of this.returns) {
        const g = this.ctx.createGain();
        g.gain.value = 0;
        gain.connect(g);
        g.connect(r.input);
        sends.set(r.space.id, g);
      }
      source.start(when);
      this.voices.push({ el, input, gain, panner, speakerGains, sub, sends, source });
    }
    this.startedAt = when;
    this.playing = true;
    this.update(mix);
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

  /** Update gains, positions and footprints live. */
  update(mix: MixState) {
    const byId = new Map(mix.elements.map((e) => [e.id, e]));
    const anySolo = mix.elements.some((e) => e.solo);
    const t = this.ctx.currentTime;
    const set = (p: AudioParam, v: number) => this.writeParam(p, v, t);
    for (const v of this.voices) {
      const el = byId.get(v.el.id) ?? v.el;
      const pose = mix.poseOf(el);
      const audible = !el.mute && (!anySolo || el.solo);
      set(v.gain.gain, audible ? dbToGain(pose.gain_db) : 0);
      if (!(el.kind === "bed" && el.bed_channel === "LFE")) set(v.sub.gain, el.sub_send);
      if (v.panner && el.kind === "object") {
        const a = toAudioPos(pose.x, pose.y, pose.z, DIST[el.binaural_mode]);
        set(v.panner.positionX, a.X);
        set(v.panner.positionY, a.Y);
        set(v.panner.positionZ, a.Z);
      }
      if (v.speakerGains.size) {
        const lv = mix.levelsOf(el);
        const side = el.stem_channel;
        for (const [id, g] of v.speakerGains) {
          const s = isSpeakerId(id) ? SPEAKER[id] : null;
          const ok = side === "mono" || !s || s.x === 0 || (side === "L" ? s.x < 0 : s.x > 0);
          set(g.gain, ok ? (lv[id] ?? 0) : 0);
        }
      }
      for (const [spaceId, g] of v.sends) set(g.gain, mix.sends.find((s) => s.element_id === el.id && s.space_id === spaceId)?.amount ?? 0);
    }
    for (const r of this.returns) {
      const sp = mix.spaces.find((s) => s.id === r.space.id) ?? r.space;
      set(r.out.gain, sp.mute ? 0 : dbToGain(sp.gain_db));
      const lv = mix.spaceLevelsOf(sp);
      for (const [id, g] of r.speakerGains) set(g.gain, lv[id] ?? 0);
    }
  }

  /** Schedule a ramp only when the target moved, replacing any ramp still in the queue. */
  private writeParam(p: AudioParam, v: number, t: number) {
    const prev = this.paramTarget.get(p);
    if (prev !== undefined && Math.abs(prev - v) < 1e-4) return;
    this.paramTarget.set(p, v);
    p.cancelScheduledValues(t);
    p.setValueAtTime(p.value, t);
    p.setTargetAtTime(v, t, 0.02);
  }

  private peak(a: AnalyserNode): number {
    const b = this.buf.length === a.fftSize ? this.buf : new Float32Array(a.fftSize);
    a.getFloatTimeDomainData(b);
    let peak = 0;
    for (const v of b) peak = Math.max(peak, Math.abs(v));
    return peak;
  }
  /** Master peak per side, linear 0..1+. */
  levels(): [number, number] {
    return [this.peak(this.analyserL), this.peak(this.analyserR)];
  }

  stop() {
    for (const v of this.voices) {
      try {
        v.source.stop();
      } catch {
        /* already stopped */
      }
      v.source.disconnect();
    }
    this.voices = [];
    for (const r of this.returns) r.input.disconnect();
    this.returns = [];
    this.playing = false;
  }

  dispose() {
    this.stop();
    void this.ctx.close();
  }
}

const HEAD_BYTES = 65536;

/** Prefer a byte range of a WAV proxy. Otherwise return the whole file so compressed audio can still be sliced after decode. */
async function fetchRegionBytes(url: string, start: number, length: number): Promise<ArrayBuffer> {
  const head = await fetch(url, { headers: { Range: `bytes=0-${HEAD_BYTES - 1}` } });
  if (!head.ok && head.status !== 206) throw new Error(`HTTP ${head.status}`);
  const headBuf = await head.arrayBuffer();
  const partial = head.status === 206 && headBuf.byteLength <= HEAD_BYTES;
  if (partial) {
    const info = parseWav(new DataView(headBuf));
    const range = info ? regionByteRange(info, start, length) : null;
    if (info && range && info.dataOffset < headBuf.byteLength) {
      const data = await fetch(url, { headers: { Range: `bytes=${range.from}-${range.to - 1}` } });
      if (data.status === 206) return wrapPcmWav(info, await data.arrayBuffer());
    }
    const full = await fetch(url);
    if (!full.ok) throw new Error(`HTTP ${full.status}`);
    const bytes = await full.arrayBuffer();
    return sliceWav(bytes, start, length) ?? bytes;
  }
  return sliceWav(headBuf, start, length) ?? headBuf;
}
