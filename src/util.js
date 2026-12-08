import crypto from 'node:crypto';

export const UA = 'Mozilla/5.0 (compatible; LeBrief/1.0; agregateur de flux RSS)';

export const sha1 = (s) => crypto.createHash('sha1').update(String(s)).digest('hex');
export const shortId = (s) => sha1(s).slice(0, 12);

export function log(...args) {
  const t = new Date().toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris' });
  console.log(`[${t}]`, ...args);
}

/** Date du jour à Paris au format AAAA-MM-JJ. */
export function parisDate(d = new Date()) {
  return new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
export function parisHour(d = new Date()) {
  return Number(new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', hourCycle: 'h23' }).format(d));
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', hellip: '…', mdash: '—', ndash: '–', eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç', ecirc: 'ê', laquo: '«', raquo: '»' };
export function decodeEntities(s) {
  return String(s || '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
}

export function stripHtml(s) {
  return decodeEntities(String(s || '')
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/p>/gi, ' ')
    .replace(/<[^>]+>/g, ' '))
    .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '')
    .replace(/#(?=\p{L})/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function truncate(s, n) {
  if (!s || s.length <= n) return s || '';
  const cut = s.slice(0, n);
  const i = cut.lastIndexOf(' ');
  return `${cut.slice(0, i > n * 0.6 ? i : n).replace(/[,;:\s]+$/, '')}…`;
}

export function splitSentences(s) {
  return String(s || '').split(/(?<=[.!?…])\s+(?=[A-ZÀ-Ý«"“])/).map((x) => x.trim()).filter((x) => x.length > 25);
}

export async function fetchWithTimeout(url, { timeout = 12000, headers = {}, ...opts } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    return await fetch(url, { ...opts, headers: { 'user-agent': UA, 'accept-language': 'fr-FR,fr;q=0.9,en;q=0.7', ...headers }, signal: ctrl.signal, redirect: 'follow' });
  } finally {
    clearTimeout(timer);
  }
}

export async function pool(items, size, fn) {
  const out = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(size, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return out;
}

const STOP = new Set(`a au aux avec ce ces cet cette dans de des du elle en et eux il ils je la le les leur leurs lui ma mais me meme mes moi mon ne nos notre nous on ou par pas pour qu que qui sa se ses son sur ta te tes toi ton tu un une vos votre vous c d j l m n s t y ete etre est sont a ont fait faire plus moins tres apres avant depuis entre sans sous selon contre vers chez alors aussi encore deja tout tous toute toutes comme quand dont ou cela ceci ca va vont peut doit cet celle ceux the of to in and for on with at by from is are was were be been has have had it its this that as an or but not will would could after over into about than new says said year years jour jours ans an fois deux trois premier premiere video direct live`.split(/\s+/));

export function normalizeText(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

export function tokens(s) {
  return normalizeText(s)
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/[\s-]+/)
    .filter((w) => (w.length > 2 || /^\d+$/.test(w)) && !STOP.has(w))
    .map((w) => (w.length > 5 && w.endsWith('s') ? w.slice(0, -1) : w));
}
