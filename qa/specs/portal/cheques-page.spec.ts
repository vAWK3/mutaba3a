import { test, expect } from '../../support/qa';
import { OFFICE_A, office } from '../../support/portal';
import { FakeApi, daysAfter, todayInJerusalem } from '../../support/portalApi';
import type { StubCheque } from '../../support/chequesStub';

/** MUT-2549: the Cheques page of the new navigation (portal_nav): both lists, a record and its step. */

const TODAY = todayInJerusalem();
const row = (over: Partial<StubCheque> & Pick<StubCheque, 'id' | 'number' | 'state' | 'clientName'>): StubCheque => ({
  direction: 'RECEIVED', paymentId: null, bankCode: '10', branch: '912', account: '165521', amount: '4000.00', currency: 'ILS', drawerName: over.clientName, maturityOn: daysAfter(TODAY, 4), version: 1, ...over,
});

test('cheques from customers and to suppliers are one page, and a record marks a cheque deposited', { tag: '@portal.cheques.one-page' }, async ({ page, step }) => {
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    clients: 2,
    extraFeatures: ['portal_nav'],
    cheques: {
      rows: [
        row({ id: 'ccc10000-0000-4000-8000-000000000001', number: '1182', state: 'IN_HAND', clientName: 'Hadad Farm' }),
        row({ id: 'ccc10000-0000-4000-8000-000000000002', number: '0042', state: 'ISSUED', clientName: 'Gulf Feed', direction: 'ISSUED', drawerName: null, payeeName: 'Gulf Feed' }),
      ],
    },
  });

  await step('Open Cheques and see the list from customers', async () => {
    await api.open(page, `/p/${OFFICE_A}/cheques`);
    await expect(page.getByRole('table', { name: 'Cheques' })).toContainText('Hadad Farm');
    await expect(page.getByTestId('cheque-totals')).toContainText('in hand');
  });

  await step('Open the cheque and press Mark deposited', async () => {
    await page.getByRole('table', { name: 'Cheques' }).getByText('Hadad Farm').click();
    await page.getByTestId('cheque-record-deposit').click();
    await expect(page.getByTestId('cheque-record')).toContainText('Deposited');
    await page.getByRole('button', { name: 'Close' }).first().click();
  });

  await step('Choose To suppliers', async () => {
    await page.getByRole('tab', { name: 'To suppliers' }).click();
    await expect(page.getByRole('table', { name: 'Cheques' })).toContainText('Gulf Feed');
  });

  await step('The old To clear address opens the list to suppliers', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses?view=clear`);
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/cheques\\?list=to`));
  });
});
