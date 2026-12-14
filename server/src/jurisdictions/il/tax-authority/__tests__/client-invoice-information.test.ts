import { describe, expect, it } from 'vitest';
import { HttpTaxAuthorityClient } from '../client.js';

/** MUT-574: the Invoice Information service (invoice-information_v1.json / _v2.json) against a stubbed fetch. */
function client(answer: (url: string, init: RequestInit) => Response | Promise<Response>, path?: string) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return answer(url, init);
  }) as unknown as typeof fetch;
  const c = new HttpTaxAuthorityClient({ environment: 'sandbox', baseUrl: 'https://openapi.taxes.gov.il/shaam/tsandbox', filesBaseUrl: 'https://ita-api.taxes.gov.il/shaam/tsandbox', clientId: 'cid', clientSecret: 'csecret', redirectUri: 'http://localhost:8787/cb', scope: 'invoices_scope', timeoutMs: 1000, fetch: fetcher, ...(path ? { invoiceInformationPath: path } : {}) });
  return { c, calls };
}
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const bodyOf = (init: RequestInit) => JSON.parse(String(init.body)) as Record<string, unknown>;

const V1_DETAILS = {
  Status: 200,
  Message: [
    {
      Invoice_Type: 305,
      Vat_Number: 777777715,
      Invoice_Reference_Number: '1043',
      Customer_VAT_Number: 199999996,
      Customer_Name: 'בדיקה',
      Invoice_Date: '2026-12-13',
      Invoice_Issuance_Date: '2026-12-13',
      Amount_Before_Discount: 6000,
      Discount: 0,
      Payment_Amount: 6000,
      VAT_Amount: 1080,
      Payment_Amount_Including_VAT: 7080,
    },
  ],
};

describe('HttpTaxAuthorityClient: invoice details (MUT-574)', () => {
  it('posts v1 PascalCase to /invoice-information/v1/details with the Bearer token, no supplier unless given', async () => {
    const { c, calls } = client(() => reply(V1_DETAILS));
    const answer = await c.invoiceDetails('tok', { customerVatNumber: 199999996, confirmationNumber: '245024664' });
    expect(calls[0]!.url).toBe('https://openapi.taxes.gov.il/shaam/tsandbox/invoice-information/v1/details');
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
    expect(bodyOf(calls[0]!.init)).toEqual({ Customer_VAT_Number: 199999996, Confirmation_Number: '245024664' });
    expect(answer).toEqual({
      kind: 'found',
      invoice: { invoiceType: 305, vatNumber: 777777715, referenceNumber: '1043', customerVatNumber: 199999996, customerName: 'בדיקה', invoiceDate: '2026-12-13', amountBeforeDiscount: 6000, discount: 0, paymentAmount: 6000, vatAmount: 1080, paymentAmountIncludingVat: 7080 },
    });
    await c.invoiceDetails('tok', { customerVatNumber: 199999996, confirmationNumber: '245024664', vatNumber: 777777715 });
    expect(bodyOf(calls[1]!.init)).toMatchObject({ Vat_Number: 777777715 });
  });

  it('reads the v2 shape too (snake_case, message as one object) on the v2 path', async () => {
    const { c, calls } = client(() => reply({ status: 200, message: { invoice_type: 320, vat_number: 777777715, invoice_reference_number: '7', customer_vat_number: 199999988, invoice_date: '2026-12-01', payment_amount: 100.5, vat_amount: 18.09, payment_amount_including_vat: 118.59 } }), '/invoice-information/v2');
    const answer = await c.invoiceDetails('tok', { customerVatNumber: 199999988, confirmationNumber: '1', vatNumber: 777777715 });
    expect(calls[0]!.url).toBe('https://openapi.taxes.gov.il/shaam/tsandbox/invoice-information/v2/details');
    expect(bodyOf(calls[0]!.init)).toEqual({ customer_vat_number: 199999988, confirmation_number: '1', vat_number: 777777715 });
    expect(answer).toMatchObject({ kind: 'found', invoice: { invoiceType: 320, paymentAmount: 100.5, vatAmount: 18.09, paymentAmountIncludingVat: 118.59, customerName: null } });
  });

  it('a 200 that asks for the supplier VAT number is needs_supplier', async () => {
    const { c } = client(() => reply({ Status: 200, Message: 'For correct information please send VAT number.' }));
    expect(await c.invoiceDetails('tok', { customerVatNumber: 199999996, confirmationNumber: '1' })).toEqual({ kind: 'needs_supplier' });
  });

  it('cannot-retrieve, 404 and 422 are not_found; 401/403 unauthorized; 406, 5xx and network unavailable', async () => {
    expect(await client(() => reply({ status: 400, message: 'Cannot retrieve information' }, 400)).c.invoiceDetails('t', { customerVatNumber: 1, confirmationNumber: '1' })).toEqual({ kind: 'not_found', status: 400, message: 'Cannot retrieve information' });
    expect((await client(() => reply({}, 404)).c.invoiceDetails('t', { customerVatNumber: 1, confirmationNumber: '1' })).kind).toBe('not_found');
    expect((await client(() => reply({}, 422)).c.invoiceDetails('t', { customerVatNumber: 1, confirmationNumber: '1' })).kind).toBe('not_found');
    expect(await client(() => reply({}, 401)).c.invoiceDetails('t', { customerVatNumber: 1, confirmationNumber: '1' })).toEqual({ kind: 'unauthorized' });
    expect(await client(() => reply({}, 403)).c.invoiceDetails('t', { customerVatNumber: 1, confirmationNumber: '1' })).toEqual({ kind: 'unauthorized' });
    expect(await client(() => reply({ status: 406, message: 'Not Acceptable', error_id: 'x' }, 406)).c.invoiceDetails('t', { customerVatNumber: 1, confirmationNumber: '1' })).toEqual({ kind: 'unavailable', status: 406, message: 'Not Acceptable' });
    expect((await client(() => reply({}, 500)).c.invoiceDetails('t', { customerVatNumber: 1, confirmationNumber: '1' })).kind).toBe('unavailable');
    expect(await client(() => Promise.reject(new Error('socket'))).c.invoiceDetails('t', { customerVatNumber: 1, confirmationNumber: '1' })).toEqual({ kind: 'unavailable', status: null, message: null });
  });

  it('a 200 with an empty list, or more than one invoice, is not_found', async () => {
    expect((await client(() => reply({ Status: 200, Message: [] })).c.invoiceDetails('t', { customerVatNumber: 1, confirmationNumber: '1' })).kind).toBe('not_found');
    expect((await client(() => reply({ Status: 200, Message: [V1_DETAILS.Message[0], V1_DETAILS.Message[0]] })).c.invoiceDetails('t', { customerVatNumber: 1, confirmationNumber: '1' })).kind).toBe('not_found');
  });
});

