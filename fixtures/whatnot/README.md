# Jeux de test Whatnot

## `api/` — réponses réelles de l'API

Produites par le script d'enregistrement (`docs/05`, étape 3), lancé par le propriétaire du produit avec une clé de son propre compte : quelques pages de `GET /orders` et leurs lignes, `GET /shows`, `GET /analytics/shows/{id}`, un rapport financier d'une semaine (la réponse `Report` et le CSV). Anonymisées avant d'être écrites ici : identifiants remplacés par des pseudonymes stables (`order_0001`, `show_0001`…, la même valeur d'origine donne le même pseudonyme dans tous les fichiers, CSV compris, donc les rapprochements restent vrais), pseudos et nom de la boutique remplacés, images et liens retirés, `buyer_name` et `buyer_state` effacés, pseudo d'acheteuse retiré de `transaction_message`. **Jamais de clé dans ce dossier.**

Enregistré le 07/12/2026 : `manifest.json` liste chaque requête (méthode, route, paramètres, statut, fichier) pour le rejeu.

Relancer (efface et réécrit `api/`) :

```bash
NODE_USE_ENV_PROXY=1 node scripts/whatnot-record.ts
```

En local, avec la clé dans `WHATNOT_API_KEY` : `node scripts/whatnot-record.ts`. Options en tête du script.

Idéalement avec des articles portant la même référence (SKU) que dans les fichiers TikTok de `fixtures/`, pour le jeu croisé.

## Fichiers (secours, facultatif)

Un ou deux « Seller Weekly Orders Report » téléchargés à la main : même contenu que le rapport financier de l'API, en-têtes différents (`docs/02b`).

Ensuite : corriger `docs/02c` §6, étendre `reference/compute.py`, générer `fixtures/expected/whatnot_*.json`.
