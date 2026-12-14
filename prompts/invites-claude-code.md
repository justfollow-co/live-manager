# Invites à donner à Claude Code

Une invite par étape de `docs/05-feuille-de-route.md`. Copie-colle le bloc, laisse Claude Code travailler, vérifie les critères, valide, puis passe à la suivante dans une **nouvelle session** (le fichier `CLAUDE.md` et les `docs/` lui redonnent le contexte à chaque fois).

Conseils d'usage :
- Demande-lui toujours de **proposer son plan avant de coder** et relis-le.
- Fais un commit (ou une demande de fusion) par étape ; ne mélange pas deux étapes.
- Si un test attendu ne passe pas, c'est le code qu'il faut corriger, pas le fichier attendu. La seule façon légitime de changer `fixtures/expected/` est de modifier `reference/compute.py` et `docs/03` en même temps, en le décidant toi-même.
- Quand il te pose une question de produit, la réponse est presque toujours dans `docs/01` ou `docs/03` : renvoie-le dessus.

---

## Démarrage (une seule fois)

```
Lis CLAUDE.md puis tous les fichiers de docs/ dans l'ordre, parcours fixtures/ et reference/compute.py, et ouvre design/maquette.html ainsi que les images de design/captures/.
Ne code rien pour l'instant.
Ensuite :
1. résume-moi en dix lignes ce que tu as compris du produit, du moteur de calcul et du modèle multi-canal ;
2. liste les points des documents qui te semblent ambigus ou contradictoires ;
3. lance `python3 reference/compute.py` et confirme que fixtures/expected/ ne change pas (git diff vide) ;
4. dis-moi ce qui manque (reference/whatnot-openapi.json, fixtures/whatnot/) pour pouvoir faire l'étape 3 ;
5. propose le plan détaillé de l'étape 0.
```

## Étape 0 — Socle

```
Réalise l'étape 0 de docs/05-feuille-de-route.md.
Espace de travail pnpm avec apps/web (Next.js App Router, TypeScript strict, Tailwind, shadcn/ui), packages/core (bibliothèque TypeScript pure, Vitest), packages/services et packages/db (vides pour l'instant).
ESLint, Prettier, scripts racine `test`, `lint`, `typecheck`, `dev`, et un workflow GitHub Actions qui les lance.
Mets à jour la section « Commandes » de CLAUDE.md avec les commandes réelles.
Montre-moi le plan avant de commencer, puis la preuve que les quatre commandes passent.
```

## Étape 1 — Modèle commun et adaptateur TikTok Shop

```
Réalise l'étape 1 dans packages/core, en suivant docs/04-architecture.md §3, docs/02-formats-tiktok.md et docs/03-regles-de-calcul.md §1, §2 et §12.1.
Commence par les types du modèle commun et l'interface ChannelAdapter, puis l'adaptateur tiktok-shop (détection des fichiers, lecteurs, normalisation).
Travaille en tests d'abord : écris les tests qui comparent ta sortie à fixtures/expected/imports.json et edge_cases.json, puis le code.
Contraintes : montants en centimes entiers, identifiants en chaînes, aucune dépendance à Node seul (le code doit tourner dans un navigateur), lecteur tolérant aux colonnes inconnues, erreurs typées avec un message en français destiné à l'utilisateur et l'identifiant du tutoriel à afficher.
Ajoute une règle de lint ou un test qui échoue si le mot « tiktok » apparaît dans packages/core hors de channels/tiktok-shop/ et du registre.
reference/compute.py est l'oracle : en cas de doute sur une règle, lis-le.
À la fin : liste des fonctions publiques du paquet, résultat des tests, et tout écart constaté entre les documents et les fichiers.
```

## Étape 2 — Calculs, articles et fiches

