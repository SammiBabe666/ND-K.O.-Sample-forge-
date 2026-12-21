/* Small page helpers. html`` escapes everything put into it unless it's wrapped in raw(). */
export const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = s => new Raw(s);
const out = v => v instanceof Raw ? v.s : Array.isArray(v) ? v.map(out).join('') : v === false || v == null ? '' : esc(v);
export const html = (t, ...v) => new Raw(t.reduce((a, s, i) => a + out(v[i - 1]) + s));

/** Replace a region's contents without losing the field you're in, or your scroll place. */
export function paint(el, h) {
  const a = document.activeElement, id = a && el.contains(a) ? a.id : null, sel = id && a.selectionStart != null && a.type !== 'number' ? [a.selectionStart, a.selectionEnd] : null, keep = $$('[data-keep]', el).map(x => [x.dataset.keep, x.scrollTop, x.open]);
  el.innerHTML = String(h);
  for (const [k, t, o] of keep) { const n = $(`[data-keep="${k}"]`, el); if (n) { n.scrollTop = t; if (o) n.open = true; } }
  if (id) { const n = document.getElementById(id); if (n) { n.focus({ preventScroll: true }); if (sel) try { n.setSelectionRange(...sel); } catch (_) { /* not a text field */ } } }
}
export function toast(text, kind = '', act) {
  const t = document.createElement('div'); t.className = 'toast ' + kind; t.append(Object.assign(document.createElement('span'), { textContent: text }));
  if (act) { const b = Object.assign(document.createElement('button'), { type: 'button', className: 'link', textContent: act[0] }); b.onclick = () => { act[1](); t.remove(); }; t.append(b); }
  const box = $('#toasts'); box.append(t); while (box.children.length > 3) box.firstChild.remove(); setTimeout(() => t.remove(), kind === 'bad' ? 9000 : act ? 8000 : 4500);
}
export function dialog(title, body, opts = {}) {
  const d = $('#dlg'); d.innerHTML = String(html`<div class="dh"><h2 id="dlgt">${title}</h2>${opts.locked ? '' : raw('<button type="button" class="btn sm ic" data-a="close" aria-label="close">✕</button>')}</div><div class="db" id="db">${body}</div>`);
  d.oncancel = e => { if (opts.locked) e.preventDefault(); }; d.onclose = () => opts.onclose?.(); if (!d.open) d.showModal(); return $('#db');
}
export const closeDialog = () => { const d = $('#dlg'); if (d.open) d.close(); };
/** A yes/no question. Resolves true or false. */
export const ask = (title, text, yes, bad) => new Promise(res => { let done = false; const b = dialog(title, html`${text instanceof Raw ? text : html`<p>${text}</p>`}<div class="row mt"><button type="button" class="btn ${bad ? 'bad' : 'go'}" id="ayes">${yes}</button><button type="button" class="btn" data-a="close">cancel</button></div>`, { onclose: () => { if (!done) res(false); } }); $('#ayes', b).onclick = () => { done = true; closeDialog(); res(true); }; });
/** Work through a list with a progress bar and a stop button. Problems are collected, not fatal. */
export async function batch(title, list, step, label = x => x.name) {
  let stop = false; const failed = [], b = dialog(title, html`<p id="bl">starting…</p><div class="prog"><i id="bp"></i></div><div class="row sp"><span class="small mono" id="bn"></span><button type="button" class="btn" id="bs">stop</button></div>`, { locked: true }); $('#bs', b).onclick = () => { stop = true; $('#bl', b).textContent = 'stopping after this one…'; };
  let i = 0; for (const x of list) { if (stop) break; $('#bl', b).textContent = label(x); $('#bn', b).textContent = `${i + 1} of ${list.length}`; try { await step(x, i); } catch (e) { failed.push({ item: x, name: label(x), why: e.message }); } i++; $('#bp', b).style.width = i / list.length * 100 + '%'; if (i % 8 === 0) await new Promise(r => setTimeout(r)); }
  closeDialog(); return { failed, stopped: stop, done: i };
}
let lastUrl = null;
export function save(blob, name) { if (lastUrl) URL.revokeObjectURL(lastUrl); lastUrl = URL.createObjectURL(blob); const a = Object.assign(document.createElement('a'), { href: lastUrl, download: name }); document.body.append(a); a.click(); a.remove(); return lastUrl; }
export const seg = (name, val, opts, attr = 'data-s') => html`<div class="seg" role="group">${opts.map(([v, l, t]) => html`<button type="button" ${raw(`${attr}="${esc(name)}"`)} data-v="${v}" aria-pressed="${String(v) === String(val)}" title="${t || ''}">${l}</button>`)}</div>`;
export const debounce = (f, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => f(...a), ms); }; };
export const clock = s => { s = Math.max(0, s || 0); const m = Math.floor(s / 60); return `${m}:${(s - m * 60).toFixed(2).padStart(5, '0')}`; };
