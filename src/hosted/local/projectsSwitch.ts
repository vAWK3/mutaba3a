/**
 * MUT-1456 (ADR-475): whether the signed-out portal shows projects instead of expense groups. The build's flag
 * (VITE_PROJECTS_V2), set with the server's PROJECTS_V2, which decides signed in.
 */
export function projectsSignedOut(): boolean {
  return (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_PROJECTS_V2 === 'true';
}
