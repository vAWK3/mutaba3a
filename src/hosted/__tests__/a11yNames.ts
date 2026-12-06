import { computeAccessibleName } from 'dom-accessibility-api';

/**
 * MUT-895: the form controls under `root` that a screen reader would announce without a name: every input, select
 * and textarea a person can reach (not hidden, not a file picker behind a button). A label tied by `htmlFor`/`id`,
 * a wrapping `<label>`, `aria-label` or `aria-labelledby` all count. Returns a short description of each one.
 */
export function unnamedControls(root: ParentNode = document.body): string[] {
  const controls = Array.from(root.querySelectorAll<HTMLElement>('input, select, textarea'));
  return controls
    .filter((el) => !(el instanceof HTMLInputElement && (el.type === 'hidden' || el.type === 'file')))
    .filter((el) => !el.closest('[hidden], [aria-hidden="true"], [inert]'))
    .filter((el) => computeAccessibleName(el).trim() === '')
    .map((el) => `<${el.tagName.toLowerCase()}${el.id ? ` id="${el.id}"` : ''}${el.getAttribute('type') ? ` type="${el.getAttribute('type')}"` : ''}${el.getAttribute('placeholder') ? ` placeholder="${el.getAttribute('placeholder')}"` : ''}>`);
}
