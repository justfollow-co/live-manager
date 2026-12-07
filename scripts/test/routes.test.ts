import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ALLOWED_ROUTES,
  allowedRoute,
  assertAllowed,
  pathFor,
  WHATNOT_API_BASE,
} from '../whatnot/routes';
import { ALLOWED_ROUTES as CORE_ROUTES } from '../../packages/core/src/channels/whatnot/constants';
import { route as coreRoute } from '../../packages/core/src/channels/whatnot/routes';

const ROOT = resolve(import.meta.dirname, '../..');

/** Les routes de docs/02c §2, recopiées ici à la main : le test échoue si l'une des deux listes bouge seule. */
const DOCS_02C = [
  'GET /users/me',
  'GET /orders',
  'GET /orders/{order_id}/items',
  'GET /shows',
  'GET /analytics/shows/{show_id}',
  'POST /reports',
  'GET /reports/{report_id}',
  'GET /products',
  'GET /products/{product_id}/variants',
];

interface OpenApi {
  paths: Record<string, Record<string, unknown>>;
}
const openapi = JSON.parse(
  readFileSync(join(ROOT, 'reference/whatnot-openapi.json'), 'utf8'),
) as OpenApi;
const METHODS = ['get', 'post', 'put', 'patch', 'delete'];

describe('routes Whatnot autorisées (docs/02c §2, CLAUDE.md règle 13)', () => {
  it('la liste du code est celle de docs/02c §2', () => {
    expect(ALLOWED_ROUTES.map((r) => `${r.method} ${r.template}`).sort()).toEqual(
      [...DOCS_02C].sort(),
    );
  });

  it('chaque opération de l’OpenAPI : autorisée si et seulement si elle est dans la liste', () => {
    const operations = Object.entries(openapi.paths).flatMap(([template, ops]) =>
      METHODS.filter((m) => m in ops).map((m) => ({ method: m.toUpperCase(), template })),
    );
    expect(operations.length).toBeGreaterThan(DOCS_02C.length);
    for (const { method, template } of operations) {
      const path = template.replace(/\{\w+\}/g, 'abc123');
      const expected = DOCS_02C.includes(`${method} ${template}`);
      expect(allowedRoute(method, path) !== null, `${method} ${template}`).toBe(expected);
    }
  });

  it('l’adaptateur du moteur déclare la même liste et la fait respecter', () => {
    expect(CORE_ROUTES.map((r) => `${r.method} ${r.template}`).sort()).toEqual(
      [...DOCS_02C].sort(),
    );
    const operations = Object.entries(openapi.paths).flatMap(([template, ops]) =>
      METHODS.filter((m) => m in ops).map((m) => ({ method: m.toUpperCase(), template })),
    );
    for (const { method, template } of operations) {
      const path = template.replace(/\{\w+\}/g, 'abc123');
      const expected = DOCS_02C.includes(`${method} ${template}`);
      const accepted = (method === 'GET' || method === 'POST') && coreRoute(method, path) !== null;
      expect(accepted, `${method} ${template}`).toBe(expected);
    }
  });

  it('la seule écriture est la demande de rapport', () => {
    expect(ALLOWED_ROUTES.filter((r) => r.method !== 'GET')).toEqual([
      { method: 'POST', template: '/reports' },
    ]);
    for (const path of ['/orders/x/cancel', '/users/disconnect', '/products', '/shipments']) {
      expect(() => assertAllowed('POST', path)).toThrow(/interdite/);
    }
    expect(() => assertAllowed('GET', '/reports')).toThrow(/interdite/); // liste des rapports : pas dans §2
    expect(() => assertAllowed('GET', '/shipments')).toThrow(/interdite/);
  });

  it('pas de détour par un paramètre de chemin', () => {
    for (const path of [
      '/orders/../users/disconnect',
      '/orders/./items',
      '/orders/a/b/items',
      '/users/me?x=1',
      '/users/me#x',
      'users/me',
      '/orders//items',
    ]) {
      expect(allowedRoute('GET', path), path).toBeNull();
    }
    expect(pathFor('/orders/{order_id}/items', { order_id: '../users' })).toBe(
      '/orders/..%2Fusers/items',
    );
    // encodé, « ../x » reste un seul segment : l'URL ne remonte pas
    const encoded = pathFor('/orders/{order_id}/items', { order_id: '../x' });
    expect(allowedRoute('GET', encoded)?.template).toBe('/orders/{order_id}/items');
    expect(new URL(WHATNOT_API_BASE + encoded).pathname).toBe(
      '/seller-api/rest/v2/orders/..%2Fx/items',
    );
    expect(() => pathFor('/orders/{order_id}/items')).toThrow(/manquant/);
  });

  it('une seule porte vers le réseau, et l’adresse de l’API à un seul endroit', () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        if (
          ['node_modules', '.next', 'coverage', 'dist', 'test', 'fixtures', 'reference'].includes(
            name,
          )
        )
          continue;
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.(ts|tsx|js|mjs)$/.test(name)) files.push(path);
      }
    };
    for (const dir of ['scripts', 'packages', 'apps']) walk(join(ROOT, dir));
    const rel = (f: string) => relative(ROOT, f);
    const fetching = files.filter((f) => /\bfetch\s*\(/.test(readFileSync(f, 'utf8'))).map(rel);
    expect(fetching.filter((f) => f.startsWith('scripts/'))).toEqual(['scripts/whatnot/client.ts']);
    const api = files.filter((f) => readFileSync(f, 'utf8').includes('api.whatnot.com')).map(rel);
    expect(api.filter((f) => !f.startsWith('apps/'))).toEqual(['scripts/whatnot/routes.ts']);
  });
});
