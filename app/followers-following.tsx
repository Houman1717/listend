import {
  StyleSheet,
  View,
  Text,
  FlatList,
  Pressable,
  ActivityIndicator,
  TextInput,
  Alert,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { useFocusEffect, useLocalSearchParams, useRouter, Stack } from 'expo-router';
import { EmptyCard } from '@/components/EmptyCard';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { supabase } from '@/lib/supabase';
import { fetchAllRows } from '@/lib/supabaseQuery';
import { rankMembers, memberQuery } from '@/lib/memberSearch';
import { handleText, nameOrHandle } from '@/lib/userHandle';
import { useAuth } from '@/context/AuthContext';
import { SearchToggle } from '@/components/ListChrome';
import { ProBadge } from '@/components/ProBadge';
import { ProRing } from '@/components/ProRing';
import { usePro } from '@/context/ProContext';
import { getProTheme, themeToColors } from '@/lib/proThemes';
import { textOn } from '@/lib/coverColor';
import { capture } from '@/lib/analytics';
import { fetchSuggestedFollows, forgetSuggestion, type SuggestedUser } from '@/lib/growth';
import { useAppColors } from '@/hooks/useAppColors';
import { closeKeyboardOnTap, listTaps } from '@/lib/keyboard';

// ─── Types ────────────────────────────────────────────────────────────────────

type ListType = 'followers' | 'following';

type UserRow = {
  id: string;
  display_name: string | null;
  username: string | null;
  avatar_url: string | null;
  is_pro: boolean;
  is_private: boolean | null;
};

/** You and everyone else: who you follow, asked to follow, and who follows you. */
type Mine = { following: Set<string>; requested: Set<string>; followers: Set<string> };

/** Your own Following list suggests people until you follow this many, like Home. */
const SUGGEST_BELOW = 3;

const PERSON = 'id, display_name, username, avatar_url, is_pro, is_private';

/** Everyone on one side of someone's follows, or null when it couldn't be read. */
async function fetchPeople(userId: string, type: ListType, blocked: Set<string>): Promise<UserRow[] | null> {
  const [them, match] = type === 'followers' ? ['follower_id', 'following_id'] : ['following_id', 'follower_id'];
  // Paged — a single select stops at 1000 rows.
  const rows = await fetchAllRows<any>(
    (from, to) => supabase.from('follows').select(`profile:profiles!${them}(${PERSON})`).eq(match, userId).order(them).range(from, to),
    20,
  );
  if (!rows) return null;
  const seen = new Set<string>();
  return rows.map(r => r.profile).filter((p: any) => p && !blocked.has(p.id) && !seen.has(p.id) && seen.add(p.id)) as UserRow[];
}

/** Null when it couldn't be read: no buttons then, rather than wrong ones. */
async function fetchMine(me: string): Promise<Mine | null> {
  const side = (get: string, by: string) => fetchAllRows<any>(
    (from, to) => supabase.from('follows').select(get).eq(by, me).order(get).range(from, to), 20);
  const [following, followers, asked] = await Promise.all([
    side('following_id', 'follower_id'),
    side('follower_id', 'following_id'),
    supabase.from('follow_requests').select('target_id').eq('requester_id', me),
  ]);
  if (!following || !followers || asked.error) return null;
  return {
    following: new Set(following.map(r => r.following_id)),
    followers: new Set(followers.map(r => r.follower_id)),
    requested: new Set((asked.data ?? []).map((r: any) => r.target_id)),
  };
}

// ─── Screen ───────────────────────────────────────────────────────────────────

export default function FollowersFollowingScreen() {
  const { userId, type, proTheme: paramProTheme } = useLocalSearchParams<{ userId: string; type: ListType; proTheme?: string }>();
  const router     = useRouter();
  const { user: currentUser } = useAuth();
  const me = currentUser?.id;

  // Pro theme, same rule as My Listend: your own list wears your theme;
  // someone else's wears theirs (passed from their profile).
  const { isPro, proTheme: ownProTheme } = usePro();
  const isOwn     = !!me && userId === me;
  const themeKey  = isOwn ? (isPro ? ownProTheme : 'default') : (paramProTheme ?? 'default');
  const appColors = useAppColors();
  const colors    = useMemo(
    () => (themeKey !== 'default' ? themeToColors(getProTheme(themeKey)) : appColors),
    [themeKey, appColors],
  );

  const [tab, setTab] = useState<ListType>(type === 'following' ? 'following' : 'followers');
  useEffect(() => { setTab(type === 'following' ? 'following' : 'followers'); }, [type, userId]);

  // null = still loading, 'failed' = couldn't be read (never shown as empty).
  const [lists, setLists] = useState<Record<ListType, UserRow[] | null | 'failed'>>({ followers: null, following: null });
  const [title, setTitle] = useState('');
  const [mine,  setMine]  = useState<Mine | null>(null);
  // Who you followed when the page opened: they come first. Kept as it was, so a
  // row doesn't jump away the moment you follow it.
  const [friends, setFriends] = useState<Set<string>>(new Set());
  const [tries, setTries] = useState(0);
  const listRef = useRef<FlatList<UserRow>>(null);

  useEffect(() => {
    if (!userId) return;
    let live = true;
    setLists({ followers: null, following: null });
    (async () => {
      // Blocked people, both directions, stay out of the lists.
      const blocked = new Set<string>();
      const [first, byMe, byThem] = await Promise.all([
        me ? fetchMine(me) : null,
        me ? supabase.from('blocked_users').select('blocked_id').eq('blocker_id', me) : null,
        me ? supabase.from('blocked_users').select('blocker_id').eq('blocked_id', me) : null,
      ]);
      (byMe?.data ?? []).forEach((r: any) => blocked.add(r.blocked_id));
      (byThem?.data ?? []).forEach((r: any) => blocked.add(r.blocker_id));
      if (!live) return;
      setMine(first);
      setFriends(new Set(first?.following));
      await Promise.all((['followers', 'following'] as const).map(async side => {
        const people = await fetchPeople(userId, side, blocked).catch(() => null);
        if (live) setLists(l => ({ ...l, [side]: people ?? 'failed' }));
      }));
    })().catch(() => { if (live) setLists({ followers: 'failed', following: 'failed' }); });
    supabase.from('profiles').select('display_name, username').eq('id', userId).maybeSingle().then(({ data }) => {
      if (live && data) setTitle(nameOrHandle(data.display_name, data.username, userId, ''));
    });
    return () => { live = false; };
  }, [userId, me, tries]);

  // Back from someone's profile, where you may have followed them.
  const opened = useRef(false);
  useFocusEffect(useCallback(() => {
    if (!opened.current) { opened.current = true; return; }
    if (!me) return;
    let live = true;
    fetchMine(me).then(now => { if (live && now) setMine(now); }).catch(() => {});
    return () => { live = false; };
  }, [me]));

  // ── People to follow, on your own nearly empty Following list ──
  // Goes by who you followed when the page opened, so the card doesn't vanish
  // under your finger on the third follow.
  const wantsPeople = isOwn && mine !== null && friends.size < SUGGEST_BELOW;
  const [suggested, setSuggested] = useState<SuggestedUser[]>([]);
  useEffect(() => {
    if (!wantsPeople || !me) { setSuggested([]); return; }
    let live = true;
    fetchSuggestedFollows(me)
      .then(rows => { if (live) setSuggested(rows.filter(u => u.id !== me && !friends.has(u.id)).slice(0, 5)); })
      .catch(() => {});
    return () => { live = false; };
  }, [wantsPeople, me, friends]);

  // ── Following from the list ──
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const change = (key: 'following' | 'requested', id: string, on: boolean) => setMine(m => {
    if (!m) return m;
    const next = new Set(m[key]);
    if (on) next.add(id); else next.delete(id);
    return { ...m, [key]: next };
  });

  async function setFollow(person: UserRow) {
    if (!me || !mine || busy.has(person.id)) return;
    const id = person.id;
    setBusy(b => new Set(b).add(id));
    try {
      if (mine.requested.has(id)) {
        const { error } = await supabase.from('follow_requests').delete().match({ requester_id: me, target_id: id });
        if (error) throw error;
        change('requested', id, false);
      } else if (mine.following.has(id)) {
        const { error } = await supabase.from('follows').delete().match({ follower_id: me, following_id: id });
        if (error) throw error;
        change('following', id, false);
      } else {
        // Decided on the server: private accounts get a request, everyone else a follow.
        const { data, error } = await supabase.rpc('follow_user', { p_target: id });
        if (error) throw error;
        const result = data === 'requested' ? 'requested' : 'following';
        change(result, id, true);
        forgetSuggestion(id);
        const pick = suggested.find(u => u.id === id);
        if (pick) capture('suggested_follow', { source: 'following', reason: pick.reason, result });
      }
    } catch (e) {
      console.warn('[FollowersFollowing] follow change failed:', e);
      Alert.alert("That didn't work", 'Check your connection and try again.');
    } finally {
      setBusy(b => { const n = new Set(b); n.delete(id); return n; });
    }
  }

  function pressFollow(person: UserRow) {
    if (!mine?.following.has(person.id)) { setFollow(person); return; }
    // One tap in a long list is easy to do by accident.
    Alert.alert(
      `Unfollow ${nameOrHandle(person.display_name, person.username, person.id, 'this person')}?`,
      person.is_private ? "Their account is private. If you change your mind, you'll have to request to follow them again." : undefined,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Unfollow', style: 'destructive', onPress: () => setFollow(person) },
      ],
    );
  }

  // ── Search ──
  // Typing filters this list and orders it like member search (exact >
  // starts-with > word starts-with > contains, ties to Pro and a photo).
  const [query,      setQuery]      = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const searchInputRef = useRef<TextInput>(null);
  const list = lists[tab];
  const shown = useMemo(() => {
    if (!Array.isArray(list)) return [];
    const q = memberQuery(query);
    if (q) {
      return rankMembers(list.filter(u =>
        (u.username ?? '').toLowerCase().includes(q) || (u.display_name ?? '').toLowerCase().includes(q)), q);
    }
    // You, then people you follow, then everyone else, each by name (no name last).
    const place = (u: UserRow) => (u.id === me ? 0 : friends.has(u.id) ? 1 : 2);
    return list
      .map(u => ({ u, at: place(u), name: nameOrHandle(u.display_name, u.username, u.id, '').toLowerCase() }))
      .sort((a, b) => a.at - b.at || Number(!a.name) - Number(!b.name) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
      .map(x => x.u);
  }, [list, query, friends, me]);
  function toggleSearch() {
    const next = !searchOpen;
    setSearchOpen(next);
    if (!next) setQuery('');
    else setTimeout(() => searchInputRef.current?.focus(), 50);
  }

  // On your own page the count follows what you do in the list.
  function count(side: ListType): string {
    const l = lists[side];
    if (!Array.isArray(l)) return '';
    if (side === 'followers' || !isOwn || !mine) return `${l.length} `;
    const gone = l.filter(u => !mine.following.has(u.id)).length;
    const added = [...mine.following].filter(id => !friends.has(id)).length;
    return `${l.length - gone + added} `;
  }

  function person(item: UserRow, first: boolean, last: boolean, why?: string) {
    const name = nameOrHandle(item.display_name, item.username, item.id, 'Unknown');
    const handle = why ?? handleText(item.username, item.id);
    const isMe = item.id === me;
    const following = !!mine?.following.has(item.id);
    const requested = !!mine?.requested.has(item.id);
    const label = requested ? 'Requested' : following ? 'Following' : mine?.followers.has(item.id) ? 'Follow back' : 'Follow';
    const quiet = requested || following;
    return (
      <Pressable
        key={item.id}
        style={({ pressed }) => [
          s.row, { backgroundColor: colors.surface },
          first && s.firstRow, last && s.lastRow, pressed && { opacity: 0.7 },
        ]}
        onPress={() => {
          if (isMe) router.push('/(tabs)/listend' as any);
          else router.push({ pathname: '/user-profile', params: { userId: item.id } });
        }}>
        <ProRing who={item.id} size={50} on={colors.surface}>
          {item.avatar_url ? (
            <ExpoImage source={{ uri: item.avatar_url }} style={s.avatar} contentFit="cover" cachePolicy="disk" />
          ) : (
            <View style={[s.avatar, { backgroundColor: colors.border, alignItems: 'center', justifyContent: 'center' }]}>
              <Text style={[s.avatarInitial, { color: colors.text }]}>{name.charAt(0).toUpperCase()}</Text>
            </View>
          )}
        </ProRing>
        <View style={s.textWrap}>
          <View style={s.nameLine}>
            <Text style={[s.name, { color: colors.text }]} numberOfLines={1}>{name}</Text>
            {item.is_pro && <ProBadge />}
          </View>
          {handle ? <Text style={[s.username, { color: colors.subtext }]} numberOfLines={1}>{handle}</Text> : null}
        </View>
        {isMe ? (
          <Text style={[s.you, { color: colors.subtext }]}>You</Text>
        ) : mine && (
          <Pressable
            onPress={() => pressFollow(item)}
            disabled={busy.has(item.id)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={`${label}, ${name}`}
            style={({ pressed }) => [
              s.button, { backgroundColor: quiet ? colors.background : colors.tint, opacity: pressed || busy.has(item.id) ? 0.6 : 1 },
            ]}>
            <Text style={[s.buttonText, { color: quiet ? colors.text : textOn(colors.tint) }]}>{label}</Text>
          </Pressable>
        )}
      </Pressable>
    );
  }

  const showPeople = tab === 'following' && suggested.length > 0 && !query.trim();
  const people = showPeople ? (
    <View style={s.people}>
      <View style={s.peopleHead}>
        <Text style={[s.peopleTitle, { color: colors.text }]}>People to follow</Text>
        <Pressable onPress={() => router.push('/find-people?mode=browse')} hitSlop={12} accessibilityRole="button" style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>
          <Text style={[s.seeAll, { color: colors.tint }]}>See all</Text>
        </Pressable>
      </View>
      {suggested.map((u, i) => person({ ...u, is_private: null }, i === 0, i === suggested.length - 1, u.reason))}
    </View>
  ) : null;

  return (
    <View {...closeKeyboardOnTap} style={[s.container, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{
        title,
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.text,
        headerShadowVisible: false,
      }} />
      <View style={s.bar}>
        {(['followers', 'following'] as const).map(side => {
          const on = side === tab;
          const one = side === 'followers' && Array.isArray(lists.followers) && lists.followers.length === 1;
          return (
            <Pressable
              key={side}
              onPress={() => { setTab(side); listRef.current?.scrollToOffset({ offset: 0, animated: false }); }}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              style={({ pressed }) => [s.tab, { backgroundColor: on ? colors.tint : colors.surface, opacity: pressed ? 0.8 : 1 }]}>
              <Text style={[s.tabText, { color: on ? textOn(colors.tint) : colors.text }]} numberOfLines={1}>
                {count(side)}{side === 'following' ? 'Following' : one ? 'Follower' : 'Followers'}
              </Text>
            </Pressable>
          );
        })}
        <View style={{ flex: 1 }} />
        <SearchToggle active={searchOpen} onPress={toggleSearch} colors={colors} />
      </View>
      {searchOpen && (
        <View style={[s.searchBar, { backgroundColor: colors.surface }]}>
          <FontAwesome name="search" size={14} color={colors.subtext} />
          <TextInput
            ref={searchInputRef}
            style={[s.searchInput, { color: colors.text }]}
            value={query}
            onChangeText={setQuery}
            placeholder={tab === 'followers' ? 'Search followers…' : 'Search following…'}
            placeholderTextColor={colors.subtext}
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="search"
            clearButtonMode="while-editing"
          />
        </View>
      )}
      {list === null ? (
        <View style={s.center}><ActivityIndicator color={colors.tint} size="large" /></View>
      ) : list === 'failed' ? (
        <View style={s.center}>
          <Text style={[s.empty, { color: colors.text }]}>Couldn't load this list</Text>
          <Pressable onPress={() => setTries(n => n + 1)} accessibilityRole="button" style={({ pressed }) => [s.button, { marginTop: 14, backgroundColor: colors.tint, opacity: pressed ? 0.7 : 1 }]}>
            <Text style={[s.buttonText, { color: textOn(colors.tint) }]}>Try again</Text>
          </Pressable>
        </View>
      ) : (
        <FlatList
          ref={listRef}
          style={s.container}
          data={shown}
          extraData={[mine, busy, colors, suggested]}
          keyExtractor={item => item.id}
          keyboardShouldPersistTaps={listTaps(query)}
          keyboardDismissMode="on-drag"
          contentContainerStyle={s.list}
          ListEmptyComponent={
            query.trim() ? <Text style={[s.empty, { color: colors.subtext, paddingTop: 60 }]}>No one matches that name.</Text>
            : <EmptyCard
                art="people"
                style={{ marginHorizontal: 0, marginTop: 6 }}
                title={tab === 'followers' ? 'No followers yet' : 'Not following anyone yet'}
                sub={!isOwn ? (tab === 'followers' ? 'People who follow them show up here.' : 'People they follow show up here.')
                  : tab === 'followers' ? 'Follow a few people and some follow back.'
                  : showPeople ? 'Here are some people to start with.' : 'Follow people to see what they’re listening to on Home.'}
                action={isOwn && !showPeople ? 'Find people' : undefined}
                onAction={() => router.push('/find-people?mode=browse')}
                colors={colors}
              />
          }
          ListFooterComponent={people}
          renderItem={({ item, index }) => person(item, index === 0, index === shown.length - 1)}
        />
      )}
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const s = StyleSheet.create({
  container:     { flex: 1 },
  center:        { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  empty:         { fontSize: 16, fontWeight: '600', textAlign: 'center' },

  bar:           { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12 },
  tab:           { height: 38, paddingHorizontal: 15, borderRadius: 19, justifyContent: 'center' },
  tabText:       { fontSize: 14.5, fontWeight: '700', letterSpacing: -0.2 },
  searchBar:     { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 16, marginBottom: 12, paddingHorizontal: 14, height: 44, borderRadius: 18 },
  searchInput:   { flex: 1, fontSize: 15, height: 36 },

  list:          { paddingHorizontal: 16, paddingBottom: 48 },
  row:           { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 8 },
  firstRow:      { borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingTop: 14 },
  lastRow:       { borderBottomLeftRadius: 22, borderBottomRightRadius: 22, paddingBottom: 14 },
  avatar:        { width: 50, height: 50, borderRadius: 25, flexShrink: 0 },
  avatarInitial: { fontSize: 19, fontWeight: '800' },
  textWrap:      { flex: 1, gap: 1 },
  nameLine:      { flexDirection: 'row', alignItems: 'center', gap: 5 },
  name:          { fontSize: 16, fontWeight: '800', letterSpacing: -0.3, flexShrink: 1 },
  username:      { fontSize: 13.5, fontWeight: '500' },
  button:        { height: 34, paddingHorizontal: 14, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  buttonText:    { fontSize: 13.5, fontWeight: '800', letterSpacing: -0.2 },
  people:        { paddingTop: 28 },
  peopleHead:    { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4, paddingBottom: 12 },
  peopleTitle:   { fontSize: 20, fontWeight: '800', letterSpacing: -0.5 },
  seeAll:        { fontSize: 14.5, fontWeight: '800' },
  you:           { fontSize: 13.5, fontWeight: '700', paddingHorizontal: 6 },
});
