# Jeux de test

> Canal **TikTok Shop** uniquement pour l'instant. Les jeux de test Whatnot sont à fournir : voir `whatnot/README.md`.

Extraits de vrais exports TikTok Shop (boutique française, novembre 2026). Anonymisés : identifiants de commande, de colis, de relevé et de versement remplacés ; acheteuses renommées `cliente_0001…` ; nom, téléphone, e-mail, adresse masqués ; code postal réduit au département ; notes et messages vidés. La structure des fichiers (BOM, tabulations en fin de valeur, formats de dates et de montants) est conservée telle quelle.

| Fichier | Ce que c'est | Ce qu'il teste |
|---|---|---|
| `orders_export_1_a_expedier.csv` | export filtré « À expédier », 151 lignes, 110 commandes, 17–18/11 | export **partiel** (un seul statut, pas d'annulations) |
| `orders_export_2_toutes_commandes.csv` | export complet, 438 lignes, 331 commandes, 18–23/11 | chevauchement avec le premier : 87 commandes en commun dont le statut a changé (expédiées, annulées) |
| `income_export_1.xlsx` | relevés, 83 lignes | première vague de règlements |
| `income_export_2.xlsx` | relevés, 396 lignes | chevauchement de relevés avec le premier ; commandes réglées puis remboursées dans un relevé ultérieur |
| `settings.json` | réglages du compte de test | boutique non assujettie à la TVA avec prix d'achat saisis hors taxes (`vat_registered: false`, `purchase_prices_include_vat: false`), emballage 0,39 €, publicité cumulée (montants fictifs), catalogue de 104 variantes avec prix d'achat HT, 5 stocks de départ |
| `edge/orders_alt_geo_header.csv` | 14 lignes | variante d'en-tête `State / Country / County…` |
| `edge/orders_with_gifts.csv` | 13 lignes | lignes cadeau à 0 € |

Ordre d'import pour reproduire `expected/` : les fichiers dans l'ordre listé dans `settings.json` → `_fixture_files`.

## Résultats attendus (`expected/`)

Générés par `python3 reference/compute.py`. Ne pas les modifier à la main.

| Fichier | Contenu | Repères |
|---|---|---|
| `imports.json` | métadonnées d'import et fusion | 482 lignes, 354 commandes dont 62 annulées, 104 variantes, 408 lignes de relevé, 11 relevés |
| `lives.json` | une entrée par journée de live, le hors-live, le total | 5 journées, 8 sessions ; le 17/11 a `cancellations_known: false` |
| `products.json` | indicateurs par variante | triés par CA payé décroissant |
| `finance.json` | cascade des règlements, attente, résultat | relevés 9 275,88 € ; 22 commandes en attente ≈ 696,35 € ; ratio 0,8604 ; commission constatée 3,99 % ; résultat 4 369,97 € |
| `stock.json` | stock théorique des 5 variantes suivies | |
| `edge_cases.json` | lecture des deux fichiers de `edge/` | pays et régions correctement répartis ; lignes cadeau comptées |
| `whatnot.json` | réponses enregistrées de l'API Whatnot (`whatnot/api/`) : commandes, règlements, attente, lives fournis | 200 commandes dont 23 annulées ; 231 transactions, réglé 3 692,44 € dont 19,91 € de commandes annulées (écartés) ; attendu 3 672,53 € ; 15 lives |

Non couvert par ces fichiers, à tester avec des données synthétiques : session à cheval sur minuit, publicité sur une période, historique de prix d'achat, boutique assujettie à la TVA, export des retours, transactions en attente.
