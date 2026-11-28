// Baut aus src/ (Klartext, nicht in Git) die verschlüsselte Website in docs/.
// Aufruf: node tools/build.mjs
import { webcrypto as crypto } from 'node:crypto';
import { readFileSync, writeFileSync, readdirSync, mkdirSync, rmSync, existsSync, copyFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { join, extname } from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const src = join(root, 'src');
const out = join(root, 'docs');
const tpl = join(root, 'tools', 'lock');

// Dateien ohne persönliche Inhalte bleiben unverschlüsselt.
const PUBLIC = ['style.css', 'animate.js'];
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.jpeg': 'image/jpeg', '.jpg': 'image/jpeg',
  '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif', '.mp4': 'video/mp4'
};
const ITERATIONS = 600000;

function askPassword() {
  if (process.env.SITE_PASSWORD) return Promise.resolve(process.env.SITE_PASSWORD);
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  return new Promise(res => rl.question('Passwort: ', a => { rl.close(); res(a); }));
}

function walk(dir, prefix = '') {
  return readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    if (e.name.startsWith('.')) return [];
    const rel = prefix + e.name;
    return e.isDirectory() ? walk(join(dir, e.name), rel + '/') : [rel];
  });
}

if (!existsSync(join(src, 'index.html'))) throw new Error('src/index.html fehlt – Abbruch.');
const password = await askPassword();
if (!password) throw new Error('Kein Passwort angegeben.');

// Salt wiederverwenden, damit bereits entsperrte Geräte entsperrt bleiben.
const configPath = join(out, 'lock-config.json');
const salt = existsSync(configPath)
  ? Buffer.from(JSON.parse(readFileSync(configPath)).salt, 'base64')
  : Buffer.from(crypto.getRandomValues(new Uint8Array(16)));

const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
const key = await crypto.subtle.deriveKey(
  { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS },
  material, { name: 'AES-GCM', length: 256 }, false, ['encrypt']
);

async function encrypt(data) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const body = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data);
  return Buffer.concat([iv, Buffer.from(body)]);
}

mkdirSync(out, { recursive: true });
rmSync(join(out, 'enc'), { recursive: true, force: true });
rmSync(join(out, 'photos'), { recursive: true, force: true });
mkdirSync(join(out, 'enc'));

const manifest = {};
const pages = [];
for (const rel of walk(src)) {
  if (PUBLIC.includes(rel)) { copyFileSync(join(src, rel), join(out, rel)); continue; }
  const type = TYPES[extname(rel).toLowerCase()];
  if (!type) throw new Error('Unbekannter Dateityp: ' + rel);
  const name = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('hex') + '.bin';
  writeFileSync(join(out, 'enc', name), await encrypt(readFileSync(join(src, rel))));
  manifest[rel] = { file: 'enc/' + name, type };
  if (rel.endsWith('.html')) pages.push(rel);
}
writeFileSync(join(out, 'enc', 'manifest.bin'), await encrypt(Buffer.from(JSON.stringify(manifest))));
writeFileSync(configPath, JSON.stringify({ salt: salt.toString('base64'), iterations: ITERATIONS }));

for (const page of pages) copyFileSync(join(tpl, 'lock.html'), join(out, page));
copyFileSync(join(tpl, 'lock.js'), join(out, 'lock.js'));
copyFileSync(join(tpl, 'sw.js'), join(out, 'sw.js'));
writeFileSync(join(out, '.nojekyll'), '');
console.log(`Fertig: ${Object.keys(manifest).length} Dateien verschlüsselt nach docs/.`);
