import fs from 'node:fs';
export const devices = JSON.parse(fs.readFileSync(new URL('../../app/data/devices.json', import.meta.url))).devices;
export const presets = JSON.parse(fs.readFileSync(new URL('../../app/data/presets.json', import.meta.url))).presets;
export const dev = id => devices.find(d => d.id === id);
export const tone = (hz, sec, rate = 44100, amp = 0.5, ch = 1) => { const n = Math.round(sec * rate), a = Float32Array.from({ length: n }, (_, i) => amp * Math.sin(2 * Math.PI * hz * i / rate)); return { rate, ch: ch === 2 ? [a, a.slice()] : [a] }; };
/** Level of one frequency in dB. */
export function level(x, rate, hz) { let re = 0, im = 0, w = 0; const n = x.length; for (let i = 0; i < n; i++) { const h = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n); re += x[i] * h * Math.cos(2 * Math.PI * hz * i / rate); im += x[i] * h * Math.sin(2 * Math.PI * hz * i / rate); w += h; } return 20 * Math.log10(2 * Math.hypot(re, im) / w + 1e-12); }
/** A drum loop with a known tempo: hits on every eighth note. */
export function drums(bpm, beats, rate = 44100, offset = 0) {
  const n = Math.round((offset + beats * 60 / bpm) * rate), a = new Float32Array(n), hits = []; let s = 7; const r = () => (s = s * 16807 % 2147483647) / 2147483647 * 2 - 1;
  for (let k = 0; k < beats * 2; k++) { const at = Math.round((offset + k * 30 / bpm) * rate), kick = k % 4 === 0, snare = k % 4 === 2; hits.push(at);
    for (let i = 0; i < rate * 0.18 && at + i < n; i++) { const t = i / rate; a[at + i] += kick ? 0.9 * Math.sin(2 * Math.PI * (50 + 80 * Math.exp(-t * 40)) * t + 0.4) * Math.exp(-t * 18) : snare ? 0.6 * r() * Math.exp(-t * 28) : 0.25 * r() * Math.exp(-t * 70); } }
  return { audio: { rate, ch: [a] }, hits };
}
