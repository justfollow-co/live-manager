# 03 — Règles de calcul

Ces règles sont implémentées dans `reference/compute.py` (l'oracle) et doivent être reproduites à l'identique par le moteur TypeScript `packages/core`. Les résultats attendus sur les jeux de test sont dans `fixtures/expected/`.

Les sections 1 à 11 décrivent le canal TikTok Shop, sur lequel tout a été vérifié. La section 12 décrit le modèle multi-canal (TikTok Shop + Whatnot dès la v1) et ce qui change pour chaque canal.

**Aucune IA dans les calculs.** Tout est déterministe : mêmes fichiers + mêmes réglages = mêmes chiffres, au centime.

Conventions : montants en **centimes entiers** dans le moteur et la base ; taux arrondis à l'affichage seulement ; heures dans le fuseau de la boutique.

**Arrondis au centime.** Un montant n'a jamais de fraction de centime. Là où un calcul en produit une, on arrondit au centime, demi supérieur (0,005 € → 0,01 €), une seule fois, à l'endroit fixé ici :

- **coût unitaire** : arrondi juste après la conversion de TVA (§5), puis multiplié par la quantité. La somme des coûts affichés par article égale donc toujours le total ;
- **estimation globale** (« à recevoir » = base × taux, §6.3 ; ou avec le taux saisi, §12.8) : calculée exactement, arrondie une seule fois, sur le total — jamais commande par commande.

Les montants par pièce (prix de revente, recette nette, marge) sont des moyennes affichées arrondies ; ils ne servent à aucun total.

---

## 1. Fusion des imports

### 1.1 Commandes
- Clé d'une ligne : `(order_id, sku_id)`.
- Quand la même clé arrive dans un nouvel import, **la ligne la plus récente remplace l'ancienne** (le statut d'une commande évolue : à expédier → expédiée → annulée).
- « Plus récent » = l'export dont la date de génération est la plus tardive. À défaut de mieux, utiliser le maximum de `Created Time` du fichier, puis la date d'import.
- Une commande absente d'un export plus récent **reste** en base (les exports sont des fenêtres, pas des photos complètes).
- Réimporter deux fois le même fichier ne change rien (idempotence). Détecter le doublon par empreinte du fichier et le dire.

### 1.2 Relevés
- Clé d'une ligne : `(statement_id, type, order_or_adjustment_id, sku_id, adjustment_reason)` ; clé d'un relevé : `statement_id` ; clé d'un versement : `payment_id`. Dernière version gagnante.

### 1.3 Couverture et alertes
Pour chaque import de commandes : période couverte, nombre de commandes, **partiel ou complet** (partiel = un seul statut dans le fichier). Le produit affiche un calendrier de couverture et prévient quand :
- une période n'est couverte que par des exports partiels (annulations inconnues) ;
- il y a un trou entre deux exports ;
- des commandes figurent dans les relevés mais dans aucun export de commandes (export manquant).

---

## 2. Commande

À partir des lignes d'une même commande :

| Champ | Règle |
|---|---|
| `created_at` | plus petit `Created Time` |
| `is_cancelled` | `Cancelation/Return Type == "Cancel"` ou `Cancelled Time` renseigné |
| `never_paid` | annulée et `Paid Time` vide |
| `products_paid` | somme des `SKU Subtotal After Discount` |
| `platform_discount` | somme des `SKU Platform Discount` |
| `shipping_paid` | `Shipping Fee After Discount` (pris une fois) |
| `order_amount` | `Order Amount` (pris une fois) |
| `pieces` | somme des quantités des lignes **hors cadeaux** |
| `gifts` | somme des quantités des lignes cadeaux |
| `channel` | `Order Channel` (`LIVE`, `Product cards`, `Videos`, sinon `unknown`) |
| `buyer` | empreinte du pseudo (voir architecture), jamais le pseudo en clair |

**Commande « payée »** = non annulée. Tous les indicateurs de vente portent sur les commandes payées. Une commande « à expédier » est comptée comme vendue ; si elle est annulée plus tard, le prochain import la retire.

**Ligne cadeau** = `SKU Subtotal Before Discount == 0`.

---

## 3. Sessions de live

L'export ne donne pas les horaires des lives. On les reconstruit :

1. Prendre les commandes du canal `LIVE`, **annulées comprises** (une commande annulée prouve quand même que le live tournait), triées par heure.
2. Couper en grappes dès que deux commandes consécutives sont séparées de plus de **45 minutes**.
3. Une grappe de **moins de 5 commandes** n'est pas une session (achats isolés depuis une rediffusion ou une fin de live).
4. Session = `[heure de la première commande, heure de la dernière commande]`. C'est une approximation par défaut : le vrai live a commencé un peu avant et fini un peu après.
5. **Journée de live** = date de `(début − 5 h)` : une session qui démarre à 0h30 appartient à la veille. Plusieurs sessions le même jour = un live à plusieurs créneaux (midi, soir).
6. **Rattachement** : toute commande, quel que soit son canal, passée entre le début et la fin d'une session lui est rattachée. Le rapport de live montre la répartition par canal. Les autres commandes sont « hors live ».

