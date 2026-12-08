// Serveur HTTP : API JSON, proxy d'images, fichiers statiques et application monopage.
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import compression from 'compression';
import helmet from 'helmet';
import { CATEGORIES, CATEGORY_SLUGS, FEEDS, config } from './config.js';
import { db, getEdition, getStories, getStory, hydrateStory, listEditions, searchStories } from './db.js';
import { events, generateEdition, state } from './edition.js';
import { imageProxy } from './images.js';
import { confirm, mailEnabled, recentAlerts, removePushSubscription, savePushSubscription, subscribe, unsubscribe, vapidPublicKey } from './notify.js';
import { startScheduler } from './scheduler.js';
import { getLocalWeather, getWeather } from './weather.js';
import { log, parisHour } from './util.js';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 'loopback');
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", 'https://fonts.googleapis.com'],
      styleSrcAttr: ["'unsafe-inline'"],
      fontSrc: ["'self'", 'https://fonts.gstatic.com'],
      imgSrc: ["'self'", 'data:'],
      connectSrc: ["'self'"],
      workerSrc: ["'self'"],
      upgradeInsecureRequests: null,
    },
  },
  crossOriginEmbedderPolicy: false,
}));
app.use(compression());
app.use(express.json({ limit: '20kb' }));

// --- Cache mémoire des réponses API, vidé à chaque nouvelle édition ----------
const cache = new Map();
events.on('published', () => cache.clear());
function cached(key, ttlMs, fn) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value;
  const value = fn();
  cache.set(key, { at: Date.now(), value });
  if (cache.size > 400) cache.delete(cache.keys().next().value);
  return value;
}

// --- Limiteur simple par adresse IP ------------------------------------------
const hits = new Map();
function limit(max, windowMs) {
  return (req, res, next) => {
    const key = `${req.ip}:${req.path}`;
    const now = Date.now();
    const arr = (hits.get(key) || []).filter((t) => now - t < windowMs);
    if (arr.length >= max) return res.status(429).json({ error: 'Trop de requêtes, réessayez dans un instant.' });
    arr.push(now);
    hits.set(key, arr);
    next();
  };
}
setInterval(() => hits.clear(), 3600e3).unref();

const isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));

function nextRun() {
  const now = new Date();
  const fmt = new Intl.DateTimeFormat('fr-FR', { timeZone: config.timezone, weekday: 'long', day: 'numeric', month: 'long' });
  const tomorrow = new Date(now.getTime() + 86400e3);
  return parisHour(now) < 7 ? `aujourd'hui à 7h00` : `${fmt.format(tomorrow)} à 7h00`;
}

function editionPayload(date) {
  const edition = getEdition(isDate(date) ? date : undefined);
  if (!edition) return null;
  const stories = getStories(edition.date);
  const prev = db.prepare('SELECT date FROM editions WHERE date < ? ORDER BY date DESC LIMIT 1').get(edition.date)?.date || null;
  const next = db.prepare('SELECT date FROM editions WHERE date > ? ORDER BY date ASC LIMIT 1').get(edition.date)?.date || null;
  return { edition, stories: Object.fromEntries(stories.map((s) => [s.id, s])), prev, next };
}

const api = express.Router();
api.use((req, res, next) => { res.set('Cache-Control', 'no-cache'); next(); });

api.get('/meta', (req, res) => {
  res.json({ categories: CATEGORIES, sources: [...new Set(FEEDS.map((f) => f.source))], mail: mailEnabled(), ai: config.ai.enabled });
});

api.get('/edition', (req, res) => {
  const data = cached(`ed:${req.query.date || 'latest'}`, 60e3, () => editionPayload(req.query.date));
  if (!data) return res.status(404).json({ error: 'Aucune édition disponible pour le moment.', running: state.running, step: state.step });
  res.json({ ...data, alerts: recentAlerts() });
});

api.get('/section/:slug', (req, res) => {
  const slug = req.params.slug;
  if (!CATEGORY_SLUGS.includes(slug)) return res.status(404).json({ error: 'Rubrique inconnue' });
  const data = cached(`sec:${slug}`, 60e3, () => {
    const latest = getEdition();
    if (!latest) return null;
    const today = db.prepare('SELECT * FROM stories WHERE edition_date = ? AND category = ? ORDER BY rank').all(latest.date, slug).map(hydrateStory);
    const earlier = db.prepare(`SELECT * FROM stories WHERE edition_date < ? AND category = ? AND edition_date >= date(?, '-6 day')
      ORDER BY edition_date DESC, rank LIMIT 24`).all(latest.date, slug, latest.date).map(hydrateStory);
    return { category: CATEGORIES.find((c) => c.slug === slug), edition: { date: latest.date, generated_at: latest.generated_at, mode: latest.mode }, today, earlier };
  });
  if (!data) return res.status(404).json({ error: 'Aucune édition disponible.' });
  res.json(data);
});

api.get('/story/:id', (req, res) => {
  const story = getStory(String(req.params.id));
  if (!story) return res.status(404).json({ error: 'Article introuvable' });
  const related = db.prepare('SELECT * FROM stories WHERE edition_date = ? AND category = ? AND id != ? ORDER BY rank LIMIT 4')
    .all(story.edition_date, story.category, story.id).map(hydrateStory);
  const edition = getEdition(story.edition_date);
  res.json({ story, related, edition: { date: edition.date, generated_at: edition.generated_at, mode: edition.mode, number: edition.number } });
});

