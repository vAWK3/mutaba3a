import type { LedgerStore } from '../ports.js';

/** MUT-2161: every stored row of an organization, as `where → JSON`, so a test sees any row a call changed, added or took away. */
export type Rows = ReadonlyMap<string, string>;
/** One answer per organization, in the order given. */
export type ReadRows = (organizationIds: readonly string[]) => Promise<Rows[]>;

export const jsonOf = (value: unknown): string =>
  JSON.stringify(value, (_key, v: unknown) => {
    if (typeof v === 'bigint') return `${v}n`;
    if (v instanceof Map) return { map: [...v.entries()] };
    if (v instanceof Set) return { set: [...v.values()] };
    return v;
  }) ?? 'undefined';

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
export const uuidsIn = (text: string): string[] => text.match(UUID) ?? [];

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/**
 * The memory store keeps its rows in private Maps (many are `#private`, out of reach of reflection), so `make` runs with
 * a Map that notes every instance the constructors create. A row with no `organizationId` counts when it names a record
 * of the organization (a budget line's history). The store's own arrays (the audit log) are read
 * too; the few repositories that keep a `#private` array are not seen here, and Postgres sees every table.
 */
export function watchedMemoryStore<S extends LedgerStore>(make: () => S): { store: S; readRows: ReadRows } {
  const maps: Array<Map<unknown, unknown>> = [];
  const PlainMap = globalThis.Map;
  let store: S;
  globalThis.Map = class<K, V> extends PlainMap<K, V> {
    constructor(entries?: Iterable<readonly [K, V]> | null) {
      super(entries);
      maps.push(this);
    }
  } as MapConstructor;
  try {
    store = make();
  } finally {
    globalThis.Map = PlainMap;
  }

  const readRows: ReadRows = async (organizationIds) => {
    const ownerOf = (row: unknown) => (isObject(row) ? row['organizationId'] : undefined);
    const lists = Object.entries(store).filter((entry): entry is [string, unknown[]] => Array.isArray(entry[1]));
    const all = [
      ...maps.flatMap((map, i) => [...map].map(([key, row]) => ({ where: `map ${i}[${jsonOf(key)}]`, key, row, owner: ownerOf(row) }))),
      ...lists.flatMap(([name, list]) => list.map((row, i) => ({ where: `${name}[${i}]`, key: null, row, owner: ownerOf(row) }))),
    ];
    return organizationIds.map((organizationId) => {
      const own = all.filter((r) => r.owner === organizationId);
      const ids = new Set([organizationId, ...own.map((r) => (r.row as Record<string, unknown>)['id'])]);
      const loose = all.filter((r) => r.owner === undefined && uuidsIn(jsonOf([r.key, r.row])).some((id) => ids.has(id)));
      return new Map([...own, ...loose].map((r) => [r.where, jsonOf(r.row)]));
    });
  };
  return { store, readRows };
}

interface RawClient {
  $queryRawUnsafe<T>(sql: string, ...values: unknown[]): Promise<T>;
}

/** Postgres: every table with an `organizationId`, `organizations` itself, and the tables that hang off one of them by a foreign key. */
export function prismaRows(store: LedgerStore): ReadRows {
  const client = (store as unknown as { prisma: RawClient }).prisma;
  let sql: Promise<string> | null = null;
  const build = async (): Promise<string> => {
    const owned = await client.$queryRawUnsafe<Array<{ t: string; type: string }>>(
      `select c.table_name t, c.data_type "type" from information_schema.columns c join information_schema.tables x using (table_schema, table_name)
       where c.table_schema = current_schema() and c.column_name = 'organizationId' and x.table_type = 'BASE TABLE' order by 1`,
    );
    const children = await client.$queryRawUnsafe<Array<{ t: string; col: string; parent: string; pcol: string }>>(
      `select r.relname t, a.attname col, p.relname parent, pa.attname pcol from pg_constraint k
       join pg_class r on r.oid = k.conrelid join pg_class p on p.oid = k.confrelid
       join pg_attribute a on a.attrelid = r.oid and a.attnum = k.conkey[1] join pg_attribute pa on pa.attrelid = p.oid and pa.attnum = k.confkey[1]
       where k.contype = 'f' and r.relnamespace = current_schema()::regnamespace order by 1, 2`,
    );
    const has = new Set(owned.map((o) => o.t));
    return [
      `select 'organizations' t, x.id::text o, to_jsonb(x)::text r from organizations x where x.id = any($1::uuid[])`,
      ...owned.map((o) => `select '${o.t}' t, x."organizationId"::text o, to_jsonb(x)::text r from "${o.t}" x where x."organizationId" = any($1::${o.type === 'uuid' ? 'uuid' : 'text'}[])`),
      ...children
        .filter((c) => !has.has(c.t) && c.t !== 'organizations' && has.has(c.parent))
        .map((c) => `select '${c.t}' t, p."organizationId"::text o, to_jsonb(x)::text r from "${c.t}" x join "${c.parent}" p on p."${c.pcol}" = x."${c.col}" where p."organizationId"::text = any($1::text[])`),
    ].join('\nunion all\n');
  };
  return async (organizationIds) => {
    sql ??= build();
    const found = await client.$queryRawUnsafe<Array<{ t: string; o: string; r: string }>>(await sql, organizationIds);
    return organizationIds.map((organizationId) => new Map(found.filter((f) => f.o === organizationId).map(({ t, r }) => [`${t}[${String((JSON.parse(r) as Record<string, unknown>)['id'] ?? r)}]`, r])));
  };
}
