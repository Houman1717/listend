// @mentions in reviews. The review stores plain text ("loved it @houman"); which
// @names are real people is worked out by resolve_mentions() in the database,
// the same function that decides who gets the notification
// (supabase/add-review-mentions.sql — keep the @name rules in step with it).
import { supabase } from '@/lib/supabase';
import { fetchBlockedIds } from '@/lib/blocks';
import { fetchAllRowsIn } from '@/lib/supabaseQuery';
import { isAutoUsername } from '@/lib/userHandle';
import { fetchMembers, memberQuery, rankMembers, type MemberRow } from '@/lib/memberSearch';

/** An @name that isn't part of an email address or a link. */
const TOKEN_RE = /(^|[^A-Za-z0-9_@/])@([A-Za-z0-9_][A-Za-z0-9_.+-]*)/g;
/** What's being typed right before the cursor: "…@hou". */
const TYPING_RE = /(?:^|[^A-Za-z0-9_@/])@([A-Za-z0-9_.+-]{0,40})$/;
const MENTIONABLE_RE = /^[A-Za-z0-9_][A-Za-z0-9_.+-]*$/;

type Token = { /** Index of the "@". */ at: number; candidates: string[] };

// Older usernames can contain . + -, so "@sam." is tried as written, then
// without the trailing punctuation, then up to the first of those characters.
function findTokens(text: string): Token[] {
  const out: Token[] = [];
  for (const m of text.matchAll(TOKEN_RE)) {
    const raw = m[2];
    out.push({
      at: m.index! + m[1].length,
      candidates: [...new Set([raw, raw.replace(/[.+-]+$/, ''), raw.replace(/[.+-].*$/, '')])],
    });
  }
  return out;
}

export function mentionCandidates(text: string): string[] {
  return [...new Set(findTokens(text).flatMap(t => t.candidates))];
}

export type MentionPart = { text: string; /** Set when this part is a mention. */ username?: string };

/** Splits a review into plain text and mentions of accounts that exist. */
export function splitMentions(text: string, lookup: (name: string) => string | null | undefined): MentionPart[] {
  const parts: MentionPart[] = [];
  let pos = 0;
  for (const { at, candidates } of findTokens(text)) {
    const name = candidates.find(c => lookup(c));
    if (!name) continue;
    if (at > pos) parts.push({ text: text.slice(pos, at) });
    pos = at + 1 + name.length;
    parts.push({ text: text.slice(at, pos), username: lookup(name)! });
  }
  if (pos < text.length) parts.push({ text: text.slice(pos) });
  return parts;
}

// ─── Looking names up ─────────────────────────────────────────────────────────

// Typed name → the account's real username, or null when there's no such person.
const resolved = new Map<string, string | null>();
let queued = new Set<string>();
let batch: Promise<void> | null = null;

export const lookupMention = (name: string) => resolved.get(name);

/** Resolves names not seen yet. A list of reviews asks once, not once per card. */
export async function resolveMentions(names: string[]): Promise<void> {
  const missing = names.filter(n => !resolved.has(n));
  if (!missing.length) return;
  missing.forEach(n => queued.add(n));
  batch ??= new Promise<void>(done => setTimeout(done, 30)).then(async () => {
    const all = [...queued];
    queued = new Set();
    batch = null;
    for (let i = 0; i < all.length; i += 200) {
      const chunk = all.slice(i, i + 200);
      const { data, error } = await supabase.rpc('resolve_mentions', { p_names: chunk });
      // Not remembered on failure: the names stay plain text and are asked for again.
      if (error) { console.warn('[mentions] resolve:', error.message); continue; }
      const found = new Map(((data ?? []) as any[]).map(r => [r.name as string, r.username as string]));
      chunk.forEach(n => resolved.set(n, found.get(n) ?? null));
    }
  });
  await batch;
}

// ─── Picking someone while typing ─────────────────────────────────────────────

/** The name being typed at the cursor ("" right after "@"), or null when there isn't one. */
export function typedMention(text: string, cursor: number): string | null {
  return TYPING_RE.exec(text.slice(0, cursor))?.[1] ?? null;
}

