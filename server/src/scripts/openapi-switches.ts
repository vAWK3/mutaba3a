/**
 * MUT-2421: the contract documents what a server can send with every switch on, so the portal and phone types know the
 * codes before the switch does. Imported before anything else, because money.ts reads the switch as it loads.
 */
process.env.MORE_CURRENCIES = 'true';
