import { StyleSheet, View, Text, FlatList, Pressable, Modal, ActivityIndicator, TextInput, Keyboard, Platform, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { FadeIn, useSharedValue, useAnimatedStyle, withTiming, withSpring, runOnJS } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image as ExpoImage } from 'expo-image';
import { useEffect, useMemo, useRef, useState } from 'react';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { FilterTabs } from '@/components/ListChrome';
import { useAlbums } from '@/context/AlbumsContext';
import type { DMAlbum } from '@/lib/directMessages';
import { effectiveRating } from '@/lib/effectiveRating';
import { textOn } from '@/lib/coverColor';
import type { ColorsShape } from '@/constants/Colors';
import { closeKeyboardOnTap, listTaps } from '@/lib/keyboard';

const API_URL = process.env.EXPO_PUBLIC_API_URL ?? '';
const PAD = 16;
const GAP = 12;

const keyOf = (a: { title: string; artist: string }) => `${a.title}::${a.artist}`.toLowerCase();
// Only what a message needs: a library entry also holds your review and dates.
const toDM = (a: Omit<DMAlbum, 'artworkUrl'> & { artworkUrl?: string | null }): DMAlbum => ({ id: a.id, title: a.title, artist: a.artist, artworkUrl: a.artworkUrl ?? '', year: a.year || undefined });

/** A sleeve with its record half out: the button that sends an album. */
export function SleeveIcon({ sleeve, record, size = 30 }: { sleeve: string; record: string; size?: number }) {
  const side = size * 0.74;
  const disc = side * 0.9;
  return (
    <View style={{ width: size, height: side }}>
      <View style={{ position: 'absolute', right: 0, top: (side - disc) / 2, width: disc, height: disc, borderRadius: disc / 2, backgroundColor: record }} />
      <View style={{ width: side, height: side, borderRadius: side * 0.22, backgroundColor: sleeve, alignItems: 'center', justifyContent: 'center' }}>
        <FontAwesome name="music" size={side * 0.5} color={textOn(sleeve)} />
      </View>
    </View>
  );
}

type Props = {
  visible: boolean;
  /** Who it's going to. */
  name: string | null;
  colors: ColorsShape;
  /** Their log of an album, if they have one. */
  theirs: (album: DMAlbum) => { rating?: number } | undefined;
  /** false = it didn't send; the sheet stays open to try again. */
  onSend: (album: DMAlbum, note: string) => Promise<boolean>;
  onClose: () => void;
};

