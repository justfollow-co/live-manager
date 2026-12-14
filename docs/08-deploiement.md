# 08 — Déploiement sur le serveur

> Guide en cours d'écriture (étape 4). Les sections pare-feu, mises à jour, sauvegardes et restauration, déploiement en une commande et route de santé arrivent avec le `docker-compose.yml` complet. Ce qui est déjà décidé est consigné ici.

## Le serveur

VPS Hostinger, Ubuntu 24.04 LTS, Docker, rien d'autre dessus. Les images sont construites par GitHub Actions et publiées sur `ghcr.io` (privé) ; le serveur ne fait que les télécharger, avec un jeton en lecture seule rangé sur le serveur uniquement. Déploiement par un utilisateur dédié, sans droits root, hors du groupe `docker`, dont la clé SSH (dans les secrets GitHub) ne peut lancer qu'un seul script. Seul Caddy publie des ports (80, 443) ; le pare-feu Hostinger est une seconde barrière.

## Variables d'environnement

Modèle : `.env.example`. Sur le serveur, un fichier `.env` lisible par root seulement, jamais dans le dépôt. L'application et le worker valident leurs variables au démarrage et **refusent de démarrer** s'il en manque une (une variable vide vaut une variable absente) ; le message nomme la variable, jamais sa valeur.

| Variable | Rôle | Secret |
|---|---|---|
| `POSTGRES_ADMIN_PASSWORD`, `DATABASE_ADMIN_URL` | compte administrateur de Postgres (amorçage des rôles, migrations) | oui |
| `DATABASE_OWNER_URL`, `DATABASE_APP_URL`, `DATABASE_WORKER_URL`, `DATABASE_AUTH_URL` | une connexion par rôle (`docs/04` §6), un mot de passe différent chacun | **oui : une adresse de connexion contient son mot de passe** |
| `APP_URL` | adresse publique, en `https://` en production | non |
| `BETTER_AUTH_SECRET` | cookies de session, empreintes des codes ; 32 caractères au moins | oui |
| `ENCRYPTION_KEYS` | chiffrement des clés de plateformes et des secrets de boutique : `k1:<32 octets en base64>` (`openssl rand -base64 32`), la première chiffre, toutes déchiffrent ; **à garder aussi hors du serveur : sans elle, les secrets chiffrés sont perdus** (jamais dans la sauvegarde) | oui |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | envoi des e-mails (codes seulement) | `SMTP_PASSWORD` |
| `ALERT_EMAIL` | destinataire des alertes d'exploitation | non, mais **jamais dans le dépôt** |

**`ALERT_EMAIL`** : obligatoire en production. Aucune valeur réelle dans le dépôt ni dans un fichier d'exemple ; le propriétaire la renseigne lui-même dans le `.env` du serveur.

Les secrets ne sont jamais journalisés : le journal n'écrit qu'un code et un message nettoyés (adresses de connexion, mots de passe, clés et e-mails masqués), pour l'application, le worker et les scripts de migration (CLAUDE.md, règle 13).

## E-mails (SMTP de la boîte du domaine)

Au départ, le SMTP d'une boîte existante sur le domaine du propriétaire (Brevo plus tard si besoin). La configuration reste générique (variables ci-dessus). Réglages DNS à faire sur le domaine d'envoi, pour que les codes n'arrivent pas en indésirables :

- **SPF** : un enregistrement TXT sur le domaine, `v=spf1 include:<domaine SPF du fournisseur de la boîte> ~all` (le fournisseur donne la valeur exacte ; un seul enregistrement SPF par domaine).
- **DKIM** : activer la signature dans le panneau du fournisseur de la boîte et publier l'enregistrement TXT (ou CNAME) qu'il donne, sous `<sélecteur>._domainkey.<domaine>`.
- **DMARC** (recommandé) : `_dmarc.<domaine>` en TXT, `v=DMARC1; p=none; rua=mailto:<adresse du propriétaire>` pour commencer, puis `p=quarantine` une fois les envois vérifiés.
- `SMTP_FROM` utilise une adresse du domaine ainsi configuré.

## Sauvegardes (décidé)

Export chiffré de la base chaque nuit (`pg_dump` + restic), 14 jours conservés, copie sur Scaleway Object Storage (région Paris). **Le mot de passe restic est gardé hors du serveur, dans le gestionnaire de mots de passe du propriétaire : sans lui, rien ne se restaure.**

## SSH, mises à jour, alertes (décidé)

- SSH sur le port 22, par clé uniquement, blocage automatique des tentatives répétées ; connexion directe en root coupée dès que le compte d'administration fonctionne ; le terminal du panneau Hostinger reste la porte de secours.
- Mises à jour de sécurité automatiques, redémarrage automatique vers 4 h (heure de Paris) ; l'application, le worker et la base repartent seuls, une tâche interrompue reprend sans doublon (`packages/db/test/jobs.test.ts`).
- Surveillance extérieure gratuite de `/api/health`, branchée au premier déploiement ; alertes vers `ALERT_EMAIL`.

## Liste de contrôle avant une mise en ligne

- [ ] **Pastilles « bientôt »** : `pnpm build && pnpm check:soon`. Une fonction visible mais pas encore active porte la pastille « bientôt » (composant `Soon`, seul autorisé). Permis jusqu'à la fin de l'étape 5 ; ensuite le contrôle échoue s'il en reste une dans la compilation de production. L'étape en cours est lue en tête de `docs/05` (à avancer quand une étape est validée). L'intégration continue le lance après chaque compilation.
