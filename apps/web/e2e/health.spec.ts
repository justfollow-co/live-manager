/**
 * Route de santé : publique, sans détail interne. 200 « ok » quand la base, les migrations et le worker vont bien,
 * 503 « unavailable » sinon (le worker n'est pas toujours lancé pendant ces parcours ; le contrôle complet, tout
 * démarré, est fait par le test de docker-compose).
 */
import { expect, test } from '@playwright/test';

test('GET /api/health : un seul champ, cohérent avec le code de réponse, jamais en cache', async ({
  request,
}) => {
  const response = await request.get('/api/health');
  const body: unknown = await response.json();
  // En intégration continue, le worker tourne : tout doit aller bien.
  if (process.env.E2E_EXPECT_HEALTHY === '1') expect(response.status()).toBe(200);
  expect([200, 503]).toContain(response.status());
  expect(body).toEqual({ status: response.status() === 200 ? 'ok' : 'unavailable' });
  expect(response.headers()['cache-control']).toContain('no-store');
});
