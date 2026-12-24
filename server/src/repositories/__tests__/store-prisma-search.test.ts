import { Prisma, PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it } from 'vitest';
import { foldText } from '../../text/search-fold.js';
import { foldedContains, foldedIs, foldedStarts } from '../fold-sql.js';
import { PrismaLedgerStore } from '../prisma.js';
import { FOLD_VECTORS } from './store-contract-document-search.js';
import { describeLedgerStoreSearchContract } from './store-contract-search.js';

const url = process.env.MUTABA3A_TEST_DATABASE_URL;

if (!url) {
  describe.skip('Prisma LedgerStore search contract (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const store = PrismaLedgerStore.connect(url);
  afterAll(() => store.disconnect());
  describeLedgerStoreSearchContract('Prisma', async () => store);

  describe('the term’s pattern in Postgres (MUT-2546)', () => {
    const client = new PrismaClient({ datasources: { db: { url } } });
    afterAll(() => client.$disconnect());

    it('says what foldText says, on the shared vectors and on made-up text', async () => {
      // A fixed sequence, so a failure repeats.
      let seed = 7;
      const pick = <T>(from: readonly T[]): T => from[(seed = (seed * 48_271) % 2_147_483_647) % from.length]!;
      const letters = [...'اأإآٱهةيىئوؤۀכךמםABabéÉßŸÿ0٠۰9٩.%_*[]\\^$(|)-', ' ', '  ', '\t', '\u00a0', '\u2028', '\u064e', '\u0640', '\u0654', '\u0653', '\u05b8', '״', "'", '´', '’', 'ﻻ', 'ﬁ', 'Ａ', 'e\u0301', '²', 'ש', 'שּׁ'];
      const made = Array.from({ length: 1_500 }, () => Array.from({ length: 1 + (pick([...'0123456'].map(Number)) as number) }, () => pick(letters)).join(''));
      const texts = [...FOLD_VECTORS.text.flatMap((v) => [v.in, v.out]), ...made];
      const rows = texts.flatMap((text, i) => {
        const folded = foldText(text);
        // Terms that are in the text, terms from another one, and pieces.
        return [folded, folded.slice(1).trim(), folded.slice(0, 2).trim(), foldText(texts[(i + 1) % texts.length]!).slice(0, 2).trim()].filter((t) => t !== '').map((term) => ({ text, term }));
      });
      const wrong: unknown[] = [];
      for (let i = 0; i < rows.length; i += 300) {
        const part = rows.slice(i, i + 300);
        const each = part.map(({ text, term }, n) => Prisma.sql`SELECT ${n}::int AS n, ${foldedContains(Prisma.sql`${text}::text`, term)} AS c, ${foldedIs(Prisma.sql`${text}::text`, term)} AS e, ${foldedStarts(Prisma.sql`${text}::text`, term)} AS s`);
        const answers = await client.$queryRaw<Array<{ n: number; c: boolean; e: boolean; s: boolean }>>(Prisma.sql`${Prisma.join(each, ' UNION ALL ')}`);
        for (const a of answers) {
          const { text, term } = part[a.n]!;
          const folded = foldText(text);
          if (a.c !== folded.includes(term) || a.e !== (folded === term) || a.s !== folded.startsWith(term)) wrong.push({ text: JSON.stringify(text), codes: [...text].map((x) => x.codePointAt(0)!.toString(16)).join(' '), folded, term, ...a });
        }
      }
      expect(wrong).toEqual([]);
    }, 60_000);
  });
}
