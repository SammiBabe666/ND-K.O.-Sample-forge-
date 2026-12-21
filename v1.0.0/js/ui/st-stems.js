import { html, raw, seg, $, toast, save } from './dom.js';
import { S, sample, fact, commit, refresh } from './state.js';
import { picker, nothing } from './panels.js';
import * as E from './engine.js';
import * as A from './audition.js';
import * as P from './player.js';
import { MODES } from '../core/separate.js';
import { int16Wav } from '../core/wav.js';
import { newSample } from '../core/project.js';
import { secs, size } from '../core/compat.js';

export const T = { mode: 'four', quality: 'standard', part: 'trim', run: null, res: null };
const Q = { fast: 'fast', standard: 'standard', fine: 'finest' }, WORDS = { vocals: 'vocals', instrumental: 'instrumental', drums: 'drums', bass: 'bass', other: 'everything else' };
const kind = { vocals: 'vocal', instrumental: 'loop', drums: 'loop', bass: 'bass', other: 'melodic' };
const region = (s, f) => T.part === 'trim' ? { start: s.edit.start, end: s.edit.end ?? f.frames } : { start: 0, end: f.frames };

export function stems() {
  if (!S.p.samples.length) return nothing('bring in a song or a loop, then pull it apart into vocals, drums, bass and the rest.');
  const s = sample(), f = fact(s); if (!f) return html`${picker()}<div class="empty">the audio for this sample isn't in this browser any more.</div>`;
  if (T.quality === 'fast' && T.mode !== 'vocal') T.quality = 'standard';
  const r = region(s, f), sec = (r.end - r.start) / f.rate, run = T.run, nets = T.quality === 'fast' ? 2 : 4;
  return html`${picker()}<div class="cols w"><section class="panel"><h2>split it into stems</h2><p class="lead">a trained neural network listens for voices, drums and bass and rebuilds each one. it isn't an eq trick, and it isn't perfect either: expect a little of one sound to leak into another.</p>
  <div class="f"><span class="l">what do you want?</span>${seg('mode', T.mode, [['four', 'all four stems'], ['vocal', 'vocals + instrumental'], ['drums', 'drums'], ['bass', 'bass']], 'data-stem')}</div>
  <div class="f"><span class="l">quality</span>${seg('quality', T.quality, [...(T.mode === 'vocal' ? [['fast', 'fast']] : []), ['standard', 'standard'], ['fine', 'finest']], 'data-stem')}<p class="h">${{ fast: 'two networks instead of four. good for phones.', standard: 'four networks compare notes. drums or bass alone need all four too.', fine: 'every moment is analysed twice and blended. about twice as long as standard.' }[T.quality]}</p></div>
  <div class="f"><span class="l">how much</span>${seg('part', T.part, [['trim', 'the part I kept'], ['whole', 'the whole file']], 'data-stem')}<p class="h">${secs(sec)}. ${E.phone && sec > 90 ? 'that\'s long for a phone. trim it under edit first if it runs out of memory.' : 'you can trim it first under edit.'}</p></div>
  ${run && run.sid ? html`<div class="mt" id="stemrun"><p id="sr-t">${run.text}</p><div class="prog"><i id="sr-b" style="width:${run.p * 100}%"></i></div><div class="row sp"><span class="small" id="sr-n">${run.note || ''}</span><button type="button" class="btn" data-a="stemstop">stop</button></div></div>` : html`<div class="row mt"><button type="button" class="btn go lg" data-a="stemgo">split it</button><span class="small">the first time downloads about ${nets * 11 + 13} to ${nets * 11 + 28} MB, then it's kept for next time.</span></div>`}
  <div class="msg ok mt"><b>private.</b> it all runs on this device. your audio isn't uploaded to anyone, including Nola Drift.</div>
  <details><summary>about the network</summary><p class="small">it's Spleeter, made by Deezer's research team and free to use under the MIT licence, converted to run in a browser. it works in stereo at 44,100 Hz and hears detail up to 11 kHz, so the very top end follows the band below it. only split music you have the right to use.</p><p class="small">if it won't run on this device: use a computer with Chrome or Edge, where the graphics chip helps, then move the project over with a backup.</p></details></section>
  <section class="panel"><h2 class="mb">stems</h2>${T.res && T.res.sid === s.id ? html`${T.res.list.map((x, i) => html`<div class="pi mb"><div><b>${WORDS[x.name]}</b><span class="small mono">${secs(x.seconds)} · ${size(x.blob.size)}${x.peak < 0.004 ? ' · almost silent' : ''}</span></div><div class="row"><button type="button" class="btn sm" data-a="stplay" data-v="${i}">▶ play</button></div><div class="row" style="grid-column:1/-1"><button type="button" class="btn sm" data-a="stadd" data-v="${i}" ${x.added ? raw('disabled') : ''}>${x.added ? 'in your project ✓' : 'add to project'}</button><button type="button" class="btn sm" data-a="stedit" data-v="${i}">edit</button><button type="button" class="btn sm" data-a="stchop" data-v="${i}">chop</button><button type="button" class="btn sm" data-a="stsave" data-v="${i}">download</button></div></div>`)}<button type="button" class="btn go" data-a="staddall">add them all to the project</button><p class="small mt">stems you don't add or download are gone when you leave the page.</p>` : html`<div class="empty">stems appear here. play them, download them, or send them on to be edited and chopped.</div>`}</section></div>`;
}

export async function go(opt = {}) {
  const s = sample(), f = fact(s); if (!s || !f || T.run) return; const m = MODES[T.mode], set = T.quality === 'fast' ? 'fast' : 'best', reg = region(s, f), run = T.run = { sid: s.id, p: 0, text: 'getting ready…', t0: 0 }; T.res = null; refresh('station');
  const show = () => { const t = $('#sr-t'); if (t) { t.textContent = run.text; $('#sr-b').style.width = run.p * 100 + '%'; $('#sr-n').textContent = run.note || ''; } };
  try {
    const a = await E.forStems(s.fileId, reg); if (T.run !== run) return;
    const w = run.w = new Worker(new URL('../workers/stem-worker.js', import.meta.url), { type: 'module' });
    const out = await new Promise((yes, no) => {
      run.no = no; w.onerror = e => no(new Error(e.message || 'The stem splitter couldn\'t start in this browser.'));
      w.onmessage = ({ data: d }) => {
        if (d.type === 'download') { run.text = `getting the network: ${size(d.done)} of ${size(d.total)}`; run.p = d.done / d.total * 0.15; }
        else if (d.type === 'start') { run.t0 = performance.now(); run.gpu = d.gpu; run.text = d.gpu ? 'splitting, using the graphics chip…' : 'splitting, using the processor…'; }
        else if (d.type === 'note') run.note = d.text;
        else if (d.type === 'progress') { run.p = 0.15 + d.p * 0.85; const el = (performance.now() - run.t0) / 1000; if (d.p > 0.02) run.text = `splitting… ${left(el / d.p * (1 - d.p))} left`; }
        else if (d.type === 'done') yes(d); else if (d.type === 'error') no(new Error(d.text)); show();
      };
      w.postMessage({ root: E.ROOT, set: set === 'fast' ? '2stems' : '4stems', stems: m.stems[set], groups: m.groups[set], overlap: T.quality === 'fine' ? 256 : 64, ch: a.ch, forceCpu: opt.forceCpu || S.forceCpu }, a.ch.map(c => c.buffer));
    });
    w.terminate(); const list = Object.entries(out.out).map(([name, ch]) => { let p = 0; for (const c of ch) for (let i = 0; i < c.length; i += 7) p = Math.max(p, Math.abs(c[i])); return { name, peak: p / 32768, seconds: ch[0].length / 44100, blob: new Blob([int16Wav(44100, ch)], { type: 'audio/wav' }) }; });
    T.res = { sid: s.id, base: s.name, list, gpu: out.gpu, took: (performance.now() - run.t0) / 1000 }; T.run = null; refresh('station'); toast('stems are ready.');
  } catch (e) { run.w?.terminate(); if (T.run === run) T.run = null; refresh('station'); if (e.message !== 'stopped') toast(e.message, 'bad'); }
}
const left = s => s < 90 ? `about ${Math.max(1, Math.round(s))} seconds` : `about ${Math.round(s / 60)} minutes`;
export function stop() { const r = T.run; T.run = null; r?.w?.terminate(); r?.no?.(new Error('stopped')); refresh('station'); }
export async function play(i) { const x = T.res.list[i], c = P.context(), b = await c.decodeAudioData(await x.blob.arrayBuffer()); A.external('stem' + i, `${T.res.base} · ${WORDS[x.name]}`, { rate: b.sampleRate, ch: [b.getChannelData(0), b.getChannelData(1)], info: { rate: 44100, channels: 2, seconds: b.duration } }); }
export async function add(i, tab) {
  const x = T.res.list[i], name = `${T.res.base} ${x.name}`.slice(0, 40); let id = x.added;
  if (!id || !sample(id)) { const f = await E.importFile(x.blob, name + '.wav'), s = newSample(f, name); s.kind = kind[x.name]; s.collection = sample(T.res.sid)?.collection || ''; S.facts.set(f.id, f); commit(p => p.samples.push(s)); id = x.added = s.id; }
  if (tab) { A.selectSample(id); S.tab = tab; } refresh();
}
export const download = i => { const x = T.res.list[i]; save(x.blob, `${T.res.base} ${x.name}.wav`); };
