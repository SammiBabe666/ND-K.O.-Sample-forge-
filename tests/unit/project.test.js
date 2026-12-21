import test from 'node:test'; import assert from 'node:assert/strict';
import * as P from '../../app/js/core/project.js';
import { planExport, manifest, report } from '../../app/js/core/report.js';
import { ZipWriter, readZip, crc32 } from '../../app/js/core/zip.js';
import { cleanName, pattern, uniquePaths } from '../../app/js/core/names.js';
import { separate, blocks } from '../../app/js/core/separate.js';
import { devices, dev } from './helpers.js';

const file = (id, o = {}) => ({ id, name: id + '.wav', rate: 44100, channels: 2, frames: 88200, bits: 16, ...o });
test('project survives a save and load exactly', () => { const f = file('f1abc'), p = P.newProject('Night Drums'); p.samples.push(P.newSample(f, 'kick 01.wav')); p.samples[0].chop.slices = [{ id: 'c1abc', name: 'a', start: 0, end: 100, reverse: false }]; const q = P.cleanProject(JSON.parse(JSON.stringify(p))); assert.deepEqual(q, P.cleanProject(q)); assert.equal(q.samples[0].kind, 'kick'); assert.equal(q.id, p.id); });
test('damaged or hostile projects are repaired or refused', () => {
  assert.throws(() => P.cleanProject(null)); assert.throws(() => P.cleanProject({ samples: 'x' })); assert.throws(() => P.cleanProject({ schema: 99, samples: [] }), /newer/);
  const q = P.cleanProject({ name: '<img src=x>', samples: [null, { fileId: '../../x', name: '../../etc/passwd', out: { rate: 1e9, bits: 13, channels: 'up' }, edit: { start: -5, end: NaN }, chop: { slices: [{ start: 9, end: 1 }, { start: 1, end: 9 }] } }], budgets: { ep133: -4, __proto__: 3 } });
  const s = q.samples[0]; assert.equal(q.samples.length, 1); assert.ok(!/[/\\]/.test(s.name) && !/[./]/.test(s.fileId)); assert.equal(s.out.rate, 96000); assert.equal(s.out.bits, 16); assert.equal(s.edit.start, 0); assert.equal(s.chop.slices.length, 1); assert.deepEqual(q.budgets, {});
});
test('sliced samples export as their slices, in order', () => { const f = file('f1abc'), p = P.newProject(), s = P.newSample(f, 'break.wav'); p.samples.push(s); s.chop.slices = [{ id: 'c2abc', name: '', start: 44100, end: 88200 }, { id: 'c1abc', name: 'first', start: 0, end: 44100 }]; const m = new Map([[f.id, f]]), i = P.exportItems(p, m); assert.deepEqual(i.map(x => x.name), ['break 01', 'first']); assert.equal(i[0].seconds, 1); s.chop.use = false; assert.equal(P.exportItems(p, m).length, 1); });
test('names are safe on Mac and Windows', () => { assert.equal(cleanName('../..\\ké"y:?*<>|.  '), '.. ke y'.replace(/^\.+ /, '')); assert.equal(cleanName('CON'), 'sample'); assert.equal(cleanName('   '), 'sample'); const u = uniquePaths(); assert.deepEqual([u('A.wav'), u('a.wav'), u('a.wav')], ['A.wav', 'a 2.wav', 'a 3.wav']); });
test('bulk rename pattern', () => { assert.equal(pattern('{folder} {nnn} {name}', { name: 'tom', n: 7, folder: 'ritual' }), 'ritual 007 tom'); });
test('export plan: folders per device, slot numbers inside each device\'s own range', () => {
  const items = ['kick', 'vocal'].map((k, i) => ({ name: k, kind: k, collection: i ? 'My Ghosts' : '', seconds: 1 })), p = planExport(items, [dev('ep133'), dev('ep1320')], { ...P.EXPORT, naming: 'slot', startSlot: 1 }, 'Set: one');
  assert.deepEqual(p.files.map(f => f.path), ['Set one/EP-133 K.O. II/kicks/001 kick.wav', 'Set one/EP-133 K.O. II/My Ghosts/002 vocal.wav', 'Set one/EP-1320 Medieval/drums/221 kick.wav', 'Set one/EP-1320 Medieval/My Ghosts/222 vocal.wav']);
});
test('manifest and report are honest about what the ZIP is', () => { const it = { name: 'a', kind: 'kick', bits: 16, out: {}, seconds: 25 }, done = [{ path: 'x/y/a.wav', dev: null, slot: null, item: it, result: { rate: 46875, channels: 2, bits: 16, seconds: 25, bytes: 100, peakDb: -1 } }], m = manifest({ name: 'x' }, done, devices, {}, '1', 'r'), r = report({ name: 'x' }, done, devices, {}, '1'); assert.match(m.note, /Not a device backup/); assert.match(r, /not a device backup/); assert.match(r, /! a: 25\.0 s in stereo/); assert.match(r, /teenage\.engineering\/apps\/ep-sample-tool/); });
test('ZIP: write, read back, contents checked', async () => { const z = new ZipWriter(); await z.add('a/one.txt', 'hello'); await z.add('a/twö.bin', new Blob([new Uint8Array(100000).fill(7)])); const m = await readZip(z.finish()); assert.equal(await m.get('a/one.txt').text(), 'hello'); assert.equal((await m.get('a/twö.bin').blob()).size, 100000); assert.equal(crc32(new TextEncoder().encode('123456789')), 0xCBF43926); });
test('ZIP: unsafe and repeated names are refused, damage is noticed', async () => { const z = new ZipWriter(); await assert.rejects(z.add('../x', 'a')); await assert.rejects(z.add('/x', 'a')); await z.add('x', 'aaaaaaaa'); await assert.rejects(z.add('x', 'b')); const u = new Uint8Array(await z.finish().arrayBuffer()); u[33] ^= 1; const m = await readZip(new Blob([u])); await assert.rejects(m.get('x').blob(), /damaged/); await assert.rejects(readZip(new Blob(['nope'.repeat(20)])), /ZIP/); });
test('stem maths: stems add back up to the original, whatever the network says', async () => {
  const n = 44100 * 14, L = new Float32Array(n), R = new Float32Array(n); let s = 5; for (let i = 0; i < n; i++) { s = s * 16807 % 2147483647; L[i] = 0.3 * (s / 1073741824 - 1); R[i] = 0.3 * Math.sin(i / 20); }
  for (const overlap of [0, 64, 256]) { const out = await separate({ rate: 44100, ch: [L, R] }, { stems: ['a', 'b'], groups: { a: ['a'], b: ['b'] }, overlap, infer: async (k, m) => m.map((v, i) => v * (k === 'a' ? 0.2 + (i % 7) / 10 : 0.5)) }); let e = 0; for (let i = 0; i < n; i++) e = Math.max(e, Math.abs((out.a[0][i] + out.b[0][i]) / 32767 - L[i]), Math.abs((out.a[1][i] + out.b[1][i]) / 32767 - R[i])); assert.ok(e < 1e-3, `overlap ${overlap}: ${e}`); }
  assert.ok(blocks(44100, 64) === 1);
});
