// Le Brief — application monopage (sans framework).
import { franceMap } from './map.js?v=3';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const main = $('#main');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Version partagée (sans serveur) : <html data-snapshot>, données lues dans data.json, navigation par #ancre.
const SNAP = document.documentElement.hasAttribute('data-snapshot');
let SNAPDATA = null;
let snapPromise = null;
const snapData = () => (snapPromise ||= fetch('data.json').then((r) => { if (!r.ok) throw new Error('Données introuvables'); return r.json(); }).then((d) => (SNAPDATA = d)));
const normTxt = (t) => String(t || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
function snapSearch(q, cat, all) {
  const toks = normTxt(q).split(/[^a-z0-9]+/).filter((t) => t.length > 1);
  if (!toks.length) return [];
  return all.filter((x) => !cat || x.category === cat).map((x) => {
    const title = normTxt(x.title);
    const hay = `${title} ${normTxt(x.dek)} ${normTxt((x.facts || []).join(' '))} ${normTxt((x.keywords || []).join(' '))}`;
    if (!toks.every((t) => hay.includes(t))) return null;
    const dek = String(x.dek || '').slice(0, 240);
    const nd = normTxt(dek);
    const marks = [];
    toks.forEach((t) => { let i = nd.indexOf(t); while (i >= 0) { marks.push([i, i + t.length]); i = nd.indexOf(t, i + t.length); } });
    marks.sort((a, b) => b[0] - a[0]);
    let snippet = nd.length === dek.length ? dek : dek;
    if (nd.length === dek.length) marks.forEach(([a, b]) => { snippet = `${snippet.slice(0, a)}[[${snippet.slice(a, b)}]]${snippet.slice(b)}`; });
    return { ...x, snippet, score: toks.filter((t) => title.includes(t)).length * 3 + (x.importance || 0) };
  }).filter(Boolean).sort((a, b) => b.score - a.score);
}
async function snapApi(url) {
  const D = await snapData();
  const u = new URL(url, 'http://local');
  const path = u.pathname;
  const E = D.edition;
  const all = Object.values(E.stories).sort((a, b) => a.rank - b.rank);
  const ed = { date: E.edition.date, generated_at: E.edition.generated_at, mode: E.edition.mode, number: E.edition.number };
  const notFound = () => Object.assign(new Error('Page introuvable dans cette édition.'), { status: 404 });
  let m;
  if (path === '/api/meta') return D.meta;
  if (path === '/api/edition') return E;
  if (path === '/api/weather') return D.weather;
  if (path === '/api/status') return D.status;
  if (path === '/api/editions') return { editions: D.editions || [] };
  if (path === '/api/search') return { q: u.searchParams.get('q'), results: snapSearch(u.searchParams.get('q'), u.searchParams.get('cat'), all) };
  if ((m = path.match(/^\/api\/story\/(.+)$/))) {
    const st = E.stories[decodeURIComponent(m[1])];
    if (!st) throw notFound();
    return { story: st, related: all.filter((x) => x.category === st.category && x.id !== st.id).slice(0, 4), edition: ed };
  }
  if ((m = path.match(/^\/api\/section\/([a-z]+)$/))) {
    const c = D.meta.categories.find((x) => x.slug === m[1]);
    if (!c) throw notFound();
    return { category: c, edition: ed, today: all.filter((x) => x.category === c.slug), earlier: [] };
  }
  throw Object.assign(new Error('Fonction disponible uniquement sur la version en ligne du journal.'), { status: 503 });
}
let snapQuery = { q: '', cat: '' };
const ROUTE_HASH = /^(une|briefing|meteo|favoris|methode|recherche|article-[\w-]+|rubrique-[a-z]+)$/;
function hashOf(url) {
  const u = new URL(url, 'http://local');
  const path = u.pathname;
  let m;
  if ((m = path.match(/^\/article\/([\w-]+)$/))) return `article-${m[1]}`;
  if ((m = path.match(/^\/rubrique\/([a-z]+)$/))) return `rubrique-${m[1]}`;
  if (/^\/(briefing|meteo|favoris|methode|recherche)$/.test(path)) return path.slice(1);
  return 'une';
}
function pathOfHash(h) {
  let m;
  if ((m = h.match(/^article-([\w-]+)$/))) return `/article/${m[1]}`;
  if ((m = h.match(/^rubrique-([a-z]+)$/))) return `/rubrique/${m[1]}`;
  if (/^(briefing|meteo|favoris|methode|recherche)$/.test(h)) return `/${h}`;
  return '/';
}
function here() {
  if (!SNAP) return { pathname: location.pathname, search: location.search };
  const pathname = pathOfHash(decodeURIComponent(location.hash.slice(1)));
  const q = new URLSearchParams(Object.entries(snapQuery).filter(([, v]) => v));
  return { pathname, search: pathname === '/recherche' ? `?${q}` : '' };
}
if (SNAP) {
  // Liens internes réécrits en ancres (#article-…), seule forme d'adresse que la page partagée peut utiliser.
  const fixLinks = () => $$('a[href^="/"]').forEach((a) => {
    const h = a.getAttribute('href');
    if (/^\/(archives|edition\/)/.test(h)) a.classList.add('snap-off');
    a.setAttribute('href', `#${hashOf(h)}`);
  });
  new MutationObserver(fixLinks).observe(document.body, { childList: true, subtree: true });
  fixLinks();
}

const httpApi = async (url, opts) => {
  const res = await fetch(url, opts);
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(json.error || `Erreur ${res.status}`), { status: res.status, body: json });
  return json;
};
const api = (url, opts) => (SNAP ? snapApi(url) : httpApi(url, opts));

