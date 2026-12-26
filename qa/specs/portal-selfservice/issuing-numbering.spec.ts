import { test, expect } from '../../support/qa';
import { chooseLanguage } from '../../support/selfService';
import { connectMalafat, malafatAs, malafatSeat, malafatSetupWrites, startMalafatSignIn } from '../../support/malafat';

/**
 * MUT-2601: the call Malafat's Numbering card makes (PUT /v1/issuing/starting-numbers/{docType}, delegated token and
 * step-up) on the live dev API, read back with the Partner's own session, which is what the portal and the phone read.
 * Needs the API started with QA_MALAFAT_FIRM_ISSUING=true (support/selfservice-live.mjs).
 */
test('A number saved from Malafat answers the numbering question, and issuing works', { tag: '@portal-selfservice.issuing-api.numbering-from-malafat' }, async ({ page, step }) => {
  await chooseLanguage(page, 'en');
  const person = await malafatSeat('PARTNER', 'numbering');
  await malafatAs(page, person);
  await startMalafatSignIn(page);
  await page.getByRole('checkbox', { name: /terms of service/ }).check();
  await page.getByRole('button', { name: 'Create account and continue' }).click();
  await expect(page).toHaveURL(/\/p\/[0-9a-f-]{36}/);

  const origin = new URL(page.url()).origin;
  const session = { origin, 'x-mutaba3a-profile': person.organizationId };
  const me = (await (await page.request.get('/v1/me')).json()) as { user: { id: string } };
  const setup = async () => (await (await page.request.get('/v1/issuing/setup', { headers: session })).json()) as { canIssue: boolean; missing: string[] };
  let fromMalafat!: () => Record<string, string>;
  // Malafat's server sends its delegated token and no MTB3A cookie; `page.request` would add the person's (refused).
  const malafatPut = (path: string, data: unknown) => fetch(`${origin}${path}`, { method: 'PUT', headers: { 'content-type': 'application/json', ...fromMalafat() }, body: JSON.stringify(data) });

  await step('A Partner of a Malafat firm saves the business items from Malafat and the address in MTB3A, not the numbering', async () => {
    fromMalafat = await malafatSetupWrites(await connectMalafat(page), me.user.id);
    const saved = await malafatPut('/v1/issuer', { legalName: 'Sader Law Office', vatId: '123456782', dealerType: 'COMPANY' });
    expect(saved.status, await saved.text()).toBe(200);
    const current = (await (await page.request.get('/v1/issuer', { headers: session })).json()) as { version: number };
    const branded = await page.request.put('/v1/issuer', { headers: { ...session, 'if-match': String(current.version) }, data: { legalName: 'Sader Law Office', vatId: '123456782', dealerType: 'COMPANY', address: 'Main St 1', city: 'Nazareth', phone: '0501234567' } });
    expect(branded.status(), await branded.text()).toBe(200);
    expect((await setup()).missing).toContain('NUMBERING');
  });

  await step('Malafat saves the next payment request number, the call its Numbering card makes', async () => {
    const saved = await malafatPut('/v1/issuing/starting-numbers/PAYMENT_REQUEST', { start: 41 });
    expect(saved.status, await saved.text()).toBe(200);
  });

  await step('Read the invoicing setup as the portal and the phone do', async () => {
    expect(await setup()).toMatchObject({ canIssue: true, missing: [] });
  });
});
