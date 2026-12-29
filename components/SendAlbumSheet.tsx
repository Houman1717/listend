import { ActivityIndicator, FlatList, Keyboard, LayoutAnimation, Pressable, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { useEffect, useMemo, useRef, useState } from 'react';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ItemSheet, type SheetColors } from '@/components/ItemSheet';
import { textOn } from '@/lib/coverColor';
import { useAuth } from '@/context/AuthContext';
import { useAlbums } from '@/context/AlbumsContext';
import { ProBadge } from '@/components/ProBadge';
import { ProRing } from '@/components/ProRing';
import { DMAlbum, DMFriend, fetchDMFriends, sendAlbumMessage, sendSongMessage } from '@/lib/directMessages';
import { useSongReviews } from '@/context/SongReviewsContext';
import type { SongMeta } from '@/lib/songReviews';
import { useAppColors } from '@/hooks/useAppColors';
import { listTaps } from '@/lib/keyboard';

const COLUMNS = 4;
const PAD = 12;
const AVATAR = 64;

type Props = {
  visible: boolean;
  /** Send an album card… */
  album?: DMAlbum;
  /** …or a song card (takes precedence). */
  song?: SongMeta;
  colors: SheetColors;
  /** The sheet's own colour, on a page painted in a cover's colour. */
  sheetBg?: string;
  onClose: () => void;
};