describe('HttpTaxAuthorityClient: confirmation number for details (MUT-574)', () => {
  it('posts the details and reads the number back', async () => {
    const { c, calls } = client(() => reply({ Status: 200, Message: 'Invoice confirmation number for the received data is: 20230612083713682163010592', Confirmation_Number: '20230612083713682163010592' }));
    const answer = await c.confirmationNumberFor('tok', { customerVatNumber: 199999996, vatNumber: 777777715, paymentAmount: 500, vatAmount: 85, invoiceDate: '2026-12-13', invoiceReferenceNumber: '1043' });
    expect(calls[0]!.url).toBe('https://openapi.taxes.gov.il/shaam/tsandbox/invoice-information/v1/confirmationNumber');
    expect(bodyOf(calls[0]!.init)).toEqual({ Customer_VAT_Number: 199999996, Vat_Number: 777777715, Payment_Amount: 500, VAT_Amount: 85, Invoice_Date: '2026-12-13', Invoice_Reference_Number: '1043' });
    expect(answer).toEqual({ kind: 'found', confirmationNumber: '20230612083713682163010592' });
  });

  it('a 400 with confirmation_number 0, or more than one invoice, is not_found', async () => {
    const { c } = client(() => reply({ status: 400, message: 'Cannot retrieve information', confirmation_number: 0 }, 400));
    expect((await c.confirmationNumberFor('t', { customerVatNumber: 1, vatNumber: 2, paymentAmount: 1, vatAmount: 0, invoiceDate: '2026-01-01', invoiceReferenceNumber: '1' })).kind).toBe('not_found');
    const many = client(() => reply({ Status: 200, Message: 'More than one invoice was found, Cannot retrieve information.' }));
    expect((await many.c.confirmationNumberFor('t', { customerVatNumber: 1, vatNumber: 2, paymentAmount: 1, vatAmount: 0, invoiceDate: '2026-01-01', invoiceReferenceNumber: '1' })).kind).toBe('not_found');
  });
});
