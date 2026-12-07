# Jeux de test Whatnot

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

Cet enregistrement a été produit par une autre version du script. Celui de `scripts/` écrit désormais la même disposition (`manifest.json`, un fichier par réponse rangé par route, `reports/financial.csv`), plus `findings.json` (constats pour `docs/02c` §6) ; ses pseudonymes gardent la forme des identifiants d'origine (chiffres → chiffres de même longueur) au lieu de `order_0001`. Les tests du moteur rejouent n'importe quel enregistrement de cette disposition.

Ce compte n'a aucune référence (SKU) : le jeu croisé TikTok + Whatnot est dérivé de ces réponses dans `packages/core/test/whatnot-cross.test.ts` (trois lots reçoivent un produit à eux et la référence d'un article du jeu TikTok).

### Résultats attendus

`python3 reference/compute.py` recalcule l'échantillon directement sur ces fichiers et écrit `../expected/whatnot.json` ; `packages/core/test/whatnot.test.ts` rejoue les réponses (`test/whatnot-replay.ts`, sans réseau) et doit retrouver ces chiffres.

## Fichiers (secours, facultatif)

Un ou deux « Seller Weekly Orders Report » téléchargés à la main : même contenu que le rapport financier de l'API, en-têtes différents (`docs/02b`).

Aucun pour l'instant. Le rapport financier enregistré par l'API (`api/reports/financial.csv`) est un vrai fichier : déposé dans l'écran Importer, il est reconnu (`whatnot.financial_report`) et lu comme par l'API. Le rapport hebdomadaire téléchargé à la main, aux en-têtes différents, n'a pas de lecteur tant qu'aucun vrai fichier n'est ici (CLAUDE.md, règle 6).
