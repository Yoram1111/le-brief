// Base de données SQLite (module natif node:sqlite) : éditions, articles, recherche plein texte.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config.js';

fs.mkdirSync(config.dataDir, { recursive: true });
export const db = new DatabaseSync(path.join(config.dataDir, 'brief.db'));

db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS editions (
  date TEXT PRIMARY KEY,               -- AAAA-MM-JJ (heure de Paris)
  number INTEGER NOT NULL,
  generated_at TEXT NOT NULL,          -- ISO
  mode TEXT NOT NULL,                  -- 'ia' | 'standard'
  status TEXT NOT NULL,                -- 'complete' | 'partielle'
  trigger TEXT NOT NULL,               -- 'planifiee' | 'manuelle' | 'demarrage'
  layout TEXT NOT NULL,                -- JSON : une, briefing, rubriques
  stats TEXT NOT NULL                  -- JSON : sources, erreurs, durée
);

CREATE TABLE IF NOT EXISTS stories (
  id TEXT PRIMARY KEY,
  edition_date TEXT NOT NULL REFERENCES editions(date) ON DELETE CASCADE,
  category TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'monde',
  importance REAL NOT NULL,
  rank INTEGER NOT NULL,
  title TEXT NOT NULL,
  dek TEXT NOT NULL,
  facts TEXT NOT NULL,                 -- JSON string[]
  why TEXT,
  consequences TEXT,
  watch TEXT,
  keywords TEXT NOT NULL DEFAULT '[]',
  sources TEXT NOT NULL,               -- JSON [{name,url,title,publishedAt,official}]
  source_count INTEGER NOT NULL,
  primary_url TEXT NOT NULL,
  primary_source TEXT NOT NULL,
  image TEXT,
  image_source TEXT,
  published_at TEXT,
  lang TEXT NOT NULL DEFAULT 'fr',
  ai INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS stories_edition ON stories(edition_date, rank);
CREATE INDEX IF NOT EXISTS stories_cat ON stories(category, edition_date);

CREATE VIRTUAL TABLE IF NOT EXISTS stories_fts USING fts5(
  id UNINDEXED, title, dek, facts, keywords, sources,
  tokenize = 'unicode61 remove_diacritics 2'
);

CREATE TABLE IF NOT EXISTS feed_status (
  url TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  ok INTEGER NOT NULL,
  items INTEGER NOT NULL,
  error TEXT,
  checked_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS alerts (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  sources TEXT NOT NULL,
  source_count INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS subscribers (
  email TEXT PRIMARY KEY,
  token TEXT NOT NULL UNIQUE,
  confirmed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  endpoint TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS kv (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`);

export const kv = {
  get(key) {
    const row = db.prepare('SELECT value, updated_at FROM kv WHERE key = ?').get(key);
    return row ? { value: JSON.parse(row.value), updatedAt: row.updated_at } : null;
  },
  set(key, value) {
    db.prepare(`INSERT INTO kv(key, value, updated_at) VALUES(?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`)
      .run(key, JSON.stringify(value), new Date().toISOString());
  },
};

export function tx(fn) {
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

const STORY_JSON = ['facts', 'keywords', 'sources'];
export function hydrateStory(row) {
  if (!row) return null;
  const s = { ...row };
  for (const k of STORY_JSON) s[k] = JSON.parse(s[k] || '[]');
  s.ai = Boolean(s.ai);
  return s;
}

export function saveEdition(edition, stories) {
  tx(() => {
    const prev = db.prepare('SELECT number FROM editions WHERE date = ?').get(edition.date);
    const number = prev ? prev.number : (db.prepare('SELECT COALESCE(MAX(number), 0) + 1 AS n FROM editions').get().n);
    db.prepare('DELETE FROM stories_fts WHERE id IN (SELECT id FROM stories WHERE edition_date = ?)').run(edition.date);
    db.prepare('DELETE FROM stories WHERE edition_date = ?').run(edition.date);
    db.prepare(`INSERT INTO editions(date, number, generated_at, mode, status, trigger, layout, stats)
      VALUES(?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(date) DO UPDATE SET generated_at = excluded.generated_at, mode = excluded.mode,
        status = excluded.status, trigger = excluded.trigger, layout = excluded.layout, stats = excluded.stats`)
      .run(edition.date, number, edition.generatedAt, edition.mode, edition.status, edition.trigger,
        JSON.stringify(edition.layout), JSON.stringify(edition.stats));
    const ins = db.prepare(`INSERT INTO stories(id, edition_date, category, scope, importance, rank, title, dek, facts, why,
      consequences, watch, keywords, sources, source_count, primary_url, primary_source, image, image_source, published_at, lang, ai)
      VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const fts = db.prepare('INSERT INTO stories_fts(id, title, dek, facts, keywords, sources) VALUES(?, ?, ?, ?, ?, ?)');
    for (const s of stories) {
      ins.run(s.id, edition.date, s.category, s.scope, s.importance, s.rank, s.title, s.dek, JSON.stringify(s.facts),
        s.why || null, s.consequences || null, s.watch || null, JSON.stringify(s.keywords || []), JSON.stringify(s.sources),
        s.sources.length, s.primaryUrl, s.primarySource, s.image || null, s.imageSource || null, s.publishedAt || null,
        s.lang, s.ai ? 1 : 0);
      fts.run(s.id, s.title, s.dek, s.facts.join(' '), (s.keywords || []).join(' '), s.sources.map((x) => `${x.name} ${x.title}`).join(' '));
    }
  });
}

export function getEdition(date) {
  const row = date
    ? db.prepare('SELECT * FROM editions WHERE date = ?').get(date)
    : db.prepare('SELECT * FROM editions ORDER BY date DESC LIMIT 1').get();
  if (!row) return null;
  return { ...row, layout: JSON.parse(row.layout), stats: JSON.parse(row.stats) };
}

export function getStories(date) {
  return db.prepare('SELECT * FROM stories WHERE edition_date = ? ORDER BY rank').all(date).map(hydrateStory);
}

export function getStory(id) {
  return hydrateStory(db.prepare('SELECT * FROM stories WHERE id = ?').get(id));
}

export function listEditions(limit = 120) {
  return db.prepare(`SELECT e.date, e.number, e.generated_at, e.mode, e.status,
      (SELECT COUNT(*) FROM stories s WHERE s.edition_date = e.date) AS story_count,
      (SELECT title FROM stories s WHERE s.edition_date = e.date ORDER BY rank LIMIT 1) AS lead_title,
      (SELECT image FROM stories s WHERE s.edition_date = e.date AND image IS NOT NULL ORDER BY rank LIMIT 1) AS lead_image
    FROM editions e ORDER BY e.date DESC LIMIT ?`).all(limit);
}

// Synonymes simples pour une recherche « intelligente » (accents, sigles, variantes).
const SYNONYMS = {
  ia: ['ia', 'intelligence artificielle', 'ai'],
  ai: ['ia', 'intelligence artificielle', 'ai'],
  usa: ['etats-unis', 'americain', 'usa'],
  'etats-unis': ['etats-unis', 'americain', 'usa'],
  ue: ['union europeenne', 'ue', 'bruxelles'],
  bce: ['bce', 'banque centrale europeenne', 'ecb'],
  fed: ['fed', 'reserve federale', 'federal reserve'],
  otan: ['otan', 'nato'],
  nato: ['otan', 'nato'],
  bitcoin: ['bitcoin', 'btc', 'crypto'],
  crypto: ['crypto', 'cryptomonnaie', 'bitcoin'],
  chine: ['chine', 'pekin', 'china', 'chinois'],
  russie: ['russie', 'moscou', 'russia', 'russe', 'kremlin'],
  ukraine: ['ukraine', 'kiev', 'kyiv', 'ukrainien'],
};

function ftsTerm(t) {
  const clean = t.replace(/["*()^:]/g, '').trim();
  if (!clean) return null;
  return clean.includes(' ') ? `"${clean}"` : `"${clean}"*`;
}

export function searchStories({ q, category, from, to, limit = 40 }) {
  const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const words = norm(q || '').split(/[\s,;]+/).filter((w) => w.length > 1).slice(0, 8);
  if (!words.length) return [];
  const groups = words.map((w) => {
    const alts = (SYNONYMS[w] || [w]).map(ftsTerm).filter(Boolean);
    return alts.length > 1 ? `(${alts.join(' OR ')})` : alts[0];
  });
  const match = groups.join(' AND ');
  const where = ['stories_fts MATCH ?'];
  const params = [match];
  if (category) { where.push('s.category = ?'); params.push(category); }
  if (from) { where.push('s.edition_date >= ?'); params.push(from); }
  if (to) { where.push('s.edition_date <= ?'); params.push(to); }
  params.push(limit);
  // Pertinence (bm25, titre pondéré) combinée à la fraîcheur et à l'importance.
  const rows = db.prepare(`SELECT s.*, snippet(stories_fts, 2, '[[', ']]', '…', 18) AS snippet,
      bm25(stories_fts, 0, 6.0, 2.0, 1.0, 3.0, 0.5) AS score
    FROM stories_fts JOIN stories s ON s.id = stories_fts.id
    WHERE ${where.join(' AND ')}
    ORDER BY (bm25(stories_fts, 0, 6.0, 2.0, 1.0, 3.0, 0.5) - s.importance * 0.15 - (julianday(s.edition_date) - julianday('now')) * 0.05)
    LIMIT ?`).all(...params);
  return rows.map(hydrateStory);
}
