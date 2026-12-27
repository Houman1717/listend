import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { CompactRating } from '@/components/CompactRating';
import { MentionText } from '@/components/MentionText';
import { SongReviewCard } from '@/components/SongReviewCard';
import { useAppColors } from '@/hooks/useAppColors';
import { useCoverCard } from '@/hooks/useCoverColors';
import { navigateToAlbum } from '@/lib/navigateToAlbum';
import { navigateToProfile } from '@/lib/navigateToProfile';
import { fetchUserAlbumSongReviews, type SongReview } from '@/lib/songReviews';

/** The songs a friend reviewed on one album in one go, from their activity on Home. */
export default function FriendSongReviewsScreen() {
  const { userId, handle, albumId, albumTitle, artist, artworkUrl, songIds } = useLocalSearchParams<{
    userId: string; handle: string; albumId: string; albumTitle: string; artist: string; artworkUrl: string; songIds: string;
  }>();
  const colors = useAppColors();
  const router = useRouter();
  const c = useCoverCard(artworkUrl, colors.isDark);
  const [open, setOpen] = useState<SongReview | null>(null);

  // undefined while loading, null if it failed.
  const [all, setAll] = useState<SongReview[] | null | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setAll(undefined);
    fetchUserAlbumSongReviews(userId, { id: albumId, title: albumTitle, artist }).catch(() => null).then(r => { if (live) setAll(r); });
    return () => { live = false; };
  }, [userId, albumId, albumTitle, artist, attempt]);

  const songs = useMemo(() => {
    const wanted = new Set(songIds.split(','));
    return (all ?? []).filter(x => wanted.has(x.songId) && x.review)
      .sort((a, b) => Number(b.isFavorite) - Number(a.isFavorite) || b.rating - a.rating);
  }, [all, songIds]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <Stack.Screen options={{ headerStyle: { backgroundColor: colors.background }, headerTintColor: colors.text, headerShadowVisible: false }} />
      <FlatList
        data={songs}
        keyExtractor={x => x.songId}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ padding: 16, paddingBottom: 48, gap: 12 }}
        ListHeaderComponent={
          <Pressable
            onPress={() => navigateToAlbum(router, { id: albumId, title: albumTitle, artist, artworkUrl })}
            style={({ pressed }) => [s.album, { opacity: pressed ? 0.7 : 1 }]}>
            {artworkUrl ? <ExpoImage source={{ uri: artworkUrl }} style={s.art} contentFit="cover" cachePolicy="disk" /> : null}
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={[s.title, { color: colors.text }]} numberOfLines={2}>{albumTitle}</Text>
              <Text style={{ color: colors.subtext, fontSize: 14 }} numberOfLines={1}>{artist}</Text>
              <Text style={{ color: colors.text, fontSize: 14, fontWeight: '700' }} numberOfLines={1} onPress={() => router.push({ pathname: '/user-profile', params: { userId } })}>{handle}</Text>
            </View>
            <FontAwesome name="chevron-right" size={13} color={colors.subtext} />
          </Pressable>
        }
        ListEmptyComponent={
          all === undefined ? <ActivityIndicator color={colors.tint} style={{ marginTop: 32 }} />
            : all === null ? (
              <Pressable onPress={() => setAttempt(n => n + 1)}>
                <Text style={[s.empty, { color: colors.subtext }]}>Couldn't load these reviews. Tap to try again.</Text>
              </Pressable>
            )
            : <Text style={[s.empty, { color: colors.subtext }]}>These reviews aren't there any more.</Text>
        }
        renderItem={({ item }) => (
          <Pressable onPress={() => setOpen(item)} style={({ pressed }) => [s.card, { backgroundColor: c.bg, opacity: pressed ? 0.85 : 1 }]}>
            <View style={s.head}>
              {item.isFavorite && <Ionicons name="trophy" size={14} color={c.text} />}
              <Text style={[s.song, { color: c.text }]} numberOfLines={1}>{item.title}</Text>
              {item.rating > 0 && <CompactRating value={item.rating} color={c.text} size={15} />}
            </View>
            <Text style={[s.review, { color: c.text }]}>
              <MentionText text={item.review!} onPress={name => navigateToProfile(name, router)} color={c.text} />
            </Text>
          </Pressable>
        )}
      />
      <SongReviewCard userId={userId} review={open} onClose={() => setOpen(null)} isDark={colors.isDark} />
    </View>
  );
}

const s = StyleSheet.create({
  album:  { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 6 },
  art:    { width: 84, height: 84, borderRadius: 10 },
  title:  { fontSize: 20, fontWeight: '800', letterSpacing: -0.5 },
  card:   { borderRadius: 20, padding: 14, gap: 6 },
  head:   { flexDirection: 'row', alignItems: 'center', gap: 8 },
  song:   { flex: 1, fontSize: 16, fontWeight: '800', letterSpacing: -0.3 },
  review: { fontSize: 15, lineHeight: 21, fontWeight: '500' },
  empty:  { textAlign: 'center', marginTop: 32, fontSize: 14 },
});
