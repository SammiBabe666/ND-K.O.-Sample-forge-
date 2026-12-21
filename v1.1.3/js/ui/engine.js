/* The page's side of the audio engine: talks to the worker, reloads files it has forgotten,
 * and asks the browser to decode the formats we don't read ourselves. */
import { files } from './store.js';
import { newId, now } from '../core/project.js';

export const ROOT = new URL('./', document.baseURI).href;
export const phone = matchMedia('(pointer:coarse)').matches && Math.min(screen.width, screen.height) < 820;
export const MAX_FILE = phone ? 250e6 : 1500e6;
let w = null, n = 0; const wait = new Map();
function start() {
  w = new Worker(new URL('../workers/audio-worker.js', import.meta.url), { type: 'module' });
  w.onmessage = ({ data }) => { const p = wait.get(data.n); if (!p) return; wait.delete(data.n); data.error ? p.no(Object.assign(new Error(data.code === 'memory' ? 'This device ran out of memory. Close other tabs or work with a shorter file.' : data.error), { code: data.code })) : p.yes(data.ok); };
  w.onerror = e => { e.preventDefault?.(); const l = [...wait.values()]; wait.clear(); w.terminate(); start(); for (const p of l) p.no(new Error('The audio engine had to restart. Try that again.')); };
  w.postMessage({ n: ++n, job: 'setup', limit: phone ? 120e6 : 600e6 });
}
start();
const call = (job, m = {}, move = []) => new Promise((yes, no) => { const k = ++n; wait.set(k, { yes, no }); w.postMessage({ ...m, n: k, job }, move); });

/** Decode MP3, FLAC, M4A… at the file's own rate, so nothing is resampled behind your back. */
async function browserDecode(blob, rate) {
  const buf = await blob.arrayBuffer(), OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext; let ctx, exact = true;
  try { ctx = new OAC(2, 1, rate); } catch (_) { ctx = new OAC(2, 1, 44100); exact = false; }
  let a; try { a = await ctx.decodeAudioData(buf); } catch (_) { throw new Error('This browser can\'t decode this file. Convert it to WAV or MP3 first, or try Chrome or Safari.'); }
  if (!a || !a.length) throw new Error('There is no audio in this file.');
  const ch = [a.getChannelData(0).slice()]; if (a.numberOfChannels > 1) ch.push(a.getChannelData(1).slice());
  return { rate: a.sampleRate, ch, exact };
}
async function load(id) {
  const f = await files.get(id); if (!f) throw new Error('The audio for this sample is no longer in this browser\'s storage.');
  const i = await call('open', { id, blob: f.blob });
  if (i && !i.own) { const a = await browserDecode(f.blob, f.decodedRate || f.rate); await call('put', { id, rate: a.rate, ch: a.ch }, a.ch.map(c => c.buffer)); }
}
const loading = new Map();
async function using(id, job, m) {
  try { return await call(job, { ...m, id }); }
  catch (e) { if (e.code !== 'need') throw e; if (!loading.has(id)) loading.set(id, load(id).finally(() => loading.delete(id))); await loading.get(id); return call(job, { ...m, id }); }
}

/** Import one file: checks it, decodes it, stores the untouched original. Returns its facts. */
export async function importFile(file, name = file.name) {
  if (!file.size) throw new Error('The file is empty.');
  if (file.size > MAX_FILE) throw new Error(`The file is over ${Math.round(MAX_FILE / 1e6)} MB, too large for ${phone ? 'a phone' : 'the browser'} to work with safely.`);
  const id = newId('f'), i = await call('open', { id, blob: file }); if (!i) throw new Error('This isn\'t a sound file the forge knows. Use WAV, AIFF, FLAC, MP3 or M4A.');
  let facts = { rate: i.rate, frames: i.frames, peak: i.peak, channels: Math.min(2, i.channels) };
  if (!i.own) { const a = await browserDecode(file, i.rate), r = await call('put', { id, rate: a.rate, ch: a.ch }, a.ch.map(c => c.buffer)); facts = { rate: a.rate, frames: r.frames, peak: r.peak, channels: a.ch.length, decodedRate: a.rate }; }
  const f = { id, name, format: i.format, bits: i.bits ?? null, size: file.size, added: now(), sourceChannels: i.channels, headerRate: i.rate, fileLoop: i.loop || null, ...facts };
  await files.put({ ...f, blob: file instanceof File ? new Blob([file], { type: file.type }) : file });
  return f;
}
export const peaks = (id, from, to, buckets) => using(id, 'peaks', { from, to, buckets });
export const render = (id, o) => using(id, 'render', o);
export const encode = (id, o) => using(id, 'encode', o);
export const chop = (id, region, mode, params) => using(id, 'chop', { region, mode, params });
export const bpm = (id, region) => using(id, 'bpm', { region });
export const zero = (id, at) => using(id, 'zero', { at });
export const sound = (id, dbv) => using(id, 'sound', { db: dbv });
export const forStems = (id, region) => using(id, 'forStems', { region });
