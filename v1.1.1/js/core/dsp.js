/* The processing engine. Pure functions on Float32Arrays: { rate, ch: [left, right?] }.
 * Nothing here ever writes to its input, so the original audio is always intact. */

export const db = x => 10 ** (x / 20);
export const toDb = x => x > 0 ? 20 * Math.log10(x) : -Infinity;

export function peak(audio) { let p = 0; for (const a of audio.ch) for (let i = 0; i < a.length; i++) { const v = a[i] < 0 ? -a[i] : a[i]; if (v > p) p = v; } return p; }

export function cut(audio, start, end) { const n = audio.ch[0].length, s = Math.max(0, Math.min(n, Math.round(start || 0))), e = Math.max(s, Math.min(n, Math.round(end == null ? n : end))); return { rate: audio.rate, ch: audio.ch.map(a => a.slice(s, e)) }; }

/** keep | stereo | mono (average of both sides) | left | right */
export function channels(audio, mode) {
  const [l, r] = audio.ch;
  if (mode === 'keep' || !mode) return audio;
  if (mode === 'stereo') return r ? audio : { rate: audio.rate, ch: [l, l.slice()] };
  if (!r || mode === 'left') return { rate: audio.rate, ch: [l] };
  if (mode === 'right') return { rate: audio.rate, ch: [r] };
  const m = new Float32Array(l.length); for (let i = 0; i < m.length; i++) m[i] = (l[i] + r[i]) * 0.5;
  return { rate: audio.rate, ch: [m] };
}

// ---------------------------------------------------------------- resampling
// Windowed-sinc interpolation (Kaiser window, 32 zero crossings each side). Going down in rate, the
// filter closes to the new top frequency first, so nothing folds back as false tones.
const Z = 32, PH = 512; let table = null;
function sincTable() {
  if (table) return table;
  const bes = x => { let s = 1, t = 1; for (let k = 1; k < 40; k++) { t *= (x / (2 * k)) ** 2; s += t; if (t < 1e-12 * s) break; } return s; };
  const beta = 9.5, b0 = bes(beta); table = new Float32Array(Z * PH + 2);
  for (let i = 0; i <= Z * PH; i++) { const x = i / PH, s = x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x); table[i] = s * bes(beta * Math.sqrt(Math.max(0, 1 - (x / Z) ** 2))) / b0; }
  return table;
}
export function resample(audio, rate) {
  rate = Math.round(rate);
  if (rate === audio.rate) return audio;
  const t = sincTable(), ratio = audio.rate / rate, n = audio.ch[0].length, m = Math.max(1, Math.round(n / ratio));
  const cutoff = Math.min(1, rate / audio.rate) * 0.965, half = Z / cutoff, scale = cutoff * PH;
  const ch = audio.ch.map(a => {
    const o = new Float32Array(m);
    for (let i = 0; i < m; i++) {
      const c = i * ratio, from = Math.max(0, Math.ceil(c - half)), to = Math.min(n - 1, Math.floor(c + half)); let s = 0;
      for (let k = from; k <= to; k++) { let x = (k - c) * scale; if (x < 0) x = -x; const j = x | 0; s += a[k] * (t[j] + (t[j + 1] - t[j]) * (x - j)); }
      o[i] = s * cutoff;
    }
    return o;
  });
  return { rate, ch };
}

// ---------------------------------------------------------------- silence
/** Loud parts as [start, end] frame pairs. Quieter than thresholdDb for longer than gap seconds counts as silence. */
export function soundRegions(audio, { thresholdDb = -50, gap = 0.15, pad = 0.005 } = {}) {
  const th = db(thresholdDb), n = audio.ch[0].length, g = Math.round(gap * audio.rate), p = Math.round(pad * audio.rate), out = [];
  let s = -1, last = -1;
  for (let i = 0; i < n; i++) {
    let loud = false; for (const a of audio.ch) if (a[i] > th || a[i] < -th) { loud = true; break; }
    if (loud) { if (s < 0) s = i; last = i; } else if (s >= 0 && i - last > g) { out.push([s, last + 1]); s = -1; }
  }
  if (s >= 0) out.push([s, last + 1]);
  const r = []; for (const [a, b] of out) { const x = Math.max(0, a - p), y = Math.min(n, b + p); if (r.length && x <= r[r.length - 1][1]) r[r.length - 1][1] = y; else r.push([x, y]); }
  return r;
}
/** mode: off | edges | all. Joins are given a 2 ms blend so they don't click. */
export function removeSilence(audio, mode, thresholdDb) {
  if (!mode || mode === 'off') return audio;
  const r = soundRegions(audio, { thresholdDb }); if (!r.length) return audio;
  if (mode === 'edges' || r.length === 1) return cut(audio, r[0][0], r[r.length - 1][1]);
  const len = r.reduce((s, [a, b]) => s + b - a, 0), f = Math.max(1, Math.round(audio.rate * 0.002));
  return { rate: audio.rate, ch: audio.ch.map(a => { const o = new Float32Array(len); let w = 0; r.forEach(([x, y], k) => { const L = y - x; for (let i = 0; i < L; i++) { let g = 1; if (k > 0 && i < f) g = i / f; if (k < r.length - 1 && L - 1 - i < f) g = Math.min(g, (L - 1 - i) / f); o[w++] = a[x + i] * g; } }); return o; }) };
}

