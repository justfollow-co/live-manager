/**
 * `pnpm whatnot:types` : régénère les schémas de l'adaptateur Whatnot depuis reference/whatnot-openapi.json.
 * Un test échoue si le fichier généré ne correspond plus au document OpenAPI.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { generateZod, WHATNOT_SCHEMA_ROOTS } from './whatnot/zod-gen';
import type { OpenApiDocument } from './whatnot/zod-gen';

export const OPENAPI_PATH = resolve(import.meta.dirname, '../reference/whatnot-openapi.json');
export const GENERATED_PATH = resolve(
  import.meta.dirname,
  '../packages/core/src/channels/whatnot/api-schemas.gen.ts',
);

const doc = JSON.parse(await readFile(OPENAPI_PATH, 'utf8')) as OpenApiDocument;
await writeFile(GENERATED_PATH, generateZod(doc, WHATNOT_SCHEMA_ROOTS), 'utf8');
console.log(`Schémas écrits dans ${GENERATED_PATH}.`);