/** Pick an album for a chat: your own first, or search for any. Picking shows it below, with room for a note, before it goes. */
export function AlbumPickerSheet({ visible, name, colors, theirs, onSend, onClose }: Props) {
  const { loggedAlbums, wantToListen } = useAlbums();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [tab, setTab] = useState<'logged' | 'want'>('logged');
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<DMAlbum[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchFailed, setSearchFailed] = useState(false);
  const [picked, setPicked] = useState<DMAlbum | null>(null);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [keyboard, setKeyboard] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(0);

  // A KeyboardAvoidingView overshoots inside a Modal, so the space for the
  // keys is added here. Android measures it from above the navigation bar.
  useEffect(() => {
    if (Platform.OS === 'ios') {
      // Where the keys end up, not just that they opened: they can also shrink
      // to a bar, or leave without a "hide" when a real keyboard is used.
      const move = Keyboard.addListener('keyboardWillChangeFrame', e => setKeyboard(Math.max(0, height - e.endCoordinates.screenY)));
      const gone = Keyboard.addListener('keyboardWillHide', () => setKeyboard(0));
      return () => { move.remove(); gone.remove(); };
    }
    const show = Keyboard.addListener('keyboardDidShow', e => setKeyboard(e.endCoordinates.height + insets.bottom));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboard(0));
    return () => { show.remove(); hide.remove(); };
  }, [insets.bottom, height]);

  const dragY = useSharedValue(0);
  useEffect(() => {
    if (!visible) return;
    dragY.value = 0;
    setTab(loggedAlbums.length === 0 && wantToListen.length > 0 ? 'want' : 'logged');
    changeQuery('');
    setPicked(null);
    setNote('');
    setFailed(false);
  }, [visible]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  function dismiss() {
    if (sending) return;
    Keyboard.dismiss();
    onClose();
  }
  const swipeDown = Gesture.Pan()
    .enabled(!sending)
    .activeOffsetY(8)
    .failOffsetX([-20, 20])
    .onUpdate(e => { dragY.value = Math.max(0, e.translationY); })
    .onEnd(e => {
      if (e.translationY > 120 || e.velocityY > 800) {
        dragY.value = withTiming(height, { duration: 200 }, done => { if (done) runOnJS(dismiss)(); });
      } else {
        dragY.value = withSpring(0, { damping: 20, stiffness: 220 });
      }
    });
  const dragStyle = useAnimatedStyle(() => ({ transform: [{ translateY: dragY.value }] }));

  function changeQuery(text: string) {
    setQuery(text);
    if (timer.current) clearTimeout(timer.current);
    const mine = ++latest.current;   // answers to an older search are dropped
    setFound([]);
    setSearchFailed(false);
    const q = text.trim();
    if (q.length < 2) { setSearching(false); return; }
    setSearching(true);
    timer.current = setTimeout(async () => {
      try {
        const res = await fetch(`${API_URL}/search?q=${encodeURIComponent(q)}&type=album&typing=1`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data: DMAlbum[] = await res.json();
        if (mine === latest.current) setFound(data.map(toDM));
      } catch {
        if (mine === latest.current) setSearchFailed(true);
      } finally {
        if (mine === latest.current) setSearching(false);
      }
    }, 400);
  }

  const q = query.trim().toLowerCase();
  const albums = useMemo(() => {
    if (!q) return (tab === 'want' ? wantToListen : loggedAlbums).map(toDM);
    // Yours show at once, then everything else as it arrives.
    const seen = new Set<string>();
    const own = [...loggedAlbums, ...wantToListen]
      .filter(a => a.title.toLowerCase().includes(q) || a.artist.toLowerCase().includes(q))
      .map(toDM);
    return [...own.slice(0, 6), ...found].filter(a => {
      const k = keyOf(a);
      if (seen.has(k) || seen.has(a.id)) return false;
      seen.add(k); seen.add(a.id);
      return true;
    });
  }, [q, tab, loggedAlbums, wantToListen, found]);

  function pick(album: DMAlbum) {
    Keyboard.dismiss();
    setFailed(false);
    setPicked(picked?.id === album.id ? null : album);
  }

  async function send() {
    if (!picked || sending) return;
    setSending(true);
    setFailed(false);
    const ok = await onSend(picked, note.trim());
    setSending(false);
    if (ok) { Keyboard.dismiss(); onClose(); }
    else setFailed(true);
  }

  const who = name ?? 'They';
  const info = useMemo(() => {
    if (!picked) return '';
    const parts: string[] = [];
    const them = theirs(picked);
    if (them) parts.push(them.rating ? `${who} gave it ${them.rating}` : `${who} ${name ? 'has' : 'have'} listend to it`);
    // Your rating and review go with the album, so say so before it's sent.
    const own = loggedAlbums.find(a => a.id === picked.id) ?? loggedAlbums.find(a => keyOf(a) === keyOf(picked));
    const rating = own ? effectiveRating(own) : 0;
    const review = !!(own && (own.lastReview ?? own.review));
    if (rating > 0) parts.push(`Sends with your ${rating}${review ? ' and review' : ''}`);
    else if (review) parts.push('Sends with your review');
    return parts.join('\n');
  }, [picked, theirs, loggedAlbums, who, name]);

  const cover = Math.floor((width - PAD * 2 - GAP * 2) / 3);
  const onTint = textOn(colors.tint);
  const emptyText = q
    ? (q.length < 2 ? 'Keep typing to search every album.' : searchFailed ? "Search didn't work. Try again in a moment." : `No albums match "${query.trim()}".`)
    : tab === 'want' ? 'Nothing saved to listen to yet. Search for any album above.'
    : 'Nothing logged yet. Search for any album above.';

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={dismiss}>
      <GestureHandlerRootView style={s.overlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={dismiss} accessibilityLabel="Close" />
        <Animated.View {...closeKeyboardOnTap} style={[s.sheet, { backgroundColor: colors.background, height: height - insets.top - 24, paddingBottom: picked ? 0 : keyboard }, dragStyle]}>
          <GestureDetector gesture={swipeDown}>
            <View>
              <View style={[s.handle, { backgroundColor: colors.border }]} />
              <View style={s.titleRow}>
                <Text style={[s.title, { color: colors.text }]} numberOfLines={1}>{name ? `Send ${name} an album` : 'Send an album'}</Text>
                <Pressable onPress={dismiss} hitSlop={10} accessibilityLabel="Close" style={({ pressed }) => [s.close, { backgroundColor: colors.surface, opacity: pressed ? 0.6 : 1 }]}>
                  <FontAwesome name="times" size={15} color={colors.text} />
                </Pressable>
              </View>
            </View>
          </GestureDetector>

          <View style={[s.search, { backgroundColor: colors.surface }]}>
            <FontAwesome name="search" size={15} color={colors.subtext} />
            <TextInput
              style={[s.searchInput, { color: colors.text }]}
              value={query}
              onChangeText={changeQuery}
              placeholder="Search any album"
              placeholderTextColor={colors.subtext}
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="search"
            />
            {query.length > 0 && (
              <Pressable onPress={() => changeQuery('')} hitSlop={10} accessibilityLabel="Clear search">
                <FontAwesome name="times-circle" size={17} color={colors.subtext} />
              </Pressable>
            )}
          </View>

          {q ? <View style={{ height: 14 }} /> : (
            <FilterTabs
              tabs={[{ key: 'logged', label: 'My Listend' }, { key: 'want', label: 'Want to listen' }]}
              active={tab}
              onChange={setTab}
              colors={colors}
            />
          )}

          <FlatList
            key={q ? 'search' : tab}
            data={albums}
            extraData={picked?.id}
            keyExtractor={a => a.id}
            numColumns={3}
            style={{ flex: 1 }}
            columnWrapperStyle={{ gap: GAP }}
            contentContainerStyle={{ paddingHorizontal: PAD, paddingTop: 4, paddingBottom: 16 + (picked ? 0 : insets.bottom), gap: 16 }}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps={listTaps(query)}
            keyboardDismissMode="on-drag"
            initialNumToRender={15}
            windowSize={7}
            ListEmptyComponent={searching ? null : <Text style={[s.empty, { color: colors.subtext }]}>{emptyText}</Text>}
            ListFooterComponent={searching ? <ActivityIndicator color={colors.tint} style={{ marginVertical: 20 }} /> : null}
            renderItem={({ item }) => {
              const on = picked?.id === item.id;
              return (
                <Pressable
                  onPress={() => pick(item)}
                  disabled={sending}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`${item.title} by ${item.artist}`}
                  style={({ pressed }) => [{ width: cover, opacity: pressed ? 0.75 : 1 }]}>
                  <View style={[s.cover, { width: cover, height: cover, backgroundColor: on ? colors.tint : colors.elevated, padding: on ? 4 : 0 }]}>
                    {item.artworkUrl ? (
                      <ExpoImage source={{ uri: item.artworkUrl }} style={{ flex: 1, borderRadius: on ? 9 : 12 }} contentFit="cover" cachePolicy="disk" recyclingKey={item.id} />
                    ) : null}
                    {on && (
                      <View style={[s.tick, { backgroundColor: colors.tint }]}>
                        <FontAwesome name="check" size={12} color={onTint} />
                      </View>
                    )}
                  </View>
                  <Text style={[s.albumTitle, { color: colors.text }]} numberOfLines={1}>{item.title}</Text>
                  <Text style={[s.albumArtist, { color: colors.subtext }]} numberOfLines={1}>{item.artist}</Text>
                </Pressable>
              );
            }}
          />

          {picked && (
            <Animated.View
              entering={FadeIn.duration(150)}
              style={[s.tray, { backgroundColor: colors.surface, paddingBottom: 14 + (keyboard || insets.bottom) }]}>
              <View style={s.trayTop}>
                <ExpoImage source={{ uri: picked.artworkUrl }} style={[s.trayCover, { backgroundColor: colors.elevated }]} contentFit="cover" cachePolicy="disk" />
                <View style={{ flex: 1 }}>
                  <Text style={[s.trayTitle, { color: colors.text }]} numberOfLines={1}>{picked.title}</Text>
                  <Text style={[s.traySub, { color: colors.subtext }]} numberOfLines={1}>{picked.artist}{picked.year ? ` · ${picked.year}` : ''}</Text>
                  {failed || info ? (
                    <Text style={[s.trayInfo, { color: colors.text }]} numberOfLines={2}>{failed ? "That didn't send. Try again." : info}</Text>
                  ) : null}
                </View>
              </View>
              <View style={s.trayRow}>
                <TextInput
                  style={[s.note, { backgroundColor: colors.background, color: colors.text }]}
                  value={note}
                  onChangeText={setNote}
                  editable={!sending}
                  placeholder="Add a message"
                  placeholderTextColor={colors.subtext}
                  maxLength={1000}
                  returnKeyType="done"
                />
                <Pressable onPress={send} disabled={sending} style={({ pressed }) => [s.send, { backgroundColor: colors.tint, opacity: pressed ? 0.8 : 1 }]}>
                  {sending ? <ActivityIndicator size="small" color={onTint} /> : <Text style={[s.sendText, { color: onTint }]}>Send</Text>}
                </Pressable>
              </View>
            </Animated.View>
          )}
        </Animated.View>
      </GestureHandlerRootView>
    </Modal>
  );
}

