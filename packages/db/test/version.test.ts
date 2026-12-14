/** Mêmes versions en local, dans l'intégration continue et en production (un seul docker-compose.yml). */
import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';

const root = new URL('../../../', import.meta.url);
const imagesOf = async (file: string, name: string): Promise<string[]> =>
  [
    ...(await readFile(new URL(file, root), 'utf8')).matchAll(
      new RegExp(`image:\\s*(${name.replace('/', '\\/')}:\\S+)`, 'g'),
    ),
  ].map((m) => String(m[1]));

it("l'image Postgres est la même dans docker-compose.yml et dans chaque job de l'intégration continue", async () => {
  const compose = await imagesOf('docker-compose.yml', 'postgres');
  const ci = await imagesOf('.github/workflows/ci.yml', 'postgres');
  expect(compose).toHaveLength(1);
  expect(ci.length).toBeGreaterThan(0);
  expect(new Set(ci)).toEqual(new Set(compose));
  expect(compose[0]).toMatch(/^postgres:\d+\.\d+-/); // version mineure épinglée, pas « latest »
});

it("l'image Mailpit des parcours de bout en bout est celle de docker-compose.yml", async () => {
  const compose = await imagesOf('docker-compose.yml', 'axllent/mailpit');
  const ci = await imagesOf('.github/workflows/ci.yml', 'axllent/mailpit');
  expect(compose).toHaveLength(1);
  expect(new Set(ci)).toEqual(new Set(compose));
});
