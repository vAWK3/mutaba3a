import { test, expect } from '../../support/qa';
import { OFFICE_A } from '../../support/portal';
import { ClientBooksApi, LINA, RANA } from '../../support/clientBooksApi';
import { MessagesStub } from '../../support/messagesStub';

/**
 * MUT-982/983 (epic MUT-977, design A): the accountant's Messages tab and send drawer on MUT-980/981's routes, over the
 * in-memory API (qa/support/messagesStub.ts). Rana has every detail; Lina has no VAT due date.
 */

const LINA_ACTIVE = { ...LINA, status: 'active' as const, ownerName: 'Lina Sabbagh', entriesThisMonth: 4 };

test('Copy a ready-made template, add a chip, preview for a client and save a new version', { tag: '@portal.accountant-messages.templates-copy-edit' }, async ({ page, step }) => {
  const messages = new MessagesStub();
  const api = new ClientBooksApi({ clients: [RANA, LINA_ACTIVE], messages });

  await step('Open Client books › Messages › Ready-made and copy the receipts message', async () => {
    await api.open(page, `/p/${OFFICE_A}`);
    await page.getByRole('link', { name: 'Client books' }).click();
    await page.getByTestId('messages-tab-button').click();
    await page.getByTestId('msg-part-ready').click();
    await page.getByRole('button', { name: 'Copy' }).first().click();
    await expect(page.getByLabel('Text')).toBeVisible();
  });

  await step('Press the Client name chip: the text shows [Client name], never braces', async () => {
    const text = page.getByLabel('Text');
    await text.focus();
    await page.getByTestId('msg-chip-clientName').click();
    await expect(text).toHaveValue(/\[Client name\]/);
    await expect(text).not.toHaveValue(/\{\{/);
  });

  await step('Preview for Lina: the missing VAT due date is named and counted', async () => {
    await page.getByLabel('For client').selectOption({ label: 'Bakery' });
    await expect(page.getByTestId('msg-preview-missing')).toContainText('1 missing');
  });

  await step('Save: tokens go to the server with If-Match 1, and the editor shows Version 2', async () => {
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByTestId('msg-version')).toContainText('Version 2');
    const patch = api.log.find((call) => call.method === 'PATCH' && call.path.startsWith('/v1/clients/message-templates/'));
    expect(patch?.headers['if-match']).toBe('1');
    expect(JSON.stringify(patch?.body)).toContain('{{clientName}}');
  });
});
