#!/usr/bin/env node
// Validates the MUT-345 illustration set against the brief's 5-file target.
// Usage: node scripts/validate_illustrations.mjs [--strict]
//   --strict  also fail on illustrations that haven't been authored yet.
//             Without it, missing files are pending, not a failure (the set
//             is built incrementally, same convention as validate_icon_set.mjs).

import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ASSETS_DIR = path.join(REPO_ROOT, 'assets/illustrations/source');

// The 5-file target from mutaba3a-flutter's .claude/designs/mut-345-illustration-brief.md.
// `pair: true` means personal/firm variants are both required; otherwise one
// shared file covers every consuming surface.
// `tier` (MUT-350): 'minimal' for moments that fire constantly in daily use
// (fast/subtle so they don't compete for attention every time), 'grand' for
// rare/special moments (slow/big/elaborate is earned by scarcity). See the
// "Weight tiers" section of mutaba3a-flutter's mut-345-animation-spec.md for
// the full rule.
export const MOMENTS = [
  { name: 'empty-state', pair: false, tier: 'minimal' },
  { name: 'destructive-confirmation', pair: false, tier: 'minimal' },
  { name: 'onboarding', pair: false, tier: 'grand' },
  { name: 'milestone', pair: true, tier: 'grand' },
  // MUT-558 (Accountant access): two empty states that drop in, and four
  // static scenes. A scene with no animation is classed minimal.
  { name: 'accountant-empty', pair: false, tier: 'minimal' },
  { name: 'link-ready', pair: false, tier: 'minimal' },
  { name: 'shared-books', pair: false, tier: 'minimal' },
  { name: 'link-closed', pair: false, tier: 'minimal' },
  { name: 'client-books-empty', pair: false, tier: 'minimal' },
  { name: 'share-ended', pair: false, tier: 'minimal' },
  // 2026-11-27 (plans, handover, pilot brief): `rtl: true` means the art has a
  // reading direction and Claude Design ships `<name>-rtl.svg` for Arabic.
  { name: 'gift-month', pair: false, tier: 'grand' },
  { name: 'gift-used', pair: false, tier: 'minimal', rtl: true },
  { name: 'plan-upgraded', pair: false, tier: 'grand' },
  { name: 'handover-welcome', pair: false, tier: 'minimal', rtl: true },
  { name: 'handover-claimed', pair: false, tier: 'grand', rtl: true },
  { name: 'claimed-spot', pair: false, tier: 'minimal', rtl: true },
  { name: 'pilot-welcome-1', pair: false, tier: 'minimal', rtl: true },
  { name: 'pilot-welcome-2', pair: false, tier: 'minimal', rtl: true },
  { name: 'pilot-welcome-3', pair: false, tier: 'minimal', rtl: true },
  { name: 'milestone-first-scan', pair: false, tier: 'grand', rtl: true },
  { name: 'milestone-first-invoice', pair: false, tier: 'grand', rtl: true },
  { name: 'activating', pair: false, tier: 'minimal', rtl: true },
  { name: 'change-scheduled', pair: false, tier: 'minimal', rtl: true },
  { name: 'pilot-ended', pair: false, tier: 'minimal' },
  // MUT-1101 (Claude Design D1, delivered 2026-12-11): the paid moment's scene beside `plan-upgraded`; the calendar stands on the reading-start side, so it has a -rtl drawing. ANIMATION-SPEC section 13; the `pilot-ended` settle (section 14) animates the existing drawing.
  { name: 'pilot-kept', pair: false, tier: 'grand', rtl: true },
  { name: 'link-expired', pair: false, tier: 'minimal' },
  { name: 'code-locked', pair: false, tier: 'minimal' },
  { name: 'ledger-empty', pair: false, tier: 'minimal' },
  // MUT-309 (portal vendor bills): the empty Bills list drops its nuqta in; the
  // paid spot shows once in the bill drawer after the last payment. Both read
  // left to right, so each ships a -rtl drawing.
  { name: 'bills-empty', pair: false, tier: 'minimal', rtl: true },
  { name: 'bill-paid', pair: false, tier: 'minimal', rtl: true },
  // MUT-1585: the empty documents list; the sheet (`doc`) drops into the tray. Reads left to right: a -rtl drawing.
  { name: 'documents-empty', pair: false, tier: 'minimal', rtl: true },
  // MUT-665: the statement drawer's two layout glyphs, quiet and selected (the nuqta marks the pick).
  { name: 'statement-layout-client', pair: false, tier: 'minimal', rtl: true },
  { name: 'statement-layout-client-selected', pair: false, tier: 'minimal', rtl: true },
  { name: 'statement-layout-accountant', pair: false, tier: 'minimal', rtl: true },
  { name: 'statement-layout-accountant-selected', pair: false, tier: 'minimal', rtl: true },
  // 2026-11 landing refresh: the website's chapter art (static; the receipt, invoice, share-with-accountant and Soon scenes).
  { name: 'landing-receipts', pair: false, tier: 'minimal', rtl: true },
  { name: 'landing-invoices', pair: false, tier: 'minimal', rtl: true },
  { name: 'landing-accountant-share', pair: false, tier: 'minimal', rtl: true },
  { name: 'landing-soon', pair: false, tier: 'minimal', rtl: true },
  // MUT-583 (Partner tab): the empty state before anyone joined; the path runs to the door's side, so it has a -rtl drawing.
  { name: 'partner-empty', pair: false, tier: 'minimal', rtl: true },
  // MUT-1077 (epic MUT-1067): the receipts-by-email first-run card on Receipts (D1, portal crop 160x140); the envelope arrives from the reading-start side, so it has a -rtl drawing.
  { name: 'email-in', pair: false, tier: 'minimal', rtl: true },
  // MUT-1099 (epic MUT-1097, CD-1): the co-owner invitation's face on /owner-invite; the new partner's card comes from the reading-start side, so it has a -rtl drawing.
  { name: 'owner-invite', pair: false, tier: 'minimal', rtl: true },
  // MUT-1115 (epic MUT-1110): the consent ask's portal drawer art (342x170) and the Never-included motif (52); both read in one direction, so each has a -rtl drawing.
  { name: 'consent-usage-portal-drawer', pair: false, tier: 'minimal', rtl: true },
  { name: 'consent-never-52', pair: false, tier: 'minimal', rtl: true },
  // MUT-628 (epic MUT-1222): the portal's save confirmation, expense and income (MUT-626 export). Both read the same in either direction, so no -rtl drawing; the conversion scene (it mirrors) is not on the portal yet.
  { name: 'save-expense', pair: false, tier: 'minimal' },
  { name: 'save-income', pair: false, tier: 'minimal' },
  // MUT-1248 (epic MUT-1222, Claude Design D1 and D2, picked 2026-12-04): the tip card's art, 56 drawn, shown at 52 on the portal's card and 48 on Home's notice. The receipt reads from the start side and the accountant's book likewise, so each has a -rtl drawing. D2 is wired by MUT-609.
  { name: 'tip-scan', pair: false, tier: 'minimal', rtl: true },
  { name: 'tip-invite-accountant', pair: false, tier: 'minimal', rtl: true },
  // MUT-1058 (Books check): D2 empty, D3 first run, D5 run and its reduced-motion still. The landing and store hero
  // (`books-check-hero*`) ships as plain files, not as a scene.
  { name: 'books-check-empty', pair: false, tier: 'minimal', rtl: true },
  { name: 'books-check-first', pair: false, tier: 'minimal', rtl: true },
  { name: 'books-check-run', pair: false, tier: 'minimal', rtl: true },
  { name: 'books-check-run-still', pair: false, tier: 'minimal', rtl: true },
  // MUT-2378 (epic MUT-2316, Claude Design D1, the open letter): the one marketing-email ask after sign-up, the wide crop (346x220) and the desktop half's tall one (344x360); both have a -rtl drawing.
  { name: 'marketing-ask', pair: false, tier: 'minimal', rtl: true },
  { name: 'marketing-ask-tall', pair: false, tier: 'minimal', rtl: true },
  // MUT-1288 (epic MUT-1277, pick A, 2026-12-22): the accountant's ledger before its books are open.
  { name: 'books-not-open', pair: false, tier: 'minimal', rtl: true },
  // MUT-2461 (epic MUT-2445): a goal's picture, the line drawing and the colours that rise over it, and the reached seal. They read the same in either direction.
  { name: 'goal-trip-line', pair: false, tier: 'minimal' },
  { name: 'goal-trip-colour', pair: false, tier: 'minimal' },
  { name: 'goal-car-line', pair: false, tier: 'minimal' },
  { name: 'goal-car-colour', pair: false, tier: 'minimal' },
  { name: 'goal-home-line', pair: false, tier: 'minimal' },
  { name: 'goal-home-colour', pair: false, tier: 'minimal' },
  { name: 'goal-cushion-line', pair: false, tier: 'minimal' },
  { name: 'goal-cushion-colour', pair: false, tier: 'minimal' },
  { name: 'goal-wedding-line', pair: false, tier: 'minimal' },
  { name: 'goal-wedding-colour', pair: false, tier: 'minimal' },
  { name: 'goal-other-line', pair: false, tier: 'minimal' },
  { name: 'goal-other-colour', pair: false, tier: 'minimal' },
  { name: 'goal-reached-still', pair: false, tier: 'minimal' },
  // MUT-2617: the Business page's People and The business panels (option A). Stills.
  { name: 'business-people', pair: false, tier: 'minimal' },
  { name: 'business-place', pair: false, tier: 'minimal' },
];

