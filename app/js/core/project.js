/* What a project is, how it becomes export items, and how an old or untrusted one is made safe.
 * A project holds settings only. Audio lives in the file store and is never rewritten. */
import { DEFAULT_OUT, DEFAULT_EDIT, plannedSeconds, targetRate, targetChannels } from './dsp.js';
import { cleanName, stem } from './names.js';

export const SCHEMA = 1;
export const KINDS = { kick: 'kick', snare: 'snare', hat: 'hi-hat', perc: 'percussion', bass: 'bass', melodic: 'melodic', vocal: 'vocal', loop: 'loop or break', texture: 'texture', fx: 'fx', other: 'other' };
let seq = 0;
export const newId = p => p + Date.now().toString(36) + (seq++).toString(36) + Math.random().toString(36).slice(2, 7);
export const now = () => new Date().toISOString();

export const newProject = name => ({ schema: SCHEMA, id: newId('p'), name: name || 'Untitled project', created: now(), modified: now(), devices: ['ep133'], budgets: {}, samples: [], collections: [], export: { ...EXPORT } });
export const EXPORT = Object.freeze({ naming: 'number', startSlot: 1, layout: 'device', folders: true, manifest: true, report: true });
export const newSample = (file, name) => ({ id: newId('s'), fileId: file.id, name: cleanName(stem(name || file.name)), kind: guessKind(name || file.name), collection: '', out: { ...DEFAULT_OUT }, edit: { ...DEFAULT_EDIT }, chop: { bpm: null, first: 0, slices: [], use: true } });

/** A gentle guess from the file name. It only decides the folder, and can be changed. */
export function guessKind(n) {
  const s = ' ' + String(n).toLowerCase().replace(/[^a-z0-9]+/g, ' ') + ' ';
  const rules = [['kick', / (kick|kik|kck|bd|bassdrum)\w* /], ['snare', / (snare|snr|sd|clap|rim)\w* /], ['hat', / (hat|hats|hh|hihat|oh|ch|cymbal|ride|crash)\w* /], ['loop', / (loop|break|breaks|amen|groove|beat)\w* /], ['bass', / (bass|sub|808|reese)\w* /], ['vocal', / (vox|vocal|voice|choir|chant|acapella|whisper|vocals)\w* /], ['perc', / (perc|tom|conga|bongo|shaker|tamb|drum|bell|wood|timbale)\w* /], ['texture', / (pad|drone|ambien|atmos|texture|noise|field)\w* /], ['fx', / (fx|sfx|riser|impact|siren|sweep|hit|foley)\w* /], ['melodic', / (key|keys|piano|synth|lead|string|strings|flute|lute|harp|hurdy|organ|guitar|chord|melody|pluck|skank|horn)\w* /]];
  for (const [k, r] of rules) if (r.test(s)) return k;
  return 'other';
}

/** What one sample will become. Sliced samples become one item per slice. files: Map id → file facts. */
export function exportItems(project, files, only) {
  const out = [];
  for (const s of project.samples) {
    if (only && !only.has(s.id)) continue;
    const f = files.get(s.fileId); if (!f) continue;
    const rate = targetRate(s.out.rate, f.rate), channels = targetChannels(s.out.channels, f.channels), base = { sampleId: s.id, fileId: s.fileId, kind: s.kind, collection: s.collection, rate, channels, bits: s.out.bits, out: s.out };
    if (s.chop.use && s.chop.slices.length) {
      const ref = { start: Math.min(...s.chop.slices.map(x => x.start)), end: Math.max(...s.chop.slices.map(x => x.end)) };
      s.chop.slices.forEach((c, i) => { const edit = { ...DEFAULT_EDIT, start: c.start, end: c.end, reverse: !!c.reverse, fadeIn: 0, fadeOut: Math.min(0.003, (c.end - c.start) / f.rate / 4) }, o = { ...s.out, silence: 'off' };
        out.push({ ...base, out: o, sliceId: c.id, slice: i + 1, name: c.name || `${s.name} ${String(i + 1).padStart(2, '0')}`, edit, ref, loop: null, seconds: plannedSeconds(f.frames, f.rate, edit, o) }); });
    } else out.push({ ...base, name: s.name, edit: s.edit, ref: null, loop: s.edit.loop && (s.out.silence || 'off') === 'off' ? s.edit.loop : null, seconds: plannedSeconds(f.frames, f.rate, s.edit, s.out), upTo: s.out.silence !== 'off' });
  }
  return out;
}

