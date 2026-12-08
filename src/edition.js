// Fabrication d'une édition : collecte → dédoublonnage → hiérarchie → rédaction → images → mise en page → archivage.
import { EventEmitter } from 'node:events';
import { CATEGORY_SLUGS, config } from './config.js';
import { aiEnabled, editorialSelection, writeDigest, writeStories } from './ai.js';
import { clusterItems } from './cluster.js';
import { getEdition, saveEdition } from './db.js';
import { collect } from './feeds.js';
import { fillMissingImages } from './images.js';
import { log, normalizeText, parisDate, shortId, splitSentences, truncate } from './util.js';

export const events = new EventEmitter();
export const state = { running: false, step: null, startedAt: null, lastError: null, lastFinishedAt: null };

const step = (s) => { state.step = s; log(`Édition : ${s}`); events.emit('progress', s); };

const FUTURE_BASE = '(demain|dans la journée|attendue?s? (ce|cette|demain)|doit (se tenir|être (voté|annoncé|présenté))|se réunira|votera|vote solennel prévu|verdict attendu|rendra sa décision)';
const futureRe = () => {
  const day = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long' }).format(new Date());
  return new RegExp(`\\b(${FUTURE_BASE}|ce ${day}( soir| après-midi)?)\\b`, 'i');
};

function scopeOf(cat, text) {
  if (cat === 'politique' || cat === 'france') return 'france';
  return /\b(france|francais|francaise|paris|macron|matignon|elysee|assemblee nationale)\b/.test(normalizeText(text)) ? 'france' : 'monde';
}

function buildStory(date, clusters, { category, scope, importance }) {
  const members = clusters.flatMap((c) => c.members);
  const lead = clusters[0].lead;
  const bySource = new Map();
  for (const m of members) {
    const prev = bySource.get(m.source);
    if (!prev || (m.lang === 'fr' && prev.lang !== 'fr')) bySource.set(m.source, m);
  }
  const sources = [...bySource.values()].map((m) => ({ name: m.source, url: m.url, title: m.title, publishedAt: m.publishedAt, official: m.official, lang: m.lang }));
  const imgMember = members.find((m) => m.image && m.lang === 'fr') || members.find((m) => m.image);
  const dates = members.map((m) => m.publishedAt).filter(Boolean).sort();
  const text = members.map((m) => `${m.title} ${m.description}`).join(' ');
  const cat = category || clusters[0].category;
  return {
    id: `${date.replaceAll('-', '')}-${shortId(lead.url)}`,
    category: cat,
    scope: scope || scopeOf(cat, text),
    importance,
    score: Math.max(...clusters.map((c) => c.score)),
    title: lead.title,
    dek: '',
    facts: [],
    keywords: [],
    sources,
    sourceNames: sources.map((s) => s.name),
    members,
    lead,
    primaryUrl: lead.url,
    primarySource: lead.source,
    image: imgMember?.image || null,
    imageSource: imgMember?.source || null,
    publishedAt: dates[0] || null,
    lang: lead.lang,
    ai: false,
  };
}

/** Rédaction de repli (sans IA) : uniquement les textes des sources, cités et attribués. */
function standardWrite(s) {
  const descs = s.members.filter((m) => m.description).sort((a, b) => (b.lang === 'fr') - (a.lang === 'fr'));
  const leadDesc = descs[0]?.description || '';
  s.dek = truncate(leadDesc, 340) || 'Résumé indisponible : consultez l\'article original.';
  const facts = [];
  for (const m of descs) {
    const sent = splitSentences(m.description)[0];
    if (sent && !facts.some((f) => f.text === sent)) facts.push({ text: sent, source: m.source });
    if (facts.length >= 3) break;
  }
  s.facts = facts.map((f) => `${truncate(f.text, 220)} (${f.source})`);
  s.why = null;
  s.consequences = null;
  const FUTURE = futureRe();
  const w = s.members.filter((m) => m.lang === 'fr').map((m) => `${m.title}. ${m.description}`).join(' ');
  const hit = splitSentences(w).find((x) => FUTURE.test(x) && !/(lundi|dimanche|samedi) \d+ /.test(x));
  s.watch = hit ? truncate(hit, 200) : null;
}

