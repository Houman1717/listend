// Search for people typing. Apple's own search wants the exact spelling: "rumors"
// answers with five unknown records and never Rumours. So what's typed is also
// matched, typos and half-typed words included, against what members have logged,
// and among the matches the most logged come first.
//
// Pages that look an artist up by exact name don't use this — they need that
// name, not the famous one that's spelled nearly the same.

const fold = s => (s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const key = s => fold(s).replace(/[^\p{L}\p{N}]/gu, '');
const wordsOf = s => fold(s).split(/[\s\-–—/&,.:;!?()[\]"“”]+/).map(key).filter(Boolean);
const plainTitle = t => (t ?? '')
  .replace(/\s*[([][^)\]]*[)\]]/g, '')
  .replace(/\s*-\s*(single|ep)\s*$/i, '')
  .trim() || (t ?? '');

/** "thewall" and "wall", so a leading The never matters. */
const keysOf = s => {
  const full = key(s);
  const bare = key(fold(s).replace(/^the\s+/, ''));
  return bare && bare !== full ? [full, bare] : [full];
};

/** Edits between two words (a swapped pair counts once), or max + 1 as soon as it's more than max. */
function edits(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2 = null;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (prev2 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      row.push(v);
      if (v < best) best = v;
    }
    if (best > max) return max + 1;
    prev2 = prev;
    prev = row;
  }
  return prev[b.length];
}

/** How many typos a word of this length may have. */
const allowed = len => (len < 4 ? 0 : len < 7 ? 1 : 2);

function parseQuery(q) {
  return { keys: keysOf(q), words: wordsOf(q) };
}

function describe(name, artist = '') {
  const title = plainTitle(name);
  return { tk: keysOf(title), ak: artist ? keysOf(artist) : [], tw: wordsOf(name), aw: wordsOf(artist) };
}

const some = (qs, ks, fn) => qs.some(q => ks.some(k => q && k && fn(q, k)));

const EXACT = 110;
const MATCH = 58;
const WEAK = 20;

/** How well a record fits what was typed: EXACT, down to WEAK for "Apple suggested it". */
function fit(q, e, typos) {
  if (some(q.keys, e.tk, (a, b) => a === b)) return EXACT;
  const startsWord = (w, list) => list.some(x => x.startsWith(w));
  const inTitle = q.words.map(w => startsWord(w, e.tw));
  const inArtist = q.words.map(w => startsWord(w, e.aw));
  const all = q.words.length > 0 && q.words.every((_, i) => inTitle[i] || inArtist[i]);
  // "kanye graduation": the artist and the record.
  if (all && inTitle.some((t, i) => t && !inArtist[i]) && inArtist.some((a, i) => a && !inTitle[i])) return 92;
  if (some(q.keys, e.ak, (a, b) => a === b)) return 84;
  if (some(q.keys, e.tk, (a, b) => b.startsWith(a))) return 76;
  if (some(q.keys, e.ak, (a, b) => b.startsWith(a))) return 70;
  if (all) return 62;
  const joined = e.tk[0] + (e.ak[0] ?? '');
  if (q.keys[0].length >= 4 && joined.includes(q.keys[0])) return MATCH;
  if (!typos) return WEAK;

  let best = WEAK;
  const near = (list, whole, start) => {
    for (const a of q.keys) {
      const max = allowed(a.length);
      if (!max) continue;
      for (const b of list) {
        const d = edits(a, b, max);
        if (d <= max) best = Math.max(best, whole - 7 * d);
        // Half-typed as well as misspelled: "fleetwod m".
        if (a.length >= 5 && b.length > a.length) {
          const s = edits(a, b.slice(0, a.length), max);
          const s1 = edits(a, b.slice(0, a.length + 1), max);
          const m = Math.min(s, s1);
          if (m <= max) best = Math.max(best, start - 5 * m);
        }
      }
    }
  };
  near(e.tk, 95, 70);
  near(e.ak, 80, 66);
  if (best < 60 && q.words.length > 1) {
    const close = (w, list) => list.some(x => x.startsWith(w) || edits(w, x, allowed(w.length)) <= allowed(w.length));
    const t = q.words.map(w => close(w, e.tw));
    const a = q.words.map(w => close(w, e.aw));
    if (q.words.every((_, i) => t[i] || a[i])) best = Math.max(best, t.some((x, i) => x && !a[i]) && a.some((x, i) => x && !t[i]) ? 76 : MATCH);
  }
  return best;
}

const loud = (n, weight, cap) => Math.min(cap, weight * Math.log10(1 + (n ?? 0)));

