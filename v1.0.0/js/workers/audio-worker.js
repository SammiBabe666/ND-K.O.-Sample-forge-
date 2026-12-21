/* The heavy lifting, away from the page so it never freezes. Keeps decoded audio in here only,
 * and forgets the least recently used files when it holds more than the limit it was given. */
import { sniff } from '../core/formats.js';
import { readPcm, writeWav } from '../core/wav.js';
import * as D from '../core/dsp.js';
import { autoChop, detectBpm, transients, zeroCross } from '../core/chop.js';

const cache = new Map(); let held = 0, limit = 400e6;
const bytes = a => a.ch.length * a.ch[0].length * 4;
function keep(id, audio) {
  drop(id); const e = { audio, summary: D.summarize(audio), size: bytes(audio) }; cache.set(id, e); held += e.size;
  for (const [k, v] of cache) { if (held <= limit || k === id) break; cache.delete(k); held -= v.size; }
  return e;
}
function drop(id) { const e = cache.get(id); if (e) { held -= e.size; cache.delete(id); } }
function need(id) { const e = cache.get(id); if (!e) throw Object.assign(new Error('not loaded'), { code: 'need' }); cache.delete(id); cache.set(id, e); return e; }
const move = a => a.ch.map(c => c.buffer);

const jobs = {
  setup: m => { limit = m.limit; },
  has: m => cache.has(m.id),
  drop: m => drop(m.id),
  /** Read the header; decode WAV and AIFF here. Others come back with own:false for the browser to decode. */
  async open(m) {
    const buf = await m.blob.arrayBuffer(), info = sniff(buf); if (!info) return null;
    if (!info.own) return info;
    if (!info.frames) throw new Error('There is no audio in this file.');
    if (m.decode !== false) { const a = readPcm(buf, info); keep(m.id, a); return { ...info, peak: D.peak(a) }; }
    return info;
  },
  put(m) { const a = { rate: m.rate, ch: m.ch }, e = keep(m.id, a); return { frames: a.ch[0].length, peak: D.peak(a), size: e.size }; },
  peaks(m) { const e = need(m.id), p = D.peaks(e.audio, m.from, m.to, m.buckets, e.summary); return [p, [p.buffer]]; },
  /** Processed audio for listening. `hear` is the sound card's rate, so the browser doesn't resample it a second, rougher way. */
  render(m) {
    const src = need(m.id).audio; let a, info;
    if (m.original) { a = D.cut(src, m.edit.start, m.edit.end); info = { peak: D.peak(a), rate: a.rate }; }
    else { const r = D.process(src, m.edit, m.out, m.ref); a = D.quantize(r.audio, m.out.bits || 16); info = { peak: r.peak, loop: r.loop, rate: r.audio.rate }; }
    info.seconds = a.ch[0].length / a.rate; info.channels = a.ch.length;
    const h = m.hear ? D.resample(a, m.hear) : a, out = { rate: h.rate, ch: h.ch.map(c => c.buffer.byteLength === c.byteLength && c.buffer !== src.ch[0].buffer && c.buffer !== src.ch[1]?.buffer ? c : c.slice()) };
    return [{ ...out, info }, [...new Set(move(out))]];
  },
  encode(m) {
    const r = D.process(need(m.id).audio, m.edit, m.out, m.ref), buf = writeWav(r.audio, { bits: m.out.bits, dither: m.out.dither, loop: r.loop });
    return [{ buf, info: { rate: r.audio.rate, channels: r.audio.ch.length, bits: m.out.bits === 12 ? 16 : m.out.bits, seconds: r.audio.ch[0].length / r.audio.rate, bytes: buf.byteLength, peakDb: D.toDb(r.peak), clipped: r.peak > 1.0005 } }, [buf]];
  },
  chop: m => autoChop(need(m.id).audio, m.region, m.mode, m.params),
  bpm(m) { const a = need(m.id).audio, r = detectBpm(D.cut(a, m.region.start, m.region.end)); return r && { ...r, first: r.first + m.region.start }; },
  zero: m => zeroCross(need(m.id).audio.ch[0], m.at),
  sound(m) { const a = need(m.id).audio, r = D.soundRegions(a, { thresholdDb: m.db }); return r.length ? [r[0][0], r.at(-1)[1]] : null; },
  /** 44,100 Hz stereo for the stem splitter. */
  forStems(m) { const s = D.resample(D.cut(need(m.id).audio, m.region.start, m.region.end), 44100), L = s.ch[0], R = s.ch[1] || L.slice(), out = { rate: 44100, ch: [L, R] }; return [out, [...new Set(move(out))]]; }
};

self.onmessage = async ({ data: m }) => {
  try { const r = await jobs[m.job](m); Array.isArray(r) && Array.isArray(r[1]) && r[1][0] instanceof ArrayBuffer ? self.postMessage({ n: m.n, ok: r[0] }, r[1]) : self.postMessage({ n: m.n, ok: r }); }
  catch (e) { self.postMessage({ n: m.n, error: e.message || String(e), code: e.code || (e instanceof RangeError ? 'memory' : '') }); }
};