function heuristicSelection(clusters) {
  const picked = new Set();
  const perCat = Object.fromEntries(CATEGORY_SLUGS.map((c) => [c, 0]));
  // Plancher de 7 sujets par rubrique, puis remplissage par score (plafond 16 par rubrique).
  for (const c of clusters) if (perCat[c.category] < 7) { picked.add(c); perCat[c.category]++; }
  for (const c of clusters) {
    if (picked.size >= 96) break;
    if (picked.has(c) || perCat[c.category] >= 16) continue;
    picked.add(c);
    perCat[c.category]++;
  }
  return finalize([...picked].sort((a, b) => b.score - a.score));
}
function finalize(picked) {
  const max = Math.max(...picked.map((c) => c.score), 1);
  return picked.map((c) => ({ ids: [c.cid], category: c.category, importance: Math.max(1, Math.round((c.score / max) * 10)) }));
}

function layout(stories, digest) {
  const used = new Set();
  const take = (arr, n, mark = true) => {
    const out = arr.filter((s) => !used.has(s.id)).slice(0, n);
    if (mark) out.forEach((s) => used.add(s.id));
    return out.map((s) => s.id);
  };
  const withImg = stories.slice(0, 4).find((s) => s.image) || stories[0];
  const lead = withImg.id;
  used.add(lead);
  const top5 = take(stories, 5);
  const inCat = (...cats) => stories.filter((s) => cats.includes(s.category));

  // Le Briefing de 7h : le monde d'abord, puis chaque grande famille d'informations, sans doublon.
  const bUsed = new Set();
  const btake = (arr, n) => {
    const out = arr.filter((s) => !bUsed.has(s.id)).slice(0, n);
    out.forEach((s) => bUsed.add(s.id));
    return out.map((s) => s.id);
  };
  const briefing = {
    world: btake(stories, 10),
    france: btake(stories.filter((s) => s.scope === 'france' || ['france', 'politique'].includes(s.category)), 5),
    geo: btake(inCat('international'), 5),
    ia: btake(inCat('tech'), 5),
    eco: btake(inCat('economie'), 5),
  };

  const sections = Object.fromEntries(CATEGORY_SLUGS.map((c) => [c, inCat(c).map((s) => s.id)]));
  // « À ne pas manquer » : des sujets forts, hors une, en variant les rubriques.
  const notMiss = [];
  const seenCat = new Set();
  for (const s of stories.slice(6, 60)) {
    if (used.has(s.id) || seenCat.has(s.category) || !s.image) continue;
    notMiss.push(s.id);
    seenCat.add(s.category);
    if (notMiss.length === 4) break;
  }
  notMiss.forEach((id) => used.add(id));
  const secondary = take(stories, 9, false);

  const byId = new Map(stories.map((s) => [s.id, s]));
  const keyPoints = digest?.retenir?.length
    ? digest.retenir
    : [lead, ...top5].slice(0, 5).map((id) => truncate(splitSentences(byId.get(id).dek)[0] || byId.get(id).title, 200));
  const watch = digest?.a_surveiller?.length
    ? digest.a_surveiller.map((w) => ({ title: w.titre, detail: w.detail, storyId: byId.has(w.story_id) ? w.story_id : null }))
    : stories.filter((s) => s.watch).slice(0, 5).map((s) => ({ title: s.title, detail: s.watch, storyId: s.id }));

  return { lead, top5, secondary, notMiss, sections, briefing, keyPoints, overview: digest?.synthese || null, watch };
}

/**
 * Génère (ou régénère) l'édition du jour.
 * @param {'planifiee'|'manuelle'|'demarrage'} trigger
 */
