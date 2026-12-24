import { useEffect, useState } from 'react';
import { supabase } from './supabase';

// Which people are Pro and what theme they use, for the ring round their
// picture. Lists of reviews and friends don't load themes, so this looks them
// up on its own: everyone who comes on screen together goes in one request, and
// the answer is kept for a few minutes.

const MAX_AGE_MS = 10 * 60 * 1000;
const PER_REQUEST = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i;

/** `theme` is null for someone who isn't Pro. */
type Entry = { theme: string | null; at: number };

const known = new Map<string, Entry>();
const waiting = new Set<string>();
const asked = new Set<string>();
const listeners = new Map<string, Set<() => void>>();
let timer: ReturnType<typeof setTimeout> | null = null;

async function load(column: 'id' | 'username', keys: string[]) {
  for (let i = 0; i < keys.length; i += PER_REQUEST) {
    const part = keys.slice(i, i + PER_REQUEST);
    let rows: Record<string, string | null>[] | null = null;
    try {
      const { data, error } = await supabase
        .from('profiles').select(`${column}, pro_theme`).eq('is_pro', true).in(column, part);
      if (!error) rows = data as any;
    } catch { /* treated as a failed lookup below */ }
    // A failed lookup isn't "not Pro": it's left out, so the next one asks again.
    if (rows) {
      const pro = new Map(rows.map(r => [r[column] as string, r.pro_theme || 'default']));
      for (const k of part) known.set(k, { theme: pro.get(k) ?? null, at: Date.now() });
    }
    for (const k of part) {
      asked.delete(k);
      if (rows) listeners.get(k)?.forEach(fn => fn());
    }
  }
}

function ask(key: string) {
  const have = known.get(key);
  if (asked.has(key) || (have && Date.now() - have.at < MAX_AGE_MS)) return;
  asked.add(key);
  waiting.add(key);
  timer ??= setTimeout(() => {
    timer = null;
    const keys = [...waiting];
    waiting.clear();
    const ids = keys.filter(k => UUID.test(k)), names = keys.filter(k => !UUID.test(k));
    if (ids.length) load('id', ids);
    if (names.length) load('username', names);
  }, 40);
}

/** Someone's theme key if they're Pro, otherwise null. Takes an id or a username. */
export function useProRingTheme(who?: string | null): string | null {
  const [, refresh] = useState(0);
  useEffect(() => {
    if (!who) return;
    const fn = () => refresh(n => n + 1);
    let set = listeners.get(who);
    if (!set) listeners.set(who, (set = new Set()));
    set.add(fn);
    ask(who);
    return () => {
      set.delete(fn);
      if (!set.size && listeners.get(who) === set) listeners.delete(who);
    };
  }, [who]);
  return who ? known.get(who)?.theme ?? null : null;
}