/** Your friends (mutual follows with DMs on): pick one or more, then send them the album or song. */
export function SendAlbumSheet({ visible, album, song, colors, sheetBg, onClose }: Props) {
  const app = useAppColors();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { user } = useAuth();
  const { loggedAlbums } = useAlbums();
  const { getSongReview } = useSongReviews();
  const bg = sheetBg ?? app.sheet;
  const accent = colors.tint;
  const onAccent = textOn(accent);

  const [friends, setFriends] = useState<DMFriend[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const closing = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!visible || !user?.id) return;
    let cancelled = false;
    setLoadFailed(false);
    setPicked([]);
    setState('idle');
    setSearching(false);
    setQuery('');
    fetchDMFriends(user.id).then(result => {
      if (cancelled) return;
      if (result) setFriends(result);
      else setLoadFailed(true);
    });
    return () => {
      cancelled = true;
      if (closing.current) clearTimeout(closing.current);
    };
  }, [visible, user?.id]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/^@/, '');
    if (!friends || !q) return friends;
    return friends.filter(f => f.name.toLowerCase().includes(q) || (f.username ?? '').toLowerCase().includes(q));
  }, [friends, query]);

  function pick(id: string) {
    if (state === 'sending' || state === 'sent') return;
    Keyboard.dismiss(); // or it covers the Send button
    setState('idle');
    setQuery(''); // back to everyone, with who's picked in view
    setPicked(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  }

  async function send() {
    if (!user?.id || picked.length === 0 || state === 'sending' || state === 'sent') return;
    setState('sending');
    const results = await Promise.all(picked.map(id => (song
      ? sendSongMessage(user.id, id, song, getSongReview(song))
      : sendAlbumMessage(user.id, id, album!, loggedAlbums)
    ).catch(() => false)));
    // Whoever it didn't reach stays picked, so trying again can't send it twice.
    const missed = picked.filter((_, i) => !results[i]);
    if (missed.length > 0) {
      setPicked(missed);
      setState('failed');
      return;
    }
    setState('sent');
    closing.current = setTimeout(onClose, 900);
  }

  function openSearch() {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setSearching(true);
  }

  const nameOf = (id: string) => friends?.find(f => f.id === id)?.name ?? '';
  const label =
    state === 'sent' ? 'Sent'
    : state === 'failed' ? 'Try again'
    : picked.length === 0 ? 'Pick a friend'
    : picked.length === 1 ? `Send to ${nameOf(picked[0])}`
    : `Send to ${picked.length} friends`;
  const cell = Math.floor((width - PAD * 2) / COLUMNS);

  let body;
  if (friends === null) {
    body = loadFailed
      ? <Text style={[s.empty, { color: colors.subtext }]}>Couldn't load your friends. Try again in a moment.</Text>
      : <ActivityIndicator style={{ marginVertical: 40 }} color={accent} />;
  } else if (friends.length === 0) {
    body = <Text style={[s.empty, { color: colors.subtext }]}>No friends to send to yet. Friends are people you follow who follow you back.</Text>;
  } else {
    body = (
      <>
        <FlatList
          data={shown}
          extraData={picked}
          keyExtractor={f => f.id}
          numColumns={COLUMNS}
          style={searching ? { flex: 1 } : s.list}
          contentContainerStyle={{ paddingHorizontal: PAD, paddingTop: 4, paddingBottom: 12 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps={listTaps(query)}
          keyboardDismissMode="on-drag"
          ListEmptyComponent={<Text style={[s.empty, { color: colors.subtext }]}>No friends match "{query.trim()}"</Text>}
          renderItem={({ item }) => {
            const on = picked.includes(item.id);
            return (
              <Pressable
                onPress={() => pick(item.id)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                accessibilityLabel={item.name}
                style={({ pressed }) => [s.friend, { width: cell, opacity: pressed ? 0.7 : 1 }]}>
                <View>
                  <ProRing who={item.id} size={AVATAR} on={bg}>
                    {item.avatarUrl ? (
                      <ExpoImage source={{ uri: item.avatarUrl }} style={s.avatar} contentFit="cover" cachePolicy="disk" />
                    ) : (
                      <View style={[s.avatar, s.center, { backgroundColor: colors.surface }]}>
                        <Text style={[s.initial, { color: colors.subtext }]}>{item.name.charAt(0).toUpperCase()}</Text>
                      </View>
                    )}
                  </ProRing>
                  {on && (
                    <View style={[s.tick, s.center, { backgroundColor: accent, borderColor: bg }]}>
                      <FontAwesome name="check" size={12} color={onAccent} />
                    </View>
                  )}
                </View>
                <View style={s.nameRow}>
                  <Text style={[s.name, { color: colors.text, fontWeight: on ? '800' : '600' }]} numberOfLines={1}>{item.name}</Text>
                  {item.isPro && <ProBadge size="xs" />}
                </View>
              </Pressable>
            );
          }}
        />
        <View style={[s.foot, { paddingBottom: insets.bottom + 10 }]}>
          {state === 'failed' && (
            <Text style={[s.failed, { color: colors.text }]}>
              {picked.length === 1 ? `That didn't reach ${nameOf(picked[0])}.` : `That didn't reach ${picked.length} of your friends.`}
            </Text>
          )}
          <Pressable
            onPress={send}
            disabled={picked.length === 0 || state === 'sending' || state === 'sent'}
            accessibilityRole="button"
            accessibilityState={{ disabled: picked.length === 0, busy: state === 'sending' }}
            style={({ pressed }) => [s.send, s.center, { backgroundColor: picked.length === 0 ? colors.surface : accent, opacity: pressed ? 0.8 : 1 }]}>
            {state === 'sending' ? <ActivityIndicator size="small" color={onAccent} /> : (
              <>
                {picked.length > 0 && <FontAwesome name={state === 'sent' ? 'check' : 'paper-plane'} size={14} color={onAccent} />}
                <Text style={[s.sendText, { color: picked.length === 0 ? colors.subtext : onAccent }]} numberOfLines={1}>{label}</Text>
              </>
            )}
          </Pressable>
        </View>
      </>
    );
  }

  return (
    <ItemSheet
      visible={visible}
      title="Send to a friend"
      item={song ?? album!}
      colors={colors}
      bg={bg}
      full={searching}
      onClose={onClose}
      below={friends && friends.length > COLUMNS ? (
        <View style={[s.search, { backgroundColor: colors.surface }]}>
          <FontAwesome name="search" size={14} color={colors.subtext} />
          <TextInput
            style={[s.searchInput, { color: colors.text }]}
            value={query}
            onChangeText={setQuery}
            onFocus={openSearch}
            placeholder="Search friends"
            placeholderTextColor={colors.subtext}
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="search"
          />
          {query.length > 0 && (
            <Pressable onPress={() => setQuery('')} hitSlop={10} accessibilityRole="button" accessibilityLabel="Clear search">
              <FontAwesome name="times-circle" size={16} color={colors.subtext} />
            </Pressable>
          )}
        </View>
      ) : null}>
      {body}
    </ItemSheet>
  );
}

const s = StyleSheet.create({
  center:      { alignItems: 'center', justifyContent: 'center' },
  search:      { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 16, marginBottom: 14, paddingHorizontal: 14, height: 46, borderRadius: 14 },
  searchInput: { flex: 1, fontSize: 16, height: '100%' },
  list:        { flexGrow: 0, flexShrink: 1 },
  empty:       { fontSize: 15, lineHeight: 21, paddingHorizontal: 24, paddingTop: 20, paddingBottom: 44, textAlign: 'center' },
  friend:      { alignItems: 'center', gap: 7, paddingBottom: 16, paddingHorizontal: 4 },
  avatar:      { width: AVATAR, height: AVATAR, borderRadius: AVATAR / 2 },
  initial:     { fontSize: 24, fontWeight: '800' },
  tick:        { position: 'absolute', right: -5, bottom: -3, width: 28, height: 28, borderRadius: 14, borderWidth: 3 },
  nameRow:     { flexDirection: 'row', alignItems: 'center', gap: 3 },
  name:        { fontSize: 13, flexShrink: 1 },
  foot:        { paddingHorizontal: 16, paddingTop: 8, gap: 10 },
  failed:      { fontSize: 14, fontWeight: '600', textAlign: 'center' },
  send:        { flexDirection: 'row', gap: 9, height: 52, borderRadius: 26, paddingHorizontal: 20 },
  sendText:    { fontSize: 16, fontWeight: '800', letterSpacing: -0.2, flexShrink: 1 },
});
