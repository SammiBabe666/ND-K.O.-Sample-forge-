/* ZIP reading and writing without a library. Files are stored, not squeezed: WAVs barely shrink, and
 * this way hundreds of samples never need to be in memory at the same time. */
const T = (() => { const t = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ c >>> 1 : c >>> 1; t[i] = c >>> 0; } return t; })();
export function crc32(u, c = 0) { c = ~c >>> 0; for (let i = 0; i < u.length; i++) c = T[(c ^ u[i]) & 255] ^ c >>> 8; return ~c >>> 0; }
const enc = new TextEncoder(), dec = new TextDecoder(), LIMIT = 0xFFFFFFFF;
const dos = d => [(d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1) & 0xffff, ((Math.max(1980, d.getFullYear()) - 1980) << 9 | d.getMonth() + 1 << 5 | d.getDate()) & 0xffff];

export class ZipWriter {
  constructor(date = new Date()) { this.parts = []; this.dir = []; this.size = 0; this.when = dos(date); this.names = new Set(); }
  /** data: Uint8Array, ArrayBuffer, string or Blob. */
  async add(name, data) {
    if (/^\/|\\|(^|\/)\.\.(\/|$)|[\u0000-\u001f]/.test(name) || !name) throw new Error('Unsafe name in ZIP: ' + name);
    if (this.names.has(name)) throw new Error('Two files with the same name in the ZIP: ' + name);
    if (this.dir.length >= 65000) throw new Error('Too many files for one ZIP.');
    this.names.add(name);
    let crc = 0, size;
    if (typeof Blob !== 'undefined' && data instanceof Blob) { size = data.size; for (let o = 0; o < size; o += 4 << 20) crc = crc32(new Uint8Array(await data.slice(o, o + (4 << 20)).arrayBuffer()), crc); }
    else { if (typeof data === 'string') data = enc.encode(data); else if (data instanceof ArrayBuffer) data = new Uint8Array(data); size = data.length; crc = crc32(data); }
    const n = enc.encode(name), h = new Uint8Array(30 + n.length), d = new DataView(h.buffer), at = this.size;
    if (at + size + h.length > LIMIT - (1 << 20)) throw new Error('This would be larger than 4 GB. Export in smaller groups.');
    d.setUint32(0, 0x04034b50, true); d.setUint16(4, 20, true); d.setUint16(6, 0x800, true); d.setUint16(10, this.when[0], true); d.setUint16(12, this.when[1], true);
    d.setUint32(14, crc, true); d.setUint32(18, size, true); d.setUint32(22, size, true); d.setUint16(26, n.length, true); h.set(n, 30);
    this.parts.push(h, data); this.size += h.length + size; this.dir.push({ n, crc, size, at });
  }
  finish() {
    const start = this.size, out = [...this.parts];
    for (const f of this.dir) {
      const h = new Uint8Array(46 + f.n.length), d = new DataView(h.buffer);
      d.setUint32(0, 0x02014b50, true); d.setUint16(4, 20, true); d.setUint16(6, 20, true); d.setUint16(8, 0x800, true); d.setUint16(12, this.when[0], true); d.setUint16(14, this.when[1], true);
      d.setUint32(16, f.crc, true); d.setUint32(20, f.size, true); d.setUint32(24, f.size, true); d.setUint16(28, f.n.length, true); d.setUint32(42, f.at, true); h.set(f.n, 46); out.push(h); this.size += h.length;
    }
    const e = new Uint8Array(22), d = new DataView(e.buffer); d.setUint32(0, 0x06054b50, true); d.setUint16(8, this.dir.length, true); d.setUint16(10, this.dir.length, true); d.setUint32(12, this.size - start, true); d.setUint32(16, start, true);
    out.push(e); return new Blob(out, { type: 'application/zip' });
  }
}

/** Reads a ZIP from a Blob without loading it all. → Map name → { size, blob(), text() }, every file checked on the way out. */
export async function readZip(blob) {
  const tail = new DataView(await blob.slice(Math.max(0, blob.size - 66000)).arrayBuffer()); let e = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('This isn\'t a ZIP file, or the end of it is missing.');
  const count = tail.getUint16(e + 10, true), len = tail.getUint32(e + 12, true), at = tail.getUint32(e + 16, true), out = new Map();
  const u = new Uint8Array(await blob.slice(at, at + len).arrayBuffer()), d = new DataView(u.buffer); let o = 0;
  for (let i = 0; i < count; i++) {
    if (o + 46 > u.length || d.getUint32(o, true) !== 0x02014b50) throw new Error('The ZIP\'s list of files is damaged.');
    const method = d.getUint16(o + 10, true), crc = d.getUint32(o + 16, true), packed = d.getUint32(o + 20, true), size = d.getUint32(o + 24, true), nl = d.getUint16(o + 28, true), off = d.getUint32(o + 42, true), name = dec.decode(u.subarray(o + 46, o + 46 + nl));
    o += 46 + nl + d.getUint16(o + 30, true) + d.getUint16(o + 32, true);
    if (name.endsWith('/')) continue;
    const get = async () => {
      const h = new DataView(await blob.slice(off, off + 30).arrayBuffer()), s = off + 30 + h.getUint16(26, true) + h.getUint16(28, true); let b = blob.slice(s, s + packed);
      if (method === 8) b = await new Response(b.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob(); else if (method) throw new Error('Can\'t read ' + name);
      let c = 0; for (let p = 0; p < b.size; p += 4 << 20) c = crc32(new Uint8Array(await b.slice(p, p + (4 << 20)).arrayBuffer()), c);
      if (c !== crc || b.size !== size) throw new Error(name + ' is damaged.');
      return b;
    };
    out.set(name, { size, blob: get, text: async () => (await get()).text() });
  }
  return out;
}