/** Another take on a song. The song itself is what people mean, unless they typed this too. */
const OTHER_TAKE = /[([-].*\b(live|demo|remix|mix|acoustic|session|sessions|unplugged|rehearsal|sped up|slowed|a cappella|radio edit|alternate|outtake|version)\b/i;
const JUNK = /\b(karaoke|tribute|covers?|instrumentals?|8[- ]?bit|lullab(y|ies)|in the style of|originally performed|made famous|kidz bop|performs|piano version|metal version)\b/i;

/**
 * What members have logged, ready to search.
 * `albums`: [{ id, title, artist, count }], `songs`: the same. Same record under
 * several editions or ids: counts are added up and the most logged one stands for it.
 */
function buildIndex({ albums, songs }, minCount = 3) {
  const group = rows => {
    const groups = new Map();
    for (const r of rows) {
      const k = `${key(plainTitle(r.title))}|${key(r.artist)}`;
      const g = groups.get(k);
      if (!g) groups.set(k, { ...r, top: r.count });
      else {
        g.count += r.count;
        if (r.count > g.top) Object.assign(g, { id: r.id, title: r.title, artist: r.artist, top: r.count });
      }
    }
    return groups;
  };
  const albumGroups = group(albums);
  const songGroups = group(songs);
  const artists = new Map();
  for (const a of albumGroups.values()) {
    const k = key(a.artist);
    if (!k || k === 'variousartists') continue;
    const g = artists.get(k);
    if (!g) artists.set(k, { title: a.artist, count: a.count, albumId: a.id, top: a.top });
    else {
      g.count += a.count;
      if (a.top > g.top) Object.assign(g, { albumId: a.id, top: a.top, title: a.artist });
    }
  }
  // "Drake & 21 Savage" is a credit on a record, not an artist with a page.
  for (const g of artists.values()) {
    const first = artists.get(key(g.title.split(/\s*(?:,|&)\s*/)[0]));
    if (first && first !== g && first.count > g.count) g.credit = true;
  }
  const list = (groups, withArtist) => [...groups.values()]
    .filter(r => r.count >= minCount && !r.credit)
    .sort((a, b) => b.count - a.count)
    .map(r => ({ ...r, ...describe(r.title, withArtist ? r.artist : '') }));
  return {
    albumIds: new Map(albums.map(a => [a.id, a.count])),
    albums: albumGroups, songs: songGroups, artists,
    lists: { album: list(albumGroups, true), track: list(songGroups, true), artist: list(artists, false) },
  };
}

const popularity = (index, type, r) => {
  if (type === 'artist') return loud(index.artists.get(key(r.name))?.count, 20, 80);
  const groups = type === 'album' ? index.albums : index.songs;
  const whole = groups.get(`${key(plainTitle(r.title))}|${key(r.artist)}`)?.count ?? 0;
  // An edition few people picked sits just behind the one most did.
  const own = type === 'album' ? Math.max(index.albumIds.get(r.id) ?? 0, whole / 3) : whole;
  return loud(own, 22, 70) + loud(index.artists.get(key(r.artist))?.count, 5, 15);
};

const TYPO_POOL = 5000;

/**
 * What members have logged that fits. `typos` is off when something well known
 * is spelled just as they typed it, so "Drakeo" stays Drakeo.
 */
function suggest(index, type, q, limit) {
  const parsed = parseQuery(q);
  if (!parsed.keys[0]) return { picks: [], typos: false };
  // Checking for typos is the slow part, and only worth it for well-known ones.
  const run = typos => (typos ? index.lists[type].slice(0, TYPO_POOL) : index.lists[type])
    .map(e => ({ e, f: fit(parsed, e, typos) }))
    .filter(x => x.f >= MATCH);
  let hits = run(false);
  const typos = !hits.some(x => x.e.count >= 15);
  if (typos) hits = run(true);
  const weight = type === 'artist' ? 20 : 22;
  return {
    typos,
    picks: hits.map(x => ({ ...x, s: x.f + loud(x.e.count, weight, 80) })).sort((a, b) => b.s - a.s).slice(0, limit).map(x => x.e),
  };
}

/** `results`: Apple's, in its order, then our own picks marked `own`. `sameRecord` keys editions that are one record. */
function rank(index, type, q, results, { typos, sameRecord, hasImage, limit = 25 }) {
  const parsed = parseQuery(q);
  const wantsJunk = JUNK.test(q);
  const scored = results.map((r, i) => {
    const name = type === 'artist' ? r.name : r.title;
    const f = fit(parsed, describe(name, type === 'artist' ? '' : r.artist), typos);
    const pop = popularity(index, type, r);
    let score = f + (f >= MATCH ? pop : pop / 2) + (r.own ? 8 : Math.max(0, 20 - i));
    if (!wantsJunk && JUNK.test(`${name} ${r.artist ?? ''}`)) score -= 40;
    if (type === 'track' && OTHER_TAKE.test(name) && !OTHER_TAKE.test(`(${q}`)) score -= 30;
    if (type === 'album' && /\s-\s*single\s*$/i.test(r.title) && f !== 92) score -= 30;
    if (type === 'album' && /^various artists$/i.test(r.artist ?? '')) score -= 10;
    if (type === 'artist' && !hasImage(r)) score -= 25;
    return { r, i, f, score };
  }).sort((a, b) => b.score - a.score || a.i - b.i);

  const seen = new Set();
  const takes = new Map();
  const out = [];
  for (const x of scored) {
    const k = type === 'artist' ? key(x.r.name) || x.r.id : `${sameRecord(x.r.title)}|${key(x.r.artist)}`;
    if (seen.has(k) || seen.has(x.r.id)) continue;
    // Two takes of one song at most, or Nirvana's fill the page.
    if (type === 'track') {
      const song = `${key(plainTitle(x.r.title))}|${key(x.r.artist)}`;
      if ((takes.get(song) ?? 0) >= 2) continue;
      takes.set(song, (takes.get(song) ?? 0) + 1);
    }
    seen.add(k).add(x.r.id);
    out.push(x);
  }
  // Something little known by exactly this name still shows near the top.
  const at = out.findIndex(x => x.f === EXACT);
  if (at > 3) out.splice(3, 0, ...out.splice(at, 1));
  return out.slice(0, limit).map(({ r: { own, ...r } }) => r);
}

module.exports = { buildIndex, suggest, rank };
