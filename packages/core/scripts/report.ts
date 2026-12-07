/**
 * `pnpm core:report <dossier>` : résumé d'un dossier d'exports dans la console.
 * Lit tous les fichiers reconnus du dossier, et `settings.json` s'il y en a un (format de `fixtures/`).
 * Outil de développement : n'affiche aucune donnée personnelle (le moteur n'en garde pas).
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { analyze } from '../src/engine/analyze';
import { importFile } from '../src/engine/import';
import { mergeImports } from '../src/engine/merge';
import { isImportError } from '../src/errors';
import type { ChannelImport } from '../src/model/schemas';
import { catalogSchema } from '../src/model/settings';
import { formatInTimeZone } from '../src/values/dates';
import { catalogFrom, shopSettingsFrom } from './settings-file';
import type { SettingsFile } from './settings-file';

const fmt = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const eur = (cents: number | null) => (cents === null ? '—' : `${fmt.format(cents / 100)} €`);
const pct = (x: number | null) =>
  x === null ? '—' : `${(x * 100).toFixed(1).replace('.', ',')} %`;
const ADS_SOURCE = {
  entered: 'saisie',
  from_statements: 'd’après tes relevés',
  not_entered: 'sans la pub',
} as const;
const pad = (s: string, n: number) => s.padEnd(n).slice(0, n);
const lpad = (s: string, n: number) => s.padStart(n);

function buyerKey(channel: string, handle: string): string {
  let h = 0x811c9dc5;
  for (const ch of `${channel}:${handle}`) h = Math.imul(h ^ (ch.codePointAt(0) ?? 0), 0x01000193);
  return `b_${(h >>> 0).toString(16).padStart(8, '0')}`;
}

async function main(): Promise<number> {
  const arg = process.argv[2];
  if (!arg) {
    console.error('Usage : pnpm core:report <dossier>');
    return 2;
  }
  const dir = resolve(process.env.INIT_CWD ?? process.cwd(), arg);
  if (!existsSync(dir) || !statSync(dir).isDirectory()) {
    console.error(`Dossier introuvable : ${dir}`);
    return 2;
  }
  const settingsPath = join(dir, 'settings.json');
  const file = existsSync(settingsPath)
    ? (JSON.parse(readFileSync(settingsPath, 'utf8')) as SettingsFile)
    : null;
  const settings = file
    ? shopSettingsFrom(file)
    : shopSettingsFrom({
        timezone: 'Europe/Paris',
        currency: 'EUR',
        vat: { registered: false, rate: 0.2 },
        packaging_cost_per_order: 0,
        catalog: [],
      });
  const catalog = file ? catalogFrom(file) : catalogSchema.parse({ variants: [], links: [] });

  const imports: ChannelImport[] = [];
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name);
    if (!statSync(path).isFile() || name === 'settings.json') continue;
    try {
      imports.push(
        await importFile(name, new Uint8Array(readFileSync(path)), {
          timeZone: settings.timeZone,
          buyerKey,
        }),
      );
    } catch (e) {
      if (!isImportError(e)) throw e;
      if (e.code !== 'unrecognized_file') console.log(`! ${name} : ${e.message}`);
    }
  }
  const merged = mergeImports(imports);
  const a = analyze(merged, settings, catalog);
  const tz = settings.timeZone;

  console.log(
    `\nDossier : ${dir}${file ? ' (avec settings.json)' : ' (sans réglages : coûts inconnus)'}`,
  );
  console.log('\nFichiers');
  for (const m of merged.imports) {
    const range =
      m.coversFrom && m.coversTo
        ? `${formatInTimeZone(m.coversFrom, tz).slice(0, 10)} → ${formatInTimeZone(m.coversTo, tz).slice(0, 10)}`
        : '';
    console.log(
      `  ${pad(m.fileName, 44)} ${pad(m.fileKind, 22)} ${lpad(String(m.rows), 5)} lignes  ${range}${m.isPartial ? '  partiel' : ''}`,
    );
    for (const w of m.warnings) console.log(`    ⚠ ${w.message}`);
  }
  for (const d of merged.duplicates) console.log(`  ${pad(d.fileName, 44)} déjà importé`);

  const all = a.lives.all;
  console.log(
    `\nCommandes : ${a.orders.length} (${all.ordersPaid} payées, ${all.ordersCancelled} annulées) · ${a.sessions.sessions.length} sessions · ${a.lives.lives.length} journées de live`,
  );

  console.log('\nLives');
  console.log(
    `  ${pad('jour', 12)}${pad('canal', 13)}${lpad('cmd', 5)}${lpad('pièces', 8)}${lpad('CA', 13)}${lpad('€/h', 12)}${lpad('résultat', 14)}  annulations`,
  );
  a.lives.lives.forEach((l, i) => {
    const r = a.liveResults[i];
    console.log(
      `  ${pad(l.liveDay, 12)}${pad(l.channel, 13)}${lpad(String(l.kpis.ordersPaid), 5)}${lpad(String(l.kpis.pieces), 8)}${lpad(eur(l.kpis.revenueProductsCents), 13)}${lpad(eur(l.kpis.revenuePerHourCents === null ? null : Math.round(l.kpis.revenuePerHourCents)), 12)}${lpad(eur(r?.resultCents ?? null) + (r?.estimated ? '*' : ' '), 14)}  ${l.cancellationsKnown ? 'connues' : 'inconnues'}`,
    );
    for (const insight of a.insights[i] ?? []) console.log(`      · ${insight.text}`);
    for (const alert of a.alerts[i] ?? []) {
      console.log(
        alert.id === 'below_average'
          ? `      ! ${alert.ratio.toFixed(2).replace('.', ',')} × moyenne`
          : `      ! annulations ${pct(alert.rate)}`,
      );
    }
  });
  console.log(
    `  hors live : ${a.lives.offLive.ordersPaid} commandes, ${eur(a.lives.offLive.revenueProductsCents)}`,
  );

  console.log('\nArgent');
  a.finance.channels.forEach((f, i) => {
    console.log(`  ${f.channel}`);
    console.log(`    payé par les clientes   ${lpad(eur(f.customersPaidTotalCents), 14)}`);
    console.log(
      `    relevés                 ${lpad(eur(f.statementsTotalCents), 14)}   versé : ${eur(f.payoutsReceivedCents)}`,
    );
    for (const [family, cents] of Object.entries(f.families)) {
      if (cents !== 0) console.log(`      ${pad(family, 20)}  ${lpad(eur(cents), 14)}`);
    }
    console.log(
      `    commission constatée    ${lpad(pct(f.commissionRate), 14)}   taux de reversement : ${pct(f.settleRatio)}`,
    );
    console.log(
      `    à recevoir (estimé)     ${lpad(eur(f.pendingEstimateCents), 14)}   ${f.ordersPending} commandes non réglées`,
    );
    console.log(
      `    − achats ${eur(f.cogsCents)} · + revenus ${eur(f.returnedGoodsCents)} · − cadeaux ${eur(f.giftsCostCents)} · − emballages ${eur(f.packagingCents)} · − pub ${eur(f.adsCents)} (${ADS_SOURCE[f.adsSource]})`,
    );
    const why = f.netResultUnavailableReason ? `  (${f.netResultUnavailableReason})` : '';
    const sans = f.missingCostPieces ? `  ${f.missingCostPieces} sans prix` : '';
    console.log(
      `    = résultat              ${lpad(eur(f.netResultCents), 14)}${f.netResultEstimated ? '  estimé' : ''}${sans}${why}`,
    );
    for (const insight of a.channelInsights[i] ?? []) console.log(`    · ${insight.text}`);
  });

  console.log('\nArticles (10 premiers par CA)');
  for (const p of a.listings.slice(0, 10)) {
    console.log(
      `  ${pad(p.sellerSku ?? p.title, 34)}${lpad(String(p.pieces), 5)} pc ${lpad(eur(p.revenuePaidCents), 12)}  prix ${lpad(eur(p.resalePriceCents === null ? null : Math.round(p.resalePriceCents)), 10)}  marge ${lpad(eur(p.marginPerPieceCents === null ? null : Math.round(p.marginPerPieceCents)), 9)} ${lpad(pct(p.marginRate), 8)}${p.netPerPieceEstimated ? ' estimée' : ''}`,
    );
  }

  const alerts = a.stock.filter((s) => s.negative || s.low);
  console.log(`\nStock : ${a.stock.length} variantes suivies, ${alerts.length} alertes`);
  for (const s of alerts) {
    console.log(
      `  ${pad(s.sellerSku ?? s.variantId, 34)} ${lpad(String(s.theoretical), 5)}  ${s.negative ? 'négatif' : 'bas'}`,
    );
  }
  console.log('');
  return 0;
}

main().then(
  (code) => process.exit(code),
  (e: unknown) => {
    console.error(e);
    process.exit(1);
  },
);
