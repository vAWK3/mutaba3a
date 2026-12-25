import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSON_SCHEMA, load } from 'js-yaml';

/** What an unanswered `GET` may be answered with: the contract (server/openapi/openapi.yaml) says which reads are pages of `items`. */
interface Schema {
  $ref?: string;
  allOf?: Schema[];
  required?: string[];
  properties?: Record<string, unknown>;
}
interface Contract {
  paths: Record<string, { get?: { responses?: Record<string, { content?: Record<string, { schema?: Schema }> }> } }>;
  components: { schemas: Record<string, Schema> };
}

const FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'server', 'openapi', 'openapi.yaml');
let contract: Contract | undefined;
let routes: Array<{ match: RegExp; literal: number; schema: Schema | undefined }> | undefined;

function fields(schema: Schema | undefined): { required: string[]; names: string[] } {
  if (!schema) return { required: [], names: [] };
  if (schema.$ref) return fields(contract!.components.schemas[schema.$ref.split('/').pop()!]);
  const parts = (schema.allOf ?? []).map(fields);
  return { required: [...(schema.required ?? []), ...parts.flatMap((p) => p.required)], names: [...Object.keys(schema.properties ?? {}), ...parts.flatMap((p) => p.names)] };
}

/** True when the read is a plain page of rows, so `{items: [], nextCursor: null}` is a true empty answer. Anything else must be stubbed, or is a 404. */
export function isPageOfItems(pathname: string): boolean {
  contract ??= load(readFileSync(FILE, 'utf8'), { schema: JSON_SCHEMA }) as Contract;
  routes ??= Object.entries(contract.paths)
    .filter(([, methods]) => methods.get)
    .map(([route, methods]) => ({ match: new RegExp(`^${route.replace(/\{[^}]+\}/g, '[^/]+')}$`), literal: route.replace(/\{[^}]+\}/g, '').length, schema: methods.get!.responses?.['200']?.content?.['application/json']?.schema }))
    .sort((a, b) => b.literal - a.literal);
  const found = routes.find((r) => r.match.test(pathname));
  if (!found) return false;
  const { required, names } = fields(found.schema);
  return names.includes('items') && required.every((name) => name === 'items' || name === 'nextCursor');
}
