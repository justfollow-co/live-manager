# 08 — Déploiement sur le serveur

## Ce que j'attends de toi avant le premier déploiement

À préparer pendant que le reste avance. Rien de tout ça ne passe par moi ni par cette conversation : les mots de passe et les clés vont directement dans le `.env` du serveur, dans les secrets GitHub ou dans ton gestionnaire de mots de passe.

1. **Le nom de domaine** : le domaine (ou sous-domaine, par exemple `app.ton-domaine.fr`) où vivra l'application, et l'accès à sa zone DNS. Il faudra un enregistrement `A` (et `AAAA` si le serveur a une IPv6) vers l'adresse du serveur, puis les enregistrements e-mail du point 3.
2. **Le serveur Hostinger** : VPS sous Ubuntu 24.04 LTS, son adresse IP, l'accès à son terminal dans le panneau Hostinger (porte de secours), et ta clé SSH personnelle (celle de ton ordinateur). Tu fais toi-même l'installation de la section « Installer le serveur » : je ne me connecte jamais au serveur.
3. **La boîte d'envoi des e-mails** sur ton domaine : hôte SMTP, port, identifiant et mot de passe (à mettre toi-même dans le `.env` du serveur), et l'accès au panneau du fournisseur pour activer DKIM (section « E-mails »).
4. **L'adresse des alertes** (`ALERT_EMAIL`) : celle qui recevra les alertes d'exploitation. Elle n'est écrite que dans le `.env` du serveur et dans le service de surveillance (point 8), jamais dans le dépôt.
5. **Scaleway** (copie des sauvegardes hors du serveur) : un compte, un bucket Object Storage **privé** dans la région Paris (`fr-par`), et une clé d'API limitée à ce bucket (identifiant d'accès et clé secrète).
6. **Ton gestionnaire de mots de passe**, avec une entrée pour : le fichier `.env` complet du serveur, et à part `ENCRYPTION_KEYS` et `RESTIC_PASSWORD`. **Sans `ENCRYPTION_KEYS`, les clés de plateforme des vendeurs sont perdues ; sans `RESTIC_PASSWORD`, aucune sauvegarde ne se restaure.** Ni l'une ni l'autre n'est dans la sauvegarde.
7. **GitHub** :
   - accepter la fusion de cette branche dans `main` (les images de production ne sont construites que depuis `main`) ;
   - dans les réglages du dépôt, un environnement `production` (avec toi comme approbateur obligatoire, si tu veux valider chaque déploiement) et ses trois secrets `DEPLOY_HOST`, `DEPLOY_SSH_KEY`, `DEPLOY_KNOWN_HOSTS`, créés pendant l'installation ;
   - un jeton personnel GitHub limité à la lecture des paquets (`read:packages`), avec une date d'expiration, pour que le serveur télécharge les images privées.
8. **Une surveillance extérieure**, un ou deux services gratuits (par exemple UptimeRobot pour la page, healthchecks.io pour la sauvegarde ; à comparer au moment de choisir) qui :
   - appellent `https://<domaine>/api/health` toutes les 5 minutes et écrivent à `ALERT_EMAIL` s'il ne répond plus 200 ;
   - attendent chaque nuit le signal de la sauvegarde (une adresse à appeler, qui va dans `BACKUP_PING_URL`) et écrivent à `ALERT_EMAIL` s'il ne vient pas, ou s'il signale un échec.

## Vue d'ensemble

VPS Hostinger, Ubuntu 24.04 LTS, Docker, rien d'autre dessus. Un seul fichier, `docker-compose.yml`, identique en local et sur le serveur :

