# Design

- `maquette.html` — la cible visuelle : ouvre le fichier dans un navigateur. Cinq écrans, filtre de canal, thème clair/sombre, téléphone. Données fictives.
  Raccourcis d'adresse : `?view=lives|articles|argent|importer`, `?chan=tiktok|whatnot`, `?theme=dark`, `?ob=1` (démarrage), `?live=t05`, `?view=importer&tuto=wn-connect` (connexion Whatnot).
- `maquette-totaux.json` — les réponses attendues du jeu d'exemple (calculées hors de la maquette), pour la passe « totaux connus » de `docs/07` §8.
- `captures/` — captures de référence (1440 px, 375 px, sombre).

La maquette est une référence d'apparence et de comportement, pas une base de code. Règles et jetons : `docs/07-design.md`.
