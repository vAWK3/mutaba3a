import { Prisma, type PrismaClient } from '@prisma/client';
import { THREE_DECIMAL_CURRENCIES } from '../accountants/document-search.js';
import { FIELD_SEPARATOR, type SearchBalance, type SearchHit, type SearchRepository, type SearchScope, type SearchTerm } from '../search/global-search.js';
import { digitsWithin, foldedContains, foldedIs, foldedStarts } from './fold-sql.js';

/**
 * MUT-2546 (ADR-765): the one search on Postgres. Each kind is one statement: a LATERAL per profile, so each profile is
 * read on its own index and stops at the limit. The rules are search/global-search.ts's; the store contract holds
 * these to them. `position`, never LIKE: `%` and `_` are ordinary characters.
 */
type Condition = Prisma.Sql | null;

const sql = Prisma.sql;
const ASCII_DIGITS = [sql`${'٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹'}`, sql`${'01234567890123456789'}`] as const;

const any = (conditions: readonly Condition[]): Condition => {
  const real = conditions.filter((c): c is Prisma.Sql => c !== null);
  return real.length > 0 ? sql`(${Prisma.join(real, ' OR ')})` : null;
};

/** One fold over the row's fields together, with a character between them that no typed text holds. */
const textIn = (term: SearchTerm, ...fields: Prisma.Sql[]): Condition =>
  term.text === null ? null : sql`(${foldedContains(fields.length === 1 ? fields[0]! : sql`concat_ws(${FIELD_SEPARATOR}, ${Prisma.join(fields)})`, term.text)})`;

/** `phoneDigits` (text/search-fold.ts). */
function phoneIn(term: SearchTerm, phone: Prisma.Sql): Condition {
  if (term.phone === null) return null;
  const digits = sql`regexp_replace(translate(${phone}, ${ASCII_DIGITS[0]}, ${ASCII_DIGITS[1]}), '[^0-9]', '', 'g')`;
  // Its own first 0 may be written +972.
  return sql`(${digitsWithin(phone, term.phone.replace(/^0/, ''))} AND position(${term.phone} in regexp_replace(${digits}, '^(00972|972)', '0')) > 0)`;
}

const idNumberIn = (term: SearchTerm, value: Prisma.Sql): Condition => (term.idNumber === null ? null : sql`(${digitsWithin(value, term.idNumber)} AND starts_with(regexp_replace(${value}, '[^0-9]', '', 'g'), ${term.idNumber}))`);

function amountIs(term: SearchTerm, minor: Prisma.Sql, currency: Prisma.Sql): Condition {
  const { totalTwo, totalThree } = term.document;
  const three = [...THREE_DECIMAL_CURRENCIES];
  return any([
    totalTwo === null ? null : sql`(${minor} = ${totalTwo}::bigint AND NOT (${currency} = ANY(${three}::text[])))`,
    totalThree === null ? null : sql`(${minor} = ${totalThree}::bigint AND ${currency} = ANY(${three}::text[]))`,
  ]);
}

function chequeNumberIs(term: SearchTerm, number: Prisma.Sql): Condition {
  if (!term.cheque) return null;
  const stored = sql`ltrim(regexp_replace(${number}, '[^0-9]', '', 'g'), '0')`;
  return sql`(${digitsWithin(number, term.cheque.digits)} AND ${term.cheque.prefix ? sql`starts_with(${stored}, ${term.cheque.digits})` : sql`${stored} = ${term.cheque.digits}`})`;
}

function documentNumberIs(term: SearchTerm, docType: Prisma.Sql, number: Prisma.Sql): Condition {
  return any([term.document.number === null ? null : sql`${number} = ${term.document.number}`, ...term.document.labels.map((l) => sql`(${docType}::text = ${l.docType} AND ${number} = ${l.number})`)]);
}

/** Who and what each profile is read for, as rows: `o."id"`, `o."own"`, `o."receipted"`. */
const scopesSql = (scopes: readonly SearchScope[]): Prisma.Sql =>
  // '' for "anyone's": an array of nothing but nulls has no type Prisma can send.
  sql`(SELECT u."id", NULLIF(u."own", '')::uuid AS "own", u."receipted" FROM unnest(${scopes.map((s) => s.organizationId)}::uuid[], ${scopes.map((s) => s.createdByUserId ?? '')}::text[], ${scopes.map((s) => s.withReceipt ?? false)}::boolean[]) AS u("id", "own", "receipted")) o`;

