/* Stem separation around the neural network: sound → spectrogram → network → masks → sound.
 * The network itself is passed in as `infer`, so this file runs in the worker and in the tests.
 * Method and numbers follow Deezer's Spleeter (MIT): 44,100 Hz stereo, 4096-point frames every 1024,
 * blocks of 512 frames × 1024 bands, soft masks from the squared stem estimates. */
import { FFT, hann } from './fft.js';

export const RATE = 44100, SIZE = 4096, HOP = 1024, T = 512, F = 1024;
const NORM = 2 / 3;                 // four overlapping squared Hann windows add up to 1.5

/** How many network blocks a length needs. overlap: frames shared by neighbouring blocks. */
export const blocks = (frames, overlap) => { const n = Math.ceil((frames + SIZE) / HOP); return Math.max(1, Math.ceil((n - overlap) / (T - overlap))); };

/**
 * audio: { rate: 44100, ch: [left, right] }
 * stems: ['vocals', …]   groups: { vocals: ['vocals'], instrumental: ['drums','bass','other'] } what to write out
 * infer(stem, Float32Array(2*T*F)) → Promise<Float32Array(2*T*F)>
 * Returns { name: [Int16Array, Int16Array] }. The stems always add back up to the original.
 */
export async function separate(audio, { stems, groups, overlap = 64, infer, progress = () => {} }) {
  if (audio.rate !== RATE || audio.ch.length !== 2) throw new Error('separate() needs 44,100 Hz stereo');
  const [L, R] = audio.ch, len = L.length, total = blocks(len, overlap), fft = new FFT(SIZE), win = hann(SIZE), names = Object.keys(groups);
  const out = {}, tail = {}; for (const g of names) { out[g] = [new Int16Array(len), new Int16Array(len)]; tail[g] = [new Float32Array((T - 1) * HOP + SIZE + HOP), new Float32Array((T - 1) * HOP + SIZE + HOP)]; }
  const H = SIZE / 2 + 1, sr = new Float32Array(T * H * 2), si = new Float32Array(T * H * 2), mag = new Float32Array(2 * T * F), re = new Float64Array(SIZE), im = new Float64Array(SIZE);
  const step = T - overlap;
  for (let b = 0; b < total; b++) {
    const f0 = b * step; mag.fill(0);
    for (let t = 0; t < T; t++) {                   // left goes in the real part, right in the imaginary part: one transform does both
      const at = (f0 + t) * HOP - SIZE + HOP; let any = false;
      for (let i = 0; i < SIZE; i++) { const k = at + i; if (k >= 0 && k < len) { re[i] = L[k] * win[i]; im[i] = R[k] * win[i]; any = true; } else { re[i] = 0; im[i] = 0; } }
      if (any) fft.run(re, im);
      for (let k = 0; k < H; k++) {
        const m = (SIZE - k) % SIZE, lr = (re[k] + re[m]) / 2, li = (im[k] - im[m]) / 2, rr = (im[k] + im[m]) / 2, ri = (re[m] - re[k]) / 2, o = t * H + k;
        sr[o] = lr; si[o] = li; sr[T * H + o] = rr; si[T * H + o] = ri;
        if (k < F) { mag[t * F + k] = Math.hypot(lr, li); mag[T * F + t * F + k] = Math.hypot(rr, ri); }
      }
    }
    const est = {}; for (let s = 0; s < stems.length; s++) { est[stems[s]] = await infer(stems[s], mag); progress((b + (s + 1) / stems.length) / total * 0.97, b, total); }
    const sum = new Float32Array(2 * T * F).fill(1e-10); for (const s of stems) { const e = est[s]; for (let i = 0; i < sum.length; i++) sum[i] += e[i] * e[i]; }
    for (const g of names) {
      const mask = new Float32Array(2 * T * F), k0 = 1e-10 / stems.length;
      for (const s of groups[g]) { const e = est[s]; for (let i = 0; i < mask.length; i++) mask[i] += (e[i] * e[i] + k0) / sum[i]; }
      const [tl, tr] = tail[g];
      for (let t = 0; t < T; t++) {
        // neighbouring blocks cross-fade into each other over the shared frames
        let w = NORM; if (overlap) { if (b > 0 && t < overlap) w *= (t + 0.5) / overlap; if (b < total - 1 && t >= T - overlap) w *= (T - t - 0.5) / overlap; }
        const ml = t * F, mr = T * F + t * F, o = t * H;
        // the network only sees up to 11 kHz. Above that, use the average mask of the top 3 kHz it does see
        let al = 0, ar = 0; for (let k = F - 280; k < F; k++) { al += mask[ml + k]; ar += mask[mr + k]; } al /= 280; ar /= 280;
        re.fill(0); im.fill(0);
        for (let k = 0; k < H; k++) {
          const gl = (k < F ? mask[ml + k] : al) * w, gr = (k < F ? mask[mr + k] : ar) * w, lr = sr[o + k] * gl, li = si[o + k] * gl, rr = sr[T * H + o + k] * gr, ri = si[T * H + o + k] * gr;
          re[k] = lr - ri; im[k] = li + rr; if (k > 0 && k < SIZE / 2) { re[SIZE - k] = lr + ri; im[SIZE - k] = rr - li; }
        }
        fft.run(re, im, true);
        const p = t * HOP; for (let i = 0; i < SIZE; i++) { tl[p + i] += re[i] * win[i]; tr[p + i] += im[i] * win[i]; }
      }
      // everything before the next block's first frame is finished: write it out and slide along
      const first = f0 * HOP - SIZE + HOP, done = b === total - 1 ? tl.length : step * HOP;
      const put = (dst, src) => { for (let i = 0; i < done; i++) { const k = first + i; if (k >= 0 && k < len) { const v = Math.round(src[i] * 32767); dst[k] = v > 32767 ? 32767 : v < -32768 ? -32768 : v; } } src.copyWithin(0, done); src.fill(0, src.length - done); };
      put(out[g][0], tl); put(out[g][1], tr);
    }
    progress((b + 1) / total, b + 1, total);
  }
  return out;
}

/** What each choice in the app runs. Masks compare the stems with each other, so every network in a set is needed even for one stem. */
export const MODES = {
  vocal: { label: 'Vocals and instrumental', stems: { fast: ['vocals', 'accompaniment'], best: ['vocals', 'drums', 'bass', 'other'] }, groups: { fast: { vocals: ['vocals'], instrumental: ['accompaniment'] }, best: { vocals: ['vocals'], instrumental: ['drums', 'bass', 'other'] } } },
  drums: { label: 'Drums only', stems: { best: ['vocals', 'drums', 'bass', 'other'] }, groups: { best: { drums: ['drums'] } } },
  bass: { label: 'Bass only', stems: { best: ['vocals', 'drums', 'bass', 'other'] }, groups: { best: { bass: ['bass'] } } },
  four: { label: 'All four stems', stems: { best: ['vocals', 'drums', 'bass', 'other'] }, groups: { best: { vocals: ['vocals'], drums: ['drums'], bass: ['bass'], other: ['other'] } } }
};
