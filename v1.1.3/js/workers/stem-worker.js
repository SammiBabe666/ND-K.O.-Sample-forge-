/* Runs the stem separation network on this device: on the graphics chip (WebGPU) when the browser
 * allows it, otherwise on the processor. Audio never leaves this worker except back to the page. */
import { separate } from '../core/separate.js';

const say = (type, o = {}, move = []) => self.postMessage({ type, ...o }, move);
const CACHE = 'nd-ko-forge-models-1';

/** Downloads once, checks it arrived whole, then keeps it for next time. */
async function model(root, name, facts, onBytes) {
  const url = new URL(`models/${name}?v=${facts.sha256.slice(0, 10)}`, root).href; let store = null, res = null;
  try { store = await caches.open(CACHE); res = await store.match(url); } catch (_) { /* private windows may refuse: just download */ }
  let buf;
  if (res) { buf = await res.arrayBuffer(); onBytes(facts.bytes); }
  if (!buf || buf.byteLength !== facts.bytes) {
    res = await fetch(url); if (!res.ok) throw new Error(`The separation model couldn't be downloaded (${res.status}). Check your connection and try again.`);
    const r = res.body.getReader(), u = new Uint8Array(facts.bytes); let at = 0;
    for (;;) { const { done, value } = await r.read(); if (done) break; if (at + value.length > u.length) throw new Error('The model download came back wrong. Try again.'); u.set(value, at); at += value.length; onBytes(value.length); }
    if (at !== facts.bytes) throw new Error('The model download was interrupted. Try again.');
    buf = u.buffer; try { if (store) await store.put(url, new Response(buf.slice(0))); } catch (_) { /* no room to keep it */ }
  }
  return new Uint8Array(buf);
}

self.onmessage = async ({ data: m }) => {
  try {
    const facts = await (await fetch(new URL('models/models.json', m.root))).json(), need = m.stems.map(s => m.set + '-' + s + '.onnx'), total = need.reduce((s, f) => s + facts[f].bytes, 0); let got = 0;
    let gpu = false; if (!m.forceCpu && navigator.gpu) try { const ad = await navigator.gpu.requestAdapter(); gpu = !!ad && !ad.isFallbackAdapter && !ad.info?.isFallbackAdapter && ad.info?.architecture !== 'swiftshader'; /* a pretend graphics chip is slower than the processor */ } catch (_) { gpu = false; }
    const open = async useGpu => {
      const ort = await import(new URL(`vendor/onnxruntime/ort.${useGpu ? 'webgpu' : 'wasm'}.min.mjs`, m.root).href);
      ort.env.wasm.wasmPaths = new URL('vendor/onnxruntime/', m.root).href; ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1; ort.env.logLevel = 'error';
      const ses = {};
      for (let i = 0; i < need.length; i++) { const u = await model(m.root, need[i], facts[need[i]], n => { got += n; say('download', { done: Math.min(got, total), total }); }); ses[m.stems[i]] = await ort.InferenceSession.create(u, { executionProviders: [useGpu ? 'webgpu' : 'wasm'], graphOptimizationLevel: 'all' }); }
      return { ort, ses };
    };
    let run; try { run = await open(gpu); } catch (e) { if (!gpu) throw e; gpu = false; got = 0; say('note', { text: 'The graphics chip couldn\'t run it, so this is using the processor. It takes longer.' }); run = await open(false); }
    say('start', { gpu });
    const infer = async (stem, mag) => {
      const go = async () => { const t = new run.ort.Tensor('float32', mag.slice(), [1, 2, 512, 1024]), r = await run.ses[stem].run({ mag: t }), d = new Float32Array(await r.est.getData()); r.est.dispose?.(); t.dispose?.(); return d; };
      try { const d = await go(); if (gpu && !Number.isFinite(d[0] + d[d.length >> 1])) throw new Error('bad numbers'); return d; }
      catch (e) { if (!gpu) throw e; gpu = false; got = 0; say('note', { text: 'The graphics chip stopped part-way, so this carried on with the processor. It takes longer.' }); run = await open(false); return go(); }
    };
    const out = await separate({ rate: 44100, ch: m.ch }, { stems: m.stems, groups: m.groups, overlap: m.overlap, infer, progress: (p, b, n) => say('progress', { p, b, n }) });
    say('done', { out, gpu }, Object.values(out).flatMap(c => c.map(x => x.buffer)));
  } catch (e) { say('error', { text: /memory|allocat|RangeError/i.test(e.message + e.name) ? 'This device ran out of memory. Trim to a shorter part and try again.' : e.message }); }
};