| Service | Rôle | Image |
|---|---|---|
| `db` | Postgres 18, données dans un volume ; jamais exposé | `postgres` (version épinglée) |
| `migrate` | crée les rôles et applique les migrations, puis s'arrête ; l'application et le worker l'attendent | `live-manager-worker` |
| `app` | l'application (Next.js, serveur autonome) | `live-manager-app` |
| `worker` | tâches de fond, battement toutes les 30 s, purge quotidienne | `live-manager-worker` |
| `caddy` | HTTPS automatique (Let's Encrypt) ; **seul service qui publie des ports** (80, 443) | `caddy` (version épinglée) |
| `backup` | sauvegarde chiffrée chaque nuit, copie hors du serveur | `live-manager-backup` |

Les trois images `live-manager-*` sont construites par GitHub Actions (workflow « Images ») et publiées sur `ghcr.io` (privé), étiquetées par l'empreinte du commit. Le serveur ne fait que les télécharger. Chaque service ne reçoit que ses propres variables : la sauvegarde ne voit jamais `ENCRYPTION_KEYS`, l'application ne voit jamais le mot de passe administrateur de la base.

Profils : `dev` (local : accès à la base depuis la machine, Mailpit), `app` (toute la pile). Sur le serveur, `COMPOSE_PROFILES=app` dans `.env`.

## Variables d'environnement

Modèle : `.env.example`. Sur le serveur, `/opt/live-manager/.env`, lisible par root seulement (`chmod 600`), jamais dans le dépôt. L'application et le worker valident leurs variables au démarrage et **refusent de démarrer** s'il en manque une (une variable vide vaut une variable absente) ; le message nomme la variable, jamais sa valeur.

| Variable | Rôle | Secret |
|---|---|---|
| `COMPOSE_PROFILES` | `app` sur le serveur | non |
| `DOMAIN` | domaine public ; l'application tourne à `https://<DOMAIN>` | non |
| `POSTGRES_ADMIN_PASSWORD` | compte administrateur de Postgres (amorçage des rôles, migrations, sauvegardes) | oui |
| `LM_OWNER_PASSWORD`, `LM_APP_PASSWORD`, `LM_WORKER_PASSWORD`, `LM_AUTH_PASSWORD` | un mot de passe par rôle (`docs/04` §6), en hexadécimal (`openssl rand -hex 24`) ; `docker-compose.yml` en construit les adresses de connexion | oui |
| `BETTER_AUTH_SECRET` | cookies de session, empreintes des codes ; `openssl rand -base64 48` | oui |
| `ENCRYPTION_KEYS` | chiffrement des clés de plateformes : `k1:<openssl rand -base64 32>`, la première chiffre, toutes déchiffrent ; **à garder aussi hors du serveur** (jamais dans la sauvegarde) | oui |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | envoi des e-mails (codes seulement) | `SMTP_PASSWORD` |
| `ALERT_EMAIL` | destinataire des alertes d'exploitation ; obligatoire en production | non, mais **jamais dans le dépôt** |
| `RESTIC_PASSWORD` | chiffrement des sauvegardes ; **à garder aussi hors du serveur** | oui |
| `RESTIC_OFFSITE_REPOSITORY` | dépôt hors du serveur : `s3:https://s3.fr-par.scw.cloud/<bucket>/live-manager` | non |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | clé d'API Scaleway limitée au bucket | `AWS_SECRET_ACCESS_KEY` |
| `BACKUP_PING_URL` | signal de la sauvegarde pour la surveillance extérieure | non |
| `LM_IMAGE_PREFIX` | `ghcr.io/justfollow-co/live-manager` | non |
| `LM_IMAGE_TAG` | version en ligne ; écrite par le script de déploiement | non |

En local seulement : les `DATABASE_*_URL` (outils lancés depuis la machine), `NODE_ENV`, `APP_URL`, `TEST_DATABASE_ADMIN_URL`.

Les secrets ne sont jamais journalisés : le journal n'écrit qu'un code et un message nettoyés (adresses de connexion, mots de passe, clés et e-mails masqués), pour l'application, le worker et les scripts de migration (CLAUDE.md, règle 13). Les journaux Docker tournent (10 Mo × 5 par service) : le disque ne se remplit pas.

## Installer le serveur (une fois)

À faire par toi, dans l'ordre, connecté en root par le terminal du panneau Hostinger puis par SSH.

### 1. Compte d'administration et SSH

```bash
adduser admin
usermod -aG sudo admin
install -d -m 700 -o admin -g admin /home/admin/.ssh
nano /home/admin/.ssh/authorized_keys   # colle ta clé SSH publique, puis enregistre
chown admin:admin /home/admin/.ssh/authorized_keys && chmod 600 /home/admin/.ssh/authorized_keys
```

Vérifie dans un **second** terminal que `ssh admin@<ip>` fonctionne et que `sudo -v` marche. Ensuite seulement, coupe l'accès root et les mots de passe :

```bash
cat > /etc/ssh/sshd_config.d/90-live-manager.conf <<'EOF'
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
EOF
systemctl reload ssh
```

Le terminal du panneau Hostinger reste la porte de secours.

### 2. Pare-feu, blocage des tentatives, mises à jour

```bash
apt update && apt -y full-upgrade
apt -y install ufw fail2ban unattended-upgrades
ufw default deny incoming && ufw default allow outgoing
ufw allow 22/tcp && ufw allow 80/tcp && ufw allow 443/tcp && ufw allow 443/udp
ufw enable
systemctl enable --now fail2ban            # protège SSH par défaut
timedatectl set-timezone Europe/Paris
cat > /etc/apt/apt.conf.d/52live-manager <<'EOF'
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "04:00";
EOF
dpkg-reconfigure -f noninteractive unattended-upgrades
```

Dans le panneau Hostinger, le pare-feu du VPS n'autorise que 22, 80 et 443 : c'est la seconde barrière. Docker publie ses ports sans passer par `ufw` : c'est sans effet ici, puisque seul Caddy publie des ports (80 et 443, ouverts de toute façon) et que la base n'en publie aucun.

Après un redémarrage (4 h), Docker relance tous les services ; une tâche interrompue reprend sans doublon (`packages/db/test/jobs.test.ts`).

### 3. Docker

Installe Docker Engine et son greffon Compose depuis le dépôt officiel de Docker, en suivant la page « Install Docker Engine on Ubuntu » de docs.docker.com (méthode « apt repository »). Puis `docker compose version` doit répondre.

### 4. Dossier de l'application et variables

```bash
install -d -m 700 /opt/live-manager
cp /chemin/vers/.env.example /opt/live-manager/.env   # ou colle le contenu de .env.example
chmod 600 /opt/live-manager/.env
nano /opt/live-manager/.env
```

Renseigne toutes les variables du tableau ci-dessus (`COMPOSE_PROFILES=app`, `LM_IMAGE_PREFIX=ghcr.io/justfollow-co/live-manager`), génère chaque secret avec la commande indiquée, supprime les lignes « local seulement ». Copie le fichier complet dans ton gestionnaire de mots de passe.

Connexion du serveur au registre des images, avec le jeton en lecture seule (point 7 de la liste du début) :

```bash
docker login ghcr.io -u <ton identifiant GitHub>   # colle le jeton quand il est demandé
```

### 5. Utilisateur de déploiement

Un utilisateur `deploy`, sans mot de passe, hors du groupe `docker`, dont la clé SSH ne peut lancer qu'une commande : `deploy <empreinte du commit>`.

Sur **ton ordinateur**, crée la clé de déploiement (sans phrase de passe : elle sera dans les secrets GitHub) :

```bash
ssh-keygen -t ed25519 -N '' -C live-manager-deploy -f lm-deploy
```

Sur le **serveur**, installe les deux scripts du dépôt (`ops/deploy/lm-deploy` et `ops/deploy/lm-deploy-ssh`, copiés par `scp` depuis ton ordinateur) :

```bash
install -m 755 -o root -g root lm-deploy /usr/local/sbin/lm-deploy
install -m 755 -o root -g root lm-deploy-ssh /usr/local/bin/lm-deploy-ssh
adduser --disabled-password --gecos '' deploy
install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
echo 'restrict,command="/usr/local/bin/lm-deploy-ssh" <contenu de lm-deploy.pub>' > /home/deploy/.ssh/authorized_keys
chown deploy:deploy /home/deploy/.ssh/authorized_keys && chmod 600 /home/deploy/.ssh/authorized_keys
echo 'deploy ALL=(root) NOPASSWD: /usr/local/sbin/lm-deploy' > /etc/sudoers.d/lm-deploy
chmod 440 /etc/sudoers.d/lm-deploy && visudo -c
```

Dans GitHub (Réglages → Environments → `production` → secrets) :

- `DEPLOY_HOST` : l'adresse IP (ou le nom) du serveur ;
- `DEPLOY_SSH_KEY` : le contenu du fichier `lm-deploy` (la clé privée), puis supprime ce fichier de ton ordinateur ;
- `DEPLOY_KNOWN_HOSTS` : la sortie de `ssh-keyscan -t ed25519 <ip>`, après avoir vérifié que son empreinte (`ssh-keygen -lf -` sur cette sortie) est celle que donne le serveur dans le terminal du panneau : `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`.

### 6. DNS et premier déploiement

Enregistrement `A` du domaine vers l'IP du serveur ; attends qu'il réponde (`dig +short <domaine>`). Puis déploie (section suivante) : Caddy obtient le certificat au premier démarrage.

## Déployer (une commande)

1. Le code fusionné dans `main` déclenche le workflow « Images » : les trois images sont publiées, étiquetées par l'empreinte du commit.
2. Déploiement, depuis GitHub (Actions → « Déployer » → Run workflow) ou depuis ton ordinateur :

```bash
gh workflow run deploy.yml -f version=<empreinte complète du commit>
```

Le workflow se connecte avec la clé de déploiement, qui ne peut lancer que `lm-deploy` (`ops/deploy/lm-deploy`) :

1. télécharge les trois images de cette version ;
2. en extrait `docker-compose.yml` et le Caddyfile de la **même** version (embarqués dans l'image du worker) et note la version dans `.env` ;
3. `docker compose up -d` : migrations d'abord, puis l'application, le worker, la sauvegarde et Caddy ;
4. attend que `/api/health` réponde 200 **et** que le nouveau worker ait battu ;
5. sinon, revient tout seul à la version précédente et échoue (rouge dans GitHub).

Revenir en arrière à la main : redéployer l'empreinte précédente. Les migrations ne s'annulent pas ; elles n'enlèvent jamais rien, si bien qu'une version précédente fonctionne sur une base plus récente.

Commandes utiles sur le serveur (dans `/opt/live-manager`, en root) : `docker compose ps`, `docker compose logs -f app worker`, `docker compose restart app`.

## Route de santé

`GET /api/health` : 200 `{"status":"ok"}` si la base répond, que les migrations sont à jour et que le worker a battu il y a moins de 2 minutes ; sinon 503 `{"status":"unavailable"}`. Aucun détail dans la réponse ; la cause va au journal du serveur (`docker compose logs app`). Vérifiée au plus toutes les 5 secondes, quel que soit le nombre d'appels.

## Sauvegardes

- **Quoi** : la base entière (`pg_dump`), chiffrée par restic. Les clés de chiffrement des secrets (`ENCRYPTION_KEYS`) ne sont pas dans la base, donc jamais dans la sauvegarde.
- **Quand** : chaque nuit à 3 h 30 (heure de Paris), par le service `backup`.
- **Où** : un dépôt restic sur le serveur (volume `backups`), puis une copie dans le dépôt hors du serveur (Scaleway Object Storage, Paris). Sans `RESTIC_OFFSITE_REPOSITORY`, la sauvegarde échoue (seuls les essais locaux peuvent l'écrire `BACKUP_OFFSITE=disabled`).
- **Combien** : une sauvegarde par jour, 14 jours, dans les deux dépôts. Le dépôt local est vérifié (`restic check`) après chaque sauvegarde.
- **Alerte** : chaque sauvegarde réussie appelle `BACKUP_PING_URL` ; un échec appelle `BACKUP_PING_URL/fail`. La surveillance extérieure prévient si le signal manque ou signale un échec.
- **Mot de passe** : `RESTIC_PASSWORD`, dans le `.env` du serveur **et** dans ton gestionnaire de mots de passe : sans lui, rien ne se restaure.

À la main (dans `/opt/live-manager`) :

```bash
docker compose run --rm backup backup                       # une sauvegarde tout de suite
docker compose run --rm backup snapshots                    # liste, dépôt du serveur
docker compose run --rm backup snapshots --from offsite     # liste, copie hors du serveur
```

**Restauration testée** : à chaque poussée, l'intégration continue démarre toute la pile (images construites, mode production, HTTPS par Caddy), ajoute un compte et sa boutique, sauvegarde, restaure dans un Postgres neuf, compare chaque table ligne à ligne, vérifie que les rôles de l'application s'y connectent et que la RLS y tient, puis recommence depuis la copie hors du serveur (`ops/restore-test.sh`, job « Pile complète »). Une restauration par-dessus une base qui contient des tables est refusée.

## Restaurer

Après la perte de la base, ou sur un serveur neuf (refais d'abord « Installer le serveur », étapes 1 à 5, avec le `.env` du gestionnaire de mots de passe). Tout se fait dans `/opt/live-manager`, en root.

Sur un serveur neuf seulement, récupère les fichiers de la version voulue **sans rien démarrer** (un déploiement créerait une base vide, et la restauration serait refusée) :

```bash
TAG=<empreinte du commit en ligne avant l'incident>
docker pull ghcr.io/justfollow-co/live-manager-worker:$TAG
c=$(docker create ghcr.io/justfollow-co/live-manager-worker:$TAG)
docker cp "$c:/app/deploy/." /opt/live-manager/ && docker rm "$c"
echo "LM_IMAGE_TAG=$TAG" >> .env
```

Puis, dans tous les cas :

```bash
docker compose stop app worker backup                        # plus aucune écriture (si la pile tournait)
docker compose rm -sfv db && docker volume rm live-manager_db-data   # seulement si la base est à remplacer
docker compose up -d db                                      # base vide
docker compose run --rm migrate node dist/migrate.mjs --roles-only   # rôles, mots de passe du .env
docker compose run --rm backup restore --from offsite        # dernière sauvegarde hors du serveur
lm-deploy "$(sed -n 's/^LM_IMAGE_TAG=//p' .env)"             # migrations récentes, tout le reste, contrôle de santé
```

`restore` sans `--from offsite` lit le dépôt du serveur (s'il existe encore) ; un instantané précis se donne en dernier argument (`restore --from offsite 1a2b3c4d`, identifiant lu dans `snapshots`). Une base qui contient déjà des tables est refusée : on ne restaure jamais par-dessus des données.

Après une restauration : `/api/health` répond 200, connexion avec un compte existant, les boutiques et leurs données sont là.

## Mises à jour

- **Système** : mises à jour de sécurité automatiques, redémarrage vers 4 h si nécessaire.
- **Images** (Node, Postgres, Caddy, restic) : versions épinglées, identiques partout (`packages/db/test/version.test.ts`). Une mise à jour passe par une modification du dépôt, l'intégration continue (dont le test de restauration), puis un déploiement.
- **Postgres, version majeure** (18 → 19) : jamais par simple changement d'image ; sauvegarde, puis restauration dans la nouvelle version selon « Restaurer ».

## E-mails (SMTP de la boîte du domaine)

Au départ, le SMTP d'une boîte existante sur le domaine du propriétaire (Brevo plus tard si besoin). La configuration reste générique (variables ci-dessus). Réglages DNS à faire sur le domaine d'envoi, pour que les codes n'arrivent pas en indésirables :

- **SPF** : un enregistrement TXT sur le domaine, `v=spf1 include:<domaine SPF du fournisseur de la boîte> ~all` (le fournisseur donne la valeur exacte ; un seul enregistrement SPF par domaine).
- **DKIM** : activer la signature dans le panneau du fournisseur de la boîte et publier l'enregistrement TXT (ou CNAME) qu'il donne, sous `<sélecteur>._domainkey.<domaine>`.
- **DMARC** (recommandé) : `_dmarc.<domaine>` en TXT, `v=DMARC1; p=none; rua=mailto:<adresse du propriétaire>` pour commencer, puis `p=quarantine` une fois les envois vérifiés.
- `SMTP_FROM` utilise une adresse du domaine ainsi configuré.

## Alertes

- La surveillance extérieure (point 8 de la liste du début) écrit à `ALERT_EMAIL` quand `/api/health` ne répond plus 200, ou quand le signal de la sauvegarde manque ou signale un échec.
- À l'étape 4, l'application n'envoie elle-même aucune alerte ; `ALERT_EMAIL` est déjà exigée en production pour les alertes qu'elle enverra (synchronisations en échec, étape 5).

## Liste de contrôle avant une mise en ligne

- [ ] **Pastilles « bientôt »** : `pnpm build && pnpm check:soon`. Une fonction visible mais pas encore active porte la pastille « bientôt » (composant `Soon`, seul autorisé). Permis jusqu'à la fin de l'étape 5 ; ensuite le contrôle échoue s'il en reste une dans la compilation de production. L'étape en cours est lue en tête de `docs/05` (à avancer quand une étape est validée). L'intégration continue le lance après chaque compilation.
- [ ] Intégration continue au vert sur le commit déployé (dont « Pile complète » : santé et restauration).
- [ ] `https://<domaine>/api/health` répond 200 depuis l'extérieur ; `http://` redirige vers `https://`.
- [ ] La surveillance extérieure a reçu le premier signal de sauvegarde ; `docker compose run --rm backup snapshots --from offsite` liste la sauvegarde de la nuit.
- [ ] SPF, DKIM et DMARC publiés ; un code de confirmation arrive en boîte de réception (pas en indésirables).
- [ ] `.env` complet, `ENCRYPTION_KEYS` et `RESTIC_PASSWORD` dans le gestionnaire de mots de passe.
- [ ] Connexion root et mots de passe SSH coupés ; `ufw status` n'ouvre que 22, 80 et 443.
