# 02c — API vendeur Whatnot (Seller API v2)

**C'est la voie principale pour Whatnot** : le vendeur colle une clé, ses lives, ses commandes **et ses frais réels** arrivent tout seuls. L'import de fichier (`docs/02b`) n'est plus qu'un secours.

> **Sources.** Le document OpenAPI 2.0.0 fourni le 07/12/2026 : **`reference/whatnot-openapi.json` fait foi** (document propriétaire de Whatnot : dépôt privé, ne pas le redistribuer). Les types de l'adaptateur sont générés depuis lui. Authentification, débit et webhooks : documentation https://developers.whatnot.com/ lue le même jour. API ouverte à tous les vendeurs depuis le 29/10/2026, encore très mouvante (voir le journal des modifications).
>
> **Vérifié le 07/12/2026 sur un vrai compte** (vendeur français, EUR) : 200 commandes, 71 lives terminés dont 15 avec leurs chiffres, 100 fiches, un rapport financier d'une semaine (231 lignes). Réponses anonymisées dans `fixtures/whatnot/api/`. Réponses aux questions ouvertes et écarts : §6. Il n'y a pas de bac à sable.

## 1. Accès

| Sujet | Fait |
|---|---|
| Adresse de base | `https://api.whatnot.com/seller-api/rest/v2` |
| En-tête | `Authorization: Bearer <jeton>` |
| Jeton personnel | préfixe `wn_pat_tk_` ; créé par le titulaire du compte dans le tableau de bord développeur (`whatnot.com/dashboard/developer?tab=tokens`) ; affiché une seule fois ; expiration au choix (7, 30, 60, 90 jours, date libre, aucune) |
| OAuth 2.0 | code d'autorisation ; `https://api.whatnot.com/seller-api/rest/oauth/authorize`, `…/oauth/token` ; métadonnées `https://api.whatnot.com/.well-known/oauth-authorization-server/seller-api` ; jetons `wn_access_tk_` ; `POST /users/disconnect` retire l'installation |
| Débit | 10 requêtes/s par vendeur et par application ; 429 + `Retry-After` |
| Pagination | `limit` (1 à 50, défaut 10), `cursor`, `reverse` (défaut `true` = plus récent d'abord) ; réponse `{ data, next_cursor }` |
| Montants | objet `Money` : `amount` **chaîne décimale en unité principale**, `currency` ISO 4217 → convertir en centimes par lecture de chaîne, jamais par flottant. **Observé : sans décimale ou avec deux** (`"34"`, `"0.64"`, `"1932.20"`) |
| Dates | ISO 8601 UTC |
| Erreurs | `missing-scope` (403), `unauthenticated` (401), `rate-limited` (429), `service-unavailable` (503)… |

### Autorisations à demander au vendeur (cinq cases, pas une de plus)

| Autorisation | Libellé Whatnot | Pour |
|---|---|---|
| `read:orders` | Read your orders | commandes et lignes |
| `read:shows` | Read your shows | lives |
| `read:reports` | Read your financial reports | chiffres d'un live, lecture des rapports |
| `write:reports` | Generate reports about your finances | **demander** le rapport financier (seule « écriture » : elle ne modifie rien chez le vendeur) |
| `read:inventory` | Read your product inventory | fiches, variantes, références, stock |

**Jamais** : `write:orders`, `write:shipments`, `write:inventory`, `write:merchandising`. **Pas en v1** : `read:customers` (nom et pseudo des acheteurs) — on n'en a pas besoin, voir §3.

## 2. Les routes utilisées

| Route | Autorisation | Ce qu'on en tire |
|---|---|---|
| `GET /users/me` | — | vérifier la clé ; `id`, `username`, `seller_currency`, `country_code` |
| `GET /orders` | `read:orders` | commandes, plus récentes d'abord ; **aucun filtre de date ni de statut** |
| `GET /orders/{id}/items` | `read:orders` | lignes : **un appel par commande** (paginé lui aussi : `limit`, `cursor`) |
| `GET /shows?status=…` | `read:shows` | lives ; **le statut par défaut est `scheduled`** : demander explicitement `ended`, `live`, `stopped` ; pas de filtre de date |
| `GET /analytics/shows/{show_id}` | `read:reports` | chiffres du live calculés par Whatnot |
| `POST /reports` puis `GET /reports/{id}` | `write:reports`, `read:reports` | rapport financier : **les frais réels**, une ligne par transaction |
| `GET /products`, `GET /products/{id}/variants` | `read:inventory` | fiches, variantes, `sku`, `external_id`, prix, stock |

Aucune autre route d'écriture n'apparaît dans le code.

## 3. Les objets

**Commande** (`Order`) : `id` · `status` (`pending`, `pending_fulfillment`, `completed`, `cancelled`, `failed`) · `show_id` (nul hors live) · `transaction_type` (`buy_it_now`, `auction`, `giveaway`, `other`) · `amounts` { `subtotal` prix des articles, `shipping` port facturé à l'acheteur, `tax`, `applied_discount` coupon vendeur, `total` payé par l'acheteur } · `created_at`, `updated_at`, `cancelled_at` · `buyer` (nul sans `read:customers`).

> **La commande ne porte ni commission, ni frais de paiement, ni net.** Les frais viennent du rapport financier.

**Ligne** (`OrderItem`) : `id`, `order_id`, `product_id`, `variant_id`, `product_external_id`, `variant_external_id`, `purchased_item` { `title`, `description`, `sku` au moment de l'achat }, `quantity`, `unit_price`, `price_includes_tax`, `shipment_id`.

**Live** (`Show`) : `id`, `title`, `status` (`scheduled`, `live`, `stopped`, `ended`, `cancelled`), `visibility`, `scheduled_start_at` (l'OpenAPI dit qu'il n'est **pas** mis à jour au démarrage ; observé : égal à `ShowAnalytics.start_time` à moins d'une seconde près sur 15 lives sur 15 — on prend quand même `start_time`), `ended_at`, `created_at`, `updated_at`.

**Chiffres d'un live** (`ShowAnalytics`) : `calculation_status` (`NOT_ENDED`, `PENDING`, `GENERATED`, `WILL_NOT_BE_CALCULATED`) · `start_time` (**début réel**) · `stream_minutes` · `sales` (brut) · `estimated_earnings` (peut être négatif) · `orders_count`, `average_order_value` (hors cadeaux) · `giveaway_orders_count`, `giveaway_spend` · `buyers_count`, **`first_time_buyers_count`, `returning_buyers_count`** · spectateurs (`total_views`, `distinct_viewers_count`, `max_concurrent_viewers`) · `average_rating`. Tout est nul tant que le statut n'est pas `GENERATED` ; **observé : aussi nul (`orders_count`, `sales`…) sur un live `GENERATED` sans vente** (2 sur 15). `stream_minutes` = `ended_at − start_time` **arrondi à la minute la plus proche** (15 sur 15) : une durée d'horloge, pas un temps d'antenne.

**Rapport** (`Report`) : `POST /reports` avec `report_parameters` { `report_type`, … } → création `pending`, génération asynchrone → `GET /reports/{id}` jusqu'à `completed` → `report_url` (CSV). Une demande identique déjà en cours ou récente renvoie le même rapport. Types : `seller_financial_report`, `analytics_overview_report` (une ligne par jour), `analytics_livestreams_report` (une ligne par live).

### Le rapport financier (`seller_financial_report`) — la source des frais

Paramètres : `start_date`, `end_date` (UTC, sur la date de **fin de transaction** ; une semaine par défaut). **Les données peuvent avoir jusqu'à 24 heures de retard.**

Une ligne CSV par transaction, colonnes dans cet ordre :

`transaction_completed_at_utc` · `order_placed_at_utc` · `seller_id` · **`transaction_type`** · `transaction_message` · **`order_id`** · `listing_title` · `listing_description` · `product_category` · `buy_format` · `sale_type` · `quantity_sold` · **`sku`** · `cost_of_goods` · **`livestream_id`** · `livestream_title` · `buyer_name` · `buyer_state` · `buyer_country` · `shipment_id` · `transaction_currency` · **`transaction_amount`** · `buyer_paid` · `original_item_price` · `coupon_cost` · `post_coupon_price` · **`seller_shipping_charge`** · **`commission_fee`** · **`commission_tax`** · **`processing_fee`** · **`processing_fee_tax`** · `ledger_transaction_id`

- `transaction_type` : `ORDER_EARNINGS`, `SHIPPING_CHARGE`, `CARRIER_ADJUSTMENT`, `CARRIER_ADJUSTMENT_REFUND`, `ORDER_REFUND`, `ORDER_REFUND_SHIPPING_COSTS`, `APPEALED_ORDER_REFUND`, `APPEALED_ORDER_REFUND_SHIPPING_COSTS`, `TIP`.
- `transaction_amount` : montant signé de la transaction (négatif pour les charges et remboursements), en unité principale. **Vérifié sur 228 lignes `ORDER_EARNINGS` sur 228** : `transaction_amount = post_coupon_price − commission_fee − commission_tax − processing_fee − processing_fee_tax − seller_shipping_charge`. Les frais sont des **nombres positifs** à soustraire (aucun négatif) ; seul `transaction_amount` est signé.
- Les colonnes d'article ne sont remplies que sur `ORDER_EARNINGS` ; ailleurs les montants valent `0.0`. **Aucune cellule de montant vide** sur 231 lignes.
- **Format observé** : virgule, fins de ligne CRLF, sans BOM, une ligne d'en-têtes, guillemets seulement si nécessaire ; dates `YYYY-MM-DD HH:MM:SS.ffffff` en UTC sans fuseau ; nombres avec un point et **une ou deux décimales** (`34.0`, `3.54`).
- **Cadeau** : ligne `ORDER_EARNINGS` avec `buy_format = GIVEAWAY`, prix `0.0`, `seller_shipping_charge` = port pris en charge par le vendeur, `transaction_amount` négatif d'autant.
- **Pourboire** (`TIP`) : `order_id` vide, `order_placed_at_utc = 1970-01-01 00:00:00` (valeur sentinelle, sans fraction), `quantity_sold = 0`, `livestream_id` rempli, montant positif sans frais.
- `buy_format` : `AUCTION`, `GIVEAWAY` observés ; `sku` et `sale_type` vides sur tout le rapport de ce vendeur.
- Le rapport ne contient ni le port payé par l'acheteur ni la taxe collectée : ils sont dans la commande (`amounts.shipping`, `amounts.tax`).
- `buyer_name` (pseudo) et `buyer_state` : **ne jamais les stocker** ; les ignorer à la lecture. **`transaction_message` non plus** : sur un `TIP`, il contient le pseudo de l'acheteuse (« Received a tip from … »).
- `buyer_paid` : égal à `amounts.total` de la commande dans 160 cas sur 177, pas toujours ; non utilisé.
- `report_url` : adresse S3 présignée (`seller-reports-prod.s3.amazonaws.com`), valable 7 jours (`X-Amz-Expires=604800`) ; à télécharger **sans** l'en-tête `Authorization` de Whatnot, et hôte à autoriser côté serveur.

C'est le même contenu que le « Seller Weekly Orders Report » de `docs/02b`, avec des en-têtes en minuscules.

## 4. Conséquences pour le moteur

**Capacités de l'adaptateur `whatnot`** (`docs/03` §12.1, code : `packages/core/src/channels/whatnot/`) : `sessions: provided` · `fees: api_report` · `hasCancellations: true` (`status = cancelled`, `cancelled_at`) · `hasPending: true` (commande connue, pas encore dans le rapport financier) · `ads: manual` (rien sur la promotion dans l'API) · `platformCollectsVat: false` (déduction du §6 point 9, à confirmer).

Types de l'adaptateur : schémas Zod **générés** depuis l'OpenAPI (`pnpm whatnot:types` → `api-schemas.gen.ts` ; un test échoue s'ils ne correspondent plus). Toute réponse est validée ; un statut inconnu arrête la lecture plutôt que de produire un chiffre faux ; un champ inconnu est ignoré.

**Correspondance vers le modèle commun**

| Modèle commun | Whatnot |
|---|---|
| ligne de commande | `OrderItem` + sa commande ; clé `(whatnot, order.id, listing_key)` |
| `listing_key` | `variant:<variant_id>`, sinon `product:<product_id>`, sinon `sku:<sku>`, sinon `title:<titre normalisé>` |
| référence pour le rattachement aux articles | `purchased_item.sku`, sinon `variant_external_id` |
| fiche d'une ligne de règlement | aucune dans le rapport : le moteur prend celle de la commande quand elle n'en a qu'une (`docs/03` §12.1) |
| date de paiement | inconnue (l'API ne la donne pas) : jamais devinée |
| origine | `show_id` rempli → live ; sinon « autre » |
| CA produits | `amounts.subtotal` moins le coupon vendeur ; réparti entre les lignes au prorata de `unit_price × quantity` |
| total payé | `amounts.total` (taxe comprise : info-bulle) |
| annulée | `status ∈ {cancelled, failed}` — **l'état de la commande l'emporte sur le rapport** : une commande annulée peut garder sa ligne `ORDER_EARNINGS` (§6, point 4) ; une `failed` n'y apparaît jamais |
| cadeau | `transaction_type = giveaway` |
| live | `show_id` ; début = `ShowAnalytics.start_time`, à défaut première commande (sinon pas de session) ; fin = `ended_at`, à défaut début + `stream_minutes`, à défaut ouverte. Chiffres repris seulement si `GENERATED` et remplis |
| ligne de règlement | une ligne du rapport financier ; clé `ledger_transaction_id` ; rattachée par `order_id` |
| commission · frais de paiement · taxes sur frais · expédition | `commission_fee` · `processing_fee` · `commission_tax + processing_fee_tax` · `seller_shipping_charge` et les lignes `SHIPPING_CHARGE` / `CARRIER_ADJUSTMENT*` |
| remboursements | lignes `ORDER_REFUND*`, corrigées par `APPEALED_*` |
| pourboires | lignes `TIP` (revenu sans article) |
| nouvelles clientes / habituées | `first_time_buyers_count` / `returning_buyers_count` du live — **pas de pseudo ni d'identifiant d'acheteur chez nous** (`buyer` n'est jamais lu) |
| estimation de Whatnot | `estimated_earnings`, gardée à part. **Recoupement vérifié** : sur les deux lives de l'échantillon entièrement réglés, notre réglé égale l'estimation au centime (1 261,32 € et 1 111,38 €) |

**Frais d'une commande Whatnot**, dans l'ordre de `docs/03` §12.8 :
1. ses lignes du rapport financier (réel) ;
2. commande de moins de 48 heures absente du rapport : taux constaté sur les 60 derniers jours du compte (« estimé ») ;
3. compte sans aucune transaction terminée : taux saisi par le vendeur (« taux saisi ») ;
4. rien : « avant frais ».

Dans le rapport d'un live, `estimated_earnings` est affiché à part, sous le nom « Estimation Whatnot », jamais mélangé à nos calculs : il sert de recoupement.

**Synchronisation** (exécutée par `packages/services`, planifiée par l'adaptateur)

- *Première fois* : `GET /users/me` → `GET /orders` par pages de 50 jusqu'au bout → lignes de chaque commande → `GET /shows` pour `ended`, `live`, `stopped` → chiffres de chaque live terminé → rapports financiers par fenêtres d'une semaine depuis la plus ancienne commande → `GET /products` et variantes. À 5 requêtes par seconde : environ 4 minutes pour 1 000 commandes. Progression affichée.
- *Ensuite* (toutes les heures ; toutes les 10 minutes quand un live est `live` ou terminé depuis moins de 3 heures) : `GET /orders` depuis le plus récent, en s'arrêtant quand une page entière est déjà connue **et** plus vieille que 30 jours — pas de filtre de date, et une commande ancienne peut changer de statut : les 30 derniers jours sont donc toujours relus ; lignes des commandes nouvelles ou modifiées seulement (`updated_at`) ; lives non finalisés ; **un rapport financier par jour** couvrant les 8 derniers jours (retard de 24 h, remboursements tardifs).
- Rapport : demander, puis interroger `GET /reports/{id}` toutes les 5 secondes, 2 minutes au plus ; sinon la fenêtre reste « en souffrance » dans le curseur et est redemandée à la synchronisation suivante. Le CSV est lu en mémoire puis jeté.
- Mise en œuvre (`api-plan.ts`) : `plan` est rappelé avec les réponses déjà reçues et rend les requêtes qui manquent, chacune avec une clé stable ; `GET /users/me` seul d'abord ; une réponse en erreur arrête sa branche. Curseur conservé par les services : date de la synchronisation, `updated_at` des commandes lues, lives aux chiffres définitifs, dernier rapport reçu, fenêtres en souffrance. Curseur illisible → première synchronisation.
- `GET /products` et variantes : autorisés, **pas encore appelés** (les lignes de commande portent déjà produit, variante et référence) ; utiles plus tard pour le catalogue.
- 429 : attendre `Retry-After`. 401 : connexion « à reconnecter », arrêt. 403 `missing-scope` : dire quelle case manque.

## 5. Sécurité de la clé (non négociable)

Une clé ouvre le compte vendeur du client : c'est le secret le plus sensible du produit.

- **On ne peut pas lire les autorisations d'un jeton personnel** : aucune route ne les liste. On vérifie donc celles qu'il nous faut en appelant les cinq routes de lecture (`missing-scope` dit laquelle manque), et **on ne peut pas refuser une clé trop large**. D'où trois règles : le tutoriel montre exactement les cinq cases ; le code n'appelle **que** les routes du §2 (un test échoue si une autre route d'écriture que `POST /reports` apparaît) ; la connexion OAuth, où c'est nous qui fixons les autorisations, remplace la clé collée dès que possible.
- La clé est envoyée une fois au serveur, **chiffrée au repos** (AES-256-GCM côté application, clé de chiffrement hors de la base : `docs/04` §8), **jamais renvoyée au navigateur**, jamais écrite dans un journal ni un message d'erreur. L'interface n'en montre que les 4 derniers caractères.
- Les appels à Whatnot partent **du serveur uniquement**.
- « Déconnecter » efface la clé aussitôt (OAuth : `POST /users/disconnect`) ; le vendeur est invité à la supprimer aussi côté Whatnot.

## 6. Vérifié sur un vrai compte (07/12/2026)

Échantillon (`fixtures/whatnot/api/`) : un vendeur français en EUR ; les 200 commandes les plus récentes (28/11 → 04/12 : 175 enchères, 25 cadeaux ; 168 `pending_fulfillment`, 9 `completed`, 6 `cancelled`, 17 `failed`), une ligne chacune ; 71 lives `ended`, 15 avec leurs chiffres ; 100 fiches et leurs variantes ; un rapport financier sur la fin de transaction du 30/11 au 07/12 (228 `ORDER_EARNINGS`, 3 `TIP`). Chaque chiffre ci-dessous est recalculé sur ces fichiers, sauf mention « d'après l'enregistrement » (constat fait sur les réponses brutes, que l'anonymisation ne laisse plus vérifier).

1. **Format du CSV** — ✅ voir §3 : virgule, CRLF, sans BOM, frais positifs, seul `transaction_amount` signé, identité des montants vraie sur 228 lignes sur 228, aucune cellule de montant vide.
2. **Commande à plusieurs articles** — ⚠️ **non observé**. Les 200 commandes ont une seule ligne de quantité 1, et le rapport a exactement une ligne `ORDER_EARNINGS` par `order_id` (228 sur 228). Rapprochement par `order_id` ; si une commande avait plusieurs lignes, la règle actuelle (prorata) s'appliquerait, sans preuve.
3. **Identifiants** — ✅ `order_id` du rapport = `Order.id` : les 177 commandes du rapport présentes dans l'échantillon ont le même pseudonyme dans les deux (les 51 autres sont plus anciennes que la 200ᵉ commande). `livestream_id` = `Show.id` = `Order.show_id` (3 lives sur 3). Format brut d'après l'enregistrement : `Order.id` numérique, `Show.id` uuid — à garder en chaînes.
4. **Ordre et mises à jour** — ✅ `GET /orders` est trié par **`created_at` décroissant** (0 inversion sur 200) et non par `updated_at` (11 inversions). Annulation : `cancelled_at` rempli, `updated_at` à 2–4 ms de lui. `failed` : `cancelled_at` nul, `updated_at` 2 s après la création, jamais dans le rapport. ⚠️ **2 commandes annulées gardent une ligne `ORDER_EARNINGS` positive**, sans `ORDER_REFUND` dans la semaine ; 4 autres annulées n'y sont pas. Remboursement après livraison : non observé.
5. **Délai d'apparition** — la ligne `ORDER_EARNINGS` existe **dès le paiement, avant l'expédition** (les 168 `pending_fulfillment` sont dans le rapport). `transaction_completed_at_utc − order_placed_at_utc` : médiane 2,2 h, maximum 41 h. Génération du rapport : 1 s pour une semaine (d'après l'enregistrement). Un seul relevé ne mesure pas le retard d'ingestion annoncé (24 h) : on garde la règle des 48 h.
6. **Validité de `report_url`** — ✅ 7 jours (`X-Amz-Expires=604800`), hôte `seller-reports-prod.s3.amazonaws.com` (d'après l'enregistrement : l'URL n'est pas conservée).
7. **Live interrompu puis repris** — ⚠️ **non observé**. Sur 15 lives, `stream_minutes` = `ended_at − start_time` arrondi à la minute la plus proche : une coupure serait donc probablement comptée dans la durée.
8. **Dépense de promotion** — ✅ rien dans l'OpenAPI ni dans les réponses : saisie manuelle (`ads: manual`).
9. **TVA, vendeur français** — `price_includes_tax = false` sur 200 lignes sur 200. `amounts.tax` = `amounts.shipping / 6` (TVA à 20 % **comprise dans le port**) sur 119 des 123 commandes avec port ; 0 sinon. `total = subtotal + shipping` sur 197 commandes sur 200 (la taxe ne s'ajoute pas ; aucune remise `applied_discount` observée). Lecture : Whatnot ne collecte pas de TVA sur les articles, seulement celle du port qu'il facture → `platformCollectsVat: false` pour les articles. ⚠️ Déduction à confirmer auprès de Whatnot ou du comptable.
10. **OAuth** — non vérifiable par l'API : déclaration de l'application, adresse de retour et webhooks se règlent dans le tableau de bord développeur. Ouvert.
11. **Conditions d'utilisation pour un service tiers** — non vérifiable par l'API, à lire par le propriétaire du produit. Ouvert.

**Écarts et surprises**
- **`buyer` est rempli** (identifiant et pseudo) sur les 200 commandes, alors que le §3 le dit nul sans `read:customers`. Soit la clé de l'enregistrement avait cette autorisation, soit l'API le renvoie quand même. Dans les deux cas : l'adaptateur ignore `buyer`, rien n'est stocké.
- **3 commandes sur 200 où `total ≠ subtotal + shipping`** : une `failed` (total = sous-total, port absent), une `pending_fulfillment` (total = port seul, 3,54 €), une `completed` (total 22 € pour un sous-total de 32 €, sans remise déclarée). Inexpliqué : le règlement du rapport fait foi pour l'argent ; `amounts.total` n'est qu'un « payé par les clientes ».
- **Aucune référence** chez ce vendeur : `sku`, `variant_id`, `product_external_id`, `variant_external_id` nuls sur les 200 lignes, `sku` vide dans le rapport. `listing_key` retombe sur `product_id` ; chaque lot d'enchère est une fiche. Le rattachement par référence entre canaux ne s'applique pas à ce compte ; le jeu croisé de l'étape 3 est dérivé de ces réponses (trois lots reçoivent un produit et la référence d'un article TikTok : `packages/core/test/whatnot-cross.test.ts`).
- Commission très variable (souvent nulle), frais de paiement autour de 2 % de (prix + port) : aucun taux constant, aucun taux prérempli.
- Les 200 commandes les plus récentes couvrent 6 jours : la première synchronisation d'un compte actif se compte en milliers de commandes, et autant d'appels pour les lignes (une par commande).
- **Produit modèle** : 175 lignes sur 200 partagent le même `product_id` (« VU A L'ECRAN - LIRE LA NOTE… », titres numérotés `#1`…`#63`), 13 un autre (cadeaux). Le vendeur réutilise une fiche pour des lots différents : la fiche Whatnot est alors ce modèle, pas l'objet vendu. Marge par fiche sans grand sens pour ce compte ; le résultat du live et du canal, lui, est juste.
- Le rapport donne le même `shipment_id` pseudonymisé aux 3 pourboires et à 2 ventes : probablement une valeur sentinelle commune côté Whatnot, que l'anonymisation ne laisse pas voir. Ne pas s'en servir pour les pourboires.

## 7. Clé collée aujourd'hui, un clic demain

| | A. Clé personnelle (v1) | B. OAuth (dès que l'application est déclarée) |
|---|---|---|
| Geste du vendeur | crée un jeton, coche cinq cases, le colle | clique « Connecter Whatnot », accepte |
| Autorisations | choisies par le vendeur, non vérifiables | fixées par nous |
| Mises à jour | interrogation périodique | webhooks `orders.created`, `orders.updated`, `shows.started`, `shows.ended` + interrogation en filet de sécurité |
| Expiration | celle choisie par le vendeur : prévenir 7 jours avant | jeton de rafraîchissement |

Webhooks (documentation) : déclarés par application dans le tableau de bord développeur ; signature « Standard Webhooks » (`webhook-id`, `webhook-timestamp`, `webhook-signature`, HMAC-SHA256 en base64 sur `{id}.{timestamp}.{corps}`, secret sans son préfixe `wn_wh_`, rejet au-delà de 5 minutes) ; au moins une livraison, sans ordre garanti ; réponse 2xx sous 5 secondes. À réception : relire l'objet par l'API plutôt que croire le corps.

Le code de connexion est écrit pour que B ne soit qu'une autre façon d'obtenir un jeton.
