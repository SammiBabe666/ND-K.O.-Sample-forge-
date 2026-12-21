/* What's open right now, undo, and automatic saving. */
import { projects, files, persistent } from './store.js';
import { cleanProject, newProject, exportItems, now } from '../core/project.js';
import { toast, debounce } from './dom.js';

export const S = { p: null, facts: new Map(), cur: null, slice: null, sel: new Set(), tab: 'import', saved: 'saved', db: null, presets: [], mine: [], sort: { by: 'order', dir: 1 }, find: '', hear: null, version: 'dev' };
const undo = [], redo = [], subs = new Set();
export const onState = f => subs.add(f);
export const refresh = (what = 'all') => subs.forEach(f => f(what));
export const sample = id => S.p.samples.find(s => s.id === (id || S.cur)) || null;
export const fact = s => s && S.facts.get(s.fileId);
export const devs = () => S.db.devices.filter(d => S.p.devices.includes(d.id));
let memo = null; export const items = () => memo ||= exportItems(S.p, S.facts);
export const canUndo = () => undo.length, canRedo = () => redo.length;

const chan = 'BroadcastChannel' in window ? new BroadcastChannel('nd-ko-forge') : null; let warned = false;
if (chan) chan.onmessage = e => { if (S.p && e.data.saved === S.p.id && !warned) { warned = true; toast('This project is also being changed in another tab. The last tab to save wins, so close one of them.', 'warn'); } };
async function write() { const p = S.p; if (!p) return; try { await projects.put(p); if (S.p === p) S.saved = persistent ? 'saved' : 'temporary'; chan?.postMessage({ saved: p.id }); } catch (e) { S.saved = 'failed'; toast('Not saved: ' + e.message, 'bad'); } refresh('bar'); }
const later = debounce(write, 500);
export const flush = () => S.saved === 'saving' ? write() : Promise.resolve();
addEventListener('pagehide', flush); document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });

/** Every change to a project goes through here, so it can be undone and is saved. */
export function commit(fn, what = 'all') {
  undo.push(JSON.stringify(S.p)); if (undo.length > 60) undo.shift(); redo.length = 0; fn(S.p); after(what);
}
function after(what) { memo = null; S.p.modified = now(); S.saved = 'saving'; later(); for (const id of S.sel) if (!sample(id)) S.sel.delete(id); if (!sample(S.cur)) S.cur = S.p.samples[0]?.id || null; refresh(what); }
export function back(dir) { const [a, b] = dir < 0 ? [undo, redo] : [redo, undo]; if (!a.length) return; b.push(JSON.stringify(S.p)); S.p = JSON.parse(a.pop()); after('all'); }

export async function openProject(p) {
  await flush(); S.p = cleanProject(p); S.facts = await files.facts([...new Set(S.p.samples.map(s => s.fileId))]);
  const lost = S.p.samples.filter(s => !S.facts.has(s.fileId)); undo.length = redo.length = 0; memo = null; S.sel.clear(); S.slice = null; S.hear = null; S.cur = S.p.samples.find(s => S.facts.has(s.fileId))?.id || null; S.saved = 'saved';
  try { localStorage.setItem('nd-ko-forge:last', S.p.id); } catch (_) { /* fine */ }
  if (lost.length) toast(`The audio for ${lost.length} sample${lost.length > 1 ? 's' : ''} is missing from this browser. The settings are kept.`, 'warn');
  refresh();
}
export async function freshProject(name) { const p = newProject(name); if (S.p) p.devices = [...S.p.devices]; await projects.put(p); await openProject(p); }
/** Change one setting of the current sample: setField('out.bits', 12) */
export function setField(path, v, id) { const [a, b] = path.split('.'); commit(() => { const s = sample(id); if (b) s[a][b] = v; else s[a] = v; }); }
