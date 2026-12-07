import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ApiRequest, ApiResponse } from '../src/channels/types';
import { FIXTURES } from './helpers';

/** Réponses enregistrées et anonymisées de l'API Whatnot (`fixtures/whatnot/api/`, docs/02c §6). */
export const WHATNOT_API = join(FIXTURES, 'whatnot', 'api');

interface ManifestEntry {
  method: 'GET' | 'POST';
  path: string;
  query: Record<string, string>;
  body?: unknown;
  status: number;
  file: string;
}

interface Manifest {
  recorded_at: string;
  requests: ManifestEntry[];
}

export const manifest = JSON.parse(
  readFileSync(join(WHATNOT_API, 'manifest.json'), 'utf8'),
) as Manifest;

export const RECORDED_AT = new Date(manifest.recorded_at);

export function recordedJson(file: string): unknown {
  return JSON.parse(readFileSync(join(WHATNOT_API, file), 'utf8'));
}

/** Texte du rapport financier téléchargé, octets tels quels. */
export const reportCsv = readFileSync(join(WHATNOT_API, 'reports', 'financial.csv'), 'utf8');

/**
 * Toutes les réponses de l'enregistrement, dans l'ordre, et le CSV du rapport comme téléchargement : ce que
 * les services rendraient à l'adaptateur. Aucune requête réseau.
 */
export function recordedResponses(): ApiResponse[] {
  const out: ApiResponse[] = manifest.requests.map((e, i) => {
    const request: ApiRequest = {
      kind: 'api',
      id: `replay:${i}`,
      method: e.method,
      path: e.path,
      query: e.query,
      ...(e.body === undefined ? {} : { body: e.body }),
    };
    return { request, status: e.status, body: recordedJson(e.file), receivedAt: RECORDED_AT };
  });
  out.push({
    request: { kind: 'file', id: 'replay:report', url: 'https://example.invalid/report.csv' },
    status: 200,
    body: reportCsv,
    receivedAt: RECORDED_AT,
  });
  return out;
}
