/* Safe, tidy file names. */
const clash = /^(con|prn|aux|nul|com\d|lpt\d)$/i;
export function cleanName(s, max = 40) {
  s = String(s ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w .()+-]/g, ' ').replace(/\s+/g, ' ').replace(/^[ .]+|[ .]+$/g, '').slice(0, max).trim();
  return !s || clash.test(s) ? 'sample' : s;
}
export const stem = f => String(f).replace(/^.*[\\/]/, '').replace(/\.[a-z0-9]{2,5}$/i, '');
export const pad = (n, w = 2) => String(n).padStart(w, '0');

/** Bulk rename. {name} old name, {n} number, {nn} 01, {nnn} 001, {folder}, {bpm}. */
export function pattern(p, ctx) {
  return cleanName(p.replace(/\{(name|n+|folder|bpm)\}/g, (_, k) => k === 'name' ? ctx.name : k === 'folder' ? ctx.folder || '' : k === 'bpm' ? (ctx.bpm ? Math.round(ctx.bpm) : '') : pad(ctx.n, k.length)));
}

/** Makes every path unique, ignoring upper and lower case, because Mac and Windows do. */
export function uniquePaths() {
  const used = new Set();
  return path => { const m = path.match(/^(.*?)(\.[a-z0-9]+)?$/i); let p = path, i = 2; while (used.has(p.toLowerCase())) p = `${m[1]} ${i++}${m[2] || ''}`; used.add(p.toLowerCase()); return p; };
}