Si la colonne `Order Channel` est absente (vieux export), appliquer la même méthode à toutes les commandes avec un seuil de 8 commandes.

**L'utilisateur garde la main** : il peut corriger les horaires d'une session, en fusionner deux, en scinder une, en créer ou en supprimer une, lui donner un nom et un animateur. Une session modifiée à la main est verrouillée : les réimports ne la recalculent pas.

Validation sur deux mois de données réelles (2 669 commandes) : la méthode retrouve les 43 journées de live pointées à la main, plus une 44ᵉ qui avait échappé au pointage. Écart médian : 2 commandes de moins par live que le pointage manuel (la fenêtre détectée est un peu plus étroite que le vrai live).

---

## 4. Indicateurs d'un ensemble de commandes

Valables pour une session, une journée de live, le hors-live, une période.

| Indicateur | Définition |
|---|---|
| Commandes payées | commandes non annulées |
| Commandes annulées, jamais payées | voir §2 |
| Taux d'annulation | annulées / (payées + annulées) |
| Acheteuses | acheteuses distinctes **au pseudo connu** parmi les commandes payées |
| Acheteuses inconnues | commandes payées sans pseudo : on ne sait ni qui a acheté ni si c'est la même personne. Comptées à part (« inconnues »), jamais comme nouvelles ni comme fidèles |
| Nouvelles acheteuses | acheteuses au pseudo connu dont c'est la toute première commande payée connue |
| Pièces | quantités hors cadeaux |
| Cadeaux | quantités des lignes cadeaux |
| CA produits | somme de `products_paid` — ce que les clientes ont payé pour les articles |
| Total payé | somme de `order_amount` (port compris) |
| Coupons TikTok | somme de `platform_discount` (reversés au vendeur) |
| Panier moyen | CA produits / commandes payées |
| Pièces par commande | pièces / commandes payées |
| Commandes à 2 pièces ou plus | nombre et part |
| Durée | somme des durées des sessions |
| CA par heure | CA produits / durée |
| Produit n° 1 | produit au plus fort CA, et sa part |
| Répartitions | par canal, moyen de paiement, région, taille, couleur, tranche de demi-heure |

**Annulations connues ?** Vrai seulement si chaque session de la journée est entièrement couverte par au moins un export **complet**. Sinon afficher « annulations non connues — les chiffres sont un peu hauts ».

Comparaisons affichées dans un rapport de live : contre la moyenne des 10 lives précédents, contre le même jour de la semaine, rang depuis le début.

---

## 5. Catalogue et produits

- **Variante** = un `sku_id` TikTok (toujours présent). Attributs : `seller_sku`, titre de fiche, variation, prix affiché le plus récent.
- **Produit** = regroupement de variantes. Par défaut : les variantes d'un même `Product Name`. L'utilisateur peut **fusionner** plusieurs fiches en un produit (un vendeur recrée souvent une fiche pour un même article) et renommer le produit (les titres TikTok font 80 caractères).
- **Découpage couleur / taille** : `Variation` coupée sur la première `, ` ; à défaut, tout va dans la couleur. Champs modifiables.
- À chaque import, les **nouvelles variantes** sont listées « à compléter » : prix d'achat, stock de départ. Ne jamais inventer un prix.
- **Prix d'achat manquant = coût inconnu** (`unit_cost = null`), jamais 0 :
  - la marge de l'article, et celle de ses lignes dans un rapport de live, s'affiche « à compléter », jamais un nombre ;
  - le résultat global est quand même calculé, ces pièces comptées pour 0 € d'achat, mais il porte « estimé » et la pastille « N sans prix » ; le moteur expose le nombre de pièces (cadeaux à part) et le CA concernés (`missing_cost_pieces`, `missing_cost_gift_pieces`, `missing_cost_revenue`).
- **Coût d'une pièce, ordre de repli** : prix d'achat de l'article → pour Whatnot, `cost_of_goods` du rapport financier s'il est rempli → coût moyen par canal saisi par le vendeur (enchères au titre générique, §12.3) → inconnu.
- Saisie rapide : un prix pour tout un produit, appliqué à ses variantes ; modifiable variante par variante.
- **Prix d'achat** saisi hors taxes. Coût unitaire retenu = `prix HT × (1 + taux de TVA)` si la boutique n'est pas assujettie (TVA non récupérable), sinon `prix HT`, **arrondi au centime** (demi supérieur) avant d'être multiplié par la quantité (voir « Arrondis » en tête).
- Historique des prix d'achat avec date d'effet (un réassort peut changer de prix) : le coût d'une vente est celui en vigueur à la date de la commande.

