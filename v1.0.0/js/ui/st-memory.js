import { html, raw, seg } from './dom.js';
import { S, items, devs } from './state.js';
import { memory, size, secs, pcmBytes, wavBytes, deviceBytes, budget, hz, RATES } from '../core/compat.js';

export const K = { rate: 46875, bits: 16, channels: 1, seconds: 5 };
export function memoryStation() {
  const l = items(), all = S.db.devices, i = { ...K };
  return html`<h2>memory</h2><p class="lead">${l.length} sounds, as they're set to export now. this updates as you change anything.</p>
  <div class="devs">${all.map(d => { const m = memory(l, d, S.p.budgets), on = S.p.devices.includes(d.id); return html`<section class="panel" style="--c:${d.color};${on ? '' : 'opacity:.72'}"><div class="row sp"><h3 style="color:${d.color}">${d.name} ${d.nick}</h3><span class="mono">${m.percent.toFixed(1)}%</span></div><div class="big">${size(m.used)}</div><div class="small">of ${size(m.total)}</div><div class="meter big ${m.over ? 'over' : ''}"><i style="width:${Math.min(100, m.percent)}%"></i></div>
    ${m.used > m.total ? html`<div class="msg bad">${size(-m.left)} too much. lower some rates, go mono, or take sounds out.</div>` : ''}${m.slotsOver ? html`<div class="msg bad">${m.slotsOver} more sounds than its ${m.slots} slots.</div>` : ''}
    <div class="facts mt"><div><b>${size(m.left)}</b>left</div><div><b>${m.count} / ${m.slots}</b>samples</div><div><b>${m.count ? size(m.average) : '–'}</b>average</div><div><b>${m.more == null ? '–' : '~' + m.more}</b>more like these</div></div>
    <div class="f mt"><label class="l" for="bud-${d.id}">free memory</label><div class="row"><select id="bud-${d.id}" data-budget="${d.id}">${d.memory.options.map(o => html`<option value="${o.mb}" ${budget(d, S.p.budgets) === o.mb * 1048576 ? raw('selected') : ''}>${o.label}</option>`)}${d.memory.options.some(o => budget(d, S.p.budgets) === o.mb * 1048576) ? '' : html`<option value="${S.p.budgets[d.id]}" selected>${S.p.budgets[d.id]} MB (yours)</option>`}<option value="custom">another amount…</option></select></div></div></section>`; })}</div>
  <div class="cols mt" style="margin-top:22px"><section class="panel"><h2>what would it take?</h2><p class="small">try numbers before you record or convert anything.</p>
    <div class="f"><label class="l" for="k-rate">sample rate</label><div class="row"><select id="k-rate" data-k="rate">${RATES.map(r => html`<option value="${r}" ${K.rate === r ? raw('selected') : ''}>${hz(r)}</option>`)}</select></div></div>
    <div class="f"><span class="l">bit depth</span>${seg('bits', K.bits, [[8, '8'], [12, '12 lo-fi'], [16, '16'], [24, '24']], 'data-k')}</div><div class="f"><span class="l">channels</span>${seg('channels', K.channels, [[1, 'mono'], [2, 'stereo']], 'data-k')}</div>
    <div class="f"><label class="l" for="k-sec">length</label><div class="row"><input type="number" id="k-sec" data-k="seconds" min="0.01" step="0.1" value="${K.seconds}"><span class="unit">seconds</span></div></div></section>
  <section class="panel"><h3>that's</h3><div class="big">${size(wavBytes(i))}</div><p class="small mono">${i.rate.toLocaleString('en-US')} × ${i.bits === 12 ? 16 : i.bits} × ${i.channels} × ${i.seconds} ÷ 8 = ${pcmBytes(i).toLocaleString('en-US')} bytes, plus a ${wavBytes(i) - pcmBytes(i)}-byte header</p>
    ${all.map(d => html`<div class="f"><span class="l" style="color:${d.color}">${d.name}</span><span>${size(deviceBytes(i, d))} each, so about <b>${Math.min(d.slots.max, Math.floor(budget(d, S.p.budgets) / Math.max(1, deviceBytes(i, d)))).toLocaleString('en-US')}</b> of them fit</span></div>`)}<p class="small mt">the samplers keep sound at 16-bit and up to 46,875 Hz. so 8-bit and 24-bit files take the same room there as 16-bit. these are estimates: what the EP Sample Tool shows is the final word.</p></section></div>`;
}
