import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Button } from '../../../components/ui/Button';
import { CheckIcon, CopyIcon, ExternalLinkIcon } from '../../../components/icons/generated';
import type { Schemas } from '../../api/client';
import { bankLabel } from '../../data/transferRules';
import { PayMethodIcon } from '../../components/payMethods/PayMethodIcon';
import { PAY_COPY, type PayCopy } from './payCopy';
import { mapsHref, telHref, isHttps, type PayAction, type PayMethodName } from './payRules';
import type { StatementLinkLanguage } from './statementLinkCopy';

type PayMethodPublic = Schemas['PayMethodPublic'];
type Method = PayMethodName;
type Action = PayAction;

const COPIED_MS = 1600;

const METHOD_OF: Record<PayMethodPublic['kind'], Method> = { BANK_TRANSFER: 'bank', PAY_LINK: 'pay_link', PHONE: 'phone', OFFICE: 'office', CHEQUE: 'cheque', CASH: 'cash' };

function bankRows(method: Extract<PayMethodPublic, { kind: 'BANK_TRANSFER' }>, copy: PayCopy, language: StatementLinkLanguage): { label: string; value: string }[] {
  const bank = bankLabel(method, language);
  const rows = [
    { label: copy.fBank, value: bank },
    { label: copy.fBranch, value: method.branchCode ?? '' },
    { label: copy.fAcc, value: method.accountNumber ?? '' },
    { label: copy.fHolder, value: method.holderName ?? '' },
    { label: copy.fIban, value: method.iban ?? '' },
  ];
  return rows.filter((row) => row.value);
}

/** Copy puts the value on the clipboard and the button shows a quiet check for a moment: no toast. */
function CopyButton({ label, text, copy, onUsed, children }: { label: string | null; text: string; copy: PayCopy; onUsed: () => void; children?: ReactNode }) {
  const [done, setDone] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const press = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Clipboard refused (an old webview): the value stays on the page to select by hand.
      return;
    }
    onUsed();
    setDone(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setDone(false), COPIED_MS);
  };
  return (
    <Button variant="ghost" className="hp-pay-copy" aria-label={label === null ? copy.copyAll : copy.copyField(label)} onClick={() => void press()}>
      {done ? <CheckIcon size={16} /> : <CopyIcon size={16} />}
      <span>{done ? copy.copied : (children ?? copy.copy)}</span>
    </Button>
  );
}

function Field({ label, value, copy, onUsed, aria = label }: { label: string; value: string; copy: PayCopy; onUsed: () => void; aria?: string }) {
  return (
    <div className="hp-pay-field">
      <dt>{label}</dt>
      <dd>
        <bdi>{value}</bdi>
      </dd>
      <CopyButton label={aria} text={value} copy={copy} onUsed={onUsed} />
    </div>
  );
}

function Card({ kind, title, children, action }: { kind: PayMethodPublic['kind']; title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <li className="hp-pay-card" data-kind={kind}>
      <div className="hp-pay-card-head">
        <span className="hp-pay-card-title">
          <PayMethodIcon kind={kind} />
          <h3>{title}</h3>
        </span>
        {action}
      </div>
      {children}
    </li>
  );
}

function MethodCard({ method, copy, language, cashAddress, used }: { method: PayMethodPublic; copy: PayCopy; language: StatementLinkLanguage; cashAddress: string | null; used: (method: Method, action: Action) => void }) {
  const use = (action: Action) => () => used(METHOD_OF[method.kind], action);
  switch (method.kind) {
    case 'BANK_TRANSFER': {
      const rows = bankRows(method, copy, language);
      const all = rows.map((row) => `${row.label}: ${row.value}`).join('\n');
      return (
        <Card
          kind={method.kind}
          title={copy.bank}
          action={
            <CopyButton label={null} text={all} copy={copy} onUsed={use('copy_all')}>
              {copy.copyAll}
            </CopyButton>
          }
        >
          <dl className="hp-pay-fields">
            {rows.map((row) => (
              <Field key={row.label} label={row.label} value={row.value} copy={copy} onUsed={use('copy')} />
            ))}
          </dl>
        </Card>
      );
    }
    case 'PAY_LINK':
      return isHttps(method.url) ? (
        <Card kind={method.kind} title={copy.link}>
          <a className="hp-pay-action hp-pay-action--primary" href={method.url} target="_blank" rel="noopener noreferrer" onClick={use('open')}>
            <span>{copy.pay}</span>
            <ExternalLinkIcon size={16} />
          </a>
        </Card>
      ) : null;
    case 'CHEQUE':
      return (
        <Card kind={method.kind} title={copy.cheque}>
          <dl className="hp-pay-fields">
            <Field label={copy.payableTo} aria={copy.payee} value={method.payee} copy={copy} onUsed={use('copy')} />
          </dl>
        </Card>
      );
    case 'CASH':
      return (
        <Card kind={method.kind} title={copy.cash}>
          <p className="hp-pay-line">{copy.atOffice}</p>
          {cashAddress ? <p className="hp-pay-line hp-pay-line--muted">{cashAddress}</p> : null}
        </Card>
      );
    case 'PHONE':
      return (
        <Card kind={method.kind} title={copy.phone}>
          <p className="hp-pay-line">
            <bdi dir="ltr">{method.phone}</bdi>
          </p>
          <a className="hp-pay-action" href={telHref(method.phone)} onClick={use('call')}>
            {copy.call}
          </a>
        </Card>
      );
    case 'OFFICE': {
      const address = method.city ? `${method.address}, ${method.city}` : method.address;
      return (
        <Card kind={method.kind} title={copy.office}>
          <p className="hp-pay-line">{address}</p>
          {method.hours ? (
            <p className="hp-pay-line hp-pay-line--muted">
              {copy.hours}: <bdi>{method.hours}</bdi>
            </p>
          ) : null}
          <a className="hp-pay-action" href={mapsHref(method.address, method.city)} target="_blank" rel="noopener noreferrer" onClick={use('maps')}>
            {copy.maps}
          </a>
        </Card>
      );
    }
  }
}

export function PayMethodsSection({ methods, language, used, cashAddress, sectionRef }: { methods: PayMethodPublic[]; language: StatementLinkLanguage; used: (method: Method, action: Action) => void; cashAddress: string | null; sectionRef: RefObject<HTMLElement | null> }) {
  const copy = PAY_COPY[language];
  const hasOffice = methods.some((m) => m.kind === 'OFFICE');
  return (
    <section className="hp-pay" id="ways-to-pay" ref={sectionRef} aria-labelledby="ways-to-pay-title" tabIndex={-1}>
      <h2 id="ways-to-pay-title">{copy.ways}</h2>
      <ul className="hp-pay-cards">
        {methods.map((method) => (
          <MethodCard key={method.kind} method={method} copy={copy} language={language} cashAddress={hasOffice ? null : cashAddress} used={used} />
        ))}
      </ul>
    </section>
  );
}
