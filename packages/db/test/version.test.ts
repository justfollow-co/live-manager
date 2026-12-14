/** Mêmes versions en local, dans l'intégration continue et en production (un seul docker-compose.yml). */
import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';

const root = new URL('../../../', import.meta.url);
const fromImages = async (file: string, name: string): Promise<string[]> =>
  [
    ...(await readFile(new URL(file, root), 'utf8')).matchAll(
      new RegExp(`^FROM\\s+(${name.replace('/', '\\/')}:\\S+)`, 'gm'),
    ),
  ].map((m) => String(m[1]));
const imagesOf = async (file: string, name: string): Promise<string[]> =>
  [
    ...(await readFile(new URL(file, root), 'utf8')).matchAll(
      new RegExp(`image:\\s*(${name.replace('/', '\\/')}:\\S+)`, 'g'),
    ),
  ].map((m) => String(m[1]));

it("l'image Postgres est la même dans docker-compose.yml et dans chaque job de l'intégration continue", async () => {
  const compose = await imagesOf('docker-compose.yml', 'postgres');
  const ci = await imagesOf('.github/workflows/ci.yml', 'postgres');
  expect(compose.length).toBeGreaterThan(0); // la base, et la base neuve du test de restauration
  expect(new Set(compose).size).toBe(1);
  expect(ci.length).toBeGreaterThan(0);
  expect(new Set(ci)).toEqual(new Set(compose));
  expect(compose[0]).toMatch(/^postgres:\d+\.\d+-/); // version mineure épinglée, pas « latest »
  // pg_dump de l'image de sauvegarde : même version que la base.
  expect(await fromImages('ops/backup/Dockerfile', 'postgres')).toEqual([compose[0]]);
});

it("l'image Mailpit des parcours de bout en bout est celle de docker-compose.yml", async () => {
  const compose = await imagesOf('docker-compose.yml', 'axllent/mailpit');
  const ci = await imagesOf('.github/workflows/ci.yml', 'axllent/mailpit');
  expect(compose).toHaveLength(1);
  expect(new Set(ci)).toEqual(new Set(compose));
});

it('les images de production sont épinglées, et Node est celui de .nvmrc', async () => {
  const node = await fromImages('Dockerfile', 'node');
  expect(node.length).toBeGreaterThanOrEqual(3);
  expect(new Set(node).size).toBe(1);
  const major = (await readFile(new URL('.nvmrc', root), 'utf8')).trim();
  expect(node[0]).toMatch(new RegExp(`^node:${major}\\.\\d+\\.\\d+-alpine\\d`));
  const caddy = await imagesOf('docker-compose.yml', 'caddy');
  expect(caddy).toHaveLength(1);
  expect(caddy[0]).toMatch(/^caddy:\d+\.\d+\.\d+-alpine$/);
  expect(await fromImages('ops/backup/Dockerfile', 'restic/restic')).toEqual([
    expect.stringMatching(/^restic\/restic:\d+\.\d+\.\d+$/),
  ]);
});
