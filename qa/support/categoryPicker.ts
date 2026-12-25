import type { Locator } from '@playwright/test';

/** Picks a category by its name, whether the field is the searchable picker (`category_setup`, on in production) or a plain list. */
export async function pickCategory(field: Locator, name: string): Promise<void> {
  if ((await field.evaluate((element) => element.tagName)) === 'SELECT') {
    await field.selectOption({ label: name });
    return;
  }
  await field.fill(name);
  // The picker's own row: a list's Category filter behind the drawer is a select, whose options answer to the same role.
  await field.page().getByRole('option', { name, exact: true }).and(field.page().locator('[role="option"]')).click();
}
