import { useT } from '../../../../lib/i18n/core';
import { useTp } from '../../../../lib/i18n/plural';
import type { HostedProfile } from '../../../api/client';
import { monthOf } from '../../../data/deliveryNote';
import { documentTypeSettingsOf } from '../../../data/documentTypes';
import { monthBounds } from '../../../data/filters';
import { useIssuedDocumentList } from '../../../data/issuedQueries';
import { useIssuingRules } from '../../../data/issuingRules';
import { todayInZone } from '../../../format/dates';

/**
 * MUT-2171 (epic MUT-2133, pick C): the client page's one plain line above the documents: this calendar month's standing
 * delivery notes to this client, quantities summed per unit as typed (at most three units, most used first), never money.
 * Hidden when the client has no note this month, and while the type is not switchable at all.
 */
export function DeliveryNoteMonthLine({ profile, customerId }: { profile: HostedProfile; customerId: string }) {
  const t = useT();
  const tp = useTp();
  const rules = useIssuingRules(profile.id);
  const switchable = documentTypeSettingsOf(rules.data?.rules).length > 0;
  const month = todayInZone(profile.timezone).slice(0, 7);
  const list = useIssuedDocumentList(profile.id, { customerId, docType: 'DELIVERY_NOTE', ...monthBounds(month) }, switchable);
  const notes = list.data?.pages.flatMap((page) => page.items) ?? [];
  const { count, units } = monthOf(notes, month);
  if (!switchable || count === 0) return null;
  const quantities = units.map((u) => (u.unit ? `${u.quantity} ${u.unit}` : u.quantity)).join(' · ');
  const noteCount = tp('hosted.deliveryNote.notesCount', count);
  return (
    <p className="hp-muted hp-note-month" data-testid="delivery-note-month">
      <bdi dir="auto">{t('hosted.deliveryNote.monthLine', { notes: noteCount, quantities })}</bdi>
    </p>
  );
}
