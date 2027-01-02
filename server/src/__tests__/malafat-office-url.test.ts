import { describe, expect, it } from 'vitest';
import { malafatOfficeUrlOf } from '../malafat/office-url.js';
import { delegatedHarness, lawyer, malafatFirm } from './helpers/delegated.js';
import { read } from './helpers/oauth-agent.js';
import type { MalafatRole } from '../repositories/ports.js';

/** MUT-2611: where a Malafat firm's name and currency are changed, from the name Malafat gave its connection. */

describe('malafatOfficeUrlOf', () => {
  it('reads the address Malafat named', () => {
    expect(malafatOfficeUrlOf('Sader Law (sader.malafat.app)')).toBe('https://sader.malafat.app');
    expect(malafatOfficeUrlOf('Sader (Law) (sader-law.malafat.app)')).toBe('https://sader-law.malafat.app');
  });

  it.each([null, undefined, '', 'Sader Law', 'Sader (sader.malafat.app.evil.com)', 'Sader (evil.com)', 'Sader (evil.com/.malafat.app)', 'Sader (a@sader.malafat.app)', 'Sader (sader.malafat.app) Ltd'])(
    'answers null for %s',
    (name) => {
      expect(malafatOfficeUrlOf(name)).toBeNull();
    },
  );
});

describe('GET /v1/me on a Malafat firm', () => {
  async function profileOf(role: MalafatRole, connectionName: string, boundByKey = true) {
    const h = await delegatedHarness({ app: {} });
    const office = await malafatFirm(h);
    const connection = (await h.store.integrations.findByOrganizationAndProvider(office.organizationId, 'MALAFAT'))!;
    await h.store.integrations.connect({ organizationId: office.organizationId, provider: 'MALAFAT', externalTenantId: connection.externalTenantId, displayName: connectionName, connectedByApiKeyId: boundByKey ? connection.connectedByApiKeyId! : null, at: new Date() });
    const me = await read(await h.app.request('/v1/me', { headers: (await lawyer(h, office, role)).cookie }));
    return me.profiles.find((p: { id: string }) => p.id === office.organizationId);
  }

  it('gives a Partner the firm’s address', async () => {
    expect((await profileOf('PARTNER', 'Sader Law (sader.malafat.app)')).malafatUrl).toBe('https://sader.malafat.app');
  });

  it.each(['BOOKKEEPER', 'ASSOCIATE'] as const)('gives a %s none', async (role) => {
    expect(await profileOf(role, 'Sader Law (sader.malafat.app)')).not.toHaveProperty('malafatUrl');
  });

  it('gives none where no key of Malafat named the connection', async () => {
    expect(await profileOf('PARTNER', 'Sader (other.malafat.app)', false)).not.toHaveProperty('malafatUrl');
  });

  it('gives none where the connection names no address', async () => {
    expect(await profileOf('PARTNER', 'Sader Law')).not.toHaveProperty('malafatUrl');
  });
});