const TZ = 'Europe/Paris';
const fmtTime = (iso) => (iso ? new Date(iso).toLocaleTimeString('fr-FR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).replace(':', 'h') : '');
const fmtDay = (date, opts = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) => new Date(`${date}T12:00:00`).toLocaleDateString('fr-FR', { timeZone: TZ, ...opts });
const fmtDateTime = (iso) => (iso ? new Date(iso).toLocaleString('fr-FR', { timeZone: TZ, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).replace(':', 'h') : 'date non communiquée');
function ago(iso) {
  if (!iso) return '';
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return "à l'instant";
  if (m < 60) return `il y a ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `il y a ${h} h`;
  const d = Math.round(h / 24);
  return `il y a ${d} j`;
}
const ucfirst = (s) => s.charAt(0).toUpperCase() + s.slice(1);

let META = { categories: [] };
const catName = (slug, short = true) => { const c = META.categories.find((x) => x.slug === slug); return c ? (short ? c.short : c.name) : slug; };

// ---------- Favoris (stockés localement) ----------
const favs = {
  all() { try { return JSON.parse(localStorage.getItem('lb-favs') || '{}'); } catch { return {}; } },
  has(id) { return Boolean(this.all()[id]); },
  toggle(s) {
    const all = this.all();
    if (all[s.id]) delete all[s.id];
    else all[s.id] = { id: s.id, title: s.title, dek: s.dek, image: s.image, category: s.category, primary_source: s.primary_source, edition_date: s.edition_date, savedAt: Date.now() };
    try { localStorage.setItem('lb-favs', JSON.stringify(all)); } catch { /* stockage indisponible */ }
    updateFavCount();
    return Boolean(all[s.id]);
  },
};
function updateFavCount() {
  const n = Object.keys(favs.all()).length;
  const b = $('#fav-count');
  b.hidden = !n;
  b.textContent = n;
}

function readLocalWx() { try { return JSON.parse(sessionStorage.getItem('lb-local-wx') || 'null'); } catch { return null; } }

// ---------- Fragments de mise en page ----------
const img = (s, cls = '', sizes = '') => {
  const src = SNAP ? SNAPDATA?.images?.[s.image] : s.image && `/img?u=${encodeURIComponent(s.image)}`;
  if (!s.image || !src) return `<div class="fig fig-blank ${cls}" aria-hidden="true"><span>${esc(catName(s.category))}</span></div>`;
  return `<div class="fig ${cls}"><img src="${esc(src)}" alt="" loading="lazy" decoding="async" ${sizes}><span class="credit">Photo : ${esc(s.image_source || s.primary_source)}</span></div>`;
};
const confirmBadge = (s) => {
  const n = s.source_count ?? s.sources?.length ?? 1;
  if (n >= 2) return `<span class="conf" title="Information reprise par plusieurs rédactions indépendantes">Confirmé par ${n} sources</span>`;
  if (s.sources?.[0]?.official) return '<span class="conf">Source officielle</span>';
  return '<span class="conf single" title="Une seule source à ce stade : information à confirmer">Source unique</span>';
};
const metaLine = (s, withTime = true) => `<div class="meta">${confirmBadge(s)}<span>${esc(s.primary_source)}${s.source_count > 1 ? ` +${s.source_count - 1}` : ''}</span>${withTime && s.published_at ? `<time datetime="${esc(s.published_at)}">${ago(s.published_at)}</time>` : ''}</div>`;
const kicker = (s, extra = '') => `<span class="kicker">${esc(catName(s.category))}${extra ? `<span class="k-sub">${extra}</span>` : ''}</span>`;
const href = (s) => `/article/${encodeURIComponent(s.id)}`;

function card(s, { dek = true, fig = true, figCls = '' } = {}) {
  if (!s) return '';
  return `<article class="card">
    ${fig ? img(s, figCls) : ''}
    ${kicker(s)}
    <h3 class="hed"><a class="stretch" href="${href(s)}" data-link>${esc(s.title)}</a></h3>
    ${dek ? `<p class="dek">${esc(s.dek)}</p>` : ''}
    ${metaLine(s)}
  </article>`;
}
function rowCard(s) {
  return `<article class="card row-card">
    <div><h3 class="hed"><a class="stretch" href="${href(s)}" data-link>${esc(s.title)}</a></h3>${metaLine(s)}</div>
    ${img(s)}
  </article>`;
}
const saveBtn = (s, cls = 'save-btn') => `<button class="${cls} fav-btn" data-fav="${esc(s.id)}" aria-pressed="${favs.has(s.id)}"><svg viewBox="0 0 24 24"><path d="M6.5 3.5h11v17l-5.5-4-5.5 4z"/></svg><span>${favs.has(s.id) ? 'Sauvegardé' : 'Sauvegarder'}</span></button>`;

// ---------- Icônes météo ----------
function wxIcon(kind) {
  const sun = '<g class="sun"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.2 5.2l1.4 1.4M17.4 17.4l1.4 1.4M5.2 18.8l1.4-1.4M17.4 6.6l1.4-1.4"/></g>';
  const cloud = (y = 0) => `<path transform="translate(0 ${y})" d="M7 18h10a4 4 0 0 0 .4-8 5.5 5.5 0 0 0-10.6 1.5A3.3 3.3 0 0 0 7 18z"/>`;
  const drops = '<g class="drop"><path d="M8 20l-1 2.5M12 20l-1 2.5M16 20l-1 2.5"/></g>';
  const map = {
    sun,
    partly: `<g transform="translate(-3 -3) scale(.8)">${sun}</g>${cloud(1)}`,
    cloud: cloud(),
    fog: `${cloud(-3)}<path d="M4 19h16M6 22h12"/>`,
    drizzle: `${cloud(-3)}<g class="drop"><path d="M9 19.5v1.5M13 19.5v1.5M17 19.5v1.5"/></g>`,
    rain: `${cloud(-3)}${drops}`,
    showers: `<g transform="translate(-3 -4) scale(.7)">${sun}</g>${cloud(-2)}${drops}`,
    snow: `${cloud(-3)}<path d="M8 20.5h.01M12 21.5h.01M16 20.5h.01" stroke-width="2.6"/>`,
    storm: `${cloud(-3)}<path d="M12.5 16.5 10 20.5h3l-2 3" stroke="#c0392b"/>`,
  };
  return `<svg class="wx-icon" viewBox="0 0 24 24" aria-hidden="true">${map[kind] || map.cloud}</svg>`;
}

// ---------- Données partagées ----------
let editionCache = new Map();
async function loadEdition(date = '') {
  const key = date || 'latest';
  if (!editionCache.has(key)) editionCache.set(key, api(`/api/edition${date ? `?date=${date}` : ''}`).catch((e) => { editionCache.delete(key); throw e; }));
  return editionCache.get(key);
}

let weatherPromise = null;
const loadWeather = () => (weatherPromise ||= api('/api/weather').catch((e) => { weatherPromise = null; throw e; }));

// ---------- Pages ----------
function waitingView(err) {
  const running = err?.body?.running;
  return `<div class="wrap waiting enter">
    <h1>${running ? 'La première édition est en cours d\'impression' : 'Aucune édition disponible'}</h1>
    <p>${running ? `Étape : ${esc(err.body.step || '…')}. Cette page se met à jour automatiquement.` : 'La prochaine édition sera publiée à 7h00. Vous pouvez aussi lancer une actualisation.'}</p>
    ${running ? '' : '<button class="btn" data-refresh>Lancer une actualisation</button>'}
  </div>`;
}

async function viewHome(date) {
  const { edition, stories, prev } = await loadEdition(date);
  const L = edition.layout;
  const S = (id) => stories[id];
  const lead = S(L.lead);
  const top5 = L.top5.map(S).filter(Boolean);
  const shown = new Set([L.lead, ...L.top5, ...L.notMiss]);
  const secondary = Object.values(stories).sort((a, b) => a.rank - b.rank).filter((s) => !shown.has(s.id)).slice(0, 6);
  secondary.forEach((s) => shown.add(s.id));
  const isArchive = Boolean(date);
  document.title = isArchive ? `Le Brief — édition du ${fmtDay(edition.date)}` : 'Le Brief — L\'essentiel du monde, chaque matin';

  const catBlocks = META.categories.map((c) => {
    const ids = (L.sections[c.slug] || []).filter((id) => !shown.has(id)).slice(0, 5);
    if (ids.length < 2) return '';
    ids.forEach((id) => shown.add(id));
    const [first, ...rest] = ids.map(S);
    return `<section class="block wrap" aria-labelledby="h-${c.slug}">
      <div class="section-head"><h2 id="h-${c.slug}">${esc(c.name)}</h2><a class="more" href="/rubrique/${c.slug}" data-link>Toute la rubrique <span aria-hidden="true">→</span></a></div>
      <div class="cat-block"><div class="card-main">${card(first, { figCls: 'wide' })}</div><div class="list">${rest.map(rowCard).join('')}</div></div>
    </section>`;
  }).join('');

  const notMiss = L.notMiss.map(S).filter(Boolean);
  const wxTeaser = `<a class="teaser" href="/meteo" data-link id="wx-teaser"><div><span class="kicker">Météo</span><h3 style="margin-top:12px">Le temps qu'il fait</h3></div><div class="wx-strip" id="wx-strip"><div class="muted">Chargement des prévisions…</div></div><span class="arrow">Prévisions sur 7 jours <span aria-hidden="true">→</span></span></a>`;

  main.innerHTML = `
  <div class="page">
    ${isArchive ? `<div class="wrap" style="margin-bottom:24px"><p class="kicker">Archives · Édition n°${edition.number} du ${esc(fmtDay(edition.date))}</p></div>` : ''}
    <div class="wrap front-top enter">
      <article class="card lead">
        ${img(lead, '', 'fetchpriority="high" loading="eager"')}
        <div class="lead-text">
          ${kicker(lead, lead.scope === 'france' ? 'France' : 'Monde')}
          <h1 class="hed"><a class="stretch" href="${href(lead)}" data-link>${esc(lead.title)}</a></h1>
          <p class="dek">${esc(lead.dek)}</p>
          ${metaLine(lead)}
        </div>
      </article>
      <aside class="top5" aria-labelledby="h-top5">
        <h2 id="h-top5">Les 5 informations du jour</h2>
        <ol>${top5.map((s) => `<li class="card">${kicker(s)}<h3 class="hed"><a class="stretch" href="${href(s)}" data-link>${esc(s.title)}</a></h3>${metaLine(s)}</li>`).join('')}</ol>
      </aside>
    </div>

    <section class="wrap" aria-labelledby="h-digest">
      <div class="digest">
        <div>
          <h2 id="h-digest">Ce qu'il faut retenir aujourd'hui</h2>
          ${L.overview ? `<p class="label">L'essentiel en un paragraphe</p><p class="overview">${esc(L.overview)}</p>` : `<p class="overview">${esc(fmtDay(edition.date))}. ${Object.keys(stories).length} sujets hiérarchisés à partir de ${edition.stats.sources?.length || 'nombreuses'} sources.</p>`}
          <div class="cta"><a class="btn" href="/briefing${isArchive ? `/${edition.date}` : ''}" data-link>Lire le Briefing de 7h</a></div>
        </div>
        <ul>${L.keyPoints.map((k) => `<li>${esc(k)}</li>`).join('')}</ul>
      </div>
    </section>

    <section class="wrap" aria-labelledby="h-more">
      <div class="section-head"><h2 id="h-more">À la une également</h2></div>
      <div class="grid-3">${secondary.map((s) => card(s)).join('')}</div>
    </section>

    ${notMiss.length ? `<section class="notmiss" aria-labelledby="h-notmiss"><div class="wrap">
      <div class="section-head"><h2 id="h-notmiss">À ne pas manquer</h2></div>
      <div class="grid-4">${notMiss.map((s) => card(s, { dek: false })).join('')}</div>
    </div></section>` : ''}

    ${catBlocks}

    <section class="block wrap" aria-label="Météo et briefing">
      <div class="teasers">
        ${wxTeaser}
        <a class="teaser" href="/archives" data-link><div><span class="kicker">Archives</span><h3 style="margin-top:12px">Les éditions précédentes</h3></div><p>Chaque édition est conservée telle qu'elle a été publiée, avec ses sources.${prev ? ` Dernière en date : ${esc(fmtDay(prev, { weekday: 'long', day: 'numeric', month: 'long' }))}.` : ''}</p><span class="arrow">Parcourir les archives <span aria-hidden="true">→</span></span></a>
      </div>
    </section>
  </div>`;

  loadWeather().then((w) => {
    const pick = ['paris', 'lyon', 'marseille', 'lille', 'bordeaux'].map((id) => w.france.find((c) => c.id === id)).filter(Boolean);
    const el = $('#wx-strip');
    if (el) el.innerHTML = pick.map((c) => `<div><span>${esc(c.name)}</span><b>${c.current?.temp ?? c.days[0].max}°</b><span class="muted">${esc(c.days[0].label)}</span></div>`).join('');
  }).catch(() => {});
}

const BRIEF_SECTIONS = [
  ['world', 'Les 10 informations du monde', 'Le monde'],
  ['france', 'Les 5 actualités françaises incontournables', 'France'],
  ['geo', 'Les 5 informations géopolitiques à connaître', 'Géopolitique'],
  ['ia', 'Les 5 nouveautés de l\'intelligence artificielle', 'IA'],
  ['eco', 'Économie et marchés', 'Économie'],
];

function briefItem(s, n) {
  const facts = s.facts?.length ? `<ul class="facts-list">${s.facts.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>` : '';
  const analysis = s.why || s.consequences ? `<div class="b-grid">
      ${s.why ? `<div class="b-box"><p class="art-label analysis"><span class="tag">Analyse</span> Pourquoi c'est important</p><p>${esc(s.why)}</p></div>` : ''}
      ${s.consequences ? `<div class="b-box"><p class="art-label hypo"><span class="tag">Hypothèses</span> Conséquences possibles</p><p>${esc(s.consequences)}</p></div>` : ''}
    </div>` : '';
  return `<article class="b-item">
    <div class="b-num">${String(n).padStart(2, '0')}</div>
    <div class="b-body">
      ${kicker(s)}
      <h3 class="hed"><a href="${href(s)}" data-link>${esc(s.title)}</a></h3>
      <p class="dek">${esc(s.dek)}</p>
      ${facts || analysis ? `<details class="b-more" ${n <= 3 ? 'open' : ''}><summary>Les faits${analysis ? ', l\'analyse et les conséquences' : ''}</summary><div>${facts ? `<p class="art-label facts"><span class="tag">Faits</span> Ce que disent les sources</p>${facts}` : ''}${analysis}</div></details>` : ''}
      <div class="meta">${confirmBadge(s)}<span>Publié le ${esc(fmtDateTime(s.published_at))}</span>${s.sources.slice(0, 3).map((x) => `<a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer" style="text-decoration:underline;text-underline-offset:3px">${esc(x.name)}</a>`).join('')}${saveBtn(s)}</div>
    </div>
    <div class="b-fig">${img(s)}</div>
  </article>`;
}

async function viewBriefing(date) {
  const { edition, stories } = await loadEdition(date);
  const L = edition.layout;
  const S = (id) => stories[id];
  document.title = `Le Briefing de 7h — ${fmtDay(edition.date)}`;
  const count = BRIEF_SECTIONS.reduce((n, [k]) => n + (L.briefing[k]?.length || 0), 0);
  const words = BRIEF_SECTIONS.flatMap(([k]) => L.briefing[k] || []).map(S).filter(Boolean).reduce((n, s) => n + `${s.title} ${s.dek}`.split(/\s+/).length, 0);
  const minutes = Math.max(5, Math.round(words / 220) + 2);
  let n = 0;
  const toc = [...BRIEF_SECTIONS.map(([k, , short]) => [k, short]), ['meteo', 'Météo du jour'], ['watch', 'À surveiller']];
  main.innerHTML = `<div class="page wrap">
    <header class="brief-hero enter">
      <div>
        <p class="kicker" style="margin-bottom:16px">${esc(ucfirst(fmtDay(edition.date)))} · Édition n°${edition.number}</p>
        <h1>Le Briefing <em>de 7h</em></h1>
      </div>
      <div class="facts-row">
        <div><b>${minutes} min</b>de lecture</div>
        <div><b>${count}</b>informations</div>
        <div><b>${edition.stats.sources?.length || '—'}</b>sources consultées</div>
        <div><b>${fmtTime(edition.generated_at)}</b>dernière mise à jour</div>
      </div>
    </header>
    <div class="brief-layout">
      <nav class="toc" aria-label="Sommaire du briefing"><ol>${toc.map(([k, t]) => `<li><a href="#b-${k}">${esc(t)}</a></li>`).join('')}</ol></nav>
      <div>
        ${L.keyPoints?.length ? `<section class="brief-section"><div class="digest" style="margin:0"><div><h2>En une minute</h2>${L.overview ? `<p class="overview">${esc(L.overview)}</p>` : ''}</div><ul>${L.keyPoints.map((k) => `<li>${esc(k)}</li>`).join('')}</ul></div></section>` : ''}
        ${BRIEF_SECTIONS.map(([k, title]) => {
          const items = (L.briefing[k] || []).map(S).filter(Boolean);
          if (!items.length) return '';
          n = 0;
          return `<section class="brief-section" id="b-${k}"><h2>${esc(title)} <span>${items.length}</span></h2>${items.map((s) => briefItem(s, ++n)).join('')}</section>`;
        }).join('')}
        <section class="brief-section" id="b-meteo"><h2>La météo du jour</h2><div id="brief-wx" class="muted">Chargement…</div></section>
        <section class="brief-section" id="b-watch"><h2>À surveiller dans les prochaines 24 heures</h2>
          ${L.watch?.length ? `<ul class="watch-list">${L.watch.map((w) => `<li><b>${w.storyId ? `<a href="/article/${esc(w.storyId)}" data-link>${esc(w.title)}</a>` : esc(w.title)}</b><p>${esc(w.detail)}</p></li>`).join('')}</ul>` : '<p class="muted">Aucune échéance précise n\'est mentionnée par les sources de cette édition.</p>'}
        </section>
        <p class="disclose">${edition.mode === 'ia' ? 'Titres, résumés, analyses et hypothèses rédigés automatiquement par une IA à partir des seuls titres et chapôs des sources citées. Les faits sont distingués de l\'analyse et des hypothèses. Vérifiez les informations importantes auprès des sources originales.' : 'Résumés composés à partir des textes publiés par les sources citées (mode standard, sans rédaction IA).'}</p>
      </div>
    </div>
  </div>`;
  loadWeather().then((w) => {
    const el = $('#brief-wx');
    if (!el) return;
    const paris = w.france.find((c) => c.id === 'paris');
    const risks = w.france.flatMap((c) => c.days[0].risks.map((r) => ({ ...r, city: c.name })));
    el.outerHTML = `<div class="wx-hero"><div class="wx-now"><div style="display:flex;gap:16px;align-items:center">${wxIcon(paris.current?.icon || paris.days[0].icon).replace('<svg', '<svg width="64" height="64"')}<div class="temp" style="font-size:88px">${paris.current?.temp ?? paris.days[0].max}°</div></div><p class="cond">Paris · ${esc(paris.days[0].label)}, ${paris.days[0].min}° à ${paris.days[0].max}°</p></div>
      <div><ul class="risk-list">${risks.length ? risks.slice(0, 6).map((r) => `<li class="l${r.level}">${esc(r.city)} : ${esc(r.label)}</li>`).join('') : '<li>Aucun phénomène marquant prévu aujourd\'hui dans les grandes villes suivies.</li>'}</ul><p style="margin-top:12px"><a class="btn ghost" href="/meteo" data-link>Toutes les prévisions</a></p></div></div>`;
  }).catch(() => { const el = $('#brief-wx'); if (el) el.textContent = 'Météo momentanément indisponible.'; });
  setupToc();
}

function setupToc() {
  const links = $$('.toc a');
  if (!links.length || !('IntersectionObserver' in window)) return;
  const obs = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) links.forEach((a) => a.classList.toggle('active', a.getAttribute('href') === `#${e.target.id}`));
  }, { rootMargin: '-20% 0px -70% 0px' });
  $$('.brief-section[id]').forEach((s) => obs.observe(s));
  cleanup.push(() => obs.disconnect());
}

async function viewArticle(id) {
  const { story: s, related, edition } = await api(`/api/story/${encodeURIComponent(id)}`);
  document.title = `${s.title} — Le Brief`;
  main.innerHTML = `<div class="page">
    <button class="btn reader-exit" data-reader>Quitter la lecture zen</button>
    <article class="wrap enter">
      <header class="article article-head">
        ${kicker(s, `Édition du ${esc(fmtDay(s.edition_date, { day: 'numeric', month: 'long' }))}`)}
        <h1 class="hed">${esc(s.title)}</h1>
        <p class="dek">${esc(s.dek)}</p>
        <div class="meta">${confirmBadge(s)}<span>Première publication : ${esc(fmtDateTime(s.published_at))}</span><span>Importance ${Math.round(s.importance)}/10</span></div>
        <div class="article-tools">
          ${saveBtn(s, 'tool')}
          <button class="tool" data-reader aria-pressed="false"><svg viewBox="0 0 24 24"><path d="M4 5.5h7v14H4zM13 5.5h7v14h-7z"/></svg>Lecture zen</button>
          <button class="tool" data-share><svg viewBox="0 0 24 24"><path d="M10 14 20 4M14 4h6v6M18 14v5.5H4.5V6H10"/></svg>Copier le lien</button>
        </div>
      </header>
      ${s.image ? `<div class="article-fig">${img(s, 'wide', 'loading="eager"')}</div>` : ''}
      <div class="article">
        ${s.facts?.length ? `<section class="art-section"><p class="art-label facts"><span class="tag">Faits</span> Les faits essentiels</p><ul class="facts-list">${s.facts.map((f) => `<li>${esc(f)}</li>`).join('')}</ul></section>` : ''}
        ${s.why ? `<section class="art-section"><p class="art-label analysis"><span class="tag">Analyse</span> Pourquoi c'est important</p><p class="prose">${esc(s.why)}</p></section>` : ''}
        ${s.consequences ? `<section class="art-section"><p class="art-label hypo"><span class="tag">Hypothèses</span> Les conséquences possibles</p><p class="prose">${esc(s.consequences)}</p></section>` : ''}
        ${s.watch ? `<section class="art-section"><p class="art-label"><span class="tag">À surveiller</span></p><p class="prose">${esc(s.watch)}</p></section>` : ''}
        <a class="btn original" href="${esc(s.primary_url)}" target="_blank" rel="noopener noreferrer">Lire l'article original sur ${esc(s.primary_source)} <span aria-hidden="true">↗</span></a>
        <section class="sources" aria-labelledby="h-src">
          <h2 id="h-src">Sources (${s.sources.length})</h2>
          <ul>${s.sources.map((x) => `<li><span class="src-name">${esc(x.name)}${x.official ? ' · source officielle' : ''}${x.lang === 'en' ? ' · en anglais' : ''}</span><a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${esc(x.title)}</a><span class="muted" style="font:500 13px var(--sans)">${esc(fmtDateTime(x.publishedAt))}</span></li>`).join('')}</ul>
          <p class="disclose">${s.ai ? 'Titre, résumé, faits, analyse et hypothèses rédigés par une IA à partir des seuls titres et chapôs des sources ci-dessus. ' : 'Résumé repris des textes publiés par les sources citées. '}${s.source_count >= 2 ? 'Information recoupée par plusieurs rédactions.' : 'Information issue d\'une seule source à ce stade.'} Photographie : ${esc(s.image_source || s.primary_source)}.</p>
        </section>
      </div>
    </article>
    ${related.length ? `<section class="block wrap related" aria-labelledby="h-rel"><div class="section-head"><h2 id="h-rel">Dans la même rubrique</h2><a class="more" href="/rubrique/${s.category}" data-link>${esc(catName(s.category, false))} <span aria-hidden="true">→</span></a></div><div class="grid-4">${related.map((r) => card(r, { dek: false })).join('')}</div></section>` : ''}
  </div>`;
  current.story = s;
}

async function viewSection(slug) {
  const data = await api(`/api/section/${slug}`);
  const c = data.category;
  document.title = `${c.name} — Le Brief`;
  const [lead, ...rest] = data.today;
  const byDay = {};
  for (const s of data.earlier) (byDay[s.edition_date] ||= []).push(s);
  main.innerHTML = `<div class="page wrap">
    <header class="section-title enter"><p class="kicker">Rubrique · ${esc(ucfirst(fmtDay(data.edition.date, { weekday: 'long', day: 'numeric', month: 'long' })))}</p><h1>${esc(c.name)}</h1><p>${esc(c.desc)}</p></header>
    ${lead ? `<article class="card section-lead">${img(lead, 'wide', 'loading="eager"')}<div style="display:grid;gap:14px">${kicker(lead)}<h2 class="hed"><a class="stretch" href="${href(lead)}" data-link>${esc(lead.title)}</a></h2><p class="dek">${esc(lead.dek)}</p>${metaLine(lead)}</div></article>` : '<p class="muted">Pas encore d\'article dans cette rubrique aujourd\'hui.</p>'}
    <div class="grid-3">${rest.map((s) => card(s)).join('')}</div>
    ${Object.entries(byDay).map(([d, list]) => `<p class="day-label">${esc(ucfirst(fmtDay(d, { weekday: 'long', day: 'numeric', month: 'long' })))}</p><div class="grid-4">${list.slice(0, 8).map((s) => card(s, { dek: false })).join('')}</div>`).join('')}
  </div>`;
}

async function viewWeather() {
  document.title = 'Météo — Le Brief';
  main.innerHTML = `<div class="page wrap"><header class="section-title"><p class="kicker">Prévisions</p><h1>Météo</h1><p>Le temps du jour, les prévisions à 7 jours et les phénomènes à surveiller en France et dans les grandes capitales.</p></header><div class="skeleton"><div class="sk" style="height:320px"></div></div></div>`;
  const w = await loadWeather();
  const local = readLocalWx();
  const city = local || w.france.find((c) => c.id === 'paris');
  const day = (d) => ucfirst(new Date(`${d.date}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' }));
  const risks = w.france.flatMap((c) => c.days.slice(0, 3).flatMap((d, i) => d.risks.map((r) => ({ ...r, city: c.name, when: i === 0 ? 'aujourd\'hui' : i === 1 ? 'demain' : day(d) }))));
  risks.sort((a, b) => b.level - a.level);
  main.querySelector('.skeleton').outerHTML = `
    <section class="wx-hero enter" aria-label="Météo locale">
      <div class="wx-now">
        <p class="kicker">${esc(city.name)}${local ? '' : ' · <button class="tool" data-geo style="display:inline;min-height:0;text-decoration:underline">utiliser ma position</button>'}</p>
        <div style="display:flex;gap:18px;align-items:center">${wxIcon(city.current?.icon || city.days[0].icon).replace('<svg', '<svg width="84" height="84"')}<div class="temp">${city.current?.temp ?? city.days[0].max}°</div></div>
        <p class="cond">${esc(city.current?.label || city.days[0].label)} · ressenti ${city.current?.feels ?? '—'}°</p>
        <div class="stats">
          <div><span>Minimale / maximale</span><b>${city.days[0].min}° / ${city.days[0].max}°</b></div>
          <div><span>Pluie</span><b>${city.days[0].precip} mm${city.days[0].rainProb != null ? ` · ${city.days[0].rainProb} %` : ''}</b></div>
          <div><span>Vent</span><b>${city.current?.wind ?? '—'} km/h</b></div>
          <div><span>Rafales max.</span><b>${city.days[0].gust} km/h</b></div>
          <div><span>Humidité</span><b>${city.current?.humidity ?? '—'} %</b></div>
          <div><span>Indice UV</span><b>${city.days[0].uv ?? '—'}</b></div>
        </div>
      </div>
      <div class="wx-days" aria-label="Prévisions sur 7 jours">${city.days.map((d) => `<div class="wx-day"><span class="d">${esc(day(d))}</span>${wxIcon(d.icon)}<span class="t">${d.max}° <span>${d.min}°</span></span><span class="p">${d.precip} mm</span>${d.risks.length ? `<span class="risk-dot l${Math.max(...d.risks.map((r) => r.level))}" title="${esc(d.risks.map((r) => r.label).join(', '))}"></span>` : ''}<span class="sr">${esc(d.label)}</span></div>`).join('')}</div>
    </section>

    <section class="block" aria-labelledby="h-map">
      <div class="section-head"><h2 id="h-map">La France aujourd'hui</h2></div>
      <div class="wx-map-wrap">
        ${franceMap(w.france, wxIcon)}
        <div>
          <p class="art-label hypo"><span class="tag">Risques</span> Phénomènes à surveiller (3 jours)</p>
          <ul class="risk-list">${risks.length ? risks.slice(0, 10).map((r) => `<li class="l${r.level}"><span><b>${esc(r.city)}</b>, ${esc(r.when)} : ${esc(r.label)}</span></li>`).join('') : '<li>Aucun phénomène marquant prévu dans les villes suivies.</li>'}</ul>
          <p class="disclose">Indicateurs calculés à partir des prévisions numériques (vent, pluie, orages, neige, chaleur, froid). Ils ne remplacent pas la <a href="https://vigilance.meteofrance.fr/" target="_blank" rel="noopener noreferrer" style="text-decoration:underline">vigilance officielle de Météo-France</a>.</p>
        </div>
      </div>
    </section>

    <section class="block" aria-labelledby="h-fr"><div class="section-head"><h2 id="h-fr">Prévisions en France</h2></div>${wxTable(w.france, 4)}</section>
    <section class="block" aria-labelledby="h-world"><div class="section-head"><h2 id="h-world">Les grandes capitales</h2></div>${wxTable(w.world, 4)}</section>
    <p class="disclose">Données : Open-Meteo, mises à jour ${esc(ago(w.updatedAt))}${w.stale ? ' (service momentanément indisponible : dernières données connues)' : ''}.</p>`;
}

function wxTable(cities, days) {
  const heads = cities[0].days.slice(0, days).map((d, i) => (i === 0 ? 'Aujourd\'hui' : i === 1 ? 'Demain' : ucfirst(new Date(`${d.date}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'long' }))));
  return `<div class="table-scroll"><table class="wx-table"><thead><tr><th>Ville</th><th class="num">Maintenant</th>${heads.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>
    ${cities.map((c) => `<tr><td>${esc(c.name)}</td><td class="num">${c.current ? `${c.current.temp}°` : '—'}</td>${c.days.slice(0, days).map((d) => `<td title="${esc(d.label)}">${wxIcon(d.icon)} ${d.min}° / <b>${d.max}°</b></td>`).join('')}</tr>`).join('')}
  </tbody></table></div>`;
}

async function viewArchives() {
  document.title = 'Archives — Le Brief';
  const { editions } = await api('/api/editions');
  let month = '';
  main.innerHTML = `<div class="page wrap">
    <header class="section-title enter"><p class="kicker">Historique</p><h1>Les éditions</h1><p>Chaque matin, l'édition est archivée telle qu'elle a été publiée : sa une, son briefing et toutes ses sources.</p></header>
    ${editions.length ? `<div class="archive-list">${editions.map((e) => {
      const m = fmtDay(e.date, { month: 'long', year: 'numeric' });
      const head = m !== month ? `<p class="month">${esc(ucfirst(m))}</p>` : '';
      month = m;
      return `${head}<article class="card archive-card">${img({ image: e.lead_image, category: 'politique', image_source: '' }, '')}<p class="num">Édition n°${e.number} · ${e.story_count} articles${e.mode === 'ia' ? '' : ' · standard'}</p><h2 class="date"><a class="stretch" href="/edition/${e.date}" data-link>${esc(fmtDay(e.date, { weekday: 'long', day: 'numeric', month: 'long' }))}</a></h2><p class="dek" style="font-size:16px">${esc(e.lead_title || '')}</p></article>`;
    }).join('')}</div>` : '<div class="empty"><h2>Aucune édition archivée</h2></div>'}
  </div>`;
  $$('.archive-card .credit').forEach((c) => c.remove());
}

async function viewSearch(params) {
  const q = params.get('q') || '';
  const cat = params.get('cat') || '';
  document.title = q ? `« ${q} » — Recherche — Le Brief` : 'Recherche — Le Brief';
  main.innerHTML = `<div class="page wrap search-page">
    <header class="section-title"><p class="kicker">Recherche</p><h1>Toutes les actualités</h1></header>
    <form id="search-page-form" role="search">
      <label class="sr" for="sp-q">Mots-clés</label><input id="sp-q" name="q" type="search" value="${esc(q)}" placeholder="Ex. : BCE taux, Ukraine, OpenAI…">
      <label class="sr" for="sp-cat">Rubrique</label><select id="sp-cat" name="cat"><option value="">Toutes les rubriques</option>${META.categories.map((c) => `<option value="${c.slug}" ${c.slug === cat ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
      <button class="btn" type="submit">Rechercher</button>
    </form>
    <p class="muted" style="font:500 14px var(--sans)">Recherche sans accents ni majuscules, avec les sigles courants (IA, UE, BCE, Fed, OTAN…), dans toutes les éditions archivées.</p>
    <div id="results"></div>
  </div>`;
  $('#search-page-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    navigate(`/recherche?${new URLSearchParams([...fd].filter(([, v]) => v))}`);
  });
  if (!q) return;
  const { results } = await api(`/api/search?${new URLSearchParams({ q, cat })}`);
  $('#results').innerHTML = results.length
    ? `<p class="day-label">${results.length} résultat${results.length > 1 ? 's' : ''}</p>${results.map((s) => `<article class="card result"><div style="display:grid;gap:10px">${kicker(s, esc(fmtDay(s.edition_date, { day: 'numeric', month: 'short', year: 'numeric' })))}<h2 class="hed"><a class="stretch" href="${href(s)}" data-link>${esc(s.title)}</a></h2><p class="dek" style="font-size:16.5px">${highlight(s.snippet || s.dek)}</p>${metaLine(s, false)}</div>${img(s)}</article>`).join('')}`
    : `<div class="empty"><h2>Aucun résultat</h2><p>Essayez un mot plus général, ou une autre rubrique.</p></div>`;
}
const highlight = (t) => esc(t).replace(/\[\[/g, '<mark>').replace(/\]\]/g, '</mark>');

function viewFavorites() {
  document.title = 'Mes favoris — Le Brief';
  const list = Object.values(favs.all()).sort((a, b) => b.savedAt - a.savedAt);
  main.innerHTML = `<div class="page wrap">
    <header class="section-title enter"><p class="kicker">Ma sélection</p><h1>Mes favoris</h1><p>Les articles que vous avez sauvegardés, conservés sur cet appareil.</p></header>
    ${list.length ? `<div class="grid-3">${list.map((s) => `<div>${card({ ...s, source_count: 1, sources: [] }, { dek: true })}${saveBtn(s)}</div>`).join('')}</div>` : '<div class="empty"><h2>Aucun favori pour l\'instant</h2><p>Utilisez « Sauvegarder » sur un article ou dans le briefing pour le retrouver ici.</p><a class="btn" href="/briefing" data-link>Ouvrir le Briefing de 7h</a></div>'}
  </div>`;
  $$('.card .conf', main).forEach((c) => c.remove());
}

async function viewMethod() {
  document.title = 'Méthode & sources — Le Brief';
  const st = await api('/api/status');
  main.innerHTML = `<div class="page wrap">
    <header class="section-title enter"><p class="kicker">Transparence</p><h1>Méthode &amp; sources</h1><p>Comment Le Brief sélectionne, hiérarchise et résume l'actualité.</p></header>
    <div class="method">
      <div>
        <h2>Chaque matin à 7h00</h2>
        <ol>
          <li>Les flux RSS et API de ${META.sources.length} sources sont interrogés : médias de référence, agences via leurs diffuseurs, institutions (BCE, Fed, Conseil de l'UE, ONU, NASA, Inserm) et revues scientifiques.</li>
          <li>Les articles de plus de 36 heures sont écartés ; les dates incohérentes sont corrigées.</li>
          <li>Les articles qui traitent du même événement sont regroupés : un sujet repris par plusieurs rédactions indépendantes est jugé mieux confirmé et plus important.</li>
          <li>Les sujets sont classés par importance (portée, conséquences, couverture, présence en une), pas par ordre de publication.</li>
          <li>${st.ai ? `Une IA (${esc(st.model)}) rédige titres et résumés originaux en français à partir des seuls titres et chapôs des sources, en séparant faits, analyse et hypothèses. Elle a pour consigne de ne jamais ajouter d'information.` : 'Les résumés reprennent les chapôs publiés par les sources (rédaction IA non configurée sur ce serveur).'}</li>
          <li>Les photographies proviennent des flux et pages de partage des médias, avec mention de la source. Chaque article renvoie vers ses sources originales.</li>
          <li>L'édition est archivée. Une veille toutes les 30 minutes signale les événements majeurs repris par au moins 4 rédactions.</li>
        </ol>
        <h2>Ce que Le Brief ne fait pas</h2>
        <p>Il ne republie pas les articles des médias, n'invente aucune information et ne remplace pas la lecture des sources : il vous aide à savoir quoi lire.</p>
        <h2>Prochaine édition</h2>
        <p>${esc(ucfirst(st.nextRun))}.${st.latest ? ` Dernière édition : n°${st.latest.number}, ${esc(fmtDateTime(st.latest.generatedAt))} (${st.latest.stats.durationSec} s, ${st.latest.stats.items} articles analysés).` : ''}</p>
        <p style="margin-top:16px"><button class="btn ghost" data-refresh>Actualiser l'édition maintenant</button></p>
      </div>
      <div>
        <h2>État des sources</h2>
        <div class="table-scroll"><table class="feed-table"><thead><tr><th>Source</th><th>Articles</th><th>État</th></tr></thead><tbody>
        ${st.feeds.map((f) => `<tr><td>${esc(f.source)}</td><td>${f.items}</td><td class="${f.ok ? 'ok' : 'ko'}">${f.ok ? 'Disponible' : `Indisponible${f.error ? ` (${esc(f.error)})` : ''}`}</td></tr>`).join('')}
        </tbody></table></div>
      </div>
    </div>
  </div>`;
}

// ---------- Routeur ----------
const routes = [
  [/^\/$/, () => viewHome()],
  [/^\/edition\/(\d{4}-\d{2}-\d{2})$/, (m) => viewHome(m[1])],
  [/^\/briefing\/?$/, () => viewBriefing()],
  [/^\/briefing\/(\d{4}-\d{2}-\d{2})$/, (m) => viewBriefing(m[1])],
  [/^\/article\/([\w-]+)$/, (m) => viewArticle(m[1])],
  [/^\/rubrique\/([a-z]+)$/, (m) => viewSection(m[1])],
  [/^\/meteo$/, () => viewWeather()],
  [/^\/archives$/, () => viewArchives()],
  [/^\/recherche$/, (m, p) => viewSearch(p)],
  [/^\/favoris$/, () => viewFavorites()],
  [/^\/methode$/, () => viewMethod()],
];
const current = { path: null, story: null };
let cleanup = [];

async function render() {
  cleanup.forEach((f) => f());
  cleanup = [];
  document.body.classList.remove('reader');
  current.story = null;
  const { pathname, search } = here();
  current.path = pathname;
  const linkPath = (a) => { const h = a.getAttribute('href'); return h.startsWith('#') ? pathOfHash(h.slice(1)) : h; };
  $$('.nav a').forEach((a) => a.setAttribute('aria-current', linkPath(a) === pathname || (pathname.startsWith('/briefing') && linkPath(a) === '/briefing') ? 'page' : 'false'));
  const route = routes.find(([re]) => re.test(pathname));
  if (!route) {
    main.innerHTML = '<div class="wrap empty"><h2>Page introuvable</h2><a class="btn" href="/" data-link>Revenir à la une</a></div>';
    return;
  }
  main.innerHTML = '<div class="page wrap"><div class="skeleton"><div class="sk" style="height:46px;width:60%"></div><div class="sk" style="height:420px"></div><div class="sk" style="height:22px;width:80%"></div></div></div>';
  try {
    await route[1](pathname.match(route[0]), new URLSearchParams(search));
    markImages();
    enhance();
    $('#progress').style.transform = 'scaleX(0)';
  } catch (e) {
    if (e.status === 404 && (pathname === '/' || pathname.startsWith('/briefing'))) main.innerHTML = waitingView(e);
    else main.innerHTML = `<div class="wrap empty"><h2>Impossible d'afficher cette page</h2><p>${esc(e.message)}</p><a class="btn" href="/" data-link>Revenir à la une</a></div>`;
  }
}

function navigate(url, replace = false) {
  if (SNAP) {
    const u = new URL(url, 'http://local');
    if (u.pathname === '/recherche') snapQuery = { q: u.searchParams.get('q') || '', cat: u.searchParams.get('cat') || '' };
    const h = hashOf(url);
    if (location.hash.slice(1) === h) render().then(() => window.scrollTo({ top: 0 }));
    else location.hash = h;
    return;
  }
  history[replace ? 'replaceState' : 'pushState']({}, '', url);
  render().then(() => { if (!url.includes('#')) window.scrollTo({ top: 0 }); else $(url.slice(url.indexOf('#')))?.scrollIntoView(); });
}

// ---------- Mouvement : apparitions, compteurs, projecteur ----------
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const revealIO = 'IntersectionObserver' in window ? new IntersectionObserver((entries) => {
  entries.forEach((en) => { if (en.isIntersecting) { en.target.classList.add('in'); revealIO.unobserve(en.target); } });
}, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 }) : null;
function enhance() {
  if (revealIO && !calm) {
    const groups = ['.grid-3', '.grid-4', '.cat-block .list', '.archive-list', '.watch-list', '.wx-days'];
    $$('.block .section-head, .cat-block .card-main, .digest, .notmiss .section-head, .teaser, .b-item, .result, .section-lead, .art-section, .sources, .risk-list li, .table-scroll').forEach((el) => { el.classList.add('reveal'); revealIO.observe(el); });
    groups.forEach((g) => $$(g).forEach((box) => [...box.children].forEach((el, i) => { el.classList.add('reveal'); el.style.setProperty('--d', `${Math.min(i, 8) * 70}ms`); revealIO.observe(el); })));
  }
  $$('.brief-hero .facts-row b').forEach((b) => {
    const m = b.textContent.match(/^(\d+)(.*)$/);
    if (!m || calm) return;
    const end = +m[1], rest = m[2], t0 = performance.now(), dur = 1100;
    const step = (t) => { const k = Math.min(1, (t - t0) / dur); b.textContent = Math.round(end * (1 - (1 - k) ** 3)) + rest; if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  });
  const lead = $('.lead');
  if (lead) lead.addEventListener('pointermove', (e) => {
    const r = lead.getBoundingClientRect();
    lead.style.setProperty('--mx', `${e.clientX - r.left}px`);
    lead.style.setProperty('--my', `${e.clientY - r.top}px`);
  });
}

// Bandeau « En continu »
async function ticker() {
  try {
    const { edition, stories } = await loadEdition();
    const L = edition.layout;
    const ids = [...new Set([L.lead, ...L.top5, ...L.notMiss, ...Object.values(stories).sort((a, b) => a.rank - b.rank).map((s) => s.id)])].slice(0, 18);
    const items = ids.map((id) => stories[id]).filter(Boolean).map((s) => `<a href="${href(s)}" data-link><b>${esc(catName(s.category))}</b>${esc(s.title)}</a>`).join('');
    if (!items) return;
    const move = $('#ticker-move');
    move.innerHTML = items + items.replace(/<a /g, '<a tabindex="-1" aria-hidden="true" ');
    move.style.setProperty('--tick-dur', `${Math.max(60, ids.length * 7)}s`);
    $('#ticker').hidden = false;
  } catch { /* pas encore d'édition */ }
}
$('#ticker-pause').addEventListener('click', (e) => {
  const btn = e.currentTarget;
  const on = $('#ticker').classList.toggle('paused');
  btn.setAttribute('aria-pressed', on);
  btn.setAttribute('aria-label', on ? 'Reprendre le défilement' : 'Mettre le défilement en pause');
  btn.innerHTML = on ? '<svg viewBox="0 0 24 24"><path d="M7 5l12 7-12 7z"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M8 5v14M16 5v14"/></svg>';
});

// Horloge de Paris
function tickClock() {
  $('#clock').textContent = new Date().toLocaleTimeString('fr-FR', { timeZone: TZ, hour: '2-digit', minute: '2-digit', second: '2-digit' });
}
tickClock();
setInterval(tickClock, 1000);

function markImages() {
  $$('.fig img').forEach((i) => {
    if (i.complete && i.naturalWidth) i.classList.add('loaded');
  });
}
document.addEventListener('load', (e) => { if (e.target.tagName === 'IMG') e.target.classList.add('loaded'); }, true);
document.addEventListener('error', (e) => {
  const t = e.target;
  if (t.tagName === 'IMG' && t.closest('.fig')) {
    const fig = t.closest('.fig');
    fig.classList.add('fig-blank');
    fig.innerHTML = '<span>Le Brief</span>';
  }
}, true);

// ---------- Interactions globales ----------
document.addEventListener('click', async (e) => {
  if (SNAP) {
    const h = e.target.closest('a[href^="#"]');
    if (h) {
      const id = h.getAttribute('href').slice(1);
      if ($('#search-dialog').open) $('#search-dialog').close();
      if (!ROUTE_HASH.test(id)) { e.preventDefault(); document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' }); }
      return;
    }
  }
  const a = e.target.closest('a[href]');
  if (a && a.origin === location.origin && !a.target && !a.hasAttribute('download') && !e.metaKey && !e.ctrlKey && !e.shiftKey && !a.pathname.startsWith('/api') && !a.pathname.startsWith('/img')) {
    if (a.pathname === location.pathname && a.hash) return;
    e.preventDefault();
    $('#search-dialog').open && $('#search-dialog').close();
    navigate(a.pathname + a.search + a.hash);
    return;
  }
  const fav = e.target.closest('[data-fav]');
  if (fav) {
    const id = fav.dataset.fav;
    let s = current.story?.id === id ? current.story : null;
    if (!s) {
      for (const p of editionCache.values()) { const d = await p.catch(() => null); if (d?.stories[id]) { s = d.stories[id]; break; } }
    }
    s ||= favs.all()[id];
    if (!s) return;
    const on = favs.toggle(s);
    $$(`[data-fav="${CSS.escape(id)}"]`).forEach((b) => { b.setAttribute('aria-pressed', on); const t = b.querySelector('span'); if (t) t.textContent = on ? 'Sauvegardé' : 'Sauvegarder'; });
    toast(on ? 'Article ajouté à vos favoris.' : 'Article retiré de vos favoris.');
    return;
  }
  if (e.target.closest('[data-reader]')) {
    const on = document.body.classList.toggle('reader');
    $$('[data-reader].tool').forEach((b) => b.setAttribute('aria-pressed', on));
    window.scrollTo({ top: 0 });
    return;
  }
  if (e.target.closest('[data-share]')) {
    try { await navigator.clipboard.writeText(location.href); toast('Lien copié.'); } catch { toast(location.href); }
    return;
  }
  if (e.target.closest('[data-refresh]')) return refresh();
  if (e.target.closest('[data-geo]')) return useGeolocation();
});

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove('show'), 3200);
}

// Barre de progression de lecture
addEventListener('scroll', () => {
  if (!/^\/(article|briefing)/.test(here().pathname)) return;
  const h = document.documentElement.scrollHeight - innerHeight;
  $('#progress').style.transform = `scaleX(${h > 0 ? Math.min(1, scrollY / h) : 0})`;
}, { passive: true });

// Thème
$('#btn-theme').addEventListener('click', () => {
  const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem('lb-theme-v2', t); } catch { /* stockage indisponible */ }
});

// Recherche instantanée
const dlg = $('#search-dialog');
const sInput = $('#search-input');
$('#btn-search').addEventListener('click', () => { dlg.showModal(); sInput.focus(); });
addEventListener('keydown', (e) => {
  if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); dlg.showModal(); sInput.focus(); }
});
dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
let sTimer;
sInput.addEventListener('input', () => {
  clearTimeout(sTimer);
  const q = sInput.value.trim();
  if (q.length < 2) { $('#search-live').innerHTML = ''; return; }
  sTimer = setTimeout(async () => {
    try {
      snapQuery = { q, cat: '' };
      const { results } = await api(`/api/search?q=${encodeURIComponent(q)}`);
      $('#search-live').innerHTML = results.length
        ? results.slice(0, 8).map((s) => `<a href="${href(s)}">${kicker(s, esc(fmtDay(s.edition_date, { day: 'numeric', month: 'short' })))}<h3 class="hed">${esc(s.title)}</h3><p>${highlight(s.snippet || s.dek)}</p></a>`).join('') + `<a class="hint" href="/recherche?q=${encodeURIComponent(q)}">Voir tous les résultats →</a>`
        : '<p class="hint">Aucun résultat pour cette recherche.</p>';
    } catch { $('#search-live').innerHTML = '<p class="hint">Recherche indisponible.</p>'; }
  }, 180);
});
$('#search-form').addEventListener('submit', (e) => {
  e.preventDefault();
  dlg.close();
  navigate(`/recherche?q=${encodeURIComponent(sInput.value.trim())}`);
});

// Newsletter
$('#newsletter-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = $('#nl-msg');
  const email = $('#nl-email').value.trim();
  msg.className = 'form-msg';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { msg.textContent = 'Saisissez une adresse e-mail valide.'; msg.classList.add('err'); return; }
  try {
    const r = await api('/api/newsletter', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email }) });
    msg.textContent = {
      'confirmation-envoyee': 'Presque fini : confirmez votre inscription grâce à l\'e-mail que nous venons d\'envoyer.',
      'deja-inscrit': 'Cette adresse reçoit déjà le Briefing de 7h.',
      'enregistre-sans-envoi': 'Inscription enregistrée. L\'envoi des e-mails n\'est pas encore configuré sur ce serveur.',
    }[r.status] || 'Inscription enregistrée.';
    e.target.reset();
  } catch (err) { msg.textContent = err.message; msg.classList.add('err'); }
});

