import { isolated, sideOf } from './bidi.js';
import type { Filled, Words } from './types.js';

const parts = (w: Words): Filled => (typeof w === 'string' ? [{ literal: w }] : w);
/** For the plain-text mail: each value keeps its own direction. */
export const plain = (w: Words): string => parts(w).map((p) => ('literal' in p ? p.literal : isolated(p.value, p.ltr))).join('');
export const bare = (w: Words): string => parts(w).map((p) => ('literal' in p ? p.literal : p.value)).join('');
/** A value an app puts in a sentence (a name, a number, a matter's title), with its own direction. */
export const value = (v: string): Filled[number] => ({ value: v, ltr: sideOf(v) === 'ltr' });
