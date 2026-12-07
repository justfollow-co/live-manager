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

### L'enregistrement présent (07/12/2026)

Vendeur français en EUR ; disposition :

- `manifest.json` : chaque requête dans l'ordre (méthode, route, paramètres, statut, fichier) — c'est la liste à rejouer — et les constats faits sur les réponses brutes (format du CSV, hôte et durée de validité de `report_url`).
- `users_me.json`, `orders/page-NNN.json` (4 pages de 50), `order_items/<commande>.json` (200), `shows/<statut>-page-NNN.json`, `analytics/<live>.json` (15), `products/page-NNN.json`, `variants/<fiche>.json`, `reports/create.json`, `reports/completed.json`, `reports/financial.csv`.
- Identifiants remplacés par `order_0001`, `show_0001`… : une même valeur d'origine donne le même pseudonyme partout, CSV compris ; le format d'origine des identifiants n'est plus visible (il est noté dans `docs/02c` §6). `buyer_name`, `buyer_state`, pseudos, nom de la boutique, images et liens retirés ; titres de lives et d'articles gardés.

Cet enregistrement a été produit par une autre version du script que celle de `scripts/` (qui écrit `NNNN-<méthode>-<route>.json`, `financial_report.csv` et `findings.json`, avec des pseudonymes de même forme). Les tests de l'adaptateur rejouent cet enregistrement-ci.

Idéalement avec des articles portant la même référence (SKU) que dans les fichiers TikTok de `fixtures/`, pour le jeu croisé.

## Fichiers (secours, facultatif)

Un ou deux « Seller Weekly Orders Report » téléchargés à la main : même contenu que le rapport financier de l'API, en-têtes différents (`docs/02b`).

Ensuite : corriger `docs/02c` §6, étendre `reference/compute.py`, générer `fixtures/expected/whatnot_*.json`.
