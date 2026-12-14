# 07 — Design

Cible visuelle : **`design/maquette.html`** (fichier autonome, à ouvrir dans un navigateur ; clair et sombre ; ordinateur et téléphone). Ce document dit pourquoi elle est faite ainsi et ce qui doit rester vrai quand l'application sera construite. Captures de référence : `design/captures/`.

## 1. Direction

Calme, net, sans phrases. Un tableau de bord qu'on ouvre après un live et qu'on comprend en trois secondes.

- **Une question par écran**, la réponse en haut à gauche, ce qui demande une action juste dessous, l'action à un clic.
- **Silencieux tant que tout va bien** : gris et une teinte par entité pour les données saines ; une teinte chaude uniquement pour ce qui demande une action.
- **Pas de phrases sur les écrans de chiffres** : des noms, des nombres, des unités, un mot de comparaison (« vs 30 j avant »). Toute explication vit dans une info-bulle. Exceptions écrites : les tutoriels de l'écran Importer, le démarrage, les états vides.
- **Honnête** : un chiffre est le même partout où il apparaît ; une estimation porte le mot « estimé » ; une donnée absente s'écrit « — », jamais 0.
- **Une seule carte d'accent** par écran : le résultat, en vert profond. Rien d'autre ne lui dispute la place.

Ce que « nouvelle génération » veut dire ici : fond gris très clair, cartes blanches à bord fin et grands rayons, barres pastel à capuchon plein, pastilles et contrôles segmentés, typographie serrée sur les grands nombres, info-bulle sombre à une seule grande valeur, thème sombre soigné. Pas de verre dépoli, pas de dégradés néon, pas d'icônes 3D, pas de compteur qui défile au chargement.

## 2. Les écrans

Pour chaque écran : sa question, ses chiffres, ses **règles de problème chiffrées** (ce qui allume la teinte chaude) et l'action associée.

### Accueil — « Est-ce que je gagne de l'argent, et qu'est-ce qui demande mon attention ? »
Disposition « bandeau classique » : chiffres clés → À faire → graphique + « Où va l'argent » → derniers lives + meilleurs articles.

| Chiffre | Forme | Pourquoi |
|---|---|---|
| Résultat estimé | carte d'accent, 38 px, écart vs période précédente, part du payé | c'est la réponse |
| Payé par les clientes · Commandes · Panier moyen · Par heure de live · À recevoir | bandeau de 5 tuiles dans une carte | lecture en une ligne |
| Payé par jour | barres empilées par canal, point sous les jours de live, jour en cours en pointillés | longueur = quantité ; le canal se lit par la position et la couleur |
| Où va l'argent | cascade horizontale : niveaux pleins, mouvements hachurés, résultat vert | du paiement au résultat, chaque poste et sa part |
| Derniers lives | tableau, « par heure » avec mini-barre | comparer des lives entre eux |
| Meilleurs articles | classement avec barre de part de 3 px | qui fait le chiffre |

| Problème | Règle | Action |
|---|---|---|
| Prix manquants | ≥ 1 article vendu sans prix d'achat | Compléter → Articles filtrés |
| Annulations inconnues | ≥ 1 live couvert seulement par un export filtré | Refaire l'export → tutoriel |
| Stock bas | stock ≤ 3 sur un article vendu dans les 7 derniers jours (seuil réglable) | Voir les articles |
| Fiches à relier | ≥ 1 fiche sans article | Relier |
| Relevé ancien | dernier import d'argent d'un canal > 7 jours | Importer → tutoriel |
| Canal à reconnecter | clé refusée, ou expirant dans moins de 7 jours | Reconnecter → tutoriel |
| Frais inconnus | un canal avec des ventes, sans frais lus ni taux saisi | Indiquer mon taux |
| Taux à revoir | taux constaté à plus de 1 point du taux saisi (≥ 20 commandes) | Adopter le taux réel |
| Pub inconnue | aucune saisie de pub ni pub prélevée sur un canal ; le résultat porte la pastille « sans la pub » (`docs/03` §6.4) | Saisir mon total · Je ne fais pas de pub (enregistre 0 €) |
| Live sous la moyenne | payé par heure < 0,7 × moyenne du canal sur la période | pastille chaude sur la ligne, ouvre le rapport |
| Annulations élevées | > 20 % des commandes d'un live (annulations connues) | pastille chaude |
| Baisse | écart négatif sur une base significative | triangle rouge ; jamais de −100 % rouge sur une base < 5 |

