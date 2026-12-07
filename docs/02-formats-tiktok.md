# 02 — Formats des exports TikTok Shop

Tout ce qui suit a été constaté sur de vrais exports du Seller Center (boutique française, euros, interface en français, septembre → novembre 2026). Les fichiers de `fixtures/` sont des extraits anonymisés de ces exports : en cas de doute, **le fichier fait foi, pas ce document**.

TikTok change ses exports sans prévenir (une variante d'en-tête a été vue pendant un seul jour). Le lecteur doit donc être tolérant : retrouver les colonnes par leur nom, ignorer les colonnes inconnues, signaler clairement une colonne obligatoire absente, ne jamais planter sur une valeur inattendue.

---

## 1. Export des commandes (CSV)

**Où** : Seller Center → Commandes → Gérer les commandes → Exporter. L'utilisateur doit choisir l'onglet **« Toutes »** et la période voulue. S'il exporte depuis un onglet filtré (« À expédier »), le fichier ne contient ni les annulations ni les commandes déjà expédiées.

**Nom de fichier type** : `Toutes commande-2026-11-23-10_38.csv`, `À expédier commande-2026-11-30-11_59.csv`.

### 1.1 Structure

- CSV UTF-8 **avec BOM**, séparateur virgule, guillemets doubles quand la valeur contient une virgule.
- Première ligne = en-têtes, en anglais même quand l'interface est en français. Pas de ligne de total.
- **Une ligne par SKU d'une commande.** Une commande à 3 articles différents = 3 lignes. Les champs de niveau commande (montant, port, dates, acheteuse) sont **répétés à l'identique sur chaque ligne** : il faut dédoublonner au niveau commande avant de les additionner.
- La clé d'une ligne est `(Order ID, SKU ID)`. Aucun doublon de cette clé n'a été observé sur 4 600 lignes.
- Beaucoup de valeurs se terminent par une **tabulation** (`\t`) : identifiants, dates, code postal. Une date vide vaut `"\t"`. Toujours retirer les tabulations et les espaces insécables (` `) avant d'interpréter.

### 1.2 Les 61 colonnes

| # | Colonne | Usage |
|---|---|---|
| 1 | `Order ID` | clé commande |
| 2 | `Order Status` | affichage seulement |
| 3 | `Order Substatus` | affichage seulement |
| 4 | `Cancelation/Return Type` | annulation |
| 5 | `Normal or Pre-order` | — |
| 6 | `SKU ID` | clé variante |
| 7 | `Seller SKU` | référence vendeur |
| 8 | `Product Name` | fiche |
| 9 | `Variation` | variante |
| 10 | `Quantity` | quantité |
| 11 | `Sku Quantity of return` | peu fiable |
| 12 | `SKU Unit Original Price` | prix affiché |
| 13 | `SKU Subtotal Before Discount` | avant remise |
| 14 | `SKU Platform Discount` | coupon TikTok |
| 15 | `SKU Seller Discount` | remise vendeur |
| 16 | `SKU Subtotal After Discount` | payé (ligne) |
| 17 | `Shipping Fee After Discount` | port payé |
| 18 | `Original Shipping Fee` | port avant remise |
| 19 | `Shipping Fee Seller Discount` | port offert par le vendeur |
| 20 | `Shipping Fee Platform Discount` | port offert par TikTok |
| 21 | `Taxes` | — |
| 22 | `Order Amount` | total payé |
| 23 | `Order Refund Amount` | — |
| 24 | `Created Time` | date de commande |
| 25 | `Paid Time` | date de paiement |
| 26 | `RTS Time` | — |
| 27 | `Shipped Time` | expédition |
| 28 | `Delivered Time` | livraison |
| 29 | `Cancelled Time` | date d'annulation |
| 30 | `Cancel By` | qui annule |
| 31 | `Cancel Reason` | motif |
| 32 | `Fulfillment Type` | — |
| 33 | `Warehouse Name` | — |
| 34 | `Tracking ID` | ne pas stocker |
| 35 | `Delivery Option` | — |
| 36 | `Shipping Provider Name` | — |
| 37 | `Buyer Message` | NE PAS STOCKER |
| 38 | `Buyer Username` | à hacher |
| 39 | `Recipient` | NE PAS STOCKER |
| 40 | `Phone #` | NE PAS STOCKER |
| 41 | `Email` | NE PAS STOCKER |
| 42 | `Country` | pays |
| 43 | `Region` | région |
| 44 | `Department` | ne pas stocker |
| 45 | `District` | ne pas stocker |
| 46 | `City` | ne pas stocker |
| 47 | `Post Town` | ne pas stocker |
| 48 | `Zipcode` | ne pas stocker |
| 49 | `Street Name` | NE PAS STOCKER |
| 50 | `House Name or Number` | NE PAS STOCKER |
| 51 | `Payment Method` | moyen de paiement |
| 52 | `Weight(kg)` | poids |
| 53 | `Product Category` | — |
| 54 | `Package ID` | colis |
| 55 | `Seller Note` | ne pas stocker |
| 56 | `Product Tax Amount` | — |
| 57 | `Product Tax Rate` | — |
| 58 | `Shipping Tax Amount` | — |
| 59 | `Shipping Tax Rate` | — |
| 60 | `Order Channel` | canal |
| 61 | `Creator Handle` | compte du live |

### 1.3 Formats des valeurs

| Type | Exemple brut | Règle |
|---|---|---|
| Identifiant | `576995168535943872\t` | Chaîne de chiffres (18–19). **Toujours traiter comme du texte** : dépasse la précision des nombres JavaScript. |
| Montant | `5,99 EUR`, `0 EUR`, `138,79 EUR` | Nombre à virgule décimale + espace + code devise. Vide possible (`Order Refund Amount`). Convertir en centimes entiers. |
| Date-heure | `11/24/2026 7:59:48 PM\t` | **`MM/DD/YYYY h:mm:ss AM/PM`** (format américain, même en interface française). Heure locale de la boutique, sans fuseau. Vide = `\t`. |
| Quantité | `1` | Entier. |
| Poids | `1.5` | Décimal à point, en kg. |

### 1.4 Colonnes utiles et pièges

- **`Order Status` / `Order Substatus`** : libellés **traduits** dans la langue de l'interface. Vus en français : `À expédier`, `Expédiées`, `Terminées`, `Annulées` ; sous-statuts `En attente d'expédition`, `En attente de collecte`, `En route`, `Livré(e)`, `Terminées`, `Annulées`. Ne pas s'appuyer dessus pour la logique.
- **Annulation — signal fiable, non traduit** : `Cancelation/Return Type == "Cancel"` (ou `Cancelled Time` renseigné). Autre valeur vue : `Return/Refund`.
- **Jamais payée** : commande annulée dont `Paid Time` est vide. `Cancel By` vaut `System` (annulation automatique), `User` ou `Seller`. `Cancel Reason` est traduit (« Le client n'a pas payé », « Client en retard de paiement », « Stock épuisé »…).
- **`Order Channel`** : `LIVE`, `Product cards`, `Videos`. C'est l'attribution de TikTok ; elle sert à détecter les sessions de live (voir règles de calcul). **`Creator Handle`** : compte qui a fait la vente en live (vide pour les fiches produit).
- **`Seller SKU`** : référence saisie par le vendeur, **parfois vide** (≈ 5 % des lignes, surtout sur les nouveautés). **`SKU ID`** est toujours présent : c'est lui la clé d'une variante.
- **`Product Name`** : titre de la fiche TikTok (long, modifiable par le vendeur, plusieurs fiches possibles pour un même produit réel). **`Variation`** : texte libre, souvent `Couleur, Taille` séparés par `, `, une seule valeur dans 30 % des cas, parfois `variable`.
- **Cadeau** : ligne dont `SKU Unit Original Price` et `SKU Subtotal Before Discount` valent `0 EUR`.
- **Prix** : `SKU Subtotal Before Discount` = prix affiché × quantité ; `SKU Platform Discount` = coupon financé par TikTok (reversé au vendeur) ; `SKU Seller Discount` = remise financée par le vendeur ; `SKU Subtotal After Discount` = ce que la cliente paie pour la ligne.
- **Port** : `Original Shipping Fee`, `Shipping Fee Seller Discount`, `Shipping Fee Platform Discount`, `Shipping Fee After Discount` (payé par la cliente). Niveau commande.
- **`Order Amount`** : total payé par la cliente, port compris. Niveau commande.
- **`Buyer Username`** : pseudo TikTok de l'acheteuse (donnée personnelle). Les colonnes `Recipient`, `Phone #`, `Email` et l'adresse sont déjà partiellement masquées par TikTok (`M****** G***`).
- **`Package ID`** : identifiant du colis (plusieurs commandes peuvent théoriquement partager un colis).
- **`Sku Quantity of return`** : quantité retournée, peu fiable (souvent 0 alors qu'un retour existe dans les relevés).

### 1.5 Variante d'en-tête géographique

Les colonnes entre `Email` et `Payment Method` sont normalement :

`Country, Region, Department, District, City, Post Town, Zipcode, Street Name, House Name or Number`

Un export du 10/11/2026 portait à la place :

`State, Country, County, Districts, Villages, Post Town, Zipcode, Street Name, House Name or Number`

où **`State` contient le pays** et **`Country` contient la région**. Règle : si `Region` est absent et `State` présent, pays = `State`, région = `Country`. Cas couvert par `fixtures/edge/orders_alt_geo_header.csv`.

Les noms de pays ne sont pas normalisés (`France`, `Francia`, `Belgium`, `België`, `Nederland`) : prévoir une table de correspondance vers un code ISO.

### 1.6 Reconnaître un export partiel

Un fichier dont **toutes les lignes ont le même `Order Status`** est un export filtré. Conséquences à afficher à l'utilisateur : annulations inconnues sur la période, commandes déjà expédiées absentes. Le produit doit le dire dès l'import et marquer les lives concernés « annulations non connues ».

### 1.7 Autres langues, autres pays

Non testé. Hypothèses raisonnables à coder défensivement : en-têtes identiques ; statuts, motifs et moyens de paiement traduits ; devise différente dans le suffixe des montants ; séparateur décimal possiblement `.`. La v1 vise les vendeurs français en euros.

---

## 2. Export des finances / relevés de versements (XLSX)

**Où** : Seller Center → Finances → Relevés (ou Transactions) → Exporter, sur une période. **Nom type** : `income_20261130120037(UTC+1).xlsx`.

### 2.1 Structure

Classeur à 5 feuilles : `Order details`, `Statements`, `Reports`, `Payments`, `Fees explanation`. Toutes les cellules sont du **texte** (y compris les montants). Montants à **point décimal, sans devise** (`-4.99`). Valeur absente = `/`. Dates au format **`YYYY/MM/DD`**.

### 2.2 Feuille `Order details` (75 colonnes)

Une ligne par **SKU d'une commande et par relevé**. La feuille peut déclarer des colonnes vides au-delà de la 75ᵉ : ignorer toute colonne sans en-tête. Une même commande peut apparaître dans plusieurs relevés (règlement, puis remboursement plus tard) : il faut **additionner** ses lignes.

Colonnes dans l'ordre (en gras : celles que le moteur utilise) :

**`Statement date`** · **`Statement ID`** · **`Payment ID`** · **`Status`** · `Currency` · **`Type`** · **`Order/adjustment ID`** · **`SKU ID`** · **`Quantity`** · `Product name` · `SKU name` · **`Order created date`** · `Order delivery date` · **`Total settlement amount`** · **`Net sales`** · **`Subtotal before discounts`** · **`Seller discounts`** · **`Refund subtotal before seller discounts`** · `Refund of seller discounts` · **`Shipping`** · **`TikTok Shop shipping fee`** · `Fulfilled by TikTok Shop shipping fee` · **`Customer shipping fee`** · `Refunded customer shipping fee` · **`TikTok Shop shipping incentive`** · `TikTok Shop shipping incentive refund` · `Shipping subsidy` · **`Actual return shipping fee`** · `Shipping fee discount` · `Return shipping label fee` · **`Return shipping fee reimbursement`** · `Fee for FBT free shipping` · `Overweight package fee` · `Oversized package fee` · `Fuel surcharge` · `Peak season surcharge` · `Address correction fee` · **`Fees`** · **`TikTok Shop commission fee`** · `Affiliate Commission` · `Affiliate partner commission` · `Affiliate Shop Ads commission` · **`EPR Pay on Behalf service fee`** · `Co-funded promotion (seller-funded)` · `Smart Promotion fee tax` · `Affiliate commission deposit` · `Affiliate commission refund` · `Affiliate Partner shop ads commission` · `Campaign resource fee` · **`Smart Promotion fee`** · `Campaign service fee` · `Tax and duty` · `Managed service plan (Sales tax)` · `Managed service plan (Per order fee)` · `GMV Max ad fee` · `Auto-post shoppable video commission fee` · **`Adjustment amount`** · **`Adjustment reason`** · `Related order ID` · **`Customer payment`** · **`Customer refund`** · `Seller co-funded voucher discount` · `Seller co-funded voucher discount refund` · **`Platform discounts`** · **`Platform discounts refund`** · `Platform co-funded voucher discounts` · `Platform co-funded voucher discounts refund` · `Customer-paid shipping fee before discounts` · `Seller shipping fee discount` · `TikTok Shop shipping fee discount to customer` · `Estimated chargeable package weight` · `Chargeable package weight` · `Collection methods` · `Delivery option` · `Mode of TikTok Shop shipping fee discount to customer`

À savoir :

- **`Type`** : `Order` pour une ligne de commande ; sinon un ajustement (`Logistics reimbursement`, `Bill payment (negative balance)`…), dont le montant est dans `Adjustment amount` et le motif dans `Adjustment reason`.
- **`Order/adjustment ID`** : l'`Order ID` de l'export des commandes quand `Type = Order`. L'en-tête `Related order ID  ` porte deux espaces en fin de nom.
- **`Status`** du relevé : `Paid` une fois versé. `Payment ID` vaut `/` tant que le relevé n'est pas rattaché à un versement.
- **Signe** : les frais et remboursements sont négatifs.
- **`Total settlement amount`** = ce que TikTok verse pour la ligne = `Net sales` + `Shipping` + `Fees` + `Adjustment amount`.
- **`Customer payment`** : payé par la cliente (port compris). **`Platform discounts`** : coupons financés par TikTok, reversés au vendeur. **`Customer refund`** : remboursé à la cliente (négatif).
- **`Fees`** regroupe notamment `TikTok Shop commission fee`, `EPR Pay on Behalf service fee`, `Smart Promotion fee`, commissions d'affiliation, `GMV Max ad fee`.
- **`Shipping`** regroupe `TikTok Shop shipping fee` (étiquette facturée au vendeur, négatif), `Customer shipping fee` (port payé par la cliente, positif), `TikTok Shop shipping incentive` (aide TikTok quand le port est offert), les frais de retour (`Actual return shipping fee`, `Return shipping fee reimbursement`).
- Une commande **annulée après paiement** apparaît avec `Customer payment` et `Customer refund` qui s'annulent et un règlement nul.
- **Clé de dédoublonnage** entre deux exports qui se chevauchent : `(Statement ID, Type, Order/adjustment ID, SKU ID, Adjustment reason)`.

### 2.3 Feuille `Statements`

`Statement date, Statement ID, Payment ID, Status, Total settlement amount, Net sales, Shipping, Fees, Adjustments`. Un relevé par jour en général. La somme des lignes `Order details` d'un relevé égale son total.

### 2.4 Feuille `Payments`

`Payment initiation date, Payment ID, Payment amount, Payment completion date, Status, Bank account, Notes`. Un versement bancaire. `Bank account` est masqué (`********6671`) : **ne pas le stocker**.

Constaté : des versements peuvent figurer dans `Payments` **sans** relevé détaillé dans le même export (le détail arrive dans un export ultérieur). Le produit doit afficher l'écart « versé mais pas encore détaillé » au lieu de le perdre ou de le compter deux fois.

### 2.5 Feuille `Reports`

Résumé de la période, disposition libre (libellé en colonne B, C ou D, valeur en colonne F). Seules informations utiles : `Time period`, **`Timezone`** (`UTC+1`), `Currency`. Le reste se recalcule depuis `Order details`.

### 2.6 Délais

Médiane de 5 jours entre la commande et son relevé (règlement après livraison). Les remboursements de retours arrivent 2 à 3 semaines après la vente.

---

## 3. Exports facultatifs (hors v1, à prévoir dans le modèle)

### 3.1 Transactions en attente (« on hold », XLSX)

Une feuille ; lignes 1 à 4 = avertissement, date de téléchargement, total ; **en-têtes à la ligne 5**. Colonnes proches de `Order details`, plus `Total estimated settlement amount`, `Estimated Settle time`, `Unsettled reasons`. Permet de remplacer l'estimation maison des versements à venir par celle de TikTok.

### 3.2 Retours (CSV)

Colonnes : `Return Order ID, Order ID, Order Amount, Order Status, Order Substatus, Payment Method, SKU ID, Seller SKU, Product Name, SKU Name, Buyer Username, Country, Return Type, Time Requested, Return Reason, Return unit price, Return Quantity, Return Logistics Tracking ID, Return Status, Return Sub Status, Refund Time, Dispute Status, Appeal Status, Compensation Status, Compensation Amount, Buyer Note`.

Pièges : dates en **`DD/MM/YYYY HH:mm:ss`** (pas le même format que les commandes), montants en `23,89 €`, statuts en anglais (`Completed`, `To Process`, `In Process`, `Refund rejected`), motifs en anglais (`Item is too small/short`, `Item is too big/long`…). `Buyer Note` est du texte libre de cliente : ne pas le stocker.

---

## 4. Ce qu'aucun export ne donne

- Les horaires réels des lives, le nombre de spectateurs, le taux de conversion.
- La dépense publicitaire (GMV Max) : saisie à la main par l'utilisateur, en cumul.
- Le prix d'achat et le stock : saisis par l'utilisateur dans le catalogue.
