# Jeux de test Whatnot — à produire à l'étape 3

## `api/` — réponses réelles de l'API

Produites par le script d'enregistrement (`docs/05`, étape 3), lancé par le propriétaire du produit avec une clé de son propre compte : quelques pages de `GET /orders` et leurs lignes, `GET /shows`, `GET /analytics/shows/{id}`, un rapport financier d'une semaine (la réponse `Report` et le CSV). Anonymisées avant d'être écrites ici (identifiants, pseudos). **Jamais de clé dans ce dossier.**

### Lancer l'enregistrement (sur ton ordinateur)

Clé Whatnot avec les cinq autorisations de `docs/02c` §1, puis, depuis la racine du dépôt :

```bash
pnpm install
read -rs WHATNOT_API_KEY && export WHATNOT_API_KEY
pnpm whatnot:record
unset WHATNOT_API_KEY
```

`read -rs` lit la clé sans l'afficher ni la laisser dans l'historique. Options : `--hide-show-titles` (titres de lives remplacés), `--report-end AAAA-MM-JJ` (fin de la semaine du rapport, par défaut maintenant), `--order-pages N` (pages de 50 commandes, 2 par défaut), `--overwrite`. Environ 150 requêtes, 1 minute à 4 requêtes par seconde, plus la génération du rapport (2 minutes au plus).

### Ce que le script écrit

- `NNNN-<méthode>-<route>.json` : une requête et sa réponse, dans l'ordre ; corps anonymisés.
- `financial_report.csv` : le rapport financier, mêmes colonnes ; `buyer_name` vidé, descriptions retirées.
- `findings.json` : constats calculés sur les réponses d'origine pour les points de `docs/02c` §6 (formes, comptes, noms de champs inconnus ; aucune valeur identifiante).

Anonymisation : champs connus de l'OpenAPI seulement (un champ inconnu est retiré, son nom noté dans `findings.json`) ; identifiants remplacés par des pseudonymes **de même forme** et cohérents d'un fichier à l'autre ; pseudos, noms, URL, descriptions, vignettes retirés ; e-mails et numéros de téléphone retirés des textes. Avant d'écrire, le script vérifie qu'aucun fichier ne contient la clé, un identifiant d'origine ou un pseudo : sinon il n'écrit rien. Montants, dates, statuts, SKU et titres d'articles sont gardés : ce sont eux qu'il faut relire.

Idéalement avec des articles portant la même référence (SKU) que dans les fichiers TikTok de `fixtures/`, pour le jeu croisé.

## Fichiers (secours, facultatif)

Un ou deux « Seller Weekly Orders Report » téléchargés à la main : même contenu que le rapport financier de l'API, en-têtes différents (`docs/02b`).

Ensuite : corriger `docs/02c` §6, étendre `reference/compute.py`, générer `fixtures/expected/whatnot_*.json`.