```
Réalise l'étape 2 dans packages/core, en suivant docs/03-regles-de-calcul.md §3 à §10 et §12.
Tests d'abord, contre fixtures/expected/lives.json, products.json, finance.json, stock.json, aux tolérances du §11.
Ajoute des tests unitaires synthétiques pour ce que les jeux de test ne couvrent pas : session à cheval sur minuit, grappe de moins de 5 commandes, cumul de publicité sur une période, changement de prix d'achat en cours de période, boutique assujettie à la TVA, prix d'achat saisis TTC, stock négatif.
Articles et fiches (§12.3 à §12.5) avec un second canal synthétique « test » déclaré seulement dans les tests : même référence sur deux canaux → un article, stock commun, marge par canal ; noms proches sans référence → proposition, jamais de fusion ; refus mémorisé.
Les constats automatiques (§10) vont dans un fichier de règles unique avec leurs seuils.
Ajoute le script `pnpm core:report <dossier>` qui affiche le résumé d'un dossier d'exports.
```

## Étape 3 — Adaptateur Whatnot (API d'abord)

```
Lis docs/02c-api-whatnot.md et reference/whatnot-openapi.json (le second fait foi ; signale tout écart).
1. Écris un script d'enregistrement hors de packages/core (scripts/whatnot-record.ts) qui lit la clé dans la variable d'environnement WHATNOT_API_KEY, n'appelle que les routes de docs/02c §2 (GET, plus POST /reports pour un rapport financier d'une semaine), respecte 4 requêtes par seconde, anonymise les réponses (identifiants, pseudos, titres de lives si je le demande) et les écrit dans fixtures/whatnot/api/. Il n'affiche jamais la clé et ne l'écrit nulle part. Je le lancerai moi-même.
2. D'après ces réponses, réponds par écrit aux onze points de docs/02c §6 et corrige docs/02c. Arrête-toi là et attends mon accord.
3. Génère les types depuis l'OpenAPI, puis écris l'adaptateur whatnot dans packages/core : api.plan, api.map, api.nextCursor, lecture du CSV du rapport financier, capacités de docs/02c §4, montants convertis en centimes par lecture de chaîne. Tests qui rejouent fixtures/whatnot/api/ sans réseau.
4. Frais : applique l'ordre de docs/03 §12.8 (lignes du rapport, sinon taux constaté du compte, sinon taux saisi par le vendeur, sinon « avant frais ») et teste les quatre cas ; aucun taux prérempli.
5. Jeu croisé : mêmes références sur TikTok et Whatnot → une ligne d'article pour deux fiches, stock commun, total tous canaux = somme des canaux.
6. Ajoute le test qui échoue si le code peut appeler une route Whatnot hors de la liste de docs/02c §2.
```

## Étape 4 — Comptes, boutique, base, démarrage

```
Réalise l'étape 4. Tout tourne sur mon serveur, sans service tiers : PostgreSQL dans Docker, schéma et migrations d'après docs/04-architecture.md §6, dans packages/db, avec les rôles séparés, les politiques RLS sur toutes les tables (acteur déclaré par transaction) et les types TypeScript générés depuis la base.
Comptes avec Better Auth (sessions en base, cookie, e-mail vérifié sans bloquer l'entrée), e-mails par SMTP et Mailpit en local, chiffrement AES-256-GCM des secrets, worker et file de tâches dans Postgres, docker-compose (application, worker, Postgres, Caddy) identique en local et sur le serveur, sauvegarde nocturne chiffrée avec restauration testée, docs/08-deploiement.md. Avant d'écrire ce guide, pose-moi les questions sur mon serveur.
Dans apps/web : inscription, connexion, mot de passe oublié, puis le démarrage en trois questions de docs/01 §7.1 (boutique, canaux, TVA et prix d'achat HT/TTC), puis le gabarit avec les cinq entrées de navigation (Accueil, Lives, Articles, Argent, Importer) et Réglages dans le menu du compte.
Reprends les jetons, les composants et le vocabulaire de docs/07-design.md ; design/maquette.html est la cible visuelle (clair et sombre, barre d'onglets en bas sur téléphone). Mets les jetons dans le thème Tailwind, pas en dur dans les composants.
Crée packages/services et fais passer toutes les lectures et écritures par lui ; expose les premières routes /api/v1 (session uniquement).
Écris les tests automatisés qui prouvent qu'un utilisateur ne peut pas lire ni écrire dans la boutique d'un autre, qu'une requête sans utilisateur déclaré ne lit rien, et que toute table de données a workspace_id et une politique RLS.
Dis-moi précisément ce que je dois préparer moi-même (serveur, domaine, SMTP, stockage des sauvegardes, variables d'environnement) et fournis .env.example.
À la fin : captures d'écran du démarrage et du gabarit à 375 et 1440 px, clair et sombre, que tu auras regardées toi-même.
```

