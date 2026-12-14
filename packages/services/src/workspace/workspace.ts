/**
 * Boutique : création et démarrage en trois questions (docs/01 §7.1), réglages minimaux, canaux.
 * Les canaux viennent du registre des adaptateurs du moteur ; aucun nom de canal ici (CLAUDE.md, règle 9).
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import { z } from 'zod';
import {
  channelAdapters,
  adapterFor,
  type ChannelHue,
  type ConnectTutorial,
} from '@live-manager/core';
import { withUser } from '@live-manager/db';
import type { SessionUser } from '../auth/account';
import type { Deps } from '../context';
import { ServiceError } from '../errors';
import { asUser, inWorkspace, type Tx } from './actor';

const pgCode = (error: unknown) =>
  typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : null;

const name = z.string().trim().min(1).max(80);

export function parseInput<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new ServiceError('invalid_input');
  return parsed.data;
}

// --- Création (première question : le nom) ---------------------------------------------------------------------

export const CreateWorkspaceInput = z
  .object({ name, timezone: z.string().min(1).max(64) })
  .strict();

/**
 * Crée la boutique, son premier membre et son secret de pseudonymisation (32 octets aléatoires, chiffré avec
 * l'identifiant de la boutique en données associées) en une seule opération de la base.
 */
export async function createWorkspace(
  deps: Deps,
  actor: SessionUser,
  input: unknown,
): Promise<{ id: string }> {
  const { name: workspaceName, timezone } = parseInput(CreateWorkspaceInput, input);
  const id = randomUUID();
  const sealed = deps.box.seal(randomBytes(32), 'workspace_secret', id);
  return asUser(deps, actor, async (tx, existing) => {
    if (existing) throw new ServiceError('workspace_exists');
    try {
      await sql`select lm.create_workspace(${id}::uuid, ${workspaceName}, ${timezone}, ${sealed.ciphertext}, ${sealed.keyId})`.execute(
        tx,
      );
    } catch (error) {
      const code = pgCode(error);
      if (code === '23505') throw new ServiceError('workspace_exists');
      if (code === '22023' || code === '23514') throw new ServiceError('invalid_input');
      throw error;
    }
    return { id };
  });
}

// --- Lecture et réglages ---------------------------------------------------------------------------------------

export type WorkspaceView = {
  id: string;
  name: string;
  timezone: string;
  currency: string;
  vatRegistered: boolean | null;
  /** taux de TVA en points de base : 2000 = 20 % */
  vatRateBp: number;
  purchasePricesIncludeVat: boolean | null;
  onboardingStep: 'channels' | 'vat' | 'done';
  createdAt: string;
};

async function readWorkspace(tx: Tx, id: string): Promise<WorkspaceView> {
  const w = await tx
    .selectFrom('workspaces')
    .select([
      'id',
      'name',
      'timezone',
      'currency',
      'vat_registered',
      'vat_rate_bp',
      'purchase_prices_include_vat',
      'onboarding_step',
      'created_at',
    ])
    .where('id', '=', id)
    .executeTakeFirstOrThrow();
  return {
    id: w.id,
    name: w.name,
    timezone: w.timezone,
    currency: w.currency,
    vatRegistered: w.vat_registered,
    vatRateBp: w.vat_rate_bp,
    purchasePricesIncludeVat: w.purchase_prices_include_vat,
    onboardingStep: w.onboarding_step as WorkspaceView['onboardingStep'],
    createdAt: w.created_at.toISOString(),
  };
}

export async function getWorkspace(deps: Deps, actor: SessionUser): Promise<WorkspaceView> {
  return inWorkspace(deps, actor, (tx, w) => readWorkspace(tx, w.id));
}

/** Réglages modifiables (écran Réglages minimal) : nom, TVA, prix d'achat HT ou TTC. */
export const UpdateWorkspaceInput = z
  .object({
    name: name.optional(),
    vatRegistered: z.boolean().optional(),
    vatRateBp: z.number().int().min(0).max(10000).optional(),
    purchasePricesIncludeVat: z.boolean().optional(),
  })
  .strict();

export async function updateWorkspace(
  deps: Deps,
  actor: SessionUser,
  input: unknown,
): Promise<WorkspaceView> {
  const patch = parseInput(UpdateWorkspaceInput, input);
  return inWorkspace(deps, actor, async (tx, w) => {
    const values = {
      ...(patch.name !== undefined && { name: patch.name }),
      ...(patch.vatRegistered !== undefined && { vat_registered: patch.vatRegistered }),
      ...(patch.vatRateBp !== undefined && { vat_rate_bp: patch.vatRateBp }),
      ...(patch.purchasePricesIncludeVat !== undefined && {
        purchase_prices_include_vat: patch.purchasePricesIncludeVat,
      }),
    };
    if (Object.keys(values).length > 0) {
      await tx.updateTable('workspaces').set(values).where('id', '=', w.id).execute();
    }
    return readWorkspace(tx, w.id);
  });
}

// --- Canaux ----------------------------------------------------------------------------------------------------

export type ChannelView = {
  channel: string;
  label: string;
  /** teinte du canal (jeton de docs/07), lue dans l'adaptateur */
  hue: ChannelHue;
  enabled: boolean;
  /** taux de frais saisi par la vendeuse, en points de base ; null : jamais saisi (jamais prérempli) */
  manualFeeRateBp: number | null;
  /** d'où viennent les frais de ce canal (capacité de l'adaptateur) */
  feeSource: string;
  /** le canal se connecte aussi par clé (adaptateur avec entrée par API) */
  connectable: boolean;
  /** état de la connexion par clé, s'il y en a une */
  connection: { status: string; last4: string | null } | null;
};

