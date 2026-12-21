/* Decides what the player should be playing, and re-renders it when a setting changes. */
import * as E from './engine.js';
import * as P from './player.js';
import { S, sample, fact, onState } from './state.js';
import { exportItems } from '../core/project.js';
import { toast, debounce } from './dom.js';

let target = null, token = 0, made = '';
/** What to render for a sample or one of its slices, exactly as Export would make it. */
export function plan(sid, cid) {
  const s = sample(sid), f = fact(s); if (!s || !f) return null; let one;
  if (cid) one = exportItems({ samples: [{ ...s, chop: { ...s.chop, use: true } }] }, S.facts).find(i => i.sliceId === cid);
  else one = exportItems({ samples: [{ ...s, chop: { ...s.chop, use: false } }] }, S.facts)[0];
  if (!one) return null; const h = S.hear || {}, out = { ...one.out, ...(h.channels ? { channels: h.channels } : {}), ...(h.rate ? { rate: h.rate } : {}) };
  return { s, f, one, edit: one.edit, out, ref: one.ref, key: cid ? `c:${sid}:${cid}` : `s:${sid}`, label: one.name };
}
const sig = p => JSON.stringify([p.key, p.edit, p.out, p.ref]);
export async function audition(sid, cid, { play = true, keep = false } = {}) {
  const p = plan(sid, cid); if (!p) return; const my = ++token, hear = P.context().sampleRate; target = { sid, cid }; P.state.busy = true;
  try {
    const long = (p.edit.end ?? p.f.frames) - p.edit.start > 90 * p.f.rate && E.phone;      // long sounds on phones: hold one version at a time
    const b = await E.render(p.f.id, { edit: p.edit, out: p.out, ref: p.ref, hear }), a = long ? null : await E.render(p.f.id, { original: true, edit: { start: p.edit.start, end: p.edit.end }, hear });
    if (my !== token) return; if (a && p.edit.loop) a.info.loop = { start: Math.max(0, p.edit.loop.start - p.edit.start), end: p.edit.loop.end - p.edit.start };
    made = sig(p); P.load({ key: p.key, label: p.label, a, b }, { play, keep });
  } catch (e) { if (my === token) toast(e.message, 'bad'); } finally { if (my === token) { P.state.busy = false; } }
}
/** Play button: start the current sample, or whatever is already loaded if it's still up to date. */
export function playPause() {
  P.context(); if (P.state.playing) return P.pause();
  const t = target && sample(target.sid) && (target.sid === S.cur || P.state.key?.startsWith('x:')) ? target : { sid: S.cur }; if (P.state.key?.startsWith('x:')) return P.play();
  const p = t.sid && plan(t.sid, t.cid); if (!p) return; if (P.state.key === p.key && made === sig(p)) P.play(); else audition(t.sid, t.cid);
}
const again = debounce(() => { if (!target || !P.state.key || P.state.key.startsWith('x:')) return; const p = plan(target.sid, target.cid); if (!p) { P.clear(); target = null; return; } if (p.key === P.state.key && sig(p) !== made) audition(target.sid, target.cid, { play: false, keep: true }); }, 140);
onState(w => { if (w === 'all' || w === 'station') again(); });
export function selectSample(id) { S.cur = id; S.slice = null; S.hear = null; if (P.state.key && !P.state.key.startsWith(`s:${id}`) && !P.state.key.startsWith(`c:${id}`)) { P.clear(); target = null; } }
/** Something that isn't in the project yet, such as a fresh stem. */
export function external(key, label, r) { target = null; token++; P.load({ key: 'x:' + key, label, a: null, b: r }, { play: true }); }
/** Where the player is, as a frame in the source file (for the moving line on the waveform). */
export function head(sid) {
  const k = P.state.key; if (!k || !target || target.sid !== sid) return null; const p = plan(target.sid, target.cid); if (!p) return null; const s = p.edit.start, e = p.edit.end ?? p.f.frames, t = P.position(), d = P.duration(); if (!t && !P.state.playing) return null;
  const fr = (e - s) * (d ? t / d : 0); return P.state.which === 'b' && p.edit.reverse ? e - fr : P.state.which === 'b' && p.out.maxLen ? s + t * p.f.rate : s + fr;
}
/** Move the player to a frame of the source file. */
export function seekFrame(sid, fr) { const p = plan(sid, null); if (!p) return; const s = p.edit.start, e = p.edit.end ?? p.f.frames, go = () => { let t = (fr - s) / Math.max(1, e - s); if (P.state.which === 'b' && p.edit.reverse) t = 1 - t; P.seek(Math.max(0, Math.min(0.999, t)) * P.duration()); }; if (P.state.key === p.key) go(); else audition(sid, null, { play: false }).then(go); }
