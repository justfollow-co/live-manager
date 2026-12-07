import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { generateZod, tsName, WHATNOT_SCHEMA_ROOTS } from '../whatnot/zod-gen';
import type { OpenApiDocument } from '../whatnot/zod-gen';

const ROOT = resolve(import.meta.dirname, '../..');
const doc = JSON.parse(
  readFileSync(resolve(ROOT, 'reference/whatnot-openapi.json'), 'utf8'),
) as OpenApiDocument;

describe('schémas Whatnot générés depuis l’OpenAPI', () => {
  it('le fichier du moteur est à jour (sinon : pnpm whatnot:types)', () => {
    const onDisk = readFileSync(
      resolve(ROOT, 'packages/core/src/channels/whatnot/api-schemas.gen.ts'),
      'utf8',
    );
    expect(onDisk).toBe(generateZod(doc, WHATNOT_SCHEMA_ROOTS));
  });

  it('nullable, facultatif, énumération, constante, union, tableau, dictionnaire', () => {
    const mini: OpenApiDocument = {
      info: { version: 't' },
      components: {
        schemas: {
          A: {
            type: 'object',
            required: ['n', 'e', 'c', 'u', 'l'],
            properties: {
              n: { anyOf: [{ type: 'integer' }, { type: 'null' }] },
              o: { type: 'boolean' },
              e: { type: 'string', enum: ['x', 'y'] },
              c: { const: 'k' },
              u: { oneOf: [{ $ref: '#/components/schemas/B' }, { type: 'number' }] },
              l: { type: 'array', items: { type: 'string' } },
            },
          },
          B: { type: 'object', additionalProperties: { type: 'number' } },
        },
      },
    };
    const out = generateZod(mini, ['A']);
    expect(out).toContain('export const BSchema = z.record(z.string(), z.number());');
    expect(out).toContain('n: z.number().int().nullable(),');
    expect(out).toContain('o: z.boolean().optional(),');
    expect(out).toContain('e: z.enum(["x", "y"]),');
    expect(out).toContain('c: z.literal("k"),');
    expect(out).toContain('u: z.union([BSchema, z.number()]),');
    expect(out).toContain('l: z.array(z.string()),');
    expect(out.indexOf('BSchema =')).toBeLessThan(out.indexOf('ASchema ='));
  });

  it('refuse une référence externe, un schéma absent ou récursif', () => {
    const bad = (schemas: OpenApiDocument['components']['schemas']) =>
      generateZod({ components: { schemas } }, ['A']);
    expect(() => bad({ A: { $ref: 'other.json#/A' } })).toThrow(/Référence/);
    expect(() => bad({})).toThrow(/absent/);
    expect(() =>
      bad({ A: { type: 'object', properties: { a: { $ref: '#/components/schemas/A' } } } }),
    ).toThrow(/récursif/);
    expect(() => bad({ A: { type: 'mystery' } })).toThrow(/non pris en charge/);
  });

  it('noms TypeScript', () => {
    expect(tsName('PageResponse_Order_')).toBe('PageResponseOrder');
  });
});
