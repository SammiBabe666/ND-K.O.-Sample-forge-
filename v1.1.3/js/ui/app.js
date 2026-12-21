/* K.O. Sample Forge: puts the stations together and answers every button.
 * Each station is a function that returns its HTML. After a change the open station is drawn again. */
import { $, $$, html, raw, paint, toast, dialog, closeDialog, ask, batch, save, debounce, clock } from './dom.js';
import * as store from './store.js';
import * as E from './engine.js';
import * as P from './player.js';
import * as A from './audition.js';
import { S, sample, fact, devs, items, commit, back, canUndo, canRedo, refresh, onState, openProject, freshProject, setField, flush } from './state.js';
import { memory, size, commonPlan, secs, hz, RATES } from '../core/compat.js';
import { cleanOut, cleanProject, newSample, newId, now, exportItems, cleanCollection, KINDS } from '../core/project.js';
import { cleanName, pattern, stem, uniquePaths } from '../core/names.js';
import { DEFAULT_OUT, DEFAULT_EDIT, DEVICE_RATE } from '../core/dsp.js';
import { ZipWriter } from '../core/zip.js';
import { planExport, manifest, report } from '../core/report.js';
import { devices } from './st-devices.js';
import { importer } from './st-import.js';
import { editor, mountEditor } from './st-edit.js';
import { chopper, mountChop, C, slice } from './st-chop.js';
import * as Stems from './st-stems.js';
import { samples, rows, B } from './st-samples.js';
import { memoryStation, K } from './st-memory.js';
import { exporter, X, chosen } from './st-export.js';
import { demoFiles } from './demo.js';

const stations = { devices, import: importer, edit: editor, stems: Stems.stems, chop: chopper, samples, memory: memoryStation, export: exporter };
let wave = null, waveView = null;

// ------------------------------------------------------------------ drawing the page
function drawBar() {
  const p = S.p, l = items(); paint($('#bar'), html`<input type="text" class="pname" id="pname" value="${p.name}" maxlength="60" aria-label="project name"><span class="saved ${S.saved === 'failed' ? 'bad' : ''}">${{ saved: 'saved here', saving: 'saving…', failed: 'not saved', temporary: 'not kept: this window is private' }[S.saved]}</span>
  <span class="row"><button type="button" class="btn sm ic" data-a="undo" aria-label="undo" title="undo" ${canUndo() ? '' : raw('disabled')}>↶</button><button type="button" class="btn sm ic" data-a="redo" aria-label="redo" title="redo" ${canRedo() ? '' : raw('disabled')}>↷</button><button type="button" class="btn sm" data-a="projects">projects</button></span>
  <span class="minis">${devs().map(d => { const m = memory(l, d, p.budgets); return html`<button type="button" class="mini ${m.over ? 'over' : ''}" data-go="memory" style="--c:${d.color}" aria-label="${d.name}: ${m.percent.toFixed(0)} percent of memory used"><span>${m.percent < 10 ? m.percent.toFixed(1) : Math.round(m.percent)}%</span><b>${d.name}</b><i class="meter ${m.over ? 'over' : ''}"><i style="width:${Math.min(100, m.percent)}%"></i></i></button>`; })}${devs().length ? '' : html`<button type="button" class="mini" data-go="devices">choose a sampler</button>`}</span>`);
}
function drawStation() {
  for (const t of $$('#tabs [data-tab]')) t.setAttribute('aria-selected', t.dataset.tab === S.tab);
  if (wave) { waveView = { f: wave.f.id, from: wave.from, to: wave.to }; wave.free(); wave = null; }
  const el = $('#station'); el.setAttribute('aria-labelledby', 'tab-' + S.tab); paint(el, stations[S.tab]());
  const m = { edit: mountEditor, chop: mountChop }[S.tab]; if (m) { wave = m({ seek: f => A.seekFrame(S.cur, f), playSlice, cutAt }); if (wave && waveView && waveView.f === wave.f.id) wave.view(waveView.from, waveView.to); }
}
function go(tab) { if (!stations[tab]) return; const ch = S.tab !== tab; S.tab = tab; if (ch) { drawStation(); const t = $('#tab-' + tab); t.scrollIntoView({ block: 'nearest', inline: 'center' }); toStation(); } }
function toStation() { const y = $('.wrap .bar').getBoundingClientRect().bottom + scrollY; if (scrollY > y) scrollTo({ top: y }); }
onState(w => { drawBar(); if (w !== 'bar') { drawStation(); drawPlayer(); } });

function drawPlayer() {
  const s = P.state, cur = sample(), k = s.key, i = P.info(), d = P.duration(); paint($('#player'), html`<button type="button" class="btn go pp" data-a="play" aria-label="${s.playing ? 'pause' : 'play'}" ${cur || k ? '' : raw('disabled')}>${s.playing ? '❚❚' : '▶'}</button>
  <div class="row" style="flex-wrap:nowrap"><div class="seg" role="group" aria-label="compare"><button type="button" data-ab="a" aria-pressed="${s.which === 'a'}" ${k?.startsWith('x:') ? raw('disabled') : ''} title="the original">A<span class="vh2"> original</span></button><button type="button" data-ab="b" aria-pressed="${s.which === 'b'}" title="with your settings">B<span class="vh2"> yours</span></button></div><button type="button" class="btn ic" data-a="ploop" aria-pressed="${s.loop}" aria-label="repeat" title="repeat">↻</button></div>
  <div class="who"><b>${s.label || cur?.name || 'nothing to play yet'}</b><span>${k && i ? `${s.which === 'a' ? 'original' : 'yours'} · ${hz(i.rate)} · ${i.channels > 1 ? 'stereo' : 'mono'}` : cur ? 'press play' : 'bring in a sound first'}</span></div>
  <div class="tm"><span id="pt">${clock(P.position())}</span><input type="range" id="scrub" min="0" max="1000" value="${d ? P.position() / d * 1000 : 0}" aria-label="position" ${k ? '' : raw('disabled')}><span>${clock(d)}</span></div>
  <label class="vol">volume<input type="range" id="vol" min="0" max="1" step="0.01" value="${s.volume}"></label>`);
}
P.onChange((s, tick) => { if (!tick) return drawPlayer(); const d = P.duration(), r = $('#scrub'); if (r && !r.matches(':active')) r.value = P.position() / d * 1000; const t = $('#pt'); if (t) t.textContent = clock(P.position()); });

