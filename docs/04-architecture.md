# 04 — Architecture et modèle de données

Trois idées tiennent tout le reste :

1. **Un moteur pur** (`packages/core`) qui ne connaît ni l'interface ni la base.
2. **Un adaptateur par canal de vente** : TikTok Shop et Whatnot aujourd'hui, n'importe quel autre demain, sans toucher aux calculs ni aux écrans.
3. **Une couche de service unique** par laquelle passent l'interface, l'API publique et les futurs connecteurs. Ce que l'écran peut faire, l'API pourra le faire.

## 1. Faut-il de l'IA ? Non.

Lire un CSV, fusionner des lignes, détecter des sessions, calculer des marges : c'est de l'arithmétique sur des fichiers dont le format est connu. Du code classique le fait en quelques millisecondes, au centime près, de façon vérifiable et pour un coût nul par utilisateur. Une IA y serait plus lente, plus chère et moins fiable (elle peut se tromper d'un chiffre sans le dire).

Le rapprochement des fiches entre canaux (« c'est le même article ? ») se fait lui aussi sans IA : même référence, sinon similarité de texte, et c'est l'utilisateur qui confirme (`docs/03` §12.3).

L'IA n'a de place que dans deux options futures, facultatives et bornées : rédiger un commentaire de live à partir des indicateurs déjà calculés ; aider à lire un format inconnu en proposant une correspondance de colonnes que l'utilisateur valide. Le produit doit être complet sans elles.

## 2. Pile technique

| Besoin | Choix | Pourquoi |
|---|---|---|
| Application | **Next.js (App Router) + TypeScript strict** | un seul projet pour l'interface et le serveur |
| Base | **PostgreSQL** dans Docker (version majeure épinglée), jamais exposé sur Internet ; Row Level Security | isolation par boutique garantie par la base, pas par le code |
| Accès à la base | `pg` + **Kysely** ; types générés depuis la base (`kysely-codegen`) | requêtes typées sans ORM, la base reste la source du schéma |
| Comptes | **Better Auth**, auto-hébergé : sessions en base, cookie, inscription, connexion, mot de passe oublié, e-mail vérifié | bibliothèque maintenue, sans service tiers ; ses tables vivent dans notre base |
| Tâches de fond | **processus worker** séparé, file dans Postgres (`jobs`, `FOR UPDATE SKIP LOCKED`) | pas de service de plus ; une synchronisation Whatnot peut durer plusieurs minutes |
| E-mails | SMTP configurable par variables d'environnement (`nodemailer`) ; **Mailpit** comme boîte de test en développement | n'importe quel fournisseur, aucun e-mail réel envoyé en local |
| Interface | Tailwind CSS + shadcn/ui, Recharts ; jetons de `docs/07-design.md` | rapide à construire, propre sur mobile |
| Lecture des fichiers | Papa Parse (CSV), SheetJS (XLSX), **dans le navigateur**, dans un Web Worker | pas d'attente serveur, moins de données personnelles envoyées |
| Validation | Zod | schémas partagés navigateur / serveur / API |
| Tests | Vitest (moteur), Playwright (parcours clés et captures d'écran) | les résultats attendus doivent passer à chaque modification |
| Hébergement | **serveur du propriétaire** (VPS, accès root) : `docker-compose.yml` avec l'application, le worker, Postgres et **Caddy** (HTTPS automatique) ; le même fichier sert en local | aucune dépendance à un hébergeur ; un seul fichier à comprendre (`docs/08-deploiement.md`) |
| Sauvegardes | export chiffré de la base chaque nuit (`pg_dump` + **restic**), 14 jours conservés, copie hors du serveur ; restauration écrite et testée | une seule commande pour chiffrer, garder, copier et restaurer |
| Paiement (plus tard) | Stripe | abonnements |

```
apps/web/                 application Next.js (écrans, routes /api/v1)
apps/worker/              processus des tâches de fond (synchronisations, e-mails, tâches planifiées)
packages/core/            moteur : modèle commun, calculs, adaptateurs de canal
  src/model/              types du modèle commun (OrderLine, SettlementLine, LiveSession, Listing…)
  src/engine/             fusion, sessions, indicateurs, articles, finances, stock, constats
  src/channels/
    types.ts              interface ChannelAdapter
    registry.ts           liste des adaptateurs
    tiktok-shop/          lecteurs, détection de fichier, tutoriels, tests
    whatnot/              idem
packages/db/              schéma SQL, migrations, rôles et politiques RLS, types générés
packages/services/        couche de service : cas d'usage appelés par l'interface, l'API et le worker ; seul code qui parle à la base
docker-compose.yml        application, worker, migrations, Postgres, Caddy, sauvegardes (et Mailpit en local)
Dockerfile                images de production (application ; worker et migrations)
ops/                      Caddyfile, image et scripts de sauvegarde, test de restauration, script de déploiement
fixtures/                 jeux de test anonymisés + résultats attendus, par canal
reference/                script Python de référence (oracle)
design/                   maquette HTML de référence
docs/                     ce cahier des charges
```

`packages/core` tourne à l'identique dans le navigateur (aperçu instantané à l'import) et sur le serveur (recalculs).

**Le navigateur ne parle jamais à la base.** Il appelle les routes et les actions de `apps/web`, qui appellent `packages/services`, qui seul ouvre une connexion. Aucune information de connexion à la base n'existe côté client.

## 3. Les canaux : un adaptateur chacun

```ts
// packages/core/src/channels/types.ts — forme attendue
export interface ChannelAdapter {
  id: ChannelId;                       // 'tiktok_shop' | 'whatnot' | …
  label: string;                       // « TikTok Shop »
  capabilities: {
    sessions: 'detected' | 'provided'; // lives reconstruits ou fournis par le fichier
    fees: 'separate_file' | 'same_file' | 'api_report' | 'none';   // 'none' → taux saisi par le vendeur (docs/03 §12.8)
    hasCancellations: boolean;
    hasPending: boolean;               // sait-on ce qui reste à recevoir ?
    ads: 'manual' | 'from_file';
    platformCollectsVat: boolean | 'unknown';
  };
  fileKinds: FileKind[];               // types de fichiers acceptés, avec leur tutoriel
  detect(file: FileProbe): FileKind | null;       // d'après le nom, l'extension et les en-têtes
  parse(file: ParsedFile, kind: FileKind, ctx: ParseContext): ChannelImport;

  // Facultatif : canal qui se connecte par API (Whatnot). Purs eux aussi : ils reçoivent des réponses déjà lues.
  api?: {
    requiredScopes: string[];          // Whatnot : read:orders, read:shows, read:reports, write:reports, read:inventory
    allowedRoutes: ApiRoute[];         // liste fermée ; toute autre route est refusée par le client HTTP
    // Requêtes encore à faire d'après les réponses déjà reçues ; [] = fini. Rappelé en boucle par les services :
    // pagination, lignes de chaque commande, chiffres des lives, interrogation du rapport, téléchargement.
    plan(cursor: SyncCursor | null, responses: ApiResponse[], now: Date): ApiRequest[];
    map(responses: ApiResponse[], ctx: ParseContext): ChannelImport; // réponses → modèle commun
    nextCursor(responses: ApiResponse[], previous: SyncCursor | null, now: Date): SyncCursor;
  };
}

export interface ChannelImport {       // tout dans le modèle commun
  orderLines: OrderLine[];
  settlementLines: SettlementLine[];
  sessions: ProvidedSession[];         // vide si capabilities.sessions === 'detected'
  listings: Listing[];
  meta: { coversFrom: Date; coversTo: Date; isPartial: boolean; warnings: ImportWarning[] };
}
```

Règles :
- **Rien de propre à un canal en dehors de son dossier.** Le moteur, la base, les écrans ne testent jamais `if (channel === 'tiktok_shop')` ; ils lisent `capabilities`.
- La détection du fichier essaie tous les adaptateurs : l'utilisateur ne choisit jamais « quel type de fichier » à la main.
- Chaque adaptateur vient avec sa page `docs/02x`, ses jeux de test, ses résultats attendus et ses tutoriels (`docs/06`).
- Ajouter un canal (Shopify, Vinted, boutique en ligne…) = un dossier dans `channels/`, une ligne dans `registry.ts`, une valeur dans la table `sales_channels`.
- **Deux entrées possibles, une seule sortie** : fichier (`detect` + `parse`) et API (`api.plan` + `api.map`, importés par `importApiResponses`, même validation qu'un fichier ; leur type d'import a `source: 'api'`). Whatnot a les deux dès la v1 ; TikTok Shop n'a que le fichier pour l'instant. Le moteur ne fait **jamais** d'appel réseau : c'est `packages/services` qui exécute les requêtes planifiées par l'adaptateur et lui rend les réponses.

### 3 bis. Connexion et synchronisation d'un canal par API

1. **Connecter.** Le vendeur colle sa clé (`docs/06` §5). Le serveur appelle `GET /users/me` puis une lecture par autorisation requise (l'erreur `missing-scope` dit laquelle manque), chiffre la clé (AES-256-GCM, §8) et crée la connexion. Les autorisations d'un jeton personnel ne peuvent pas être lues : on ne peut pas refuser une clé trop large, d'où la liste fermée de routes (`docs/02c` §5). Rien n'est renvoyé au navigateur hormis l'état.
2. **Première synchronisation.** Tâche de fond, déposée dans la file et exécutée par le worker : `api.plan(null)` → commandes par pages de 50, lignes de chaque commande, lives, chiffres des lives, rapports financiers par semaine, produits — à 5 requêtes par seconde au plus (la limite est de 10), soit environ 4 minutes pour 1 000 commandes → `api.map` → même enregistrement qu'un import de fichier (étapes 4 du §4 : validation, pseudonymisation, upsert, rattachement des fiches, recalcul). Progression visible (« 1 240 commandes récupérées »).
3. **Ensuite.** Une tâche planifiée par le worker (toutes les heures, et toutes les 10 minutes pendant et après un live) relit les commandes des 30 derniers jours (l'API n'a pas de filtre de date), ne redemande les lignes que des commandes nouvelles ou modifiées, et demande une fois par jour le rapport financier des 8 derniers jours. Détail : `docs/02c` §4. Bouton « Actualiser » limité à une fois par minute.
4. **Erreurs.** 429 : attendre `Retry-After`, puis reculs exponentiels. 401 : connexion « à reconnecter », arrêt des appels, ligne dans « À faire ». Clé proche de l'expiration (7 jours) : ligne dans « À faire ».
5. **Plus tard, sans rien réécrire** : application OAuth (autre façon d'obtenir le jeton) et webhooks `orders.*` / `shows.*` vers `POST /api/webhooks/whatnot` (signature vérifiée, objet relu par l'API plutôt que cru sur parole, traitement idempotent), la tâche planifiée restant le filet de sécurité.

Tâches de fond : un **processus worker** séparé (`apps/worker`), lancé par le même `docker-compose.yml` que l'application. La file est une table Postgres (`jobs`) : l'application y dépose une tâche, le worker la prend par `SELECT … FOR UPDATE SKIP LOCKED`, avec nombre d'essais, reculs et date de prochaine tentative. Les tâches planifiées (synchronisations, purge quotidienne des sessions, codes, liens et compteurs expirés) sont déposées par le planificateur du worker lui-même, une fois par période (`lm.schedule_system_job`) ; aucun service extérieur ne déclenche quoi que ce soit. La sauvegarde n'est pas une tâche du worker : elle a son propre service (`backup`, planifié chaque nuit), qui détient le mot de passe des sauvegardes ; ni l'application ni le worker n'ont le mot de passe administrateur de la base (`docs/08`). Le worker bat toutes les 30 secondes (`lm.worker_beat`) ; la route de santé lit ce battement. Un verrou par connexion (verrou consultatif Postgres sur l'identifiant de connexion) empêche deux synchronisations simultanées. Le worker passe par `packages/services`, comme l'application.

## 4. Circuit d'un import

1. L'utilisateur dépose un ou plusieurs fichiers, de n'importe quel canal, mélangés.
2. Dans le navigateur (Web Worker) : chaque adaptateur tente `detect` ; lecture, normalisation, contrôle. Aperçu : canal, période, commandes, lives, nouveaux articles, export complet ou partiel.
3. À la validation, envoi au serveur des **seuls champs utiles** (liste blanche), par paquets.
4. Le serveur revalide (Zod), remplace le pseudo de l'acheteuse par une empreinte, enregistre par *upsert*, journalise l'import, rattache les fiches aux articles (`docs/03` §12.3), recalcule les sessions et invalide les agrégats.
5. Le fichier d'origine n'est **pas conservé**.

Idempotence : empreinte SHA-256 du fichier ; un fichier déjà importé est signalé et ignoré.

Fichier non reconnu : message clair et lien vers le tutoriel du canal le plus probable ; jamais d'import « à moitié ».

## 5. Données personnelles (RGPD)

Les exports contiennent des données des clientes du vendeur. Le service agit comme sous-traitant du vendeur.

- **Minimisation** : ne jamais envoyer ni stocker nom, téléphone, e-mail, adresse, code postal, messages, notes, numéro de suivi, compte bancaire. Garder : pays, région.
- **Pseudonymisation** : le pseudo de l'acheteuse est remplacé côté serveur par `HMAC-SHA256(secret de la boutique, canal + pseudo)`. Il sert seulement à compter les nouvelles clientes et les réachats. Le pseudo en clair n'est écrit nulle part.
- **Isolation** : toutes les tables de données portent `workspace_id` et une politique RLS ; l'application et le worker se connectent avec des rôles sans privilèges, qui ne sont pas propriétaires des tables et ne contournent pas la RLS (§6, « Rôles et isolation »).
- **Effacement** : suppression d'un import, d'une boutique, d'un compte, réellement destructive.
- Hébergement sur le serveur du propriétaire, situé dans l'Union européenne, copies de sauvegarde comprises. Politique de confidentialité et accord de sous-traitance à faire valider par un juriste avant l'ouverture au public.

## 6. Modèle de données

Montants en centimes (`bigint`). Dates en `timestamptz`, interprétées dans le fuseau de la boutique à l'import. Toute table de données porte `workspace_id` ; seules exceptions, les tables de comptes (schéma `auth`), qui appartiennent à une personne et non à une boutique.

```
-- Comptes (schéma auth, tables de Better Auth : noms et colonnes fixés par la bibliothèque)
auth.user, auth.session, auth.account, auth.verification
                    -- e-mail, e-mail vérifié, empreinte du mot de passe, sessions ; jamais lisibles par le rôle de l'application
profiles            (id = auth.user.id, created_at)            -- protégé par id = utilisateur courant
workspaces          (id, owner_id, name, timezone, currency,
                     vat_registered, vat_rate, purchase_prices_include_vat,
                     packaging_cost_cents, host_hourly_cost_cents, fixed_monthly_costs_cents,
                     returns_back_to_stock, data_version, onboarding_step)
workspace_secrets   (workspace_id, buyer_hash_secret_ciphertext, key_id)   -- chiffré comme les clés des plateformes (§8)
workspace_members   (workspace_id, user_id, role)                         -- plus tard

sales_channels      (workspace_id, channel, enabled, display_name,
                     manual_fee_rate_bp,   -- frais saisis par le vendeur quand le canal ne les fournit pas (docs/03 §12.8)
                     settings jsonb)          -- propres au canal : écart de session, coût moyen d'une enchère…

-- Connexion d'un canal par API (Whatnot en v1)
channel_connections (id, workspace_id, channel, method: personal_token|oauth,
                     secret_ciphertext bytea, -- AES-256-GCM : nonce ‖ texte chiffré ‖ étiquette ; jamais la clé en clair
                     secret_key_id,           -- identifiant de la clé de chiffrement utilisée (rotation, §8)
                     token_last4, scopes text[], expires_at, external_account_id,
                     status: active|needs_reconnect|expiring|disabled,
                     sync_cursor jsonb, last_sync_at, last_error_code, created_by, created_at)
sync_runs           (id, workspace_id, connection_id, kind: backfill|incremental|manual|webhook,
                     started_at, finished_at, status, requests, orders_upserted, error_code)

imports             (id, workspace_id, channel, kind, source: file|api, sync_run_id, file_name, file_sha256,
                     covers_from, covers_to, rows, orders, is_partial, has_cancellations,
                     stats jsonb, created_by, created_at, deleted_at)

-- Le catalogue du vendeur
articles            (id, workspace_id, name, is_gift, archived, created_from_listing_id)
article_variants    (id, workspace_id, article_id, sku text, color, size,
                     stock_alert_threshold)
variant_costs       (workspace_id, variant_id, effective_from, purchase_price_cents,
                     price_includes_vat)
stock_movements     (id, workspace_id, variant_id, at,
                     kind: initial|restock|inventory|adjustment, qty, note)

-- La façon dont chaque canal connaît un article
listings            (id, workspace_id, channel, listing_key text,          -- unique (workspace, channel, listing_key)
                     external_sku_id, seller_sku, title, variation,
                     last_unit_price_cents, first_seen_import_id, first_sold_at,
                     variant_id,                                            -- nul tant que non rattachée
                     match_status: auto_sku|confirmed|suggested|manual|unmatched,
                     rejected_variant_ids uuid[])

order_lines         (workspace_id, channel, order_id text, listing_key text, -- clé primaire composée
                     import_id, listing_id, title, variation, qty,
                     unit_price_cents, subtotal_before_cents, platform_discount_cents,
                     seller_discount_cents, line_paid_cents, is_gift, buy_format,
                     unit_cost_hint_cents,                                  -- coût fourni par le fichier (Whatnot), sinon nul
                     -- niveau commande, répété
                     created_at, paid_at, shipped_at, delivered_at, cancelled_at,
                     is_cancelled, never_paid, cancel_by, cancel_reason, status_raw,
                     order_amount_cents, shipping_paid_cents, shipping_original_cents,
                     shipping_seller_discount_cents, shipping_platform_discount_cents,
                     order_source,                                          -- LIVE / fiche produit / vidéo…
                     provided_session_key,                                  -- identifiant de live fourni par le canal
                     creator_handle, buyer_hash, country_code, region,
                     payment_method, package_id, source_updated_at)

settlement_lines    (workspace_id, channel, line_key text,                  -- clé primaire composée
                     import_id, statement_id, type, order_id, listing_key,
                     settled_at, order_created_date, qty,
                     total_settlement_cents,
                     customer_payment_cents, platform_support_cents, refund_cents,
                     commission_cents, payment_fee_cents, shipping_cents,
                     fee_tax_cents, promotion_cents, other_cents,           -- familles communes (docs/03 §12.2)
                     raw jsonb)                                             -- toutes les colonnes d'origine
payouts             (workspace_id, channel, payout_id, initiated_on, completed_on, status, amount_cents)

live_sessions       (id, workspace_id, channel, starts_at, ends_at, live_day, label, host, note,
                     source: detected|provided|manual, provided_session_key, locked)
ads_entries         (id, workspace_id, channel, platform, entered_on, cumulative_total_cents)

-- Ouverture (schéma présent dès le départ, écrans plus tard)
api_keys            (id, workspace_id, name, key_hash, scopes text[], last_used_at, revoked_at)
webhook_endpoints   (id, workspace_id, url, secret, events text[], enabled)
webhook_deliveries  (id, workspace_id, endpoint_id, event, payload jsonb, status, attempts, last_attempt_at)
connector_links     (id, workspace_id, kind: shopify|woocommerce|…, config jsonb, status)
external_mappings   (workspace_id, variant_id, connector_link_id, external_id)
audit_log           (id, workspace_id, actor, action, target, at)

-- File des tâches de fond (§3 bis)
jobs                (id, workspace_id, kind, payload jsonb, run_at, attempts, max_attempts,
                     locked_at, locked_by, finished_at, status: queued|running|done|failed, last_error_code)
subscriptions       (workspace_id, stripe_customer_id, plan, status, current_period_end)
```

Remarques :
- `raw jsonb` sur les lignes de règlement conserve tous les postes d'origine : rien n'est perdu quand une plateforme ajoute une colonne.
- Les commandes sont une **vue** agrégée de `order_lines`.
- `listing_key` : TikTok = `sku_id` ; Whatnot = `variant:<id>`, à défaut `product:<id>`, `sku:<référence>`, `title:<titre normalisé>` (`docs/02c` §4).
- `secret_ciphertext` n'est lisible que par le rôle du worker : le rôle de l'application peut l'écrire (connexion) mais pas le relire (droit de colonne retiré), et `packages/services` ne le renvoie jamais.
- Les indicateurs ne sont pas stockés : `packages/core` les calcule à partir des lignes, avec un cache par (boutique, canal, période, `data_version`).
- Volumétrie attendue : 20 000 à 100 000 lignes par boutique et par an. Index sur `(workspace_id, channel, created_at)`.

### Rôles et isolation

| Rôle | Utilisé par | Droits |
|---|---|---|
| `lm_owner` | les migrations seulement | propriétaire des schémas et des tables ; jamais utilisé par l'application ni le worker |
| `lm_auth` | Better Auth, dans l'application | lecture et écriture du schéma `auth` ; aucun droit sur les tables de données |
| `lm_app` | l'application (`packages/services`) | lecture et écriture des tables de données, **soumis à la RLS** ; ni propriétaire, ni `BYPASSRLS` |
| `lm_worker` | le worker (`packages/services`) | comme `lm_app`, plus la lecture des secrets chiffrés et la prise des tâches, **soumis à la RLS** |

- Chaque requête de `packages/services` s'exécute dans une transaction qui déclare d'abord l'acteur : `set_config('app.user_id', …, true)` pour l'application, `set_config('app.workspace_id', …, true)` pour le worker, qui agit pour une boutique à la fois. La valeur ne vit que le temps de la transaction.
- Les politiques lisent ces valeurs : une ligne est visible si sa boutique fait partie des boutiques dont l'utilisateur déclaré est membre (`workspace_members`, qui ne contient au départ que le propriétaire), ou, pour `lm_worker`, si c'est la boutique déclarée.
- **Sans acteur déclaré, une requête ne lit rien et n'écrit rien.**
- Trois tests obligatoires : toute table de données a `workspace_id` et une politique RLS ; deux comptes ne peuvent ni lire, ni créer, ni modifier, ni supprimer quoi que ce soit l'un chez l'autre, table par table ; une requête sans utilisateur déclaré ne lit rien.

## 7. Ouverture : une couche de service, une API, des webhooks

Pour que le produit se branche demain à autre chose sans être réécrit :

- **Couche de service** (`packages/services`) : `importFiles`, `listLives`, `getLiveReport`, `listArticles`, `updateArticleCost`, `setStock`, `matchListing`, `getMoneySummary`, `setAdsTotal`… Chaque fonction reçoit un acteur (utilisateur ou clé d'API) et vérifie ses droits. **Les composants et les routes n'accèdent jamais à la base directement.**
- **API REST `/api/v1`** : mince enveloppe autour de la couche de service, schémas Zod partagés, pagination par curseur, erreurs normalisées. Routes prévues : `GET /lives`, `GET /lives/{id}`, `GET /articles`, `PATCH /articles/{id}`, `GET /stock`, `PUT /stock/{variantId}`, `GET /sales`, `GET /money/summary`, `POST /imports`. La v1 les utilise en interne (session) ; l'accès par clé d'API s'ouvre à l'étape « API ». Étape 4 : `GET /account` (adresse de la session, adresse confirmée ou non, état : écran de choix, question du démarrage ou application), `POST /workspace` (première question), `GET`/`PATCH /workspace`, `POST /workspace/review`, `POST /onboarding/channels`, `POST /onboarding/vat`, `GET /channels`, `PUT /channels/{channel}` — liste fermée dans `packages/services/src/api/v1.ts` (9 routes, validée le 14/12/2026), erreurs `{ error: { code, message } }`. Chaque route a son test sans session (401) et chaque écriture son test d'origine (403).
- **Clés d'API** : créées dans Réglages, affichées une seule fois, stockées hachées, avec des droits (`read`, `write:stock`, `write:articles`, `write:imports`).
- **Webhooks sortants** : `stock.changed`, `import.completed`, `live.report_ready`, `article.created` — signés (HMAC), rejoués en cas d'échec. C'est ce qu'un connecteur Shopify ou WooCommerce écoute pour mettre son stock à jour.
- **Connecteurs boutique** : des clients de cette API. Le pont est la **référence (SKU)** de la variante d'article.
- **Connexion directe aux plateformes** : faite pour Whatnot dès la v1 (§3 bis). Une autre plateforme qui ouvre son API suit le même chemin : elle alimente le même `ChannelImport` qu'un fichier.
- Versionner l'API (`/v1`) ; ne jamais casser une route publiée.

## 8. Sécurité et exploitation

- RLS activée et testée sur toutes les tables, avec les trois tests de §6 « Rôles et isolation ». Le navigateur ne parle jamais à la base.
- **Postgres n'est jamais exposé sur Internet** : il n'écoute que sur le réseau interne de Docker. Pare-feu du serveur : 80 et 443 ouverts, SSH par clé seulement ; rien d'autre (`docs/08-deploiement.md`).
- Aucun secret dans le dépôt ; variables d'environnement documentées dans `.env.example`, lues au démarrage et validées par Zod (le processus refuse de démarrer s'il en manque une).
- **Clés des plateformes confiées par les vendeurs** : chiffrées **AES-256-GCM côté application** (nonce aléatoire de 96 bits par chiffrement, identifiant de connexion en données associées). La clé de chiffrement vient d'une variable d'environnement (`ENCRYPTION_KEYS` : liste `identifiant:clé de 32 octets en base64`, la première chiffre, toutes déchiffrent), **jamais de la base** ni des sauvegardes. Chaque secret stocke l'identifiant de la clé utilisée : changer de clé = ajouter la nouvelle en tête, lancer la tâche de rechiffrement, retirer l'ancienne. Jamais renvoyées au navigateur, jamais journalisées, routes appelables en liste fermée, effacées à la déconnexion (`docs/02c` §5). Un test automatisé vérifie qu'aucune réponse d'API ni aucun journal ne contient une chaîne commençant par `wn_pat_tk_` ou `wn_access_tk_`.
- Limites : taille de fichier (20 Mo), nombre de lignes par import, débit des appels (par utilisateur et par clé).
- Journal d'erreurs sans données personnelles.
- Comptes : mots de passe hachés par Better Auth, sessions en base, cookie `HttpOnly`, `Secure`, `SameSite=Lax` ; limites de tentatives sur connexion et mot de passe oublié. E-mail vérifié : on entre tout de suite (`requireEmailVerification: false`), le message de confirmation part à l'inscription et « Confirme ton e-mail » reste dans « À faire », avec un bouton pour le renvoyer, tant que `emailVerified` est faux. La confirmation est exigée, côté serveur, avant toute action sensible : connecter une clé de plateforme, créer une clé d'API, partager un rapport, payer.
- Codes à 6 chiffres (confirmation de l'adresse, mot de passe oublié) : valables 10 minutes, 5 essais par code, renvoi une fois par minute et par adresse ; stockés en empreinte HMAC (secret de l'application), jamais en clair. Limites par IP (Better Auth) **et** par adresse (empreinte de l'adresse comme clé, jamais l'adresse) sur la connexion, l'envoi et la vérification des codes. Inscription, mot de passe oublié et renvoi du code répondent pareil qu'un compte existe ou non ; la vraie propriétaire d'une adresse reçoit un avis si quelqu'un tente de s'inscrire avec. Un e-mail ne contient que le code. Seuls les chemins utiles de Better Auth sont servis (`AUTH_PATHS`), les autres répondent 404.
- **Adresse non confirmée et boutique reprise** (décision A du 14/12/2026) : on entre tout de suite après l'inscription ; si l'adresse appartient à quelqu'un d'autre, la connexion qui suit échoue avec le message habituel (jamais « ce compte existe déjà »). Sans adresse confirmée, ni clé de plateforme ni clé d'API : vérifié par le service et par la base (politiques restrictives, `lm.current_user_email_verified()`). « Mot de passe oublié » réussi = preuve de possession : mot de passe remplacé, adresse confirmée, toutes les sessions fermées, compteur de connexion de l'adresse remis à zéro. Si l'adresse n'avait jamais été confirmée et que la boutique contient des données (tables de `packages/services/src/workspace/tables.ts`), la connexion suivante n'ouvre que l'écran « Une boutique existe déjà sur ce compte, créée le … » : « C'est la mienne, je la garde » ou « Je repars de zéro » (`lm.restart_workspace` efface la boutique et tout son contenu ; la nouvelle naît à la première question du démarrage). Aucun autre écran ni route avant ce choix (409 `workspace_review_required`).
- **Code de confirmation de l'adresse sous session** (décision du 14/12/2026) : la demande, le renvoi et la saisie du code (`/email-otp/send-verification-otp`, `/email-otp/verify-email`) exigent la session du compte dont l'adresse est en jeu. Contrôle fait avant Better Auth (`createAuthHandler`) : sans session, 401 ; avec la session d'un autre compte, 403 ; dans les deux cas aucun e-mail ne part et aucun compteur ne bouge (limites par IP et par adresse, essais du code). Le chemin d'envoi n'accepte que le type « confirmation d'adresse ». Pas de lien dans cet e-mail : un tiers sans la session ne peut plus ni faire tourner le code ni épuiser ses essais.
- **Mot de passe oublié par lien** (décision du 14/12/2026) : l'e-mail présente d'abord un bouton, puis le code. Le lien porte un jeton de 32 octets aléatoires dans le fragment (`/nouveau-mot-de-passe#jeton=…`), jamais dans le chemin ni les paramètres : il n'apparaît dans aucun journal ni aucun Referer ; la page le lit et l'envoie par POST (`/api/auth/password-reset/link`) avec le nouveau mot de passe. Stocké en empreinte HMAC (`auth.reset_link`), usage unique, valable 30 minutes ; les 3 derniers jetons non expirés restent valables (redemander un code n'annule pas le lien reçu) ; aucun compteur par adresse (seule la limite par IP). Le lien ne connecte jamais et suit les règles de la décision A ; après un nouveau mot de passe, par code ou par lien, les autres liens et le code en cours ne servent plus. Compte jamais confirmé dont la boutique n'a que ses réglages de démarrage : la réinitialisation l'efface sans rien demander, retour aux trois questions.
- Une seule boutique par compte en v1 : la règle n'est que dans la fonction `lm.create_workspace`, aucune contrainte du schéma ne l'impose ; la lever = une migration qui remplace cette fonction.
- Routes qui modifient (POST, PUT, PATCH, DELETE) : l'origine de la requête (`Origin`, à défaut `Referer`) doit être celle de l'application, sinon 403. Les secrets du serveur (connexion à la base, clés de chiffrement, SMTP) ne sont importables que depuis du code serveur : l'application n'atteint `packages/services` que par `apps/web/server/`, qui importe `server-only` (la compilation échoue si un composant client l'importe ; vérifié), et ESLint interdit d'importer les services, la base ou Better Auth ailleurs dans `apps/web` (types seuls permis). `packages/services` lui-même n'importe pas `server-only`, qui lève une erreur hors de Next (worker, tests). Au démarrage, l'application et le worker valident leurs variables et s'arrêtent si l'une manque (`instrumentation.ts`).
- E-mails par SMTP (variables d'environnement) ; en développement, Mailpit les reçoit tous et n'en envoie aucun.
- **Sauvegardes** : chaque nuit, `pg_dump` chiffré par restic, 14 jours conservés, copie hors du serveur ; la restauration est écrite dans `docs/08-deploiement.md` et testée (l'intégration continue restaure une sauvegarde dans un Postgres neuf et vérifie les données). Les clés de chiffrement des secrets ne sont jamais dans la sauvegarde. Export complet de ses données par l'utilisateur (CSV).
- Route de santé `GET /api/health` : base joignable, migrations à jour, worker vivant (dernier battement) ; ne renvoie aucun détail interne.