/** Replaces the half-typed "@hou" before the cursor with "@houman ". */
export function insertMention(text: string, cursor: number, username: string): { text: string; cursor: number } {
  const typed  = typedMention(text, cursor) ?? '';
  const before = `${text.slice(0, cursor - typed.length)}${username}`;
  const after  = text.slice(cursor);
  const spaced = after.startsWith(' ') ? after : ` ${after}`;
  return { text: before + spaced, cursor: before.length + 1 };
}

export type MentionContext = {
  userId:  string;
  blocked: Set<string>;
  /** You follow each other. */
  friends: Set<string>;
  /** Everyone you follow (newest 1000), friends first. */
  people:  MemberRow[];
};

const CONTEXT_TTL_MS = 5 * 60 * 1000;
let cached: { userId: string; at: number; context: Promise<MentionContext> } | null = null;

/** Who to offer first and who must not be offered. Kept a few minutes, shared by every review box. */
export function loadMentionContext(userId: string): Promise<MentionContext> {
  if (cached?.userId === userId && Date.now() - cached.at < CONTEXT_TTL_MS) return cached.context;
  const context = fetchMentionContext(userId);
  const entry = cached = { userId, at: Date.now(), context };
  context.catch(() => { if (cached === entry) cached = null; });
  return context;
}

async function fetchMentionContext(userId: string): Promise<MentionContext> {
  const [blocked, { data: follows, error }] = await Promise.all([
    fetchBlockedIds(userId),
    supabase.from('follows').select('following_id').eq('follower_id', userId)
      .order('created_at', { ascending: false }).limit(1000),
  ]);
  if (error) throw error;
  const ids = ((follows ?? []) as any[]).map(f => f.following_id as string);
  if (!ids.length) return { userId, blocked, friends: new Set(), people: [] };

  const [back, profiles] = await Promise.all([
    fetchAllRowsIn<any>(ids, (chunk, from, to) => supabase
      .from('follows').select('follower_id').eq('following_id', userId).in('follower_id', chunk).range(from, to), 5),
    fetchAllRowsIn<any>(ids, (chunk, from, to) => supabase
      .from('profiles').select('id, username, display_name, avatar_url, is_pro').in('id', chunk).range(from, to), 5),
  ]);
  if (!back || !profiles) throw new Error('could not load friends');
  const friends = new Set(back.map(f => f.follower_id as string));
  const byId    = new Map((profiles as MemberRow[]).map(p => [p.id, p]));
  const people  = ids.map(id => byId.get(id)).filter((p): p is MemberRow => !!p);
  return {
    userId, blocked, friends,
    people: [...people.filter(p => friends.has(p.id)), ...people.filter(p => !friends.has(p.id))],
  };
}

/** Friends, then other people you follow, then everyone else. An exact username always leads. */
export async function suggestMentions(typed: string, ctx: MentionContext, limit = 8): Promise<MemberRow[]> {
  let found = ctx.people;
  const q = memberQuery(typed);
  if (q) {
    // Your own people are matched here: the server search returns only 30 rows,
    // so on a common prefix it could leave your friends out.
    const matches = (m: MemberRow) => [m.username, m.display_name].some(n => n?.toLowerCase().includes(q));
    const byId = new Map([...ctx.people.filter(matches), ...await fetchMembers(typed)].map(m => [m.id, m]));
    const followed = new Set(ctx.people.map(p => p.id));
    const group = (m: MemberRow) =>
      m.username?.toLowerCase() === q ? 0 : ctx.friends.has(m.id) ? 1 : followed.has(m.id) ? 2 : 3;
    found = rankMembers([...byId.values()], q).sort((a, b) => group(a) - group(b));
  }
  return found.filter(m =>
    m.id !== ctx.userId
    && !ctx.blocked.has(m.id)
    // Apple/Google accounts that never picked a username have only a random
    // placeholder, which would read as noise in the review.
    && !isAutoUsername(m.username, m.id)
    && MENTIONABLE_RE.test(m.username!),
  ).slice(0, limit);
}