/** Its supplier's name matches: the suppliers are read once, not once a row. */
const ofSupplier = (term: SearchTerm, vendorId: Prisma.Sql): Condition =>
  term.text === null ? null : sql`${vendorId} IN (SELECT v."id" FROM "vendors" v WHERE v."organizationId" = o."id" AND ${textIn(term, sql`v."canonicalName"`)!})`;

const RECEIPT_READY = sql`EXISTS (SELECT 1 FROM "expense_receipts" r WHERE r."expenseId" = e."id" AND r."status" = 'READY' AND r."deletedAt" IS NULL)`;

const rankSql = (term: SearchTerm, name: Prisma.Sql): Prisma.Sql =>
  term.text === null ? sql`2` : sql`CASE WHEN ${foldedIs(name, term.text)} THEN 0 WHEN ${foldedStarts(name, term.text)} THEN 1 ELSE 2 END`;

/** People and projects: `compareNamed`. */
function named(scopes: readonly SearchScope[], limit: number, term: SearchTerm, name: Prisma.Sql, inner: Prisma.Sql): Prisma.Sql {
  return sql`
    SELECT m.* FROM ${scopesSql(scopes)} CROSS JOIN LATERAL (
      SELECT x.*, ${rankSql(term, name)} AS "rank", ${name} COLLATE "C" AS "sortName" FROM (${inner}) x
      ORDER BY "rank", "sortName", x."id" LIMIT ${limit}
    ) m ORDER BY m."rank", m."sortName", m."id" LIMIT ${limit}`;
}

/** Records: `compareDated`. `inner` ends in its own ORDER BY and LIMIT, so a profile's date index can stop early. */
const dated = (scopes: readonly SearchScope[], limit: number, inner: Prisma.Sql): Prisma.Sql =>
  sql`SELECT m.* FROM ${scopesSql(scopes)} CROSS JOIN LATERAL (${inner}) m ORDER BY m."on" DESC, m."id" DESC LIMIT ${limit}`;

type Build = (scopes: readonly SearchScope[], term: SearchTerm, limit: number) => Prisma.Sql | null;
type Kind = Exclude<keyof SearchRepository, 'owedBy' | 'toPayTo'>;

