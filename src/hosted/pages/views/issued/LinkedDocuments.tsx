import { Badge } from '../../../../components/ui/Badge';
import { QuoteGlyph, TransactionInvoiceGlyph } from '../../../components/DirectionalIcons';
import { RowButton, RowGroup } from '../../../components/YouRows';
import { useLanguage } from '../../../../lib/i18n/core';
import { formatDay } from '../../../format/dates';
import { DocTypeIcon } from '../docTypeIcons';
import type { ChainItem } from './documentFlow';

/**
 * MUT-2142 (layout A): the documents this one is linked to, in the server's order (root first, then issue order). Rows
 * are bare: the type, its number and its date; the current one is marked and inert; only a cancelled or credited
 * document says so (status only when wrong). Hidden when the chain is a single document.
 */
export function LinkedDocuments({ chain, onOpen }: { chain: readonly ChainItem[] | undefined; onOpen: (item: ChainItem, position: number) => void }) {
  const { t } = useLanguage();
  if (!chain || chain.length < 2) return null;
  return (
    <div data-testid="linked-documents">
      <RowGroup label={t('hosted.issueFirst.linkedDocuments')}>
        <ChainRows chain={chain} onOpen={onOpen} />
      </RowGroup>
    </div>
  );
}

/** MUT-2178: the chain's rows alone, so Linked documents with outside papers can put its papers after them. */
export function ChainRows({ chain, onOpen }: { chain: readonly ChainItem[]; onOpen: (item: ChainItem, position: number) => void }) {
  const { t, language } = useLanguage();
  return (
    <>
      {chain.map((item, index) => {
        const wrong = item.state === 'CANCELLED' || item.state === 'CREDITED';
        const type = t(`hosted.issue.types.${item.docType}`);
        const stateWord = item.state === 'CREDITED' ? t('hosted.issue.state.CANCELLED_BY_CREDIT_NOTE') : item.docType === 'QUOTE' ? t('hosted.issue.state.QUOTE_CANCELLED') : t('hosted.issue.state.CANCELLED');
        return (
          <RowButton
            key={item.id}
            current={item.current}
            inert={item.current}
            lead={item.docType === 'QUOTE' ? <QuoteGlyph size={20} /> : item.docType === 'PAYMENT_REQUEST' ? <TransactionInvoiceGlyph size={20} /> : <DocTypeIcon type={item.docType} />}
            label={
              <span className={wrong ? 'hp-linked-title' : undefined} aria-label={wrong ? `${type} ${item.displayNumber}, ${stateWord}` : undefined}>
                {type} <bdi dir="ltr">{item.displayNumber}</bdi>
              </span>
            }
            sub={formatDay(item.issuedAt.slice(0, 10), language)}
            tail={
              wrong ? (
                <span className="hp-linked-row-tail">
                  <Badge variant="neutral" size="sm">
                    {item.state === 'CREDITED' ? t('hosted.issue.state.CANCELLED') : stateWord}
                  </Badge>
                </span>
              ) : undefined
            }
            onClick={() => onOpen(item, index + 1)}
          />
        );
      })}
    </>
  );
}
