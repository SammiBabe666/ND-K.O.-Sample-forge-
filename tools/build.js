/* Makes dist/: the exact files that go live. Node only, nothing to install.
 *   node tools/build.js
 * It stops with a clear message if anything is missing. Code goes in a folder named after the version, so
 * a visitor never gets half of an old version and half of a new one. */
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { execSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const R = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), A = path.join(R, 'app'), D = path.join(R, 'dist'), fail = m => { console.error('\nBUILD STOPPED: ' + m + '\n'); process.exit(1); };
const sha = f => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex'), walk = (d, o = []) => { for (const f of fs.readdirSync(d).sort()) { const p = path.join(d, f); fs.statSync(p).isDirectory() ? walk(p, o) : o.push(p); } return o; };
const version = JSON.parse(fs.readFileSync(path.join(R, 'package.json'))).version; if (!/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(version)) fail(`"${version}" in package.json isn't a version number like 1.2.0`);
if (!fs.readFileSync(path.join(R, 'CHANGELOG.md'), 'utf8').includes(`## ${version}`)) fail(`CHANGELOG.md has no "## ${version}" section. Write what changed first.`);
let commit = 'unknown'; try { commit = execSync('git rev-parse --short HEAD', { cwd: R, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch (_) { /* not a git checkout */ }

for (const f of ['data/devices.json', 'data/presets.json']) try { JSON.parse(fs.readFileSync(path.join(A, f))); } catch (e) { fail(`app/${f} has a typing mistake: ${e.message}`); }
for (const f of walk(path.join(A, 'js')).filter(f => f.endsWith('.js'))) for (const m of fs.readFileSync(f, 'utf8').matchAll(/(?:from\s+|import\s+|import\(|new URL\()'(\.{1,2}\/[^']+)'/g)) if (!m[1].includes('data/version.json') && m[1] !== './' && !fs.existsSync(path.resolve(path.dirname(f), m[1]))) fail(`${path.relative(R, f)} asks for ${m[1]}, which doesn't exist`);
for (const [f, x] of Object.entries(JSON.parse(fs.readFileSync(path.join(A, 'models/models.json'))))) { const p = path.join(A, 'models', f); if (!fs.existsSync(p) || sha(p) !== x.sha256) fail(`app/models/${f} is missing or changed. Restore it from git, or rebuild it with tools/convert-spleeter.py`); }

fs.rmSync(D, { recursive: true, force: true }); fs.mkdirSync(D); const V = `v${version}`;
for (const d of ['js', 'css', 'data']) fs.cpSync(path.join(A, d), path.join(D, V, d), { recursive: true }); for (const d of ['icons', 'models', 'vendor']) fs.cpSync(path.join(A, d), path.join(D, d), { recursive: true });
fs.writeFileSync(path.join(D, V, 'data/version.json'), JSON.stringify({ version, commit }) + '\n');
let html = fs.readFileSync(path.join(A, 'index.html'), 'utf8'); const n = html.length; html = html.replace(/(["'])(css\/forge\.css|js\/ui\/app\.js|js\/consent\.js)\1/g, `$1${V}/$2$1`); if (html.length !== n + 3 * (V.length + 1)) fail('index.html no longer points at css/forge.css, js/ui/app.js and js/consent.js'); fs.writeFileSync(path.join(D, 'index.html'), html);
fs.copyFileSync(path.join(R, 'THIRD-PARTY.md'), path.join(D, 'THIRD-PARTY.txt'));
const files = {}; for (const f of walk(D)) files[path.relative(D, f).split(path.sep).join('/')] = sha(f);
fs.writeFileSync(path.join(D, 'build.json'), JSON.stringify({ app: 'ko-sample-forge', version, commit, files }, null, 1) + '\n');
console.log(`built version ${version} (${commit}): ${Object.keys(files).length} files, ${(walk(D).reduce((s, f) => s + fs.statSync(f).size, 0) / 1e6).toFixed(0)} MB, in dist/`);