/** The statements, exported so a test and the measurement can read their plans. Null: nothing can match. */
export const SEARCH_SQL: Readonly<Record<Kind, Build>> = {
  customers: (scopes, term, limit) => {
    const match = any([textIn(term, sql`c."name"`, sql`c."contactName"`), phoneIn(term, sql`c."phone"`), idNumberIn(term, sql`c."taxId"`)]);
    return match && named(scopes, limit, term, sql`x."name"`, sql`SELECT c."organizationId", c."id", c."name" FROM "customers" c WHERE c."organizationId" = o."id" AND ${match}`);
  },
  suppliers: (scopes, term, limit) => {
    const own = any([textIn(term, sql`v."canonicalName"`), phoneIn(term, sql`v."phone"`), idNumberIn(term, sql`v."registrationNo"`)]);
    const alias = textIn(term, sql`n."name"`);
    if (!own) return null;
    // Said only when asked: Postgres would price every search as if it read these, and compile it first (JIT).
    const evidenced = scopes.some((s) => s.withReceipt)
      ? sql`AND (NOT o."receipted"
            OR EXISTS (SELECT 1 FROM "bills" b WHERE b."organizationId" = v."organizationId" AND b."vendorId" = v."id" AND b."status" = 'OPEN' AND b."deletedAt" IS NULL)
            OR EXISTS (SELECT 1 FROM "expenses" e WHERE e."organizationId" = v."organizationId" AND e."vendorId" = v."id" AND e."deletedAt" IS NULL AND ${RECEIPT_READY}))`
      : Prisma.empty;
    return named(
      scopes, limit, term, sql`x."name"`,
      sql`SELECT v."organizationId", v."id", v."canonicalName" AS "name" FROM "vendors" v
          WHERE v."organizationId" = o."id" AND v."id" IN (
            SELECT v."id" FROM "vendors" v WHERE v."organizationId" = o."id" AND ${own}
            ${alias ? sql`UNION SELECT n."vendorId" FROM "vendor_names" n WHERE n."organizationId" = o."id" AND ${alias}` : Prisma.empty}) ${evidenced}`,
    );
  },
  projects: (scopes, term, limit) => {
    const match = textIn(term, sql`p."name"`);
    return (
      match &&
      named(scopes, limit, term, sql`x."name"`, sql`SELECT p."organizationId", p."id", p."name", c."name" AS "detail" FROM "projects" p LEFT JOIN "customers" c ON c."id" = p."customerId" WHERE p."organizationId" = o."id" AND NOT p."isMatter" AND ${match}`)
    );
  },
  matters: (scopes, term, limit) => {
    const match = textIn(term, sql`p."name"`);
    return (
      match &&
      named(scopes, limit, term, sql`x."name"`, sql`SELECT p."organizationId", p."id", p."name", c."name" AS "detail" FROM "projects" p LEFT JOIN "customers" c ON c."id" = p."customerId" WHERE p."organizationId" = o."id" AND p."isMatter" AND ${match}`)
    );
  },
  quotes: (scopes, term, limit) => {
    // The profile's lines read once, in one pass: quote by quote cost three times as much on a large book.
    const number = documentNumberIs(term, sql`r."docType"`, sql`r."number"`);
    const match = any([
      textIn(term, sql`(d."customer"->>'name')`, sql`d."customerOrderRef"`),
      term.text === null ? null : sql`d."id" IN (SELECT l."documentId" FROM "issued_document_lines" l WHERE l."organizationId" = o."id" AND ${textIn(term, sql`l."description"`)!})`,
      amountIs(term, sql`d."grossMinor"`, sql`d."currency"`),
      number && sql`EXISTS (SELECT 1 FROM "issued_documents" r WHERE r."organizationId" = d."organizationId" AND r."docType" = 'QUOTE' AND (r."id" = COALESCE(d."quoteRootId", d."id") OR r."quoteRootId" = COALESCE(d."quoteRootId", d."id")) AND ${number})`,
    ]);
    return (
      match &&
      dated(
        scopes, limit,
        sql`SELECT d."organizationId", d."id", d."docType"::text AS "docType", d."number"::text AS "number", d."customer"->>'name' AS "name", (SELECT l."description" FROM "issued_document_lines" l WHERE l."documentId" = d."id" ORDER BY l."index" LIMIT 1) AS "detail",
            d."grossMinor" AS "amountMinor", d."currency", d."documentDate" AS "on", COALESCE(d."quoteRound", 1) AS "round"
          FROM "issued_documents" d
          WHERE d."organizationId" = o."id" AND d."docType" = 'QUOTE' AND NOT EXISTS (SELECT 1 FROM "issued_documents" n WHERE n."quoteReplacesId" = d."id") AND ${match}
          ORDER BY d."documentDate" DESC, d."id" DESC LIMIT ${limit}`,
      )
    );
  },
  quoteDrafts: (scopes, term, limit) => {
    const match = any([textIn(term, sql`q."title"`, sql`c."name"`), amountIs(term, sql`q."grossMinor"`, sql`q."currency"`)]);
    return (
      match &&
      sql`SELECT q."organizationId", q."id", c."name", q."title" AS "detail", q."grossMinor" AS "amountMinor", q."currency"
        FROM ${scopesSql(scopes)} JOIN "quote_drafts" q ON q."organizationId" = o."id" LEFT JOIN "customers" c ON c."id" = q."customerId" AND c."organizationId" = q."organizationId"
        WHERE ${match} ORDER BY q."updatedAt" DESC, q."id" DESC LIMIT ${limit}`
    );
  },
  documents: (scopes, term, limit) => {
    const match = any([textIn(term, sql`(d."customer"->>'name')`, sql`d."customerOrderRef"`), documentNumberIs(term, sql`d."docType"`, sql`d."number"`), amountIs(term, sql`d."grossMinor"`, sql`d."currency"`)]);
    return (
      match &&
      dated(
        scopes, limit,
        sql`SELECT d."organizationId", d."id", d."docType"::text AS "docType", d."number"::text AS "number", d."customer"->>'name' AS "name", d."grossMinor" AS "amountMinor", d."currency", d."documentDate" AS "on"
          FROM "issued_documents" d WHERE d."organizationId" = o."id" AND d."docType" <> 'QUOTE' AND ${match}
          ORDER BY d."documentDate" DESC, d."id" DESC LIMIT ${limit}`,
      )
    );
  },
  expenses: (scopes, term, limit) => {
    const match = any([textIn(term, sql`e."title"`, sql`e."vendor"`), ofSupplier(term, sql`e."vendorId"`), amountIs(term, sql`e."amountMinor"`, sql`e."currency"`)]);
    return (
      match &&
      dated(
        scopes, limit,
        sql`SELECT e."organizationId", e."id", COALESCE((SELECT v."canonicalName" FROM "vendors" v WHERE v."id" = e."vendorId"), e."vendor") AS "name", e."title" AS "detail", e."amountMinor", e."currency", e."occurredOn" AS "on"
          FROM "expenses" e
          WHERE e."organizationId" = o."id" AND e."deletedAt" IS NULL AND (o."own" IS NULL OR e."createdByUserId" = o."own")
            ${scopes.some((s) => s.withReceipt) ? sql`AND (NOT o."receipted" OR ${RECEIPT_READY})` : Prisma.empty} AND ${match}
          ORDER BY e."occurredOn" DESC, e."id" DESC LIMIT ${limit}`,
      )
    );
  },
  bills: (scopes, term, limit) => {
    const match = any([textIn(term, sql`b."title"`, sql`b."vendor"`, sql`b."reference"`), ofSupplier(term, sql`b."vendorId"`), amountIs(term, sql`b."grossMinor"`, sql`b."currency"`)]);
    return (
      match &&
      dated(
        scopes, limit,
        sql`SELECT b."organizationId", b."id", (SELECT v."canonicalName" FROM "vendors" v WHERE v."id" = b."vendorId") AS "name", b."title" AS "detail", b."reference" AS "number", b."grossMinor" AS "amountMinor", b."currency", b."dueDate" AS "on"
          FROM "bills" b WHERE b."organizationId" = o."id" AND b."deletedAt" IS NULL AND ${match}
          ORDER BY b."dueDate" DESC, b."id" DESC LIMIT ${limit}`,
      )
    );
  },
  cheques: (scopes, term, limit) => {
    const own = any([textIn(term, sql`q."drawerName"`, sql`q."payeeName"`), chequeNumberIs(term, sql`q."number"`), amountIs(term, sql`q."amountMinor"`, sql`q."currency"`)]);
    if (!own) return null;
    // The other side as the Cheques list names it (`toChequeRow`): the customer of the payment, the supplier paid. Each
    // is reached from its own few matches, inside the profile: without its id Postgres reads every business's expenses.
    const sides = term.text === null ? Prisma.empty : sql`
      UNION SELECT q."id" FROM "customers" c JOIN "payments" p ON p."customerId" = c."id" AND p."organizationId" = o."id" JOIN "cheques" q ON q."paymentId" = p."id" WHERE c."organizationId" = o."id" AND ${textIn(term, sql`c."name"`)!}
      UNION SELECT q."id" FROM "vendors" v JOIN "bill_payments" bp ON bp."vendorId" = v."id" AND bp."organizationId" = o."id" JOIN "cheques" q ON q."billPaymentId" = bp."id" WHERE v."organizationId" = o."id" AND ${textIn(term, sql`v."canonicalName"`)!}
      UNION SELECT q."id" FROM "cheques" q JOIN "expenses" e ON e."id" = q."expenseId" AND e."organizationId" = o."id" LEFT JOIN "vendors" v ON v."id" = e."vendorId" AND v."organizationId" = o."id" WHERE q."organizationId" = o."id" AND ${textIn(term, sql`COALESCE(v."canonicalName", e."vendor")`)!}`;
    const match = sql`q."id" IN (SELECT q."id" FROM "cheques" q WHERE q."organizationId" = o."id" AND ${own}${sides})`;
    return (
      dated(
        scopes, limit,
        sql`SELECT q."organizationId", q."id",
            COALESCE(CASE
              WHEN q."billPaymentId" IS NOT NULL THEN (SELECT v."canonicalName" FROM "bill_payments" bp JOIN "vendors" v ON v."id" = bp."vendorId" WHERE bp."id" = q."billPaymentId")
              WHEN q."expenseId" IS NOT NULL THEN (SELECT COALESCE(v."canonicalName", e."vendor") FROM "expenses" e LEFT JOIN "vendors" v ON v."id" = e."vendorId" WHERE e."id" = q."expenseId")
              ELSE (SELECT c."name" FROM "payments" p JOIN "customers" c ON c."id" = p."customerId" WHERE p."id" = q."paymentId") END, q."drawerName", q."payeeName") AS "name",
            q."number", q."amountMinor", q."currency", q."maturityOn" AS "on", q."direction"::text AS "direction"
          FROM "cheques" q WHERE q."organizationId" = o."id" AND ${match}
          ORDER BY q."maturityOn" DESC, q."id" DESC LIMIT ${limit}`,
      )
    );
  },
};

