import { useEffect, useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { useRouter } from 'expo-router';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ProBadge } from '@/components/ProBadge';
import { ProRing } from '@/components/ProRing';
import { useAuth } from '@/context/AuthContext';
import { fetchReviewLikers, type Liker } from '@/lib/reviewLikers';
import type { LikeState } from '@/lib/reviewSocial';

type Colors = { text: string; subtext: string; background: string; surface: string };

function Face({ who, size, on, colors, ring }: { who: Liker; size: number; on: string; colors: Colors; ring?: boolean }) {
  const face = who.avatarUrl ? (
    <ExpoImage source={{ uri: who.avatarUrl }} style={{ width: size, height: size, borderRadius: size / 2 }} contentFit="cover" cachePolicy="disk" />
  ) : (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.subtext, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: on, fontSize: size * 0.45, fontWeight: '700' }}>{who.name.replace(/^@/, '').charAt(0).toUpperCase()}</Text>
    </View>
  );
  return ring ? <ProRing who={who.id} size={size} on={on}>{face}</ProRing> : face;
}

/**
 * "Liked by anna and 2 others", under a review's heart. Opens the whole list.
 * Nothing at all until someone has liked it.
 *
 * `likes` is the review's state from useReviewSocial. Inside a Modal pass
 * `onLeave` to close it, or the profile opens behind it; or `onProfile` to open
 * the profile yourself.
 */
export function LikedBy({ targetId, likes, colors, on, onLeave, onProfile, style }: {
  targetId: string;
  likes: LikeState;
  colors: Colors;
  /** What the line sits on, when that isn't the page. */
  on?: string;
  onLeave?: () => void;
  onProfile?: (userId: string, username: string | null) => void;
  style?: StyleProp<ViewStyle>;
}) {
  const { user } = useAuth();
  const me = user?.id ?? null;
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [people, setPeople] = useState<Liker[]>([]);
  const [open, setOpen] = useState(false);

  // Your own like is shown straight from the heart, so only other people's
  // coming and going is worth reading again for.
  const others = likes.count - (likes.liked ? 1 : 0);
  useEffect(() => {
    setPeople([]);
    setOpen(false);
  }, [targetId]);
  useEffect(() => {
    if (others <= 0) { setPeople([]); return; }
    let cancelled = false;
    fetchReviewLikers(targetId, me)
      .then(list => { if (!cancelled && list) setPeople(list.filter(p => p.id !== me)); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [targetId, others, me]);

  if (!people.length) return null;

  const under = on ?? colors.background;
  const total = people.length + (likes.liked ? 1 : 0);
  const [first, second] = people;
  const bold = (text: string) => <Text style={{ color: colors.text, fontWeight: '700' }}>{text}</Text>;
  const rest = total - 1;

  function openProfile({ id, username }: Liker) {
    setOpen(false);
    if (onProfile) { onProfile(id, username); return; }
    onLeave?.();
    router.push({ pathname: '/user-profile', params: { userId: id } });
  }

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel={`Liked by ${total} ${total === 1 ? 'person' : 'people'}. See who`}
        style={({ pressed }) => [s.line, { opacity: pressed ? 0.6 : 1 }, style]}>
        <View style={s.faces}>
          {people.slice(0, 3).map((p, i) => (
            <View key={p.id} style={[s.face, { backgroundColor: under, marginLeft: i ? -8 : 0, zIndex: 3 - i }]}>
              <Face who={p} size={20} on={under} colors={colors} />
            </View>
          ))}
        </View>
        <Text style={[s.text, { color: colors.subtext }]} numberOfLines={1}>
          Liked by {likes.liked ? bold('you') : bold(first.name)}
          {rest === 0 ? null : rest === 1 ? <> and {bold(likes.liked ? first.name : second.name)}</> : <> and {bold(`${rest} others`)}</>}
        </Text>
      </Pressable>

      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <View style={s.overlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} accessibilityLabel="Close" />
          <View style={[s.sheet, { backgroundColor: colors.surface, paddingBottom: insets.bottom + 12 }]}>
            <View style={s.titleRow}>
              <Text style={[s.title, { color: colors.text }]}>{total} {total === 1 ? 'like' : 'likes'}</Text>
              <Pressable onPress={() => setOpen(false)} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close">
                <FontAwesome name="times" size={18} color={colors.subtext} />
              </Pressable>
            </View>
            <FlatList
              data={people}
              keyExtractor={p => p.id}
              style={s.list}
              ListHeaderComponent={likes.liked ? <Text style={[s.you, { color: colors.subtext }]}>You liked this too.</Text> : null}
              renderItem={({ item }) => (
                <Pressable
                  onPress={() => openProfile(item)}
                  accessibilityRole="button"
                  style={({ pressed }) => [s.row, { opacity: pressed ? 0.6 : 1 }]}>
                  <Face who={item} size={42} on={colors.surface} colors={colors} ring />
                  <View style={s.names}>
                    <View style={s.nameRow}>
                      <Text style={[s.name, { color: colors.text }]} numberOfLines={1}>{item.name}</Text>
                      {item.isPro && <ProBadge size="xs" />}
                    </View>
                    {item.handle !== item.name && (
                      <Text style={[s.handle, { color: colors.subtext }]} numberOfLines={1}>{item.handle}</Text>
                    )}
                  </View>
                  <FontAwesome name="chevron-right" size={12} color={colors.subtext} />
                </Pressable>
              )}
            />
          </View>
        </View>
      </Modal>
    </>
  );
}

const s = StyleSheet.create({
  line:     { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 },
  faces:    { flexDirection: 'row' },
  face:     { padding: 2, borderRadius: 12 },
  text:     { flex: 1, fontSize: 13 },
  overlay:  { flex: 1, justifyContent: 'flex-end' },
  sheet:    { maxHeight: '70%', minHeight: 260, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: 20 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, marginBottom: 8 },
  title:    { fontSize: 22, fontWeight: '800', letterSpacing: -0.5 },
  list:     { flexGrow: 0 },
  you:      { fontSize: 14, paddingHorizontal: 20, paddingBottom: 6 },
  row:      { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingVertical: 9 },
  names:    { flex: 1 },
  nameRow:  { flexDirection: 'row', alignItems: 'center', gap: 5 },
  name:     { fontSize: 16, fontWeight: '700', flexShrink: 1 },
  handle:   { fontSize: 13, marginTop: 1 },
});
