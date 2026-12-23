/**
 * MUT-2271: the website's apex, read from the build's terms address (MUTABA3A_PUBLIC_ORIGIN, from config/hosts.json,
 * ADR-155), so no code names the domain. Null when the build sets none (tests): the server's check still refuses a
 * link elsewhere.
 */
export function siteDomain(): string | null {
  const base = typeof __TERMS_URL__ !== 'undefined' ? __TERMS_URL__ : '';
  if (!base) return null;
  const host = new URL(base).hostname;
  return host.startsWith('www.') ? host.slice(4) : host;
}

/** An https link on the site, the apex or its www. */
export function onSite(url: string, domain: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && (u.hostname === domain || u.hostname === `www.${domain}`);
  } catch {
    return false;
  }
}
