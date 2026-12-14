# 06 — Tutoriels d'import

Les tutoriels vivent **dans l'écran Importer**, à côté de la zone de dépôt, pas dans un centre d'aide. Ce document est leur contenu : à reprendre tel quel dans l'application (fichier de contenu par canal, `channels/<canal>/tutorials.ts`).

> **À faire par le propriétaire du produit avant la mise en ligne**
> 1. Refaire chaque parcours sur un vrai compte et **corriger les libellés de menus** : ils sont notés ici d'après les exports reçus et la documentation publique, et les plateformes les changent souvent. Les libellés à vérifier sont marqués ⚠︎.
> 2. Fournir **une capture d'écran par étape** (liste au §7), en masquant les données personnelles.
> 3. Enregistrer, si possible, une vidéo de 30 secondes par parcours (téléphone tenu à la verticale).

## 1. Forme d'un tutoriel dans l'application

- **Un tutoriel = un fichier à obtenir.** Titre : le nom du fichier vu par le vendeur (« Tes commandes TikTok »), jamais un nom technique.
- **3 à 5 étapes**, chacune : un numéro, un verbe, une phrase, une capture avec la zone à cliquer entourée.
- En tête : à quoi sert ce fichier (une ligne), à quelle fréquence, depuis quel appareil (« sur ordinateur »).
- En pied : « À quoi ressemble le bon fichier » (nom type et format), puis la zone de dépôt.
- Un bouton **« Ouvrir le Seller Center »** (lien profond vers la bonne page quand il existe).
- Le tutoriel s'ouvre tout seul : à la première visite, après un fichier refusé, et quand un canal coché n'a encore aucun import. Sinon il est replié sous « Comment obtenir ce fichier ? ».
- Après un import réussi, la carte du fichier affiche sa couverture (« jusqu'au 30/11 ») et le tutoriel se replie.
- Tutoiement, phrases courtes, aucun mot technique (pas de « CSV », « XLSX », « UTC » hors de la ligne « bon fichier »).

## 2. TikTok Shop — Tes commandes

**Sert à** : tes lives, tes ventes, tes annulations. **Quand** : après chaque live ou série de lives. **Sur** : ordinateur.

1. **Ouvre le Seller Center** — seller-fr.tiktok.com ⚠︎, connecte-toi.
2. **Va dans Commandes → Gérer les commandes** ⚠︎.
3. **Clique sur l'onglet « Toutes »** — c'est l'étape qu'on oublie. Avec « À expédier », il manque les annulations et les colis déjà partis, et tes chiffres seront faux.
4. **Choisis les dates** — depuis ton dernier import (l'application te donne la date). Prends un jour de plus avant : les doublons sont ignorés tout seuls.
5. **Clique sur « Exporter », choisis CSV, puis télécharge le fichier** ⚠︎ depuis l'historique des exports.

**Le bon fichier** : son nom commence par `Toutes commande-` et finit par `.csv` (exemple : `Toutes commande-2026-11-23-10_38.csv`).

**Si l'application répond…**
- « Ce fichier ne contient que les commandes à expédier » → tu étais sur un onglet filtré. Recommence à l'étape 3. Tu peux quand même l'importer : les annulations de ces lives seront marquées inconnues.
- « Il manque du 27 au 29 novembre » → refais un export qui couvre ces jours.
- « Fichier déjà importé » → rien à faire.

## 3. TikTok Shop — L'argent que TikTok t'a versé

**Sert à** : ce que tu as vraiment reçu, ce que TikTok a gardé, ce qu'il te doit encore. **Quand** : une fois par semaine. **Sur** : ordinateur.

1. **Ouvre le Seller Center → Finances** ⚠︎.
2. **Va dans Relevés** (ou Transactions) ⚠︎.
3. **Choisis les dates** — depuis ton dernier import ; la première fois, prends depuis l'ouverture de ta boutique.
4. **Clique sur « Exporter » et télécharge le fichier Excel.**

**Le bon fichier** : son nom commence par `income_` et finit par `.xlsx` (exemple : `income_20261130120037(UTC+1).xlsx`). Ne l'ouvre pas et ne l'enregistre pas avec Excel avant de le déposer : dépose-le tel quel.

**Bon à savoir** (à afficher en info-bulle) : TikTok te paie une commande quelques jours après la livraison. Les commandes récentes n'y sont donc pas encore : l'application les affiche en « à recevoir (estimé) ».

## 4. TikTok Shop — Ta publicité (GMV Max)

**Sert à** : retirer ta pub de ton résultat. **Quand** : quand tu veux — un seul chiffre.

1. **Ouvre le Seller Center → Marketing → Annonces de la boutique** ⚠︎ (ou TikTok Ads Manager).
2. **Règle la période sur « depuis le début »** (ou la date de ta première campagne) ⚠︎.
3. **Lis le « Coût » total** et recopie-le dans l'application : « Total dépensé depuis le début ».

Pas de fichier, pas de détail par jour : l'application garde l'historique de tes saisies et répartit la dépense entre deux saisies sur les lives de la période.

## 5. Whatnot — Connecter ton compte (la voie normale)

> Parcours rédigé d'après la documentation développeur de Whatnot (07/12/2026). À refaire sur un vrai compte : libellés et captures ⚠︎.

**Sert à** : tes lives et tes commandes Whatnot arrivent tout seuls, tu n'as plus rien à télécharger. **Quand** : une seule fois. **Sur** : ordinateur, avec le compte **titulaire** de la boutique Whatnot.

1. **Ouvre ton espace développeur Whatnot** — bouton « Ouvrir Whatnot » (`whatnot.com/dashboard/developer?tab=tokens`), onglet « Personal access tokens » ⚠︎.
2. **Clique sur « Generate new token »** ⚠︎. Donne-lui un nom : « Live Manager ».
3. **Coche ces cinq cases, et seulement celles-là** ⚠︎ — l'application les affiche avec leur libellé exact :
   - `read:orders` — Read your orders
   - `read:shows` — Read your shows
   - `read:reports` — Read your financial reports
   - `write:reports` — Generate reports about your finances (pour récupérer tes frais ; ça ne modifie rien chez toi)
   - `read:inventory` — Read your product inventory

   Ne coche rien d'autre : Live Manager n'a pas besoin de toucher à tes commandes, tes colis ou tes fiches.
4. **Choisis « No expiration »** ⚠︎ (ou la durée la plus longue). Si ta clé expire, on te préviendra une semaine avant.
5. **Copie la clé et colle-la ici.** Whatnot ne l'affiche qu'une fois. Elle commence par `wn_pat_tk_`.

Sous le champ, une ligne de réassurance (une des rares phrases autorisées à l'écran) : « Ta clé est chiffrée, on ne s'en sert que pour lire tes ventes et tes frais, et tu peux la supprimer à tout moment ici ou sur Whatnot. »

**Après** : « Connecté. On récupère tes ventes… 1 240 commandes » puis les lives apparaissent, avec les frais réels de Whatnot (ceux des dernières 24 heures arrivent le lendemain ; en attendant ils sont estimés d'après ton historique). La carte Whatnot affiche ensuite « à jour il y a 12 min », un bouton Actualiser et Déconnecter.

**Si l'application répond…**
- « Cette clé ne fonctionne pas » → elle a été mal copiée, supprimée ou a expiré. Recrée-en une (étape 2).
- « Il manque une autorisation : read:reports » → recrée la clé en cochant la case indiquée.
- « Whatnot à reconnecter » (plus tard) → ta clé a expiré ou a été supprimée : même parcours.

**Le petit plus** : quand tu crées une fiche sur Whatnot, remplis la case **SKU** avec la même référence que sur TikTok. L'application reliera les deux toute seule, et ton stock sera commun.

## 5 ter. Tes frais, quand l'application ne peut pas encore les lire

Cas rares : un compte Whatnot qui n'a encore aucune vente terminée, ou TikTok avant le premier import de « l'argent versé ». Dès que les vrais frais arrivent, ils remplacent ce taux.

**Où elle apparaît** : jamais au démarrage (les frais y sont toujours inconnus). Seulement dans « À faire » (« Frais inconnus », `docs/07` §2), quand un canal a des ventes mais aucune source de frais, et dans Réglages, à côté de chaque canal.

Une question, un champ : **« Sur 100 € vendus sur Whatnot, combien Whatnot garde ? »** (même question pour TikTok)

Aide dépliable « Je ne connais pas mon taux » :
1. Ouvre une commande terminée dans ton Seller Hub.
2. Recopie ici son **prix de vente** et **ce que Whatnot t'a versé** pour elle.
3. L'application calcule ton taux et le remplit.

Sous le champ : « Tu pourras le changer quand tu veux. Dès qu'on voit tes vrais frais, on te dit si ton taux est juste. »

L'application ne préremplit aucun taux.

## 5 bis. Whatnot — Le rapport de la semaine (en secours, ou pour compléter les frais)

À proposer seulement si le vendeur ne veut pas connecter son compte : une fois connecté, ce rapport arrive tout seul par l'API.

> Parcours rédigé d'après le centre d'aide Whatnot (07/12/2026), menus en anglais. À refaire sur un vrai compte ; le Seller Hub peut être traduit.

**Sert à** : tes lives Whatnot, tes ventes, tes frais et ce que tu as reçu — tout est dans le même fichier. **Quand** : chaque lundi (le rapport de la semaine sort le lundi matin). **Sur** : ordinateur, sur whatnot.com (pas dans l'application mobile).

1. **Ouvre le Seller Hub** sur whatnot.com.
2. **Va dans Financials → Statements** ⚠︎.
3. **Repère la semaine** dans « Seller Weekly Orders Report » ⚠︎.
4. **Clique sur « Download »** : un fichier par semaine. Dépose toutes les semaines qui te manquent d'un coup.

**Le bon fichier** : un fichier `.csv` par semaine (nom type à relever sur un vrai export ⚠︎).

**Bon à savoir** : ce rapport ne contient que les commandes terminées. Tes lives de la semaine en cours apparaîtront lundi prochain.

### Whatnot — Le rapport d'un live (inutile une fois le compte connecté)
1. Seller Hub → **Shipments** ⚠︎.
2. Choisis le live dans la liste.
3. **Show Actions → Export Livestream Report** ⚠︎.

### Whatnot — Tes versements et ta promotion (plus tard)
whatnot.com → icône du profil → **Finances → Ledger** → « edit dates » (31 jours au plus) → « export data » ⚠︎.

## 6. Messages d'erreur : un message, un geste

| Situation | Message | Bouton |
|---|---|---|
| Fichier d'un type inconnu | « On ne reconnaît pas ce fichier. » | Voir comment obtenir le bon fichier |
| Fichier ouvert puis ré-enregistré dans un tableur (dates ou identifiants abîmés) | « Ce fichier a été modifié. Télécharge-le à nouveau et dépose-le sans l'ouvrir. » | Voir le tutoriel |
| Export filtré | « Ce fichier ne contient que les commandes à expédier. » | Importer quand même · Refaire l'export |
| Trou de dates | « Il manque du 27 au 29 novembre. » | Voir le tutoriel |
| Colonne obligatoire absente | « TikTok a peut-être changé son fichier. Il manque la colonne “Order ID”. » | Envoyer le fichier au support |
| Canal non activé | « C'est un fichier Whatnot. Ajouter Whatnot à ta boutique ? » | Ajouter |
| Clé Whatnot refusée | « Cette clé ne fonctionne pas. » | Voir comment créer une clé |
| Autorisation manquante | « Il manque une autorisation : read:reports. » | Voir comment recréer la clé |
| Clé expirée ou supprimée | « Whatnot à reconnecter. » | Reconnecter |
| Whatnot ne répond pas | « Whatnot ne répond pas pour l'instant. On réessaie tout seul. » | — |

## 7. Captures à fournir

| # | Canal | Écran | Zone à entourer |
|---|---|---|---|
| 1 | TikTok | Menu Commandes → Gérer les commandes | l'entrée de menu |
| 2 | TikTok | Liste des commandes | l'onglet « Toutes » |
| 3 | TikTok | Filtre de dates | le sélecteur de période |
| 4 | TikTok | Fenêtre d'export | le choix CSV et le bouton |
| 5 | TikTok | Historique des exports | le bouton Télécharger |
| 6 | TikTok | Finances → Relevés | l'onglet et le bouton Exporter |
| 7 | TikTok | Annonces de la boutique | la période et le coût total |
| 8 | Whatnot | Seller Hub → Financials → Statements | la ligne de la semaine et « Download » |
| 8a | Whatnot | Espace développeur → Personal access tokens | « Generate new token » |
| 8b | Whatnot | Création du jeton | les cinq cases à cocher, l'expiration |
| 8c | Whatnot | Jeton créé | le bouton de copie |
| 9 | Whatnot | Création d'une fiche | la case SKU |
| 10 | Whatnot | Shipments → live → Show Actions | « Export Livestream Report » |

Format : PNG, 1600 px de large au plus, données personnelles floutées, une version claire suffit. Tant qu'une capture manque, l'application affiche l'étape sans image — jamais une image d'illustration inventée.
