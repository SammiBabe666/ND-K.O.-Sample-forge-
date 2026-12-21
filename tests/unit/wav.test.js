import test from 'node:test'; import assert from 'node:assert/strict';
import { wavInfo, readPcm, writeWav, headerBytes } from '../../app/js/core/wav.js';
import { sniff, aiffInfo } from '../../app/js/core/formats.js';
import { tone } from './helpers.js';

const worst = (a, b) => { let m = 0; for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - b[i])); return m; };

for (const bits of [8, 12, 16, 24]) test(`WAV ${bits}-bit: write, read back, within one step`, () => {
  const t = tone(440, 0.2, 44100, 0.8, 2), buf = writeWav(t, { bits, dither: false }), i = wavInfo(buf), r = readPcm(buf, i);
  assert.equal(i.rate, 44100); assert.equal(i.channels, 2); assert.equal(i.frames, 8820); assert.equal(i.bits, bits === 12 ? 16 : bits);
  assert.equal(buf.byteLength, 44 + 8820 * 2 * i.bits / 8);
  assert.ok(worst(t.ch[1], r.ch[1]) <= 1 / 2 ** (bits - 1), 'error larger than one step');
});
test('12-bit simulation really has only 4,096 levels, inside a 16-bit file', () => {
  const buf = writeWav(tone(101.37, 1, 44100, 0.99), { bits: 12, dither: false }), s = new Int16Array(buf, 44);
  assert.ok(s.every(v => v % 16 === 0)); assert.ok(new Set(s).size > 1500); assert.ok(new Set(s).size <= 4096);
});
test('too-loud audio is clamped, never wrapped round', () => { const s = new Int16Array(writeWav({ rate: 8000, ch: [Float32Array.of(2, -2, 1, -1)] }, { dither: false }), 44); assert.deepEqual([...s], [32767, -32768, 32767, -32768]); });
test('digital silence stays silent with dither on', () => { assert.ok(new Int16Array(writeWav({ rate: 8000, ch: [new Float32Array(500)] }), 44).every(v => v === 0)); });
test('the same settings always give the same file', () => { const t = tone(300, 0.1); assert.deepEqual(new Uint8Array(writeWav(t)), new Uint8Array(writeWav(t))); });
test('loop points are written and read back', () => { const b = writeWav(tone(440, 0.1), { loop: { start: 100, end: 2000 } }); assert.deepEqual(wavInfo(b).loop, { start: 100, end: 2000 }); assert.equal(b.byteLength, headerBytes(true) + 4410 * 2); });
test('8-bit mono with an odd number of samples is padded properly', () => { const b = writeWav({ rate: 8000, ch: [new Float32Array(101)] }, { bits: 8 }); assert.equal(b.byteLength % 2, 0); assert.equal(wavInfo(b).frames, 101); });
test('32-bit float, extensible header, extra chunks', () => {
  const n = 64, b = new ArrayBuffer(12 + 48 + 12 + 8 + n * 4), d = new DataView(b), w = (o, s) => [...s].forEach((c, i) => d.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); d.setUint32(4, b.byteLength - 8, true); w(8, 'WAVE'); w(12, 'fmt '); d.setUint32(16, 40, true); d.setUint16(20, 0xFFFE, true); d.setUint16(22, 1, true); d.setUint32(24, 96000, true); d.setUint32(28, 384000, true); d.setUint16(32, 4, true); d.setUint16(34, 32, true); d.setUint16(44, 3, true);
  w(60, 'LIST'); d.setUint32(64, 3, true); w(72, 'data'); d.setUint32(76, n * 4, true); for (let i = 0; i < n; i++) d.setFloat32(80 + i * 4, i / n, true);
  const i = wavInfo(b); assert.equal(i.rate, 96000); assert.equal(i.float, true); assert.ok(Math.abs(readPcm(b, i).ch[0][32] - 0.5) < 1e-6);
});
test('a cut-off file is read as far as it goes', () => { const b = writeWav(tone(440, 0.5)).slice(0, 10044); assert.equal(wavInfo(b).frames, 5000); });
test('rubbish is refused, not decoded', () => { for (const b of [new ArrayBuffer(0), new ArrayBuffer(10), new ArrayBuffer(5000), new TextEncoder().encode('this is a text file, not audio at all, honestly').buffer]) assert.equal(sniff(b), null); });
test('AIFF big-endian and sowt', () => {
  const mk = comp => { const n = 100, c = comp ? 24 : 18, b = new ArrayBuffer(12 + 8 + c + 16 + n * 2), d = new DataView(b), w = (o, s) => [...s].forEach((x, i) => d.setUint8(o + i, x.charCodeAt(0)));
    w(0, 'FORM'); d.setUint32(4, b.byteLength - 8); w(8, comp ? 'AIFC' : 'AIFF'); w(12, 'COMM'); d.setUint32(16, c); d.setUint16(20, 1); d.setUint32(22, n); d.setUint16(26, 16); d.setUint16(28, 0x400E); d.setUint32(30, 0xAC440000); if (comp) w(38, comp);
    const o = 20 + c; w(o, 'SSND'); d.setUint32(o + 4, 8 + n * 2); for (let i = 0; i < n; i++) d.setInt16(o + 16 + i * 2, i * 100, comp === 'sowt'); return b; };
  for (const c of [null, 'sowt']) { const b = mk(c), i = aiffInfo(b); assert.equal(i.rate, 44100); assert.ok(Math.abs(readPcm(b, i).ch[0][50] - 5000 / 32768) < 1e-6); assert.equal(sniff(b).format, 'aiff'); }
});