// ------------------------------------------------------------------ bringing sounds in
async function addFiles(list) {
  const all = [...list].filter(f => f.name !== '.DS_Store'); if (!all.length) return; const got = [];
  const zip = all.find(f => /\.zip$/i.test(f.name)); if (zip && all.length === 1) return importBackup(zip);
  try { if (navigator.storage?.persist && !S.asked) { S.asked = true; navigator.storage.persist(); } } catch (_) { /* optional */ }
  const r = await batch(all.length > 1 ? `bringing in ${all.length} sounds` : 'bringing in your sound', all, async f => { const x = await E.importFile(f); S.facts.set(x.id, x); got.push(newSample(x)); });
  if (got.length) { commit(p => { const u = uniquePaths(); for (const s of p.samples) u(s.name); for (const s of got) { s.name = u(s.name).slice(0, 40); p.samples.push(s); } }); A.selectSample(got[0].id); if (S.tab === 'import' && got.length === 1 && S.p.samples.length === 1) S.tab = 'edit'; refresh(); }
  if (r.failed.length) dialog('some files didn\'t come in', html`<ul>${r.failed.map(f => html`<li><b>${f.name}</b><br>${f.why}</li>`)}</ul>${got.length ? html`<p>the other ${got.length} are in your project.</p>` : ''}`); else if (got.length) toast(`${got.length} sound${got.length > 1 ? 's' : ''} in.`);
}
$('#pick').onchange = e => { const f = [...e.target.files]; e.target.value = ''; addFiles(f); };
$('#pickbackup').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) importBackup(f); };
let over = 0; addEventListener('dragenter', e => { if (e.dataTransfer?.types.includes('Files')) { over++; $('#dropall').classList.add('on'); } }); addEventListener('dragleave', () => { if (--over <= 0) { over = 0; $('#dropall').classList.remove('on'); } });
addEventListener('dragover', e => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); }); addEventListener('drop', e => { over = 0; $('#dropall').classList.remove('on'); if (e.dataTransfer?.files.length) { e.preventDefault(); addFiles(e.dataTransfer.files); } });

// ------------------------------------------------------------------ slices
const cslice = id => sample().chop.slices.find(z => z.id === id);
function playSlice(id) { S.slice = id; A.audition(S.cur, id); $$('.sl').forEach(x => x.classList.toggle('cur', x.dataset.sl === id)); wave?.draw(); }
async function cutAt(fr) {
  const s = sample(), f = fact(s), at = await E.zero(f.id, fr), l = s.chop.slices, a = s.edit.start, b = s.edit.end ?? f.frames; if (at <= a + 16 || at >= b - 16) return toast('that\'s outside the part you kept.', 'warn');
  if (!l.length) return commit(() => { sample().chop.slices = [slice([a, at]), slice([at, b])]; });
  const i = l.findIndex(z => at > z.start + 16 && at < z.end - 16); if (i < 0) { const n = Math.min(b, ...l.filter(z => z.start > at).map(z => z.start)); return n - at > 32 ? commit(() => { const q = sample().chop.slices; q.push(slice([at, n])); q.sort((x, y) => x.start - y.start); }) : 0; }
  commit(() => { const q = sample().chop.slices, z = q[i], n = slice([at, z.end]); z.end = at; q.splice(i + 1, 0, n); });
}
const chopParams = () => ({ transients: { sensitivity: C.sens / 100, max: +C.max || null }, equal: { count: +C.count || 1 }, silence: { thresholdDb: +C.sdb, gap: +C.gap }, grid: { bpm: sample()?.chop.bpm, first: sample()?.chop.first, division: C.div === 'custom' ? +C.custom : +C.div } })[C.mode];
const region = (s, f) => ({ start: s.edit.start, end: s.edit.end ?? f.frames });

