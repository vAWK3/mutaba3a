import { randomUUID } from 'node:crypto';

/** MUT-2651: every firm has one owner, so a spec that makes a firm through the operator route makes an account to own it. */
export async function firmOwner(origin: string, adminToken: string): Promise<string> {
  const email = `qa-firm-owner-${randomUUID().slice(0, 8)}@malafat.qa`;
  const res = await fetch(`${origin}/admin/v1/users`, {
    method: 'POST',
    headers: { 'x-admin-token': adminToken, 'content-type': 'application/json' },
    body: JSON.stringify({ email, displayName: 'QA Firm Owner', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', locale: 'en' }),
  });
  if (!res.ok) throw new Error(`firm owner account: ${res.status} ${await res.text()}`);
  return email;
}
