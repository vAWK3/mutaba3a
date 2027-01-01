import { useOfferedCurrencies } from '../../data/currencyChoice';
import { useState, type ChangeEvent } from 'react';
import { Button } from '../../../components/ui/Button';
import { Input, Select } from '../../../components/ui/Input';
import { useLanguage } from '../../../lib/i18n/core';
import { ApiError, apiErrorReason, type Currency } from '../../api/client';
import { trackPriceList } from '../../analytics/priceListAnalytics';
import { Drawer } from '../../components/Drawer';
import { useToast } from '../../components/Toast';
import { useSavedItemMutations } from '../../data/savedItemQueries';
import { priceDecimalsOf, priceTooPrecise, validPrice } from '../../data/documentCurrency';
import type { DocLanguage, SavedItem } from '../../data/priceList';

const LANGS: readonly DocLanguage[] = ['ar', 'en', 'he'];

/**
 * MUT-2217: one price-list item: its names in ar, en and he (at least one), price and currency, Service or Goods, VAT
 * (18% or exempt) and the unit. New or edit; Archive (never delete) sits at the footer's start. A stale version or a
 * same-named item at the same price says so and keeps what was typed.
 */
export function PriceItemDrawer({ profileId, defaultCurrency = 'ILS', item, writable, docLanguage, onClose, onArchive }: { profileId: string; /** A new item's currency: the business's own. */ defaultCurrency?: Currency; item: SavedItem | null; writable: boolean; docLanguage: DocLanguage; onClose: () => void; onArchive: (item: SavedItem) => void }) {
  const { t } = useLanguage();
  const toast = useToast();
  const mutations = useSavedItemMutations(profileId);
  const [names, setNames] = useState<Record<DocLanguage, string>>({ ar: item?.names.ar ?? '', en: item?.names.en ?? '', he: item?.names.he ?? '' });
  const [price, setPrice] = useState(item?.unitPrice ?? '');
  const [currency, setCurrency] = useState<Currency>((item?.currency as Currency | undefined) ?? defaultCurrency);
  const offered = useOfferedCurrencies(currency);
  const [kind, setKind] = useState<'SERVICE' | 'GOODS'>(item?.kind ?? 'SERVICE');
  const [exempt, setExempt] = useState(item?.vatExempt ?? false);
  const [includesVat, setIncludesVat] = useState(item?.pricesIncludeVat ?? false);
  const [unit, setUnit] = useState(item?.unit ?? '');
  const [tried, setTried] = useState(false);
  const typedNames = Object.fromEntries(LANGS.filter((l) => names[l].trim()).map((l) => [l, names[l].trim()])) as Partial<Record<DocLanguage, string>>;
  const valid = Object.keys(typedNames).length > 0 && validPrice(price, currency);
  const pending = mutations.create.isPending || mutations.update.isPending;
  const failed = (e: unknown) => {
    const reason = e instanceof ApiError ? apiErrorReason(e) : undefined;
    toast(reason === 'SAVED_ITEM_EXISTS' ? t('hosted.priceList.exists') : reason === 'VERSION_MISMATCH' ? t('hosted.priceList.changedMeanwhile') : t('hosted.priceList.failed'));
  };
  const submit = () => {
    setTried(true);
    if (!valid || pending) return;
    const fields = { names: typedNames, kind, unitPrice: price.trim(), currency, pricesIncludeVat: includesVat, vatExempt: exempt, unit: unit.trim() || null };
    const done = () => {
      onClose();
      toast(t('hosted.priceList.savedToast'));
    };
    if (item) mutations.update.mutate({ item, body: fields }, { onSuccess: done, onError: failed });
    else
      mutations.create.mutate(fields as never, {
        onSuccess: () => {
          trackPriceList('saved_item_created', { source: 'settings' });
          done();
        },
        onError: failed,
      });
  };
  return (
    <Drawer
      title={item ? t('hosted.priceList.editItem') : t('hosted.priceList.newItem')}
      onClose={onClose}
      closeLabel={t('common.close')}
      readOnly={!writable}
      footer={
        <>
          {item && !item.archivedAt && (
            <Button variant="ghost" onClick={() => { onArchive(item); onClose(); }} data-testid="price-item-archive">
              {t('hosted.priceList.archive')}
            </Button>
          )}
          {item?.archivedAt && (
            <Button variant="ghost" onClick={() => mutations.restore.mutate(item.id, { onSuccess: onClose, onError: failed })} data-testid="price-item-restore">
              {t('hosted.priceList.restore')}
            </Button>
          )}
          <Button variant="primary" isLoading={pending} onClick={submit} data-testid="price-item-save">
            {t('hosted.priceList.save')}
          </Button>
        </>
      }
    >
      <form className="hp-price-item" onSubmit={(e) => { e.preventDefault(); submit(); }} noValidate>
        {[docLanguage, ...LANGS.filter((l) => l !== docLanguage)].map((l) => {
          const field = {
            label: t('hosted.priceList.nameIn', { language: t(`hosted.priceList.lang.${l}`) }),
            id: `hp-price-name-${l}`,
            value: names[l],
            maxLength: 200,
            onChange: (e: ChangeEvent<HTMLInputElement>) => setNames({ ...names, [l]: e.target.value }),
            error: tried && Object.keys(typedNames).length === 0 && l === docLanguage ? t('hosted.priceList.nameRequired') : undefined,
          };
          return l === 'en' ? <Input key={l} {...field} dir="ltr" /> : <Input key={l} {...field} dir="rtl" />;
        })}
        <div className="hp-price-item-money">
          <Input label={t('hosted.issue.price')} id="hp-price-item-price" value={price} dir="ltr" inputMode="decimal" onChange={(e) => setPrice(e.target.value)} error={priceTooPrecise(price, currency) ? t('hosted.issue.currency.priceDecimals', { code: currency, digits: String(priceDecimalsOf(currency)) }) : tried && !validPrice(price, currency) ? t('hosted.issue.numberInvalid') : undefined} />
          <Select label={t('hosted.priceList.currency')} id="hp-price-item-currency" value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}>
            {offered.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
        </div>
        <Select label={t('hosted.issue.kind')} id="hp-price-item-kind" value={kind} onChange={(e) => setKind(e.target.value as 'SERVICE' | 'GOODS')}>
          <option value="SERVICE">{t('hosted.issue.kinds.SERVICE')}</option>
          <option value="GOODS">{t('hosted.issue.kinds.GOODS')}</option>
        </Select>
        <Select label={t('hosted.priceList.vat')} id="hp-price-item-vat" value={exempt ? 'exempt' : 'standard'} onChange={(e) => setExempt(e.target.value === 'exempt')}>
          <option value="standard">{t('hosted.priceList.vatStandard')}</option>
          <option value="exempt">{t('hosted.priceList.vatExempt')}</option>
        </Select>
        <label className="hp-issue-switch">
          <input type="checkbox" checked={includesVat} onChange={(e) => setIncludesVat(e.target.checked)} />
          <span>{t('hosted.issue.linePriceIncludesVat')}</span>
        </label>
        <Input label={t('hosted.priceList.unit')} id="hp-price-item-unit" value={unit} dir="auto" maxLength={20} onChange={(e) => setUnit(e.target.value)} />
      </form>
    </Drawer>
  );
}
