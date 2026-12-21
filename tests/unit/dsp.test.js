import test from 'node:test'; import assert from 'node:assert/strict';
import * as D from '../../app/js/core/dsp.js';
import { tone, level } from './helpers.js';
const mid = a => a.slice(Math.floor(a.length * 0.1), Math.floor(a.length * 0.9));

for (const [from, to] of [[44100, 46875], [44100, 11025], [48000, 22050], [96000, 46875], [22050, 46875], [44100, 26250]]) test(`sample rate ${from} → ${to}: length, level and pitch`, () => {
  const t = tone(1000, 0.5, from), r = D.resample(t, to); assert.equal(r.rate, to); assert.equal(r.ch[0].length, Math.round(t.ch[0].length * to / from));
  const x = mid(r.ch[0]); assert.ok(Math.abs(level(x, to, 1000) - D.toDb(0.5)) < 0.05); let e = 0; const off = Math.floor(r.ch[0].length * 0.1); x.forEach((v, i) => { e = Math.max(e, Math.abs(v - 0.5 * Math.sin(2 * Math.PI * 1000 * (i + off) / to))); }); assert.ok(e < 0.001, 'error ' + e);
});
test('going down in rate removes what no longer fits instead of folding it back', () => { const r = D.resample(tone(9000, 0.5, 44100), 11025); assert.ok(D.toDb(D.peak({ ch: [mid(r.ch[0])] })) < -80); });
test('same rate returns the same audio untouched', () => { const t = tone(440, 0.1); assert.equal(D.resample(t, 44100), t); });
test('stereo to mono is the average of both sides; left and right pick one', () => {
  const s = { rate: 8000, ch: [Float32Array.of(1, 0.5), Float32Array.of(0, -0.5)] };
  assert.deepEqual([...D.channels(s, 'mono').ch[0]], [0.5, 0]); assert.deepEqual([...D.channels(s, 'left').ch[0]], [1, 0.5]); assert.deepEqual([...D.channels(s, 'right').ch[0]], [0, -0.5]); assert.equal(D.channels(s, 'keep').ch.length, 2); assert.equal(D.channels({ rate: 1, ch: [s.ch[0]] }, 'stereo').ch.length, 2);
});
test('custom trim keeps exactly the chosen part and leaves the original alone', () => { const t = tone(440, 1), copy = t.ch[0].slice(); const r = D.process(t, { start: 4410, end: 13230 }, { rate: 44100 }); assert.equal(r.audio.ch[0].length, 8820); assert.equal(r.audio.ch[0][10], t.ch[0][4420]); assert.deepEqual(t.ch[0], copy); });
test('fades start and end at zero and leave the middle alone', () => { const t = { rate: 1000, ch: [new Float32Array(1000).fill(1)] }, f = D.fade(t, 0.1, 0.2).ch[0]; assert.equal(f[0], 0); assert.equal(f[999], 0); assert.equal(f[500], 1); assert.ok(f[50] > 0.6 && f[50] < 0.8); assert.ok(f[900] < f[850]); });
test('fades longer than the sample do not break anything', () => { const f = D.fade({ rate: 1000, ch: [new Float32Array(50).fill(1)] }, 5, 5).ch[0]; assert.ok(f.every(Number.isFinite)); });
test('normalize reaches the chosen level', () => { const r = D.process(tone(300, 0.3, 44100, 0.1), {}, { normalize: true, normDb: -1 }); assert.ok(Math.abs(D.toDb(r.peak) + 1) < 0.02); });
test('normalizing silence stays silent', () => { const r = D.process({ rate: 44100, ch: [new Float32Array(4410)] }, {}, { normalize: true, limit: true, gainDb: 20 }); assert.equal(r.peak, 0); });
test('limiter never passes its ceiling and does not clip flat', () => { const t = tone(200, 0.5, 44100, 1.8, 2), r = D.limit(t, -1); assert.ok(D.peak(r) <= D.db(-1) + 1e-6); const x = mid(r.ch[0]); assert.ok(level(x, 44100, 600) - level(x, 44100, 200) < -35, 'distortion too high'); });
test('limiter leaves quiet audio untouched', () => { const t = tone(200, 0.1); assert.equal(D.limit(t, -0.3), t); });
test('silence removal: ends only, or everywhere', () => { const r = 8000, a = new Float32Array(r * 4); for (const s of [1, 2.5]) for (let i = 0; i < r * 0.5; i++) a[s * r + i] = 0.5 * Math.sin(i); const e = D.removeSilence({ rate: r, ch: [a] }, 'edges', -40).ch[0].length / r, all = D.removeSilence({ rate: r, ch: [a] }, 'all', -40).ch[0].length / r; assert.ok(Math.abs(e - 2) < 0.02, e); assert.ok(Math.abs(all - 1) < 0.03, all); });
test('a file that is all silence is left alone', () => { assert.equal(D.removeSilence({ rate: 8000, ch: [new Float32Array(800)] }, 'all', -50).ch[0].length, 800); });
test('loop points follow the audio through trimming, rate change and reverse', () => { const t = tone(440, 1), r = D.process(t, { start: 4410, end: 39690, loop: { start: 8820, end: 17640 } }, { rate: 22050 }); assert.deepEqual(r.loop, { start: 2205, end: 6615 }); const v = D.process(t, { loop: { start: 0, end: 11025 }, reverse: true }, { rate: 44100 }); assert.deepEqual(v.loop, { start: 33075, end: 44100 }); });
test('length is only shortened when asked', () => { const t = tone(100, 30, 8000); assert.equal(D.process(t, {}, {}).audio.ch[0].length, 240000); assert.equal(D.process(t, {}, { maxLen: 20 }).audio.ch[0].length, 160000); });
test('auto rate: keeps low rates, brings high ones to 46,875', () => { assert.equal(D.targetRate('auto', 22050), 22050); assert.equal(D.targetRate('auto', 44100), 44100); assert.equal(D.targetRate('auto', 96000), 46875); });
test('chops keep their balance: normalize uses the whole break as reference', () => { const t = tone(200, 1, 44100, 0.8); for (let i = 22050; i < 44100; i++) t.ch[0][i] *= 0.25; const a = D.process(t, { start: 0, end: 22050 }, { normalize: true, normDb: 0 }, { start: 0, end: 44100 }), b = D.process(t, { start: 22050, end: 44100 }, { normalize: true, normDb: 0 }, { start: 0, end: 44100 }); assert.ok(Math.abs(b.peak / a.peak - 0.25) < 0.01); });
test('very low rate, very short and empty inputs survive the whole chain', () => { for (const [n, rate] of [[1, 44100], [10, 44100], [2000, 4000]]) { const r = D.process({ rate, ch: [new Float32Array(n).fill(0.1)] }, { fadeIn: 1, fadeOut: 1 }, { rate: 4000, normalize: true, limit: true, silence: 'all' }); assert.ok(r.audio.ch[0].length >= 1); assert.ok(r.audio.ch[0].every(Number.isFinite)); } });
test('drawing data finds the peaks at any zoom', () => { const t = tone(10, 2, 44100, 0.7), s = D.summarize(t); for (const [a, b] of [[0, 88200], [0, 4410]]) { const p = D.peaks(t, a, b, 100, s); assert.ok(Math.abs(Math.max(...p) - 0.7) < 0.01); } });
