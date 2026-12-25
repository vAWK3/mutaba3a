import { engineConformance } from '../contract/__tests__/conformance.js';
import { harness } from './harness.js';

engineConformance((start) => harness(start).adapter);
