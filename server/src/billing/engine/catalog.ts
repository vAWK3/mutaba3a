import catalogFile from './contract/catalog.json' with { type: 'json' };
import { catalogSchema, type Catalog } from './contract/catalog.schema.js';
import jurisdictionsFile from './contract/jurisdictions.json' with { type: 'json' };
import { jurisdictionTable, type JurisdictionTable } from './contract/jurisdictions.js';

/** What Barmajiyat sells and for how much: the platform's catalog, vendored (`npm run billing:vendor`). One that breaks its schema stops the server. */
export const SUITE_CATALOG: Catalog = catalogSchema.parse(catalogFile);

/** BAR-219: who collects, sells and invoices, in which currency and with which tax, by the country a bill is made out in. Vendored with it. */
export const SUITE_JURISDICTIONS: JurisdictionTable = jurisdictionTable().parse(jurisdictionsFile);
