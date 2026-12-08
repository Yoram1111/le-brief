// Version partageable sans serveur : fige l'édition du jour (articles, météo, images) dans le dossier partage/.
// Le serveur doit tourner (npm start). Usage : npm run partage
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const pub = path.join(root, 'public');
const out = path.join(root, 'partage');
const base = process.env.SNAP_BASE || `http://localhost:${process.env.PORT || 3000}`;

const get = async (p) => {
  const r = await fetch(base + p);
  if (!r.ok) throw new Error(`${p} : ${r.status}`);
  return r.json();
};

async function pool(items, n, fn) {
  const queue = [...items];
  await Promise.all(Array.from({ length: n }, async () => { while (queue.length) await fn(queue.shift()); }));
}

const [meta, edition, weather, status, editions] = await Promise.all([
  get('/api/meta'), get('/api/edition'), get('/api/weather'), get('/api/status'), get('/api/editions').then((r) => r.editions),
]).catch((e) => { console.error(`Serveur injoignable sur ${base} (lancez npm start) : ${e.message}`); process.exit(1); });

fs.mkdirSync(path.join(out, 'img'), { recursive: true });
fs.mkdirSync(path.join(out, 'css'), { recursive: true });
fs.mkdirSync(path.join(out, 'js'), { recursive: true });
fs.mkdirSync(path.join(out, 'icons'), { recursive: true });

// Images : récupérées par le proxy du serveur, converties en JPEG 1280 px maximum.
const urls = [...new Set(Object.values(edition.stories).map((s) => s.image).filter(Boolean))];
const images = {};
const tmp = fs.mkdtempSync(path.join(root, 'data', 'snap-'));
await pool(urls, 6, async (u) => {
  const name = `img/${crypto.createHash('sha1').update(u).digest('hex').slice(0, 16)}.jpg`;
  const dest = path.join(out, name);
  if (fs.existsSync(dest)) { images[u] = name; return; }
  try {
    const r = await fetch(`${base}/img?u=${encodeURIComponent(u)}`);
    if (!r.ok) return;
    const src = path.join(tmp, path.basename(name, '.jpg'));
    fs.writeFileSync(src, Buffer.from(await r.arrayBuffer()));
    execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '72', '-Z', '1280', src, '--out', dest], { stdio: 'ignore' });
    fs.unlinkSync(src);
    images[u] = name;
  } catch { /* image ignorée : la carte affiche un visuel neutre */ }
});
fs.rmdirSync(tmp, { recursive: false });

fs.writeFileSync(path.join(out, 'data.json'), JSON.stringify({ snapshotAt: new Date().toISOString(), meta, edition, weather, status, editions, images }));

// Page : adresses relatives, mode « version partagée ».
let html = fs.readFileSync(path.join(pub, 'index.html'), 'utf8')
  .replace('<html lang="fr" data-theme="dark">', '<html lang="fr" data-theme="dark" data-snapshot>')
  .replace(', viewport-fit=cover', '')
  .replace(/\s*<link rel="manifest"[^>]*>/, '')
  .replace(/(href|src)="\/(css|js|icons)\//g, '$1="$2/')
  .replace('</title>', `</title>\n  <meta name="claude:search" content="Journal numérique d'actualité en français, édition du jour figée : la une, le Briefing de 7h, les rubriques politique, international, IA, économie, sciences, France et culture, et la météo. Interface sombre et animée, avec recherche, favoris et mode lecture. Chaque article cite et relie ses sources.">`);
fs.writeFileSync(path.join(out, 'index.html'), html);
fs.copyFileSync(path.join(pub, 'css/app.css'), path.join(out, 'css/app.css'));
fs.copyFileSync(path.join(pub, 'js/theme.js'), path.join(out, 'js/theme.js'));
fs.copyFileSync(path.join(pub, 'js/map.js'), path.join(out, 'js/map.js'));
fs.writeFileSync(path.join(out, 'js/app.js'), fs.readFileSync(path.join(pub, 'js/app.js'), 'utf8').replace(/'\.\/map\.js\?v=\d+'/, "'./map.js'"));
fs.copyFileSync(path.join(pub, 'icons/icon.svg'), path.join(out, 'icons/icon.svg'));

console.log(`Version partagée : ${out}`);
console.log(`Édition n°${edition.edition.number} du ${edition.edition.date} · ${Object.keys(edition.stories).length} articles · ${Object.keys(images).length}/${urls.length} images`);
