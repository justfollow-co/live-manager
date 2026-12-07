# 02c — API vendeur Whatnot (Seller API v2)

**C'est la voie principale pour Whatnot** : le vendeur colle une clé, ses lives, ses commandes **et ses frais réels** arrivent tout seuls. L'import de fichier (`docs/02b`) n'est plus qu'un secours.

> **Sources.** Le document OpenAPI 2.0.0 fourni le 07/12/2026 : **`reference/whatnot-openapi.json` fait foi** (document propriétaire de Whatnot : dépôt privé, ne pas le redistribuer). Les types de l'adaptateur sont générés depuis lui. Authentification, débit et webhooks : documentation https://developers.whatnot.com/ lue le même jour. API ouverte à tous les vendeurs depuis le 29/10/2026, encore très mouvante (voir le journal des modifications).
>
> **Vérifié le 07/12/2026 sur un vrai compte** (vendeur français, EUR) : 200 commandes, 71 lives terminés, 15 chiffres de live, 100 fiches, un rapport financier d'une semaine (231 lignes). Réponses anonymisées dans `fixtures/whatnot/api/` (script `scripts/whatnot-record.ts`). Réponses et écarts : §6. Il n'y a pas de bac à sable.

## 1. Accès

| Sujet | Fait |
|---|---|
| Adresse de base | `https://api.whatnot.com/seller-api/rest/v2` |
| En-tête | `Authorization: Bearer <jeton>` |
| Jeton personnel | préfixe `wn_pat_tk_` ; créé par le titulaire du compte dans le tableau de bord développeur (`whatnot.com/dashboard/developer?tab=tokens`) ; affiché une seule fois ; expiration au choix (7, 30, 60, 90 jours, date libre, aucune) |
| OAuth 2.0 | code d'autorisation ; `https://api.whatnot.com/seller-api/rest/oauth/authorize`, `…/oauth/token` ; métadonnées `https://api.whatnot.com/.well-known/oauth-authorization-server/seller-api` ; jetons `wn_access_tk_` ; `POST /users/disconnect` retire l'installation |
| Débit | 10 requêtes/s par vendeur et par application ; 429 + `Retry-After` |
| Pagination | `limit` (1 à 50, défaut 10), `cursor`, `reverse` (défaut `true` = plus récent d'abord) ; réponse `{ data, next_cursor }` |
| Montants | objet `Money` : `amount` **chaîne décimale en unité principale**, `currency` ISO 4217 → convertir en centimes par lecture de chaîne, jamais par flottant. **Observé : 0, 1 ou 2 décimales** (`"34"`, `"1932.2"`, `"3.54"`) |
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

**Live** (`Show`) : `id`, `title`, `status` (`scheduled`, `live`, `stopped`, `ended`, `cancelled`), `visibility`, `scheduled_start_at` (l'OpenAPI dit « pas mis à jour au démarrage » ; **observé : égal à `ShowAnalytics.start_time` à moins d'une seconde près sur 15 lives sur 15** — ne pas s'y fier pour autant, prendre `start_time`), `ended_at`, `created_at`, `updated_at`.

**Chiffres d'un live** (`ShowAnalytics`) : `calculation_status` (`NOT_ENDED`, `PENDING`, `GENERATED`, `WILL_NOT_BE_CALCULATED`) · `start_time` (**début réel**) · `stream_minutes` · `sales` (brut) · `estimated_earnings` (peut être négatif) · `orders_count`, `average_order_value` (hors cadeaux) · `giveaway_orders_count`, `giveaway_spend` · `buyers_count`, **`first_time_buyers_count`, `returning_buyers_count`** · spectateurs (`total_views`, `distinct_viewers_count`, `max_concurrent_viewers`) · `average_rating`. Tout est nul tant que le statut n'est pas `GENERATED` ; **observé : aussi nul quand le live est `GENERATED` sans aucune vente** (2 lives sur 15). `orders_count` exclut les cadeaux.

**Rapport** (`Report`) : `POST /reports` avec `report_parameters` { `report_type`, … } → création `pending`, génération asynchrone → `GET /reports/{id}` jusqu'à `completed` → `report_url` (CSV). Une demande identique déjà en cours ou récente renvoie le même rapport. Types : `seller_financial_report`, `analytics_overview_report` (une ligne par jour), `analytics_livestreams_report` (une ligne par live).

### Le rapport financier (`seller_financial_report`) — la source des frais

Paramètres : `start_date`, `end_date` (UTC, sur la date de **fin de transaction** ; une semaine par défaut). **Les données peuvent avoir jusqu'à 24 heures de retard.**

Une ligne CSV par transaction, colonnes dans cet ordre :

`transaction_completed_at_utc` · `order_placed_at_utc` · `seller_id` · **`transaction_type`** · `transaction_message` · **`order_id`** · `listing_title` · `listing_description` · `product_category` · `buy_format` · `sale_type` · `quantity_sold` · **`sku`** · `cost_of_goods` · **`livestream_id`** · `livestream_title` · `buyer_name` · `buyer_state` · `buyer_country` · `shipment_id` · `transaction_currency` · **`transaction_amount`** · `buyer_paid` · `original_item_price` · `coupon_cost` · `post_coupon_price` · **`seller_shipping_charge`** · **`commission_fee`** · **`commission_tax`** · **`processing_fee`** · **`processing_fee_tax`** · `ledger_transaction_id`

- `transaction_type` : `ORDER_EARNINGS`, `SHIPPING_CHARGE`, `CARRIER_ADJUSTMENT`, `CARRIER_ADJUSTMENT_REFUND`, `ORDER_REFUND`, `ORDER_REFUND_SHIPPING_COSTS`, `APPEALED_ORDER_REFUND`, `APPEALED_ORDER_REFUND_SHIPPING_COSTS`, `TIP`.
- `transaction_amount` : montant signé de la transaction (négatif pour les charges et remboursements), en unité principale. **Vérifié sur 228 lignes `ORDER_EARNINGS` sur 228 :** `transaction_amount = post_coupon_price − commission_fee − commission_tax − processing_fee − processing_fee_tax − seller_shipping_charge`. Les frais sont des **nombres positifs** à soustraire ; seul `transaction_amount` est signé.
- Les colonnes d'article ne sont remplies que sur `ORDER_EARNINGS` ; sur les autres lignes, les colonnes de montant valent `0.0` (jamais vides).
- **Cadeau** : ligne `ORDER_EARNINGS` avec `buy_format = GIVEAWAY`, prix `0.0`, `seller_shipping_charge` = port payé par le vendeur, `transaction_amount` négatif de ce montant. Son `transaction_message` cite une autre référence de commande (22 caractères, ≠ `order_id`) : l'ignorer.
- **Pourboire** (`TIP`) : `order_id` vide, `order_placed_at_utc = 1970-01-01 00:00:00` (valeur sentinelle), `quantity_sold = 0`, `livestream_id` rempli.
- **Format réel** : virgule, fins de ligne CRLF, sans BOM, une ligne d'en-têtes, guillemets seulement si nécessaire. Dates `YYYY-MM-DD HH:MM:SS.ffffff` en UTC sans fuseau (sans fraction sur la sentinelle). Nombres avec point, 1 ou 2 décimales (`34.0`, `3.54`), aucune cellule de montant vide. `sku` et `sale_type` vides sur tout le rapport de ce vendeur.
- Le rapport ne contient ni le port payé par l'acheteur ni la taxe collectée : ils sont dans la commande (`amounts.shipping`, `amounts.tax`).
- `buyer_name` (pseudo) et `buyer_state` : **ne jamais les stocker** ; les ignorer à la lecture. **`transaction_message` aussi** : sur un `TIP` il contient le pseudo de l'acheteuse (« Received a tip from … »).
- `report_url` : adresse S3 présignée (`seller-reports-prod.s3.amazonaws.com`), valable 7 jours ; la télécharger **sans** l'en-tête `Authorization` de Whatnot.

C'est le même contenu que le « Seller Weekly Orders Report » de `docs/02b`, avec des en-têtes en minuscules.

## 4. Conséquences pour le moteur

**Capacités de l'adaptateur `whatnot`** (`docs/03` §12.1) : `sessions: provided` · `fees: api_report` · `hasCancellations: true` (`status = cancelled`, `cancelled_at`) · `hasPending: true` (commande connue, pas encore dans le rapport financier) · `ads: manual` (rien sur la promotion dans l'API).

**Correspondance vers le modèle commun**

| Modèle commun | Whatnot |
|---|---|
| ligne de commande | `OrderItem` + sa commande ; clé `(whatnot, order.id, listing_key)` |
| `listing_key` | `variant_id`, sinon `product_id`, sinon `sku`, sinon titre normalisé |
| référence pour le rattachement aux articles | `purchased_item.sku`, sinon `variant_external_id` |
| CA produits | `amounts.subtotal` moins le coupon vendeur ; réparti entre les lignes au prorata de `unit_price × quantity` |
| total payé | `amounts.total` (taxe comprise : info-bulle) |
| annulée | `status ∈ {cancelled, failed}` — **l'état de la commande l'emporte sur le rapport** : une commande annulée garde sa ligne `ORDER_EARNINGS` (voir §6.4) ; une `failed` n'y apparaît jamais |
| cadeau | `transaction_type = giveaway` |
| live | `show_id` ; début = `ShowAnalytics.start_time`, à défaut première commande ; durée = `stream_minutes`, à défaut `ended_at − début` |
| ligne de règlement | une ligne du rapport financier ; clé `ledger_transaction_id` ; rattachée par `order_id` |
| commission · frais de paiement · taxes sur frais · expédition | `commission_fee` · `processing_fee` · `commission_tax + processing_fee_tax` · `seller_shipping_charge` et les lignes `SHIPPING_CHARGE` / `CARRIER_ADJUSTMENT*` |
| remboursements | lignes `ORDER_REFUND*`, corrigées par `APPEALED_*` |
| pourboires | lignes `TIP` (revenu sans article) |
| nouvelles clientes / habituées | `first_time_buyers_count` / `returning_buyers_count` du live — **pas de pseudo ni d'identifiant d'acheteur chez nous** |

**Frais d'une commande Whatnot**, dans l'ordre de `docs/03` §12.8 :
1. ses lignes du rapport financier (réel) ;
2. commande de moins de 48 heures absente du rapport : taux constaté sur les 60 derniers jours du compte (« estimé ») ;
3. compte sans aucune transaction terminée : taux saisi par le vendeur (« taux saisi ») ;
4. rien : « avant frais ».

Dans le rapport d'un live, `estimated_earnings` est affiché à part, sous le nom « Estimation Whatnot », jamais mélangé à nos calculs : il sert de recoupement.

**Synchronisation** (exécutée par `packages/services`, planifiée par l'adaptateur)

- *Première fois* : `GET /users/me` → `GET /orders` par pages de 50 jusqu'au bout → lignes de chaque commande → `GET /shows` pour `ended`, `live`, `stopped` → chiffres de chaque live terminé → rapports financiers par fenêtres d'une semaine depuis la plus ancienne commande → `GET /products` et variantes. À 5 requêtes par seconde : environ 4 minutes pour 1 000 commandes. Progression affichée.
- *Ensuite* (toutes les heures ; toutes les 10 minutes quand un live est `live` ou terminé depuis moins de 3 heures) : `GET /orders` depuis le plus récent, en s'arrêtant quand une page entière est déjà connue **et** plus vieille que 30 jours — pas de filtre de date, et une commande ancienne peut changer de statut : les 30 derniers jours sont donc toujours relus ; lignes des commandes nouvelles ou modifiées seulement (`updated_at`) ; lives non finalisés ; **un rapport financier par jour** couvrant les 8 derniers jours (retard de 24 h, remboursements tardifs).
- Rapport : demander, puis interroger `GET /reports/{id}` toutes les 5 secondes, 2 minutes au plus ; sinon reprendre à la synchronisation suivante. Le CSV est lu en mémoire puis jeté.
- 429 : attendre `Retry-After`. 401 : connexion « à reconnecter », arrêt. 403 `missing-scope` : dire quelle case manque.

## 5. Sécurité de la clé (non négociable)

Une clé ouvre le compte vendeur du client : c'est le secret le plus sensible du produit.

- **On ne peut pas lire les autorisations d'un jeton personnel** : aucune route ne les liste. On vérifie donc celles qu'il nous faut en appelant les cinq routes de lecture (`missing-scope` dit laquelle manque), et **on ne peut pas refuser une clé trop large**. D'où trois règles : le tutoriel montre exactement les cinq cases ; le code n'appelle **que** les routes du §2 (un test échoue si une autre route d'écriture que `POST /reports` apparaît) ; la connexion OAuth, où c'est nous qui fixons les autorisations, remplace la clé collée dès que possible.
- La clé est envoyée une fois au serveur, **chiffrée au repos** (Supabase Vault), **jamais renvoyée au navigateur**, jamais écrite dans un journal ni un message d'erreur. L'interface n'en montre que les 4 derniers caractères.
- Les appels à Whatnot partent **du serveur uniquement**.
- « Déconnecter » efface la clé aussitôt (OAuth : `POST /users/disconnect`) ; le vendeur est invité à la supprimer aussi côté Whatnot.

## 6. Vérifié sur un vrai compte (07/12/2026)

Échantillon : un vendeur français (EUR), 200 commandes les plus récentes (28/11 → 04/12, 175 enchères, 25 cadeaux, 168 `pending_fulfillment`, 9 `completed`, 6 `cancelled`, 17 `failed`), un rapport financier du 30/11 au 07/12 (228 `ORDER_EARNINGS`, 3 `TIP`). Chiffres tirés de `fixtures/whatnot/api/`.

1. **Le CSV** : voir §3 « Format réel ». Les frais sont positifs, seul `transaction_amount` est signé ; aucune cellule de montant vide. ✅
2. **Commande à plusieurs articles** : ⚠️ **non observé**. Les 200 commandes ont une seule ligne, quantité 1 ; le rapport a exactement une ligne `ORDER_EARNINGS` par `order_id`. Chez ce vendeur, une enchère = une commande = une ligne. Rapprochement par `order_id` seul en attendant ; si plusieurs lignes, répartir au prorata (règle actuelle).
3. **Identifiants** : ✅ `order_id` du rapport = `Order.id` (177 lignes sur 177 dont la commande est dans l'échantillon ; les 51 autres sont des commandes plus anciennes que la 200ᵉ). `livestream_id` = `Show.id` = `Order.show_id` (3 sur 3). Tous deux en chaînes (`Order.id` numérique, `Show.id` UUID).
4. **Ordre et mises à jour** : ✅ `GET /orders` est trié par **`created_at` décroissant** (200 sur 200), pas par `updated_at`. Annulation : `cancelled_at` rempli et `updated_at` = `cancelled_at` (± 3 ms). `failed` : `cancelled_at` nul, `updated_at` quelques secondes après la création. ⚠️ **Les 2 commandes annulées après paiement gardent leur ligne `ORDER_EARNINGS` (montant positif) et aucune ligne `ORDER_REFUND` n'apparaît dans la semaine.** Remboursement après livraison : non observé.
5. **Délai** : la ligne `ORDER_EARNINGS` existe **dès le paiement, avant l'expédition** (les 168 commandes `pending_fulfillment` sont dans le rapport). `transaction_completed_at_utc − order_placed_at_utc` : médiane 2,2 h, maximum 41 h. Génération du rapport : 1 à 2 s pour une semaine. Le retard d'ingestion annoncé (24 h) ne se mesure pas sur un seul relevé : on garde la règle des 48 h de `docs/03` §12.8.
6. **`report_url`** : ✅ URL S3 présignée, `X-Amz-Expires=604800` → **7 jours**. Hôte `seller-reports-prod.s3.amazonaws.com` (à autoriser côté serveur en production).
7. **Live interrompu puis repris** : ⚠️ **non observé**. Sur 15 lives, `stream_minutes` = `ended_at − start_time` arrondi à la minute inférieure, exactement : c'est une durée d'horloge, pas un temps d'antenne. Un live interrompu compterait donc probablement la coupure.
8. **Promotion** : ✅ confirmé, rien dans l'OpenAPI ni dans les réponses → saisie manuelle (`ads: manual`).
9. **TVA, vendeur français** : `price_includes_tax = false` sur 200 lignes sur 200 ; `amounts.tax` ≈ `amounts.shipping / 6` sur 196 commandes sur 200 (TVA 20 % **comprise dans le port**) ; `total = subtotal + shipping − applied_discount` (la taxe ne s'ajoute pas). Lecture : Whatnot ne collecte **pas** la TVA sur les articles, seulement celle incluse dans le port qu'il facture → `platformCollectsVat: false` pour les articles. ⚠️ Déduction, à confirmer auprès de Whatnot.
10. **OAuth** : non vérifiable par l'API ; à faire dans le tableau de bord développeur (déclaration, adresse de retour, webhooks). Ouvert.
11. **Conditions d'utilisation** : non vérifiable par l'API ; à lire par le propriétaire du produit. Ouvert.

**Autres constats**
- **Aucune référence** chez ce vendeur : `sku`, `variant_id`, `product_external_id`, `variant_external_id` sont nuls sur les 200 lignes, `sku` vide dans le rapport. `listing_key` retombe sur `product_id` ; chaque lot d'enchère est une fiche à part (« VU A L'ECRAN … #63 »). Le rattachement par référence entre canaux ne s'appliquera pas à ce compte.
- Commission : nulle sur la plupart des lignes (médiane 0 %, maximum 3,3 % du prix) ; frais de paiement autour de 2 % de (prix + port). Rien de constant : aucun taux prérempli, comme prévu.
- `buyer_paid` (rapport) = `amounts.total` dans 160 cas sur 177, mais parfois le port seul : non utilisé.
- Les 200 commandes les plus récentes couvrent 6 jours : la première synchronisation d'un compte actif se compte en milliers de commandes (et autant d'appels pour les lignes).
- Écart OpenAPI ↔ réponses : `Show.scheduled_start_at` (voir §3).

## 7. Clé collée aujourd'hui, un clic demain

| | A. Clé personnelle (v1) | B. OAuth (dès que l'application est déclarée) |
|---|---|---|
| Geste du vendeur | crée un jeton, coche cinq cases, le colle | clique « Connecter Whatnot », accepte |
| Autorisations | choisies par le vendeur, non vérifiables | fixées par nous |
| Mises à jour | interrogation périodique | webhooks `orders.created`, `orders.updated`, `shows.started`, `shows.ended` + interrogation en filet de sécurité |
| Expiration | celle choisie par le vendeur : prévenir 7 jours avant | jeton de rafraîchissement |

Webhooks (documentation) : déclarés par application dans le tableau de bord développeur ; signature « Standard Webhooks » (`webhook-id`, `webhook-timestamp`, `webhook-signature`, HMAC-SHA256 en base64 sur `{id}.{timestamp}.{corps}`, secret sans son préfixe `wn_wh_`, rejet au-delà de 5 minutes) ; au moins une livraison, sans ordre garanti ; réponse 2xx sous 5 secondes. À réception : relire l'objet par l'API plutôt que croire le corps.

Le code de connexion est écrit pour que B ne soit qu'une autre façon d'obtenir un jeton.
