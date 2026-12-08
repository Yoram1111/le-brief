// Configuration centrale de Le Brief : rubriques, sources, réglages.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const config = {
  root,
  port: Number(process.env.PORT || 3000),
  dataDir: process.env.DATA_DIR || path.join(root, 'data'),
  timezone: 'Europe/Paris',
  editionCron: process.env.EDITION_CRON || '0 7 * * *', // tous les jours à 7h00, heure de Paris
  watchCron: process.env.WATCH_CRON || '*/30 6-23 * * *', // veille des alertes majeures
  adminToken: process.env.ADMIN_TOKEN || '',
  refreshCooldownMin: Number(process.env.REFRESH_COOLDOWN_MIN || 10),
  maxItemAgeHours: Number(process.env.MAX_ITEM_AGE_HOURS || 36),
  publicUrl: process.env.PUBLIC_URL || `http://localhost:${process.env.PORT || 3000}`,
  ai: {
    enabled: Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || process.env.LLM_ENABLED === '1'),
    model: process.env.LLM_MODEL || 'claude-opus-5-5',
    effort: process.env.LLM_EFFORT || 'medium',
  },
  guardianKey: process.env.GUARDIAN_API_KEY || '',
  smtp: {
    url: process.env.SMTP_URL || '',
    from: process.env.MAIL_FROM || 'Le Brief <brief@example.com>',
  },
  vapidSubject: process.env.VAPID_SUBJECT || 'mailto:admin@example.com',
};

export const CATEGORIES = [
  { slug: 'politique', name: 'Politique', short: 'Politique', desc: 'Gouvernement, Assemblée nationale, élections et grandes puissances.' },
  { slug: 'international', name: 'Géopolitique & International', short: 'International', desc: 'Conflits, diplomatie, OTAN, Union européenne et équilibres mondiaux.' },
  { slug: 'tech', name: 'IA & Technologie', short: 'IA & Tech', desc: 'Intelligence artificielle, nouveaux modèles, cybersécurité, robotique et start-up.' },
  { slug: 'economie', name: 'Économie & Finance', short: 'Économie', desc: 'Marchés, banques centrales, inflation, énergie, entreprises et cryptomonnaies.' },
  { slug: 'sciences', name: 'Sciences & Innovations', short: 'Sciences', desc: 'Découvertes, médecine, espace, climat et environnement.' },
  { slug: 'france', name: 'France', short: 'France', desc: 'Société, éducation, transports, justice et vie quotidienne.' },
  { slug: 'culture', name: 'Culture & Société', short: 'Culture', desc: 'Cinéma, séries, livres, sport et grands événements.' },
];
export const CATEGORY_SLUGS = CATEGORIES.map((c) => c.slug);

