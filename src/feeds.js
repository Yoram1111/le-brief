// Collecte des flux RSS/Atom et normalisation des articles.
import Parser from 'rss-parser';
import { FEEDS, config } from './config.js';
import { db } from './db.js';
import { decodeEntities, fetchWithTimeout, log, pool, shortId, stripHtml, truncate } from './util.js';

const parser = new Parser({
  customFields: {
    item: [
      ['media:content', 'mediaContent', { keepArray: true }],
      ['media:thumbnail', 'mediaThumbnail', { keepArray: true }],
      ['media:group', 'mediaGroup'],
      ['content:encoded', 'contentEncoded'],
      ['dc:creator', 'creator'],
    ],
  },
});

/** Agrandit les vignettes connues (BBC, France 24, Le Monde) pour un affichage grand format. */
export function upgradeImage(url) {
  if (!url) return null;
  let u = decodeEntities(url).trim();
  if (u.startsWith('//')) u = `https:${u}`;
  if (!/^https?:\/\//.test(u)) return null;
  u = u.replace(/ichef\.bbci\.co\.uk\/(ace\/standard|news)\/\d+\//, 'ichef.bbci.co.uk/$1/976/');
  u = u.replace(/(s\.france24\.com\/media\/display\/[^/]+\/)w:\d+\//, '$1w:1280/');
  u = u.replace(/(img\.lemde\.fr\/\d{4}\/\d{2}\/\d{2}\/\d+\/\d+\/\d+\/\d+\/)\d+\/\d+\//, '$11440/720/');
  return u;
}

function pickImage(item) {
  const cands = [];
  const push = (m) => {
    const a = m?.$ || m;
    if (a?.url && (!a.medium || a.medium === 'image') && !/\.(mp4|mp3|m3u8)(\?|$)/i.test(a.url)) cands.push({ url: a.url, w: Number(a.width) || 0 });
  };
  (item.mediaContent || []).forEach(push);
  (item.mediaThumbnail || []).forEach(push);
  if (item.mediaGroup?.['media:content']) [].concat(item.mediaGroup['media:content']).forEach(push);
  if (item.enclosure?.url && (!item.enclosure.type || item.enclosure.type.startsWith('image'))) cands.push({ url: item.enclosure.url, w: 0 });
  const html = item.contentEncoded || item.content || '';
  const m = /<img[^>]+src=["']([^"']+)["']/i.exec(html);
  if (m) cands.push({ url: m[1], w: 0 });
  cands.sort((a, b) => b.w - a.w);
  for (const c of cands) {
    const u = upgradeImage(c.url);
    if (u && !/(pixel|tracking|feedburner|gravatar|1x1)/i.test(u)) return u;
  }
  return null;
}

function cleanTitle(t) {
  return stripHtml(t).replace(/^((en )?direct|vid[ée]o|info [a-z0-9 ]+|enqu[êe]te|r[ée]cit|entretien|tribune|podcast|live|analyse|reportage)\.?\s*[-–:.]\s*/i, '').trim();
}

const LOW_VALUE = /\b(horoscope|mots croisés|sudoku|quiz|bons plans?|code promo|black friday|soldes|jeu concours|newsletter|abonnez-vous|replay|podcast|à la une ce soir|programme tv)\b/i;

async function fetchFeed(feed) {
  const started = Date.now();
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetchWithTimeout(feed.url, { timeout: 15000, headers: { accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const xml = await res.text();
      const parsed = await parser.parseString(xml);
      const now = Date.now();
      const maxAge = config.maxItemAgeHours * 3600e3;
      const items = [];
      for (const it of (parsed.items || []).slice(0, feed.maxItems || 40)) {
        const url = (it.link || it.guid || '').trim();
        const title = cleanTitle(it.title);
        if (!url || !title || title.length < 12) continue;
        let published = it.isoDate || it.pubDate ? new Date(it.isoDate || it.pubDate) : null;
        if (published && Number.isNaN(published.getTime())) published = null;
        // Vérification de fraîcheur : on écarte l'ancien et on corrige les dates dans le futur.
        if (published && now - published.getTime() > maxAge) continue;
        if (published && published.getTime() > now + 3600e3) published = new Date(now);
        const description = truncate(stripHtml(it.contentSnippet || it.summary || it.content || it.contentEncoded || ''), 700);
        if (LOW_VALUE.test(title)) continue;
        items.push({
          id: shortId(url),
          url,
          title,
          description: description.startsWith(title) ? description.slice(title.length).trim() : description,
          source: feed.source,
          feedUrl: feed.url,
          weight: feed.weight,
          une: Boolean(feed.une),
          official: Boolean(feed.official),
          lang: feed.lang,
          category: feed.cat,
          publishedAt: published ? published.toISOString() : null,
          image: pickImage(it),
        });
      }
      return { feed, ok: true, items, ms: Date.now() - started };
    } catch (e) {
      lastErr = e;
    }
  }
  return { feed, ok: false, items: [], error: String(lastErr?.message || lastErr), ms: Date.now() - started };
}

async function fetchGuardian() {
  if (!config.guardianKey) return null;
  const feed = { source: 'The Guardian', url: 'guardian-api', weight: 3, lang: 'en' };
  try {
    const sections = { world: 'international', technology: 'tech', business: 'economie', science: 'sciences', environment: 'sciences', politics: 'international' };
    const u = `https://content.guardianapis.com/search?order-by=newest&page-size=50&show-fields=trailText,thumbnail&section=${Object.keys(sections).join('|')}&api-key=${encodeURIComponent(config.guardianKey)}`;
    const res = await fetchWithTimeout(u);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    const items = (json.response?.results || []).map((r) => ({
      id: shortId(r.webUrl), url: r.webUrl, title: r.webTitle, description: truncate(stripHtml(r.fields?.trailText), 500),
      source: 'The Guardian', feedUrl: 'guardian-api', weight: 3, une: false, official: false, lang: 'en',
      category: sections[r.sectionId] || null, publishedAt: r.webPublicationDate, image: r.fields?.thumbnail || null,
    }));
    return { feed, ok: true, items };
  } catch (e) {
    return { feed, ok: false, items: [], error: String(e.message || e) };
  }
}

/** Récupère tous les flux (ou un sous-ensemble) en parallèle, avec gestion des pannes. */
export async function collect({ onlyUne = false } = {}) {
  const feeds = onlyUne ? FEEDS.filter((f) => f.une) : FEEDS;
  const results = await pool(feeds, 8, fetchFeed);
  if (!onlyUne) {
    const g = await fetchGuardian();
    if (g) results.push(g);
  }
  const now = new Date().toISOString();
  const st = db.prepare(`INSERT INTO feed_status(url, source, ok, items, error, checked_at) VALUES(?, ?, ?, ?, ?, ?)
    ON CONFLICT(url) DO UPDATE SET ok = excluded.ok, items = excluded.items, error = excluded.error, checked_at = excluded.checked_at`);
  for (const r of results) st.run(r.feed.url, r.feed.source, r.ok ? 1 : 0, r.items.length, r.error || null, now);

  // Dédoublonnage strict par URL (un même article peut apparaître dans plusieurs flux d'un média).
  const byUrl = new Map();
  for (const r of results) {
    for (const it of r.items) {
      const key = it.url.replace(/[?#].*$/, '');
      const prev = byUrl.get(key);
      if (!prev) byUrl.set(key, it);
      else {
        prev.une = prev.une || it.une;
        prev.category = prev.category || it.category;
        prev.image = prev.image || it.image;
        if (it.description.length > prev.description.length) prev.description = it.description;
      }
    }
  }
  const failed = results.filter((r) => !r.ok);
  if (failed.length) log(`Flux indisponibles (${failed.length}) :`, failed.map((f) => `${f.feed.source} [${f.error}]`).join(', '));
  return {
    items: [...byUrl.values()],
    stats: {
      feedsTotal: results.length,
      feedsOk: results.length - failed.length,
      feedsFailed: failed.map((f) => ({ source: f.feed.source, url: f.feed.url, error: f.error })),
      sources: [...new Set(results.filter((r) => r.ok && r.items.length).map((r) => r.feed.source))],
    },
  };
}
