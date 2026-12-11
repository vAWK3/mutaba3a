/**
 * MUT-1593: the documents list's last URL state, kept in this tab so the deep-link page's back link returns to the list
 * with its filters (not a fixed `view=documents`). Storage can be blocked (private window): then it is just the default.
 */
const KEY = (profileId: string) => `mtb3a.documents-list.${profileId}`;

export function rememberDocumentsList(profileId: string, search: Record<string, unknown>): void {
  try {
    window.sessionStorage.setItem(KEY(profileId), JSON.stringify(search));
  } catch {
    // Nothing else depends on it.
  }
}

export function lastDocumentsList(profileId: string): Record<string, unknown> {
  try {
    const raw = window.sessionStorage.getItem(KEY(profileId));
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
