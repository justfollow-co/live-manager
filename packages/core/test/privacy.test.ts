import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import Papa from 'papaparse';
import { describe, expect, it } from 'vitest';
import { FIXTURES, importFixture, settings } from './helpers';

/** Colonnes de l'export des commandes qui ne doivent jamais sortir du lecteur (CLAUDE.md, règle 4). */
const FORBIDDEN = [
  'Buyer Username',
  'Recipient',
  'Phone #',
  'Email',
  'Department',
  'District',
  'City',
  'Post Town',
  'Zipcode',
  'Street Name',
  'House Name or Number',
  'Buyer Message',
  'Seller Note',
  'Tracking ID',
];

/**
 * Une valeur personnelle se retrouve-t-elle dans la sortie ?
 * Un nombre court (code postal, 6 chiffres ou moins) peut se trouver par hasard dans un identifiant :
 * égalité exacte. Tout le reste, dont les longs numéros (téléphone, suivi), se cherche en sous-chaîne.
 */
function leaks(value: string, strings: string[]): boolean {
  return /^\d{1,6}$/.test(value) ? strings.includes(value) : strings.some((s) => s.includes(value));
}

describe('données personnelles', () => {
  it('règle de recherche : code postal exact, numéro long même glissé dans un texte', () => {
    expect(leaks('06000', ['578060007356304478'])).toBe(false);
    expect(leaks('06000', ['06000'])).toBe(true);
    expect(leaks('0612345678', ['appelle-moi au 0612345678'])).toBe(true);
    expect(leaks('33612345678', ['578033612345678'])).toBe(true);
  });

  it.each(settings._fixture_files.orders)(
    '%s : aucune valeur personnelle dans la sortie',
    async (file) => {
      const text = readFileSync(join(FIXTURES, file), 'utf8').replace(/^\uFEFF/, '');
      const rows = Papa.parse<Record<string, string>>(text, {
        header: true,
        skipEmptyLines: true,
      }).data;
      // Toutes les valeurs texte de la sortie (les montants en centimes peuvent contenir les mêmes chiffres).
      const strings: string[] = [];
      const walk = (o: unknown): void => {
        if (typeof o === 'string') strings.push(o);
        else if (o && typeof o === 'object') Object.values(o).forEach(walk);
      };
      walk(JSON.parse(JSON.stringify(await importFixture(file))));
      const values = new Set<string>();
      for (const r of rows) {
        for (const column of FORBIDDEN) {
          const v = (r[column] ?? '').replace(/\t/g, '').trim();
          // Les valeurs très courtes (département réduit à deux chiffres) se retrouveraient par hasard ailleurs.
          if (v.length >= 5) values.add(v);
        }
      }
      expect(values.size).toBeGreaterThan(0);
      for (const v of values) expect(leaks(v, strings), v).toBe(false);
    },
  );

  it('le pseudo de l’acheteuse est remplacé par l’empreinte du contexte', async () => {
    const imp = await importFixture(settings._fixture_files.orders[1] ?? '');
    const keys = imp.orderLines.map((l) => l.buyerKey);
    expect(keys.every((k) => k === null || k.startsWith('b_'))).toBe(true);
  });
});
