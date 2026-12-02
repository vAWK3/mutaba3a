import { DOMAIN_LIST_NAMES, isListedDomain, loadDomainList } from './lists.js';
import { domainOf } from './screen.js';

/** The webmail, disposable and relay lists (read once per process, on first use); a domain on any of them is nobody's own. */
let sharedLists: ReadonlySet<string>[] | null = null;
const sharedMailDomainLists = () => (sharedLists ??= DOMAIN_LIST_NAMES.map((name) => loadDomainList(name)));

/**
 * MUT-559 (D4): two normalised addresses on exactly the same domain (no subdomains) when that domain is a business's
 * own: never a free-webmail, disposable or relay domain, where sharing a domain says nothing about sharing a firm.
 * MUT-580 reuses it for a partner's colleague.
 */
export function onSameBusinessDomain(a: string, b: string): boolean {
  const domain = domainOf(a);
  if (domainOf(b) !== domain) return false;
  return !sharedMailDomainLists().some((list) => isListedDomain(domain, list));
}
