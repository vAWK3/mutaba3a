/** MUT-2106 (ADR-700 d2): the layout core every MTB3A PDF draws through (issued documents, statements, the add-on). */
export { cmToPt, PAGE_SIZES, ptToCm, PT_PER_CM, type PageSize } from './geometry.js';
export { chainsFor, FAMILY_CHAINS, type FontChains, type LayoutLanguage } from './fonts.js';
export { nativeLayoutOf, nativePageLayout, NATIVE_LAYOUTS, type NativeLayout, type NativeStyle } from './native.js';
export { HEADING_FACTORS, resolveLayout, scaled, type ResolvedLayout } from './resolve.js';
