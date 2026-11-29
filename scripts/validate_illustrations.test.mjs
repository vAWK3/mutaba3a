import { test } from 'node:test';
import assert from 'node:assert/strict';
import { expectedFilenames, validateIllustrations, MOMENTS } from './validate_illustrations.mjs';

const APPROVED_HEX = '#795DBA'.toLowerCase(); // primary, from the approved palette
const UNAPPROVED_HEX = '#FF00FF'.toLowerCase(); // not in the brand palette

test('expectedFilenames: non-paired moment expects one file', () => {
  assert.deepEqual(expectedFilenames({ name: 'onboarding', pair: false }), ['onboarding.svg']);
});

test('expectedFilenames: paired moment expects personal + firm variants', () => {
  assert.deepEqual(expectedFilenames({ name: 'milestone', pair: true }), [
    'milestone-personal.svg',
    'milestone-firm.svg',
  ]);
});

test('expectedFilenames: a moment with direction also expects its -rtl drawing', () => {
  assert.deepEqual(expectedFilenames({ name: 'gift-used', pair: false, rtl: true }), [
    'gift-used.svg',
    'gift-used-rtl.svg',
  ]);
});

test('MOMENTS lists the 2026-11-27 scenes, with -rtl where the art has direction', () => {
  const byName = Object.fromEntries(MOMENTS.map((m) => [m.name, m]));
  for (const name of ['gift-month', 'plan-upgraded', 'pilot-ended', 'link-expired', 'code-locked', 'ledger-empty']) {
    assert.ok(byName[name], name);
    assert.ok(!byName[name].rtl, `${name} is neutral`);
  }
  for (const name of [
    'gift-used', 'handover-welcome', 'handover-claimed', 'claimed-spot', 'pilot-welcome-1', 'pilot-welcome-2',
    'pilot-welcome-3', 'milestone-first-scan', 'milestone-first-invoice', 'activating', 'change-scheduled',
  ]) {
    assert.equal(byName[name]?.rtl, true, `${name} ships -rtl`);
  }
});

function fakeFs(files) {
  return {
    fileExists: (path) => path in files,
    readFile: (path) => files[path],
  };
}

const approvedPalette = new Set([APPROVED_HEX]);

test('validateIllustrations passes when every file exists and uses only approved colors', () => {
  const moments = [{ name: 'onboarding', pair: false }];
  const { fileExists, readFile } = fakeFs({
    '/assets/onboarding.svg': `<svg><path fill="${APPROVED_HEX}" d="M0 0"/></svg>`,
  });
  const result = validateIllustrations({ moments, assetsDir: '/assets', fileExists, readFile, approvedPalette });
  assert.equal(result.passed, true);
  assert.deepEqual(result.missing, []);
  assert.deepEqual(result.offPalette, []);
});

test('a missing illustration is pending (not a failure) outside --strict', () => {
  const moments = [{ name: 'onboarding', pair: false }];
  const { fileExists, readFile } = fakeFs({});
  const result = validateIllustrations({
    moments,
    assetsDir: '/assets',
    strict: false,
    fileExists,
    readFile,
    approvedPalette,
  });
  assert.equal(result.passed, true);
  assert.deepEqual(result.missing, ['onboarding.svg']);
});

test('a missing illustration fails under --strict', () => {
  const moments = [{ name: 'onboarding', pair: false }];
  const { fileExists, readFile } = fakeFs({});
  const result = validateIllustrations({
    moments,
    assetsDir: '/assets',
    strict: true,
    fileExists,
    readFile,
    approvedPalette,
  });
  assert.equal(result.passed, false);
});

test('an off-palette color fails regardless of --strict', () => {
  const moments = [{ name: 'onboarding', pair: false }];
  const { fileExists, readFile } = fakeFs({
    '/assets/onboarding.svg': `<svg><path fill="${UNAPPROVED_HEX}" d="M0 0"/></svg>`,
  });
  const result = validateIllustrations({
    moments,
    assetsDir: '/assets',
    strict: false,
    fileExists,
    readFile,
    approvedPalette,
  });
  assert.equal(result.passed, false);
  assert.equal(result.offPalette.length, 1);
  assert.equal(result.offPalette[0].file, 'onboarding.svg');
  assert.deepEqual(result.offPalette[0].colors, [UNAPPROVED_HEX]);
});

test('milestone requires both personal and firm variants', () => {
  const moments = [{ name: 'milestone', pair: true }];
  const { fileExists, readFile } = fakeFs({
    '/assets/milestone-personal.svg': `<svg><path fill="${APPROVED_HEX}" d="M0 0"/></svg>`,
    // milestone-firm.svg intentionally absent
  });
  const result = validateIllustrations({
    moments,
    assetsDir: '/assets',
    strict: true,
    fileExists,
    readFile,
    approvedPalette,
  });
  assert.equal(result.passed, false);
  assert.deepEqual(result.missing, ['milestone-firm.svg']);
  assert.ok(result.ok.includes('milestone-personal.svg'));
});

test('the real MOMENTS manifest matches the briefs: 5 MUT-345 + 6 MUT-558 + 17 scenes and 11 -rtl (2026-11-27) + 4 MUT-665 glyphs with -rtl', () => {
  const totalFiles = MOMENTS.flatMap(expectedFilenames).length;
  assert.equal(totalFiles, 11 + 17 + 11 + 8);
});

test('MUT-665: the statement layout glyphs, quiet and selected, each ship -rtl', () => {
  const byName = Object.fromEntries(MOMENTS.map((m) => [m.name, m]));
  for (const name of ['statement-layout-client', 'statement-layout-client-selected', 'statement-layout-accountant', 'statement-layout-accountant-selected']) {
    assert.equal(byName[name]?.rtl, true, `${name} ships -rtl`);
    assert.equal(byName[name]?.tier, 'minimal', `${name} is still`);
  }
});

test('MUT-350: every moment is classified grand or minimal', () => {
  for (const moment of MOMENTS) {
    assert.ok(
      ['grand', 'minimal'].includes(moment.tier),
      `${moment.name} has no valid tier (got ${JSON.stringify(moment.tier)})`,
    );
  }
});