// Mirrors the `color` block in this repo's src/styles/brand/mutaba3a.tokens.json.
// Keep in sync if that file's palette ever changes (locked Brand v2 foundation
// work, MUT-102, so low churn risk).
export const APPROVED_PALETTE = new Set(
  [
    '#FCF6ED', '#FFFCF7', '#E6E2ED', '#F4F2FB', '#392F4B', '#564E68',
    '#795DBA', '#5E439E', '#FDF8F0', '#866EC5',
    '#E0D7FF', '#4D387E',
    '#BAEBD4', '#00513E', '#51B48D',
    '#FFCED5', '#742B35', '#D16B7A',
    '#FED4B9', '#723300', '#E89960',
    '#F6E8B3', '#67450A', '#FBE7A1',
    '#BCABF1', '#F499A7', '#F5AB77',
  ].map((hex) => hex.toLowerCase()),
);

export function expectedFilenames(moment) {
  const bases = moment.pair ? [`${moment.name}-personal`, `${moment.name}-firm`] : [moment.name];
  return bases.flatMap((base) => (moment.rtl ? [`${base}.svg`, `${base}-rtl.svg`] : [`${base}.svg`]));
}

function extractHexColors(svgContent) {
  const matches = svgContent.match(/#[0-9a-fA-F]{3,8}\b/g);
  return matches ? matches.map((hex) => hex.toLowerCase()) : [];
}

// `fileExists`/`readFile` are injected so this runs against fixtures in tests
// without touching the real filesystem.
export function validateIllustrations({
  moments,
  assetsDir,
  strict = false,
  fileExists,
  readFile,
  approvedPalette = APPROVED_PALETTE,
}) {
  const missing = [];
  const offPalette = [];
  const ok = [];

  for (const moment of moments) {
    for (const filename of expectedFilenames(moment)) {
      const filePath = `${assetsDir}/${filename}`;
      if (!fileExists(filePath)) {
        missing.push(filename);
        continue;
      }
      const badColors = [...new Set(extractHexColors(readFile(filePath)))].filter(
        (hex) => !approvedPalette.has(hex),
      );
      if (badColors.length > 0) {
        offPalette.push({ file: filename, colors: badColors });
        continue;
      }
      ok.push(filename);
    }
  }

  const total = ok.length + missing.length + offPalette.length;
  const failures = offPalette.length + (strict ? missing.length : 0);
  return { total, ok, missing, offPalette, passed: failures === 0 };
}

function main() {
  const strict = process.argv.includes('--strict');
  const result = validateIllustrations({
    moments: MOMENTS,
    assetsDir: ASSETS_DIR,
    strict,
    fileExists: existsSync,
    readFile: (p) => readFileSync(p, 'utf8'),
  });

  console.log(`Illustrations: ${result.ok.length}/${result.total} ready${strict ? ' (strict)' : ''}`);
  if (result.missing.length > 0) {
    console.log(`  ${strict ? 'MISSING (fails --strict)' : 'pending'}: ${result.missing.join(', ')}`);
  }
  if (result.offPalette.length > 0) {
    console.log(
      `  OFF-PALETTE: ${result.offPalette.map((r) => `${r.file} (${r.colors.join(', ')})`).join('; ')}`,
    );
  }

  process.exit(result.passed ? 0 : 1);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
