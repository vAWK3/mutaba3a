/**
 * MUT-1043 (web standard WO-3): the website answers on its old Netlify host (`*.netlify.app`, config/hosts.json
 * `legacy.landing`) as well as on the apex. Every page there carries `X-Robots-Tag: noindex`, so search engines
 * index the apex alone; the pages' canonical tags already point there. Netlify runs this edge function on every
 * deploy made from this checkout (`netlify deploy`), and on no host but `*.netlify.app` does it change anything.
 * Once config/hosts.json reaches stage "redirect", the old host's pages are sent on and this stays harmless.
 */

/** Netlify's own hosts: the legacy landing, deploy previews and branch deploys. */
export const NETLIFY_HOST_SUFFIX = '.netlify.app';

export function isNetlifyHost(url: string): boolean {
  return new URL(url).hostname.endsWith(NETLIFY_HOST_SUFFIX);
}

interface EdgeContext {
  next: () => Promise<Response>;
}

export default async function legacyNoindex(request: Request, context: EdgeContext): Promise<Response> {
  const response = await context.next();
  if (!isNetlifyHost(request.url)) return response;
  const marked = new Response(response.body, response);
  marked.headers.set('X-Robots-Tag', 'noindex');
  return marked;
}

// Hashed assets never reach a search index as pages; skipping them keeps the invocations to page loads
export const config = { path: '/*', excludedPath: ['/assets/*'] };
