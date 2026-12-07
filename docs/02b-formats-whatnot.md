# 02b — Formats des exports Whatnot

> **Statut : non vérifié sur un vrai fichier.** Contrairement à `02-formats-tiktok.md`, ce document vient de la documentation publique de Whatnot (centre d'aide, consulté le 07/12/2026), pas d'exports réels. Les noms de colonnes ci-dessous sont ceux de la documentation ; l'orthographe exacte des en-têtes, le format des dates et des montants et le séparateur **restent à confirmer**.
>
> **Avant de coder le lecteur Whatnot** : déposer un vrai « Seller Weekly Orders Report » et un vrai « Livestream Report » anonymisés dans `fixtures/whatnot/`, corriger ce document d'après eux, écrire les résultats attendus. Règle 6 de `CLAUDE.md` : ne rien inventer.

Sources :
- Seller Weekly Orders Report — https://help.whatnot.com/hc/en-us/articles/36772664621837-Seller-Weekly-Orders-Report
- Export livestream report — https://help.whatnot.com/hc/en-us/articles/36107067835533-Export-livestream-report
- Ledger / Transactions — https://help.whatnot.com/hc/en-us/articles/44413003987981-Ledger-Transactions-Page-in-Seller-Hub
- Order information for VAT compliance — https://help.whatnot.com/hc/en-us/articles/31695059954189-Where-do-I-find-my-order-information-for-VAT-compliance

---

## 1. Les quatre exports possibles

| Export | Où | Contenu | Usage dans le produit |
|---|---|---|---|
| **Seller Weekly Orders Report** (CSV) | Seller Hub → Financials → Statements → « download » sur la semaine | commandes **terminées**, remboursements, pourboires, frais d'expédition ; avec le live, la référence, les frais et le net | **fichier principal de la v1** : il contient à la fois les ventes et l'argent |
| **Livestream Report** (CSV) | Seller Hub → Shipments → choisir le live → Show Actions → Export Livestream Report | ce qui s'est vendu pendant un live : articles, prix, frais, totaux (colonnes non documentées) | résultat d'un live le soir même, sans attendre le lundi — à ajouter dès qu'un fichier réel est disponible |
| **Ledger** (CSV) | Finances → Ledger → « edit dates » (31 jours au plus) → « export data » | une ligne par mouvement du solde : Sales, Tip, Adjustment, Payout ; aussi REWARD, REWARD_DEBIT, ADS | versements reçus (Payout) et dépenses de promotion (ADS, « show boost ») — phase 2 |
| **VAT order download** (CSV) | Seller Hub → Financials → Statements & Reports | historique des commandes pour la TVA (vendeurs assujettis) | non utilisé |

Les exports ne sont disponibles que sur le site web, pas dans l'application mobile.

## 2. Seller Weekly Orders Report

- Un fichier **par semaine**, publié le lundi à 6 h UTC, couvrant du lundi 0 h au dimanche 23 h 59 **UTC**.
- Ne contient que les commandes **terminées**, les pourboires, les remboursements et les frais d'expédition.
- **Une ligne par type de transaction** : une même commande peut avoir une ligne de gain, une ligne de remboursement, une ligne de frais d'expédition. L'effet net d'une commande = **somme de `Transaction Amount` sur toutes les lignes de même `Order ID`**.

Colonnes documentées :

| Colonne | Sens | Usage |
|---|---|---|
| Report Start Date | premier jour de la semaine (UTC) | couverture |
| Week Number | numéro de semaine | couverture |
| Order Placed At UTC | date d'achat ; vide pour les lignes hors commande | date de commande |
| Transaction Completed at UTC | date d'effet sur le solde | date de règlement |
| Transaction Type | `Order Earnings`, `Order Refund`, `Tips`, `Shipping Charge` | type de ligne |
| Transaction Message | message affiché dans le Ledger | affichage |
| Order ID | identifiant de la commande ou du cadeau | clé |
| Listing Title, Listing Description | la fiche au moment de la vente | fiche |
| Product Category | catégorie Whatnot | — |
| Buy Format | `Auction`, `Buy-it-Now`, `Giveaway` | cadeau = Giveaway |
| Sale Type | `FLASH` ou vide | — |
| Quantity Sold | quantité (> 1 seulement en achat immédiat) | pièces |
| SKU | référence saisie à la création de la fiche (facultative) | **rattachement à l'article** |
| Cost of Goods | coût saisi à la création de la fiche (facultatif) | coût de secours si l'article n'a pas de prix d'achat |
| Livestream ID, Livestream Title | le live de la vente ; vide hors live | **session de live** |
| Buyer Name, Buyer State, Buyer Country | pseudo et lieu de livraison | pseudo à hacher ; pays, région |
| Shipment ID | colis | colis |
| Transaction Currency | devise | devise |
| Transaction Amount | net crédité (+) ou prélevé (−) | **règlement** |
| Buyer Paid | total payé par l'acheteur, taxes et port compris | total payé |
| Original Item Price | prix de vente avant coupon vendeur | prix affiché |
| Coupon Cost | coupons du vendeur | remise vendeur |
| Post Coupon Price | prix après coupon, base de la commission | CA produits |
| Shipping Fee | port à la charge du vendeur (cadeaux compris) | étiquette |
| Commission Fee | commission Whatnot | commission |
| Payment Processing Fee | frais de paiement | frais de paiement |
| Tax on Commission, Tax on Payment Processing Fee | taxes sur ces frais | autres frais |
| Ledger Transaction ID | lien avec le Ledger | — |
| Order Refund Shipping Costs | port lié à un remboursement (négatif) | retours |
| Appealed Order Refund, Appealed Shipping Refund | remboursements récupérés après contestation | ajustements |

## 3. Conséquences pour le moteur

- **Un seul fichier alimente les ventes et l'argent** : une ligne `Order Earnings` produit une ligne de commande et une ligne de règlement.
- **Pas d'estimation « en attente »** : le rapport ne contient que du réglé. En contrepartie, les ventes de la semaine en cours n'y sont pas (d'où l'intérêt du Livestream Report).
- **Pas de détection de live** : `Livestream ID` et `Livestream Title` donnent la session. Début et fin = première et dernière commande du live.
- **Pas d'annulations visibles** : une commande jamais payée n'apparaît pas ; un remboursement apparaît en `Order Refund`.
- **Cadeaux** : `Buy Format = Giveaway` (prix nul, port à la charge du vendeur).
- **Pourboires** (`Tips`) : revenu sans article ; à afficher à part.
- **Heures en UTC** : à convertir dans le fuseau de la boutique (à confirmer sur un fichier).
- **Pas d'identifiant de fiche** dans ce rapport : la clé d'une fiche Whatnot est `SKU` s'il est rempli, sinon le `Listing Title` normalisé. Les enchères au titre générique (« Lot 12 ») ne peuvent pas être rattachées automatiquement : voir `docs/03` §12.
- **Clé de dédoublonnage** : `Ledger Transaction ID` s'il est unique par ligne, sinon `(Order ID, Transaction Type, Transaction Completed at UTC)` — à confirmer.

## 4. À vérifier sur le premier vrai fichier

1. En-têtes exacts (casse, espaces, « UTC » dans le nom).
2. Format des dates et des montants ; signe des frais ; séparateur.
3. Une commande à plusieurs articles : une ligne ou plusieurs ?
4. Unicité de `Ledger Transaction ID`.
5. Présence de la TVA collectée et de qui la collecte, pour un vendeur français.
6. Contenu réel du Livestream Report, et s'il inclut les commandes non encore terminées.
7. Où apparaît la dépense de promotion d'un live (Ledger `ADS` / `Adjustment`).