La ligne « À faire » n'existe que s'il y a quelque chose à faire. Sur un compte vide, elle est remplacée par les étapes de mise en route : l'absence de données n'est pas une bonne nouvelle.

### Lives — « Quel live a marché, et pourquoi ? »
Disposition « liste et détail ». À gauche tous les lives (nom, canal, date, durée, payé, par heure) ; à droite le rapport du live choisi. Sur téléphone : la liste, puis le rapport en plein écran avec un bouton retour.

Rapport : 6 chiffres (Payé, Commandes, Pièces, Panier, Par heure avec son rapport à la moyenne, Annulations) · barres par demi-heure, la meilleure allumée · articles vendus avec leur marge · du payé au résultat · nouvelles clientes et habituées. Actions : Corriger les horaires (canaux à sessions détectées seulement), PDF, Partager.

Les constats automatiques de `docs/03` §10 n'apparaissent pas en phrases à l'écran : chacun devient une pastille sur la donnée concernée (« 0,55 × moyenne », « export partiel », « au-dessus de 20 % »). Les phrases rédigées sont réservées à l'export PDF et au lien de partage, qui se lisent comme un compte rendu.

### Articles — « Qu'est-ce que je vends, à quelle marge, et qu'est-ce qu'il me reste ? »
Une ligne par article : nom, canaux (points de couleur), **prix d'achat** (champ), **revente et marge par canal**, vendus, **stock** (champ). Filtres en pastilles avec compteurs. En tête, la file « C'est le même article ? » : une proposition à la fois, deux boutons. À droite, le calculateur de marge.

| Problème | Règle | Marque |
|---|---|---|
| À compléter | prix d'achat ou stock vide | champ à fond chaud, pastille « à compléter » à la place de la marge |
| Stock bas / rupture | ≤ 3 / 0 | pastille chaude / rouge |
| Marge faible | taux de marge < 20 % | pastille chaude, marge en teinte chaude |
| Marge négative | < 0 | marge en rouge |
| TTC | boutique assujettie à la TVA, en attendant l'avis du comptable (`docs/03` §6.5) | pastille neutre « TTC » sur les marges, une ligne d'explication sous le tableau |

La saisie est au clavier : Entrée et flèches passent à la ligne suivante, virgule ou point acceptés.

