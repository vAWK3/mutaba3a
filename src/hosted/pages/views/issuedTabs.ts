/**
 * MUT-570: Documents' tabs where issuing is on: Issued, To issue (MUT-660) and Files. MUT-1296: no To issue while the
 * profile issues its invoices in another system (`toIssue: false`).
 */
export function documentTabs(profileId: string, t: (key: string) => string, options: { toIssue?: boolean } = {}) {
  const toIssue = options.toIssue ?? true;
  return {
    label: t('hosted.issue.tabsLabel'),
    tabs: [
      { to: `/p/${profileId}/documents/issued`, label: t('hosted.issue.tabIssued') },
      ...(toIssue ? [{ to: `/p/${profileId}/documents/to-issue`, label: t('hosted.documentsDue.tab') }] : []),
      { to: `/p/${profileId}/documents`, label: t('hosted.issue.tabFiles'), exact: true },
    ],
  };
}
