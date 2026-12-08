// Gestion des images : photo de partage (og:image) en secours, proxy avec cache disque et liste blanche.
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { db } from './db.js';
import { upgradeImage } from './feeds.js';
import { fetchWithTimeout, pool, sha1 } from './util.js';

const dir = path.join(config.dataDir, 'images');
fs.mkdirSync(dir, { recursive: true });

/** Pour les sujets sans visuel dans le flux : photo officielle de partage de l'article source. */
export async function fillMissingImages(stories, limit = 40) {
  const todo = stories.filter((s) => !s.image).slice(0, limit);
  await pool(todo, 5, async (s) => {
    for (const src of s.sources.slice(0, 3)) {
      try {
        const res = await fetchWithTimeout(src.url, { timeout: 7000, headers: { accept: 'text/html' } });
        if (!res.ok || !String(res.headers.get('content-type')).includes('html')) continue;
        const html = (await res.text()).slice(0, 250000);
        const m = /<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)(?::src)?["'][^>]+content=["']([^"']+)["']/i.exec(html)
          || /<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:og:image|twitter:image)["']/i.exec(html);
        const url = upgradeImage(m?.[1] ? new URL(m[1], src.url).href : null);
        if (url) { s.image = url; s.imageSource = src.name; return; }
      } catch { /* source suivante */ }
    }
  });
}

let allowed = null;
let allowedAt = 0;
function allowedHosts() {
  if (!allowed || Date.now() - allowedAt > 60e3) {
    allowed = new Set(db.prepare('SELECT DISTINCT image FROM stories WHERE image IS NOT NULL').all()
      .map((r) => { try { return new URL(r.image).host; } catch { return null; } }).filter(Boolean));
    allowedAt = Date.now();
  }
  return allowed;
}

const MAX_BYTES = 8 * 1024 * 1024;

/** Proxy d'images : évite le hotlinking, met en cache, n'accepte que les hôtes des images d'articles. */
export async function imageProxy(req, res) {
  const u = String(req.query.u || '');
  let url;
  try { url = new URL(u); } catch { return res.status(400).end(); }
  if (!/^https?:$/.test(url.protocol) || !allowedHosts().has(url.host)) return res.status(403).end();
  const key = sha1(url.href);
  const file = path.join(dir, key);
  const meta = `${file}.type`;
  res.set('Cache-Control', 'public, max-age=604800, immutable');
  if (fs.existsSync(file) && fs.existsSync(meta)) {
    res.type(fs.readFileSync(meta, 'utf8'));
    return fs.createReadStream(file).pipe(res);
  }
  try {
    const r = await fetchWithTimeout(url.href, { timeout: 12000, headers: { accept: 'image/avif,image/webp,image/*' } });
    const type = String(r.headers.get('content-type') || '');
    if (!r.ok || !type.startsWith('image/')) return res.status(502).end();
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > MAX_BYTES) return res.status(413).end();
    fs.writeFileSync(file, buf);
    fs.writeFileSync(meta, type);
    res.type(type).send(buf);
  } catch {
    res.status(504).end();
  }
}

/** Nettoyage : supprime les images en cache de plus de N jours. */
export function pruneImageCache(days = 45) {
  const limit = Date.now() - days * 86400e3;
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f);
    try { if (fs.statSync(p).mtimeMs < limit) fs.unlinkSync(p); } catch { /* ignoré */ }
  }
}
