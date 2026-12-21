/* Memory maths and compatibility checks. Every device fact comes from data/devices.json.
 * An "item" is one thing that will be exported: { name, rate, channels, bits, seconds, voices? } */
import { headerBytes, containerBits } from './wav.js';

export const RATES = [11025, 16000, 22050, 26250, 32000, 44100, 46875, 48000];

/** Audio bytes: sample rate × bit depth × channels × seconds ÷ 8. Whole frames only. */
export const pcmBytes = i => Math.round(i.rate * i.seconds) * i.channels * containerBits(i.bits) / 8;
/** The WAV file on your computer: the audio plus its header. */
export const wavBytes = i => { const p = pcmBytes(i); return p + (p & 1) + headerBytes(i.loop); };
/** Room it should take on the sampler. They work at 16-bit and at most 46,875 Hz, so an 8-bit file
 *  isn't smaller there, and a 48,000 Hz or 24-bit one isn't bigger. An estimate: the format inside isn't published. */
export const deviceBytes = (i, dev) => { const r = Math.min(i.rate, dev.audio.nativeRate); return Math.round(r * i.seconds) * i.channels * dev.audio.nativeBits / 8; };

export const MB = 1048576;
export const budget = (dev, custom) => (custom && custom[dev.id] ? custom[dev.id] : dev.memory.userMB) * MB;

export function memory(items, dev, custom) {
  const used = items.reduce((s, i) => s + deviceBytes(i, dev), 0), total = budget(dev, custom), n = items.length, avg = n ? used / n : 0, slots = dev.slots.max;
  const more = avg ? Math.max(0, Math.min(slots - n, Math.floor((total - used) / avg))) : null;
  return { used, total, left: total - used, percent: total ? used / total * 100 : 0, count: n, average: avg, more, slots, slotsOver: Math.max(0, n - slots), over: used > total || n > slots };
}

export const secs = s => s < 10 ? s.toFixed(2) + ' s' : s < 60 ? s.toFixed(1) + ' s' : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const hz = r => r.toLocaleString('en-US') + ' Hz';

/** level: ok | info | convert | warn | bad. 'convert' means Export will take care of it if you let it. */
export function check(item, dev) {
  const out = [], a = dev.audio, add = (level, code, text) => out.push({ level, code, text }), st = item.channels > 1, max = st ? dev.length.stereo : dev.length.mono, n = `${dev.name}`;
  if (item.format && item.format !== 'wav') add('convert', 'format', `It's ${item.format}. Export makes a WAV for the EP Sample Tool.`);
  if (item.bits && item.bits !== a.nativeBits && item.bits !== 12) add('convert', 'bits', `${item.bits}-bit. ${n} works at ${a.nativeBits}-bit${item.bits < 16 ? ', so 8-bit saves nothing on the device' : ''}.`);
  if (item.rate > a.nativeRate) add('convert', 'rate', `${hz(item.rate)} is above ${n}'s ${hz(a.nativeRate)}.`);
  else if (item.rate < a.nativeRate) a.keepsLowerRates ? add('ok', 'lowrate', `${hz(item.rate)} is kept as it is by the EP Sample Tool, saving memory.`) : add('info', 'lowrate-unknown', `${n}'s guide doesn't say whether rates below ${hz(a.nativeRate)} are kept. It may use more memory than shown.`);
  if (item.seconds > max + 0.0005) {
    if (st && item.seconds <= dev.length.mono) add('warn', 'length-stereo', `${secs(item.seconds)} in stereo is over ${dev.length.stereo} seconds. In mono it fits within ${dev.length.mono}.`);
    else dev.length.confirmed ? add('bad', 'length', `${secs(item.seconds)} is over ${n}'s ${max}-second ${st ? 'stereo' : 'mono'} limit. Trim it or chop it.`) : add('warn', 'length-unconfirmed', `${secs(item.seconds)} is long. No official maximum is published for ${n}; past ${max} seconds, test one before you rely on it.`);
  } else if (item.seconds > 20.0005 && !st && dev.length.confirmed) add('info', 'length-firmware', `Over 20 seconds: ${n} needs OS 2.5 or newer.`);
  if (item.seconds < 0.005) add('warn', 'tiny', 'Almost nothing left: this is under 5 thousandths of a second.');
  if (st) add('info', 'stereo', `Stereo uses twice the memory, and ${n} plays ${dev.voices.stereo} stereo sounds at once instead of ${dev.voices.mono} mono.`);
  return out;
}
const RANK = { ok: 0, info: 0, convert: 1, warn: 2, bad: 3 };
export const worst = list => list.reduce((w, c) => RANK[c.level] > RANK[w] ? c.level : w, 'ok');

/** Whole-collection view for the comparison table. */
export function compare(items, devs, custom) {
  return devs.map(dev => { const per = items.map(i => worst(check(i, dev))), m = memory(items, dev, custom); return { dev, memory: m, ready: per.filter(x => x === 'ok').length, convert: per.filter(x => x === 'convert').length, warn: per.filter(x => x === 'warn').length, bad: per.filter(x => x === 'bad').length, stereo: items.filter(i => i.channels > 1).length, per }; });
}

/** One plan that suits every selected device. Never shortens anything: samples that are too long are listed instead.
 *  items: planned export items. Returns { rate cap, mono ids, tooLong, fits, before, after }. */
export function commonPlan(items, devs, custom) {
  const cap = Math.min(...devs.map(d => d.audio.nativeRate)), stereoMax = Math.min(...devs.map(d => d.length.stereo)), monoMax = Math.min(...devs.map(d => d.length.mono));
  const base = items.map(i => ({ ...i, bits: 16, rate: Math.min(i.rate, cap), channels: i.channels > 1 && i.seconds > stereoMax ? 1 : i.channels }));
  const room = l => devs.every(d => memory(l, d, custom).used <= budget(d, custom) * 0.98);
  const tries = [{ mono: false, cap }, { mono: true, cap }, ...[32000, 26250, 22050, 16000, 11025].map(c => ({ mono: true, cap: c }))]; let plan = null, chosen = null;
  for (const t of tries) { plan = base.map(i => ({ ...i, rate: Math.min(i.rate, t.cap), channels: t.mono ? 1 : i.channels })); chosen = t; if (room(plan)) break; }
  return { cap: chosen.cap, mono: chosen.mono, plan, fits: room(plan), tooLong: plan.filter(i => i.seconds > (i.channels > 1 ? stereoMax : monoMax) + 0.0005), madeMono: plan.filter((p, k) => p.channels < items[k].channels).length, lowered: plan.filter((p, k) => p.rate < items[k].rate).length, slotsOver: Math.max(0, items.length - Math.min(...devs.map(d => d.slots.max))) };
}

export const size = b => { const s = b < 0 ? '-' : ''; b = Math.abs(b); return s + (b < 1000 ? b + ' B' : b < MB ? (b / 1024).toFixed(b < 10240 ? 1 : 0) + ' KB' : (b / MB).toFixed(b < 10 * MB ? 2 : 1) + ' MB'); };
