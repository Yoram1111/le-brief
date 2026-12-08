// Regroupement des articles qui traitent du même événement, et score d'importance éditoriale.
import { normalizeText, tokens } from './util.js';

function jaccard(a, b) {
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return { inter, j: inter / (a.size + b.size - inter || 1) };
}

/**
 * Regroupe les articles proches (titre + chapô) en « sujets ».
 * Un sujet couvert par plusieurs rédactions indépendantes est à la fois plus important et mieux confirmé.
 */
export function clusterItems(items) {
  const prepared = items.map((it) => ({
    it,
    t: new Set(tokens(it.title)),
    all: new Set(tokens(`${it.title} ${it.description.slice(0, 260)}`)),
  }));
  const clusters = [];
  for (const p of prepared) {
    let best = null;
    let bestScore = 0;
    for (const c of clusters) {
      for (const m of c.members) {
        const tt = jaccard(p.t, m.t);
        const aa = jaccard(p.all, m.all);
        const score = Math.max(tt.inter >= 3 ? tt.j : 0, aa.inter >= 5 ? aa.j * 0.9 : 0);
        if (score > bestScore) { bestScore = score; best = c; }
      }
    }
    if (best && bestScore >= 0.3) best.members.push(p);
    else clusters.push({ members: [p] });
  }
  return clusters.map((c, i) => buildCluster(c.members.map((m) => m.it), i));
}

