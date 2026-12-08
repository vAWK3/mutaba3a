import { describe, it, expect } from 'vitest';
import { fullIdQuery, matchClient, matchedFieldEvent, matchedValue, type SearchableClient } from '../clientSearch';

/** MUT-1408 (epic MUT-1400): which field of a client a query matches, over the shared fold. */

const rana: SearchableClient = {
  name: 'ستوديو الأمل',
  ownerName: 'أحمد حداد',
  ownerEmail: 'rana@studio.example',
  ownerPhone: '+972 50-123-4567',
  contactPhone: null,
  clientNumber: 204,
  identity: { legalName: 'Amal Studio Ltd', tradeName: 'Amal', companyNumber: '515234567', idLast4: '1234', withholdingFileNumber: '912345678' },
};

describe('matchClient', () => {
  it('matches the user name, owner, legal name, trade name and email, ignoring case, spaces and letter variants', () => {
    expect(matchClient(rana, 'ستوديو')).toBe('name');
    expect(matchClient(rana, 'احمد')).toBe('ownerName');
    expect(matchClient(rana, 'أحمد')).toBe('ownerName');
    expect(matchClient(rana, 'AMAL STUDIO')).toBe('legalName');
    expect(matchClient(rana, 'amal')).toBe('tradeName');
    expect(matchClient(rana, 'rana@studio')).toBe('email');
  });

  it('matches a name with Arabic hamza, ta marbuta and diacritics left off or added', () => {
    expect(matchClient({ name: 'مُؤَسَّسَة النور' }, 'موسسه النور')).toBe('name');
    expect(matchClient({ name: 'מלכה כהן' }, 'מלכ')).toBe('name');
    expect(matchClient({ name: 'שָׁלוֹם' }, 'שלום')).toBe('name');
    // the field whose value the query equals or starts wins over one that only contains it
    expect(matchClient({ name: 'x', identity: { legalName: 'Amal Design Ltd', tradeName: 'Amal', companyNumber: null, idLast4: null, withholdingFileNumber: null } }, 'amal')).toBe('tradeName');
  });

  it('matches the client number as a prefix from three digits, the company and withholding numbers anywhere, the ID by its last four', () => {
    expect(matchClient(rana, '204')).toBe('clientNumber');
    expect(matchClient(rana, '٢٠٤')).toBe('clientNumber');
    expect(matchClient(rana, '515-234')).toBe('companyNumber');
    expect(matchClient(rana, '2345')).toBe('companyNumber');
    expect(matchClient(rana, '1234')).toBe('idNumber');
    expect(matchClient(rana, '912 345')).toBe('withholdingFile');
  });

  it('matches a phone in any spelling of the same number', () => {
    expect(matchClient(rana, '0501234567')).toBe('phone');
    expect(matchClient(rana, '050-123')).toBe('phone');
    expect(matchClient(rana, '+972501234567')).toBe('phone');
  });

  it('asks three digits before a number matches, so short ones do not light half the book', () => {
    expect(matchClient(rana, '20')).toBeNull();
    expect(matchClient(rana, '2')).toBeNull();
  });

  it('falls back to the text fields for a query of digits (a client called "24 Hour Cafe")', () => {
    expect(matchClient({ name: '24 Hour Cafe' }, '24 h')).toBe('name');
  });

  it('matches nothing it does not hold, and everything for an empty query', () => {
    expect(matchClient(rana, 'zzz')).toBeNull();
    expect(matchClient({ name: 'Plain', identity: null }, '515')).toBeNull();
    expect(matchClient(rana, '  ')).toBe('name');
  });
});

describe('the full ID lookup', () => {
  it('asks the server for a typed 8 or 9 digit number only', () => {
    expect(fullIdQuery('123456782')).toBe('123456782');
    expect(fullIdQuery('123-456-782')).toBe('123456782');
    expect(fullIdQuery('٢٣٤٥٦٧٨٣')).toBe('23456783');
    expect(fullIdQuery('1234567')).toBeNull();
    expect(fullIdQuery('1234567890')).toBeNull();
    expect(fullIdQuery('+972501234')).toBeNull();
    expect(fullIdQuery('Safa 123456782')).toBeNull();
  });
});

describe('what the table shows for a match', () => {
  it('names the event field in snake case, never the query', () => {
    expect(matchedFieldEvent('withholdingFile')).toBe('withholding_file');
    expect(matchedFieldEvent('idLookup')).toBe('id_lookup');
    expect(matchedFieldEvent('clientNumber')).toBe('client_number');
  });

  it('gives the value of a field that has no column, and the ID masked', () => {
    expect(matchedValue(rana, 'tradeName')).toBe('Amal');
    expect(matchedValue(rana, 'idNumber')).toBe('•••••1234');
    expect(matchedValue(rana, 'name')).toBeNull();
    expect(matchedValue({ name: 'x' }, 'phone')).toBeNull();
  });
});