// ---------------------------------------------------------------- safety: anything loaded or imported goes through here
const num = (v, lo, hi, d) => typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d;
const pick = (v, list, d) => list.includes(v) ? v : d;
const text = (v, n, d = '') => typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n) || d : d;
const ident = (v, p) => typeof v === 'string' && /^[\w-]{3,64}$/.test(v) ? v : newId(p);

export function cleanOut(o = {}) {
  return { rate: o.rate === 'auto' ? 'auto' : Math.round(num(o.rate, 4000, 96000, 0)) || 'auto', bits: pick(o.bits, [8, 12, 16, 24], 16), channels: pick(o.channels, ['keep', 'stereo', 'mono', 'left', 'right'], 'keep'), dither: o.dither !== false, maxLen: o.maxLen == null ? null : num(o.maxLen, 0.01, 3600, null), normalize: !!o.normalize, normDb: num(o.normDb, -40, 0, -1), gainDb: num(o.gainDb, -40, 40, 0), limit: !!o.limit, ceilDb: num(o.ceilDb, -20, 0, -0.3), silence: pick(o.silence, ['off', 'edges', 'all'], 'off'), silenceDb: num(o.silenceDb, -90, -10, -50) };
}
export function cleanProject(p) {
  if (!p || typeof p !== 'object' || !Array.isArray(p.samples)) throw new Error('This isn\'t a K.O. Sample Forge project.');
  if (p.schema > SCHEMA) throw new Error('This project was made with a newer version of K.O. Sample Forge. Reload the page to update, then try again.');
  const F = v => num(v, 0, 2 ** 40, 0), date = v => typeof v === 'string' && !isNaN(Date.parse(v)) ? v : now();
  const budgets = {}; for (const [k, v] of Object.entries(p.budgets || {})) if (/^[\w-]{1,20}$/.test(k) && typeof v === 'number' && v >= 1) budgets[k] = Math.min(4096, v);
  const x = p.export || {};
  return {
    schema: SCHEMA, id: ident(p.id, 'p'), name: text(p.name, 60, 'Untitled project'), created: date(p.created), modified: date(p.modified),
    devices: Array.isArray(p.devices) ? [...new Set(p.devices.filter(d => typeof d === 'string' && /^[\w-]{1,20}$/.test(d)))].slice(0, 12) : ['ep133'], budgets,
    collections: Array.isArray(p.collections) ? [...new Set(p.collections.map(c => cleanCollection(c)).filter(Boolean))].slice(0, 100) : [],
    export: { naming: pick(x.naming, ['plain', 'number', 'slot'], 'number'), startSlot: Math.round(num(x.startSlot, 1, 999, 1)), layout: pick(x.layout, ['device', 'flat'], 'device'), folders: x.folders !== false, manifest: x.manifest !== false, report: x.report !== false },
    samples: p.samples.slice(0, 5000).filter(s => s && typeof s === 'object' && typeof s.fileId === 'string').map(s => {
      const e = s.edit || {}, c = s.chop || {}, loop = e.loop && F(e.loop.end) > F(e.loop.start) ? { start: F(e.loop.start), end: F(e.loop.end) } : null;
      return { id: ident(s.id, 's'), fileId: ident(s.fileId, 'f'), name: cleanName(s.name), kind: KINDS[s.kind] ? s.kind : 'other', collection: cleanCollection(s.collection), out: cleanOut(s.out),
        edit: { start: F(e.start), end: e.end == null ? null : F(e.end), fadeIn: num(e.fadeIn, 0, 600, 0), fadeOut: num(e.fadeOut, 0, 600, 0), reverse: !!e.reverse, loop },
        chop: { bpm: c.bpm == null ? null : num(c.bpm, 20, 400, null), first: F(c.first), use: c.use !== false, slices: Array.isArray(c.slices) ? c.slices.slice(0, 999).filter(z => z && F(z.end) > F(z.start)).map(z => ({ id: ident(z.id, 'c'), name: text(z.name, 40), start: F(z.start), end: F(z.end), reverse: !!z.reverse })) : [] } };
    })
  };
}
export const cleanCollection = c => { const t = text(c, 40); return t ? cleanName(t) : ''; };
