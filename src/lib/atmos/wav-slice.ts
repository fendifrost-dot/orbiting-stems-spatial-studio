export interface WavInfo {
  audioFormat: number;
  channels: number;
  sampleRate: number;
  bitsPerSample: number;
  blockAlign: number;
  dataOffset: number;
  dataLength: number;
}

const text = (view: DataView, offset: number, n: number) => {
  let s = "";
  for (let i = 0; i < n; i++) s += String.fromCharCode(view.getUint8(offset + i));
  return s;
};

/** PCM or float WAV. dataLength is the chunk size from the header, even when the buffer is only a prefix. */
export function parseWav(view: DataView): WavInfo | null {
  if (view.byteLength < 12 || text(view, 0, 4) !== "RIFF" || text(view, 8, 4) !== "WAVE") return null;
  let offset = 12;
  let info: Omit<WavInfo, "dataOffset" | "dataLength"> | null = null;
  let dataOffset = -1;
  let dataLength = 0;
  while (offset + 8 <= view.byteLength) {
    const id = text(view, offset, 4);
    const size = view.getUint32(offset + 4, true);
    const body = offset + 8;
    if (id === "fmt " && size >= 16 && body + 16 <= view.byteLength) {
      const audioFormat = view.getUint16(body, true);
      const channels = view.getUint16(body + 2, true);
      const sampleRate = view.getUint32(body + 4, true);
      const blockAlign = view.getUint16(body + 12, true);
      const bitsPerSample = view.getUint16(body + 14, true);
      if ((audioFormat === 1 || audioFormat === 3) && channels > 0 && sampleRate > 0 && blockAlign > 0) info = { audioFormat, channels, sampleRate, bitsPerSample, blockAlign };
    } else if (id === "data") {
      dataOffset = body;
      dataLength = size;
      break;
    }
    const step = 8 + size + (size % 2);
    if (step <= 0) return null;
    offset += step;
  }
  if (!info || dataOffset < 0) return null;
  return { ...info, dataOffset, dataLength };
}

export function regionByteRange(info: WavInfo, startSec: number, lengthSec: number): { from: number; to: number } | null {
  const frames = Math.max(1, Math.floor(lengthSec * info.sampleRate));
  const startFrame = Math.max(0, Math.floor(startSec * info.sampleRate));
  const dataEnd = info.dataOffset + info.dataLength;
  const from = info.dataOffset + startFrame * info.blockAlign;
  if (from >= dataEnd) return null;
  const to = Math.min(dataEnd, from + frames * info.blockAlign);
  if (to - from < info.blockAlign) return null;
  return { from, to };
}

export function wrapPcmWav(info: WavInfo, pcm: ArrayBuffer): ArrayBuffer {
  const out = new ArrayBuffer(44 + pcm.byteLength);
  const view = new DataView(out);
  const bytes = new Uint8Array(out);
  const write = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };
  write(0, "RIFF");
  view.setUint32(4, 36 + pcm.byteLength, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, info.audioFormat, true);
  view.setUint16(22, info.channels, true);
  view.setUint32(24, info.sampleRate, true);
  view.setUint32(28, info.sampleRate * info.blockAlign, true);
  view.setUint16(32, info.blockAlign, true);
  view.setUint16(34, info.bitsPerSample, true);
  write(36, "data");
  view.setUint32(40, pcm.byteLength, true);
  bytes.set(new Uint8Array(pcm), 44);
  return out;
}

/** A WAV containing only [startSec, startSec + lengthSec). Null when the buffer is not a complete PCM/float WAV. */
export function sliceWav(file: ArrayBuffer, startSec: number, lengthSec: number): ArrayBuffer | null {
  const info = parseWav(new DataView(file));
  if (!info || info.dataOffset + Math.min(info.dataLength, info.blockAlign) > file.byteLength) return null;
  if (info.dataOffset + info.dataLength > file.byteLength) return null;
  const range = regionByteRange(info, startSec, lengthSec);
  if (!range) return null;
  return wrapPcmWav(info, file.slice(range.from, range.to));
}
