/* Saving, in this browser only. IndexedDB "nd-ko-forge":
 *   projects  settings only            files  the audio you imported, exactly as it was, plus its facts
 *   presets   the ones you saved       (My Workshop's own database, "nd-workshop", is never touched)
 * A small list of project names is mirrored to localStorage so My Workshop can show them. */
import { cleanProject, newId, now } from '../core/project.js';
import { ZipWriter, readZip } from '../core/zip.js';
import { cleanName } from '../core/names.js';
import { sniff } from '../core/formats.js';

const DB = 'nd-ko-forge', INDEX = 'nd-ko-forge:projects'; let dbp = null;
export let persistent = true; const mem = { projects: new Map(), files: new Map(), presets: new Map() };
function db() {
  return dbp ||= new Promise(res => {
    let q; try { q = indexedDB.open(DB, 1); } catch (_) { persistent = false; return res(null); }
    q.onupgradeneeded = () => { for (const s of ['projects', 'files', 'presets']) q.result.createObjectStore(s, { keyPath: 'id' }); };
    q.onsuccess = () => { q.result.onversionchange = () => q.result.close(); res(q.result); }; q.onerror = q.onblocked = () => { persistent = false; res(null); };
  });
}
async function tx(store, mode, fn) {
  const d = await db(); if (!d) return fn(null, mem[store]);
  return new Promise((res, rej) => { const t = d.transaction(store, mode), r = fn(t.objectStore(store)); t.oncomplete = () => res(r && r.result !== undefined ? r.result : undefined); t.onabort = t.onerror = () => rej(friendly(t.error)); });
}
const friendly = e => e && e.name === 'QuotaExceededError' ? new Error('This browser is out of storage space. Export a backup, then delete projects you don\'t need.') : e || new Error('Saving failed.');
const all = s => tx(s, 'readonly', (o, m) => o ? o.getAll() : { result: [...m.values()] }).then(r => r?.result ?? r ?? []);
const get = (s, id) => tx(s, 'readonly', (o, m) => o ? o.get(id) : { result: m.get(id) }).then(r => r?.result ?? r ?? null);
const put = (s, v) => tx(s, 'readwrite', (o, m) => { o ? o.put(v) : m.set(v.id, v); });
const del = (s, id) => tx(s, 'readwrite', (o, m) => { o ? o.delete(id) : m.delete(id); });

export const files = { get: id => get('files', id), put: f => put('files', f), async facts(ids) { const out = new Map(); for (const id of ids) { const f = await get('files', id); if (f) { const { blob, ...x } = f; out.set(id, x); } } return out; } };
export const presets = { all: () => all('presets'), put: p => put('presets', p), del: id => del('presets', id) };

async function mirror() { try { const l = (await all('projects')).map(p => ({ id: p.id, name: p.name, modified: p.modified, samples: p.samples.length, devices: p.devices })).sort((a, b) => a.modified < b.modified ? 1 : -1); localStorage.setItem(INDEX, JSON.stringify(l.slice(0, 200))); } catch (_) { /* only a convenience */ } }
export const projects = {
  all: async () => (await all('projects')).sort((a, b) => a.modified < b.modified ? 1 : -1),
  get: id => get('projects', id),
  async put(p) { await put('projects', JSON.parse(JSON.stringify(p))); await mirror(); },
  async duplicate(id) { const p = await get('projects', id); const c = cleanProject({ ...p, id: newId('p'), name: (p.name + ' copy').slice(0, 60), created: now(), modified: now() }); await projects.put(c); return c; },
  /** Deletes a project, then only those audio files no other project uses. */
  async remove(id) { await del('projects', id); await mirror(); await sweep(); }
};
export async function sweep(keep = []) {
  const used = new Set(keep); for (const p of await all('projects')) for (const s of p.samples) used.add(s.fileId);
  const d = await db(), ids = d ? await tx('files', 'readonly', o => o.getAllKeys()) : [...mem.files.keys()];
  for (const id of ids || []) if (!used.has(id)) await del('files', id);
}

export async function backup(list, onStep = () => {}) {
  const z = new ZipWriter(), done = new Set(), facts = {}; let n = 0;
  const total = new Set(list.flatMap(p => p.samples.map(s => s.fileId))).size;
  for (const p of list) for (const s of p.samples) if (!done.has(s.fileId)) { done.add(s.fileId); const f = await get('files', s.fileId); onStep(++n, total); if (!f) continue; const { blob, ...x } = f; facts[f.id] = { ...x, path: `audio/${f.id}.bin` }; await z.add(`audio/${f.id}.bin`, blob); }
  await z.add('backup.json', JSON.stringify({ format: 'nola-drift-ko-sample-forge-backup', version: 1, made: now(), projects: list, files: facts, presets: await presets.all() }, null, 1));
  await z.add('READ ME.txt', 'A K.O. Sample Forge backup. Open it with "import a backup" in K.O. Sample Forge.\r\nIt holds your original audio files (in audio/) and every setting. It is not an EP device backup.\r\n');
  return z.finish();
}
/** Everything in a backup is checked before anything is saved. Projects come in as new copies, never over existing ones. */
export async function restore(blob, onStep = () => {}) {
  const z = await readZip(blob), j = z.get('backup.json'); if (!j) throw new Error('This ZIP isn\'t a K.O. Sample Forge backup.');
  let b; try { b = JSON.parse(await j.text()); } catch (_) { throw new Error('The backup\'s contents list is damaged.'); }
  if (b.format !== 'nola-drift-ko-sample-forge-backup' || !Array.isArray(b.projects)) throw new Error('This ZIP isn\'t a K.O. Sample Forge backup.');
  const ps = b.projects.map(cleanProject), map = new Map(), missing = []; const want = [...new Set(ps.flatMap(p => p.samples.map(s => s.fileId)))]; let n = 0;
  for (const id of want) {
    onStep(++n, want.length); const f = b.files && Object.hasOwn(b.files, id) ? b.files[id] : null, e = f && z.get(`audio/${id}.bin`);
    try {
      if (!e) throw new Error('missing'); const data = await e.blob(), buf = await data.slice(0, 1 << 20).arrayBuffer(), ok = sniff(buf); if (!ok) throw new Error('not audio');
      const nid = newId('f'), num = (v, d) => Number.isFinite(v) && v >= 0 ? v : d;
      const facts = { id: nid, name: cleanName(f.name, 80), format: String(f.format || ok.format).slice(0, 20), rate: num(f.rate, ok.rate), channels: f.channels === 1 ? 1 : 2, bits: f.bits == null ? null : num(f.bits, null), frames: num(f.frames, 0), size: data.size, peak: num(f.peak, 1), added: now(), decodedRate: num(f.decodedRate, undefined) };
      await put('files', { ...facts, blob: data }); map.set(id, nid);
    } catch (_) { missing.push(f && f.name ? cleanName(f.name) : id); }
  }
  const out = []; for (const p of ps) { const q = { ...p, id: newId('p'), modified: now(), samples: p.samples.filter(s => map.has(s.fileId)).map(s => ({ ...s, fileId: map.get(s.fileId) })) }; await projects.put(q); out.push(q); }
  for (const p of Array.isArray(b.presets) ? b.presets.slice(0, 200) : []) if (p && typeof p.name === 'string' && p.set) await presets.put({ id: newId('u'), name: p.name.slice(0, 40), why: String(p.why || '').slice(0, 200), set: p.set });
  return { projects: out, missing };
}
export async function usage() { try { const e = await navigator.storage.estimate(); return { used: e.usage, quota: e.quota, kept: await navigator.storage.persisted?.() }; } catch (_) { return null; } }