// ---------------------------------------------------------------- level
export function gain(audio, g) { return g === 1 ? audio : { rate: audio.rate, ch: audio.ch.map(a => { const o = new Float32Array(a.length); for (let i = 0; i < o.length; i++) o[i] = a[i] * g; return o; }) }; }

/** Look-ahead peak limiter: turns loud moments down smoothly instead of chopping their tops off. Both sides move together. */
export function limit(audio, ceilingDb = -0.3, releaseMs = 60) {
  const c = db(ceilingDb), n = audio.ch[0].length, L = Math.max(1, Math.round(audio.rate * 0.003)), rel = Math.exp(-1 / (audio.rate * releaseMs / 1000));
  const need = new Float32Array(n); let any = false;
  for (let i = 0; i < n; i++) { let p = 0; for (const a of audio.ch) { const v = Math.abs(a[i]); if (v > p) p = v; } need[i] = p > c ? c / p : 1; if (p > c) any = true; }
  if (!any) return audio;
  // smallest gain needed within the next L frames, then smoothed over L frames: always reaches the target in time
  const q = new Int32Array(n + 1); let h = 0, t = 0; const low = new Float32Array(n);
  for (let i = n - 1; i >= 0; i--) { while (t > h && need[q[t - 1]] >= need[i]) t--; q[t++] = i; while (q[h] > i + L) h++; low[i] = need[q[h]]; }
  const env = new Float32Array(n); let g = 1; for (let i = 0; i < n; i++) { g = low[i] < g ? low[i] : 1 - (1 - g) * rel; if (g > low[i]) g = low[i]; env[i] = g; }
  let sum = 0; const sm = new Float32Array(n); for (let i = 0; i < n; i++) { sum += env[i]; if (i >= L) sum -= env[i - L]; sm[i] = sum / Math.min(i + 1, L); }
  return { rate: audio.rate, ch: audio.ch.map(a => { const o = new Float32Array(n); for (let i = 0; i < n; i++) { const v = a[i] * sm[i]; o[i] = v > c ? c : v < -c ? -c : v; } return o; }) };
}

export function fade(audio, inSec, outSec) {
  const n = audio.ch[0].length, a = Math.min(n, Math.round((inSec || 0) * audio.rate)), b = Math.min(n, Math.round((outSec || 0) * audio.rate));
  if (!a && !b) return audio;
  return { rate: audio.rate, ch: audio.ch.map(x => { const o = x.slice(); for (let i = 0; i < a; i++) o[i] *= Math.sin(i / a * Math.PI / 2); for (let i = 0; i < b; i++) o[n - 1 - i] *= Math.sin(i / b * Math.PI / 2); return o; }) };
}

export function reverse(audio) { return { rate: audio.rate, ch: audio.ch.map(a => a.slice().reverse()) }; }

/** Round to a bit depth without writing a file, so previews sound like the export. */
export function quantize(audio, bits) { if (bits >= 16) return audio; const L = 2 ** (bits - 1); return { rate: audio.rate, ch: audio.ch.map(a => { const o = new Float32Array(a.length); for (let i = 0; i < o.length; i++) o[i] = Math.max(-1, Math.min((L - 1) / L, Math.round(a[i] * L) / L)); return o; }) }; }

// ---------------------------------------------------------------- the chain
export const DEVICE_RATE = 46875;
export const DEFAULT_OUT = Object.freeze({ rate: 'auto', bits: 16, channels: 'keep', dither: true, maxLen: null, normalize: false, normDb: -1, gainDb: 0, limit: false, ceilDb: -0.3, silence: 'off', silenceDb: -50 });
export const DEFAULT_EDIT = Object.freeze({ start: 0, end: null, fadeIn: 0, fadeOut: 0, reverse: false, loop: null });