function knownChannel(channel: string) {
  const adapter = adapterFor(channel);
  if (!adapter) throw new ServiceError('unknown_channel');
  return adapter;
}

async function readChannels(tx: Tx, workspaceId: string): Promise<ChannelView[]> {
  const rows = await tx
    .selectFrom('sales_channels')
    .select(['channel', 'enabled', 'manual_fee_rate_bp'])
    .where('workspace_id', '=', workspaceId)
    .execute();
  const connections = await tx
    .selectFrom('channel_connections')
    .select(['channel', 'status', 'token_last4'])
    .where('workspace_id', '=', workspaceId)
    .execute();
  return channelAdapters.map((adapter) => {
    const row = rows.find((r) => r.channel === adapter.id);
    const connection = connections.find((c) => c.channel === adapter.id);
    return {
      channel: adapter.id,
      label: adapter.label,
      hue: adapter.hue,
      enabled: row?.enabled ?? false,
      manualFeeRateBp: row?.manual_fee_rate_bp ?? null,
      feeSource: adapter.capabilities.fees,
      connectable: adapter.api !== undefined,
      connection: connection ? { status: connection.status, last4: connection.token_last4 } : null,
    };
  });
}

export async function listChannels(deps: Deps, actor: SessionUser): Promise<ChannelView[]> {
  return inWorkspace(deps, actor, (tx, w) => readChannels(tx, w.id));
}

export const PutChannelInput = z
  .object({
    enabled: z.boolean(),
    manualFeeRateBp: z.number().int().min(0).max(10000).nullable().optional(),
  })
  .strict();

export async function putChannel(
  deps: Deps,
  actor: SessionUser,
  channel: string,
  input: unknown,
): Promise<ChannelView> {
  knownChannel(channel);
  const { enabled, manualFeeRateBp } = parseInput(PutChannelInput, input);
  return inWorkspace(deps, actor, async (tx, w) => {
    await tx
      .insertInto('sales_channels')
      .values({
        workspace_id: w.id,
        channel,
        enabled,
        manual_fee_rate_bp: manualFeeRateBp ?? null,
      })
      .onConflict((oc) =>
        oc.columns(['workspace_id', 'channel']).doUpdateSet({
          enabled,
          ...(manualFeeRateBp !== undefined && { manual_fee_rate_bp: manualFeeRateBp }),
        }),
      )
      .execute();
    const view = (await readChannels(tx, w.id)).find((c) => c.channel === channel);
    if (!view) throw new ServiceError('unknown_channel');
    return view;
  });
}

/** Tutoriel de connexion par clé d'un canal (docs/06 §5), ou null s'il ne se connecte pas par clé. */
export function channelTutorial(channel: string): ConnectTutorial | null {
  return knownChannel(channel).connectTutorial ?? null;
}

// --- Démarrage : deuxième et troisième questions ---------------------------------------------------------------

export const OnboardingChannelsInput = z
  .object({ channels: z.array(z.string()).min(1).max(channelAdapters.length) })
  .strict();

/** « Tes canaux » : coche les canaux choisis, décoche les autres, passe à la TVA. */
export async function answerChannels(
  deps: Deps,
  actor: SessionUser,
  input: unknown,
): Promise<WorkspaceView> {
  const { channels } = parseInput(OnboardingChannelsInput, input);
  const chosen = new Set(channels.map((c) => knownChannel(c).id));
  return inWorkspace(deps, actor, async (tx, w) => {
    for (const adapter of channelAdapters) {
      const enabled = chosen.has(adapter.id);
      await tx
        .insertInto('sales_channels')
        .values({ workspace_id: w.id, channel: adapter.id, enabled })
        .onConflict((oc) => oc.columns(['workspace_id', 'channel']).doUpdateSet({ enabled }))
        .execute();
    }
    if (w.onboardingStep === 'channels') {
      await tx
        .updateTable('workspaces')
        .set({ onboarding_step: 'vat' })
        .where('id', '=', w.id)
        .execute();
    }
    return readWorkspace(tx, w.id);
  });
}

export const OnboardingVatInput = z
  .object({ vatRegistered: z.boolean(), purchasePricesIncludeVat: z.boolean() })
  .strict();

/** « La TVA » : les deux réponses, puis le démarrage est fini. */
export async function answerVat(
  deps: Deps,
  actor: SessionUser,
  input: unknown,
): Promise<WorkspaceView> {
  const answers = parseInput(OnboardingVatInput, input);
  return inWorkspace(deps, actor, async (tx, w) => {
    if (w.onboardingStep === 'channels') throw new ServiceError('onboarding_order');
    await tx
      .updateTable('workspaces')
      .set({
        vat_registered: answers.vatRegistered,
        purchase_prices_include_vat: answers.purchasePricesIncludeVat,
        onboarding_step: 'done',
      })
      .where('id', '=', w.id)
      .execute();
    return readWorkspace(tx, w.id);
  });
}

/** Pour les tests et le worker : la boutique d'un utilisateur sans passer par l'écran de choix. */
export async function workspaceIdOf(deps: Deps, userId: string): Promise<string | null> {
  return withUser(deps.db, userId, async (tx) => {
    const row = await tx.selectFrom('workspaces').select('id').limit(1).executeTakeFirst();
    return row?.id ?? null;
  });
}
