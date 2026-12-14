/**
 * Journal sûr, pour l'application, le worker et les scripts (CLAUDE.md, règles 4 et 13).
 *
 * Une erreur n'est jamais journalisée telle quelle : l'objet d'erreur du pilote Postgres transporte la connexion
 * entière, mot de passe compris. On n'écrit que son code et son message, nettoyés :
 * - adresses de connexion (`postgres://…`, toute URL avec identifiants) ;
 * - valeurs des variables d'environnement secrètes (…_URL de base, …PASSWORD, …SECRET, …KEY, …TOKEN) ;
 * - clés Whatnot (`wn_pat_tk_…`, `wn_access_tk_…`) ;
 * - adresses e-mail.
 */

const MASK = '[masqué]';
const SECRET_ENV = /(^DATABASE_.*URL$|PASSWORD|SECRET|_KEY$|_KEYS$|TOKEN)/;

function secretValues(env: NodeJS.ProcessEnv): string[] {
  const values: string[] = [];
  for (const [name, value] of Object.entries(env)) {
    if (!value || value.length < 6 || !SECRET_ENV.test(name)) continue;
    values.push(value);
    // Le mot de passe seul, tel qu'il figure dans une adresse de connexion.
    try {
      const password = decodeURIComponent(new URL(value).password);
      if (password.length >= 4) values.push(password);
    } catch {
      // pas une URL
    }
  }
  return values.sort((a, b) => b.length - a.length);
}

/** Retire de `text` tout ce qui pourrait être un secret ou une donnée personnelle. */
export function redact(text: string, env: NodeJS.ProcessEnv = process.env): string {
  let out = text;
  for (const value of secretValues(env)) out = out.split(value).join(MASK);
  return out
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s'"]*@[^\s'"]*/gi, MASK) // URL avec identifiants
    .replace(/\bpostgres(?:ql)?:\/\/[^\s'"]*/gi, MASK) // toute adresse de base, même sans identifiants
    .replace(/\bwn_(?:pat|access)_tk_[A-Za-z0-9_-]*/g, MASK)
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, MASK);
}

export type SafeError = { code: string | null; message: string };

/** Code et message d'une erreur, nettoyés. Jamais l'objet, jamais ses propriétés (client, config…). */
export function describeError(error: unknown, env: NodeJS.ProcessEnv = process.env): SafeError {
  if (
    error instanceof Error ||
    (typeof error === 'object' && error !== null && 'message' in error)
  ) {
    const e = error as { code?: unknown; message?: unknown };
    return {
      code: typeof e.code === 'string' ? redact(e.code, env) : null,
      message: redact(String(e.message), env),
    };
  }
  return { code: null, message: redact(String(error), env) };
}

export type LogSink = (line: string) => void;

/** Une ligne JSON par événement : niveau, contexte, et seulement des chaînes nettoyées. */
export function createLogger(sink: LogSink = (line) => process.stderr.write(`${line}\n`)) {
  const write = (
    level: 'info' | 'warn' | 'error',
    context: string,
    fields: Record<string, string | number | boolean>,
  ) =>
    sink(
      JSON.stringify({
        at: new Date().toISOString(),
        level,
        context: redact(context),
        ...Object.fromEntries(
          Object.entries(fields).map(([k, v]) => [k, typeof v === 'string' ? redact(v) : v]),
        ),
      }),
    );
  return {
    info: (context: string, fields: Record<string, string | number | boolean> = {}) =>
      write('info', context, fields),
    warn: (context: string, fields: Record<string, string | number | boolean> = {}) =>
      write('warn', context, fields),
    error: (context: string, error: unknown) => {
      const { code, message } = describeError(error);
      write('error', context, code ? { code, message } : { message });
    },
  };
}

export type Logger = ReturnType<typeof createLogger>;
