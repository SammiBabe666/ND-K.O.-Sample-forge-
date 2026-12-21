/* Export planning (paths, slot numbers) and the two paper trails: manifest.json and REPORT.txt */
import { cleanName, pad, uniquePaths } from './names.js';
import { check, memory, deviceBytes, wavBytes, size, secs, hz } from './compat.js';

export const TOOL_URL = 'https://teenage.engineering/apps/ep-sample-tool';

/** Where every file goes. One entry per file per device folder. */
export function planExport(items, devs, opt, projectName) {
  const root = cleanName(projectName), uniq = uniquePaths(), out = [], wide = String(items.length).length > 2 ? 3 : 2;
  const targets = opt.layout === 'flat' || !devs.length ? [null] : devs;
  for (const dev of targets) {
    const base = dev ? `${root}/${dev.name} ${dev.nick}` : root;
    const from = Math.max(opt.startSlot || 1, dev ? dev.slots.from : 1);
    items.forEach((it, i) => {
      const slot = opt.naming === 'slot' ? from + i : null, last = dev ? dev.slots.to : 999;
      const lead = opt.naming === 'number' ? pad(i + 1, wide) + ' ' : slot && slot <= last ? pad(slot, 3) + ' ' : '';
      const folder = it.collection || (opt.folders && dev ? dev.folders[it.kind] || dev.folders.other : opt.folders ? it.kind : '');
      out.push({ item: it, dev, slot: slot && slot <= last ? slot : null, path: uniq(`${base}/${folder ? cleanName(folder) + '/' : ''}${lead}${cleanName(it.name)}.wav`) });
    });
  }
  return { root, files: out };
}

const settings = o => [o.silence && o.silence !== 'off' ? `silence removed (${o.silence === 'all' ? 'everywhere' : 'both ends'}, below ${o.silenceDb} dB)` : '', o.maxLen ? `cut to ${o.maxLen} s at most (your setting)` : '', o.gainDb ? `${o.gainDb > 0 ? '+' : ''}${o.gainDb} dB` : '', o.normalize ? `normalized to ${o.normDb} dB` : '', o.limit ? `limited at ${o.ceilDb} dB` : '', o.bits === 12 ? '12-bit simulation' : ''].filter(Boolean).join(', ');

/** done: [{ path, dev, slot, item, result: { rate, channels, bits, seconds, bytes, peakDb } }] */
export function manifest(project, done, devs, custom, version, dbRevision, failed = []) {
  return {
    format: 'nola-drift-ko-sample-forge-export', version: 1, app: version, made: new Date().toISOString(), project: project.name,
    note: `Plain WAV files plus this list. Not a device backup and not installable by itself: load the WAVs with the official EP Sample Tool, ${TOOL_URL}`,
    deviceFacts: dbRevision,
    devices: devs.map(d => { const list = done.filter(f => !f.dev || f.dev.id === d.id).map(f => f.result), m = memory(list, d, custom); return { id: d.id, name: `${d.name} ${d.nick}`, samples: m.count, estimatedBytes: m.used, budgetBytes: m.total, fits: !m.over }; }),
    files: done.map(f => ({ path: f.path.split('/').slice(1).join('/'), device: f.dev ? f.dev.id : null, slot: f.slot, sample: f.item.name, slice: f.item.slice || null, type: f.item.kind, collection: f.item.collection || null, sampleRate: f.result.rate, bitDepth: f.item.bits, storedBits: f.result.bits, channels: f.result.channels, seconds: +f.result.seconds.toFixed(4), bytes: f.result.bytes, peakDb: Number.isFinite(f.result.peakDb) ? +f.result.peakDb.toFixed(2) : null, processing: settings(f.item.out) || 'none' })),
    failed
  };
}

export function report(project, done, devs, custom, version, failed = []) {
  const L = [], line = '-'.repeat(64);
  L.push('NOLA DRIFT · K.O. SAMPLE FORGE', `Project: ${project.name}`, `Made: ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC with version ${version}`, line, '');
  for (const d of devs) {
    const f = done.filter(x => !x.dev || x.dev.id === d.id), m = memory(f.map(x => x.result), d, custom);
    L.push(`${d.name} ${d.nick}`, `  ${m.count} samples, about ${size(m.used)} of ${size(m.total)} (${m.percent.toFixed(1)}%), ${m.over ? 'DOES NOT FIT' : size(m.left) + ' left'}`);
    if (m.slotsOver) L.push(`  ${m.slotsOver} more samples than its ${m.slots} slots`);
    L.push(`  ${d.memory.note}`);
    const notes = []; for (const x of f) for (const c of check({ ...x.result, bits: x.item.bits, format: 'wav' }, d)) if (c.level === 'warn' || c.level === 'bad') notes.push(`  ! ${x.item.name}: ${c.text}`);
    L.push(...(notes.length ? notes : ['  No format or length problems found.']), '');
  }
  L.push(line, 'FILES', '');
  for (const x of done) L.push(x.path.split('/').slice(1).join('/'), `    ${hz(x.result.rate)}, ${x.item.bits}-bit${x.item.bits === 12 ? ' (in a 16-bit file)' : ''}, ${x.result.channels > 1 ? 'stereo' : 'mono'}, ${secs(x.result.seconds)}, ${size(x.result.bytes)}${x.slot ? `, planned slot ${x.slot}` : ''}${settings(x.item.out) ? '\n    ' + settings(x.item.out) : ''}`);
  if (failed.length) L.push('', 'NOT EXPORTED', ...failed.map(f => `  ${f.name}: ${f.why}`));
  L.push('', line, 'LOADING THEM ONTO YOUR SAMPLER', '', '1. Connect the sampler to a computer with USB-C and turn it on.', `2. Open the official EP Sample Tool in Chrome: ${TOOL_URL}`, '3. Make a backup there first.', '4. Drag the WAV files into the library. Slot numbers in the file names are a plan: put each sound where you want it.', '', 'This folder holds ordinary WAV files. It is not a device backup, and the memory figures are estimates.', 'Unofficial fan project. Not made, endorsed or supported by teenage engineering.', '');
  return L.join('\r\n');
}
export { deviceBytes, wavBytes };
