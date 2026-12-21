/* Practice sounds, made here from scratch so there's nothing to license. */
import { writeWav } from '../core/wav.js';
const rnd = s => () => (s = s * 16807 % 2147483647) / 1073741823.5 - 1;
export function demoFiles() {
  const R = 44100, wav = (ch, name) => new File([writeWav({ rate: R, ch })], name, { type: 'audio/wav' });
  const beat = 60 / 86, n = Math.round(beat * 8 * R), a = new Float32Array(n), r = rnd(11);
  const add = (at, len, f) => { const o = Math.round(at * R); for (let i = 0; i < len * R && o + i < n; i++) a[o + i] += f(i / R); };
  for (let k = 0; k < 16; k++) { const t = k * beat / 2 + (k % 2 ? 0.018 : 0); add(t, 0.09, x => 0.16 * r() * Math.exp(-x * 60)); if ([0, 5, 8, 11].includes(k)) add(t, 0.4, x => 0.8 * Math.sin(2 * Math.PI * (46 * x + 1.6 * (1 - Math.exp(-x * 34)))) * Math.exp(-x * 8)); if (k % 8 === 4) add(t, 0.3, x => (0.42 * r() + 0.3 * Math.sin(2 * Math.PI * 186 * x)) * Math.exp(-x * 17)); }
  const bn = R * 3, bl = new Float32Array(bn), br = new Float32Array(bn); for (const [f, g, d] of [[1, 0.34, 1.1], [2.02, 0.2, 1.7], [2.41, 0.16, 2.2], [3.01, 0.13, 2.8], [4.5, 0.07, 4], [5.4, 0.05, 6]]) for (let i = 0; i < bn; i++) { const t = i / R, e = g * Math.exp(-t * d) * Math.min(1, t * 900); bl[i] += e * Math.sin(2 * Math.PI * 174 * f * t); br[i] += e * Math.sin(2 * Math.PI * 174.6 * f * t + 0.5); }
  const dn = R * 8, dl = new Float32Array(dn), dr = new Float32Array(dn), q = rnd(5); let z = 0; for (let i = 0; i < dn; i++) { const t = i / R, e = Math.min(1, t / 1.5, (8 - t) / 1.5); z += (q() - z) * 0.012; dl[i] = e * (0.2 * Math.sin(2 * Math.PI * 55 * t) + 0.13 * Math.sin(2 * Math.PI * 82.6 * t + Math.sin(t * 0.8)) + z * 0.9); dr[i] = e * (0.2 * Math.sin(2 * Math.PI * 55.3 * t) + 0.13 * Math.sin(2 * Math.PI * 82.2 * t + Math.sin(t * 0.6 + 1)) + z * 0.7); }
  return [wav([a], 'practice loop.wav'), wav([bl, br], 'practice bell.wav'), wav([dl, dr], 'practice drone.wav')];
}