type Row = { organizationId: string; id: string } & { [K in Exclude<keyof SearchHit, 'organizationId' | 'id'>]?: SearchHit[K] | null };

const toHit = (r: Row): SearchHit => ({
  organizationId: r.organizationId,
  id: r.id,
  name: r.name ?? null,
  detail: r.detail ?? null,
  number: r.number ?? null,
  amountMinor: r.amountMinor ?? null,
  currency: r.currency ?? null,
  on: r.on ?? null,
  ...(r.docType ? { docType: r.docType } : {}),
  ...(r.round ? { round: Number(r.round) } : {}),
  ...(r.direction ? { direction: r.direction } : {}),
});

export function prismaSearch(db: () => PrismaClient): SearchRepository {
  const run =
    (kind: Kind): SearchRepository[Kind] =>
    async (scopes, term, limit) => {
      const statement = scopes.length > 0 ? SEARCH_SQL[kind](scopes, term, limit) : null;
      return statement ? (await db().$queryRaw<Row[]>(statement)).map(toHit) : [];
    };
  const balances = async (parties: ReadonlyArray<{ organizationId: string; id: string }>, statement: (organizationIds: string[], ids: string[]) => Prisma.Sql): Promise<SearchBalance[]> =>
    parties.length === 0 ? [] : db().$queryRaw<SearchBalance[]>(statement(parties.map((p) => p.organizationId), parties.map((p) => p.id)));
  return {
    customers: run('customers'),
    suppliers: run('suppliers'),
    projects: run('projects'),
    matters: run('matters'),
    quotes: run('quotes'),
    quoteDrafts: run('quoteDrafts'),
    documents: run('documents'),
    expenses: run('expenses'),
    bills: run('bills'),
    cheques: run('cheques'),
    // `countsOn` (summaries/compute.ts): a person's Owed dated ahead does not count yet.
    owedBy: (customers) =>
      balances(
        customers,
        (organizationIds, ids) => sql`
          SELECT r."organizationId", r."customerId" AS "id", r."currency", SUM(r."grossMinor" - r."paidMinor" - r."creditedMinor" - r."writtenOffMinor")::bigint AS "minor"
          FROM unnest(${organizationIds}::uuid[], ${ids}::uuid[], ${customers.map((c) => c.asOf)}::text[]) AS w("organizationId", "id", "asOf") JOIN "receivables" r ON r."organizationId" = w."organizationId" AND r."customerId" = w."id"
          WHERE r."status" = 'OPEN' AND r."deletedAt" IS NULL AND (r."origin" <> 'ADJUSTMENT' OR r."postingDate" <= w."asOf" OR r."paidMinor" > 0 OR r."creditedMinor" > 0) AND r."grossMinor" - r."paidMinor" - r."creditedMinor" - r."writtenOffMinor" > 0
          GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`,
      ),
    toPayTo: (suppliers) =>
      balances(
        suppliers,
        (organizationIds, ids) => sql`
          SELECT b."organizationId", b."vendorId" AS "id", b."currency", SUM(b."grossMinor" - b."paidMinor" - b."creditedMinor")::bigint AS "minor"
          FROM unnest(${organizationIds}::uuid[], ${ids}::uuid[]) AS w("organizationId", "id") JOIN "bills" b ON b."organizationId" = w."organizationId" AND b."vendorId" = w."id"
          WHERE b."status" = 'OPEN' AND b."deletedAt" IS NULL AND b."grossMinor" - b."paidMinor" - b."creditedMinor" > 0
          GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`,
      ),
  };
}