// weight : autorité éditoriale (1 à 3). une : flux de « une » (signal d'importance).
// cat : rubrique par défaut des articles du flux (null = classée automatiquement).
export const FEEDS = [
  // Le Monde
  { source: 'Le Monde', url: 'https://www.lemonde.fr/rss/une.xml', cat: null, une: true, weight: 3, lang: 'fr' },
  { source: 'Le Monde', url: 'https://www.lemonde.fr/politique/rss_full.xml', cat: 'politique', weight: 3, lang: 'fr' },
  { source: 'Le Monde', url: 'https://www.lemonde.fr/international/rss_full.xml', cat: 'international', weight: 3, lang: 'fr' },
  { source: 'Le Monde', url: 'https://www.lemonde.fr/europe/rss_full.xml', cat: 'international', weight: 3, lang: 'fr' },
  { source: 'Le Monde', url: 'https://www.lemonde.fr/proche-orient/rss_full.xml', cat: 'international', weight: 3, lang: 'fr' },
  { source: 'Le Monde', url: 'https://www.lemonde.fr/economie/rss_full.xml', cat: 'economie', weight: 3, lang: 'fr' },
  { source: 'Le Monde', url: 'https://www.lemonde.fr/economie-francaise/rss_full.xml', cat: 'economie', weight: 3, lang: 'fr' },
  { source: 'Le Monde', url: 'https://www.lemonde.fr/argent/rss_full.xml', cat: 'economie', weight: 2, lang: 'fr' },
  { source: 'Le Monde', url: 'https://www.lemonde.fr/pixels/rss_full.xml', cat: 'tech', weight: 3, lang: 'fr' },
  { source: 'Le Monde', url: 'https://www.lemonde.fr/intelligence-artificielle/rss_full.xml', cat: 'tech', weight: 3, lang: 'fr' },
  { source: 'Le Monde', url: 'https://www.lemonde.fr/sciences/rss_full.xml', cat: 'sciences', weight: 3, lang: 'fr' },
  { source: 'Le Monde', url: 'https://www.lemonde.fr/espace/rss_full.xml', cat: 'sciences', weight: 3, lang: 'fr' },
  { source: 'Le Monde', url: 'https://www.lemonde.fr/sante/rss_full.xml', cat: 'sciences', weight: 3, lang: 'fr' },
  { source: 'Le Monde', url: 'https://www.lemonde.fr/planete/rss_full.xml', cat: 'sciences', weight: 3, lang: 'fr' },
  { source: 'Le Monde', url: 'https://www.lemonde.fr/climat/rss_full.xml', cat: 'sciences', weight: 3, lang: 'fr' },
  { source: 'Le Monde', url: 'https://www.lemonde.fr/societe/rss_full.xml', cat: 'france', weight: 3, lang: 'fr' },
  { source: 'Le Monde', url: 'https://www.lemonde.fr/education/rss_full.xml', cat: 'france', weight: 2, lang: 'fr' },
  { source: 'Le Monde', url: 'https://www.lemonde.fr/culture/rss_full.xml', cat: 'culture', weight: 2, lang: 'fr' },
  { source: 'Le Monde', url: 'https://www.lemonde.fr/cinema/rss_full.xml', cat: 'culture', weight: 2, lang: 'fr' },
  { source: 'Le Monde', url: 'https://www.lemonde.fr/sport/rss_full.xml', cat: 'culture', weight: 2, lang: 'fr' },
  // Franceinfo (service public, dépêches AFP)
  { source: 'Franceinfo', url: 'https://www.francetvinfo.fr/titres.rss', cat: null, une: true, weight: 3, lang: 'fr' },
  { source: 'Franceinfo', url: 'https://www.francetvinfo.fr/politique.rss', cat: 'politique', weight: 3, lang: 'fr' },
  { source: 'Franceinfo', url: 'https://www.francetvinfo.fr/monde.rss', cat: 'international', weight: 3, lang: 'fr' },
  { source: 'Franceinfo', url: 'https://www.francetvinfo.fr/monde/europe.rss', cat: 'international', weight: 3, lang: 'fr' },
  { source: 'Franceinfo', url: 'https://www.francetvinfo.fr/economie.rss', cat: 'economie', weight: 3, lang: 'fr' },
  { source: 'Franceinfo', url: 'https://www.francetvinfo.fr/internet.rss', cat: 'tech', weight: 2, lang: 'fr' },
  { source: 'Franceinfo', url: 'https://www.francetvinfo.fr/sciences.rss', cat: 'sciences', weight: 3, lang: 'fr' },
  { source: 'Franceinfo', url: 'https://www.francetvinfo.fr/sante.rss', cat: 'sciences', weight: 2, lang: 'fr' },
  { source: 'Franceinfo', url: 'https://www.francetvinfo.fr/societe.rss', cat: 'france', weight: 3, lang: 'fr' },
  { source: 'Franceinfo', url: 'https://www.francetvinfo.fr/faits-divers.rss', cat: 'france', weight: 1, lang: 'fr' },
  { source: 'Franceinfo', url: 'https://www.francetvinfo.fr/culture.rss', cat: 'culture', weight: 2, lang: 'fr' },
  { source: 'Franceinfo', url: 'https://www.francetvinfo.fr/sports.rss', cat: 'culture', weight: 2, lang: 'fr' },
  // France 24 / RFI (France Médias Monde)
  { source: 'France 24', url: 'https://www.france24.com/fr/rss', cat: null, une: true, weight: 3, lang: 'fr' },
  { source: 'France 24', url: 'https://www.france24.com/fr/europe/rss', cat: 'international', weight: 3, lang: 'fr' },
  { source: 'France 24', url: 'https://www.france24.com/fr/moyen-orient/rss', cat: 'international', weight: 3, lang: 'fr' },
  { source: 'France 24', url: 'https://www.france24.com/fr/eco-tech/rss', cat: 'economie', weight: 2, lang: 'fr' },
  { source: 'RFI', url: 'https://www.rfi.fr/fr/rss', cat: 'international', une: true, weight: 3, lang: 'fr' },
  { source: 'Courrier international', url: 'https://www.courrierinternational.com/feed/all/rss.xml', cat: 'international', weight: 2, lang: 'fr' },
  // BBC
  { source: 'BBC News', url: 'https://feeds.bbci.co.uk/news/world/rss.xml', cat: 'international', une: true, weight: 3, lang: 'en' },
  { source: 'BBC News', url: 'https://feeds.bbci.co.uk/news/business/rss.xml', cat: 'economie', weight: 3, lang: 'en' },
  { source: 'BBC News', url: 'https://feeds.bbci.co.uk/news/technology/rss.xml', cat: 'tech', weight: 3, lang: 'en' },
  { source: 'BBC News', url: 'https://feeds.bbci.co.uk/news/science_and_environment/rss.xml', cat: 'sciences', weight: 3, lang: 'en' },
  // Tech & IA
  { source: 'The Verge', url: 'https://www.theverge.com/rss/ai-artificial-intelligence/index.xml', cat: 'tech', weight: 2, lang: 'en' },
  { source: 'TechCrunch', url: 'https://techcrunch.com/category/artificial-intelligence/feed/', cat: 'tech', weight: 2, lang: 'en' },
  { source: 'Ars Technica', url: 'https://feeds.arstechnica.com/arstechnica/index', cat: 'tech', weight: 2, lang: 'en' },
  { source: 'Numerama', url: 'https://www.numerama.com/feed/', cat: 'tech', weight: 2, lang: 'fr' },
  { source: '01net', url: 'https://www.01net.com/actualites/feed/', cat: 'tech', weight: 1, lang: 'fr' },
  { source: 'Google (blog IA)', url: 'https://blog.google/technology/ai/rss/', cat: 'tech', weight: 1, lang: 'en', official: true, maxItems: 8 },
  { source: 'OpenAI (actualités)', url: 'https://openai.com/news/rss.xml', cat: 'tech', weight: 1, lang: 'en', official: true, maxItems: 8 },
  // Économie & finance
  { source: 'BFM Business', url: 'https://www.bfmtv.com/rss/economie/', cat: 'economie', weight: 2, lang: 'fr' },
  { source: 'BFM Crypto', url: 'https://www.bfmtv.com/rss/crypto/', cat: 'economie', weight: 1, lang: 'fr' },
  { source: 'Cointelegraph', url: 'https://cointelegraph.com/rss', cat: 'economie', weight: 1, lang: 'en', maxItems: 10 },
  // Sources institutionnelles
  { source: 'Banque centrale européenne', url: 'https://www.ecb.europa.eu/rss/press.html', cat: 'economie', weight: 2, lang: 'en', official: true },
  { source: 'Réserve fédérale (Fed)', url: 'https://www.federalreserve.gov/feeds/press_all.xml', cat: 'economie', weight: 2, lang: 'en', official: true },
  { source: 'Conseil de l\'UE', url: 'https://www.consilium.europa.eu/fr/rss/pressreleases.ashx', cat: 'international', weight: 2, lang: 'fr', official: true },
  { source: 'ONU Info', url: 'https://news.un.org/feed/subscribe/fr/news/all/rss.xml', cat: 'international', weight: 2, lang: 'fr', official: true },
  { source: 'NASA', url: 'https://www.nasa.gov/news-release/feed/', cat: 'sciences', weight: 2, lang: 'en', official: true },
  { source: 'Inserm', url: 'https://www.inserm.fr/feed/', cat: 'sciences', weight: 2, lang: 'fr', official: true },
  // Publications scientifiques
  { source: 'Nature', url: 'https://www.nature.com/nature.rss', cat: 'sciences', weight: 3, lang: 'en', maxItems: 15 },
  { source: 'Sciences et Avenir', url: 'https://www.sciencesetavenir.fr/rss.xml', cat: 'sciences', weight: 2, lang: 'fr' },
  // Culture
  { source: 'AlloCiné', url: 'https://www.allocine.fr/rss/news.xml', cat: 'culture', weight: 1, lang: 'fr' },
];

