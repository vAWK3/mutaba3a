import { useId } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { ChevronIcon, CollectionFileIcon, MessagesIcon, SignatureIcon, SignatureRtlIcon } from '../../../components/icons/generated';
import { useLanguage } from '../../../lib/i18n/core';
import { isRtlLanguage } from '../../../lib/i18n/languages';
import type { HostedProfile } from '../../api/client';
import { rememberAskedFrom } from '../../data/askedDoor';
import { useAskedOn, useOwnRequests } from '../../data/askedQueries';
import { isOpen, leftCount } from '../../data/askedRules';
import { clearOverlay } from '../../data/filters';
import { useConversationDoor } from '../../conversations/useConversationDoor';
import { useProfileConversations } from '../../conversations/useConversations';
import { isolate, shortDay } from '../sharing/sharingRules';
import '../../components/asked/asked.css';

const SHOWN = 2;

/**
 * MUT-2690 (wireframe mut-2690): Home › Your accountant, on every Home: up to two open requests, the conversation, then
 * All, which opens Waiting for you. Only where an office may ask this business, and only for its owners.
 */
export function YourAccountant({ profile }: { profile: HostedProfile }) {
  const on = useAskedOn(profile);
  return on ? <Section profile={profile} /> : null;
}

function Section({ profile }: { profile: HostedProfile }) {
  const { t, language } = useLanguage();
  const navigate = useNavigate();
  const heading = useId();
  const open = (useOwnRequests(profile.id, true).data?.requests ?? []).filter(isOpen);
  const talk = useConversationDoor(profile.id, 'profile');
  const thread = useProfileConversations(profile.id).data?.threads.find((item) => !item.inquiry);
  const conversation = talk && thread?.accountantName ? thread : null;
  if (open.length === 0 && !conversation) return null;
  const Sign = isRtlLanguage(language) ? SignatureRtlIcon : SignatureIcon;
  return (
    <section className="hp-asked-home" aria-labelledby={heading}>
      <div className="hp-asked-home-head">
        <h2 id={heading} className="hp-home-section-title">
          {t('hosted.asked.yourAccountant')}
        </h2>
        <Link to={`/p/${profile.id}/waiting`} className="hp-asked-all">
          {t('hosted.asked.all')}
        </Link>
      </div>
      <div className="hp-home-box">
        {open.slice(0, SHOWN).map((request) => (
          <button
            key={request.id}
            type="button"
            className="hp-asked-home-row press"
            onClick={() => {
              rememberAskedFrom(request.id, 'home');
              void navigate({ to: '.', search: (prev: Record<string, unknown>) => ({ ...clearOverlay(prev), asked: request.id }) } as never);
            }}
          >
            <span className="hp-asked-icon" aria-hidden="true">{request.toSign ? <Sign size={20} /> : <CollectionFileIcon size={20} />}</span>
            <span className="hp-asked-home-text">
              <span>{t(request.toSign ? 'hosted.asked.signFrom' : 'hosted.asked.from', { name: isolate(request.officeName) })}</span>
              <small>
                {request.overdue && `${t('hosted.asked.late')} · `}
                {[t('hosted.asked.left', { count: leftCount(request) }), request.dueOn && t('hosted.asked.due', { date: shortDay(`${request.dueOn}T12:00:00`, language) })].filter(Boolean).join(' · ')}
              </small>
            </span>
            <span className="hp-asked-icon hp-asked-chevron" aria-hidden="true">
              <ChevronIcon />
            </span>
          </button>
        ))}
        {conversation && (
          <button type="button" className="hp-asked-home-row press" onClick={() => talk?.()}>
            <span className="hp-asked-icon" aria-hidden="true">
              <MessagesIcon size={20} />
            </span>
            <span className="hp-asked-home-text">
              <bdi>{conversation.accountantName}</bdi>
            </span>
            <span className="hp-asked-icon hp-asked-chevron" aria-hidden="true">
              <ChevronIcon />
            </span>
          </button>
        )}
      </div>
    </section>
  );
}
