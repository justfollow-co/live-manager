# 05 — Feuille de route

**Étape en cours : 4**

(Ligne lue par `pnpm check:soon` : à avancer quand une étape est validée.)

Douze étapes. Chacune tient en une ou deux sessions Claude Code, se termine par des critères vérifiables et une démonstration. Ne pas commencer une étape tant que la précédente n'est pas validée. Les invites à copier sont dans `prompts/`.

Ordre voulu : **le moteur d'abord** (c'est la valeur, et il se vérifie sans interface), l'application ensuite. Le multi-canal est dans le modèle dès l'étape 1 ; l'adaptateur Whatnot arrive à l'étape 3 (lecture des réponses de l'API), sa connexion par clé à l'étape 5.

---

## Étape 0 — Socle du dépôt
- Espace de travail pnpm (`apps/web`, `packages/core`, `packages/db`, `packages/services`), TypeScript strict, ESLint, Prettier, Vitest, intégration continue GitHub Actions.
- `README` développeur : installer, lancer, tester.

**Validé quand** : `pnpm install && pnpm test && pnpm lint && pnpm typecheck` passent sur une machine vierge et dans l'intégration continue.

## Étape 1 — Moteur : modèle commun et adaptateur TikTok Shop
- Types du modèle commun (`docs/04` §3 et §6), interface `ChannelAdapter`, registre.
- Adaptateur `tiktok-shop` : détection des fichiers, lecteur des commandes (CSV), lecteur des finances (XLSX), normalisation, métadonnées (période, partiel, annulations).
- Fusion de plusieurs imports. Montants en centimes, identifiants en texte, dates dans le fuseau de la boutique.
- Erreurs explicites : fichier non reconnu, colonne obligatoire absente, fichier vide.

**Validé quand** : les tests reproduisent `fixtures/expected/imports.json` et `edge_cases.json` ; importer deux fois le même fichier ne change rien ; un test par message d'erreur ; **aucune mention de TikTok hors de `channels/tiktok-shop/`** (test de lint).

## Étape 2 — Moteur : sessions, indicateurs, articles, finances, stock
- Sessions (détectées ou fournies), indicateurs, rapport par live, articles et fiches (rattachement `docs/03` §12.3), prix de revente et marge par article et par canal (§12.4), cascade des règlements, estimation de l'en-attente, compte de résultat, stock commun, constats automatiques.

**Validé quand** : les tests reproduisent `lives.json`, `products.json`, `finance.json`, `stock.json` aux tolérances de `docs/03` ; couverture du moteur ≥ 90 % ; `pnpm core:report fixtures/` affiche le résumé en console.

## Étape 3 — Moteur : adaptateur Whatnot (API d'abord)
**Prérequis** : `reference/whatnot-openapi.json` (présent) ; une clé Whatnot du propriétaire du produit avec les cinq autorisations de `docs/02c` §1, donnée par variable d'environnement locale au moment du développement, jamais commitée ni collée dans une conversation.
- Script d'enregistrement (hors moteur) : quelques réponses réelles de `GET /orders`, lignes, `GET /shows`, chiffres de live, **un rapport financier** → anonymisées → `fixtures/whatnot/api/`.
- Répondre aux onze points de `docs/02c` §6 d'après ces réponses, corriger `docs/02c`, **rendre compte avant de coder l'adaptateur**.
- Types générés depuis l'OpenAPI ; `api.plan`, `api.map`, `api.nextCursor` ; sessions fournies ; cadeaux, remboursements ; capacités fixées d'après les réponses.
- Frais dans l'ordre de `docs/03` §12.8 : constatés, sinon taux saisi par le vendeur, sinon « avant frais » ; tests des quatre cas et du remplacement commande par commande.
- Lecteur du rapport hebdomadaire (secours, et source des frais si l'API ne les donne pas) — seulement si un vrai fichier est présent.
- Jeu de test croisé : mêmes références sur TikTok et Whatnot → une seule ligne d'article, stock commun, marge par canal.

**Validé quand** : les réponses enregistrées donnent les résultats attendus ; une commande présente dans l'API et dans le fichier n'est comptée qu'une fois ; le jeu croisé donne un article pour deux fiches ; le total « tous canaux » = somme des canaux ; aucun appel réseau dans `packages/core` ni dans ses tests.

## Étape 4 — Application : comptes, boutique, base, démarrage
- PostgreSQL dans Docker, schéma et migrations de `docs/04` §6, rôles séparés (migrations, comptes, application, worker), RLS partout avec l'acteur déclaré par transaction, types générés depuis la base.
- `docker-compose.yml` (application, worker, Postgres, Caddy ; Mailpit en local), identique en local et sur le serveur ; Postgres en conteneur dans l'intégration continue.
- Comptes auto-hébergés (Better Auth) : inscription, connexion, mot de passe oublié, e-mail vérifié sans bloquer l'entrée ; e-mails par SMTP, Mailpit en développement.
- Chiffrement AES-256-GCM des secrets avec identifiant de clé (utilisé à l'étape 5).
- Worker et file de tâches dans Postgres (prête pour la synchronisation de l'étape 5).
- Sauvegarde nocturne chiffrée, 14 jours, copie hors du serveur ; restauration écrite et testée.
- `docs/08-deploiement.md` : pare-feu, mises à jour, variables d'environnement, déploiement en une commande, route de santé.
- **Démarrage en trois questions** (`docs/01` §7.1) : boutique, canaux, TVA et prix d'achat HT/TTC.
- Gabarit de l'application d'après `docs/07` et `design/maquette.html` : jetons, navigation à cinq entrées, clair et sombre, téléphone d'abord.
- Couche de service et premières routes `/api/v1` (session uniquement).

**Validé quand** : deux comptes de test ne voient jamais les données l'un de l'autre (test) ; une requête sans utilisateur déclaré ne lit rien (test) ; toute table de données a `workspace_id` et une politique RLS (test) ; inscription → trois questions → écran Importer jouable sur téléphone en moins d'une minute ; `docker compose up` démarre tout en local et `/api/health` répond ; une sauvegarde est restaurée dans une base neuve (test).

## Étape 5 — Importer, avec les tutoriels
- Zone de dépôt unique multi-fichiers et multi-canal, Web Worker, aperçu, envoi par paquets, journal, calendrier de couverture par canal, alertes (partiel, trou, doublon), suppression d'un import.
- **Connexion Whatnot par clé** (`docs/04` §3 bis, `docs/02c` §5) : coller la clé, vérification des permissions, chiffrement, première synchronisation en tâche de fond avec progression, synchronisation planifiée, Actualiser, Déconnecter, alertes « à reconnecter » et « clé bientôt expirée ».
- **Tutoriels pas à pas** de `docs/06`, intégrés à l'écran, par canal, avec emplacements de captures ; lien direct depuis chaque message d'erreur.
- Pseudonymisation côté serveur ; liste blanche de champs.

**Validé quand** : importer les quatre fichiers TikTok de `fixtures/` donne 482 lignes de commande et 408 lignes de règlement ; aucun champ personnel interdit en base (test) ; aperçu en moins de 3 secondes ; un fichier inconnu affiche le bon tutoriel ; connecter un compte Whatnot réel fait apparaître ses lives et ses frais sans autre geste ; une autorisation manquante est nommée ; aucune route hors de la liste fermée ne peut être appelée (test) ; la clé n'apparaît dans aucune réponse ni aucun journal (test) ; une clé révoquée donne « à reconnecter » sans boucle d'appels.

## Étape 6 — Articles
- Liste des articles : prix d'achat et stock modifiables sur place, prix de revente et marge par canal, pastilles « À compléter · Stock bas · Nouveautés ».
- File de rattachement des fiches (une proposition à la fois), fusion d'articles, variantes.
- Calculateur de marge (prix d'achat + prix de revente → marge par canal).
- Import et export CSV du catalogue, historique des prix.

**Validé quand** : après import des jeux de test puis des prix de `fixtures/settings.json`, l'écran Argent affiche le résultat de `finance.json` (4 369,97 €) ; saisir dix prix au clavier se fait sans toucher la souris.

## Étape 7 — Accueil, Lives, Argent
- Accueil, liste des lives, rapport d'un live, vue créneaux, écran Argent, sélecteur de canal, bandeau « À faire ».
- Édition des sessions (horaires, fusion, scission, nom, animateur, note), verrouillage.
- Tous les états de `docs/07` §6 (chargement, vide, données minces, erreur, exemple).

**Validé quand** : chaque chiffre affiché correspond aux résultats attendus ; tout chiffre se déplie jusqu'aux commandes ; **la passe de contrôle de `docs/07` §8 est faite sur captures d'écran** (1440, 375, 3440, sombre) ; parcours Playwright « inscription → import → prix → rapport de live » au vert.

## Étape 8 — Finitions de mise en ligne
- États vides, messages d'erreur, pages légales (emplacements), suppression de compte, export de ses données, export PDF d'un rapport de live, partage par lien en lecture seule.
- Performances, accessibilité, surveillance des erreurs.

**Validé quand** : un vendeur qui n'a jamais vu l'outil obtient son premier rapport sans aide en moins de 5 minutes (à tester avec deux vraies personnes).

## Étape 9 — Abonnement
- Stripe : essai gratuit, offre payante, portail client, limites de l'offre gratuite.

## Étape 10 — API publique et webhooks
- Clés d'API dans Réglages, droits, limites de débit, documentation OpenAPI générée depuis les schémas Zod.
- Webhooks signés `stock.changed`, `import.completed`, `live.report_ready`, `article.created`, avec rejeu.

**Validé quand** : un script externe lit les lives et met à jour un stock avec une clé ; un webhook est reçu et vérifié.

## Étape 11 — Premier connecteur boutique
- WooCommerce ou Shopify : correspondance des références, envoi du stock, lecture des ventes du site comme un canal de plus.

---

## Après (à ne pas faire avant)
Application OAuth Whatnot et webhooks · envoi du stock vers Whatnot · export des retours TikTok · plusieurs boutiques et membres · comparaison d'animateurs · autres canaux · autres langues et devises · commentaire de live rédigé par IA (option) · connexion directe aux API des plateformes.

## Risques à garder en tête
- **Une plateforme change un export** : le lecteur doit échouer proprement et dire quelle colonne manque ; garder les fichiers de test à jour ; bouton « envoyer ce fichier au support » (avec consentement).
- **API Whatnot récente** (ouverte le 29/10/2026, plusieurs changements par semaine, dont un cassant) : épingler la version du document OpenAPI utilisée, relire le journal des modifications avant chaque mise en production, échouer proprement sur un champ inconnu.
- **L'argent Whatnot** : les frais réels viennent du rapport financier demandé par l'API, avec jusqu'à 24 heures de retard ; son CSV réel n'a pas encore été vu (`docs/02c` §6).
- **Clés des vendeurs** : une fuite serait le pire incident possible. On ne peut pas vérifier qu'une clé collée est limitée : chiffrement, aucun journal, liste fermée de routes, et passage à OAuth dès que possible (`docs/02c` §5 et §7).
- **Format du fichier Whatnot non vérifié** : `docs/02b` vient de la documentation publique. Ne rien coder dessus sans fichier réel.
- **Exports partiels** : première cause de chiffres faux ; le tutoriel doit insister sur l'onglet « Toutes ».
- **Rattachement des fiches** : une mauvaise fusion fausse la marge et le stock de deux articles ; d'où la confirmation obligatoire hors référence identique, et un bouton « Détacher ».
- **Confiance** : un seul chiffre faux et l'utilisateur part ; d'où les jeux de test et le dépliage jusqu'aux commandes.
