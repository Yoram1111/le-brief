// Rédaction assistée par Claude : sélection éditoriale, résumés originaux en français, synthèse du jour.
// Le modèle ne travaille QUE sur les titres et chapôs fournis par les sources : interdiction d'inventer.
import Anthropic from '@anthropic-ai/sdk';
import { CATEGORY_SLUGS, config } from './config.js';
import { log, pool } from './util.js';

let client = null;
function getClient() {
  if (!client) client = new Anthropic({ maxRetries: 2, timeout: 5 * 60 * 1000 });
  return client;
}

const RULES = `Tu es le rédacteur en chef de « Le Brief », un quotidien numérique francophone haut de gamme.
Règles absolues :
- Tu n'utilises QUE les informations présentes dans le matériau fourni (titres et chapôs des sources). Tu n'ajoutes aucun fait, chiffre, nom, date ou citation qui n'y figure pas. Aucune connaissance extérieure pour les faits.
- Si le matériau est insuffisant, tu restes bref et prudent plutôt que d'extrapoler.
- Tu distingues strictement les FAITS (rapportés par les sources), l'ANALYSE (pourquoi c'est important) et les HYPOTHÈSES (conséquences possibles, formulées au conditionnel).
- Tu rédiges en français, avec un style sobre, précis et élégant, sans sensationnalisme ni emoji. Tu reformules : jamais de copie mot pour mot des sources.
- Les dates relatives (« hier », « mardi ») doivent rester cohérentes avec la date de l'édition indiquée.`;

let fallbackSupported = true;

async function ask({ system, user, schema, maxTokens = 16000, effort = config.ai.effort }) {
  const params = {
    model: config.ai.model,
    max_tokens: maxTokens,
    system,
    messages: [{ role: 'user', content: user }],
    output_config: { effort, format: { type: 'json_schema', schema } },
  };
  let res;
  try {
    // Repli automatique côté serveur si le modèle principal décline la requête.
    res = fallbackSupported
      ? await getClient().beta.messages.create({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' })
      : await getClient().messages.create(params);
  } catch (e) {
    if (fallbackSupported && e instanceof Anthropic.BadRequestError && /fallback/i.test(String(e.message))) {
      fallbackSupported = false;
      res = await getClient().messages.create(params);
    } else {
      throw e;
    }
  }
  if (res.stop_reason === 'refusal') throw new Error('Requête déclinée par le modèle');
  if (res.stop_reason === 'max_tokens') throw new Error('Réponse tronquée (max_tokens)');
  const text = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  return JSON.parse(text);
}

const obj = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required, additionalProperties: false });
const str = { type: 'string' };
const strArr = { type: 'array', items: str };

function fmtAge(iso) {
  if (!iso) return 'heure inconnue';
  const h = Math.round((Date.now() - new Date(iso).getTime()) / 3600e3);
  return h <= 0 ? "moins d'1 h" : `il y a ${h} h`;
}

/** Étape 1 — sélection : fusion des doublons (y compris entre langues), rubrique et importance réelle. */
export async function editorialSelection(clusters, editionDate) {
  const candidates = clusters.slice(0, 170);
  const lines = candidates.map((c) => {
    const titles = [...new Set(c.members.slice(0, 4).map((m) => m.title))].join(' | ');
    return `${c.cid} · ${c.category} · ${c.sources.length} source(s) [${c.sources.slice(0, 5).join(', ')}] · ${fmtAge(c.latest)} · ${titles}`;
  });
  const schema = obj({
    stories: {
      type: 'array',
      items: obj({
        ids: strArr,
        category: { type: 'string', enum: CATEGORY_SLUGS },
        scope: { type: 'string', enum: ['france', 'monde'] },
        importance: { type: 'integer' },
      }),
    },
  });
  const user = `Édition du ${editionDate}. Voici les sujets candidats (identifiant · rubrique proposée · nombre de sources · fraîcheur · titres) :

${lines.join('\n')}

Ta mission :
1. Retiens au maximum 72 sujets réellement importants pour un lecteur français exigeant qui veut comprendre le monde en 10 minutes. Écarte les contenus mineurs, promotionnels, les directs sans information, les tests produits, les faits divers sans portée.
2. Fusionne dans un même sujet les identifiants qui parlent du même événement (y compris un article anglais et un article français). Mets l'identifiant principal en premier dans « ids ».
3. Attribue la rubrique la plus juste parmi : ${CATEGORY_SLUGS.join(', ')} (politique = vie politique française et dirigeants des grandes puissances ; international = géopolitique, conflits, diplomatie ; tech = IA et technologie ; france = société, justice, éducation, transports, vie quotidienne ; culture = culture, sport, tendances).
4. scope = « france » si le sujet concerne d'abord la France, sinon « monde ».
5. importance de 1 à 10 : impact sur un grand nombre de personnes, conséquences géopolitiques ou économiques, nouveauté, couverture par plusieurs rédactions. Pas seulement la fraîcheur.
6. Garde si possible au moins 6 sujets par rubrique quand le matériau le permet, et au moins 6 sujets IA/tech.
Classe la liste de la plus importante à la moins importante.`;
  const out = await ask({ system: RULES, user, schema, maxTokens: 16000 });
  return out.stories;
}

