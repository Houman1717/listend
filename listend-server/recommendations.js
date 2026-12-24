// "Picked for You" and "Hidden Gems", the grid on the Search tab.
//
// Both come from one in-memory model of everyone's album ratings. It's built
// from the rows computeCommunityTopRated already reads twice an hour, so it
// costs no database reads of its own.

const LIKE = 8;              // a rating that counts as loving an album
const MIN_LIKES = 5;         // fewer than this says too little about someone's taste
const NEIGHBOURS = 80;       // members with the closest taste
const MIN_PICKS = 18;        // fewer than this and Hidden Gems is the better grid
const MIN_VOUCHES = 3;       // of them must love an album, so no pick is traceable to one person
const GEM_RATINGS = [15, 80];
const GEM_MIN_AVG = 8.5;
const DAY = 24 * 60 * 60 * 1000;

/** "freddie gibbs & madlib" and "freddie gibbs" are the same act here. */
function leadArtist(artist) {
  return artist.split(/,| & | and | x | feat\.? | with /i)[0].replace(/[^\p{L}\p{N}]+/gu, '') || artist;
}

/**
 * Looser than the album key, for "have they already got this one?": editions
 * without brackets ("CHROMAKOPIA +", "DAMN. COLLECTORS EDITION.") and differently
 * credited artists count as the album they have.
 */
