/** MUT-1177: the name an issued document prints for its buyer; a walk-in with no name reads as the walk-in. */
export function buyerName(doc: { customer?: Record<string, unknown> | null }, walkInLabel: string): string {
  const name = doc.customer?.['name'];
  if (typeof name === 'string' && name) return name;
  return doc.customer?.['walkIn'] === true ? walkInLabel : '';
}
