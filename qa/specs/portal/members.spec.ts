import { test, expect } from '../../support/qa';
import { expectNoHorizontalOverflow } from '../../support/brand';
import { QA_TERMS_VERSION } from '../../support/portal';
import { INVITATION_ID, INVITEE_FIRM, INVITE_TOKEN, FIRM, LINA, MembersApi, NADA, OMAR, RANA, SAMI } from '../../support/membersApi';

/**
 * MUT-1130 (MUT-298 ux §3.1): Firm › Members and "Join {firm}?", over MUT-306's routes in an in-memory API.
 */

const PHONE = { width: 375, height: 812 };
const PASSWORD = 'a long enough passphrase';

test('An owner invites a submitter, and the pending row shows its expiry, Resend and Revoke', { tag: '@portal.members.invite' }, async ({ page, step }) => {
  const api = new MembersApi({ rows: [RANA, SAMI] });

  await step('Open Firm and press Invite', async () => {
    await api.open(page, `/p/${FIRM}/firm`);
    await expect(page.getByRole('heading', { level: 1, name: 'Team' })).toBeVisible();
    await page.getByRole('button', { name: 'Invite' }).click();
  });

  await step('Send an invitation as a submitter', async () => {
    const drawer = page.getByRole('dialog', { name: 'Invite' });
    await drawer.getByLabel('Email').fill('maya@ledger.co');
    await expect(drawer.getByRole('radio', { name: 'Submitter' })).toBeChecked();
    await drawer.getByRole('button', { name: 'Send invitation' }).click();
    await expect(drawer.getByText(/Invitation sent to .*maya@ledger\.co/)).toBeVisible();
    expect(api.calls('POST', '/v1/members/invitations')[0]!.body).toMatchObject({ email: 'maya@ledger.co', role: 'SUBMITTER' });
    await drawer.getByRole('button', { name: 'Done' }).click();
  });

  await step('The pending row shows when it expires, with Resend and Revoke', async () => {
    const row = page.getByRole('listitem').filter({ hasText: 'maya@ledger.co' });
    await expect(row.getByText(/^Invited · expires/)).toBeVisible();
    await expect(row.getByRole('button', { name: 'Resend' })).toBeVisible();
    await expect(row.getByRole('button', { name: 'Revoke' })).toBeVisible();
  });

  await step('Open it in Arabic at 375 px', async () => {
    await page.setViewportSize(PHONE);
    await api.open(page, `/p/${FIRM}/firm`, 'ar');
    await expect(page.getByRole('heading', { level: 1, name: 'الفريق' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByText(/^مدعوّ · تنتهي/)).toBeVisible();
    await expectNoHorizontalOverflow(page, 'Firm members, Arabic, 375');
  });
});

test('An invitee sets a password, sees "Join {firm}?", and joins on Expenses', { tag: '@portal.members.accept' }, async ({ page, step }) => {
  const api = new MembersApi({ viewer: 'invitee', signedIn: false, newAccount: true });

  await step('Open the link: the address is fixed and the question is asked', async () => {
    await api.open(page, `/firm-invite#${INVITE_TOKEN}`);
    await expect(page.getByRole('heading', { name: 'Join Haddad & Partners?' })).toBeVisible();
    await expect(page.getByLabel('Email')).toHaveValue('s•••@khoury-cpa.com');
    await expect(page).toHaveURL(/\/firm-invite$/);
  });

  await step('Set a password and continue', async () => {
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('checkbox', { name: /terms/i }).check();
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByRole('button', { name: 'Join' })).toBeVisible();
    expect(api.calls('POST', '/v1/invitations/redeem')[0]!.body).toMatchObject({ token: INVITE_TOKEN, password: PASSWORD, acceptedTermsVersion: QA_TERMS_VERSION });
  });

  await step('Join: a submitter lands on Expenses in the firm', async () => {
    await page.getByRole('button', { name: 'Join' }).click();
    await expect(page).toHaveURL(new RegExp(`/p/${INVITEE_FIRM}/expenses$`));
    expect(api.calls('POST', `/v1/invitations/${INVITATION_ID}/accept`)).toHaveLength(1);
  });

  await step('An expired, a used and a withdrawn link each say so', async () => {
    const sentences = { expired: 'This invitation has expired. Ask for a new one.', used: 'This invitation was already used.', revoked: 'This invitation was withdrawn.' } as const;
    for (const state of ['expired', 'used', 'revoked'] as const) {
      await page.goto('about:blank');
      await new MembersApi({ viewer: 'invitee', signedIn: false, dead: state }).open(page, `/firm-invite#${INVITE_TOKEN}`);
      await expect(page.getByRole('heading', { name: sentences[state] })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Join' })).toHaveCount(0);
    }
  });

  await step('Open the question in Arabic at 375 px', async () => {
    await page.setViewportSize(PHONE);
    await page.goto('about:blank');
    await new MembersApi({ viewer: 'invitee', signedIn: false }).open(page, `/firm-invite#${INVITE_TOKEN}`, 'ar');
    await expect(page.getByRole('heading', { name: /الانضمام إلى/ })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expectNoHorizontalOverflow(page, 'Join firm, Arabic, 375');
  });
});

test('A role changes on select with Undo, and Remove asks in place', { tag: '@portal.members.role-change' }, async ({ page, step }) => {
  const api = new MembersApi({ rows: [RANA, SAMI, LINA] });

  await step('Change a submitter to Bookkeeper; it saves at once', async () => {
    await api.open(page, `/p/${FIRM}/firm`);
    const row = page.getByRole('listitem').filter({ hasText: 'Sami Khoury' });
    await row.getByRole('combobox', { name: 'Role' }).selectOption('BOOKKEEPER');
    await expect(page.getByText('Saved')).toBeVisible();
    expect(api.calls('PATCH', '/v1/members/u-sami')[0]!.body).toEqual({ role: 'BOOKKEEPER' });
  });

  await step('Undo puts the old role back', async () => {
    await page.getByRole('button', { name: 'Undo' }).click();
    const row = page.getByRole('listitem').filter({ hasText: 'Sami Khoury' });
    await expect(row.getByRole('combobox', { name: 'Role' })).toHaveValue('SUBMITTER');
    expect(api.calls('PATCH', '/v1/members/u-sami').map((c) => c.body)).toEqual([{ role: 'BOOKKEEPER' }, { role: 'SUBMITTER' }]);
  });

  await step('Remove asks in place, then the row is gone', async () => {
    const row = page.getByRole('listitem').filter({ hasText: 'Lina Nasser' });
    await row.getByRole('button', { name: 'Remove' }).click();
    await expect(row.getByText('Remove Lina Nasser?')).toBeVisible();
    await row.getByRole('button', { name: 'Remove' }).click();
    await expect(page.getByText('Lina Nasser')).toHaveCount(0);
    expect(api.calls('DELETE', '/v1/members/u-lina')).toHaveLength(1);
  });
});

test('Somebody on the Barmajiyat team takes a role in the list, with Undo', { tag: '@portal.members.team-role' }, async ({ page, step }) => {
  const api = new MembersApi({ rows: [RANA, { name: 'Nour Aziz', role: 'SUBMITTER', userId: 'u-nour', noAccess: true }, { name: 'Tala Said', role: 'SUBMITTER', noAccess: true }] });
  const nour = page.getByRole('listitem').filter({ hasText: 'Nour Aziz' });

  await step('Nour reads No access in MTB3A; Tala has not signed in yet and has no role list', async () => {
    await api.open(page, `/p/${FIRM}/firm`);
    await expect(nour.getByRole('combobox', { name: 'Role' })).toHaveValue('');
    const tala = page.getByRole('listitem').filter({ hasText: 'Tala Said' });
    await expect(tala.getByText("hasn't signed in yet")).toBeVisible();
    await expect(tala.getByRole('combobox')).toHaveCount(0);
  });

  await step('Choose Bookkeeper; it saves at once', async () => {
    await nour.getByRole('combobox', { name: 'Role' }).selectOption('BOOKKEEPER');
    await expect(page.getByText('Saved')).toBeVisible();
    expect(api.calls('POST', '/v1/members')[0]!.body).toEqual({ userId: 'u-nour', role: 'BOOKKEEPER' });
  });

  await step('Undo takes the role back, and Nour is still in the list', async () => {
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(nour.getByRole('combobox', { name: 'Role' })).toHaveValue('');
    expect(api.calls('DELETE', '/v1/members/u-nour')).toHaveLength(1);
  });
});

// MUT-2634: people aren't counted on a paid plan.
test('With 5 staff the owner can still invite, and no number of people shows', { tag: '@portal.members.seat-limit' }, async ({ page, step }) => {
  const api = new MembersApi({ rows: [RANA, SAMI, LINA, OMAR, NADA, { name: 'maya@ledger.co', role: 'SUBMITTER', invitationId: 'i-0', expiresAt: new Date(Date.now() + 5 * 86_400_000).toISOString() }] });

  await step('No count shows, and Invite opens the form', async () => {
    await api.open(page, `/p/${FIRM}/firm`);
    await expect(page.getByRole('button', { name: 'Invite' })).toBeVisible();
    await expect(page.getByText(/\d+ of \d+/)).toHaveCount(0);
    await page.getByRole('button', { name: 'Invite' }).click();
    const drawer = page.getByRole('dialog', { name: 'Invite' });
    await expect(drawer.getByLabel('Email')).toBeVisible();
    await expect(drawer.getByText(/Limit reached/)).toHaveCount(0);
  });
});

test("The last owner's role and Remove are off, and a bookkeeper reads the list without controls", { tag: '@portal.members.last-owner' }, async ({ page, step }) => {
  await step('The only owner reads "Last owner" with the role off and no Remove', async () => {
    await new MembersApi({ rows: [RANA, SAMI] }).open(page, `/p/${FIRM}/firm`);
    const own = page.getByRole('listitem').filter({ hasText: 'Rana Haddad' });
    await expect(own.getByText('Last owner')).toBeVisible();
    await expect(own.getByRole('combobox', { name: 'Role' })).toBeDisabled();
    await expect(own.getByRole('button')).toHaveCount(0);
  });

  await step('A bookkeeper sees the list with no Invite, role select or Remove', async () => {
    await page.goto('about:blank');
    await new MembersApi({ viewer: 'BOOKKEEPER', rows: [{ ...RANA, you: false }, SAMI, LINA] }).open(page, `/p/${FIRM}/firm`);
    await expect(page.getByText('Sami Khoury')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Invite' })).toHaveCount(0);
    await expect(page.getByRole('combobox')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Remove' })).toHaveCount(0);
  });
});

test('A Malafat business has one Team page, which says it is managed there', { tag: '@portal.members.one-team-card' }, async ({ page, step }) => {
  const api = new MembersApi({ managed: true });

  await step('Open the old Members address: Team opens', async () => {
    await api.open(page, `/p/${FIRM}/profiles/${FIRM}/members`);
    await expect(page).toHaveURL(new RegExp(`/p/${FIRM}/firm$`));
    await expect(page.getByRole('heading', { level: 1, name: 'Team' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Members' })).toHaveCount(0);
  });

  await step('It says where it is managed, with each seat, and nothing to change', async () => {
    await expect(page.getByText("This office's name and members are managed in Malafat.")).toBeVisible();
    await expect(page.getByRole('listitem').filter({ hasText: 'Rana Haddad' }).getByText('Partner')).toBeVisible();
    await expect(page.getByRole('listitem').filter({ hasText: 'omar@haddad.law' }).getByText("Intern · hasn't signed in yet")).toBeVisible();
    await expect(page.getByRole('button', { name: 'Invite' })).toHaveCount(0);
    await expect(page.getByRole('combobox')).toHaveCount(0);
  });

  await step('Open it in Arabic at 375 px', async () => {
    await page.setViewportSize(PHONE);
    await api.open(page, `/p/${FIRM}/firm`, 'ar');
    await expect(page.getByRole('heading', { level: 1, name: 'الفريق' })).toBeVisible();
    await expect(page.getByText('اسم هذا المكتب وأعضاؤه يُدارون في Malafat.')).toBeVisible();
    await expectNoHorizontalOverflow(page, 'Team managed in Malafat, Arabic, 375');
  });
});

// MUT-2781 (ADR-835): a former member is announced in the same drawer; only the role picked now is given.
test('Inviting a former bookkeeper says what they had, and sends on the second press', { tag: '@portal.members.invite-again' }, async ({ page, step }) => {
  const api = new MembersApi({ rows: [RANA, SAMI], former: { 'maya@ledger.co': { role: 'BOOKKEEPER', from: '2026-03-02T09:00:00.000Z', until: '2026-09-14T09:00:00.000Z' } } });
  const drawer = page.getByRole('dialog', { name: 'Invite' });

  await step('Invite the former bookkeeper as a submitter: the drawer says what they had, and nothing is sent', async () => {
    await api.open(page, `/p/${FIRM}/firm`);
    await page.getByRole('button', { name: 'Invite' }).click();
    await drawer.getByLabel('Email').fill('maya@ledger.co');
    await drawer.getByRole('button', { name: 'Send invitation' }).click();
    const notice = drawer.getByTestId('earlier-access');
    await expect(notice).toContainText('Here before as Bookkeeper: ');
    await expect(notice).toContainText('This role sees only their own expenses, earlier ones included.');
  });

  await step('Pick Bookkeeper: the notice follows the role being given', async () => {
    await drawer.getByRole('radio', { name: 'Bookkeeper' }).click();
    await expect(drawer.getByTestId('earlier-access')).toContainText('This role sees the whole business, earlier records included.');
  });

  await step('Send again: the invitation goes with the new role only', async () => {
    await drawer.getByRole('button', { name: 'Send invitation' }).click();
    await expect(drawer.getByText(/Invitation sent to .*maya@ledger\.co/)).toBeVisible();
    expect(api.calls('POST', '/v1/members/invitations').map((c) => c.body)).toMatchObject([{ earlierAccess: 'ASK' }, { role: 'BOOKKEEPER', earlierAccess: 'NEW_ONLY' }]);
  });

  await step('In Arabic at 375 px the notice reads right to left', async () => {
    await page.setViewportSize(PHONE);
    await api.open(page, `/p/${FIRM}/firm`, 'ar');
    await page.getByRole('button', { name: 'دعوة' }).click();
    const arabic = page.getByRole('dialog');
    await arabic.getByRole('textbox').fill('maya@ledger.co');
    await arabic.getByRole('button', { name: 'إرسال الدعوة' }).click();
    await expect(arabic.getByTestId('earlier-access')).toContainText('انضمام سابق بدور');
    await expectNoHorizontalOverflow(page, 'Former member notice, Arabic, 375');
  });
});
