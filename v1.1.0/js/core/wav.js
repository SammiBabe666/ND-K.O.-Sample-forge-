/* WAV reading and writing. No browser APIs, so the tests run it in Node.
 * Reads PCM 8/16/24/32-bit and 32/64-bit float. Writes real PCM at 8, 16 or 24 bits.
 * There is no such thing as a 12-bit WAV that samplers agree on, so "12-bit" is a simulation:
 * every sample is rounded to one of 4,096 levels and stored in a normal 16-bit file. */

const tag = (d, o) => String.fromCharCode(d.getUint8(o), d.getUint8(o + 1), d.getUint8(o + 2), d.getUint8(o + 3));
export const toBuffer = b => b instanceof ArrayBuffer ? b : b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);

/** Header facts without decoding the audio. Returns null if this isn't a WAV we can read ourselves. */
export function wavInfo(buf) {
  const d = new DataView(buf);
  if (d.byteLength < 44 || (tag(d, 0) !== 'RIFF' && tag(d, 0) !== 'RF64') || tag(d, 8) !== 'WAVE') return null;
  let o = 12, fmt = null, data = null, loop = null;
  while (o + 8 <= d.byteLength) {
    const id = tag(d, o), size = d.getUint32(o + 4, true), at = o + 8;
    if (id === 'fmt ' && at + 16 <= d.byteLength) {
      let code = d.getUint16(at, true);
      const channels = d.getUint16(at + 2, true), rate = d.getUint32(at + 4, true), align = d.getUint16(at + 12, true), bits = d.getUint16(at + 14, true);
      if (code === 0xFFFE && size >= 26) code = d.getUint16(at + 24, true);
      fmt = { code, channels, rate, align, bits };
    } else if (id === 'data') {
      // some recorders leave the size empty or wrong: never read past the end of the file
      data = { at, size: Math.min(size === 0 || size === 0xFFFFFFFF ? Infinity : size, d.byteLength - at) };
    } else if (id === 'smpl' && at + 60 <= d.byteLength && d.getUint32(at + 28, true) > 0) {
      loop = { start: d.getUint32(at + 44, true), end: d.getUint32(at + 48, true) + 1 };
    }
    if (id === 'data' && data.size + data.at >= d.byteLength) break;
    o = at + size + (size & 1);
  }
  if (!fmt || !data) return null;
  const okPcm = fmt.code === 1 && [8, 16, 24, 32].includes(fmt.bits), okFloat = fmt.code === 3 && [32, 64].includes(fmt.bits);
  if (!(okPcm || okFloat) || !fmt.channels || fmt.channels > 32 || !fmt.rate) return null;
  const align = fmt.channels * fmt.bits / 8, frames = Math.floor(data.size / align);
  if (loop && (loop.start >= loop.end || loop.end > frames)) loop = null;
  return { format: 'wav', rate: fmt.rate, bits: fmt.bits, float: okFloat, channels: fmt.channels, frames, at: data.at, align, little: true, loop };
}

/** Turn interleaved PCM (WAV or AIFF) into at most two Float32Arrays. More than two channels: the first two are kept. */
export function readPcm(buf, info) {
  const d = new DataView(buf), n = Math.min(2, info.channels), out = [], step = info.align, bytes = info.bits / 8, le = info.little;
  for (let c = 0; c < n; c++) {
    const a = new Float32Array(info.frames); let p = info.at + c * bytes;
    if (info.float) { if (info.bits === 32) for (let i = 0; i < a.length; i++, p += step) a[i] = d.getFloat32(p, le); else for (let i = 0; i < a.length; i++, p += step) a[i] = d.getFloat64(p, le); for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) a[i] = 0; }
    else if (info.bits === 16) for (let i = 0; i < a.length; i++, p += step) a[i] = d.getInt16(p, le) / 32768;
    else if (info.bits === 24) for (let i = 0; i < a.length; i++, p += step) a[i] = (le ? (d.getInt8(p + 2) << 16 | d.getUint8(p + 1) << 8 | d.getUint8(p)) : (d.getInt8(p) << 16 | d.getUint8(p + 1) << 8 | d.getUint8(p + 2))) / 8388608;
    else if (info.bits === 32) for (let i = 0; i < a.length; i++, p += step) a[i] = d.getInt32(p, le) / 2147483648;
    else if (info.signed8) for (let i = 0; i < a.length; i++, p += step) a[i] = d.getInt8(p) / 128;
    else for (let i = 0; i < a.length; i++, p += step) a[i] = (d.getUint8(p) - 128) / 128;
    out.push(a);
  }
  return { rate: info.rate, ch: out };
}

