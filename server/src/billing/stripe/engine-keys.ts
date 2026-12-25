/** MUT-2571: what the billing engine (billing/engine) writes on its Stripe objects, apart from the SDK so the mirror can know them. */
/** On an invoice: the payment it is one try of. */
export const ENGINE_PAYMENT_KEY = 'barmajiyat_payment';
/** On a customer and a card page: the account. */
export const ENGINE_ACCOUNT_KEY = 'barmajiyat_account';
