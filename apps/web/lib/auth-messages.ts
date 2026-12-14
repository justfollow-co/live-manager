import { fr } from '@/messages/fr';
import type { Reply } from './http';

/**
 * Message affiché après un refus des routes de comptes. La connexion n'a qu'un message d'échec, le même qu'une
 * adresse ait un compte ou non, y compris juste après une inscription sur une adresse déjà prise (décision A,
 * condition 1) : jamais « ce compte existe déjà ».
 */
export function signInError(reply: Reply): string {
  if (reply.status === 0) return fr.errors.network;
  if (reply.status === 429) return fr.errors.tooMany;
  return fr.errors.wrongCredentials;
}

/** Refus de l'inscription : seules les erreurs de saisie sont nommées (la réponse ne dit rien d'un compte). */
export function signUpError(reply: Reply): string {
  if (reply.status === 0) return fr.errors.network;
  if (reply.status === 429) return fr.errors.tooMany;
  if (reply.code === 'PASSWORD_TOO_SHORT') return fr.errors.passwordTooShort;
  if (reply.code === 'PASSWORD_TOO_LONG') return fr.errors.passwordTooLong;
  if (reply.code === 'INVALID_EMAIL') return fr.errors.invalidEmail;
  return fr.errors.generic;
}

/** Refus d'un nouveau mot de passe (par code ou par lien). */
export function resetError(reply: Reply, via: 'code' | 'link'): string {
  if (reply.status === 0) return fr.errors.network;
  if (reply.status === 429) return fr.errors.tooMany;
  if (reply.code === 'PASSWORD_TOO_SHORT') return fr.errors.passwordTooShort;
  if (reply.code === 'PASSWORD_TOO_LONG') return fr.errors.passwordTooLong;
  if (reply.code === 'INVALID_PASSWORD_LENGTH') return fr.errors.passwordTooShort;
  return via === 'link' ? fr.errors.linkInvalid : fr.errors.wrongCode;
}

export function plainError(reply: Reply): string {
  if (reply.status === 0) return fr.errors.network;
  if (reply.status === 429) return fr.errors.tooMany;
  return fr.errors.generic;
}
