/* What kind of file is this, and what does its header say?
 * WAV and AIFF are decoded by this app. FLAC, MP3, M4A and OGG are decoded by the browser, but the
 * browser would quietly change the sample rate, so the real rate is read from the header first. */
import { wavInfo } from './wav.js';

const str = (u, o, n) => { let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(u[o + i] || 0); return s; };

/** AIFF / AIFC with plain PCM or float samples. */
export function aiffInfo(buf) {
  const d = new DataView(buf), u = new Uint8Array(buf);
  if (u.length < 54 || str(u, 0, 4) !== 'FORM') return null;
  const kind = str(u, 8, 4); if (kind !== 'AIFF' && kind !== 'AIFC') return null;
  let o = 12, c = null, data = null;
  while (o + 8 <= u.length) {
    const id = str(u, o, 4), size = d.getUint32(o + 4), at = o + 8;
    if (id === 'COMM' && at + 18 <= u.length) {
      // the sample rate is an 80-bit float
      const e = (d.getUint16(at + 8) & 0x7fff) - 16383, m = d.getUint32(at + 10) * 2 ** -31 + d.getUint32(at + 14) * 2 ** -63;
      c = { channels: d.getUint16(at), frames: d.getUint32(at + 2), bits: d.getUint16(at + 6), rate: Math.round(m * 2 ** e), comp: kind === 'AIFC' && size >= 22 ? str(u, at + 18, 4) : 'NONE' };
    } else if (id === 'SSND') data = { at: at + 8 + d.getUint32(at), size: Math.min(size - 8, u.length - at - 8) };
    o = at + size + (size & 1);
  }
  if (!c || !data) return null;
  const float = /^fl(32|64)$/i.test(c.comp), little = c.comp === 'sowt';
  if (!float && !['NONE', 'twos', 'sowt', 'in24', 'in32'].includes(c.comp)) return null;
  const bits = float ? +c.comp.slice(2) : Math.ceil(c.bits / 8) * 8;
  if (![8, 16, 24, 32, 64].includes(bits) || !c.channels || !c.rate) return null;
  const align = c.channels * bits / 8;
  return { format: 'aiff', rate: c.rate, bits, float, channels: c.channels, frames: Math.min(c.frames, Math.floor(data.size / align)), at: data.at, align, little, signed8: true, loop: null };
}

function flacInfo(u) {
  if (str(u, 0, 4) !== 'fLaC') return null;
  const o = 8, rate = u[o + 10] << 12 | u[o + 11] << 4 | u[o + 12] >> 4;
  return { format: 'flac', rate, channels: (u[o + 12] >> 1 & 7) + 1, bits: ((u[o + 12] & 1) << 4 | u[o + 13] >> 4) + 1, frames: (u[o + 13] & 15) * 2 ** 32 + (u[o + 14] * 2 ** 24 + (u[o + 15] << 16) + (u[o + 16] << 8) + u[o + 17]) };
}

function mp3Info(u) {
  let o = 0;
  if (str(u, 0, 3) === 'ID3') o = 10 + (u[6] << 21 | u[7] << 14 | u[8] << 7 | u[9]);
  const rates = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };
  for (const end = Math.min(u.length - 4, o + 65536); o < end; o++) {
    if (u[o] !== 0xff || (u[o + 1] & 0xe0) !== 0xe0) continue;
    const ver = u[o + 1] >> 3 & 3, layer = u[o + 1] >> 1 & 3, br = u[o + 2] >> 4, sr = u[o + 2] >> 2 & 3;
    if (ver === 1 || layer === 0 || br === 15 || br === 0 || sr === 3) continue;
    return { format: 'mp3', rate: rates[ver][sr], channels: u[o + 3] >> 6 === 3 ? 1 : 2, bits: null };
  }
  return null;
}

function mp4Info(u) {
  if (str(u, 4, 4) !== 'ftyp') return null;
  // find the audio sample entry (mp4a or alac): channels and rate sit at fixed places inside it
  for (let i = 0; i + 40 < u.length; i++) {
    const a = u[i] === 0x6d && str(u, i, 4) === 'mp4a', b = u[i] === 0x61 && str(u, i, 4) === 'alac';
    if (!a && !b) continue;
    const rate = u[i + 28] << 8 | u[i + 29], channels = u[i + 20] << 8 | u[i + 21];
    if (rate >= 4000 && channels > 0 && channels < 9) return { format: b ? 'm4a (lossless)' : 'm4a', rate, channels, bits: b ? (u[i + 22] << 8 | u[i + 23]) : null };
  }
  return { format: 'm4a', rate: 44100, channels: 2, bits: null };
}

function oggInfo(u) {
  if (str(u, 0, 4) !== 'OggS') return null;
  for (let i = 0; i < 200; i++) if (u[i] === 1 && str(u, i + 1, 6) === 'vorbis') return { format: 'ogg', channels: u[i + 11], rate: u[i + 12] | u[i + 13] << 8 | u[i + 14] << 16, bits: null };
  return { format: 'ogg', rate: 48000, channels: 2, bits: null };
}

/** Returns { format, rate, bits, channels, frames?, own } or null when the file isn't audio we know. own: we decode it. */
export function sniff(buf) {
  const u = new Uint8Array(buf);
  if (u.length < 16) return null;
  const mine = wavInfo(buf) || aiffInfo(buf);
  if (mine) return { ...mine, own: true };
  if (str(u, 0, 4) === 'RIFF' && str(u, 8, 4) === 'WAVE') return { format: 'wav (compressed)', rate: new DataView(buf).getUint32(24, true) || 44100, channels: u[22] || 2, bits: null, own: false };
  if (str(u, 0, 4) === 'FORM') return null;
  const i = flacInfo(u) || oggInfo(u) || mp4Info(u) || mp3Info(u);
  return i ? { ...i, own: false } : null;
}
