# Le Brief — L'essentiel du monde, chaque matin

Journal numérique qui publie automatiquement une nouvelle édition **tous les jours à 7h00 (heure de Paris)** : une du jour, Briefing de 7h, rubriques, météo, archives, recherche, favoris, newsletter et alertes.

## Démarrer

```bash
npm install
cp .env.example .env      # puis renseigner ANTHROPIC_API_KEY pour la rédaction IA
npm start                 # http://localhost:3000
```

Au premier démarrage (ou si le serveur démarre après 7h sans édition du jour), une édition est générée immédiatement.
Node.js 22.13 ou plus récent est requis (base SQLite intégrée `node:sqlite`, aucune dépendance native).

## Fonctionnement

| Étape | Fichier | Ce qui se passe |
|---|---|---|
| Collecte | `src/feeds.js` | ~60 flux RSS (Le Monde, Franceinfo, France 24, RFI, BBC, Courrier international, BCE, Fed, Conseil de l'UE, ONU, NASA, Inserm, Nature…) + API Guardian facultative. Articles de plus de 36 h écartés, dates corrigées. |
| Dédoublonnage | `src/cluster.js` | Regroupement des articles qui traitent du même événement ; score d'importance (nombre de rédactions, présence en une, autorité, fraîcheur, mots-clés majeurs). |
| Sélection & rédaction | `src/ai.js` | Avec une clé Anthropic : sélection éditoriale (fusion des doublons entre langues, importance 1-10), puis titres, résumés, faits, « pourquoi c'est important » et conséquences possibles, rédigés en français **uniquement à partir des titres et chapôs des sources**. Sans clé : mode standard. |
| Images | `src/images.js` | Visuels des flux (agrandis), sinon photo de partage de l'article ; proxy `/img` avec cache disque et liste blanche d'hôtes. |
| Mise en page & archivage | `src/edition.js`, `src/db.js` | Une, top 5, « Ce qu'il faut retenir », Briefing de 7h, « À ne pas manquer », rubriques ; chaque édition est conservée (SQLite + recherche plein texte FTS5). |
| Automatisation | `src/scheduler.js` | 7h00 chaque jour (2 nouvelles tentatives en cas d'échec), veille des alertes toutes les 30 min, météo toutes les heures. |
| Météo | `src/weather.js` | Open-Meteo (sans clé) : 18 villes françaises, 16 capitales, 7 jours, risques calculés. |
| Diffusion | `src/notify.js` | Push Web (VAPID), newsletter à double confirmation (SMTP), alertes quand ≥ 4 rédactions reprennent un même événement en 3 h. |

En cas de panne : une source indisponible est ignorée et signalée (page *Méthode & sources*) ; si moins de 30 % des sources répondent, l'édition précédente est conservée ; si l'IA échoue, l'édition bascule en mode standard ; la météo sert le dernier relevé connu.

## Mise en ligne gratuite (GitHub Pages)

Le workflow `.github/workflows/pages.yml` rédige l'édition chaque matin (5h et 6h UTC, soit 7h à Paris selon la saison), construit une version statique du journal (`npm run partage`) et la publie sur GitHub Pages. La base est conservée entre deux exécutions par le cache GitHub Actions. Pour actualiser à la main : onglet **Actions › Édition du jour › Run workflow**. Clé IA facultative : secret de dépôt `ANTHROPIC_API_KEY`.

La version statique garde la une, le Briefing, les rubriques, la météo, la recherche (dans l'édition du jour), les favoris et le mode lecture ; la newsletter, les alertes push et le bouton « Actualiser » demandent le serveur (`Dockerfile`, `render.yaml`).

## Commandes

- `npm start` : serveur + planification.
- `npm run dev` : redémarrage automatique pendant le développement.
- `npm run edition` : générer l'édition une fois et quitter (cron système, CI…).
- `npm run partage` : construire la version statique dans `partage/` (serveur lancé).

## Coût de la rédaction IA

Une édition représente environ 4 appels groupés au modèle (≈ 60 000 jetons en entrée, ≈ 30 000 en sortie). Avec `claude-opus-5-5`, compter de l'ordre de 0,80 $ par édition ; `LLM_MODEL=claude-sonnet-5-5` divise ce coût par deux environ. Le repli automatique côté serveur (`fallbacks: "default"`) est activé si le modèle décline une requête.

## Droits

Le Brief ne republie pas les articles : il affiche des résumés courts, cite chaque source avec un lien vers l'article original et crédite les photographies. Les sources Reuters, AP et AFP n'offrent pas de flux publics : les dépêches AFP arrivent via Franceinfo, France 24 et RFI ; un abonnement à leurs API peut être branché dans `src/feeds.js`.
