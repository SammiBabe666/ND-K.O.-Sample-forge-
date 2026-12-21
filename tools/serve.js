// A tiny local web server. Usage: node tools/serve.js [folder] [port]
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const T = { html: 'text/html; charset=utf-8', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', svg: 'image/svg+xml', png: 'image/png', wasm: 'application/wasm', webp: 'image/webp', xml: 'application/xml' };
export function serve(root, port = 0) {
  root = path.resolve(root);
  const s = http.createServer((q, r) => { const p = path.join(root, decodeURIComponent(q.url.split(/[?#]/)[0]).replace(/\/$/, '/index.html')); if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); return r.end('not found'); } r.writeHead(200, { 'content-type': T[path.extname(p).slice(1)] || 'application/octet-stream', 'cache-control': 'no-store' }); fs.createReadStream(p).pipe(r); });
  return new Promise(res => s.listen(port, () => res({ port: s.address().port, close: () => s.close() })));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) serve(process.argv[2] || 'app', +process.argv[3] || 8133).then(s => console.log(`K.O. Sample Forge is at http://localhost:${s.port}/   (press ctrl+c to stop)`));