/** Étape 2 — rédaction : un article structuré par sujet, à partir de toutes les sources du sujet. */
export async function writeStories(stories, editionDate) {
  const schema = obj({
    articles: {
      type: 'array',
      items: obj({
        id: str,
        titre: str,
        chapo: str,
        faits: strArr,
        pourquoi: str,
        consequences: str,
        a_surveiller: str,
        mots_cles: strArr,
      }),
    },
  });
  const batches = [];
  for (let i = 0; i < stories.length; i += 8) batches.push(stories.slice(i, i + 8));
  const results = await pool(batches, 3, async (batch) => {
    const material = batch.map((s) => {
      const srcs = s.members.slice(0, 6).map((m) => `  - ${m.source} (${m.lang}, ${m.publishedAt || 'date inconnue'}) : « ${m.title} » — ${m.description || '(pas de chapô)'}`).join('\n');
      return `### ${s.id} (rubrique : ${s.category}, ${s.sourceNames.length} source(s) indépendante(s))\n${srcs}`;
    }).join('\n\n');
    const user = `Édition du ${editionDate}. Rédige un article pour chacun des sujets ci-dessous, à partir du seul matériau fourni.

${material}

Pour chaque sujet, renvoie (avec le même « id ») :
- titre : accrocheur mais strictement factuel, 6 à 14 mots, en français.
- chapo : résumé clair de 2 à 3 phrases (45 à 70 mots), compréhensible par tous.
- faits : 2 à 4 faits essentiels, chacun une phrase courte, uniquement ce que disent les sources.
- pourquoi : « Pourquoi c'est important » en 1 à 2 phrases d'analyse, prudente, sans nouveau fait.
- consequences : conséquences possibles en 1 à 2 phrases, au conditionnel (hypothèses).
- a_surveiller : si les sources mentionnent une échéance dans les prochaines 24 à 48 h (vote, réunion, annonce, décision…), décris-la en une phrase ; sinon chaîne vide.
- mots_cles : 3 à 6 mots-clés (personnes, lieux, organisations, thèmes).`;
    try {
      const out = await ask({ system: RULES, user, schema, maxTokens: 16000 });
      return out.articles;
    } catch (e) {
      log('Rédaction IA en échec pour un lot, repli sur le mode standard :', e.message);
      return [];
    }
  });
  const byId = new Map();
  for (const arr of results) for (const a of arr) byId.set(a.id, a);
  return byId;
}

/** Étape 3 — synthèse : « ce qu'il faut retenir », résumé du jour, événements à surveiller. */
export async function writeDigest(stories, editionDate) {
  const list = stories.slice(0, 40).map((s) => `${s.id} · ${s.category} · importance ${s.importance} · ${s.title} — ${s.dek}${s.watch ? ` [À surveiller : ${s.watch}]` : ''}`).join('\n');
  const schema = obj({
    retenir: strArr,
    synthese: str,
    a_surveiller: { type: 'array', items: obj({ titre: str, detail: str, story_id: str }) },
  });
  const user = `Édition du ${editionDate}. Voici les articles déjà rédigés de l'édition :

${list}

Produis :
- retenir : exactement 5 phrases « Ce qu'il faut retenir aujourd'hui », une par grande information, factuelles et autonomes (20 à 35 mots chacune).
- synthese : un paragraphe de 90 à 130 mots qui résume les événements majeurs du jour et leurs liens, sans rien ajouter au matériau.
- a_surveiller : 3 à 6 événements à surveiller dans les prochaines 24 heures, UNIQUEMENT s'ils sont mentionnés dans le matériau (champ « À surveiller » ou chapô). titre court, detail en une phrase, story_id de l'article source. Liste vide si rien n'est mentionné.`;
  return ask({ system: RULES, user, schema, maxTokens: 8000 });
}

export const aiEnabled = () => config.ai.enabled;