// Villes suivies par la rubrique météo (coordonnées publiques des villes).
export const WEATHER_CITIES = {
  france: [
    { id: 'paris', name: 'Paris', lat: 48.8566, lon: 2.3522 },
    { id: 'lille', name: 'Lille', lat: 50.6292, lon: 3.0573 },
    { id: 'strasbourg', name: 'Strasbourg', lat: 48.5734, lon: 7.7521 },
    { id: 'rennes', name: 'Rennes', lat: 48.1173, lon: -1.6778 },
    { id: 'brest', name: 'Brest', lat: 48.3904, lon: -4.4861 },
    { id: 'nantes', name: 'Nantes', lat: 47.2184, lon: -1.5536 },
    { id: 'tours', name: 'Tours', lat: 47.3941, lon: 0.6848 },
    { id: 'dijon', name: 'Dijon', lat: 47.322, lon: 5.0415 },
    { id: 'lyon', name: 'Lyon', lat: 45.764, lon: 4.8357 },
    { id: 'clermont', name: 'Clermont-Ferrand', lat: 45.7772, lon: 3.087 },
    { id: 'bordeaux', name: 'Bordeaux', lat: 44.8378, lon: -0.5792 },
    { id: 'toulouse', name: 'Toulouse', lat: 43.6047, lon: 1.4442 },
    { id: 'montpellier', name: 'Montpellier', lat: 43.6108, lon: 3.8767 },
    { id: 'marseille', name: 'Marseille', lat: 43.2965, lon: 5.3698 },
    { id: 'nice', name: 'Nice', lat: 43.7102, lon: 7.262 },
    { id: 'ajaccio', name: 'Ajaccio', lat: 41.9192, lon: 8.7386 },
    { id: 'biarritz', name: 'Biarritz', lat: 43.4832, lon: -1.5586 },
    { id: 'grenoble', name: 'Grenoble', lat: 45.1885, lon: 5.7245 },
  ],
  world: [
    { id: 'londres', name: 'Londres', lat: 51.5072, lon: -0.1276 },
    { id: 'berlin', name: 'Berlin', lat: 52.52, lon: 13.405 },
    { id: 'bruxelles', name: 'Bruxelles', lat: 50.8503, lon: 4.3517 },
    { id: 'madrid', name: 'Madrid', lat: 40.4168, lon: -3.7038 },
    { id: 'rome', name: 'Rome', lat: 41.9028, lon: 12.4964 },
    { id: 'moscou', name: 'Moscou', lat: 55.7558, lon: 37.6173 },
    { id: 'kyiv', name: 'Kyiv', lat: 50.4501, lon: 30.5234 },
    { id: 'jerusalem', name: 'Jérusalem', lat: 31.7683, lon: 35.2137 },
    { id: 'dubai', name: 'Dubaï', lat: 25.2048, lon: 55.2708 },
    { id: 'newyork', name: 'New York', lat: 40.7128, lon: -74.006 },
    { id: 'washington', name: 'Washington', lat: 38.9072, lon: -77.0369 },
    { id: 'pekin', name: 'Pékin', lat: 39.9042, lon: 116.4074 },
    { id: 'tokyo', name: 'Tokyo', lat: 35.6762, lon: 139.6503 },
    { id: 'delhi', name: 'New Delhi', lat: 28.6139, lon: 77.209 },
    { id: 'saopaulo', name: 'São Paulo', lat: -23.5505, lon: -46.6333 },
    { id: 'dakar', name: 'Dakar', lat: 14.7167, lon: -17.4677 },
  ],
};
