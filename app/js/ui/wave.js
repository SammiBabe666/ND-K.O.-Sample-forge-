/* The waveform: draws only what's on screen, asks the engine for more detail as you zoom in.
 * Tap = place, drag a handle = move it, pinch or wheel = zoom, drag sideways when zoomed = slide. */
import * as E from './engine.js';
import * as P from './player.js';

export class Wave {
  /** o: { handles(): [{id, at, color, label}], under(g, x, h), over(g, x, h), tap(frame, id), move(id, frame), drop(id, frame), head(): frame|null } */
  constructor(box, facts, o) {
    this.box = box; this.f = facts; this.o = o; this.c = box.querySelector('canvas'); this.g = this.c.getContext('2d'); this.from = 0; this.to = facts.frames; this.data = null; this.token = 0; this.ptr = new Map(); this.dead = false;
    this.ro = new ResizeObserver(() => this.size()); this.ro.observe(box); this.un = P.onChange((s, t) => { if (!t || s.playing) this.draw(); });
    const c = this.c; c.onpointerdown = e => this.down(e); c.onpointermove = e => this.moveTo(e); c.onpointerup = c.onpointercancel = e => this.up(e); c.addEventListener('wheel', e => this.wheel(e), { passive: false }); this.size();
  }
  free() { this.dead = true; this.ro.disconnect(); this.un(); }
  size() { const w = this.box.clientWidth, h = this.c.clientHeight, d = Math.min(3, devicePixelRatio || 1); if (!w) return; this.w = w; this.h = h; this.c.width = w * d; this.c.height = h * d; this.g.setTransform(d, 0, 0, d, 0, 0); this.fetch(); this.draw(); }
  x(fr) { return (fr - this.from) / (this.to - this.from) * this.w; }
  at(x) { return Math.max(0, Math.min(this.f.frames, Math.round(this.from + x / this.w * (this.to - this.from)))); }
  async fetch() { const my = ++this.token, from = this.from, to = this.to, n = Math.min(2400, Math.max(200, Math.round(this.w * Math.min(2, devicePixelRatio || 1)))); try { const d = await E.peaks(this.f.id, from, to, n); if (my === this.token && !this.dead) { this.data = { d, from, to, n }; this.err = null; this.draw(); } } catch (e) { if (my === this.token) { this.err = e.message; this.draw(); } } }
  view(a, b) { const n = this.f.frames, min = Math.min(n, 200), w = Math.max(min, Math.min(n, b - a)); a = Math.max(0, Math.min(n - w, a)); this.from = a; this.to = a + w; this.draw(); clearTimeout(this.tm); this.tm = setTimeout(() => this.fetch(), 60); }
  zoom(k, cx = this.w / 2) { const w = this.to - this.from, p = this.from + cx / this.w * w, nw = w * k; this.view(p - cx / this.w * nw, p + (1 - cx / this.w) * nw); }
  fit() { this.view(0, this.f.frames); }
  focus(a, b) { const p = (b - a) * 0.08; this.view(a - p, b + p); }
  draw() { if (this.raf) return; this.raf = requestAnimationFrame(() => { this.raf = 0; if (!this.dead) this.render(); }); }
  render() {
    const { g, w, h, o } = this, mid = h / 2, x = f => this.x(f); g.clearRect(0, 0, w, h);
    g.strokeStyle = '#1b1822'; g.lineWidth = 1; g.beginPath(); g.moveTo(0, mid); g.lineTo(w, mid); g.stroke();
    // time marks
    const span = (this.to - this.from) / this.f.rate, step = [0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600].find(s => span / s <= Math.max(3, w / 90)) || 1200; g.fillStyle = '#77718a'; g.font = '11px ui-monospace,Menlo,monospace';
    for (let t = Math.ceil(this.from / this.f.rate / step) * step; t * this.f.rate < this.to; t += step) { const p = x(t * this.f.rate); g.fillRect(p, h - 5, 1, 5); if (p < w - 34) g.fillText(t >= 60 ? `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, '0')}` : (step < 0.01 ? t.toFixed(3) : step < 1 ? t.toFixed(2) : String(Math.round(t))), p + 4, h - 5); }
    o.under?.(g, x, h);
    if (this.data) {
      const { d, from, to, n } = this.data, a = mid - 16, grad = g.createLinearGradient(0, 0, 0, h); grad.addColorStop(0, '#ff8fb7'); grad.addColorStop(0.5, '#ff4d8d'); grad.addColorStop(1, '#a98bff'); g.fillStyle = grad; const bw = Math.max(1, (to - from) / n / (this.to - this.from) * w);
      for (let i = 0; i < n; i++) { const p = x(from + i / n * (to - from)); if (p < -bw || p > w) continue; const hi = Math.min(1, d[i * 2 + 1]), lo = Math.max(-1, d[i * 2]); g.fillRect(p, mid - hi * a, bw, Math.max(1, (hi - lo) * a)); }
    } else { g.fillStyle = '#9a95a7'; g.font = '14px sans-serif'; g.fillText(this.err || 'drawing the waveform…', 14, 24); }
    o.over?.(g, x, h);
    for (const k of o.handles?.() || []) { const p = x(k.at); if (p < -12 || p > w + 12) continue; g.fillStyle = k.color; g.fillRect(p - 1, 0, 2, h - 14); g.beginPath(); const s = k.side || 0, L = s <= 0 ? -9 : 0, R = s >= 0 ? 9 : 0; g.roundRect ? g.roundRect(p + L, 0, R - L, 20, 3) : g.rect(p + L, 0, R - L, 20); g.fill(); if (k.label) { g.font = '600 11px sans-serif'; g.fillText(k.label, p + 12, 14); } }
    const hd = o.head?.(); if (hd != null) { const p = x(hd); g.fillStyle = '#fff'; g.fillRect(p - 0.75, 0, 1.5, h); }
  }
  pos(e) { const r = this.c.getBoundingClientRect(); return e.clientX - r.left; }
  near(x, touch) { let b = null, m = touch ? 24 : 10; for (const k of this.o.handles?.() || []) { const d = Math.abs(this.x(k.at) - x + (k.side ? -k.side * 4 : 0)); if (d < m) { m = d; b = k; } } return b; }
  down(e) {
    if (e.button) return; const x = this.pos(e); this.ptr.set(e.pointerId, x); this.c.setPointerCapture(e.pointerId);
    if (this.ptr.size === 2) { const [a, b] = [...this.ptr.values()]; this.pinch = { d: Math.max(10, Math.abs(a - b)), from: this.from, to: this.to, c: (a + b) / 2 }; this.grab = null; return; }
    const k = this.near(x, e.pointerType !== 'mouse'); this.start = { x, from: this.from, to: this.to, moved: false }; this.grab = k ? k.id : null;
  }
  moveTo(e) {
    const x = this.pos(e); if (!this.ptr.has(e.pointerId)) { this.c.style.cursor = this.near(x) ? 'ew-resize' : ''; return; } this.ptr.set(e.pointerId, x);
    if (this.pinch && this.ptr.size === 2) { const [a, b] = [...this.ptr.values()], k = this.pinch.d / Math.max(10, Math.abs(a - b)), w = this.pinch.to - this.pinch.from, p = this.pinch.from + this.pinch.c / this.w * w, c = (a + b) / 2; this.view(p - c / this.w * w * k, p + (1 - c / this.w) * w * k); return; }
    if (!this.start) return; if (Math.abs(x - this.start.x) > 5) this.start.moved = true; if (!this.start.moved) return;
    if (this.grab) { this.o.move?.(this.grab, this.at(x)); this.draw(); } else { const w = this.start.to - this.start.from, d = (this.start.x - x) / this.w * w; if (w < this.f.frames) this.view(this.start.from + d, this.start.to + d); }
  }
  up(e) {
    const x = this.pos(e); if (!this.ptr.delete(e.pointerId)) return; if (this.pinch) { if (!this.ptr.size) this.pinch = null; this.start = null; return; }
    const s = this.start; this.start = null; if (!s || e.type === 'pointercancel') { if (this.grab && s) this.o.drop?.(this.grab, null); this.grab = null; return; }
    if (this.grab && s.moved) this.o.drop?.(this.grab, this.at(x)); else if (!s.moved) this.o.tap?.(this.at(x), this.grab); this.grab = null;
  }
  wheel(e) { if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) { e.preventDefault(); const d = e.deltaX / this.w * (this.to - this.from); this.view(this.from + d, this.to + d); } else if (e.ctrlKey || e.metaKey || e.altKey) { e.preventDefault(); this.zoom(Math.exp(e.deltaY * 0.004), this.pos(e)); } }
}
