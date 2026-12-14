/**
 * Amorçage des rôles Postgres (docs/04 §6, « Rôles et isolation »). Seule étape qui demande un compte
 * administrateur ; tout le reste (migrations) passe par lm_owner.
 */
import type { ClientBase } from 'pg';
import { required } from './required';

export const ROLES = {
  /** propriétaire des schémas et des tables ; utilisé par les migrations seulement */
  owner: 'lm_owner',
  /** Better Auth : schéma auth uniquement */
  auth: 'lm_auth',
  /** application : tables de données, soumis à la RLS */
  app: 'lm_app',
  /** worker : tables de données, soumis à la RLS, plus la file des tâches et la lecture des secrets chiffrés */
  worker: 'lm_worker',
} as const;

export type RoleKey = keyof typeof ROLES;
export type RolePasswords = Partial<Record<RoleKey, string>>;

/**
 * Crée les quatre rôles s'ils manquent, et dans tous les cas leur retire tout privilège d'administration.
 * Un rôle sans mot de passe fourni ne peut pas se connecter (utile en test, où l'on passe par SET ROLE).
 * `alterExisting: false` ne fait que créer les rôles absents.
 */
export async function ensureRoles(
  admin: ClientBase,
  passwords: RolePasswords = {},
  options: { alterExisting?: boolean } = {},
): Promise<void> {
  const alterExisting = options.alterExisting ?? true;
  for (const key of Object.keys(ROLES) as RoleKey[]) {
    const role = ROLES[key];
    const password = passwords[key];
    const exists = await admin.query('select 1 from pg_roles where rolname = $1', [role]);
    // En test, on ne touche pas aux rôles d'une base de développement qui partage le même serveur.
    if (exists.rowCount && !alterExisting) continue;
    const verb = exists.rowCount ? 'alter' : 'create';
    // Le mot de passe ne peut pas être un paramètre de CREATE ROLE : format(%L) le cite côté serveur.
    const { rows } = await admin.query<{ statement: string }>(
      `select format(
         '%s role %I with %s nosuperuser nocreatedb nocreaterole noreplication nobypassrls noinherit %s',
         $1::text, $2::text,
         case when $3::text is null then 'nologin' else 'login' end,
         case when $3::text is null then 'password null' else format('password %L', $3::text) end
       ) as statement`,
      [verb, role, password ?? null],
    );
    await admin.query(required(rows[0]).statement);
  }
  if (!alterExisting) return;
  // Better Auth ne qualifie pas ses tables : son rôle les trouve dans le schéma auth.
  await admin.query(`alter role ${ROLES.auth} set search_path = auth`);
}

/** Donne la base à lm_owner et ne laisse s'y connecter que les quatre rôles. */
export async function prepareDatabase(admin: ClientBase, database: string): Promise<void> {
  const { rows } = await admin.query<{ q: string }>('select quote_ident($1) as q', [database]);
  const quoted = required(rows[0], 'nom de base').q;
  await admin.query(`alter database ${quoted} owner to ${ROLES.owner}`);
  await admin.query(`revoke all on database ${quoted} from public`);
  await admin.query(
    `grant connect on database ${quoted} to ${ROLES.owner}, ${ROLES.auth}, ${ROLES.app}, ${ROLES.worker}`,
  );
}
