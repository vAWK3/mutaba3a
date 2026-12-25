import { describe, expect, it } from 'vitest';
import { ApiError, type DocumentRequestOptions, type RequestedDocument } from '../../../../api/client';
import { askBody, askValid, canAdd, choiceNamed, choicesOf, documentTag, forEmptyPlaces, requestProblem, requestState, spacedCode, whatsappInvite } from '../requestRules';

const options: Pick<DocumentRequestOptions, 'documents' | 'types'> = {
  documents: [{ documentType: 'id_card', labels: { ar: 'هوية صاحب العمل', en: 'Owner’s ID', he: 'תעודת זהות של הבעלים' } }],
  types: [{ id: '11111111-1111-4111-8111-111111111111', name: 'Lease' }],
};

const doc = (over: Partial<RequestedDocument> = {}): RequestedDocument => ({
  id: 'd1', documentType: 'id_card', name: null, status: 'SUBMITTED', submission: 1, rejectReason: null, problem: null, receivedAt: '2026-12-24T10:00:00.000Z',
  file: { state: 'READY', mimeType: 'application/pdf', sizeBytes: 10 }, paper: { kind: 'owner_id', current: null, added: false }, ...over,
});

describe('adding a document by name', () => {
  it('finds the built-in, saved or already typed one in any language, else it is new', () => {
    expect(choiceNamed(options, [], '  owner’s id ')).toBe('b:id_card');
    expect(choiceNamed(options, [], 'هوية صاحب العمل')).toBe('b:id_card');
    expect(choiceNamed(options, [], 'LEASE')).toBe('t:11111111-1111-4111-8111-111111111111');
    expect(choiceNamed(options, ['Power  of attorney'], 'power of attorney')).toBe('n:power of attorney');
    expect(choiceNamed(options, [], 'Engagement letter')).toBeNull();
  });
});

describe('what is sent', () => {
  const ticked = choicesOf(options, ['Power of attorney'], 'en');
  const form = { ticked, name: ' Rami ', byEmail: true, email: ' rami@olive.example ', dueOn: '', language: 'ar' as const };

  it('names each document once, by type, saved type or new name', () => {
    expect(askBody(form)).toEqual({
      documents: [{ documentType: 'id_card' }, { typeId: '11111111-1111-4111-8111-111111111111' }, { name: 'Power of attorney' }],
      recipient: { name: 'Rami', email: 'rami@olive.example' },
      language: 'ar',
    });
  });

  it('leaves the email out for a link and code, and keeps the date', () => {
    expect(askBody({ ...form, byEmail: false, dueOn: '2027-01-02' })).toMatchObject({ recipient: { name: 'Rami' }, dueOn: '2027-01-02' });
    expect(askBody({ ...form, byEmail: false }).recipient).not.toHaveProperty('email');
  });

  it('needs a document, a name, and an email only when it goes by email', () => {
    expect(askValid(form)).toBe(true);
    expect(askValid({ ...form, ticked: [] })).toBe(false);
    expect(askValid({ ...form, name: ' ' })).toBe(false);
    expect(askValid({ ...form, email: 'rami' })).toBe(false);
    expect(askValid({ ...form, email: '', byEmail: false })).toBe(true);
  });
});

describe('what a document offers', () => {
  it('can be added only when it opens, has a place and is not there already', () => {
    expect(canAdd(doc())).toBe(true);
    expect(canAdd(doc({ file: { state: 'CHECKING', mimeType: null, sizeBytes: null } }))).toBe(false);
    expect(canAdd(doc({ paper: null }))).toBe(false);
    expect(canAdd(doc({ paper: { kind: 'owner_id', current: { id: 'p', savedAt: '' }, added: true } }))).toBe(false);
  });

  it('takes only empty places with Add all', () => {
    const taken = doc({ id: 'd2', paper: { kind: 'incorporation_certificate', current: { id: 'p', savedAt: '' }, added: false } });
    expect(forEmptyPlaces([doc(), taken]).map((d) => d.id)).toEqual(['d1']);
  });

  it('says one word', () => {
    expect(documentTag(doc(), 'COMPLETED')?.key).toBe('received');
    expect(documentTag(doc({ status: 'PENDING', file: null }), 'PENDING')?.key).toBe('asked');
    expect(documentTag(doc({ status: 'PENDING', file: null }), 'CANCELLED')).toBeNull();
    expect(documentTag(doc({ file: { state: 'REFUSED', mimeType: null, sizeBytes: null } }), 'COMPLETED')?.key).toBe('refused');
  });
});

describe('a request’s state', () => {
  it('is coloured only when something is wrong', () => {
    expect(requestState({ status: 'PENDING', overdue: false, notDelivered: false })).toEqual({ key: 'open', tone: null });
    expect(requestState({ status: 'COMPLETED', overdue: false, notDelivered: false })).toEqual({ key: 'completed', tone: null });
    expect(requestState({ status: 'PENDING', overdue: true, notDelivered: false }).tone).toBe('overdue');
    expect(requestState({ status: 'PENDING', overdue: true, notDelivered: true }).key).toBe('notDelivered');
    expect(requestState({ status: 'DECLINED', overdue: false, notDelivered: false }).tone).toBe('error');
  });
});

describe('passing the link on', () => {
  it('opens WhatsApp on an international number, in the client’s language, without any code', () => {
    const url = new URL(whatsappInvite('+972 52-123-4567', 'en', 'https://m.example/r#abc'));
    expect(url.pathname).toBe('/972521234567');
    expect(url.searchParams.get('text')).toBe('Hello, please send the requested documents through this link:\nhttps://m.example/r#abc');
    expect(url.searchParams.get('text')).not.toMatch(/\d{6}/);
  });

  it('opens the chat list for a number it cannot dial', () => {
    expect(new URL(whatsappInvite('052-1234567', 'ar', 'https://m.example/r')).pathname).toBe('/');
  });

  it('spaces the code', () => expect(spacedCode('482913')).toBe('482 913'));
});

describe('every refusal has its own short message', () => {
  const refused = (reason: string) => new ApiError(409, 'CONFLICT', 'x', { reason });
  it.each(['REQUESTS_OFF', 'TYPE_NOT_OFFERED', 'TYPE_LIST_FULL', 'FILE_NOT_READY', 'REMINDED', 'NO_EMAIL', 'NOT_SENT', 'REQUEST_CLOSED', 'SIGNED', 'DOCUMENT_CHANGED', 'PAPER_CHANGED', 'TYPE_CAP'])('%s', (reason) => {
    expect(requestProblem(refused(reason))).not.toBe('failed');
  });
  it('falls back for anything else', () => expect(requestProblem(new Error('x'))).toBe('failed'));
});
