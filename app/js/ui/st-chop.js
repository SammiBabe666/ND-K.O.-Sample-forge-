import { html, raw, seg, $ } from './dom.js';
import { S, sample, fact, commit } from './state.js';
import { picker, nothing } from './panels.js';
import { Wave } from './wave.js';
import { head } from './audition.js';
import { newId } from '../core/project.js';
import { secs } from '../core/compat.js';

export const C = { mode: 'transients', sens: 50, max: '', count: 8, div: 8, custom: 12, sdb: -45, gap: 0.12, cut: false, group: 0 };
const TINT = ['#ff4d8d', '#a98bff', '#4fcf8e', '#f0b93a', '#6fb7ff'];
export const DIVS = [[4, '1/4 · every beat'], [8, '1/8 · half beats'], [16, '1/16 · quarter beats'], [32, '1/32 · tiny'], ['custom', 'custom…']];

export function chopper() {
  if (!S.p.samples.length) return nothing('bring in a break, a phrase or a long recording, then cut it into pads.');
  const s = sample(), f = fact(s); if (!f) return html`${picker()}<div class="empty">the audio for this sample isn't in this browser any more.</div>`;
  const c = s.chop, l = c.slices, groups = Math.max(1, Math.ceil(l.length / 12)); if (C.group >= groups) C.group = groups - 1;
  return html`${picker()}<div class="cols w"><div class="stack"><section class="panel"><h2>chop it</h2>
  <div class="wave" id="wave"><canvas role="img" aria-label="waveform with ${l.length} slices"></canvas></div>
  <div class="wavebar"><button type="button" class="btn sm ic" data-a="zoom" data-v="in" aria-label="zoom in">+</button><button type="button" class="btn sm ic" data-a="zoom" data-v="out" aria-label="zoom out">−</button><button type="button" class="btn sm" data-a="zoom" data-v="fit">whole file</button><button type="button" class="btn sm" data-a="cuttool" aria-pressed="${C.cut}">✂ tap to cut</button><button type="button" class="btn sm" data-a="cuthere">cut at the line</button><span class="t">${l.length} slices</span></div>
  <p class="small mt">${C.cut ? 'tap the waveform to cut there. turn "tap to cut" off to listen again.' : 'tap a slice to hear it. drag the lines between slices to move them.'}</p></section>
  <section class="panel"><h3>find the cuts for me</h3>${seg('mode', C.mode, [['transients', 'at the hits'], ['equal', 'equal parts'], ['grid', 'by the beat'], ['silence', 'at the silences']], 'data-c')}
  <div class="mt">${C.mode === 'transients' ? html`<div class="f"><label class="l" for="csens">sensitivity</label><div class="row" style="flex-wrap:nowrap"><span class="unit">only big hits</span><input type="range" id="csens" data-c="sens" min="0" max="100" value="${C.sens}"><span class="unit">everything</span></div></div><div class="f"><label class="l" for="cmax">stop at</label><div class="row"><input type="number" id="cmax" data-c="max" min="2" max="999" placeholder="no limit" value="${C.max}"><span class="unit">slices. one group of pads is 12.</span></div></div>`
    : C.mode === 'equal' ? html`<div class="f"><label class="l" for="ccount">how many</label><div class="row"><input type="number" id="ccount" data-c="count" min="1" max="999" value="${C.count}">${[4, 8, 12, 16, 32].map(n => html`<button type="button" class="btn sm" data-c="count" data-v="${n}">${n}</button>`)}</div></div>`
    : C.mode === 'grid' ? html`<div class="f"><label class="l" for="bpm">tempo</label><div class="row"><input type="number" id="bpm" data-s="chop.bpm" data-t="num" min="20" max="400" step="0.01" value="${c.bpm ?? ''}" placeholder="bpm"><span class="unit">bpm</span><button type="button" class="btn sm" data-a="findbpm">find it for me</button><button type="button" class="btn sm" data-a="bpmx" data-v="0.5">half</button><button type="button" class="btn sm" data-a="bpmx" data-v="2">double</button></div><p class="h">if it sounds twice too fast or slow, press half or double. or type the number you know.</p></div><div class="f"><label class="l" for="cdiv">size of each cut</label><div class="row"><select id="cdiv" data-c="div">${DIVS.map(([v, t]) => html`<option value="${v}" ${String(C.div) === String(v) ? raw('selected') : ''}>${t}</option>`)}</select>${C.div === 'custom' ? html`<input type="number" id="ccustom" data-c="custom" min="1" max="128" value="${C.custom}" aria-label="slices per four beats"><span class="unit">slices for every 4 beats</span>` : ''}</div></div><div class="f"><label class="l" for="cfirst">first beat at</label><div class="row"><input type="number" id="cfirst" data-frame="chop.first" min="0" step="0.001" value="${(c.first / f.rate).toFixed(3)}"><span class="unit">seconds</span><button type="button" class="btn sm" data-a="firsthere">= line</button></div></div>`
    : html`<div class="f"><label class="l" for="csdb">silence is below</label><div class="row"><input type="number" id="csdb" data-c="sdb" min="-90" max="-10" value="${C.sdb}"><span class="unit">dB, lasting</span><input type="number" id="cgap" data-c="gap" min="0.02" max="10" step="0.01" value="${C.gap}"><span class="unit">seconds or more</span></div></div>`}</div>
  <div class="row mt"><button type="button" class="btn go" data-a="chop">chop</button>${l.length ? html`<button type="button" class="btn" data-a="clearchop">remove all cuts</button>` : ''}</div><p class="small mt">works inside the start and end you set under edit.</p></section></div>
  <div class="stack"><section class="panel"><div class="row sp mb"><h2>pads</h2>${groups > 1 ? html`<div class="seg">${Array.from({ length: groups }, (_, i) => html`<button type="button" data-c="group" data-v="${i}" aria-pressed="${i === C.group}">${i < 4 ? 'group ' + 'ABCD'[i] : i + 1}</button>`)}</div>` : ''}</div>
  <div class="grid12" id="pads">${[9, 10, 11, 6, 7, 8, 3, 4, 5, 0, 1, 2].map(i => { const n = C.group * 12 + i, z = l[n]; return html`<button type="button" class="pad ${z ? 'on' : ''}" data-pad="${n}" ${z ? '' : raw('disabled')} aria-label="${z ? 'play slice ' + (n + 1) : 'empty pad'}"><b>${n + 1}</b><span>${z ? z.name || `${s.name} ${String(n + 1).padStart(2, '0')}` : ''}</span></button>`; })}</div><p class="small mt">fills from the bottom left to the top right, the way the samplers' own chop does.<span class="kb"> on a keyboard: z x c, a s d, q w e, 1 2 3.</span></p></section>
  ${l.length ? html`<section class="panel"><h3>slices</h3><div class="slices" data-keep="sl">${l.map((z, i) => html`<div class="sl ${S.slice === z.id ? 'cur' : ''}" data-sl="${z.id}" draggable="true"><button type="button" class="link k" data-a="playslice" data-v="${z.id}" aria-label="play slice ${i + 1}">${i + 1}</button><input type="text" class="nm" id="n-${z.id}" data-slname="${z.id}" value="${z.name}" placeholder="${s.name} ${String(i + 1).padStart(2, '0')}" aria-label="name of slice ${i + 1}"><span class="d">${secs((z.end - z.start) / f.rate)}</span><span class="row"><button type="button" class="btn sm ic" data-a="slrev" data-v="${z.id}" aria-pressed="${z.reverse}" aria-label="play backwards" title="backwards">⇄</button><button type="button" class="btn sm ic" data-a="slup" data-v="${z.id}" aria-label="move earlier" ${i ? '' : raw('disabled')}>↑</button><button type="button" class="btn sm ic" data-a="sldown" data-v="${z.id}" aria-label="move later" ${i < l.length - 1 ? '' : raw('disabled')}>↓</button><button type="button" class="btn sm ic bad" data-a="sldel" data-v="${z.id}" aria-label="remove slice">✕</button></span></div>`)}</div>
  <div class="row mt"><button type="button" class="btn sm" data-a="slsort">back to time order</button></div>
  <label class="chk mt"><input type="checkbox" id="use" data-s="chop.use" data-t="bool" ${c.use ? raw('checked') : ''}>export the slices instead of the whole sound</label>
  <div class="row mt"><button type="button" class="btn go" data-a="slzip">download slices (zip)</button><button type="button" class="btn" data-a="slwavs">one by one</button><button type="button" class="btn" data-a="slsplit">make each its own sample</button></div><p class="small mt">slices use this sample's settings under edit, and share one level so the break keeps its balance.</p></section>` : ''}</div></div>`;
}
let live = null;
export function mountChop(w) {
  const s = sample(), f = fact(s), box = $('#wave'); if (!s || !f || !box) return null; live = null; const get = () => sample(s.id)?.chop.slices || [];
  // one handle per cut: where two slices touch, moving it moves both
  const edges = () => { const m = new Map(); for (const z of get()) for (const k of ['start', 'end']) { const a = z[k]; if (!m.has(a)) m.set(a, []); m.get(a).push([z.id, k]); } return m; };
  const val = (z, k) => live && live.who.some(([i, q]) => i === z.id && q === k) ? live.at : z[k];
  const bound = (who, at) => { let lo = 0, hi = f.frames; for (const [i, k] of who) { const z = get().find(q => q.id === i); if (k === 'start') hi = Math.min(hi, z.end - 32); else lo = Math.max(lo, z.start + 32); } return Math.max(lo, Math.min(hi, at)); };
  return new Wave(box, f, {
    handles: () => [...edges()].map(([a, who]) => ({ id: String(a), at: live && live.from === a ? live.at : a, color: '#ecebe6' })),
    under: (g, x, h) => get().forEach((z, i) => { const a = x(val(z, 'start')), b = x(val(z, 'end')); g.globalAlpha = S.slice === z.id ? 0.34 : 0.13; g.fillStyle = TINT[i % 5]; g.fillRect(a, 0, b - a, h); g.globalAlpha = 1; if (b - a > 16) { g.fillStyle = TINT[i % 5]; g.font = '600 12px ui-monospace,Menlo,monospace'; g.fillText(i + 1, a + 6, h - 20); } }),
    over: (g, x, h) => { const e = sample(s.id)?.edit || s.edit, a = x(e.start), b = x(e.end ?? f.frames); g.fillStyle = 'rgba(9,8,11,.7)'; if (a > 0) g.fillRect(0, 0, a, h); if (b < 1e5) g.fillRect(b, 0, 1e5, h); },
    head: () => head(s.id),
    tap: fr => { if (C.cut) return w.cutAt(fr); const z = get().find(q => fr >= q.start && fr < q.end); z ? w.playSlice(z.id) : w.seek(fr); },
    move: (id, at) => { const from = +id, who = edges().get(from) || live?.who; if (!who) return; live = { from, who, at: bound(who, at) }; },
    drop: (id, at) => { const v = live; live = null; if (!v || at == null) return; commit(() => { for (const [i, k] of v.who) sample(s.id).chop.slices.find(q => q.id === i)[k] = v.at; }); }
  });
}
export const slice = ([start, end]) => ({ id: newId('c'), name: '', start, end, reverse: false });