## Étape 5 — Importer, avec les tutoriels

```
Réalise l'étape 5 d'après docs/04-architecture.md §4 et §5, docs/06-tutoriels.md et l'écran Importer de la maquette.
Une seule zone de dépôt pour tous les canaux : chaque adaptateur tente de reconnaître le fichier ; la lecture se fait dans un Web Worker avec packages/core ; le serveur ne reçoit que la liste blanche de champs, revalide avec Zod, pseudonymise l'acheteuse, enregistre par upsert.
Écran : dépôt de plusieurs fichiers, aperçu (canal, période, commandes, lives, nouveaux articles, complet ou partiel), validation, une carte par fichier attendu avec sa couverture, le tutoriel pas à pas du fichier choisi, frise de couverture par canal, journal, suppression d'un import.
Les tutoriels viennent de docs/06 : range leur contenu par canal dans l'adaptateur (channels/<canal>/tutorials.ts), prévois l'emplacement des captures (je les fournirai) et n'affiche jamais d'image inventée. Chaque message d'erreur de docs/06 §6 mène au bon tutoriel.
Tests : import des quatre fichiers TikTok de fixtures/ → 482 lignes de commande et 408 lignes de règlement en base ; réimport sans effet ; aucun champ interdit en base ; un fichier inconnu affiche le bon message.
Connexion Whatnot par clé d'après docs/04 §3 bis, docs/02c §5 et docs/06 §5 : champ « Colle ta clé », vérification des cinq autorisations (l'erreur missing-scope dit laquelle manque), chiffrement AES-256-GCM côté application (docs/04 §8), première synchronisation en tâche de fond avec progression, tâche planifiée, bouton Actualiser, Déconnecter, états « à reconnecter » et « expire bientôt » remontés dans « À faire ». C'est packages/services, appelé par le worker, qui exécute les requêtes planifiées par l'adaptateur ; packages/core ne touche pas au réseau.
Tests : la clé n'apparaît dans aucune réponse HTTP, aucun journal, aucune erreur (cherche les préfixes wn_pat_tk_ et wn_access_tk_) ; un 401 arrête les appels ; un 429 respecte Retry-After ; deux synchronisations ne tournent jamais en même temps pour la même connexion.
```

## Étape 6 — Articles

```
Réalise l'étape 6 d'après docs/01-produit.md §6 et §8, docs/03 §12.3 à §12.6 et l'écran Articles de la maquette.
Une ligne par article : prix d'achat et stock modifiables sur place, prix de revente et marge par canal, pastilles « À compléter · Stock bas · Nouveautés ». Saisie entièrement au clavier (Entrée et flèches pour passer à la ligne suivante, virgule ou point acceptés), « appliquer ce prix à toutes les variantes ».
File de rattachement : une proposition à la fois, « C'est le même article » / « Non », bouton « Détacher » dans le dépliage d'un article.
Calculateur de marge : prix d'achat + prix de revente → marge par canal d'après les frais constatés ; sans historique sur un canal, afficher « marge avant frais de plateforme » et rien d'autre.
Import et export CSV du catalogue, historique des prix.
Critère : après import des jeux de test et chargement des prix de fixtures/settings.json, l'écran Argent affiche un résultat de 4 369,97 €.
```

## Étape 7 — Accueil, Lives, Argent

```
Réalise l'étape 7 d'après docs/01-produit.md §8, docs/07-design.md §2 à §6 et la maquette.
Les indicateurs viennent de packages/core via packages/services, jamais de calculs refaits dans les composants. Cache par boutique, canal, période et version des données.
Chaque chiffre se déplie jusqu'aux commandes qui le composent. Une estimation porte « estimé ». Une donnée manquante s'affiche « — ». Une capacité absente d'un canal (annulations, à recevoir) s'affiche « — » avec son info-bulle.
Les règles de problème de docs/07 §2 vont dans un fichier unique avec leurs seuils, et alimentent « À faire ».
Dessine tous les états de docs/07 §6, y compris le compte vide.
Avant de me montrer quoi que ce soit, fais la passe de contrôle de docs/07 §8 : test Playwright des totaux connus sur les jeux de test, audit des mots, captures à 1440, 375, 3440 et en sombre que tu regardes réellement. Donne-moi la liste de ce que tu as corrigé après les avoir regardées.
```

