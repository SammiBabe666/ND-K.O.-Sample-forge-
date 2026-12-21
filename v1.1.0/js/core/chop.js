/* Finding the places to cut: hits, silence, equal parts, tempo grids. Positions are frames in the source file. */
import { FFT, hann } from './fft.js';
import { resample, soundRegions, cut } from './dsp.js';

const mono = a => { const [l, r] = a.ch; if (!r) return l; const m = new Float32Array(l.length); for (let i = 0; i < m.length; i++) m[i] = (l[i] + r[i]) / 2; return m; };

/** How much new energy arrives at each moment (spectral flux). One value every `hop` frames. */
export function onsetCurve(audio, size = 1024, hop = 256) {
  const x = mono(audio), w = hann(size), f = new FFT(size), n = Math.max(1, Math.floor(x.length / hop) + 1), out = new Float32Array(n);
  let prev = new Float32Array(size / 2), cur = new Float32Array(size / 2); const re = new Float64Array(size), im = new Float64Array(size);
  for (let t = 0; t < n; t++) {
    const at = t * hop - size / 2; im.fill(0);
    for (let i = 0; i < size; i++) { const k = at + i; re[i] = k >= 0 && k < x.length ? x[k] * w[i] : 0; }
    f.run(re, im); let s = 0;
    for (let k = 1; k < size / 2; k++) { cur[k] = Math.log1p(100 * Math.hypot(re[k], im[k]) / size * 4); const d = cur[k] - prev[k]; if (d > 0) s += d; }
    out[t] = s; [prev, cur] = [cur, prev];
  }
  return { curve: out, hop, rate: audio.rate };
}

/** Hits. sensitivity 0 (only the obvious ones) to 1 (everything). Returns frame positions. */
export function transients(audio, { sensitivity = 0.5, minGap = 0.05 } = {}) {
  const { curve, hop } = onsetCurve(audio), n = curve.length, W = Math.round(0.12 * audio.rate / hop), max = curve.reduce((a, b) => Math.max(a, b), 0);
  if (max < 1) return [];
  const mul = 2.6 - 1.7 * sensitivity, floor = max * (0.32 - 0.29 * sensitivity), x = mono(audio), out = [];
  for (let t = 0; t < n; t++) {
    const v = curve[t]; if (v < floor) continue;
    let top = true; for (let k = Math.max(0, t - 3); k <= Math.min(n - 1, t + 3); k++) if (curve[k] > v || (curve[k] === v && k < t)) { top = false; break; }
    if (!top) continue;
    let s = 0, c = 0; for (let k = Math.max(0, t - W); k <= Math.min(n - 1, t + W); k++) { s += curve[k]; c++; }
    if (v < s / c * mul) continue;
    // walk to the exact start: the first place near the peak where the level jumps
    const a = Math.max(0, t * hop - 1024), b = Math.min(x.length, t * hop + 768), blk = 32; let loud = 0; for (let i = a; i < b; i++) loud = Math.max(loud, Math.abs(x[i]));
    let before = 0; for (let i = Math.max(0, a - 512); i < a; i++) before = Math.max(before, Math.abs(x[i]));
    const th = before + (loud - before) * 0.2; let at = t * hop;
    for (let i = a; i < b; i += blk) { let p = 0; for (let k = i; k < Math.min(b, i + blk); k++) p = Math.max(p, Math.abs(x[k])); if (p >= th) { at = Math.max(0, i - blk); break; } }
    if (!out.length || at - out[out.length - 1] >= minGap * audio.rate) out.push(at);
  }
  return out.map(p => zeroCross(x, p));
}

/** Nearest place the wave passes through zero, going up to 1.5 ms back. Cuts there don't click. */
export function zeroCross(x, p, reach = 64) { for (let i = p; i > Math.max(1, p - reach); i--) if ((x[i - 1] <= 0 && x[i] > 0) || (x[i - 1] >= 0 && x[i] < 0)) return i; return Math.max(0, Math.min(x.length, Math.round(p))); }

