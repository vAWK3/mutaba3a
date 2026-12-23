import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import type { LedgerMapping } from '../../api/client';
import { Drawer } from '../../components/Drawer';
import { QueryView, Skeleton } from '../../components/QueryView';
import { accountText, useKindWord } from '../../components/paymentAccounts/accountNaming';
import { useClientCategories } from '../../data/clientBooksQueries';
import { useLedgerAccounts, useLedgerMappings } from '../../data/ledgerQueries';
import { usePaymentAccounts } from '../../data/paymentAccountQueries';
import { AccountPicker } from './AccountPicker';
import { useLedger } from './ledgerContext';
import { accountName, groupByType, partnerKey, percentOf } from './ledgerRules';
import { usePartnerWords } from './partnerWords';
import { useSaveMapping } from './useSaveMapping';

type Kind = LedgerMapping['kind'];
const METHODS = ['CASH', 'BANK', 'CARD', 'CHEQUE', 'OTHER'] as const;
const RATES = ['1800', 'ZERO', 'EXEMPT'] as const;

/** The chart of accounts, and where each kind of record posts. */
export function AccountsDrawer({ onClose }: { onClose: () => void }) {
  const { t, language } = useLanguage();
  const { door, writes } = useLedger();
  const accounts = useLedgerAccounts(door);
  const mappings = useLedgerMappings(door);
  const categories = useClientCategories(door.profileId).data;
  const paymentAccounts = usePaymentAccounts(door.profileId).data ?? [];
  const kindWord = useKindWord();
  const partner = usePartnerWords();
  const { save, busy } = useSaveMapping();

  const rowsOf = (saved: readonly LedgerMapping[]): Array<{ kind: Kind; rows: Array<{ key: string; label: string }> }> => {
    const mapped = (kind: Kind) => saved.filter((m) => m.kind === kind).map((m) => m.key);
    const rateName = (key: string) => (/^\d+$/.test(key) ? t('hosted.ledgerBooks.vatRate', { rate: percentOf(key) }) : t(`hosted.ledgerBooks.rates.${key}`));
    return [
      { kind: 'EXPENSE_CATEGORY', rows: [...(categories ?? [])].map(([key, label]) => ({ key, label })) },
      { kind: 'INCOME_RATE', rows: [...new Set([...RATES, ...mapped('INCOME_RATE')])].map((key) => ({ key, label: rateName(key) })) },
      { kind: 'PAYMENT_METHOD', rows: METHODS.map((key) => ({ key, label: t(`hosted.ledgerBooks.methods.${key}`) })) },
      { kind: 'PAYMENT_ACCOUNT', rows: paymentAccounts.map((a) => ({ key: a.id, label: accountText(a, kindWord(a.kind)) })) },
      { kind: 'PARTNER_EVENT', rows: mapped('PARTNER_EVENT').map((key) => ({ key, label: `${partner.app(partnerKey(key).app)} · ${partner.role(key)}` })) },
    ];
  };

  return (
    <Drawer title={t('hosted.ledgerBooks.accounts')} size="wide" onClose={onClose} closeLabel={t('common.close')}>
      <QueryView queries={[accounts, mappings]} data={accounts.data && mappings.data ? { chart: accounts.data.items, saved: mappings.data.items } : undefined} loading={<Skeleton rows={8} />}>
        {({ chart, saved }) => (
          <div className="hp-gl-two">
            <section>
              <table className="table hp-gl-table" aria-label={t('hosted.ledgerBooks.accounts')}>
                <thead>
                  <tr>
                    <th scope="col">{t('hosted.ledgerBooks.code')}</th>
                    <th scope="col">{t('hosted.ledgerBooks.account')}</th>
                  </tr>
                </thead>
                {groupByType([...chart].sort((a, b) => a.code.localeCompare(b.code))).map((group) => (
                  <tbody key={group.type}>
                    <tr className="hp-gl-group">
                      <th scope="rowgroup" colSpan={2}>
                        {t(`hosted.ledgerBooks.types.${group.type}`)}
                      </th>
                    </tr>
                    {group.rows.map((a) => (
                      <tr key={a.id}>
                        <td className="hp-gl-code">
                          <bdi>{a.code}</bdi>
                        </td>
                        <th scope="row" className="hp-gl-account">
                          <bdi dir="auto">{accountName(a, language)}</bdi> {a.archivedAt && <Badge>{t('hosted.ledgerBooks.archived')}</Badge>}
                        </th>
                      </tr>
                    ))}
                  </tbody>
                ))}
              </table>
            </section>
            <section aria-label={t('hosted.ledgerBooks.postsTo')}>
              <h3>{t('hosted.ledgerBooks.postsTo')}</h3>
              {rowsOf(saved)
                .filter((g) => g.rows.length > 0)
                .map((g) => (
                  <div key={g.kind} className="hp-gl-maps">
                    <h4>{t(`hosted.ledgerBooks.mappingKinds.${g.kind}`)}</h4>
                    {g.rows.map((row) => {
                      const mapping = saved.find((m) => m.kind === g.kind && m.key === row.key);
                      const account = chart.find((a) => a.id === mapping?.accountId);
                      return (
                        <div key={row.key} className="hp-gl-map" data-testid={`map-${g.kind}-${row.key}`}>
                          <span>
                            <bdi dir="auto">{row.label}</bdi>
                          </span>
                          {writes ? (
                            <>
                              <AccountPicker accounts={chart} value={mapping?.accountId ?? null} onPick={(id) => id !== mapping?.accountId && save(g.kind, row.key, id, mapping, g.kind !== 'PARTNER_EVENT')} ariaLabel={`${t('hosted.ledgerBooks.postsTo')}: ${row.label}`} placeholder={t('hosted.ledgerBooks.defaultAccount')} disabled={busy} />
                              {mapping?.accountId && g.kind !== 'PARTNER_EVENT' && (
                                <Button variant="ghost" size="sm" disabled={busy} onClick={() => save(g.kind, row.key, null, mapping)}>
                                  {t('hosted.ledgerBooks.defaultAccount')}
                                </Button>
                              )}
                            </>
                          ) : (
                            <span className="hp-muted">{account ? `${account.code} · ${accountName(account, language)}` : t('hosted.ledgerBooks.defaultAccount')}</span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ))}
            </section>
          </div>
        )}
      </QueryView>
    </Drawer>
  );
}