### Argent — « Combien j'ai reçu, combien on me doit, où part le reste ? »
4 tuiles (Reçu, À recevoir, Remboursé, Publicité) · une carte « pour 100 € payés » par canal (barre de part + détail des frais constatés) · compte de la période (même cascade que l'accueil, mêmes nombres) · derniers versements · saisie du total de publicité (un champ).

### Importer — « Comment je mets mes chiffres à jour ? »
Zone de dépôt unique · une carte par source : fichier attendu (couverture, état) ou **canal connecté** (« connecté · il y a 12 min », Actualiser) · le tutoriel de la source choisie — pour Whatnot : créer sa clé, puis un seul champ « Colle ta clé » et un bouton —, étape par étape, capture à gauche du texte · frise de couverture sur 30 jours par canal (complet, partiel hachuré, manquant en teinte chaude).

### Démarrage
Trois écrans pleins, une question chacun, de gros boutons, une barre de progression à trois traits : nom de la boutique · canaux · TVA et prix d'achat HT/TTC. Rien d'autre n'est demandé. Aucun canal n'est coché d'avance : « Continuer » reste désactivé tant qu'aucun canal n'est coché.

### Écran de choix — « Une boutique existe déjà sur ce compte »
Après une réinitialisation de mot de passe sur une adresse jamais confirmée, quand la boutique contient des données (`docs/04` §8, décision A). Deux grosses cartes, aucune sélectionnée à l'arrivée : « C'est la mienne, je la garde » · « Je repars de zéro ». Un seul bouton, désactivé tant que rien n'est choisi ; il s'appelle « Continuer » pour la première carte et « Tout effacer », en style destructif, pour la seconde. Pas de fenêtre de confirmation à part.

## 3. Jetons

Toute couleur de l'interface est un jeton à deux valeurs. Les teintes pâles se font par jeton + transparence.

| Jeton | Clair | Sombre | Rôle |
|---|---|---|---|
| `page` | `#f8f8f6` | `#0b0b0d` | fond |
| `card` | `#ffffff` | `#141417` | cartes |
| `soft` | `#f1f1ef` | `#1c1c20` | survol, piste des contrôles segmentés |
| `side` | `#f3f3f1` | `#101013` | barre latérale |
| `ink` | `#17171a` | `#f3f3f5` | texte principal |
| `ink-2` | `#48484d` | `#c4c4ca` | texte secondaire |
| `muted` | `#66666d` | `#8c8c95` | libellés, axes (contraste ≥ 4,5:1) |
| `line` | noir 7,5 % | blanc 8 % | filets |
| `line-strong` | noir 14 % | blanc 16 % | champs |
| `accent` | `#3e63dd` | `#7b96ff` | **canal TikTok Shop**, sélection, focus |
| `wn` | `#8e4ec6` | `#b98cf0` | **canal Whatnot** |
| `money` / `up` | `#0f7f57` | `#34c48b` | argent gagné, bonne évolution |
| `down` | `#d23f45` | `#ff6b70` | mauvaise évolution sur une base significative |
| `warn` | `#c98a00` | `#f6b100` | ce qui demande une action |
| `hero` | `#0d5c41` | `#0f3a2c` | carte du résultat |
| `tip` | `#1f2530` | `#2a3548` | info-bulle |

Règles :
- **La couleur suit l'entité** : bleu = TikTok, violet = Whatnot, vert = argent. Un canal de plus = une teinte froide de plus, jamais une teinte chaude. Pas de logos de marque dans l'interface.
- Rouge et vert ne portent jamais le sens seuls : toujours un triangle, un mot ou une pastille avec eux.
- Trois intensités : pâle (7–22 %) pour les fonds et barres saines, pleine pour les marques de données, vive réservée aux problèmes.
- Base 14 px ; libellés 12–13 px ; grands nombres 26–38 px, graisse 600, interlettrage −0,03 em ; chiffres tabulaires partout ; icônes 16 px, trait 1,2.
- Cartes : rayon 18 px, bord `line`, ombre légère en clair, aucune en sombre.

## 4. Composants

- **Carte d'accent** (résultat) : libellé + info-bulle, nombre, écart, une pastille de fait chiffré. Devient neutre avec le nombre en rouge si le résultat est négatif.
- **Bandeau de tuiles** : une carte, tuiles séparées par des filets ; libellé, nombre, écart avec un mot de comparaison. Pas de phrase sous le nombre.
- **Écart** : ▲/▼ + pourcentage ; couleur selon le sens métier (un coût qui monte est rouge) ; gris quand c'est neutre.
- **À faire** : rangée de boutons « nombre · nom · verbe ». Jamais de phrases.
- **Barres** : remplissage pâle + capuchon plein de 3 px ; empilées par canal ; la barre survolée ou la meilleure s'allume ; période en cours en pointillés ; axe à graduations rondes partant de 0.
- **Cascade** : niveau = plein, mouvement = hachuré, résultat = vert ; montant et part à droite.
- **Classement** : nom, valeur, part ; barre de 3 px sur le bord bas de la ligne, à la vraie part.
- **Pastilles** : neutre (information), chaude (action), rouge (rupture), verte (fait).
- **Sélecteur de canal** : contrôle segmenté « Tous · TikTok · Whatnot », absent s'il n'y a qu'un canal.
- **Champ en ligne** : 32 px, aligné à droite, fond chaud quand il manque.
- **Info-bulle** : fond sombre, une grande valeur, la période en petit au-dessus, le détail par canal dessous.
- **Bouton destructif** : fond `down`, texte `on-down` (blanc en clair, fond de page en sombre) ; seulement pour une action qui efface, avec un libellé qui le dit (« Tout effacer »).
- **Navigation** : barre latérale sur ordinateur ; barre d'onglets fixe en bas sur téléphone (cinq entrées, pas de défilement).

## 5. Vocabulaire (une seule liste)

| On écrit | Jamais |
|---|---|
| Payé par les clientes | CA brut, GMV |
| Reçu · À recevoir | Règlements, settlements, encours |
| Résultat | Bénéfice net, EBITDA |
| Prix d'achat | COGS, coût de revient |
| Prix de revente | PVC, prix public |
| Marge (après frais de la plateforme) · Marge brute (avant frais : info-bulle, ou seule avec « avant frais ») — jamais côte à côte, `docs/03` §12.4 | Marge brute unitaire |
| Frais des plateformes | Commissions et fees |
| Article · Fiche | SKU, listing, variante (sauf dans le dépliage) |
| Canal | Marketplace, source |
| Live | Session, stream |
| Par heure de live | Productivité horaire |
| Importer | Uploader, synchroniser |

Tutoiement. Boutons = un verbe. Dates courtes (« 4 déc. »), heures « 19 h 30 », montants « 28 100 € », pourcentages à une décimale.

## 6. États (à dessiner pour chaque panneau)

| État | Rendu |
|---|---|
| Chargement | squelettes aux dimensions finales ; pas de nombre provisoire |
| Rafraîchissement | anciennes données atténuées, jamais de passage par zéro |
| Vide (compte neuf) | l'étape de mise en route correspondante + son bouton |
| Données minces | « — » ou « 3 commandes » en gris ; pas d'écart en pourcentage sur une base < 5 |
| Estimé | pastille « estimé », préfixe « ≈ » dans les tableaux |
| Taux saisi | pastille « taux saisi » sur toute marge calculée avec le taux indiqué par le vendeur ; « avant frais » quand il n'y a ni frais lus ni taux |
| Partiel | pastille chaude « export partiel » + action |
| Erreur | une seule note en haut de page, les anciennes données restent visibles |
| Exemple | pastille « Données d'exemple » dans l'en-tête tant que le compte n'a rien importé |

## 7. Mouvement

Le mouvement a un travail : montrer ce qu'on pointe, montrer qu'une valeur a changé, montrer où quelque chose est parti. Les nombres sont définitifs au chargement ; les graphiques se transforment au lieu de se redessiner ; rien ne boucle sur un écran au repos ; `prefers-reduced-motion` coupe tout.

## 8. Passe de contrôle (avant chaque fusion qui touche l'interface)

1. **Totaux connus.** Sur le jeu d'exemple, chaque composant est lu à l'écran et comparé à des réponses calculées en dehors de l'interface : tuiles, titre du graphique, somme des barres, fin de cascade, première ligne des classements, compteurs « À faire », par canal et tous canaux. Référence pour la maquette : `design/maquette-totaux.json`. Dans l'application : un test Playwright qui échoue au premier écart.
2. **Audit des mots.** Zéro phrase sur Accueil, Lives, Articles, Argent en dehors des info-bulles et des états vides.
3. **Test du regard.** Sur une capture regardée une seconde : l'œil va d'abord au résultat, puis aux problèmes. Si autre chose attire plus, on l'éteint.
4. **Captures réellement regardées** : 1440, 375 (page entière), 3440, thème sombre, une info-bulle ouverte, un filtre de canal, un compte vide. Sur téléphone, `scrollWidth === innerWidth`.
5. **Cohérence** : même nombre partout ; pas de `NaN`, de `−0 €`, de `0,0 %` ; « — » pour l'absence.
6. **Accessibilité** : parcours au clavier, focus visible, valeurs lues avec leur contexte, problèmes repérables sans la couleur.

## 9. La maquette

`design/maquette.html` contient les cinq écrans, le filtre de canal, le thème, la saisie des prix (la marge se recalcule), le calculateur, la file de rattachement, les tutoriels et le démarrage. Les données sont fictives et cohérentes (30 jours, 14 lives, 2 canaux) ; elle a passé les totaux connus, l'audit des mots, le test du regard et les captures 1440 / 375 / 3440 / sombre / info-bulle / filtre de canal. Restent à dessiner dans l'application : le compte vide, le chargement et l'erreur (§6). C'est une **cible visuelle**, pas du code à reprendre : l'application se construit avec Tailwind, shadcn/ui et Recharts sur ces jetons.

Variante possible si le propriétaire du produit préfère : disposition « centre de contrôle » pour l'accueil (une grille de cartes, chacune avec son petit graphique). Elle convient quand quatre à six chiffres comptent autant ; ici le résultat domine, d'où le bandeau.

Un exemple de design fourni par le propriétaire du produit l'emporte sur ce document : noter ce qui change en tête de ce fichier, puis mettre à jour les jetons et la maquette.
