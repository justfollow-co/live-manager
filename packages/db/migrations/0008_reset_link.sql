-- Lien « Choisis un nouveau mot de passe » (décision du 14/12/2026), à côté du code à 6 chiffres :
-- jeton de 32 octets aléatoires envoyé dans le fragment de l'adresse, stocké en empreinte HMAC (jamais en clair),
-- usage unique, valable 30 minutes. Les 3 derniers jetons non expirés d'un compte restent valables : redemander un
-- code n'annule pas le lien déjà reçu. Pas de compteur d'essais par adresse : les mauvais codes tapés par un tiers
-- ne bloquent pas le lien. Le lien ne connecte jamais : il sert seulement à choisir un nouveau mot de passe.
-- Table des comptes : pas de workspace_id ni de RLS, seul lm_auth y a accès (comme les tables de Better Auth).

create table auth.reset_link (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  "userId" uuid not null references auth."user" ("id") on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default pg_catalog.clock_timestamp()
);
create index reset_link_user_idx on auth.reset_link ("userId", created_at desc);

grant select, insert, update, delete on auth.reset_link to lm_auth;