## Étape 8 — Finitions

```
Réalise l'étape 8 : états vides, messages d'erreur, suppression de compte et export des données, export PDF et lien de partage d'un rapport de live, surveillance des erreurs.
Fais d'abord une revue critique de l'application telle qu'un vendeur la découvrirait sur son téléphone, sans aide : liste les 15 points les plus gênants (mots incompris, boutons en trop, étapes inutiles), et traite-les par ordre d'importance. Tout bouton qui ne sert pas à la question de l'écran est un candidat à la suppression.
```

## Étapes 9 à 11

```
Propose un plan détaillé pour l'étape [9 : abonnement Stripe | 10 : API publique et webhooks | 11 : premier connecteur boutique], avec les décisions que je dois prendre (offres et limites ; droits des clés et événements ; quel connecteur en premier), avant tout code.
Pour l'étape 10 : les routes existent déjà en interne ; il s'agit d'ouvrir l'accès par clé, de documenter (OpenAPI généré depuis les schémas Zod) et de livrer les webhooks signés.
```

---

## Invites utiles en cours de route

**Un export ne passe plus (une plateforme a changé un format)**
```
Ce fichier ne s'importe plus : [chemin]. Compare ses en-têtes et ses valeurs au document de formats du canal (docs/02 ou docs/02b), dis-moi ce qui a changé, propose la correction du lecteur, ajoute un extrait anonymisé du fichier dans fixtures/edge/ avec son test, et mets à jour le document de formats.
```

**Un chiffre semble faux**
```
Le rapport du live du [date] affiche [valeur] pour [indicateur], je m'attendais à [valeur]. Retrouve les commandes qui composent ce chiffre, explique le calcul pas à pas selon docs/03, et dis-moi si c'est le code, la règle ou ma compréhension qui est en cause. Ne modifie rien avant de m'avoir répondu.
```

**Ajouter une règle de calcul**
```
Je veux ajouter [règle]. Mets à jour docs/03, puis reference/compute.py, régénère fixtures/expected/ et montre-moi le diff des fichiers attendus avant de toucher à packages/core.
```

**Ajouter un canal de vente**
```
Je veux ajouter le canal [nom]. Voici de vrais exports anonymisés : [chemins]. Écris d'abord sa page de formats (docs/02x), ses capacités (docs/04 §3), son tutoriel (docs/06), ses résultats attendus, puis l'adaptateur. Rien ne doit changer dans le moteur ni dans les écrans ; si tu penses le contraire, explique pourquoi avant de toucher quoi que ce soit.
```

**Changer le design**
```
Voici un exemple de design que j'aime : [image ou lien]. Dis-moi ce qui diffère de docs/07-design.md (couleurs, typographie, disposition, densité), propose les changements de jetons et de composants, mets à jour docs/07 et design/maquette.html, et montre-moi les captures avant de toucher à l'application. Les règles d'honnêteté et « zéro phrase » de docs/07 ne changent pas.
```

**Passer Whatnot en connexion en un clic (OAuth) et en temps réel (webhooks)**
```
Lis dans reference/whatnot-openapi.json et la documentation développeur de Whatnot comment une application OAuth est déclarée, installée par un vendeur et autorisée à recevoir des webhooks. Dis-moi ce que je dois faire moi-même dans le tableau de bord développeur (déclarer l'application, l'adresse de retour, l'adresse des webhooks, une éventuelle validation par Whatnot). Propose ensuite le plan : bouton « Connecter Whatnot », échange du code, stockage du jeton comme aujourd'hui, route POST /api/webhooks/whatnot avec vérification de signature Standard Webhooks, traitement idempotent, relecture de l'objet par l'API. La synchronisation planifiée reste en filet de sécurité.
```