/** The bit depth actually stored in the file for a chosen depth (12-bit rides inside 16). */
export const containerBits = bits => bits === 12 ? 16 : bits;

/** Bytes a WAV adds on top of its audio: header, plus the loop chunk when there is one. */
export const headerBytes = loop => 44 + (loop ? 68 : 0);

// repeatable noise, so the same settings always give exactly the same file
function noise(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

/** Write a PCM WAV. opts: { bits: 8|12|16|24, dither: true, loop: {start,end} (end not included) } */
export function writeWav(audio, opts = {}) {
  const bits = opts.bits || 16, store = containerBits(bits), n = audio.ch.length, frames = audio.ch[0].length, bytes = store / 8;
  const loop = opts.loop && opts.loop.end > opts.loop.start ? opts.loop : null;
  const dataSize = frames * n * bytes, pad = dataSize & 1, size = 44 + dataSize + pad + (loop ? 68 : 0);
  if (size > 0xFFFFFFF0) throw new Error('This sample is too large for a WAV file (4 GB).');
  const buf = new ArrayBuffer(size), d = new DataView(buf), w = (o, s) => { for (let i = 0; i < 4; i++) d.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); d.setUint32(4, size - 8, true); w(8, 'WAVE'); w(12, 'fmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, n, true);
  d.setUint32(24, audio.rate, true); d.setUint32(28, audio.rate * n * bytes, true); d.setUint16(32, n * bytes, true); d.setUint16(34, store, true); w(36, 'data'); d.setUint32(40, dataSize, true);
  const levels = 2 ** (bits - 1), max = levels - 1, dither = opts.dither !== false && bits < 24, rnd = noise(0x4b4f), scale = bits === 12 ? 16 : 1;
  for (let c = 0; c < n; c++) {
    const a = audio.ch[c]; let o = 44 + c * bytes;
    for (let i = 0; i < frames; i++, o += n * bytes) {
      let v = a[i] * levels;
      if (dither && v !== 0) v += rnd() - rnd();
      v = Math.round(v); v = v > max ? max : v < -levels ? -levels : v;
      if (store === 16) d.setInt16(o, v * scale, true);
      else if (store === 8) d.setUint8(o, v + 128);
      else { d.setUint8(o, v & 255); d.setUint8(o + 1, v >> 8 & 255); d.setUint8(o + 2, v >> 16 & 255); }
    }
  }
  if (loop) {
    const o = 44 + dataSize + pad; w(o, 'smpl'); d.setUint32(o + 4, 60, true);
    d.setUint32(o + 16, Math.round(1e9 / audio.rate), true); d.setUint32(o + 20, 60, true); d.setUint32(o + 36, 1, true);
    d.setUint32(o + 52, Math.max(0, Math.round(loop.start)), true); d.setUint32(o + 56, Math.min(frames, Math.round(loop.end)) - 1, true);
  }
  return buf;
}

/** 16-bit samples that are already integers (stems) → WAV, without another rounding step. */
export function int16Wav(rate, ch) {
  const n = ch.length, frames = ch[0].length, head = new Uint8Array(writeWav({ rate, ch: ch.map(() => new Float32Array(0)) }, { bits: 16 })), buf = new ArrayBuffer(44 + frames * n * 2), d = new DataView(buf);
  new Uint8Array(buf).set(head.subarray(0, 44)); d.setUint32(4, buf.byteLength - 8, true); d.setUint32(40, frames * n * 2, true);
  const s = new Int16Array(buf, 44); for (let i = 0, k = 0; i < frames; i++) for (let c = 0; c < n; c++) s[k++] = ch[c][i];
  return buf;
}