const MAJOR = /(guerre|frappe|attaque|attentat|offensive|bombard|cessez-le-feu|missile|nucleaire|sanction|sommet|otan|nato|traite|accord|negociation|election|scrutin|vote|referendum|gouvernement|premier ministre|president|assemblee|senat|motion|censure|dissolution|budget|reforme|loi |demission|inflation|taux|bce|fed |banque centrale|recession|croissance|pib|chomage|krach|bourse|cac 40|petrole|gaz|seisme|tremblement|ouragan|cyclone|inondation|incendie|canicule|epidemie|pandemie|vaccin|morts?\b|victimes|tues|deces|record|historique|openai|anthropic|google|meta|nvidia|microsoft|apple|intelligence artificielle| ia |chatgpt|gemini|claude|cyberattaque|piratage|ukraine|russie|gaza|israel|iran|chine|taiwan|trump|poutine|xi jinping|macron|union europeenne|commission europeenne|onu|war|strike|attack|ceasefire|summit|election|killed|dead|tariff|sanctions)/;
const SOFT = /(conseils?|astuces?|recette|test du|on a teste|guide d'achat|meilleurs? |top \d|classement des|bon plan|promo|programme tele|ce soir a la tele|serie a voir|que faire ce week-end)/;

const CAT_RULES = [
  ['tech', /(intelligence artificielle|\bia\b|\bai\b|openai|anthropic|chatgpt|gemini|claude|mistral ai|llm|modele de langage|robot|cyber|piratage|hacker|start-?up|nvidia|semi-?conducteur|puce|smartphone|apple|google|meta|microsoft|amazon web|logiciel|tech|numerique|quantique|data|deepmind|tesla|spacex|x\.com|tiktok)/],
  ['economie', /(economi|inflation|taux|bce|fed\b|banque|bourse|cac 40|wall street|marches?|action|entreprise|pdg|salaire|emploi|chomage|immobilier|petrole|gaz|energie|prix|budget|dette|deficit|impot|fiscal|bitcoin|crypto|commerce|droits de douane|tarif|pib|croissance|recession|investiss|stocks?|shares|market|bank|economy|oil)/],
  ['international', /(ukraine|russie|kremlin|poutine|zelensky|gaza|israel|hamas|hezbollah|liban|iran|syrie|irak|yemen|chine|pekin|taiwan|xi jinping|etats-unis|washington|trump|maison blanche|otan|nato|union europeenne|bruxelles|commission europeenne|onu|nations unies|diplomat|ambassad|sommet|afrique|sahel|mali|niger|venezuela|coree|inde|japon|turquie|allemagne|royaume-uni|espagne|italie|pologne|bresil|mexique|canada|war|ceasefire)/],
  ['politique', /(gouvernement|premier ministre|ministre|assemblee nationale|depute|senat|senateur|elysee|macron|matignon|parti|rn\b|lfi|renaissance|republicains|ps\b|ecologistes|election|municipales|presidentielle|legislatives|motion de censure|49\.3|projet de loi|amendement|conseil constitutionnel|campagne|sondage)/],
  ['sciences', /(scientifi|chercheur|etude|decouverte|espace|nasa|esa|fusee|satellite|lune|mars|asteroide|telescope|planete|climat|rechauffement|co2|biodiversite|espece|ocean|glacier|medecine|cancer|maladie|virus|vaccin|sante|hopital|genetique|adn|physique|astronom|fossile|archeolog|environnement|pollution|cop\d+)/],
  ['culture', /(cinema|film|serie|netflix|festival|musique|album|concert|chanteur|livre|roman|ecrivain|prix goncourt|exposition|musee|theatre|art|sport|football|ligue 1|psg|om\b|rugby|tennis|tour de france|jeux olympiques|ligue des champions|coupe du monde|basket|nba|f1|formule 1|cesar|oscars?)/],
  ['france', /(france|francais|paris|lyon|marseille|education|ecole|college|lycee|universite|bac\b|enseignant|sncf|train|transport|greve|police|gendarmerie|justice|tribunal|proces|condamne|prison|faits? divers|meurtre|accident|retraite|logement|agricult|meteo|prefecture|mairie|region|departement)/],
];

export function guessCategory(text) {
  const t = ` ${normalizeText(text)} `;
  let best = null;
  let bestN = 0;
  for (const [cat, re] of CAT_RULES) {
    const n = (t.match(new RegExp(re.source, 'g')) || []).length;
    if (n > bestN) { best = cat; bestN = n; }
  }
  return best || 'france';
}

function buildCluster(members, i) {
  members.sort((a, b) => (b.weight - a.weight) || ((b.lang === 'fr') - (a.lang === 'fr')) || (b.description.length - a.description.length));
  const sources = [...new Map(members.map((m) => [m.source, m])).values()];
  const lead = members.find((m) => m.lang === 'fr') || members[0];
  const catVotes = {};
  for (const m of members) if (m.category) catVotes[m.category] = (catVotes[m.category] || 0) + m.weight;
  const voted = Object.entries(catVotes).sort((a, b) => b[1] - a[1])[0]?.[0];
  const text = members.map((m) => `${m.title} ${m.description}`).join(' ');
  const category = voted || guessCategory(text);
  const dates = members.map((m) => m.publishedAt).filter(Boolean).sort();
  const firstSeen = dates[0] || null;
  const latest = dates[dates.length - 1] || null;

  // Score heuristique : couverture multi-sources, présence en « une », autorité, fraîcheur, mots-clés majeurs.
  const independent = sources.length;
  const ageH = latest ? (Date.now() - new Date(latest).getTime()) / 3600e3 : 12;
  const norm = normalizeText(` ${lead.title} ${lead.description.slice(0, 200)} `);
  let score = 0;
  score += Math.min(independent - 1, 5) * 4;
  score += members.some((m) => m.une) ? 3 : 0;
  score += Math.max(...members.map((m) => m.weight));
  score += 3 * Math.exp(-Math.max(ageH, 0) / 14);
  score += MAJOR.test(norm) ? 2 : 0;
  score -= SOFT.test(norm) ? 6 : 0;
  score -= members.every((m) => m.official) ? 1.5 : 0;

  return {
    cid: `c${i}`,
    category,
    score: Math.round(score * 100) / 100,
    title: lead.title,
    lead,
    members,
    sources: sources.map((s) => s.source),
    image: (members.find((m) => m.image && m.lang === 'fr') || members.find((m) => m.image))?.image || null,
    imageSource: (members.find((m) => m.image && m.lang === 'fr') || members.find((m) => m.image))?.source || null,
    firstSeen,
    latest,
    official: members.some((m) => m.official),
  };
}