api.get('/search', limit(60, 60e3), (req, res) => {
  const q = String(req.query.q || '').slice(0, 120);
  const category = CATEGORY_SLUGS.includes(req.query.cat) ? req.query.cat : null;
  try {
    res.json({ q, results: searchStories({ q, category, from: isDate(req.query.from) ? req.query.from : null, to: isDate(req.query.to) ? req.query.to : null }) });
  } catch (e) {
    res.status(400).json({ error: 'Recherche invalide', results: [] });
  }
});

api.get('/editions', (req, res) => res.json({ editions: cached('editions', 60e3, () => listEditions()) }));

api.get('/weather', async (req, res) => {
  try { res.json(await getWeather()); } catch { res.status(503).json({ error: 'Météo momentanément indisponible.' }); }
});
api.get('/weather/local', limit(30, 60e3), async (req, res) => {
  const lat = Number(req.query.lat);
  const lon = Number(req.query.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return res.status(400).json({ error: 'Coordonnées invalides' });
  try { res.json(await getLocalWeather(lat, lon)); } catch { res.status(503).json({ error: 'Météo indisponible' }); }
});

api.get('/status', (req, res) => {
  const latest = getEdition();
  const feeds = db.prepare('SELECT source, url, ok, items, error, checked_at FROM feed_status ORDER BY source').all();
  res.json({
    running: state.running, step: state.step, lastError: state.lastError,
    latest: latest ? { date: latest.date, generatedAt: latest.generated_at, mode: latest.mode, status: latest.status, trigger: latest.trigger, number: latest.number, stats: latest.stats } : null,
    nextRun: nextRun(), ai: config.ai.enabled, model: config.ai.enabled ? config.ai.model : null, feeds,
    refreshProtected: Boolean(config.adminToken),
  });
});

api.post('/refresh', limit(5, 60e3), (req, res) => {
  if (config.adminToken && req.get('x-admin-token') !== config.adminToken) return res.status(401).json({ error: 'Jeton d\'administration requis.' });
  if (state.running) return res.status(409).json({ error: 'Actualisation déjà en cours.', step: state.step });
  const last = state.lastFinishedAt || getEdition()?.generated_at;
  const wait = last ? config.refreshCooldownMin * 60e3 - (Date.now() - new Date(last).getTime()) : 0;
  if (wait > 0 && !config.adminToken) return res.status(429).json({ error: `Dernière actualisation trop récente. Réessayez dans ${Math.ceil(wait / 60e3)} min.` });
  generateEdition('manuelle').catch(() => {});
  res.status(202).json({ ok: true });
});

api.post('/newsletter', limit(5, 3600e3), async (req, res) => {
  try { res.json(await subscribe(req.body?.email)); } catch (e) { res.status(400).json({ error: e.message }); }
});
api.get('/newsletter/confirm', (req, res) => res.redirect(confirm(req.query.token) ? '/?newsletter=confirmee' : '/?newsletter=invalide'));
api.get('/newsletter/unsubscribe', (req, res) => res.redirect(unsubscribe(req.query.token) ? '/?newsletter=desinscrit' : '/'));

api.get('/push/key', (req, res) => res.json({ key: vapidPublicKey }));
api.post('/push/subscribe', limit(10, 3600e3), (req, res) => {
  try { savePushSubscription(req.body); res.json({ ok: true }); } catch (e) { res.status(400).json({ error: e.message }); }
});
api.post('/push/unsubscribe', (req, res) => { removePushSubscription(req.body?.endpoint); res.json({ ok: true }); });

api.use((req, res) => res.status(404).json({ error: 'Route inconnue' }));

app.use('/api', api);
app.get('/img', imageProxy);

const pub = path.join(config.root, 'public');
app.get('/sw.js', (req, res) => { res.set('Cache-Control', 'no-cache'); res.sendFile(path.join(pub, 'sw.js')); });
app.use(express.static(pub, { index: false, maxAge: '1h', setHeaders: (res, file) => { if (/\.(css|js)$/.test(file)) res.setHeader('Cache-Control', 'no-cache'); } }));
app.use((req, res, next) => {
  if (req.method !== 'GET' || path.extname(req.path)) return next();
  res.set('Cache-Control', 'no-cache');
  res.type('html').send(indexHtml());
});

// Version des fichiers CSS/JS ajoutée à leurs adresses : un changement de design force le navigateur à les recharger.
const ASSETS = ['css/app.css', 'js/app.js', 'js/map.js', 'js/theme.js'];
function indexHtml() {
  const v = Math.max(...ASSETS.map((f) => fs.statSync(path.join(pub, f)).mtimeMs)).toString(36).replace('.', '');
  return fs.readFileSync(path.join(pub, 'index.html'), 'utf8').replace(/(\/(?:css|js)\/[\w-]+\.(?:css|js))"/g, `$1?v=${v}"`);
}

app.use((err, req, res, next) => {
  log('Erreur serveur :', err.message);
  res.status(500).json({ error: 'Erreur interne' });
});

app.listen(config.port, () => {
  log(`Le Brief en ligne sur ${config.publicUrl} — rédaction IA : ${config.ai.enabled ? `activée (${config.ai.model})` : 'désactivée (mode standard)'}.`);
  startScheduler();
});
