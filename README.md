# Live Manager — kit de démarrage

Tout ce qu'il faut pour faire développer par Claude Code un tableau de bord de marge pour les vendeurs en live : **TikTok Shop et Whatnot dès le départ**, d'autres canaux ensuite, les mêmes articles reliés entre les canaux.

Ce dépôt ne contient pas encore l'application : il contient son cahier des charges, les règles de calcul vérifiées sur de vraies données, des jeux de test, la maquette, les tutoriels d'import et les invites à donner à Claude Code étape par étape.

## Contenu

```
CLAUDE.md                      règles permanentes lues par Claude Code à chaque session
docs/
  01-produit.md                le problème, les principes d'expérience, les canaux, les articles, les écrans
  02-formats-tiktok.md         format exact des exports TikTok (vérifié sur de vrais fichiers)
  02b-formats-whatnot.md       format des exports Whatnot en fichier (documentation publique, à confirmer)
  02c-api-whatnot.md           API vendeur Whatnot : connexion par clé, ce qui est établi, ce qu'il faut vérifier
  03-regles-de-calcul.md       fusion, lives, indicateurs, marge, résultat, stock ; §12 : multi-canal et articles
  04-architecture.md           pile technique, adaptateurs de canal, schéma de base, API et webhooks
  05-feuille-de-route.md       12 étapes avec critères de validation
  06-tutoriels.md              « comment télécharger tes commandes, tes paiements… » : contenu de l'écran Importer
  07-design.md                 direction, écrans, jetons, vocabulaire, passe de contrôle
design/
  maquette.html                la cible visuelle (à ouvrir dans un navigateur)
  captures/                    captures de référence
prompts/
  invites-claude-code.md       l'invite à copier pour chaque étape
fixtures/                      extraits anonymisés de vrais exports TikTok + réglages de test
  expected/                    résultats que le moteur doit reproduire
  edge/                        cas limites
  whatnot/                     à remplir avec de vrais exports Whatnot
reference/
  compute.py                   implémentation de référence des calculs (l'oracle)
  whatnot-openapi.json         description officielle de l'API Whatnot (fait foi pour l'adaptateur)
```

## Mise en route

1. Ouvre `design/maquette.html` dans ton navigateur : c'est à ça que l'application doit ressembler. Si tu veux une autre direction, c'est le moment de le dire (`docs/07` §9).
2. Crée un dépôt **privé** sur GitHub et pousse ce dossier tel quel.
3. Ouvre le dépôt dans Claude Code et copie l'invite « Démarrage » de `prompts/invites-claude-code.md`.
4. Enchaîne les étapes, une par session, en vérifiant les critères de `docs/05-feuille-de-route.md` avant de passer à la suivante.

Tout tourne sur ton propre serveur (VPS dans l'Union européenne, accès root) : application, worker, base et HTTPS dans un seul `docker-compose.yml` (`docs/08-deploiement.md`, écrit à l'étape 4). À prévoir : un nom de domaine, un compte SMTP pour les e-mails et un espace de stockage hors du serveur pour les sauvegardes ; Stripe à l'étape 9.

## Ce que tu dois fournir

| Quoi | Pour quelle étape | Pourquoi |
|---|---|---|
| Une clé Whatnot de ton propre compte, avec les cinq autorisations de `docs/02c` §1, donnée à Claude Code par variable d'environnement au moment du développement (jamais dans le dépôt ni dans une conversation) | 3 et 5 | il n'y a pas de bac à sable : on enregistre quelques vraies réponses, on les anonymise, on teste dessus |
| Les libellés exacts des menus (Seller Center, Seller Hub) | 5 | ils sont marqués ⚠︎ dans `docs/06` |
| Une capture d'écran par étape de tutoriel (liste dans `docs/06` §7) | 5 | les tutoriels sont prêts, il manque les images |
| Ton avis sur la maquette, ou un exemple de design que tu aimes | 4 | plus tôt c'est dit, moins c'est cher à changer |

## Les choix déjà faits

