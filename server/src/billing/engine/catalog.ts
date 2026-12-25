import catalogFile from './contract/catalog.json' with { type: 'json' };
import { catalogSchema, type Catalog } from './contract/catalog.schema.js';

/** What Barmajiyat sells and for how much: the platform's catalog, vendored (`npm run billing:vendor`). One that breaks its schema stops the server. */
export const SUITE_CATALOG: Catalog = catalogSchema.parse(catalogFile);