/** 'auto' keeps the file's own rate, except above 46,875 Hz, which these samplers don't use. */
export const targetRate = (rate, source) => rate === 'auto' || !rate ? Math.min(source, DEVICE_RATE) : Math.round(rate);
export const targetChannels = (mode, source) => mode === 'stereo' ? 2 : mode === 'keep' || !mode ? Math.min(2, source) : 1;

/** Run every step in a fixed order. ref: optional second region whose loudest point sets the
 *  normalize level, so chops of one break keep their balance with each other. */
export function process(src, edit = {}, out = {}, ref = null) {
  const e = { ...DEFAULT_EDIT, ...edit }, o = { ...DEFAULT_OUT, ...out };
  const n = src.ch[0].length, start = Math.max(0, Math.min(n, Math.round(e.start || 0))), end = e.end == null ? n : Math.max(start, Math.min(n, Math.round(e.end)));
  let a = channels(cut(src, start, end), o.channels), loop = e.loop && e.loop.end > e.loop.start ? { start: e.loop.start - start, end: e.loop.end - start } : null;
  const len0 = a.ch[0].length;
  if (e.reverse) { a = reverse(a); if (loop) loop = { start: len0 - loop.end, end: len0 - loop.start }; }
  if (o.silence && o.silence !== 'off') { a = removeSilence(a, o.silence, o.silenceDb); if (a.ch[0].length !== len0) loop = null; }
  if (o.maxLen && a.ch[0].length > o.maxLen * a.rate) a = cut(a, 0, o.maxLen * a.rate);
  const before = a.ch[0].length, rate = targetRate(o.rate, src.rate);
  a = resample(a, rate);
  let g = db(o.gainDb || 0);
  if (o.normalize) { const p = peak(ref ? channels(cut(src, ref.start, ref.end), o.channels) : a); if (p > 1e-6) g *= db(o.normDb) / p; }
  a = gain(a, g);
  if (o.limit) a = limit(a, o.ceilDb);
  a = fade(a, e.fadeIn, e.fadeOut);
  if (loop) { const k = a.ch[0].length / Math.max(1, before); loop = { start: Math.max(0, Math.round(loop.start * k)), end: Math.min(a.ch[0].length, Math.round(loop.end * k)) }; if (loop.end - loop.start < 2) loop = null; }
  return { audio: a, loop, peak: peak(a) };
}

/** Expected length in seconds without rendering. Silence removal can only make it shorter. */
export function plannedSeconds(srcFrames, srcRate, edit = {}, out = {}) {
  const s = Math.max(0, edit.start || 0), e = edit.end == null ? srcFrames : Math.min(srcFrames, edit.end), d = Math.max(0, e - s) / srcRate;
  return out.maxLen ? Math.min(d, out.maxLen) : d;
}

// ---------------------------------------------------------------- waveform drawing data
/** min/max pairs for `buckets` columns between two frames. */
export function peaks(audio, from, to, buckets, summary) {
  const n = audio.ch[0].length, out = new Float32Array(buckets * 2), span = (to - from) / buckets, B = 256;
  for (let b = 0; b < buckets; b++) {
    let s = Math.floor(from + b * span), e = Math.max(s + 1, Math.floor(from + (b + 1) * span)); if (s < 0) s = 0; if (e > n) e = n;
    let lo = 0, hi = 0, first = true; const put = (l, h) => { if (first) { lo = l; hi = h; first = false; } else { if (l < lo) lo = l; if (h > hi) hi = h; } };
    if (summary && e - s > B * 4) { for (let k = Math.ceil(s / B), z = Math.floor(e / B); k < z; k++) put(summary[k * 2], summary[k * 2 + 1]); }
    else for (const a of audio.ch) for (let i = s; i < e; i++) put(a[i], a[i]);
    out[b * 2] = lo; out[b * 2 + 1] = hi;
  }
  return out;
}
export function summarize(audio) { const n = audio.ch[0].length, B = 256, out = new Float32Array(Math.ceil(n / B) * 2); for (let b = 0; b * B < n; b++) { let lo = 1e9, hi = -1e9; for (const a of audio.ch) for (let i = b * B, e = Math.min(n, i + B); i < e; i++) { if (a[i] < lo) lo = a[i]; if (a[i] > hi) hi = a[i]; } out[b * 2] = lo; out[b * 2 + 1] = hi; } return out; }
