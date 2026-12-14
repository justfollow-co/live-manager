# CLAUDE.md

Instructions permanentes pour Claude Code sur ce dépôt.

## Le projet en trois phrases

Live Manager (nom de travail) est une application web pour les vendeurs qui font des lives sur TikTok Shop et sur Whatnot. Ils connectent Whatnot par sa clé d'API et déposent les exports TikTok, saisissent une fois leurs prix d'achat et leur dépense publicitaire, et obtiennent un rapport par live, leur marge par article et par canal, et leur résultat — les mêmes articles reliés entre les canaux. Tout le calcul est déterministe : pas d'IA dans le moteur.

## Où est la vérité

| Sujet | Fichier |
|---|---|
| Ce qu'on construit, pour qui, les écrans | `docs/01-produit.md` |
| Format exact des exports TikTok (vérifié sur de vrais fichiers) | `docs/02-formats-tiktok.md` |
| API vendeur Whatnot : routes, objets, rapport financier (frais), synchronisation, sécurité de la clé | `docs/02c-api-whatnot.md` ; le document OpenAPI `reference/whatnot-openapi.json` fait foi |
| Format des exports Whatnot en fichier (**documentation seulement, non vérifié**) | `docs/02b-formats-whatnot.md` |
| Règles de calcul, multi-canal, articles et fiches | `docs/03-regles-de-calcul.md` |
| Pile technique, adaptateurs de canal, données, API | `docs/04-architecture.md` |
| Déploiement sur le serveur, sauvegardes, restauration | `docs/08-deploiement.md` |
| Étapes et critères de validation | `docs/05-feuille-de-route.md` |
| Tutoriels d'import (contenu de l'écran Importer) | `docs/06-tutoriels.md` |
| Design : écrans, jetons, vocabulaire, contrôle | `docs/07-design.md` |
| Cible visuelle | `design/maquette.html`, `design/captures/` |
| Oracle des calculs | `reference/compute.py` |
| Jeux de test et résultats attendus | `fixtures/` et `fixtures/expected/` |

En cas de contradiction : les fichiers de `fixtures/` l'emportent sur `docs/02` ; `fixtures/expected/` et `reference/compute.py` l'emportent sur `docs/03`. Signale toute contradiction au lieu de trancher en silence.

## Règles non négociables

