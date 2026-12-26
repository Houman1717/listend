// Strips accents and case, so "JAŸ-Z" and "Jay-Z" are the same person.
const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

const BETWEEN_NAMES = String.raw`\s*[,&+/;]\s*|\s+(?:x|and|with|vs\.?|feat\.?|ft\.?|featuring)\s+`;

/**
 * Whether an album's credit names this artist, alone or among others:
 * "JAY-Z & Kanye West" and "¥$, Kanye West & Ty Dolla $ign" are both Kanye's.
 * Same rule as `isCreditedTo` in listend-server/index.js.
 */
export function isCreditedTo(credit: string, artist: string): boolean {
  const c = fold(credit), a = fold(artist);
  if (!a || c === a) return c === a;
  if (!c.includes(a)) return false;
  const name = a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|${BETWEEN_NAMES})${name}(?:$|${BETWEEN_NAMES})`).test(c);
}
