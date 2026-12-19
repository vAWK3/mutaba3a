/**
 * The website home's Hebrew dictionary (MUT-2262), one JSON file per feature like en/ and ar/. A partial set: only the
 * keys the home page renders (landing.*, minus the legal pages, which stay Arabic and English, and the few common,
 * clients and transactions keys its mocks read). Draft until Basel approves the Hebrew.
 */
import { composeDictionary } from '../compose';
import common from './common.json';
import transactions from './transactions.json';
import clients from './clients.json';
import landing from './landing.json';

export const PARTS = {
  common,
  transactions,
  clients,
  landing,
};

const he = composeDictionary(PARTS);

export default he;
