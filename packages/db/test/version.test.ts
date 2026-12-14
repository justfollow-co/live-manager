/** Même version de Postgres en local, dans l'intégration continue et en production (un seul docker-compose.yml). */
import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';

const root = new URL('../../../', import.meta.url);
const imageOf = async (file: string): Promise<string[]> =>
  [...(await readFile(new URL(file, root), 'utf8')).matchAll(/image:\s*(postgres:\S+)/g)].map((m) =>
    String(m[1]),
  );

it("l'image Postgres est la même dans docker-compose.yml et dans l'intégration continue", async () => {
  const compose = await imageOf('docker-compose.yml');
  const ci = await imageOf('.github/workflows/ci.yml');
  expect(compose).toHaveLength(1);
  expect(ci).toEqual(compose);
  expect(compose[0]).toMatch(/^postgres:\d+\.\d+-/); // version mineure épinglée, pas « latest »
});