// ------------------------------------------------------------------ export
async function makeZip(list, opts = S.p.export, device = devs(), name = S.p.name) {
  await flush(); const plan = planExport(list, device, opts, name), z = new ZipWriter(), byItem = new Map(), done = []; let n = 0;
  for (const f of plan.files) { if (!byItem.has(f.item)) byItem.set(f.item, []); byItem.get(f.item).push(f); }
  const r = await batch(`packing ${plan.files.length} files`, [...byItem.keys()], async it => { const { buf, info } = await E.encode(it.fileId, { edit: it.edit, out: it.out, ref: it.ref }), blob = new Blob([buf], { type: 'audio/wav' }); for (const f of byItem.get(it)) { await z.add(f.path, blob); done.push({ ...f, result: info }); n++; } });
  if (r.stopped) { toast('stopped. nothing was saved.', 'warn'); return null; } if (!n) throw new Error(r.failed[0]?.why || 'There was nothing to export.');
  const bad = r.failed.map(f => ({ name: f.name, why: f.why }));
  if (opts.manifest) await z.add(plan.root + '/manifest.json', JSON.stringify(manifest(S.p, done, device, S.p.budgets, S.version, S.db.revision, bad), null, 1));
  if (opts.report || bad.length) await z.add(plan.root + '/REPORT.txt', report(S.p, done, device, S.p.budgets, S.version, bad));
  const blob = z.finish(), file = `${plan.root}.zip`, url = save(blob, file); return { n, bytes: blob.size, url, name: file, failed: bad.length };
}
async function singles(list) {
  if (list.length > 20 && !await ask('that\'s a lot of downloads', `your browser will save ${list.length} separate files, and may ask if that's all right. the zip is easier.`, `save ${list.length} files`)) return;
  const u = uniquePaths(), out = [], r = await batch('making your wavs', list, async it => { const { buf } = await E.encode(it.fileId, { edit: it.edit, out: it.out, ref: it.ref }); out.push(new File([buf], u(cleanName(it.name) + '.wav'), { type: 'audio/wav' })); });
  if (r.failed.length) toast(`${r.failed.length} couldn't be made: ${r.failed[0].why}`, 'bad'); if (!out.length) return;
  if (E.phone && navigator.canShare?.({ files: out })) { const b = dialog('your wavs are ready', html`<p>${out.length} file${out.length > 1 ? 's' : ''}. save to files, or airdrop straight to your computer.</p><button type="button" class="btn go" id="shr">save or share</button>`); $('#shr', b).onclick = async () => { try { await navigator.share({ files: out }); closeDialog(); } catch (e) { if (e.name !== 'AbortError') toast('sharing didn\'t work here. use the zip instead.', 'bad'); } }; return; }
  for (const f of out) { const url = URL.createObjectURL(f), a = Object.assign(document.createElement('a'), { href: url, download: f.name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000); await new Promise(r => setTimeout(r, 250)); }
  toast(`${out.length} saved.`);
}

// ------------------------------------------------------------------ projects
async function projectsDialog() {
  await flush(); const l = await store.projects.all(), u = await store.usage();
  dialog('your projects', html`<div class="row mb"><button type="button" class="btn go" data-a="newproj">new project</button><button type="button" class="btn" data-a="importbackup">import a backup</button><button type="button" class="btn" data-a="backupall" ${l.length ? '' : raw('disabled')}>back up everything</button></div>
  <div class="plist">${l.map(p => html`<div class="pi ${p.id === S.p.id ? 'cur' : ''}"><div><b>${p.name}</b><span class="small mono">${p.samples.length} samples · ${new Date(p.modified).toLocaleDateString()}${p.id === S.p.id ? ' · open now' : ''}</span></div><div class="row"><button type="button" class="btn sm" data-a="popen" data-v="${p.id}">open</button><button type="button" class="btn sm" data-a="pdup" data-v="${p.id}">duplicate</button><button type="button" class="btn sm" data-a="pback" data-v="${p.id}">back up</button><button type="button" class="btn sm bad" data-a="pdel" data-v="${p.id}">delete</button></div></div>`)}</div>
  <p class="small mt">projects live in this browser, on this device${u ? `, using ${size(u.used)}` : ''}. they don't sync, and clearing your browsing data removes them. a backup is the copy you control. rename a project by clicking its name at the top of the page.</p>`);
}
async function backup(list, name) { const b = dialog('making a backup', html`<p id="bkt">collecting your audio…</p>`, { locked: true }); try { const z = await store.backup(list, (i, n) => { $('#bkt', b).textContent = `file ${i} of ${n}`; }); save(z, `${cleanName(name)} backup ${now().slice(0, 10)}.ndkoforge.zip`); closeDialog(); toast(`backup saved, ${size(z.size)}.`); } catch (e) { closeDialog(); toast(e.message, 'bad'); } }
async function importBackup(file) { const b = dialog('reading the backup', html`<p id="bkt">checking it…</p>`, { locked: true }); try { const r = await store.restore(file, (i, n) => { $('#bkt', b).textContent = `file ${i} of ${n}`; }); S.mine = await store.presets.all(); closeDialog(); if (r.projects[0]) { await openProject(r.projects[0]); go(S.p.samples.length ? 'samples' : 'import'); } r.missing.length ? toast(`brought in, but ${r.missing.length} sound${r.missing.length > 1 ? 's were' : ' was'} missing or damaged.`, 'warn') : toast(`${r.projects.length} project${r.projects.length === 1 ? '' : 's'} brought in as new copies.`); } catch (e) { closeDialog(); toast(e.message, 'bad'); } }

// ------------------------------------------------------------------ many at once
const picked = () => S.p.samples.filter(s => S.sel.has(s.id));
const presetBy = id => [...S.presets, ...S.mine].find(p => p.id === id);
function applyPreset(s, p) { const { fadeIn, fadeOut, ...o } = p.set; s.out = cleanOut({ ...DEFAULT_OUT, ...o, maxLen: s.out.maxLen }); if (Number.isFinite(fadeIn)) s.edit.fadeIn = Math.max(0, fadeIn); if (Number.isFinite(fadeOut)) s.edit.fadeOut = Math.max(0, fadeOut); }
async function bulk() {
  const l = picked(), each = f => commit(() => { for (const s of picked()) f(s, fact(s)); }), n = l.length; if (!n) return;
  switch (B.op) {
    case 'convert': each(s => { if (B.rate) s.out.rate = B.rate === 'auto' ? 'auto' : +B.rate; if (B.bits) s.out.bits = +B.bits; if (B.channels) s.out.channels = B.channels; }); break;
    case 'level': each(s => { s.out.normalize = true; s.out.normDb = Math.max(-40, Math.min(0, +B.normDb || 0)); }); break;
    case 'trim': { let skip = 0; each((s, f) => { if (!f) return; const a = s.edit.start + Math.round((+B.head || 0) * f.rate), z = (s.edit.end ?? f.frames) - Math.round((+B.tail || 0) * f.rate); if (z - a < 32) { skip++; } else { s.edit.start = a; s.edit.end = z >= f.frames ? null : z; if (s.edit.loop && (s.edit.loop.start < a || s.edit.loop.end > z)) s.edit.loop = null; } if (B.silence) s.out.silence = B.silence; if (B.maxLen) s.out.maxLen = B.maxLen === 'none' ? null : +B.maxLen; }); if (skip) toast(`${skip} were too short to trim that much, so they weren't.`, 'warn'); break; }
    case 'preset': { const p = presetBy(B.preset); if (!p) return toast('choose a preset first.', 'warn'); each(s => applyPreset(s, p)); break; }
    case 'rename': { const order = rows().filter(r => S.sel.has(r.s.id)).map(r => r.s.id), u = uniquePaths(); commit(() => order.forEach((id, i) => { const s = sample(id); s.name = u(pattern(B.pattern || '{name}', { name: s.name, n: i + 1, folder: s.collection, bpm: s.chop.bpm })).slice(0, 40); })); break; }
    case 'sort': { const c = B.collection === '-' ? '' : cleanCollection(B.collection || ''); each(s => { if (B.kind) s.kind = B.kind; if (B.collection) s.collection = c; }); break; }
    case 'chop': { const res = new Map(), p = { equal: { count: +B.count || 8 }, transients: { sensitivity: 0.5 }, silence: {} }; let none = 0; const r = await batch(`chopping ${n}`, l, async s => { const f = fact(s); if (!f) throw new Error('its audio is missing'); let q = p[B.mode], bpm = null; if (B.mode === 'grid') { bpm = s.chop.bpm ? { bpm: s.chop.bpm, first: s.chop.first } : await E.bpm(f.id, region(s, f)); if (!bpm) { none++; return; } q = { ...bpm, division: +B.div }; } const z = await E.chop(f.id, region(s, f), B.mode, q); if (z.length > 1) res.set(s.id, { z: z.slice(0, 999), bpm }); else none++; }); if (res.size) commit(() => { for (const [id, v] of res) { const s = sample(id); s.chop.slices = v.z.map(slice); s.chop.use = true; if (v.bpm) { s.chop.bpm = v.bpm.bpm; s.chop.first = v.bpm.first; } } }); if (none || r.failed.length) return toast(`${res.size} chopped. ${none + r.failed.length} had nothing clear to cut on.`, 'warn'); break; }
    case 'export': X.which = 'sel'; return go('export');
  }
  toast(`${n} changed.`, '', ['undo', () => back(-1)]);
}
function commonDialog() {
  const l = items(), d = devs(), p = commonPlan(l, d, S.p.budgets), by = new Map(); p.plan.forEach((x, i) => { const k = l[i].sampleId; if (!by.has(k)) by.set(k, { was: [], will: [] }); by.get(k).was.push(l[i]); by.get(k).will.push(x); });
  const b = dialog('one version for ' + d.map(x => x.name).join(' + '), html`<ul><li>every sound becomes a 16-bit wav</li><li>${p.cap < DEVICE_RATE ? `sample rates above ${hz(p.cap)} come down to ${hz(p.cap)}` : 'sample rates stay as they are, up to 46,875 Hz'}${p.lowered ? ` (${p.lowered} change)` : ''}</li><li>${p.madeMono ? `${p.madeMono} are mixed to mono` : 'stereo and mono stay as they are'}</li></ul>
  <div class="tw mb"><table><tbody>${d.map(x => { const a = memory(l, x, S.p.budgets), z = memory(p.plan, x, S.p.budgets); return html`<tr><td><b style="color:${x.color}">${x.name}</b></td><td class="n">${size(a.used)} now</td><td class="n">${size(z.used)} after, of ${size(z.total)}</td></tr>`; })}</tbody></table></div>
  ${p.fits ? '' : html`<div class="msg bad">even at the lowest quality this doesn't fit them all. take some sounds out, or export fewer at a time.</div>`}${p.slotsOver ? html`<div class="msg bad">${p.slotsOver} more sounds than the smallest number of slots.</div>` : ''}${p.tooLong.length ? html`<div class="msg warn">${p.tooLong.length} are still too long, and stay whole until you trim them: ${p.tooLong.slice(0, 6).map(x => x.name).join(', ')}${p.tooLong.length > 6 ? '…' : ''}</div>` : ''}
  <p class="small">matching the format is the part this can do. it can't promise the hardware will take every file: try one first.</p><div class="row"><button type="button" class="btn go" id="docommon">do it</button><button type="button" class="btn" data-a="close">leave it</button></div>`);
  $('#docommon', b).onclick = () => { commit(() => { for (const [id, v] of by) { const s = sample(id), r = Math.min(...v.will.map(x => x.rate)); s.out.bits = 16; if (v.was.some(x => x.rate !== r)) s.out.rate = r; if (v.will.some((x, i) => x.channels < v.was[i].channels)) s.out.channels = 'mono'; } }); closeDialog(); toast('done.', '', ['undo', () => back(-1)]); };
}

// ------------------------------------------------------------------ every button
const headFrame = () => { const h = A.head(S.cur); if (h == null) toast('play it and pause where you want, then press this.', 'warn'); return h; };
const acts = {
  pick: () => $('#pick').click(), demo: () => addFiles(demoFiles()), close: closeDialog, help: () => helpDialog(), undo: () => back(-1), redo: () => back(1), play: () => A.playPause(), ploop: () => P.setLoop(!P.state.loop),
  projects: projectsDialog, newproj: async () => { closeDialog(); P.clear(); await freshProject('Untitled project'); go('import'); $('#pname').select(); }, importbackup: () => $('#pickbackup').click(),
  popen: async v => { const p = await store.projects.get(v); closeDialog(); P.clear(); await openProject(p); go(S.p.samples.length ? 'samples' : 'import'); }, pdup: async v => { const c = await store.projects.duplicate(v); toast(`made "${c.name}".`); projectsDialog(); }, pback: async v => { const p = await store.projects.get(v); backup([p], p.name); }, backupall: async () => backup(await store.projects.all(), 'all projects'),
  pdel: async v => { const p = await store.projects.get(v); if (!await ask('delete this project?', `"${p.name}" and its ${p.samples.length} sounds will be gone from this browser. this can't be undone, so make a backup first if you're not sure.`, 'delete it', true)) return projectsDialog(); if (v === S.p.id) { S.p.samples = []; } await store.projects.remove(v); if (v === S.p.id) { P.clear(); S.saved = 'saved'; const n = (await store.projects.all())[0]; n ? await openProject(n) : await freshProject('Untitled project'); } projectsDialog(); },
  devmore: () => { S.choosing = !S.choosing; refresh('station'); },
  dev: v => { if (!S.p.devices.includes(v)) S.choosing = false; commit(p => { p.devices = p.devices.includes(v) ? p.devices.filter(x => x !== v) : S.db.devices.map(d => d.id).filter(x => x === v || p.devices.includes(x)); }); if (S.tab === 'devices') toStation(); }, common: commonDialog,
  open: v => { A.selectSample(v); go('edit'); refresh('station'); }, step: v => { const l = S.p.samples, i = l.findIndex(s => s.id === S.cur); A.selectSample(l[(i + +v + l.length) % l.length].id); refresh('station'); }, rowplay: v => { if (S.cur === v && P.state.playing) return P.pause(); A.selectSample(v); $$('.stbl tr').forEach(r => r.classList.toggle('cur', !!$(`[data-sel="${v}"]`, r))); A.audition(v); },
  zoom: v => { if (!wave) return; const s = sample(), f = fact(s); v === 'in' ? wave.zoom(0.5, A.head(s.id) != null ? Math.max(0, Math.min(wave.w, wave.x(A.head(s.id)))) : undefined) : v === 'out' ? wave.zoom(2) : v === 'fit' ? wave.fit() : wave.focus(s.edit.start, s.edit.end ?? f.frames); },
  mark: v => { const s = sample(), f = fact(s); if (v === 'reset') return commit(() => { Object.assign(sample().edit, { start: 0, end: null }); }); const h = headFrame(); if (h == null) return; setFrame(v, h / f.rate); },
  findsound: async () => { const s = sample(), f = fact(s), r = await E.sound(f.id, s.out.silenceDb); if (!r) return toast('it\'s all quieter than the silence setting.', 'warn'); commit(() => { const e = sample().edit; e.start = r[0]; e.end = r[1] >= f.frames ? null : r[1]; e.loop = null; }); toast('start and end moved to where the sound is.'); },
  loop: v => commit(() => { const e = sample().edit, f = fact(sample()), z = e.end ?? f.frames; if (v === 'on') { const q = Math.round((z - e.start) / 4); e.loop = { start: e.start + q, end: z - q }; } else if (v === 'crop' && e.loop) { e.start = e.loop.start; e.end = e.loop.end; e.loop = null; } else e.loop = null; }),
  keephear: () => { const h = S.hear; S.hear = null; commit(() => { const o = sample().out; if (h.channels) o.channels = h.channels; if (h.rate) o.rate = h.rate; }); },
  onewav: () => singles([A.plan(S.cur).one]),
  toall: async () => { const n = S.p.samples.length; if (n < 2) return toast('this is the only sample.'); if (!await ask('use these settings everywhere?', `rate, bit depth, channels, level and silence settings will be copied to all ${n} samples. their start, end and fades stay their own.`, 'copy to all')) return; commit(p => { const o = JSON.stringify(sample().out); for (const s of p.samples) s.out = JSON.parse(o); }); toast('copied.', '', ['undo', () => back(-1)]); },
  savepreset: () => { const b = dialog('save these settings', html`<p>keeps the rate, bit depth, channels, level, silence and fades as your own preset.</p><div class="row"><input type="text" id="pn" maxlength="40" placeholder="name it" style="flex:1" aria-label="preset name"><button type="button" class="btn go" id="ps">save</button></div>${S.mine.length ? html`<h3 class="mt" style="margin-top:20px">yours so far</h3>${S.mine.map(p => html`<div class="row sp"><span>${p.name}</span><button type="button" class="btn sm bad" data-a="delpreset" data-v="${p.id}">delete</button></div>`)}` : ''}`); $('#ps', b).onclick = async () => { const n = $('#pn', b).value.trim(); if (!n) return $('#pn', b).focus(); const s = sample(), { maxLen, ...o } = s.out, p = { id: newId('u'), name: n, why: 'your own preset.', set: { ...o, fadeIn: s.edit.fadeIn, fadeOut: s.edit.fadeOut } }; await store.presets.put(p); S.mine = await store.presets.all(); closeDialog(); refresh('station'); toast(`"${n}" saved.`); }; },
  delpreset: async v => { await store.presets.del(v); S.mine = await store.presets.all(); refresh('station'); acts.savepreset(); },
  // chopper
  cuttool: () => { C.cut = !C.cut; refresh('station'); }, cuthere: () => { const h = headFrame(); if (h != null) cutAt(Math.round(h)); },
  chop: async () => { const s = sample(), f = fact(s), p = chopParams(); if (C.mode === 'grid' && !p.bpm) return toast('set the tempo first, or press "find it for me".', 'warn'); if (s.chop.slices.some(z => z.name || z.reverse) && !await ask('replace these cuts?', 'you\'ve named or changed some slices. chopping again starts over. undo brings them back.', 'chop again')) return; const r = await E.chop(f.id, region(s, f), C.mode, p); if (!r.length) return toast(C.mode === 'silence' ? 'everything is quieter than that. try a lower number.' : 'nothing to cut there.', 'warn'); if (r.length > 999) return toast('that makes more than 999 slices. choose bigger ones.', 'warn'); S.slice = null; commit(() => { sample().chop.slices = r.map(slice); }); if (r.length === 1) toast('only one piece found. raise the sensitivity, or cut by hand.', 'warn'); },
  clearchop: () => commit(() => { sample().chop.slices = []; S.slice = null; }), playslice: playSlice, slrev: v => commit(() => { cslice(v).reverse = !cslice(v).reverse; }), sldel: v => commit(() => { const c = sample().chop; c.slices = c.slices.filter(z => z.id !== v); }), slsort: () => commit(() => sample().chop.slices.sort((a, b) => a.start - b.start)),
  slup: v => moveSlice(v, -1), sldown: v => moveSlice(v, 1),
  findbpm: async () => { const s = sample(), f = fact(s), r = await E.bpm(f.id, region(s, f)); if (!r || r.confidence < 0.08) return toast('no steady beat found. type the tempo if you know it.', 'warn'); commit(() => { sample().chop.bpm = r.bpm; sample().chop.first = r.first; }); toast(`${r.bpm} bpm${r.wholeLoop ? ', from the length of the loop' : ''}${r.confidence < 0.3 ? ', but not very sure' : ''}.`); },
  bpmx: v => { const c = sample().chop; if (c.bpm) commit(() => { sample().chop.bpm = Math.max(20, Math.min(400, Math.round(c.bpm * v * 100) / 100)); }); }, firsthere: () => { const h = headFrame(); if (h != null) commit(() => { sample().chop.first = Math.round(h); }); },
  slzip: async () => { const s = sample(), l = exportItems({ samples: [{ ...s, chop: { ...s.chop, use: true } }] }, S.facts); try { const r = await makeZip(l, { ...S.p.export, layout: 'flat', folders: false }, devs(), s.name + ' chops'); if (r) toast(`${r.n} slices packed.`); } catch (e) { toast(e.message, 'bad'); } },
  slwavs: () => { const s = sample(); singles(exportItems({ samples: [{ ...s, chop: { ...s.chop, use: true } }] }, S.facts)); },
  slsplit: () => { const s = sample(), l = s.chop.slices, n = l.length; commit(p => { const i = p.samples.findIndex(x => x.id === s.id), add = l.map((z, k) => ({ ...JSON.parse(JSON.stringify(s)), id: newId('s'), name: cleanName(z.name || `${s.name} ${String(k + 1).padStart(2, '0')}`), collection: s.collection || cleanCollection(s.name), edit: { ...DEFAULT_EDIT, start: z.start, end: z.end, fadeOut: 0.003, reverse: z.reverse }, chop: { bpm: s.chop.bpm, first: 0, slices: [], use: true } })); p.samples.splice(i + 1, 0, ...add); p.samples[i].chop.slices = []; }); go('samples'); toast(`${n} new samples, sharing the same audio.`, '', ['undo', () => back(-1)]); },
  // stems
  stemgo: () => { P.context(); Stems.go(); }, stemstop: Stems.stop, stplay: v => Stems.play(+v), stadd: v => Stems.add(+v), stedit: v => Stems.add(+v, 'edit'), stchop: v => Stems.add(+v, 'chop'), stsave: v => Stems.download(+v), staddall: async () => { for (let i = 0; i < Stems.T.res.list.length; i++) await Stems.add(i); toast('all in your project.'); },
  // samples
  sort: v => { S.sort = { by: v, dir: S.sort.by === v ? -S.sort.dir : 1 }; refresh('station'); }, selall: () => { const l = rows().map(r => r.s.id), all = l.every(id => S.sel.has(id)); l.forEach(id => all ? S.sel.delete(id) : S.sel.add(id)); refresh('station'); }, bulk, bulkdel: () => { const n = S.sel.size; commit(p => { p.samples = p.samples.filter(s => !S.sel.has(s.id)); }); toast(`${n} removed from the project.`, '', ['undo', () => back(-1)]); },
  zip: async () => { try { const r = await makeZip(chosen()); if (r) { X.done = r; refresh('station'); } } catch (e) { toast(e.message, 'bad'); } }, wavs: () => singles(chosen())
};
function moveSlice(id, d) { commit(() => { const l = sample().chop.slices, i = l.findIndex(z => z.id === id), [z] = l.splice(i, 1); l.splice(i + d, 0, z); }); }
function setFrame(path, seconds) {
  const s = sample(), f = fact(s), v = Math.max(0, Math.min(f.frames, Math.round(seconds * f.rate))); if (!Number.isFinite(v)) return refresh('station');
  if (path === 'chop.first') return commit(() => { sample().chop.first = v; });
  commit(() => { const e = sample().edit, end = e.end ?? f.frames; if (path === 'start') e.start = Math.min(v, end - 16); else if (path === 'end') { const z = Math.max(v, e.start + 16); e.end = z >= f.frames ? null : z; } else if (path === 'loop.start') e.loop.start = Math.max(e.start, Math.min(v, e.loop.end - 16)); else if (path === 'loop.end') e.loop.end = Math.min(end, Math.max(v, e.loop.start + 16)); if (e.loop) { const z = e.end ?? f.frames; if (e.loop.end > z || e.loop.start < e.start) { e.loop.start = Math.max(e.loop.start, e.start); e.loop.end = Math.min(e.loop.end, z); if (e.loop.end - e.loop.start < 16) e.loop = null; } } });
}
const value = (el, v) => { const t = el.dataset.t; if (t === 'bool') return el.type === 'checkbox' ? el.checked : v === 'true'; if (t === 'num') { let n = parseFloat(v); if (!Number.isFinite(n)) return null; if (el.min !== '') n = Math.max(+el.min, n); if (el.max !== '') n = Math.min(+el.max, n); return n; } return v === 'true' ? true : v === 'false' ? false : v !== '' && !isNaN(v) ? +v : v; };
function askNumber(title, text, start, min, max) { return new Promise(res => { let ok = false; const b = dialog(title, html`<p>${text}</p><div class="row"><input type="number" id="an" value="${start}" min="${min}" max="${max}" aria-label="${title}"><button type="button" class="btn go" id="ao">use it</button></div>`, { onclose: () => { if (!ok) res(null); } }), done = () => { const n = parseFloat($('#an', b).value); if (!(n >= min && n <= max)) return $('#an', b).select(); ok = true; closeDialog(); res(n); }; $('#ao', b).onclick = done; $('#an', b).onkeydown = e => { if (e.key === 'Enter') done(); }; $('#an', b).select(); }); }

document.addEventListener('click', e => {
  const t = e.target.closest('button,[data-go]'); if (!t || t.disabled) return; const d = t.dataset, run = f => Promise.resolve().then(f).catch(x => { console.error(x); toast(x.message || 'That didn\'t work.', 'bad'); });
  if (d.a) return void (d.a === 'play' ? A.playPause() : run(() => acts[d.a](d.v)));
  if (d.tab || d.go) { closeDialog(); return go(d.tab || d.go); }
  if (d.ab) return P.choose(d.ab);
  if (t.tagName !== 'BUTTON') return;
  if (d.s) return setField(d.s, value(t, d.v)); if (d.c) { C[d.c] = d.v === 'custom' ? d.v : isNaN(d.v) ? d.v : +d.v; return refresh('station'); }
  if (d.hear) { const h = { ...S.hear }; if (d.v) h[d.hear] = isNaN(d.v) ? d.v : +d.v; else delete h[d.hear]; S.hear = Object.keys(h).length ? h : null; refresh('station'); if (!P.state.playing) A.audition(S.cur); return; }
  if (d.stem) { if (!Stems.T.run) { Stems.T[d.stem] = d.v; refresh('station'); } return; } if (d.bop) { B.op = d.bop; return refresh('station'); }
  if (d.k) { K[d.k] = +d.v; return refresh('station'); } if (d.x) { X[d.x] = d.v; return refresh('station'); } if (d.xo) return commit(p => { p.export[d.xo] = d.v; });
});
document.addEventListener('change', async e => {
  const t = e.target, d = t.dataset;
  if (t.id === 'cur') { A.selectSample(t.value); return refresh('station'); } if (t.id === 'pname') return commit(p => { p.name = t.value.trim().slice(0, 60) || 'Untitled project'; }, 'bar');
  if (t.id === 'preset') { const p = presetBy(t.value); if (p) { commit(() => applyPreset(sample(), p)); $('#preset').value = p.id; $('#pwhy').textContent = p.why; } return; }
  if (d.t === 'rate') { let v = t.value; if (v === 'custom') { v = await askNumber('custom sample rate', 'any whole number from 4,000 to 96,000 Hz. the samplers go up to 46,875.', 24000, 4000, 96000); if (!v) return refresh('station'); v = Math.round(v); } return setField(d.s, v === 'auto' ? v : +v); }
  if (d.t === 'len') { let v = t.value; if (v === 'custom') { v = await askNumber('longest length', 'in seconds. anything after this is cut off when you export.', 15, 0.01, 3600); if (!v) return refresh('station'); } return setField(d.s, v === '' ? null : +v); }
  if (d.frame) return setFrame(d.frame, parseFloat(t.value));
  if (d.s) { const v = value(t, t.value); if (v == null && d.s !== 'chop.bpm') return refresh('station'); return setField(d.s, v); }
  if (d.c) { C[d.c] = t.value; if (t.tagName === 'SELECT') refresh('station'); return; } if (d.b) { B[d.b] = t.value; if (d.b === 'mode') refresh('station'); return; }
  if (d.k) { const n = parseFloat(t.value); if (n > 0) K[d.k] = n; return refresh('station'); } if (d.xo) return commit(p => { p.export[d.xo] = t.type === 'checkbox' ? t.checked : Math.max(1, Math.min(999, Math.round(+t.value) || 1)); }); if ('xflat' in d) return commit(p => { p.export.layout = t.checked ? 'flat' : 'device'; });
  if (d.budget) { let v = t.value; if (v === 'custom') { v = await askNumber('free memory', 'how many MB are free for your samples? the EP Sample Tool shows it.', 64, 1, 4096); if (!v) return refresh('station'); } return commit(p => { const dv = S.db.devices.find(x => x.id === d.budget); if (+v === dv.memory.userMB) delete p.budgets[d.budget]; else p.budgets[d.budget] = +v; }); }
  if (d.sel) { t.checked ? S.sel.add(d.sel) : S.sel.delete(d.sel); return refresh('station'); } if (d.rename) return setField('name', cleanName(t.value), d.rename); if (d.kind) return setField('kind', t.value, d.kind);
  if (d.slname) return commit(() => { cslice(d.slname).name = t.value.trim() ? cleanName(t.value) : ''; });
});
document.addEventListener('input', e => { const t = e.target; if (t.id === 'scrub') return P.seek(t.value / 1000 * P.duration()); if (t.id === 'vol') return P.setVolume(+t.value); if (t.id === 'gain') { $('#gain-o').textContent = `${t.value > 0 ? '+' : ''}${t.value} dB`; return; } if (t.id === 'find') { S.find = t.value; findSoon(); } if (t.dataset.b && t.tagName === 'INPUT') B[t.dataset.b] = t.value; if (t.dataset.c && t.tagName === 'INPUT') C[t.dataset.c] = t.value; if (t.id === 'k-sec' && +t.value > 0) { K.seconds = +t.value; memSoon(); } });
const findSoon = debounce(() => refresh('station'), 180), memSoon = debounce(() => refresh('station'), 250);

// pads: ready before you press, so they answer at once
let padSounds = new Map(), held = new Map();
async function padHit(n, key) { const s = sample(), z = s?.chop.slices[n]; if (!z) return; P.context(); if (P.state.playing) P.pause(); const p = A.plan(s.id, z.id), k = p.key + JSON.stringify([p.edit, p.out, p.ref]); let r = padSounds.get(k); if (!r) { try { r = await E.render(p.f.id, { edit: p.edit, out: p.out, ref: p.ref, hear: P.context().sampleRate }); } catch (e) { return toast(e.message, 'bad'); } if (padSounds.size > 64) padSounds.clear(); padSounds.set(k, r); } held.get(key)?.stop(); held.set(key, P.hit(r)); const b = $(`[data-pad="${n}"]`); if (b) { b.classList.add('hit'); setTimeout(() => b.classList.remove('hit'), 130); } }
document.addEventListener('pointerdown', e => { const b = e.target.closest?.('[data-pad]'); if (b && !b.disabled) { e.preventDefault(); padHit(+b.dataset.pad, 'pads'); } });
const KEYS = 'zxcasdqwe123';
document.addEventListener('keydown', e => {
  const t = e.target, typing = /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName) && !['checkbox', 'range'].includes(t.type); if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); return back(e.shiftKey ? 1 : -1); }
  if (typing || e.metaKey || e.ctrlKey || e.altKey || $('#dlg').open) return; if (e.key === ' ' && t.tagName !== 'BUTTON' && t.tagName !== 'SUMMARY') { e.preventDefault(); return A.playPause(); }
  if ((e.key === 'Enter' || e.key === ' ') && t.dataset?.pad) { e.preventDefault(); return padHit(+t.dataset.pad, 'pads'); } const k = KEYS.indexOf(e.key.toLowerCase()); if (S.tab === 'chop' && k >= 0 && !e.repeat) return padHit(C.group * 12 + k, 'pads');
  if (t.dataset?.tab && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { const l = $$('#tabs button'), n = l[(l.indexOf(t) + (e.key === 'ArrowRight' ? 1 : l.length - 1)) % l.length]; n.focus(); go(n.dataset.tab); }
});
let dragging = null; document.addEventListener('dragstart', e => { const r = e.target.closest?.('[data-sl]'); if (r) { dragging = r.dataset.sl; r.classList.add('drag'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', ''); } }); document.addEventListener('dragover', e => { if (dragging && e.target.closest?.('[data-sl]')) e.preventDefault(); });
document.addEventListener('drop', e => { const r = e.target.closest?.('[data-sl]'); if (dragging && r && r.dataset.sl !== dragging) { e.preventDefault(); const a = dragging, b = r.dataset.sl; commit(() => { const l = sample().chop.slices, i = l.findIndex(z => z.id === a), [z] = l.splice(i, 1); l.splice(l.findIndex(q => q.id === b), 0, z); }); } dragging = null; }); document.addEventListener('dragend', () => { dragging = null; $$('.sl.drag').forEach(x => x.classList.remove('drag')); });

function helpDialog() { dialog('how it works', html`<ol class="steps"><li><b>devices.</b> pick your sampler.</li><li><b>import.</b> bring in sounds. the originals are kept untouched.</li><li><b>edit.</b> set where it starts and ends, then choose the quality. a in the player is the original, b is yours.</li><li><b>stems.</b> pull a song apart, if you want pieces of it.</li><li><b>chop.</b> cut a loop into pads and play them.</li><li><b>samples.</b> change many at once.</li><li><b>memory.</b> see what still fits.</li><li><b>export.</b> download a zip and load it with teenage engineering's EP Sample Tool.</li></ol><p class="mt">your work saves itself in this browser. everything happens on your device: sounds are never uploaded. ctrl or cmd + z undoes.</p><p class="small">keys: space plays. on the chop page, z x c, a s d, q w e and 1 2 3 are the pads.</p>`); }

// ------------------------------------------------------------------ start
async function start() {
  const j = async p => { const r = await fetch(new URL(p, import.meta.url)); if (!r.ok) throw new Error(p + ' ' + r.status); return r.json(); };
  [S.db, S.presets, S.version] = await Promise.all([j('../../data/devices.json'), j('../../data/presets.json').then(x => x.presets), j('../../data/version.json').then(x => x.version).catch(() => 'development')]);
  $('#version').textContent = `version ${S.version} · device facts ${S.db.revision}`; S.mine = await store.presets.all(); S.forceCpu = /[?&]cpu\b/.test(location.search);
  const want = (location.hash.match(/project=([\w-]+)/) || [])[1]; let last = null; try { last = localStorage.getItem('nd-ko-forge:last'); } catch (_) { /* fine */ }
  const p = want && await store.projects.get(want) || last && await store.projects.get(last) || (await store.projects.all())[0];
  if (want && (!p || p.id !== want)) toast('that project isn\'t in this browser any more.', 'warn');
  if (p) { S.tab = p.samples.length ? 'samples' : 'devices'; await openProject(p); } else { S.tab = 'devices'; await freshProject('Untitled project'); }
  const tab = (location.hash.match(/tab=(\w+)/) || [])[1]; if (tab) go(tab); drawPlayer(); store.sweep(S.p.samples.map(s => s.fileId)).catch(() => {}); document.documentElement.dataset.ready = '1';
  if (!store.persistent) toast('this browser won\'t let the forge save, probably a private window. export before you leave.', 'warn');
}
start().catch(e => { console.error(e); $('#station').innerHTML = String(html`<div class="empty"><p>the forge couldn't open: ${e.message}</p><button type="button" class="btn go" onclick="location.reload()">try again</button></div>`); });
