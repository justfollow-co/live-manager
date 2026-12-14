# 01 — Le produit

Nom de travail : **Live Manager** (à changer librement ; le nom n'apparaît que dans la configuration).

## 1. Le problème

Un vendeur qui fait des lives sur TikTok Shop ou sur Whatnot voit un chiffre d'affaires et un compteur de commandes. Il ne voit pas :

- ce que chaque live a réellement rapporté (CA net d'annulations, CA par heure, panier) ;
- ce que la plateforme lui prend (commission, étiquettes, frais de paiement, promotions) et ce qu'il lui reste ;
- sa marge par article, puisque la plateforme ne connaît pas ses prix d'achat ;
- son résultat après publicité ;
- quels articles vendent, lesquels reviennent, lesquels sont en rupture ;
- le total quand il vend **les mêmes articles sur deux plateformes**.

Aujourd'hui ce travail se fait à la main dans un tableur, ou pas du tout. Sur une boutique TikTok Shop réelle suivie pendant deux mois (43 lives, 2 350 commandes), une commande sur six n'était jamais payée, 10 % des paiements étaient remboursés et la plateforme reversait 86 € pour 100 € payés par les clientes : aucun de ces chiffres n'est visible dans le Seller Center.

## 2. La promesse

« Connecte Whatnot, dépose tes exports TikTok, renseigne tes prix d'achat une fois, et tu sais ce que chaque live t'a rapporté — au même endroit. »

Trois gestes récurrents, deux minutes après une série de lives :
1. déposer les exports TikTok (l'application reconnaît toute seule le type de fichier) — Whatnot, lui, se met à jour tout seul une fois connecté ;
2. compléter les nouveaux articles détectés (prix d'achat, stock) ;
3. mettre à jour le total de publicité dépensé depuis le début.

## 3. Les utilisateurs

- **Le vendeur-liveur** (cible principale) : tient une boutique, fait ses lives lui-même ou avec une ou deux personnes, pas comptable, pas technique, travaille surtout sur téléphone. Il veut une réponse, pas un outil d'analyse.
- **L'agence ou le gérant multi-boutiques** (plus tard) : plusieurs boutiques, plusieurs animateurs, veut comparer.

## 4. Principes d'expérience (non négociables)

1. **Rien d'obligatoire avant le premier résultat.** Trois questions à l'inscription, puis un fichier déposé, et un rapport s'affiche.
2. **Une question par écran.** Chaque écran répond à une question, montre ce qui demande une action et met cette action à un clic.
3. **Pas de phrases sur les écrans de chiffres.** Des noms, des nombres, des unités ; l'explication vit dans une info-bulle. Les seuls textes longs sont dans les tutoriels et les états vides.
4. **Jamais de jargon.** « Ce que tu as reçu », pas « règlements nets » ; « prix d'achat », pas « COGS ». Une liste de mots unique (`docs/07-design.md`).
5. **Le tutoriel est à l'endroit où l'on en a besoin** : dans l'écran d'import, à côté de la zone de dépôt, pas dans un centre d'aide.
6. **Peu de boutons.** Une action principale par écran. Les réglages avancés existent mais sont repliés.
7. **Honnête.** Une estimation est étiquetée « estimé », une donnée manquante s'affiche comme manquante, un chiffre est le même partout.
8. **Téléphone d'abord.** Tout doit être faisable au pouce, sur 375 px.

## 5. Les canaux de vente

Deux canaux dès la première version : **TikTok Shop** et **Whatnot**. L'architecture en prévoit d'autres (un canal = un « adaptateur », voir `docs/04`).

| | TikTok Shop | Whatnot |
|---|---|---|
| Comment les données arrivent | fichiers à déposer : export des commandes (CSV) + export des finances (XLSX) | **connexion par clé d'API** (le vendeur colle sa clé une fois, tout se met à jour seul) ; en secours, le rapport hebdomadaire (CSV) |
| Les lives | reconstruits à partir des heures de commande | donnés par la plateforme |
| Les frais | lus dans l'export des finances (pas dans celui des commandes) | **réels, lus par l'API** (rapport financier, jusqu'à 24 h de retard) |
| Si les frais ne sont pas encore connus | le vendeur indique son taux (une question), remplacé dès le premier import des finances | idem, pour un compte sans aucune vente terminée |
| Publicité | total GMV Max saisi à la main | lue dans les fichiers si elle y figure, sinon saisie |

Partout dans l'application, un **sélecteur de canal** (Tous · TikTok · Whatnot) filtre l'écran ; par défaut, tout est additionné. Un utilisateur qui n'a qu'un canal ne voit jamais le sélecteur.

## 6. Les articles : un catalogue, plusieurs canaux

Le cœur de la configuration. Un **article** est ce que le vendeur a en stock (« Jupe simili noire »). Chaque plateforme le connaît sous une ou plusieurs **fiches** (la fiche TikTok, la fiche Whatnot). L'article porte :

- le **prix d'achat** (une seule fois, quel que soit le canal) ;
- le **stock** (commun : une vente sur n'importe quel canal le fait baisser) ;
- le **prix de revente** constaté sur chaque canal ;
- la **marge** : par pièce et en pourcentage, par canal, après les frais réellement constatés de ce canal.

Rattachement des fiches aux articles :
- **automatique** quand la référence (SKU) est la même sur les deux plateformes ;
- **proposé** quand les noms se ressemblent : l'utilisateur confirme d'un geste (« C'est le même article ») ;
- **manuel** sinon : glisser une fiche sur un article, ou « Nouvel article ».
- Jamais de fusion automatique sur la seule ressemblance d'un nom.

Une fiche non rattachée n'empêche rien : ses ventes sont comptées, sa marge est marquée incomplète.

## 7. Parcours

### 7.1 Première fois (objectif : un premier rapport en moins de 5 minutes)

**Trois questions, un écran chacune, de gros boutons :**

1. **Ta boutique** — son nom.
2. **Tes canaux** — deux cartes à cocher : TikTok Shop, Whatnot. Si Whatnot est coché, l'écran suivant propose de le connecter tout de suite (« Colle ta clé Whatnot », avec le pas-à-pas pour la créer) ou « Plus tard » (écran livré avec la connexion par clé, étape 5). Aucune question sur les frais : au démarrage, ils sont toujours inconnus. La question « Sur 100 € vendus, combien la plateforme garde ? » n'apparaît que dans « À faire », quand un canal a des ventes mais aucune source de frais (`docs/07` §2, « Frais inconnus »), et dans Réglages (`docs/06` §5 ter). Le démarrage fait trois écrans, sans exception.
3. **La TVA** — « Tu factures la TVA à tes clientes ? » **Oui** / **Non** (aide : « Non si tu es en franchise de TVA ou auto-entrepreneur sous le seuil »). Puis « Tes prix d'achat, tu les connais… » **hors taxes** / **toutes taxes comprises**.

Ensuite l'écran **Importer** s'ouvre sur le tutoriel du premier canal coché (pour Whatnot connecté : la synchronisation est déjà en cours, les lives apparaissent). Dès le premier fichier : « 331 commandes du 18 au 23 novembre, 5 lives, 104 articles ». Les rapports sont consultables tout de suite.

Puis, dans l'ordre et sans rien bloquer :
- **les prix d'achat** — l'application ouvre la liste des articles triée par chiffre d'affaires, curseur dans la première case ; dix prix suffisent à couvrir l'essentiel ; pour chaque article elle montre aussitôt le prix de revente constaté et la marge ;
- **les finances** (TikTok) — débloque « ce que tu as reçu » ;
- **la publicité** — un seul champ : « Total dépensé depuis le début ».

Un indicateur de complétude dit ce qui manque, avec le bouton pour le compléter (« 12 prix d'achat », « finances depuis le 23/11 »).

Les autres réglages ont une valeur par défaut et ne sont jamais demandés à l'inscription : emballage 0 €, taux de TVA 20 %, fuseau horaire du navigateur, devise EUR (seule devise de la v1).

### 7.2 Usage courant
Déposer les nouveaux exports → compléter les nouveaux articles → lire le rapport du dernier live et le tableau de bord.

## 8. Écrans

Navigation : **Accueil · Lives · Articles · Argent · Importer** (+ Réglages dans le menu du compte). Cinq entrées, pas plus. Détail visuel dans `docs/07-design.md` et `design/maquette.html`.

### Accueil — « Est-ce que je gagne de l'argent, et qu'est-ce qui demande mon attention ? »
- Période (7 jours, 30 jours, ce mois, tout) et canal.
- Chiffres : résultat estimé · payé par les clientes · commandes · panier moyen · CA par heure de live · reste à recevoir.
- CA par jour, empilé par canal, les jours de live marqués.
- « Où va l'argent » : du paiement des clientes au résultat.
- Derniers lives, meilleurs articles.
- **À faire** : uniquement ce qui demande une action (prix manquants, export partiel, stock bas, finances anciennes), chacune avec son bouton.

### Lives — « Quel live a marché, et pourquoi ? »
- Liste : date, canal, durée, commandes, pièces, CA, CA par heure, panier, annulations, article n° 1, résultat.
- **Rapport d'un live** : chiffres ; créneaux ; courbe par demi-heure ; articles vendus avec leur marge ; nouvelles clientes et habituées ; annulations ; ce que la plateforme a prélevé ; résultat ; constats automatiques ; comparaison à la moyenne.
- Actions : corriger les horaires (TikTok), nommer, indiquer l'animateur, ajouter une note, exporter en PDF, partager par lien.
- Vue « créneaux » : rendement par heure et par jour de la semaine.

### Articles — « Qu'est-ce que je vends, à quelle marge, et qu'est-ce qu'il me reste ? »
- Une ligne par article : nom, canaux, **prix d'achat**, **prix de revente**, **marge**, vendus, **stock**. Prix d'achat et stock modifiables sur place.
- Filtres en pastilles : À compléter · Stock bas · Nouveautés.
- Dépliage : variantes (couleur, taille), fiches rattachées par canal, ventes dans le temps.
- Fiches à rattacher : une file courte, une proposition à la fois.
- Import et export CSV du catalogue.

### Argent — « Combien j'ai reçu, combien on me doit, où part le reste ? »
- Reçu, à recevoir (estimé), par canal.
- « Pour 100 € payés par tes clientes, tu reçois X € » : chaque poste et son taux constaté, par canal.
- Remboursements et retours, par article.
- Compte de résultat de la période.
- Publicité : saisie du cumul, historique.

### Importer — « Comment je mets mes chiffres à jour ? »
- Zone de dépôt unique, plusieurs fichiers à la fois.
- **Canaux connectés** : une carte par connexion (« Whatnot · à jour il y a 12 min », bouton Actualiser, expiration de la clé, Déconnecter).
- **Tutoriels** par canal, pas à pas, avec captures : créer sa clé Whatnot, télécharger ses exports TikTok (contenu : `docs/06-tutoriels.md`).
- Aperçu avant validation, journal des imports, calendrier de couverture, alertes.

### Réglages
- Boutique (nom, TVA, prix d'achat HT ou TTC), canaux, coûts (emballage, animateur, charges fixes), équipe, abonnement, clés d'API, suppression du compte.

## 9. Périmètre

**v1** : comptes, une boutique par compte, TikTok Shop (commandes + finances, par fichiers) et Whatnot (par clé d'API, rapport hebdomadaire en secours), articles reliés entre canaux, prix d'achat, prix de revente, marge, stock, TVA, publicité en cumul, accueil, lives, argent, tutoriels d'import. Français, euros.

**Ensuite** : connexion Whatnot en un clic (application OAuth) et mises à jour instantanées (webhooks), envoi du stock vers Whatnot, connexion TikTok Shop par son API partenaire, export PDF et partage, abonnement, API publique et webhooks, connecteurs boutique (Shopify, WooCommerce), autres canaux (un adaptateur chacun), plusieurs boutiques et membres, autres langues et devises, commentaire de live rédigé par IA en option.

**Hors périmètre** : toute écriture chez les plateformes en v1 (annuler une commande, créer une étiquette, modifier une fiche), gestion des expéditions, comptabilité légale.

## 10. Ce qui fera la qualité

- **La confiance** : chaque chiffre se déplie jusqu'aux commandes qui le composent.
- **La vitesse** : un import de 3 000 lignes analysé en moins de 3 secondes.
- **La tolérance** : un mauvais fichier donne un message clair et le lien vers le bon tutoriel.
- **La sobriété** : aucune donnée personnelle de cliente conservée au-delà de ce qui sert aux calculs.
- **Le plaisir** : un écran calme, net, rapide, qu'on a envie d'ouvrir après un live.
