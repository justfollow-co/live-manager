/**
 * Génère les schémas Zod de l'adaptateur Whatnot depuis le document OpenAPI (`reference/whatnot-openapi.json`,
 * qui fait foi). Seuls les objets lus par l'adaptateur sont générés, avec leurs dépendances. Le résultat est
 * à la fois le type TypeScript et la validation des réponses (frontière réseau → moteur).
 *
 * Choix de lecture : champ absent de `required` → `.optional()` ; `anyOf [X, null]` → `X.nullable()` ;
 * énumérations strictes (un statut inconnu arrête la lecture plutôt que de produire un chiffre faux) ;
 * propriétés inconnues ignorées (Zod les retire) ; motifs (`pattern`) non imposés : une date reste une chaîne.
 */

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type JsonObject = { [key: string]: Json };

export interface OpenApiDocument {
  info?: { version?: string };
  components: { schemas: Record<string, JsonObject> };
}

function isObject(x: Json | undefined): x is JsonObject {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

function refName(ref: string): string {
  const prefix = '#/components/schemas/';
  if (!ref.startsWith(prefix)) throw new Error(`Référence non prise en charge : ${ref}`);
  return ref.slice(prefix.length);
}

/** Nom TypeScript d'un schéma : `PageResponse_Order_` → `PageResponseOrder`. */
export function tsName(name: string): string {
  return name
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((p) => p[0]?.toUpperCase() + p.slice(1))
    .join('');
}

/** Schémas atteints depuis les racines, chaque dépendance avant ceux qui l'utilisent. */
export function dependencyOrder(doc: OpenApiDocument, roots: readonly string[]): string[] {
  const out: string[] = [];
  const visiting = new Set<string>();
  const visit = (name: string): void => {
    if (out.includes(name)) return;
    if (visiting.has(name)) throw new Error(`Schéma récursif non pris en charge : ${name}`);
    const schema = doc.components.schemas[name];
    if (!schema) throw new Error(`Schéma absent de l'OpenAPI : ${name}`);
    visiting.add(name);
    const walk = (x: Json): void => {
      if (Array.isArray(x)) x.forEach(walk);
      else if (isObject(x)) {
        if (typeof x.$ref === 'string') visit(refName(x.$ref));
        Object.values(x).forEach(walk);
      }
    };
    walk(schema);
    visiting.delete(name);
    out.push(name);
  };
  roots.forEach(visit);
  return out;
}

function literal(value: Json): string {
  return JSON.stringify(value);
}

function expr(schema: Json): string {
  if (!isObject(schema)) throw new Error(`Schéma illisible : ${JSON.stringify(schema)}`);
  if (typeof schema.$ref === 'string') return `${tsName(refName(schema.$ref))}Schema`;
  if (schema.const !== undefined) return `z.literal(${literal(schema.const)})`;
  if (Array.isArray(schema.enum)) return `z.enum([${schema.enum.map(literal).join(', ')}])`;
  const variants = Array.isArray(schema.anyOf)
    ? schema.anyOf
    : Array.isArray(schema.oneOf)
      ? schema.oneOf
      : null;
  if (variants) {
    const isNull = (v: Json) => isObject(v) && v.type === 'null';
    const others = variants.filter((v) => !isNull(v));
    const nullable = others.length < variants.length;
    const inner =
      others.length === 1 ? expr(others[0] ?? null) : `z.union([${others.map(expr).join(', ')}])`;
    return nullable ? `${inner}.nullable()` : inner;
  }
  switch (schema.type) {
    case 'string':
      return 'z.string()';
    case 'integer':
      return 'z.number().int()';
    case 'number':
      return 'z.number()';
    case 'boolean':
      return 'z.boolean()';
    case 'null':
      return 'z.null()';
    case 'array':
      return `z.array(${expr(schema.items ?? null)})`;
    case 'object':
      return objectExpr(schema);
    default:
      throw new Error(`Type non pris en charge : ${JSON.stringify(schema).slice(0, 120)}`);
  }
}

function objectExpr(schema: JsonObject): string {
  const props = isObject(schema.properties) ? schema.properties : {};
  const required = new Set(Array.isArray(schema.required) ? schema.required : []);
  const names = Object.keys(props);
  if (names.length === 0) {
    return isObject(schema.additionalProperties)
      ? `z.record(z.string(), ${expr(schema.additionalProperties)})`
      : 'z.object({})';
  }
  const fields = names.map((n) => {
    const e = expr(props[n] ?? null);
    const key = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(n) ? n : JSON.stringify(n);
    return `  ${key}: ${required.has(n) ? e : `${e}.optional()`},`;
  });
  return `z.object({\n${fields.join('\n')}\n})`;
}

export function generateZod(doc: OpenApiDocument, roots: readonly string[]): string {
  const names = dependencyOrder(doc, roots);
  const blocks = names.map((name) => {
    const schema = doc.components.schemas[name] ?? {};
    const ts = tsName(name);
    const doc1 = typeof schema.title === 'string' ? `/** OpenAPI : \`${name}\`. */\n` : '';
    return `${doc1}export const ${ts}Schema = ${expr(schema)};\nexport type ${ts} = z.infer<typeof ${ts}Schema>;`;
  });
  return [
    '// Fichier généré par `pnpm whatnot:types` depuis reference/whatnot-openapi.json',
    `// (version ${doc.info?.version ?? '?'}). Ne pas modifier à la main : regénérer.`,
    "import { z } from 'zod';",
    '',
    blocks.join('\n\n'),
    '',
  ].join('\n');
}

/** Objets lus par l'adaptateur (docs/02c §2), et la demande de rapport (seule écriture). */
export const WHATNOT_SCHEMA_ROOTS = [
  'User',
  'PageResponse_Order_',
  'PageResponse_OrderItem_',
  'PageResponse_Show_',
  'ShowAnalytics',
  'Report',
  'GenerateReportRequest',
] as const;
