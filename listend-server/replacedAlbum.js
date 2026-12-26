// ── Albums Apple has re-issued under a new id ─────────────────────────────────
// Labels re-deliver records, and the old catalog id then 404s in every country:
// Songs in the Key of Life for its 50th anniversary, all of Queen, most of Mac
// DeMarco. Everyone's logs still hold the old id, so the album page had no
// tracklist. This picks the same record out of a fresh Apple search.

const NOTE = /\s*[([][^)\]]*(remaster|anniversary|deluxe|edition|reissue|bonus|expanded|version|explicit)[^)\]]*[)\]]/gi;
const baseTitle = s => (s ?? '').replace(NOTE, '').replace(/\s+-\s+(ep|single)\s*$/i, '');

/**
 * `want` = { id, title, artist, year }; `items` = Apple search results, in
 * Apple's order. Returns the matching item, or null: no tracklist beats the
 * wrong record's.
 */
function pickReplacement(want, items, normalizeKey) {
  const artist = normalizeKey(want.artist);
  const title = normalizeKey(want.title);
  const base = normalizeKey(baseTitle(want.title));
  if (!artist || !base) return null;

  const single = /\s-\s*single\s*$/i;

  const matches = items
    .filter(i => {
      if (i.id === want.id) return false;
      // An album's title track shares its name.
      if (single.test(i.attributes?.name ?? '') && !single.test(want.title)) return false;
      const by = normalizeKey(i.attributes?.artistName);
      return by === artist && normalizeKey(baseTitle(i.attributes?.name)) === base;
    })
    .map(i => {
      const year = parseInt(i.attributes?.releaseDate?.slice(0, 4) ?? '0', 10);
      const name = i.attributes?.name ?? '';
      return {
        item: i,
        sameYear: !want.year || !year || Math.abs(year - want.year) <= 1,
        // The title as logged, then the same record remastered, then bigger editions.
        rank: normalizeKey(name) === title ? 0
          : /deluxe|expanded|bonus/i.test(name) ? 2 : 1,
      };
    })
    .sort((a, b) => a.rank - b.rank);

  const sameYear = matches.find(m => m.sameYear);
  if (sameYear) return sameYear.item;
  // A re-issue can carry its own year. Not for a self-titled record, though:
  // artists have several of those, told apart by nothing but the year.
  return base !== artist && matches[0]?.rank <= 1 ? matches[0].item : null;
}

module.exports = { pickReplacement };
