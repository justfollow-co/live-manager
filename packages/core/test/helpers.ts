import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { catalogFrom, shopSettingsFrom } from '../scripts/settings-file';
import type { SettingsFile } from '../scripts/settings-file';
import { importFile } from '../src/engine/import';
import { mergeImports } from '../src/engine/merge';
import { buildOrders } from '../src/engine/orders';
import type { ParseContext } from '../src/channels/types';
import type { ChannelImport } from '../src/model/schemas';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const FIXTURES = join(ROOT, 'fixtures');

export interface FixtureSettings {
  timezone: string;
  _fixture_files: { orders: string[]; income: string[] };
  catalog: { sku_id: string }[];
}

export const settings = JSON.parse(
  readFileSync(join(FIXTURES, 'settings.json'), 'utf8'),
) as FixtureSettings;

export function expected<T>(name: string): T {
  return JSON.parse(readFileSync(join(FIXTURES, 'expected', name), 'utf8')) as T;
}

export function fixtureBytes(relativePath: string): Uint8Array {
  return new Uint8Array(readFileSync(join(FIXTURES, relativePath)));
}

/** Empreinte de test : déterministe, jamais le pseudo en clair. */
export function testBuyerKey(channel: string, handle: string): string {
  let h = 0x811c9dc5;
  for (const ch of `${channel}:${handle}`) h = Math.imul(h ^ (ch.codePointAt(0) ?? 0), 0x01000193);
  return `b_${(h >>> 0).toString(16).padStart(8, '0')}`;
}

export const ctx: ParseContext = { timeZone: settings.timezone, buyerKey: testBuyerKey };

export function importFixture(relativePath: string, name?: string): Promise<ChannelImport> {
  return importFile(
    name ?? relativePath.split('/').pop() ?? relativePath,
    fixtureBytes(relativePath),
    ctx,
  );
}

/** Les fichiers dans l'ordre de `settings.json` → `_fixture_files` (fixtures/README.md). */
export async function importAllFixtures(): Promise<ChannelImport[]> {
  const files = [...settings._fixture_files.orders, ...settings._fixture_files.income];
  return Promise.all(files.map((f) => importFixture(f)));
}

export const shopSettings = shopSettingsFrom(settings as unknown as SettingsFile);
export const catalog = catalogFrom(settings as unknown as SettingsFile);

/** Tout le jeu de test, fusionné et regroupé en commandes. */
export async function fixtureData() {
  const merged = mergeImports(await importAllFixtures());
  return { merged, orders: buildOrders(merged.orderLines) };
}
