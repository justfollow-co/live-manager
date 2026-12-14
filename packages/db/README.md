# @live-manager/db

Schéma SQL, rôles, politiques RLS et migrations PostgreSQL versionnées (`migrations/`), types générés depuis la base (`src/types.gen.ts`). Règles : `docs/04` §6 (« Rôles et isolation ») et CLAUDE.md, règle 5.
Jamais de modification manuelle de la base : toute évolution passe par une nouvelle migration. Une migration appliquée ne se modifie plus (son empreinte est vérifiée).

| Rôle | Pour | Droits |
|---|---|---|
| `lm_owner` | migrations | propriétaire de tout |
| `lm_auth` | comptes (Better Auth) | schéma `auth` seulement |
| `lm_app` | application | tables de données, soumis à la RLS |
| `lm_worker` | worker | tables de données de la boutique déclarée, file des tâches, secrets chiffrés |

Chaque requête de la couche de service passe par `withUser` (application) ou `withWorkspace` (worker) : sans acteur déclaré, rien n'est visible.

## En local

```
cp .env.example .env                     # puis remplacer les « change-moi »
docker compose --profile dev up -d       # Postgres, accès local à la base, Mailpit
set -a; . ./.env; set +a
pnpm db:migrate                          # crée les rôles, applique les migrations
pnpm test                                # les tests de base utilisent TEST_DATABASE_ADMIN_URL
pnpm db:types                            # après une nouvelle migration : régénère src/types.gen.ts
```

Sans `TEST_DATABASE_ADMIN_URL`, les tests de base sont sautés en local ; dans l'intégration continue, ils sont obligatoires (service Postgres de même version que `docker-compose.yml`).

## Tests de sécurité (obligatoires)

- `test/isolation.test.ts` : toute table de données a sa colonne de boutique, la RLS et des politiques ; un compte et le worker ne lisent, ne créent, ne modifient, ne suppriment ni ne déplacent rien dans une autre boutique, table par table ; personne ne s'ajoute comme membre ni ne change son rôle ; sans acteur déclaré, une requête ne lit et n'écrit rien.
- `test/roles.test.ts` : aucun rôle n'a de privilège d'administration ni ne contourne la RLS ; seul `lm_owner` possède des objets.
- `test/jobs.test.ts` : une tâche interrompue reprend après son bail et n'est terminée qu'une fois.
