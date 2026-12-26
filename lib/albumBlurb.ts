// One or two sentences on what makes an album worth hearing, cut out of its
// encyclopedia entry. Those always open with who made it and when, which the page
// already says, so the opening line is skipped and the rest is ranked.

const MATTERS: [RegExp, number][] = [
  [/\b(influential|(key|major|huge|big|considerable|lasting) influence|influence on|influenced (many|countless|artists|later|generations)|pioneer\w*|groundbreaking|landmark|forerunner|seminal|breakthrough (album|release|record|for|in)|masterpiece|revolution\w*|innovati\w+|redefin\w+|popularis\w+|populariz\w+)\b/i, 4],
  [/\b(greatest|best) (album|record|work|rock|debut|soul|jazz)|\b(among|one of) the (greatest|best|most|first)\b|\bof all time\b/i, 4],
  [/\bfirst (ever|album to|rap|hip[- ]hop|record to|double|live|artist|band|female|woman|black)\b/i, 3],
  [/\b(best[- ]selling|fastest[- ]selling|Grammy|Mercury Prize|Album of the Year|National Recording Registry|Hall of Fame)\b/i, 3],
  [/\b(considered|regarded|recogni[sz]ed|hailed|credited|cited|acclaim\w*|classic|signature|definitive)\b/i, 3],
  [/\b(departure from|experiment\w*|blend\w*|fus(ed|es|ing)|combin\w+|incorporat\w+|unusual|concept album|transition|reinvent\w*)\b/i, 2],
  [/\b(inspired by|written (about|after|during|in)|themes?|lyrics|explores?|reflects?|aftermath|recorded (the songs|live|alone|in (a|his|her|their)))\b/i, 2],
  [/\b(million copies|number one|topped|commercial success|hit singles?)\b/i, 1],
];
const DULL: [RegExp, number][] = [
  [/\b1001 Albums\b/i, 9],
  [/\b(reissued?|re-released?|remastered|bonus tracks?|deluxe|box set|compact disc|catalogue number|liner notes|certified|engineer\w*|mastering|artwork|cover photo\w*|music video)\b/i, 3],
  [/\b(released (on|in|by)|was released|recording (sessions|took place)|was (recorded (at|on|in)|produced by))/i, 2],
  // Chart runs, and lines that lean on the one before them.
  [/\b(no\.|number|#) ?\d+/i, 2],
  [/^(However|Though|Although|But|This|These|They|Both|Other|Another|Also|Despite this|As a result|He|She|His|Her)\b/, 2],
];
const CUT_SHORT = /(?:\b(?:no|vol|dr|mr|mrs|ms|st|jr|sr|vs|feat|ft|pt|u\.s|u\.k|d\.c|[A-Z])\.|\.\.\.)$/i;

function sentences(paragraph: string): string[] {
  const out: string[] = [];
  let open = '';
  for (const part of paragraph.split(/\s+(?=["“'(]?[A-Z0-9])/)) {
    open = open ? `${open} ${part}` : part;
    if (/[.!?]["”')]*$/.test(part) && !CUT_SHORT.test(part)) { out.push(open); open = ''; }
  }
  // An unfinished tail means the entry was cut off mid-sentence.
  return out;
}

const score = (s: string) =>
  MATTERS.reduce((n, [re, p]) => n + (re.test(s) ? p : 0), 0) - DULL.reduce((n, [re, p]) => n + (re.test(s) ? p : 0), 0);

const MAX = 230;

/** `matters` is false when nothing in the entry says so, and it's just about the album. */
export function albumBlurb(text: string): { text: string; matters: boolean } | null {
  const all = text
    .split(/\n+/)
    .flatMap(p => sentences(p.replace(/\[\d+\]/g, '').replace(/\s+/g, ' ').trim()));
  const rest = all.slice(1).map((s, i) => ({ s, i, score: score(s) })).filter(x => x.s.length >= 40 && x.s.length <= MAX);
  if (rest.length === 0) return null;
  const best = rest.reduce((a, b) => (b.score > a.score ? b : a));
  if (best.score < 0) return null;
  // Its neighbour comes along when there's room and it adds something.
  const next = rest.find(x => x.i === best.i + 1 && x.score > 0 && best.s.length + x.s.length < MAX);
  return { text: next ? `${best.s} ${next.s}` : best.s, matters: best.score >= 3 };
}
