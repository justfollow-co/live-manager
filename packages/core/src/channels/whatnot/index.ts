import type { FileProbe } from '../../files/read';
import type { ChannelAdapter, FileKind } from '../types';
import { mapResponses } from './api-map';
import { nextCursor, plan } from './api-plan';
import {
  ALLOWED_ROUTES,
  API_KIND,
  CHANNEL_ID,
  CHANNEL_LABEL,
  REPORT_KIND,
  REPORT_SIGNATURE,
  REQUIRED_SCOPES,
} from './constants';
import { readFinancialReport } from './report';
import { CONNECT_TUTORIAL } from './tutorials';

/** Assez d'en-têtes caractéristiques pour reconnaître le rapport, même s'il en manque un (erreur nommée ensuite). */
const MIN_SIGNATURE_MATCHES = 4;

function detect(probe: FileProbe): FileKind | null {
  if (probe.format !== 'csv') return null;
  const header = new Set(probe.sheets[0]?.header ?? []);
  return REPORT_SIGNATURE.filter((h) => header.has(h)).length >= MIN_SIGNATURE_MATCHES
    ? REPORT_KIND
    : null;
}

/**
 * Adaptateur Whatnot (docs/02c) : par l'API d'abord (commandes, lignes, lives et leurs chiffres, rapport
 * financier), et le rapport financier en CSV en secours. Capacités vérifiées sur un vrai compte (docs/02c §6).
 */
export const whatnotAdapter: ChannelAdapter = {
  id: CHANNEL_ID,
  label: CHANNEL_LABEL,
  hue: 'wn',
  connectTutorial: CONNECT_TUTORIAL,
  capabilities: {
    sessions: 'provided',
    fees: 'api_report',
    hasCancellations: true,
    hasPending: true,
    ads: 'manual',
    // Déduction (docs/02c §6 point 9) : la plateforme ne collecte pas de TVA sur les articles. À confirmer.
    platformCollectsVat: false,
  },
  fileKinds: [API_KIND, REPORT_KIND],
  detect,
  parse(file, _kind, ctx) {
    const table = file.tables[0];
    if (!table) throw new Error('CSV sans tableau');
    const read = readFinancialReport(table, ctx.timeZone);
    return {
      orderLines: [],
      settlementLines: read.lines,
      statements: [],
      payouts: [],
      sessions: [],
      listings: [],
      meta: {
        generatedAt: null,
        rows: read.lines.length,
        orders: new Set(read.lines.flatMap((l) => l.orderId ?? [])).size,
        coversFrom: read.from,
        coversTo: read.to,
        isPartial: false,
        hasCancellations: false,
        warnings: read.warnings.list(),
      },
    };
  },
  api: {
    requiredScopes: REQUIRED_SCOPES,
    allowedRoutes: ALLOWED_ROUTES,
    plan,
    map: mapResponses,
    nextCursor,
  },
};