/** Tempo in beats per minute, with a 0–1 confidence and where the first beat falls (frames). */
export function detectBpm(audio, { min = 70, max = 180 } = {}) {
  const a = audio.rate > 26000 ? resample(cut(audio, 0, audio.rate * 90), 22050) : cut(audio, 0, audio.rate * 90), secs = a.ch[0].length / a.rate;
  if (secs < 1) return null;
  const { curve, hop } = onsetCurve(a, 1024, 128), fps = a.rate / hop, n = curve.length; let mean = 0; for (const v of curve) mean += v / n;
  const c = Float32Array.from(curve, v => Math.max(0, v - mean));
  let e = 0; for (const v of c) e += v * v; if (e < 1e-6) return null;
  const ac = lag => { const i = Math.floor(lag), f = lag - i; let s = 0; for (let t = 0; t + i + 1 < n; t++) s += c[t] * (c[t + i] * (1 - f) + c[t + i + 1] * f); return s / e * (n / Math.max(n * 0.25, n - i)); };
  let best = null;
  for (let bpm = min; bpm <= max; bpm += 0.5) {
    const lag = 60 / bpm * fps; if (lag * 1.5 > n) continue;
    let s = 0, w = 0; for (const [m, k] of [[1, 1], [2, 0.8], [4, 0.6], [0.5, 0.4]]) if (lag * m < n * 0.8) { s += ac(lag * m) * k; w += k; }
    const v = s / w * Math.exp(-0.5 * (Math.log2(bpm / 118) / 0.9) ** 2); if (!best || v > best.v) best = { bpm, v };
  }
  if (!best || best.v <= 0.02) return null;
  const line = b => { const lag = 60 / b * fps; let s = 0; for (const m of [1, 2, 4, 8]) if (lag * m < n * 0.8) s += ac(lag * m); return s; };
  let bpm = best.bpm, top = line(bpm); for (let b = best.bpm - 1; b <= best.bpm + 1; b += 0.05) { const v = line(b); if (v > top) { top = v; bpm = b; } }
  // a loop is usually a whole number of beats long: if the file nearly is, trust its length
  const full = audio.ch[0].length / audio.rate; let loop = false;
  if (full < 40) { const beats = full * bpm / 60, r = Math.round(beats); if (r >= 2 && Math.abs(beats - r) / r < 0.015 && r % 2 === 0) { bpm = r * 60 / full; loop = true; } }
  const lag = 60 / bpm * fps; let off = 0, bs = -1; for (let o = 0; o < lag; o += 1) { let s = 0; for (let t = o; t < n; t += lag) s += c[Math.round(t)] || 0; if (s > bs * 1.0001) { bs = s; off = o; } }
  let first = Math.round(off * hop / a.rate * audio.rate); if (first > (60 / bpm - 0.03) * audio.rate || first < 0.02 * audio.rate) first = 0;
  return { bpm: Math.round(bpm * 100) / 100, confidence: Math.max(0, Math.min(1, best.v)), first, wholeLoop: loop };
}

const clean = (marks, start, end, min = 8) => { const m = [...new Set(marks.map(Math.round))].filter(p => p > start + min && p < end - min).sort((a, b) => a - b), out = []; for (const p of m) if (!out.length || p - out[out.length - 1] >= min) out.push(p); return out; };
/** Cut points → slices that sit back to back across [start, end]. */
export function toSlices(marks, start, end) { const p = [start, ...clean(marks, start, end), end], out = []; for (let i = 0; i + 1 < p.length; i++) out.push([p[i], p[i + 1]]); return out; }

export const equalParts = (start, end, count) => { count = Math.max(1, Math.min(999, Math.round(count))); const out = []; for (let i = 0; i < count; i++) out.push([Math.round(start + (end - start) * i / count), Math.round(start + (end - start) * (i + 1) / count)]); return out; };

/** division: how many slices fit in one bar of four beats (4 = one per beat, 16 = four per beat …). */
export function grid(start, end, rate, bpm, division, first = 0) {
  const step = 240 / bpm / division * rate, out = []; if (!(step > 16) || !Number.isFinite(step) || (end - start) / step > 2000) return [];
  const origin = first > start && first < end ? first : start; if (origin - start > step * 0.1) out.push([start, Math.round(origin)]);
  for (let i = 0; ; i++) { const a = Math.round(origin + i * step), b = Math.min(end, Math.round(origin + (i + 1) * step)); if (a >= end - step * 0.02) break; out.push([a, b]); }
  return out;
}

/** One entry point the app and the tests share. region: { start, end }. */
export function autoChop(audio, region, mode, p = {}) {
  const { start, end } = region, part = cut(audio, start, end);
  if (mode === 'transients') {
    let m = transients(part, p).map(x => x + start);
    if (p.max && m.length + 1 > p.max) m = m.slice(0, p.max - 1);
    let s = toSlices(m, start, end); // a hit right at the beginning is the first slice, not a sliver before it
    if (s.length > 1 && s[0][1] - s[0][0] < 0.03 * audio.rate) { s[1][0] = s[0][0]; s.shift(); }
    return s;
  }
  if (mode === 'silence') return soundRegions(part, { thresholdDb: p.thresholdDb ?? -45, gap: p.gap ?? 0.12, pad: 0.004 }).filter(([a, b]) => b - a > 0.01 * audio.rate).map(([a, b]) => [a + start, b + start]);
  if (mode === 'equal') return equalParts(start, end, p.count || 8);
  if (mode === 'grid') return grid(start, end, audio.rate, p.bpm, p.division, p.first ?? 0);
  throw new Error('Unknown chop mode ' + mode);
}