1. **Les résultats attendus ne se modifient pas pour faire passer un test.** Si `fixtures/expected/` doit changer, c'est une décision de produit : on modifie `docs/03` et `reference/compute.py`, on régénère, et on montre le diff avant de continuer.
2. **Le moteur vit dans `packages/core`** : fonctions pures, sans React, Next, base de données ni API propre à Node. Il doit tourner dans un navigateur. Aucun calcul métier dans les composants ou les routes.
3. **Argent en centimes entiers**, de la lecture du fichier jusqu'à l'affichage. Jamais de flottants pour des montants. Identifiants TikTok en chaînes (ils dépassent `Number.MAX_SAFE_INTEGER`).
4. **Données personnelles** : ne jamais stocker ni journaliser nom, téléphone, e-mail, adresse, code postal, message, numéro de suivi, compte bancaire, ni le pseudo d'une acheteuse en clair. Voir `docs/04` §5. Les jeux de test sont déjà anonymisés ; ne pas ajouter de fichier réel au dépôt.
5. **Isolation** : toute table de données porte `workspace_id` et une politique RLS (seules exceptions : les tables de comptes du schéma `auth`). L'application et le worker se connectent avec des rôles sans privilèges, ni propriétaires des tables ni `BYPASSRLS` ; chaque requête s'exécute dans une transaction qui déclare l'acteur, et sans acteur déclaré elle ne lit rien. Les migrations passent par un rôle séparé. **Le navigateur ne parle jamais à la base** : tout passe par `packages/services`. Voir `docs/04` §6 « Rôles et isolation ».
6. **Ne jamais inventer une colonne, un champ ou un comportement d'une plateforme.** Si l'information n'est pas dans `docs/02`, dans `reference/whatnot-openapi.json` ou dans un fichier de `fixtures/`, pose la question. **Whatnot : aucun code sur l'API sans le document OpenAPI dans `reference/`, aucun lecteur de fichier sans vrai fichier dans `fixtures/whatnot/`.**
7. **Ne jamais afficher un chiffre incomplet comme s'il était complet** : estimations étiquetées, données manquantes signalées, prix d'achat manquants annoncés.
8. Lecteurs de fichiers **tolérants** : colonnes retrouvées par leur nom, colonnes inconnues ignorées, erreurs claires en français pour l'utilisateur, avec le lien vers le bon tutoriel.
9. **Rien de propre à un canal hors de `packages/core/src/channels/<canal>/`.** Le moteur, la base et les écrans lisent les capacités de l'adaptateur (`docs/04` §3) ; ils ne testent jamais le nom d'un canal.
10. **Les écrans et les routes passent par la couche de service** (`packages/services`), jamais par la base directement : ce que l'écran peut faire, l'API doit pouvoir le faire.
11. **Jamais de rattachement automatique de deux fiches sur la seule ressemblance d'un nom** (`docs/03` §12.3).
12. **Interface** : jetons et vocabulaire de `docs/07`, zéro phrase sur les écrans de chiffres, une action principale par écran. Toute modification d'interface passe la passe de contrôle de `docs/07` §8, captures regardées à l'appui.
13. **Clés des plateformes et secrets du serveur** (`docs/02c` §5, `docs/04` §8) : les clés des plateformes sont chiffrées au repos (AES-256-GCM, clé de chiffrement en variable d'environnement, jamais en base). Elles, les adresses de connexion à la base (`DATABASE_*_URL`, qui contiennent un mot de passe) et les autres secrets (`BETTER_AUTH_SECRET`, `ENCRYPTION_KEYS`, `SMTP_PASSWORD`) ne sont jamais renvoyés au navigateur, jamais dans un journal, un message d'erreur, un test, un commit ou une capture. Une erreur se journalise par `createLogger` / `describeError` (`packages/db`) : code et message nettoyés, jamais l'objet d'erreur du pilote, qui transporte la connexion. Les seules routes Whatnot appelables sont celles de `docs/02c` §2 ; l'unique écriture est `POST /reports` (demande de rapport). `packages/core` ne fait aucun appel réseau ; les tests rejouent des réponses enregistrées et anonymisées.

## Conventions

- TypeScript strict, pas de `any`. Zod aux frontières (fichier → moteur, navigateur → serveur).
- Code, identifiants, noms de tables et messages de commit en anglais ; **tout texte visible par l'utilisateur en français**, centralisé pour une traduction future. Tutoiement, phrases courtes, pas de jargon comptable.
- Interface pensée d'abord pour un téléphone (375 px), puis étendue. Clair et sombre.
- Identifiants de canal : `tiktok_shop`, `whatnot`. Les heures Whatnot sont en UTC dans les fichiers.
- Dates : stockées en `timestamptz`, interprétées et affichées dans le fuseau de la boutique. Les exports de commandes TikTok sont en `MM/DD/YYYY h:mm:ss AM/PM`, les relevés en `YYYY/MM/DD`, les retours en `DD/MM/YYYY`.
- Nouvelle dépendance : la justifier en une ligne avant de l'ajouter. Vérifier la méthode d'installation actuellement recommandée pour SheetJS.
- Tests d'abord pour tout ce qui touche au moteur. Un bug corrigé = un test ajouté.
- Migrations SQL versionnées dans `packages/db`, jamais de modification manuelle de la base.

## Façon de travailler

- Une étape de la feuille de route à la fois. Proposer un plan, attendre l'accord, puis coder.
- Petits commits lisibles. À la fin d'une étape : résumé de ce qui est fait, preuve que les critères sont remplis, liste de ce qui reste ouvert.
- Poser une question plutôt que supposer dès qu'un choix engage le produit (une règle de calcul, une donnée conservée, un libellé important).
- Ne pas élargir le périmètre : ce qui est marqué « Ensuite » dans `docs/01` §9 reste pour plus tard.

## Commandes

Node 22 (`.nvmrc`), pnpm 10 par corepack (`packageManager` dans `package.json`).

| Commande | Effet |
|---|---|
| `pnpm install` | installe l'espace de travail (`apps/web`, `apps/worker`, `packages/core`, `packages/services`, `packages/db`, `scripts`) |
| `pnpm dev` | application web (Next.js) sur le port 3000 |
| `pnpm test` | Vitest dans chaque paquet (`pnpm --filter @live-manager/core test` pour un seul) ; le moteur échoue sous 90 % de couverture ; les tests de base demandent `TEST_DATABASE_ADMIN_URL` (sautés en local sans elle, obligatoires en CI) |
| `pnpm lint` | ESLint sur tout le dépôt, zéro avertissement |
| `pnpm typecheck` | TypeScript strict dans chaque paquet (`packages/core` compilé sans types Node) |
| `pnpm format:check` / `pnpm format` | Prettier : vérifier / corriger |
| `pnpm build` | compilation de l'application web |
| `pnpm check:soon` | après `pnpm build` : échoue s'il reste une pastille « bientôt » une fois l'étape 5 validée (étape en cours lue en tête de `docs/05`) |
| `pnpm e2e` | parcours de bout en bout (Playwright, 375 px) contre l'application, la base et Mailpit ; réutilise un `pnpm dev` lancé ; demande `DATABASE_ADMIN_URL` |
| `pnpm core:report <dossier>` | résumé d'un dossier d'exports dans la console (lit `settings.json` s'il y en a un) |
| `docker compose --profile dev up -d` | Postgres, accès local à la base et Mailpit (boîte de test des e-mails) ; variables dans `.env` (modèle : `.env.example`) |
| `pnpm worker` / `pnpm worker:build` | worker des tâches de fond en développement / compilé dans `apps/worker/dist` (avec le script de migration) pour l'image de production |
| `docker compose --profile app up -d` | toute la pile en mode production : migrations, application, worker, Caddy (HTTPS), sauvegardes ; `ops/restore-test.sh` sauvegarde, restaure dans un Postgres neuf et compare (`docs/08`) |
| `pnpm db:migrate` | crée les rôles et applique les migrations de `packages/db/migrations/` (variables `DATABASE_*`) |
| `pnpm db:types` | régénère `packages/db/src/types.gen.ts` depuis une base migrée de zéro ; un test échoue s'il n'est plus à jour |
| `pnpm whatnot:types` | régénère les schémas de l'adaptateur Whatnot (`packages/core/src/channels/whatnot/api-schemas.gen.ts`) depuis `reference/whatnot-openapi.json` |
| `pnpm whatnot:record` | enregistre un échantillon anonymisé de l'API Whatnot dans `fixtures/whatnot/api/` ; clé lue dans `WHATNOT_API_KEY`, lancé par le propriétaire du compte (voir `fixtures/whatnot/README.md`) |

Oracle : `python3 reference/compute.py` (nécessite `openpyxl==3.1.5`) régénère `fixtures/expected/` ; un `git diff` vide prouve que rien n'a bougé. L'intégration continue le vérifie à chaque poussée.

Versions épinglées : ESLint 9.39 et TypeScript 6.0, parce que typescript-eslint et `eslint-config-next` ne prennent pas encore en charge ESLint 10 ni TypeScript 7.