export async function generateEdition(trigger = 'manuelle') {
  if (state.running) throw new Error('Une actualisation est déjà en cours.');
  Object.assign(state, { running: true, startedAt: new Date().toISOString(), lastError: null });
  events.emit('start', trigger);
  const t0 = Date.now();
  const date = parisDate();
  try {
    step('collecte des sources');
    const { items, stats } = await collect();
    if (stats.feedsOk < Math.ceil(stats.feedsTotal * 0.3) || items.length < 40) {
      throw new Error(`Trop peu de sources disponibles (${stats.feedsOk}/${stats.feedsTotal}) : l'édition précédente est conservée.`);
    }

    step(`dédoublonnage de ${items.length} articles`);
    const clusters = clusterItems(items).sort((a, b) => b.score - a.score);
    const byCid = new Map(clusters.map((c) => [c.cid, c]));

    let mode = 'standard';
    let selection = null;
    const aiErrors = [];
    if (aiEnabled()) {
      step('sélection éditoriale (IA)');
      try {
        selection = await editorialSelection(clusters, date);
        mode = 'ia';
      } catch (e) {
        aiErrors.push(`sélection : ${e.message}`);
        log('Sélection IA indisponible, repli heuristique :', e.message);
      }
    }
    if (!selection?.length) selection = heuristicSelection(clusters);

    const usedCid = new Set();
    let stories = [];
    for (const sel of selection) {
      const cs = sel.ids.map((id) => byCid.get(id)).filter((c) => c && !usedCid.has(c.cid));
      if (!cs.length) continue;
      cs.forEach((c) => usedCid.add(c.cid));
      stories.push(buildStory(date, cs, { category: CATEGORY_SLUGS.includes(sel.category) ? sel.category : null, scope: sel.scope, importance: Math.min(10, Math.max(1, Number(sel.importance) || 5)) }));
    }
    // Classement final : importance éditoriale d'abord, puis couverture et fraîcheur.
    stories.sort((a, b) => (b.importance * 3 + b.score * 0.4) - (a.importance * 3 + a.score * 0.4));
    stories = [...new Map(stories.map((s) => [s.id, s])).values()];

    step('récupération des photographies');
    await fillMissingImages(stories.slice(0, 50));

    let digest = null;
    if (mode === 'ia') {
      step(`rédaction de ${stories.length} articles (IA)`);
      const written = await writeStories(stories, date);
      for (const s of stories) {
        const a = written.get(s.id);
        if (a?.titre && a?.chapo) {
          Object.assign(s, { title: a.titre, dek: a.chapo, facts: a.faits || [], why: a.pourquoi || null, consequences: a.consequences || null, watch: a.a_surveiller || null, keywords: a.mots_cles || [], ai: true, lang: 'fr' });
        } else {
          standardWrite(s);
        }
      }
      step('synthèse du jour (IA)');
      try {
        digest = await writeDigest(stories, date);
      } catch (e) {
        aiErrors.push(`synthèse : ${e.message}`);
      }
    } else {
      step('mise en forme des résumés');
      stories.forEach(standardWrite);
    }
    stories.forEach((s, i) => { s.rank = i + 1; });

    step('mise en page de la une');
    const lay = layout(stories, digest);
    const edition = {
      date,
      generatedAt: new Date().toISOString(),
      mode,
      status: stats.feedsFailed.length || aiErrors.length ? 'partielle' : 'complete',
      trigger,
      layout: lay,
      stats: {
        ...stats,
        items: items.length,
        clusters: clusters.length,
        stories: stories.length,
        aiErrors,
        model: mode === 'ia' ? config.ai.model : null,
        durationSec: Math.round((Date.now() - t0) / 1000),
      },
    };
    saveEdition(edition, stories);
    state.lastFinishedAt = edition.generatedAt;
    log(`Édition du ${date} publiée : ${stories.length} articles, mode ${mode}, ${edition.stats.durationSec}s.`);
    events.emit('published', { edition: getEdition(date), stories });
    return edition;
  } catch (e) {
    state.lastError = e.message;
    log('Échec de l\'édition :', e.message);
    events.emit('failed', e);
    throw e;
  } finally {
    state.running = false;
    state.step = null;
  }
}
