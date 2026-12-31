import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import type { MissingAllocationItem } from '../../data/afterIssue';
import { useOnline } from '../../data/useOnline';
import { Drawer } from '../Drawer';
import { AllocationNumberForm } from './AllocationNumberForm';

const FORM = 'hp-allocation-one';

/** MUT-2799: "Add number" from a row or a document's page: that document's drawer. */
export function AllocationDrawer({ profileId, item, requestUrl, onClose }: { profileId: string; item: MissingAllocationItem; requestUrl: string | null; onClose: () => void }) {
  const { t } = useLanguage();
  const online = useOnline();
  return (
    <Drawer
      title={t('hosted.issue.allocationNumber')}
      onClose={onClose}
      closeLabel={t('common.close')}
      footer={
        <Button type="submit" form={FORM} disabled={!online} data-testid="allocation-save">
          {t('common.save')}
        </Button>
      }
    >
      <p className="hp-alloc-doc">
        <strong>{`${t(`hosted.issue.types.${item.docType}`)} ${item.number}`}</strong>
        <span className="hp-muted">
          <bdi>{item.customerName}</bdi>
        </span>
      </p>
      <AllocationNumberForm profileId={profileId} item={item} requestUrl={requestUrl} formId={FORM} onSaved={onClose} />
    </Drawer>
  );
}
