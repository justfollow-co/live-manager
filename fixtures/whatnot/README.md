# Jeux de test Whatnot — à produire à l'étape 3

## `api/` — réponses réelles de l'API

Produites par le script d'enregistrement (`docs/05`, étape 3), lancé par le propriétaire du produit avec une clé de son propre compte : quelques pages de `GET /orders` et leurs lignes, `GET /shows`, `GET /analytics/shows/{id}`, un rapport financier d'une semaine (la réponse `Report` et le CSV). Anonymisées avant d'être écrites ici (identifiants, pseudos). **Jamais de clé dans ce dossier.**

Idéalement avec des articles portant la même référence (SKU) que dans les fichiers TikTok de `fixtures/`, pour le jeu croisé.

## Fichiers (secours, facultatif)

Un ou deux « Seller Weekly Orders Report » téléchargés à la main : même contenu que le rapport financier de l'API, en-têtes différents (`docs/02b`).

Ensuite : corriger `docs/02c` §6, étendre `reference/compute.py`, générer `fixtures/expected/whatnot_*.json`.
