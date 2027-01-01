import { inRuns, sideOf } from './bidi.js';
import type { Words } from './types.js';

/** The only way a value or an author's word gets into html. */
export const escaped = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** Words with their Latin runs apart: Outlook for Windows turns them around inside right-to-left text. */
export const words = (s: string): string => inRuns(s).map((r) => { const t = escaped(r.text).replace(/\n/g, '<br>'); return r.ltr ? `<span dir="ltr">${t}</span>` : t; }).join('');
/** Each value says its direction outright; not every mail app knows `auto`. */
export const html = (f: Words): string => (typeof f === 'string' ? words(f) : f.map((p) => ('literal' in p ? words(p.literal) : `<span dir="${p.ltr ? 'ltr' : sideOf(p.value)}">${words(p.value)}</span>`)).join(''));