const s = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, overflow: 'hidden' },
  handle: { width: 36, height: 4, borderRadius: 2, alignSelf: 'center', marginTop: 10, marginBottom: 12 },
  titleRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: PAD, marginBottom: 14, gap: 12 },
  title: { flex: 1, fontSize: 22, fontWeight: '800', letterSpacing: -0.5 },
  close: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  search: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: PAD, paddingHorizontal: 16, height: 48, borderRadius: 24 },
  searchInput: { flex: 1, fontSize: 16, height: 48, padding: 0 },
  cover: { borderRadius: 12, overflow: 'hidden' },
  tick: { position: 'absolute', right: 0, bottom: 0, width: 30, height: 30, borderTopLeftRadius: 12, alignItems: 'center', justifyContent: 'center' },
  albumTitle: { fontSize: 13, fontWeight: '700', marginTop: 6 },
  albumArtist: { fontSize: 12, marginTop: 1 },
  empty: { fontSize: 14, lineHeight: 20, textAlign: 'center', paddingHorizontal: 24, paddingTop: 40 },
  tray: { borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: PAD, paddingTop: 14, gap: 12 },
  trayTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  trayCover: { width: 56, height: 56, borderRadius: 10 },
  trayTitle: { fontSize: 16, fontWeight: '800', letterSpacing: -0.3 },
  traySub: { fontSize: 13, marginTop: 1 },
  trayInfo: { fontSize: 13, fontWeight: '700', marginTop: 3 },
  trayRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  note: { flex: 1, height: 46, borderRadius: 23, paddingHorizontal: 16, paddingVertical: 0, fontSize: 15 },
  send: { height: 46, minWidth: 84, borderRadius: 23, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center' },
  sendText: { fontSize: 15, fontWeight: '800' },
});
