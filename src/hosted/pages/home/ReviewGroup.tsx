import { Link } from '@tanstack/react-router';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { trackPortal } from '../../analytics/portalAnalytics';
import type { ReviewCounts, ReviewItem } from '../../api/client';
import { AGENT_APP, agentCount, chipLabel, chipOf, groupCounts, isAgentExpense, REVIEW_GROUPS, type ReviewGroupKey } from '../../data/reviewRows';
import { useReviewNewest } from '../../data/reviewQueries';
import { formatDay } from '../../format/dates';
import { AccountName } from '../../components/paymentAccounts/AccountName';
import { HomeGroup } from './HomeGroup';

/**
 * MUT-2135 (epic MUT-2085, `ux.md` 4.4): Home's To review, by what it is: expenses, income, income or expense?, statements.
 * A group at 0 is not drawn. Each: name · count, Show all, and the newest two rows with the first missing word and the day,
 * never an amount (home shows no totals). A row opens the review with that item. The rows load or fail on their own: the
 * group keeps its title and count either way.
 */
export function ReviewGroup({ profileId, counts, headingLevel = 2, bare = false }: { profileId: string; counts: ReviewCounts; headingLevel?: 2 | 3; bare?: boolean }) {
  const byGroup = groupCounts(counts);
  const agent = agentCount(counts);
  return (
    <>
      {counts.fromClaude && <FromClaudeGroup profileId={profileId} sent={counts.fromClaude} headingLevel={headingLevel} bare={bare} />}
      {agent > 0 && <AgentGroup profileId={profileId} count={agent} headingLevel={headingLevel} bare={bare} />}
      {REVIEW_GROUPS.filter((group) => byGroup[group] > 0).map((group) => (
        <ReviewKindGroup key={group} profileId={profileId} group={group} count={byGroup[group]} headingLevel={headingLevel} bare={bare} />
      ))}
    </>
  );
}

const opened = (group: ReviewGroupKey | 'agent' | 'claude') => () => void trackPortal('home_review_group_opened', { group });

/** MUT-1391: «From Claude · n rows to review», in every profile the rows touch: one set opens its rows, more open To review. */
function FromClaudeGroup({ profileId, sent, headingLevel, bare }: { profileId: string; sent: NonNullable<ReviewCounts['fromClaude']>; headingLevel: 2 | 3; bare: boolean }) {
  const { t } = useLanguage();
  const tp = useTp();
  const title = t('hosted.review.source.CLAUDE');
  const rows = tp('hosted.review.rowsToReview', sent.rows);
  const to = sent.reviews === 1 ? `/p/${profileId}/expenses/statements/${sent.reviewId}` : `/p/${profileId}/review`;
  return (
    <HomeGroup title={title} count={rows} countLabel={rows} headingLevel={headingLevel} bare={bare} seeAll={{ to, label: t('hosted.home.showAll'), name: title, onClick: opened('claude') }}>
      {null}
    </HomeGroup>
  );
}

/** MUT-2236 (ADR-708): «Expenses from Claude · n»: the agent's expenses waiting for the person, opening To review where the group is. */
function AgentGroup({ profileId, count, headingLevel, bare }: { profileId: string; count: number; headingLevel: 2 | 3; bare: boolean }) {
  const { t } = useLanguage();
  const title = t('hosted.review.agent.group', { app: AGENT_APP });
  return (
    <HomeGroup title={title} count={count} countLabel={String(count)} headingLevel={headingLevel} bare={bare} seeAll={{ to: `/p/${profileId}/review`, search: {}, label: t('hosted.home.showAll'), name: title, onClick: opened('agent') }}>
      {null}
    </HomeGroup>
  );
}

function ReviewKindGroup({ profileId, group, count, headingLevel, bare }: { profileId: string; group: ReviewGroupKey; count: number; headingLevel: 2 | 3; bare: boolean }) {
  const { t } = useLanguage();
  const newest = useReviewNewest(profileId, group, true);
  const title = t(`hosted.review.groups.${group}`);
  // MUT-2236: an agent's expenses have their own group above.
  const items = (newest.data?.items ?? []).filter((i) => !isAgentExpense(i));
  return (
    <HomeGroup
      title={title}
      count={count}
      countLabel={String(count)}
      headingLevel={headingLevel}
      bare={bare}
      seeAll={{ to: `/p/${profileId}/review`, search: { view: group }, label: t('hosted.home.showAll'), name: title, onClick: opened(group) }}
    >
      {items.length > 0 && (
        <ul className="hp-home-people" aria-label={title}>
          {items.map((item) => (
            <ReviewRow key={item.id} profileId={profileId} group={group} item={item} />
          ))}
        </ul>
      )}
    </HomeGroup>
  );
}

function ReviewRow({ profileId, group, item }: { profileId: string; group: ReviewGroupKey; item: ReviewItem }) {
  const { t, language } = useLanguage();
  const tp = useTp();
  const chip = chipOf(item);
  const day = item.read.date ?? item.arrivedAt.slice(0, 10);
  const statement = item.kind === 'STATEMENT';
  // MUT-2090: a statement names its account ("Isracard •••• 4821"); with none linked it stays "Statement".
  const account = statement ? item.account : null;
  const name = item.read.party ?? (statement ? t('hosted.review.kind.STATEMENT') : t('hosted.review.unnamed'));
  const detail = [statement && item.rows !== null ? tp('hosted.review.rows', item.rows) : chip ? chipLabel(t, item, chip) : null, formatDay(day, language)].filter(Boolean).join(' · ');
  return (
    <li>
      <Link to={`/p/${profileId}/review`} search={{ view: group, item: item.id }} {...(account ? {} : { dir: 'auto' as const })} onClick={opened(group)}>
        {account ? <AccountName account={account} /> : name}
      </Link>
      <span className="hp-home-sub">{detail}</span>
    </li>
  );
}
