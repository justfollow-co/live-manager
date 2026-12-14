/**
 * Clé de plateforme (docs/02c §5, docs/04 §8) : enregistrée chiffrée, jamais relue par l'application, jamais
 * renvoyée. Réservée à une adresse confirmée (décision A du 14/12/2026 : un inconnu ne peut jamais attacher une
 * clé à l'adresse d'une autre) — vérifié ici et, en second rideau, par la base (0007).
 *
 * Étape 4 : seulement le stockage. La vérification de la clé auprès de la plateforme et la synchronisation
 * viennent à l'étape 5 ; aucune route ne l'expose encore.
 */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { adapterFor } from '@live-manager/core';
import { requireVerifiedEmail, type SessionUser } from '../auth/account';
import type { Deps } from '../context';
import { ServiceError } from '../errors';
import { inWorkspace } from './actor';
import { parseInput } from './workspace';

export const StoreChannelKeyInput = z
  .object({ secret: z.string().trim().min(8).max(4096) })
  .strict();

export async function storeChannelKey(
  deps: Deps,
  actor: SessionUser,
  channel: string,
  input: unknown,
): Promise<{ channel: string; status: string; last4: string }> {
  requireVerifiedEmail(actor);
  const adapter = adapterFor(channel);
  if (!adapter) throw new ServiceError('unknown_channel');
  if (!adapter.api) throw new ServiceError('channel_not_connectable');
  const { secret } = parseInput(StoreChannelKeyInput, input);
  const last4 = secret.slice(-4);
  return inWorkspace(deps, actor, async (tx, w) => {
    const existing = await tx
      .selectFrom('channel_connections')
      .select('id')
      .where('workspace_id', '=', w.id)
      .where('channel', '=', channel)
      .executeTakeFirst();
    // L'identifiant de la connexion est la donnée associée du chiffré : une clé ne vaut que pour sa ligne.
    const id = existing?.id ?? randomUUID();
    const sealed = deps.box.seal(secret, 'channel_connection', id);
    const values = {
      secret_ciphertext: sealed.ciphertext,
      secret_key_id: sealed.keyId,
      token_last4: last4,
      status: 'active',
      last_error_code: null,
    };
    if (existing) {
      await tx.updateTable('channel_connections').set(values).where('id', '=', id).execute();
    } else {
      await tx
        .insertInto('channel_connections')
        .values({
          id,
          workspace_id: w.id,
          channel,
          method: 'personal_token',
          created_by: actor.userId,
          ...values,
        })
        .execute();
    }
    return { channel, status: 'active', last4 };
  });
}
