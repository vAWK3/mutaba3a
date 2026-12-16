import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { trackPortal } from '../../analytics/portalAnalytics';
import { ProfileBanner } from '../../components/ProfileBanner';
import { Drawer } from '../../components/Drawer';
import { useToast } from '../../components/Toast';
import { ACCOUNTANT_CUSTOMERS_KEY } from '../../data/accountantCustomersQueries';
import { invitesOf, useCancelRequest, useDeskInvites, useSendRequest } from '../../data/accountantRequestQueries';
import { useAttemptKey } from '../../data/attemptKey';
import { useOnline } from '../../data/useOnline';
import { formatInstantTime } from '../../format/dates';
import { useMe } from '../../session/me';
import { useQueryClient } from '@tanstack/react-query';
import { isOwnAddress, NOTE_MAX, sendRefusalOf } from './invitesRules';
import type { DeskBanner } from '../../components/accountantErrors';

/**
 * MUT-2002 (MUT-1425 R2, wireframe B): «دعوة عميل», the drawer that asks any address to share their books. An email and an
 * optional note; the answer is the same «sent» whether or not the address has an account (the server never says), with
 * the one way back: Cancel invite. The limits answer 429 with the wait; the form keeps what was typed through every refusal.
 * Only for an accountant the operator approved (the desk's Add client gate), which the caller checks.
 */
const FORM_ID = 'hosted-desk-invite-form';

const schema = z.object({
  email: z.string().trim().min(1, 'hosted.desk.required').email('hosted.desk.invalidEmail'),
  note: z.string().trim().max(NOTE_MAX).optional(),
});
type Values = z.infer<typeof schema>;

export function SendInviteDrawer({ onClose }: { onClose: () => void }) {
  const { t, language } = useLanguage();
  const me = useMe();
  const online = useOnline();
  const showToast = useToast();
  const queryClient = useQueryClient();
  const send = useSendRequest();
  const cancel = useCancelRequest();
  const attempt = useAttemptKey();
  const invites = useDeskInvites(true);
  const [banner, setBanner] = useState<DeskBanner | null>(null);
  const [sent, setSent] = useState<{ id: string; email: string } | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  // Synchronous: two quick clicks both pass validation before the mutation reports pending.
  const submitting = useRef(false);

  const form = useForm<Values>({ resolver: zodResolver(schema) as never, defaultValues: { email: '', note: '' } });
  const { register, handleSubmit, formState, watch } = form;
  const typed = watch('email').trim().toLowerCase();
  const pendingAlready = typed !== '' && invitesOf(invites.data?.pages).some((row) => row.direction === 'outgoing' && row.status === 'pending' && row.email.toLowerCase() === typed);
  const own = typed !== '' && isOwnAddress(typed, me.user.email);

  // The sent pane takes focus, so a screen reader announces it.
  useEffect(() => {
    if (sent) headingRef.current?.focus();
  }, [sent]);

  const onSubmit = async (values: Values) => {
    if (submitting.current || own) return;
    submitting.current = true;
    setBanner(null);
    const email = values.email.trim().toLowerCase();
    const note = values.note?.trim() || undefined;
    try {
      const answer = await send.mutateAsync({ email, ...(note ? { note } : {}), idempotencyKey: attempt.keyFor({ email, note }) });
      attempt.succeeded();
      void trackPortal('accountant_request_sent', { resend: pendingAlready });
      setSent({ id: answer.id, email });
    } catch (error) {
      const refusal = sendRefusalOf(error, new Date());
      if (refusal.refetch) void queryClient.invalidateQueries({ queryKey: ACCOUNTANT_CUSTOMERS_KEY });
      setBanner({ tone: 'error', key: refusal.key, ...(refusal.retryAt ? { vars: { date: formatInstantTime(refusal.retryAt.toISOString(), language) } } : {}) });
    } finally {
      submitting.current = false;
    }
  };

  const undo = async () => {
    if (!sent) return;
    try {
      await cancel.mutateAsync(sent.id);
      showToast(t('hosted.invites.cancelled'), { tone: 'info' });
      onClose();
    } catch {
      setBanner({ tone: 'error', key: 'hosted.desk.errors.failed' });
    }
  };

  if (sent) {
    return (
      <Drawer
        title={t('hosted.invites.send')}
        onClose={onClose}
        closeLabel={t('common.close')}
        footer={
          <div className="drawer-footer-right">
            <Button type="button" onClick={onClose}>
              {t('hosted.desk.addDrawer.done')}
            </Button>
          </div>
        }
      >
        {banner && <ProfileBanner banner={banner} />}
        <h3 ref={headingRef} tabIndex={-1} dir="auto">
          {t('hosted.invites.sentTo', { email: `⁨${sent.email}⁩` })}
        </h3>
        <Button type="button" variant="ghost" size="sm" onClick={() => void undo()} isLoading={cancel.isPending}>
          {t('hosted.invites.actions.cancel')}
        </Button>
      </Drawer>
    );
  }

  return (
    <Drawer
      title={t('hosted.invites.send')}
      onClose={onClose}
      closeLabel={t('common.close')}
      footer={
        <div className="drawer-footer-right">
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={FORM_ID} disabled={!online || own} isLoading={send.isPending} keepLabelWhileLoading>
            {send.isPending ? t('hosted.invites.form.sending') : t('hosted.invites.form.submit')}
          </Button>
        </div>
      }
    >
      <form id={FORM_ID} onSubmit={handleSubmit(onSubmit)} noValidate>
        {!online && <ProfileBanner banner={{ tone: 'info', key: 'hosted.invites.offline' }} />}
        {banner && <ProfileBanner banner={banner} />}
        <div className="form-group">
          <label className="form-label" htmlFor={`${FORM_ID}-email`}>
            {t('hosted.desk.addDrawer.email')}
          </label>
          <input
            id={`${FORM_ID}-email`}
            className="input"
            dir="ltr"
            inputMode="email"
            autoComplete="off"
            aria-invalid={Boolean(formState.errors.email) || own}
            aria-describedby={formState.errors.email || own || pendingAlready ? `${FORM_ID}-email-note` : undefined}
            {...register('email')}
          />
          {formState.errors.email?.message ? (
            <p className="form-error" id={`${FORM_ID}-email-note`}>
              {t(formState.errors.email.message)}
            </p>
          ) : own ? (
            <p className="form-error" id={`${FORM_ID}-email-note`}>
              {t('hosted.invites.form.own')}
            </p>
          ) : pendingAlready ? (
            <p className="hp-muted" id={`${FORM_ID}-email-note`}>
              {t('hosted.invites.form.pending')}
            </p>
          ) : null}
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor={`${FORM_ID}-note`}>
            {t('hosted.invites.form.note')}
          </label>
          <textarea id={`${FORM_ID}-note`} className="input" dir="auto" rows={4} maxLength={NOTE_MAX} {...register('note')} />
        </div>
      </form>
    </Drawer>
  );
}