// Notifications push
async function setupPush() {
  const btn = $('#btn-notify');
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) { btn.hidden = true; return; }
  const reg = await navigator.serviceWorker.register('/sw.js');
  const sub = await reg.pushManager.getSubscription();
  btn.setAttribute('aria-pressed', Boolean(sub));
  btn.addEventListener('click', async () => {
    const existing = await reg.pushManager.getSubscription();
    if (existing) {
      await api('/api/push/unsubscribe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: existing.endpoint }) }).catch(() => {});
      await existing.unsubscribe();
      btn.setAttribute('aria-pressed', 'false');
      return toast('Alertes désactivées.');
    }
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') return toast('Notifications refusées par le navigateur.');
      const { key } = await api('/api/push/key');
      const s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64(key) });
      await api('/api/push/subscribe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(s) });
      btn.setAttribute('aria-pressed', 'true');
      toast('Alertes activées : édition de 7h et événements majeurs.');
    } catch { toast('Impossible d\'activer les alertes sur ce navigateur.'); }
  });
}
function urlB64(b) {
  const p = '='.repeat((4 - (b.length % 4)) % 4);
  const raw = atob((b + p).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

// Statut de l'édition et actualisation manuelle
let lastGenerated = null;
let pollTimer;
async function pollStatus() {
  clearTimeout(pollTimer);
  try {
    const st = await api('/api/status');
    const el = $('#edition-status');
    el.className = 'status';
    if (st.running) {
      el.classList.add('running');
      el.innerHTML = `<span class="dot"></span><span>Actualisation en cours : ${esc(st.step || '…')}</span>`;
    } else if (st.latest) {
      const old = Date.now() - new Date(st.latest.generatedAt).getTime() > 26 * 3600e3;
      if (old) el.classList.add('stale');
      el.innerHTML = `<span class="dot"></span><span>Édition n°${st.latest.number} · mise à jour à ${fmtTime(st.latest.generatedAt)}${old ? ` (${ago(st.latest.generatedAt)})` : ''}</span> <button data-refresh>Actualiser</button>`;
      if (lastGenerated && lastGenerated !== st.latest.generatedAt) {
        editionCache = new Map();
        toast('Nouvelle édition publiée.');
        if (/^\/($|briefing|rubrique)/.test(location.pathname)) render();
        ticker();
      }
      lastGenerated = st.latest.generatedAt;
    } else {
      el.innerHTML = `<span class="dot"></span><span>${st.lastError ? esc(st.lastError) : 'En attente de la première édition'}</span>`;
    }
    if (st.running && /^\/($|briefing)/.test(location.pathname) && main.querySelector('.waiting')) render();
    pollTimer = setTimeout(pollStatus, st.running ? 3000 : 60000);
  } catch {
    pollTimer = setTimeout(pollStatus, 30000);
  }
}
async function refresh() {
  try {
    const st = await api('/api/status');
    const headers = {};
    if (st.refreshProtected) {
      const tok = prompt('Jeton d\'administration :');
      if (!tok) return;
      headers['x-admin-token'] = tok;
    }
    await api('/api/refresh', { method: 'POST', headers });
    toast('Actualisation lancée : collecte des sources en cours.');
    lastGenerated ||= st.latest?.generatedAt || 'none';
    pollStatus();
  } catch (e) { toast(e.message); }
}

// Météo de l'en-tête
async function headerWeather() {
  try {
    const local = readLocalWx();
    const w = await loadWeather();
    const c = local || w.france.find((x) => x.id === 'paris');
    $('#weather-mini').innerHTML = `${wxIcon(c.current?.icon || c.days[0].icon)}<span>${esc(c.name === 'Votre position' ? 'Chez vous' : c.name)} ${c.current?.temp ?? c.days[0].max}°</span>`;
    $('#weather-mini').setAttribute('aria-label', `Météo ${c.name} : ${c.current?.temp ?? ''} degrés, ${c.current?.label || ''}`);
  } catch { $('#weather-mini').textContent = 'Météo'; }
}
function useGeolocation() {
  if (!navigator.geolocation) return toast('Géolocalisation indisponible.');
  navigator.geolocation.getCurrentPosition(async (p) => {
    try {
      const w = await api(`/api/weather/local?lat=${p.coords.latitude.toFixed(2)}&lon=${p.coords.longitude.toFixed(2)}`);
      sessionStorage.setItem('lb-local-wx', JSON.stringify(w));
      headerWeather();
      if (location.pathname === '/meteo') render();
    } catch { toast('Météo locale indisponible.'); }
  }, () => toast('Position refusée : la météo reste celle de Paris.'), { maximumAge: 3600e3, timeout: 8000 });
}

// Alerte en bandeau
async function alertBar() {
  try {
    const { alerts } = await loadEdition();
    const a = alerts?.[0];
    $('#alert-bar').innerHTML = a ? `<div class="alert"><div class="wrap"><strong>Alerte</strong><span><a href="${esc(a.url)}" target="_blank" rel="noopener noreferrer">${esc(a.title)}</a> · ${a.source_count} rédactions · ${ago(a.created_at)}</span></div></div>` : '';
  } catch { /* pas d'édition */ }
}

function snapStatus() {
  const e = SNAPDATA.edition.edition;
  $('#edition-status').innerHTML = `<span class="dot"></span><span>Édition n°${e.number} · mise à jour à ${fmtTime(e.generated_at)}</span>`;
}

// ---------- Démarrage ----------
(async function init() {
  $('#today-date').textContent = new Date().toLocaleDateString('fr-FR', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  META = await api('/api/meta').catch(() => META);
  $('#nav').innerHTML = `<a href="/" data-link>La Une</a><a href="/briefing" class="nav-brief" data-link>Le Briefing de 7h</a>${META.categories.map((c) => `<a href="/rubrique/${c.slug}" data-link>${esc(c.short)}</a>`).join('')}<a href="/meteo" data-link>Météo</a><a href="/archives" data-link>Archives</a>`;
  $('#foot-sources').textContent = `Sources : ${META.sources.join(', ')}. Les contenus restent la propriété de leurs éditeurs ; Le Brief en propose des résumés et renvoie vers les articles originaux. Météo : Open-Meteo.`;
  updateFavCount();
  if (SNAP) addEventListener('hashchange', () => { if (ROUTE_HASH.test(location.hash.slice(1)) || !location.hash) render().then(() => window.scrollTo({ top: 0 })); });
  else addEventListener('popstate', render);
  await render();
  if (SNAP) snapStatus();
  else pollStatus();
  headerWeather();
  alertBar();
  ticker();
  if (SNAP) $('#btn-notify').hidden = true;
  else setupPush().catch(() => { $('#btn-notify').hidden = true; });
  const nl = new URLSearchParams(location.search).get('newsletter');
  if (nl) toast({ confirmee: 'Inscription confirmée : rendez-vous demain à 7h.', desinscrit: 'Vous êtes désinscrit de la newsletter.', invalide: 'Lien de confirmation invalide ou expiré.' }[nl] || '');
})();