Indicateurs par variante et par produit : pièces, commandes, CA payé, coupons TikTok, **CA vendeur** (= payé + coupons), coût, marge brute et taux, montant remboursé (relevés), première et dernière vente, ventes des 3 et 7 premiers jours (réussite d'un lancement), stock théorique.

---

## 6. Finances

### 6.1 Ce que TikTok a réglé
Pour chaque commande : somme de ses lignes de relevé `Type = Order`, tous relevés confondus. Cascade affichée, pour une période ou une commande :

`paiement client` + `coupons TikTok` − `coupons repris` − `remboursements` − `commission` − `étiquettes` + `aide au port` − `éco-participation (EPR)` − `Smart Promotion` − `autres frais` ± `retours (étiquettes)` ± `ajustements` = **règlement**

« Autres frais » = `Fees` moins les postes nommés : ne jamais perdre un frais inconnu, l'afficher en « autres ».

La publicité prélevée sur les versements (`GMV Max ad fee`) **sort des frais** : elle est rangée sur la ligne publicité du compte de résultat (§6.4), jamais comptée deux fois. Les règlements utilisés pour la marge d'un article (§12.4) et pour le taux de reversement (§6.3) s'entendent hors cette publicité.

**Taux de commission constaté** = − commission / (paiement + coupons), sur les lignes sans remboursement. À afficher : beaucoup de vendeurs ne connaissent pas leur taux réel.

### 6.2 Versements
- Reçu sur le compte = somme des `Payments` au statut `Paid`.
- Relevés = somme des `Statements`.
- Écart = versements sans relevé détaillé (ou l'inverse) : à afficher, pas à corriger.

### 6.3 Commandes pas encore réglées
Commandes payées sans aucune ligne de relevé. Estimation v1 :

`estimation = (order_amount + coupons TikTok + port offert par TikTok) × ratio`

où `ratio` = somme des règlements hors publicité prélevée / somme de (paiement + coupons) sur les commandes **réglées, non annulées, sans remboursement** du compte. Sur le jeu de test : 0,8604.

Calcul exact (base × règlements / (paiement + coupons), en centimes), arrondi au centime **une seule fois, sur le total** des commandes en attente.

Sans historique de règlements : le taux saisi par le vendeur s'il existe (§12.8). Sinon **aucune estimation** — aucun taux par défaut n'est inventé : « à recevoir » s'affiche « — » et la question « Sur 100 € vendus, combien la plateforme garde ? » remonte dans « À faire ». Le résultat porte alors « estimé ».

Toujours présenter ce montant comme une estimation, avec le nombre de commandes concernées. Ne pas y inclure de provision pour retours : l'afficher à part (« d'après ton historique, environ X % des paiements sont remboursés »).

### 6.4 Compte de résultat

| Ligne | Règle |
|---|---|
| Net attendu du canal | réglé + estimation des commandes non réglées. **Réglé** = somme des lignes de règlement (égale aux relevés quand le canal en a : 9 275,88 € des deux façons sur le jeu TikTok), **hors lignes des commandes annulées** : l'état de la commande l'emporte, une commande annulée ne compte ni en CA ni en règlement (`cancelled_orders_settled`, affiché à part). Sur TikTok, une commande annulée réglée est aussitôt remboursée (31 lignes, 0 € net) ; sur Whatnot, une annulée peut garder sa vente dans le rapport (`docs/02c` §6, point 4) |
| − Coût d'achat | pièces des commandes payées × coût unitaire (hors cadeaux) |
| + Marchandise revenue | coût des **pièces revenues** (§9), si le réglage « les retours reviennent en stock » est actif (activé par défaut, modifiable dans Réglages). Ce réglage pilote toujours ensemble le retour de la pièce dans le stock (§8) et ce coût rajouté au résultat |
| − Cadeaux | pièces cadeaux × coût unitaire |
| − Emballages | commandes payées × coût d'emballage |
| − Publicité | voir « Publicité » ci-dessous |
| − Autres coûts (facultatif) | heures de live × coût horaire de l'animateur ; charges fixes mensuelles au prorata |
| **= Résultat** | et résultat par commande, par pièce, par heure de live |

**Publicité — une seule fois.**
- **Saisie présente** : la saisie l'emporte. Publicité = dernier cumul saisi. Le montant prélevé sur les versements (`GMV Max ad fee`) est **rajouté au règlement** pour ne pas être compté deux fois, et un constat le dit : « X € de pub ont été prélevés sur tes versements. »
- **Aucune saisie** : publicité = somme des `GMV Max ad fee` des relevés, étiquetée « d'après tes relevés » (le règlement est inchangé).
- **Aucune saisie ni prélèvement** : le résultat est calculé **sans la pub** et porte la pastille « sans la pub » ; il n'est pas bloqué. « À faire » propose « Saisir mon total » et « Je ne fais pas de pub » ; ce second choix enregistre une saisie à 0 € à la date du jour, qui retire la pastille.
- **Hypothèse à confirmer** sur un compte où `GMV Max ad fee` n'est pas nul : le total du gestionnaire de publicité **comprend** ce qui est prélevé sur les versements. Si c'est faux, la saisie devra s'ajouter au prélèvement au lieu de le remplacer.
- Sortie du moteur : `ads`, `ads_source` (`entered` | `from_statements` | `not_entered`), `ads_deducted_from_payouts`.

Sur une **période** : la publicité de la période = différence entre le cumul saisi à la fin et celui saisi au début (interpolation linéaire entre deux saisies si besoin, marquée « estimé »).

**Résultat d'un live** : règlements réels hors publicité prélevée, ou estimés, de ses commandes − coût d'achat − cadeaux + marchandise revenue (pièces revenues de ses commandes, même règle que ci-dessus) − emballages − publicité. La publicité saisie est répartie entre les lives d'un intervalle de saisie au prorata de leur CA ; c'est une clé de répartition, pas une attribution, et le rapport le dit. État de la publicité d'un live :
- `entered` : part de la dépense saisie ;
- `after_last_entry` : live après la dernière saisie ; seule la pub prélevée sur ses règlements est comptée, le résultat est « estimé » ;
- `from_statements` : aucune saisie ; pub prélevée sur ses règlements, « d'après tes relevés » ;
- `not_entered` : aucune saisie ni prélèvement ; résultat sans la pub, pastille « sans la pub ».

**Résultat non calculable — jamais un résultat faux.**
- Si un canal a des commandes non réglées et **aucune source de frais** (ni règlements, ni taux saisi, §12.8), son résultat vaut `null` avec une raison exploitable (`no_fee_source`). L'écran affiche « — » et le bouton « Importer l'argent versé » ou « Indiquer mon taux ».
- La marge brute et « payé par les clientes » restent affichés : ils ne dépendent pas des frais.
- Le résultat « tous canaux » vaut `null` dès qu'un canal inclus vaut `null` ; les canaux calculables restent visibles par le filtre de canal.
- Même règle pour le résultat d'un live.
- Sortie du moteur : `net_result`, `net_result_unavailable_reason`, `pending_fee_source` (`observed` | `manual_rate` | `null`).

### 6.5 TVA
Réglage du compte : **non assujetti** (franchise) ou **assujetti**.
- Non assujetti : ventes et coûts en TTC ; coût = prix d'achat HT × (1 + taux).
- Assujetti : afficher en plus la TVA collectée (taux/(1+taux) des ventes nettes de retours, coupons TikTok compris) et raisonner en hors taxes pour les coûts.
Le calcul « assujetti » est une aide à la lecture, pas une déclaration : mention « à valider avec ton comptable » dans l'écran.

**En attendant l'avis du comptable** : pour une boutique assujettie, prix de revente, recettes et marges restent **TTC** et portent la pastille « TTC » (`vatIncluded` sur chaque article) ; l'écran le dit. Rien n'est converti en HT sur une hypothèse.

---

## 7. Publicité GMV Max

L'utilisateur saisit **le total dépensé depuis le début** et la date ; rien d'autre. Pas de saisie : voir §6.4 (relevés, sinon « sans la pub »). Chaque saisie est conservée. Contrôles : un cumul ne peut pas baisser ; proposer la saisie à chaque import de commandes (« mets à jour ta dépense pub : dernier montant X € le JJ/MM »).

Indicateurs : dépense, part du CA, CA par euro de publicité (global et par intervalle de saisie). Préciser que ce ratio n'est pas le ROAS de la campagne.

---

## 8. Stock

- Le stock est porté par la **variante d'article**, commun à tous les canaux (§12.5) — pas par la variante TikTok.
- Par variante d'article : `stock de départ` + `date du stock`. Stock théorique = départ − pièces des commandes payées depuis cette date + pièces revenues depuis cette date.
- **Pièces revenues** (§9), seulement si le réglage « les retours reviennent en stock » est actif (activé par défaut). C'est la même liste que la « marchandise revenue » du résultat (§6.4) : les deux bougent toujours ensemble.
- Une commande annulée libère sa pièce dans tous les cas, quel que soit le réglage. Les cadeaux consomment du stock comme les autres.
- Ajustements manuels datés (réassort, inventaire) ; le dernier inventaire fait foi.
- Alertes : stock négatif (vendu plus que le stock connu), stock bas, rupture probable = stock / ventes moyennes par jour de live sur les 7 derniers jours.
- C'est ce stock, par `seller_sku`, qui sera exposé plus tard aux connecteurs (Shopify, WooCommerce).

---

## 9. Retours

Sans export des retours, on les lit dans les relevés. Le remboursement arrive souvent dans un relevé **ultérieur**, sur une ligne séparée de celle de la vente : on ne juge jamais une ligne de relevé seule.

**Détection des pièces revenues — une seule fonction, utilisée partout** (résultat §6.4, stock §8, taux de retour par article) :
- cumuler les lignes `Order` des relevés par **(canal, commande, article)**, tous relevés confondus ;
- une pièce est « revenue » si, sur une commande **non annulée**, la somme des remboursements (`Refund subtotal before seller discounts`) annule la somme des sous-totaux (`Subtotal before discounts`) à moins de 0,005 € près ;
- la quantité revenue est celle de la ligne de commande ;
- un **remboursement partiel** (geste commercial) n'est pas un retour : rien ne revient en stock, rien n'est rajouté au résultat.

Indicateurs par article : pièces revenues et **taux de retour** = pièces revenues / pièces vendues (`returned_pieces`, `return_rate`) ; montant remboursé, remboursements partiels compris (`refunded_amount`). Signaler que ces chiffres arrivent avec 2 à 3 semaines de décalage.

Avec l'export des retours (facultatif, plus tard) : motifs, statuts, retours en cours.

---

## 10. Phrases d'analyse sans IA

Deux niveaux, dans un seul fichier de règles (`packages/core/src/insights/rules.ts`) :
- les **constats** : des phrases, pour l'export PDF et le lien de partage ;
- les **alertes** de `docs/07` §2 : des pastilles chaudes à l'écran, sans phrase — live sous 0,7 × le CA par heure moyen du canal sur la période ; annulations au-dessus de 20 % des commandes d'un live (seulement si elles sont connues).

Chaque rapport de live se termine par 3 à 6 constats générés par des règles, par exemple :

- « 476 €/h : +38 % par rapport à ta moyenne des 10 derniers lives. »
- « 58 % du chiffre vient d'un seul produit. »
- « 1,9 pièce par commande, ton record. »
- « 21 % de commandes annulées, contre 15 % d'habitude. »
- « 88 % de nouvelles acheteuses. » — seulement si le canal a au moins 30 jours d'historique avant le live (sinon toutes sont « nouvelles »).
- « Le pic : 605 € entre 21h et 21h30. Creux entre 22h30 et 23h30 : 40 € par demi-heure, contre 300 € en temps normal. » — une demi-heure est creuse sous 50 % de la **médiane** des demi-heures du live ; la première et la dernière demi-heure de chaque session ne comptent ni dans la médiane ni comme creuses ; une demi-heure sans commande au milieu d'une session compte pour 0 € ; pas de seuil en euros.
- « 12 pièces vendues sans prix d'achat : ta marge est incomplète. » — toujours en premier.

Autres seuils : écart de CA par heure ≥ 15 % de la moyenne des 10 derniers lives ; un produit ≥ 40 % du chiffre ; écart d'annulations ≥ 5 points ; au plus 6 constats. Constat de canal : « X € de pub ont été prélevés sur tes versements » (§6.4).

Seuils et formulations dans un fichier de règles unique, testé. Une rédaction par IA pourra s'ajouter plus tard en option, mais le produit doit être complet sans elle.

---

## 11. Jeux de test et tolérances

- `fixtures/expected/imports.json` : fusion (482 lignes, 354 commandes dont 62 annulées, 104 variantes, 408 lignes de relevé, 11 relevés).
- `lives.json` : 5 journées de live, hors-live, total.
- `products.json`, `finance.json`, `stock.json`, `edge_cases.json`.
- Tolérance : montants au centime près ; taux à 0,01 près ; l'ordre des listes est celui des fichiers attendus.
- Le script de référence arrondit aux mêmes endroits que le moteur (« Arrondis » en tête) : coût unitaire au centime, estimation globale une fois sur le total. Les totaux doivent donc être identiques au centime ; seuls les montants par pièce et les taux, qui sont des moyennes, peuvent différer d'un arrondi.

---

## 12. Plusieurs canaux

Tout ce qui précède a été établi sur TikTok Shop. Le moteur est construit pour plusieurs canaux : chaque canal a un **adaptateur** qui transforme ses fichiers en un **modèle commun**, et tous les calculs (§4 à §10) s'appliquent au modèle commun.

### 12.1 Modèle commun

Chaque ligne de commande et chaque ligne de règlement porte un champ `channel` (`tiktok_shop`, `whatnot`, …). Clés : `(channel, order_id, listing_key)` pour une ligne de commande. Un adaptateur produit :

| Sortie | TikTok Shop | Whatnot |
|---|---|---|
| entrée | fichiers | **API** (`docs/02c`) ; fichier en secours (`docs/02b`) |
| lignes de commande | export des commandes | `GET /orders` et leurs lignes ; à défaut lignes `Order Earnings` du rapport hebdomadaire |
| lignes de règlement | export des finances | **rapport financier demandé par l'API** (`docs/02c` §3) : frais réels par transaction ; à défaut le rapport hebdomadaire en fichier |
| sessions de live | détectées (§3) | fournies : `GET /shows` + chiffres du live |
| fiches | `sku_id` + référence + titre | `variant_id`, sinon `product_id`, sinon référence (SKU) ou titre normalisé |
| ce qu'il sait dire | commandes en attente, annulations | commandes en attente, annulations, pourboires, format (enchère, achat immédiat, cadeau), nouvelles clientes et habituées par live, coût saisi par le vendeur |

Quand l'API et un fichier décrivent la même commande Whatnot, l'API fait foi pour la commande, et la source qui porte les frais fait foi pour l'argent. Une même commande n'est jamais comptée deux fois (clé `(channel, order_id, listing_key)` ; une transaction du rapport financier a la même clé `ledger_transaction_id` par l'API et par le fichier).

**Ligne de règlement sans fiche.** Un canal dont le règlement ne nomme pas la fiche (Whatnot : le rapport financier n'a que `order_id`) laisse `listing_key` vide ; le moteur lui donne la fiche de la commande quand la commande n'en a qu'une. Sinon la ligne reste sans fiche : comptée pour la commande et le canal, jamais attribuée au hasard à une fiche.

**Lives fournis.** Un canal qui fournit ses lives peut aussi fournir leurs chiffres (Whatnot : `ShowAnalytics`) : acheteuses, nouvelles, habituées, et son estimation des gains, affichée à part sous le nom de la plateforme, jamais mélangée à nos calculs. Les acheteuses comptées par la plateforme remplacent notre décompte par pseudo, qui n'existe pas sur ce canal ; une journée de plusieurs lives ne les additionne pas (une acheteuse peut revenir).

Chaque adaptateur déclare ses **capacités** (`has_cancellations`, `has_pending`, `sessions: detected | provided`, `fees: separate_file | same_file | api_report | none`, `ads: manual | from_file`). L'interface s'adapte : pas de ligne « annulations » pour un canal qui ne les connaît pas, pas de « à recevoir » pour un canal qui ne livre que du réglé. Une capacité absente s'affiche « — », jamais 0.

### 12.2 Indicateurs par canal

- Les indicateurs du §4 se calculent sur n'importe quel ensemble : un canal, tous les canaux, un live.
- **CA produits** = ce que les clientes ont payé pour les articles. TikTok : `SKU Subtotal After Discount`. Whatnot : `Post Coupon Price`.
- **Total payé** : TikTok `Order Amount` ; Whatnot `Buyer Paid` (taxes comprises quand la plateforme les collecte — à afficher en info-bulle).
- **Règlement** : TikTok `Total settlement amount` ; Whatnot somme des `Transaction Amount`.
- **Cascade** (§6.1) : mêmes familles de postes pour tous les canaux — paiement, aides de la plateforme, remboursements, commission, frais de paiement, expédition, taxes sur frais, publicité prélevée, autres. Un poste propre à un canal va dans sa famille ; un poste inconnu va dans « autres », jamais à la trappe.
  - Chaque adaptateur classe ses postes, ligne par ligne ; « autres » = règlement − familles nommées, si bien que **la somme des familles égale toujours le règlement** (testé sur chaque ligne).
  - TikTok Shop (d'après `docs/02` §2.2, vérifié sur les 479 lignes des jeux de test) : paiement = `Customer payment` ; aides de la plateforme = `Platform discounts` + `Platform discounts refund` ; remboursements = `Customer refund` ; commission = `TikTok Shop commission fee` ; frais de paiement = 0 ; expédition = `Shipping` − `Customer shipping fee` − `Refunded customer shipping fee` (le port payé est déjà dans le paiement) ; taxes sur frais = `Smart Promotion fee tax` ; publicité prélevée = `GMV Max ad fee` (sortie des frais, §6.4) ; autres = le reste (éco-participation, Smart Promotion, affiliation, ajustements, tout poste inconnu).
  - Whatnot (d'après `docs/02c` §3, vérifié sur les 231 lignes du rapport enregistré) : paiement = `post_coupon_price` des ventes ; commission = − `commission_fee` ; frais de paiement = − `processing_fee` ; taxes sur frais = − (`commission_tax` + `processing_fee_tax`) ; expédition = − `seller_shipping_charge` et les lignes `SHIPPING_CHARGE`, `CARRIER_ADJUSTMENT*` ; remboursements = lignes `ORDER_REFUND*` et `APPEALED_*` ; aides de la plateforme et publicité prélevée = 0 ; autres = pourboires (`TIP`) et tout type inconnu. Les types autres que la vente et le pourboire ne sont pas encore observés : leur montant signé est pris tel quel dans sa famille.
- **Un live** appartient à un seul canal. Deux lives simultanés sur deux canaux sont deux lives.
- **Nouvelles clientes** : comptées par canal (un pseudo TikTok et un pseudo Whatnot ne se rapprochent pas). Whatnot : on reprend les compteurs du live fournis par la plateforme (`first_time_buyers_count`, `returning_buyers_count`), sans stocker aucun identifiant d'acheteur.

### 12.3 Articles et fiches

- **Article** : ce que le vendeur a en stock. Porte le prix d'achat, le stock, un nom court. Peut avoir des variantes (couleur, taille).
- **Fiche** : la façon dont un canal connaît l'article. Une fiche est rattachée à zéro ou une variante d'article.
- Rattachement, dans cet ordre :
  1. **même référence (SKU)** sur deux canaux, comparée sans casse ni espaces → rattachement automatique ;
  2. sinon **proposition** : les 3 articles dont le nom ressemble le plus (similarité de trigrammes sur le nom normalisé, seuil 0,45), que l'utilisateur confirme ou refuse ; un refus est mémorisé ;
  3. sinon **manuel**.
- Jamais de rattachement automatique sur le nom seul.
- À la première apparition d'une fiche sans correspondance, un article est créé automatiquement à partir d'elle (une fiche = un article), pour que l'utilisateur n'ait rien à faire s'il ne vend que sur un canal. Fusionner deux articles rattache leurs fiches au même.
- **Enchères au titre générique** (Whatnot : « Lot 12 », « Enchère mystère ») : pas de rattachement possible. Ordre de repli pour le coût : `Cost of Goods` du fichier s'il est rempli ; sinon un **coût moyen par canal** saisi par l'utilisateur (« en moyenne, une pièce vendue aux enchères me coûte X € ») ; sinon marge incomplète.

### 12.4 Prix de revente et marge d'un article

Pour chaque article et chaque canal, sur les 30 derniers jours de vente (ou depuis le début s'il y a moins de 10 pièces) :

- **Prix de revente** (liste des articles) = CA vendeur / pièces sur les commandes payées non annulées, c'est-à-dire ce que la cliente a payé pour l'article + les coupons de la plateforme (ils sont reversés au vendeur). Même base que la marge brute ; disponible dès l'import des commandes. Le prix affiché de la fiche est montré en info-bulle.
- **Base de la marge** : les seules lignes **réglées sans remboursement**, comme pour le taux de commission ; les retours s'affichent à part (taux de retour, §9). Sur ces mêmes lignes, on prend :
  - le **prix de la base** = CA vendeur / pièces (même définition que le prix de revente, sur ces lignes seulement) ;
  - la **recette nette par pièce** = règlement des lignes hors publicité prélevée (§6.1) / pièces, **port compris dans les deux sens** (port payé par la cliente, aide au port, étiquette facturée : l'étiquette est un vrai coût de vente, on ne la sort pas).
- Tant qu'aucune pièce de cette base n'est réglée : recette nette = prix de revente × taux de reversement constaté du canal (§6.3), à défaut prix de revente × (1 − taux saisi) (§12.8), étiquetée « estimé » ; le prix de la base est alors le prix de revente.
- Sans règlement ni taux (constaté ou saisi, §12.8) : pas de recette nette, la marge n'existe pas ; on montre la marge brute avec la mention « avant frais ».
- **Coût** = prix d'achat (HT ou TTC selon le réglage, converti selon la TVA §6.5), selon l'ordre de repli du §5. Coût inconnu → « à compléter ».
- **Marge par pièce** = recette nette par pièce − coût. **Taux de marge** = (recette nette − prix d'achat) / **prix de la base** : prix et recette viennent des mêmes lignes. (Sur le jeu de test, `Pull_LEOPARD_BEIGE` : prix de revente 22,75 €, prix de la base 22,71 € ; le taux se rapporte à 22,71 €.)
- La marge **peut dépasser la marge brute** quand le port encaissé dépasse l'étiquette (période d'étiquette offerte) : c'est réel, il n'y a pas de contrôle « marge ≤ marge brute ».
- **Info-bulle** de la marge : prix de la base (ventes), − frais, ± port net, ± ajustements, − prix d'achat (par pièce, sur la base de la marge ; la somme des quatre premiers est la recette nette).

Deux marges, deux noms, jamais côte à côte dans un tableau :

| Nom | Définition | Où |
|---|---|---|
| **Marge** | après frais de la plateforme, par pièce et par canal (ci-dessus) | partout où l'on montre une marge au vendeur |
| **Marge brute** | CA vendeur (payé + coupons de la plateforme) − coût d'achat, avant frais (§5) | info-bulle seulement ; ou seule, avec « avant frais », quand les frais du canal sont inconnus |

Sortie du moteur par variante (`products.json`) : marge brute `gross_margin`, `gross_margin_rate` ; marge `resale_price`, `pieces_settled` (pièces de la base sans remboursement), `margin_price` (prix de la base), `net_per_piece`, `net_per_piece_estimated`, `margin_per_piece`, `margin_rate` ; détail de l'info-bulle `net_sales_per_piece`, `fees_per_piece`, `shipping_net_per_piece`, `adjustments_per_piece` (nuls quand la recette est estimée) ; retours `returned_pieces`, `return_rate`.

**Calculateur** (écran Articles, sans vente préalable) : l'utilisateur saisit un prix d'achat et un prix de revente ; le produit affiche, par canal, la marge après les frais du canal, pris dans l'ordre du §12.8 : constatés, sinon saisis par le vendeur. Sans l'un ni l'autre : « marge avant frais de plateforme » et la question du §12.8 — jamais de taux par défaut inventé.

### 12.5 Stock commun

Le stock est porté par la variante d'article. Toute vente sur n'importe quel canal le fait baisser ; une fiche non rattachée ne touche à aucun stock (et l'écran le signale).

### 12.6 TVA et réglage des prix

- `vat_registered` (oui/non), `vat_rate` (20 % par défaut), `purchase_prices_include_vat` (oui/non).
- Coût retenu : non assujetti → prix TTC (HT × (1 + taux) si saisi HT) ; assujetti → prix HT (TTC / (1 + taux) si saisi TTC).
- Assujetti : les ventes sont ramenées en hors taxes pour la marge, sauf sur un canal qui collecte et reverse lui-même la TVA (capacité `platform_collects_vat` de l'adaptateur — à établir par pays, à valider avec un comptable).

### 12.7 Ajouter un canal demain

Un adaptateur, sa page de formats (`docs/02x-…`), ses jeux de test avec résultats attendus, son tutoriel d'import (`docs/06`). Aucun changement des règles §4 à §10 ni des écrans.

### 12.8 Frais d'un canal : constatés, sinon saisis

Pour chaque canal, les frais viennent de la première source disponible :

1. **Constatés par commande** — lignes de règlement réelles : export des finances TikTok (`TikTok Shop commission fee`, `Fees`, `Shipping`… : **le taux de TikTok est dans l'export des finances, pas dans l'export des commandes**, qui ne contient aucun frais) ; rapport financier Whatnot obtenu par l'API (`commission_fee`, `processing_fee`, leurs taxes, `seller_shipping_charge`).
2. **Constatés en moyenne** — pour les commandes pas encore réglées d'un canal qui a un historique : taux de reversement constaté (§6.3). Sans historique, on passe au rang 3 ; il n'existe aucun taux par défaut.
3. **Saisis par le vendeur** — quand le canal ne fournit aucun frais (capacité `fees: none`) ou n'a encore aucun règlement connu : TikTok avant le premier import des finances, Whatnot pour un compte sans aucune transaction terminée. Un seul réglage par canal, `manual_fee_rate` : « Sur 100 € vendus, combien la plateforme garde ? » (pourcentage). Pas de frais fixes par commande.
   `frais estimés d'une commande = CA produits × manual_fee_rate` ; `recette nette estimée = total payé − frais estimés` (hors taxes collectées par la plateforme). Pour la marge d'un article : `recette estimée d'une pièce = prix × (1 − manual_fee_rate)`.
4. **Rien** — « marge avant frais de plateforme », et une ligne dans « À faire » : « Frais Whatnot : indique ton taux ».

Règles :
- Une source de rang supérieur remplace toujours les suivantes, commande par commande : dès qu'une commande a ses frais réels, le taux saisi ne lui est plus appliqué.
- Tout chiffre calculé avec un taux saisi porte la pastille **« taux saisi »** (et le mot « estimé » dans les totaux qui le mélangent à du constaté).
- Dès qu'il existe au moins 20 commandes à frais constatés sur le canal, l'application compare : si le taux constaté s'écarte de plus de 1 point du taux saisi, elle le signale (« Ton taux réel sur Whatnot est 11,4 %, tu avais indiqué 10 % ») et propose de l'adopter.
- Le taux saisi ne couvre **que** les frais de plateforme. Remboursements, publicité, emballage restent calculés à part.
- Aide à la saisie, sans calculatrice : deux champs — « prix de vente d'une commande » et « ce que la plateforme t'a versé pour elle » — remplissent le taux tout seuls.
- L'application ne propose **aucun taux prérempli** : les barèmes changent selon le pays, la catégorie et les accords du vendeur.
