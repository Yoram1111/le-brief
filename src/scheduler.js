// Automatisation : édition tous les jours à 7h00 (Europe/Paris), veille des alertes, rattrapage au démarrage.
import cron from 'node-cron';
import { config } from './config.js';
import { getEdition } from './db.js';
import { events, generateEdition, state } from './edition.js';
import { pruneImageCache } from './images.js';
import { pushAll, sendNewsletter, watchMajorEvents } from './notify.js';
import { getWeather } from './weather.js';
import { log, parisDate, parisHour } from './util.js';

async function scheduledEdition(attempt = 1) {
  try {
    await generateEdition('planifiee');
  } catch (e) {
    // Une source ou une API peut être momentanément indisponible : nouvel essai 15 puis 30 minutes plus tard.
    if (attempt < 3 && !state.running) {
      log(`Nouvel essai de l'édition dans ${15 * attempt} min.`);
      setTimeout(() => scheduledEdition(attempt + 1), 15 * attempt * 60e3);
    }
  }
}

export function startScheduler() {
  cron.schedule(config.editionCron, () => scheduledEdition(), { timezone: config.timezone, name: 'edition-7h' });
  cron.schedule(config.watchCron, () => watchMajorEvents().catch((e) => log('Veille :', e.message)), { timezone: config.timezone, name: 'veille' });
  cron.schedule('5 * * * *', () => getWeather({ force: true }).catch(() => {}), { timezone: config.timezone, name: 'meteo' });
  cron.schedule('30 3 * * *', () => pruneImageCache(), { timezone: config.timezone, name: 'nettoyage' });

  events.on('published', ({ edition, stories }) => {
    // Notifications et newsletter uniquement pour l'édition planifiée du matin (pas à chaque actualisation manuelle).
    if (edition.trigger !== 'planifiee' && edition.trigger !== 'demarrage') return;
    const lead = stories.find((s) => s.id === edition.layout.lead);
    pushAll({ title: 'Le Brief de 7h est prêt', body: lead ? lead.title : 'L\'essentiel du monde, ce matin.', url: '/briefing', tag: `edition-${edition.date}` }).catch(() => {});
    sendNewsletter(edition, stories).catch((e) => log('Newsletter :', e.message));
  });

  log(`Planification active : édition « ${config.editionCron} » (${config.timezone}), veille « ${config.watchCron} ».`);

  // Rattrapage : serveur démarré après 7h sans édition du jour, ou base vide.
  const latest = getEdition();
  const today = parisDate();
  if (!latest || (latest.date !== today && parisHour() >= 7)) {
    log(latest ? 'Édition du jour manquante : génération de rattrapage.' : 'Première exécution : génération de la première édition.');
    generateEdition('demarrage').catch(() => {});
  }
  getWeather().catch(() => {});
}
