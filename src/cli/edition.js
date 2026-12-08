// Génère l'édition du jour une fois puis quitte (pour cron système, systemd timer ou CI).
// Usage : npm run edition
import { generateEdition } from '../edition.js';

try {
  const ed = await generateEdition(process.argv[2] === '--planifiee' ? 'planifiee' : 'manuelle');
  console.log(`OK — édition du ${ed.date} : ${ed.stats.stories} articles (${ed.mode}).`);
  process.exit(0);
} catch (e) {
  console.error('Échec :', e.message);
  process.exit(1);
}
