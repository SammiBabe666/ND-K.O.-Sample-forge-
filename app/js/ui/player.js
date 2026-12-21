/* Listening. One sound at a time, with instant switching between two versions of it (A/B). */
let ctx = null, gain = null, node = null; const subs = new Set();
export const state = { playing: false, loop: false, volume: 0.9, which: 'b', label: '', key: null, busy: false };
let buf = { a: null, b: null }, t0 = 0, off = 0, region = null, raf = 0, token = 0;
const tell = () => subs.forEach(f => f(state));
export const onChange = f => (subs.add(f), () => subs.delete(f));
try { const v = parseFloat(localStorage.getItem('nd-ko-forge:volume')); if (v >= 0 && v <= 1) state.volume = v; } catch (_) { /* fine */ }

export function context() {
  if (!ctx) { try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (_) { /* older iPhones: the silent switch still mutes */ }
    ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' }); gain = ctx.createGain(); gain.gain.value = state.volume; gain.connect(ctx.destination); }
  if (ctx.state !== 'running') ctx.resume();
  return ctx;
}
const make = r => { if (!r) return null; const b = ctx.createBuffer(r.ch.length, r.ch[0].length, r.rate); r.ch.forEach((c, i) => b.copyToChannel(c, i)); b.info = r.info; return b; };
export const duration = () => buf[state.which]?.duration || 0;
export const info = w => buf[w || state.which]?.info;
export const has = w => !!buf[w];
export function position() { const d = duration(); if (!state.playing || !d) return off; const p = off + (ctx.currentTime - t0); if (!state.loop) return Math.min(d, p); const [s, e] = loopRange(d); return p < e ? p : s + (p - e) % Math.max(0.001, e - s); }
const loopRange = d => { const l = buf[state.which]?.info?.loop, r = buf[state.which]?.info?.rate; return l && r ? [l.start / r, Math.min(d, l.end / r)] : [0, d]; };

/** Load versions: { key, label, a, b } — each { rate, ch, info }. Keeps playing in place when only the sound changed. */
export function load({ key, label, a, b }, { play: go = false, keep = false } = {}) {
  context(); const was = state.playing, pos = keep ? position() / (duration() || 1) : 0; halt();
  buf = { a: make(a), b: make(b) }; if (!buf[state.which]) state.which = buf.b ? 'b' : 'a';
  Object.assign(state, { key, label }); off = pos * duration(); if (go || (keep && was)) play(); else tell();
}
function halt() { if (node) { node.onended = null; try { node.stop(); } catch (_) { /* already stopped */ } node.disconnect(); node = null; } cancelAnimationFrame(raf); state.playing = false; }
export function play(from) {
  context(); const b = buf[state.which]; if (!b) return; if (from != null) off = from; halt(); if (off >= b.duration - 0.005) off = 0;
  node = ctx.createBufferSource(); node.buffer = b; node.connect(gain); const my = ++token;
  if (state.loop) { const [s, e] = loopRange(b.duration); node.loop = true; node.loopStart = s; node.loopEnd = e; if (off >= e) off = s; }
  node.onended = () => { if (my === token) { halt(); off = 0; tell(); } };
  node.start(0, off); t0 = ctx.currentTime; state.playing = true; tell(); tick();
}
const tick = () => { if (!state.playing) return; subs.forEach(f => f(state, true)); raf = requestAnimationFrame(tick); };
export function pause() { off = position(); halt(); tell(); }
export function stop() { halt(); off = 0; tell(); }
export const toggle = () => state.playing ? pause() : play();
export function seek(s) { off = Math.max(0, Math.min(duration(), s)); state.playing ? play() : tell(); }
export function setLoop(v) { const p = position(); state.loop = v; off = p; state.playing ? play() : tell(); }
export function setVolume(v) { state.volume = v; if (gain) gain.gain.setTargetAtTime(v, ctx.currentTime, 0.01); try { localStorage.setItem('nd-ko-forge:volume', v); } catch (_) { /* fine */ } }
/** A = the original, B = processed. Swaps at the same place in the sound. */
export function choose(w) { if (!buf[w] || w === state.which) return; const p = position() / (duration() || 1), was = state.playing; halt(); state.which = w; off = p * duration(); was ? play() : tell(); }
export function clear() { halt(); buf = { a: null, b: null }; off = 0; Object.assign(state, { key: null, label: '' }); tell(); }
/** A one-shot straight to the speakers, for pads. */
export function hit(r) { context(); const s = ctx.createBufferSource(), b = make(r), g = ctx.createGain(); s.buffer = b; s.connect(g).connect(gain); s.start(); return { stop() { g.gain.setTargetAtTime(0, ctx.currentTime, 0.008); try { s.stop(ctx.currentTime + 0.06); } catch (_) { /* ended */ } }, node: s }; }
