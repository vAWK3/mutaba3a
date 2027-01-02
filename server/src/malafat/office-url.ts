/**
 * MUT-2611: a connected firm's Malafat address, from the name Malafat gave the connection when it bound the firm
 * ("Sader Law (sader.malafat.app)"). Nothing is guessed: any other name answers null. Only a malafat.app address can
 * come out, whatever the name holds, so a client may open it.
 */
const NAMED_HOST = /\(([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)\.malafat\.app\)$/;

export function malafatOfficeUrlOf(connectionName: string | null | undefined): string | null {
  const slug = NAMED_HOST.exec(connectionName ?? '')?.[1];
  return slug ? `https://${slug}.malafat.app` : null;
}