- **Pas d'IA dans les calculs** : code déterministe, coût nul par utilisateur (`docs/04` §1).
- **Un adaptateur par canal** : TikTok et Whatnot produisent le même modèle de données ; ajouter un canal ne touche ni aux calculs ni aux écrans (`docs/04` §3).
- **Whatnot par son API** : le vendeur colle sa clé une fois ; ses lives, ses commandes et ses **frais réels** se mettent à jour seuls (`docs/02c`, `docs/04` §3 bis). Clé chiffrée, liste fermée de routes. Le document de l'API est dans `reference/whatnot-openapi.json` (propriété de Whatnot : ne pas le publier). TikTok reste par fichiers tant que son API demande une application partenaire validée.
- **Un catalogue, plusieurs canaux** : l'article porte le prix d'achat et le stock ; chaque plateforme y rattache ses fiches. Rattachement automatique par référence identique, proposé par ressemblance, toujours confirmé (`docs/03` §12.3).
- **Trois questions à l'inscription** : boutique, canaux, TVA et prix d'achat HT/TTC. Le reste a une valeur par défaut.
- **Évolutif** : une couche de service unique, une API `/api/v1`, des clés et des webhooks prévus dans le schéma dès le premier jour (`docs/04` §7).
- **Le moteur avant l'interface** : les étapes 1 à 3 se valident sans écran, contre des résultats attendus.
- **Lecture des fichiers dans le navigateur** : instantané, et les données personnelles inutiles ne quittent pas l'ordinateur du vendeur.
- **Next.js + PostgreSQL sur ton serveur** : aucune dépendance à un hébergeur. Comptes par une bibliothèque auto-hébergée (Better Auth), isolation par boutique garantie par la base (RLS), sauvegardes chiffrées hors du serveur (`docs/04` §2 et §8).

## À savoir

- Les fichiers de `fixtures/` viennent de vrais exports : clientes, adresses et identifiants sont anonymisés, le nom de la marque est remplacé, mais les titres de produits, les prix de vente et les prix d'achat de `settings.json` sont réels. Garde le dépôt privé ou remplace-les avant de l'ouvrir.
- Les règles TikTok ont été établies sur une boutique française, en euros, de septembre à novembre 2026. Un autre pays ou une autre langue d'interface demandera des ajustements du lecteur (`docs/02` §1.7).
- Les chiffres de la maquette sont fictifs : ils ne disent rien des frais réels de Whatnot.
- Avant d'ouvrir au public : faire valider le traitement des données personnelles, les conditions d'utilisation et le traitement de la TVA par un juriste et un comptable (`docs/04` §5, `docs/03` §12.6).

## Développer

Prérequis : Node 22 (`.nvmrc`) et pnpm 10, activé par corepack (la version exacte est dans `package.json` → `packageManager`) ; Python 3 pour l'oracle.

```
corepack enable
pnpm install
pnpm dev            # application web sur http://localhost:3000
pnpm test           # tests (Vitest) de tous les paquets
pnpm lint           # ESLint, zéro avertissement toléré
pnpm typecheck      # TypeScript strict, tous les paquets
pnpm format:check   # Prettier (pnpm format pour corriger)
pnpm build          # compilation de l'application web
```

Base de données locale (Docker) : `cp .env.example .env`, remplacer les « change-moi », puis

```
docker compose --profile dev up -d   # Postgres, accès local à la base, Mailpit
set -a; . ./.env; set +a
pnpm db:migrate                      # rôles et migrations
pnpm test                            # avec les tests d'isolation par boutique
```

Espace de travail :

| Dossier | Rôle |
|---|---|
| `apps/web` | application Next.js (App Router) + Tailwind |
| `packages/core` | moteur de calcul pur : ni React, ni Next, ni base de données, ni module Node (vérifié par le lint et par les types) |
| `apps/worker` | tâches de fond : synchronisations, e-mails, tâches planifiées (à partir de l'étape 4) |
| `packages/services` | couche de service appelée par l'interface, l'API et le worker ; seul code qui parle à la base |
| `packages/db` | migrations PostgreSQL, rôles et politiques RLS, types générés (à partir de l'étape 4) |

L'intégration continue (`.github/workflows/ci.yml`) lance format, lint, types, tests et compilation, puis régénère `fixtures/expected/` avec l'oracle et échoue au moindre écart.

## Vérifier l'oracle

```
pip install openpyxl==3.1.5
python3 reference/compute.py
git diff fixtures/expected      # doit être vide
```
