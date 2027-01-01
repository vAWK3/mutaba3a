import { describe } from 'vitest';
import { engineConformance } from '../contract/__tests__/conformance.js';
import { harness } from './harness.js';

describe('Israel’s VAT on', () => engineConformance((start) => harness(start).adapter));
describe('every tax off, as it is today', () => engineConformance((start) => harness(start, { vat: {} }).adapter, { vat: 0 }));