function matchKey(albumKey) {
  const [title, artist] = albumKey.split('::');
  const plain = title
    .replace(/[\s\-–—:]+((super |the )?(deluxe|expanded|complete|bonus|collector'?s|collectors|special|anniversary)( edition| version)?|\+)[\s.]*$/i, '')
    .replace(/[^\p{L}\p{N}]+/gu, '');
  return `${plain || title}::${leadArtist(artist)}`;
}

/** `rows`: user_albums rows with a rating. `albumKey` merges editions of an album. */
function buildTasteModel(rows, { albumKey, tallyRepresentative, pickRepresentative, tallyYear, mostCommonYear }) {
  const byKey = new Map();
  const albums = [];
  const users = new Map(); // user id → Map(album index → { sum, n }), then → rating
  for (const r of rows) {
    if (!r.spotify_id || !r.user_id || !r.title || !r.artist || !(r.rating > 0)) continue;
    const key = albumKey(r.title, r.artist);
    let i = byKey.get(key);
    if (i === undefined) {
      i = albums.length;
      byKey.set(key, i);
      albums.push({ key, match: matchKey(key), reps: new Map(), years: new Map(), artistKey: leadArtist(key.split('::')[1]), sum: 0, count: 0, likers: [] });
    }
    tallyRepresentative(albums[i].reps, r);
    tallyYear(albums[i].years, r.year);
    let ratings = users.get(r.user_id);
    if (!ratings) users.set(r.user_id, ratings = new Map());
    const e = ratings.get(i) ?? { sum: 0, n: 0 };
    e.sum += r.rating; e.n++;
    ratings.set(i, e);
  }
  for (const [id, ratings] of users) {
    for (const [i, e] of ratings) {
      const rating = e.sum / e.n; // one vote per person, however many editions
      ratings.set(i, rating);
      albums[i].sum += rating;
      albums[i].count++;
      if (rating >= LIKE) albums[i].likers.push(id);
    }
  }
  for (const a of albums) {
    a.avg = a.sum / a.count;
    // Sharing a rare favourite says far more about taste than sharing OK Computer.
    a.weight = Math.log(1 + users.size / (1 + a.likers.length));
    a.album = { ...pickRepresentative(a.reps), year: mostCommonYear(a.years) };
    delete a.reps; delete a.years; delete a.sum;
  }
  // How much each member loves in total, so people who love everything don't match everyone.
  const reach = new Map();
  for (const [id, ratings] of users) {
    let total = 0;
    for (const [i, rating] of ratings) if (rating >= LIKE) total += albums[i].weight ** 2;
    reach.set(id, Math.sqrt(total));
  }
  return { byKey, albums, users, reach };
}

/** Same order all day (or week) for one person, different the next. */
function shuffleKey(seed, text) {
  let h = 2166136261;
  for (const c of `${seed}:${text}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13;
  return h >>> 0;
}
function shuffled(entries, seed) {
  return [...entries].sort((a, b) => shuffleKey(seed, a.key) - shuffleKey(seed, b.key));
}

/** Best first, at most one album per artist. */
function onePerArtist(entries, limit) {
  const artists = new Set();
  const out = [];
  for (const e of entries) {
    if (artists.has(e.artistKey)) continue;
    artists.add(e.artistKey);
    out.push(e);
    if (out.length === limit) break;
  }
  return out;
}

/**
 * Albums loved by the members whose taste is closest to this one's.
 * `rated`: Map(album key → rating), `known`: Set of matchKeys never to show.
 * Null when there isn't enough to go on.
 */
function pickForMember(model, userId, rated, known, limit, now = Date.now()) {
  const likes = [];
  for (const [key, rating] of rated) {
    const i = model.byKey.get(key);
    if (i !== undefined && rating >= LIKE) likes.push(i);
  }
  if (likes.length < MIN_LIKES) return null;

  const shared = new Map();
  let own = 0;
  for (const i of likes) {
    const { weight, likers } = model.albums[i];
    own += weight ** 2;
    for (const id of likers) {
      if (id === userId) continue;
      const s = shared.get(id) ?? { score: 0, n: 0 };
      s.score += weight ** 2; s.n++;
      shared.set(id, s);
    }
  }
  const neighbours = [...shared]
    // One or two albums in common is a coincidence, not a shared taste.
    .map(([id, s]) => ({ id, sim: (s.score / (Math.sqrt(own) * model.reach.get(id))) * (s.n / (s.n + 4)) }))
    .sort((a, b) => b.sim - a.sim)
    .slice(0, NEIGHBOURS);

  const scores = new Map();
  for (const { id, sim } of neighbours) {
    for (const [i, rating] of model.users.get(id)) {
      const a = model.albums[i];
      if (known.has(a.match)) continue;
      const s = scores.get(i) ?? { score: 0, vouches: 0 };
      s.score += sim * (rating - 7); // a 5 from someone like you counts against it
      if (rating >= LIKE) s.vouches++;
      scores.set(i, s);
    }
  }
  const ranked = [...scores]
    .filter(([i, s]) => s.vouches >= MIN_VOUCHES && s.score > 0 && model.albums[i].avg >= 7 && model.albums[i].album.artworkUrl)
    // Without this everyone gets the same famous albums.
    .map(([i, s]) => ({ ...model.albums[i], score: s.score / Math.sqrt(model.albums[i].count + 10) }))
    .sort((a, b) => b.score - a.score);
  const best = onePerArtist(ranked, limit * 2);
  if (best.length < MIN_PICKS) return null;
  // The strongest third always shows; the rest changes daily.
  const fixed = best.slice(0, Math.floor(limit / 3));
  const rest = shuffled(best.slice(fixed.length), `${userId}${Math.floor(now / DAY)}`).slice(0, limit - fixed.length);
  return [...fixed, ...rest].map(e => e.album);
}

/** Few have heard them, and those who have love them. A new set every week. */
function hiddenGems(model, known, limit, now = Date.now()) {
  const [min, max] = GEM_RATINGS;
  const pool = model.albums
    .filter(a => a.count >= min && a.count <= max && a.avg >= GEM_MIN_AVG && a.album.artworkUrl && !known.has(a.match))
    .sort((a, b) => b.avg - a.avg);
  return shuffled(onePerArtist(pool, Infinity), `week${Math.floor(now / (7 * DAY))}`).slice(0, limit).map(e => e.album);
}

module.exports = { matchKey, buildTasteModel, pickForMember, hiddenGems };
