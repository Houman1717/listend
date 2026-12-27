import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { EmptyList } from '@/components/ListChrome';
import { SongCard } from '@/components/SongCard';
import { SongReviewCard } from '@/components/SongReviewCard';
import { useAuth } from '@/context/AuthContext';
import { useSongReviews } from '@/context/SongReviewsContext';
import { useProfileColors, useTheirColors } from '@/hooks/useAppColors';
import { useArtistPhoto } from '@/hooks/useArtistPhoto';
import { useCoverCard } from '@/hooks/useCoverColors';
import { tinyCoverUrl } from '@/lib/coverColor';
import { artistKey, groupByArtist, type SongGroup } from '@/lib/songGroups';
import { fetchUserSongReviews, type SongReview } from '@/lib/songReviews';

/** The artist, in their photo's colour. */
function ArtistCard({ group, isDark, onPress }: { group: SongGroup; isDark: boolean; onPress?: () => void }) {
  const photo = useArtistPhoto(onPress ? group.artist : undefined);
  // An album cover when Apple has no photo, but not while it's still looking.
  const image = photo === undefined ? undefined : (photo ?? group.artworkUrl);
  // A few photos are our own, not Apple's, and can't be read for a colour.
  const c = useCoverCard(image && !tinyCoverUrl(image) ? group.artworkUrl : image, isDark);
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      style={({ pressed }) => [s.hero, { backgroundColor: c.bg, opacity: pressed ? 0.85 : 1 }]}>
      {image
        ? <ExpoImage source={{ uri: image }} style={s.photo} contentFit="cover" cachePolicy="disk" transition={200} />
        : <View style={[s.photo, { backgroundColor: c.chip }]} />}
      <View style={s.info}>
        <Text style={[s.name, { color: c.text }]} numberOfLines={2}>{group.artist}</Text>
        <Text style={[s.count, { color: c.text }]}>{group.songs.length} song{group.songs.length === 1 ? '' : 's'}</Text>
        {!!onPress && (
          <View style={[s.button, { backgroundColor: c.text }]}>
            <Text style={[s.buttonText, { color: c.bg }]}>Artist page</Text>
          </View>
        )}
      </View>
    </Pressable>
  );
}

// One artist's songs, opened from My Stats (Pro): favourite first, then best
// rated. With ?userId= they're another member's, read-only.
export default function ArtistSongsScreen() {
  const { artist = '', userId, proTheme } = useLocalSearchParams<{ artist: string; userId?: string; proTheme?: string }>();
  const viewingOther = userId || null;
  const own = useProfileColors();
  const theirs = useTheirColors(proTheme);
  const colors = viewingOther ? theirs : own;
  const router = useRouter();
  const { user } = useAuth();
  const { songReviews, songsLoaded } = useSongReviews();
  const [otherSongs, setOtherSongs] = useState<SongReview[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [cardSong, setCardSong] = useState<SongReview | null>(null);

  useEffect(() => {
    if (!viewingOther) return;
    let cancelled = false;
    fetchUserSongReviews(viewingOther).then(list => {
      if (cancelled) return;
      if (list) setOtherSongs(list); else setFailed(true);
    });
    return () => { cancelled = true; };
  }, [viewingOther]);

  const source = viewingOther ? otherSongs : songsLoaded ? songReviews : null;
  const group = useMemo(
    () => groupByArtist(source ?? []).find(g => artistKey(g.artist) === artistKey(artist)),
    [source, artist],
  );
  const renderItem = useCallback(({ item }: { item: SongReview }) => (
    <SongCard song={item} line="album" isDark={colors.isDark} onPress={setCardSong} />
  ), [colors.isDark]);

  return (
    <View style={[s.root, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{
        title: viewingOther ? 'Songs' : 'Your songs',
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.text,
        headerShadowVisible: false,
      }} />
      {group ? (
        <FlatList
          data={group.songs}
          renderItem={renderItem}
          keyExtractor={x => x.songId}
          ListHeaderComponent={
            <ArtistCard
              group={group}
              isDark={colors.isDark}
              // "Various Artists" is nobody, so there's no page to open.
              onPress={group.artist === 'Various Artists' ? undefined : () => router.push({ pathname: '/artist-detail', params: { name: group.artist } } as any)}
            />
          }
          contentContainerStyle={s.list}
          showsVerticalScrollIndicator={false}
        />
      ) : !source && !failed
        ? <ActivityIndicator color={colors.tint} style={{ marginTop: 60 }} />
        : <EmptyList icon="play-circle-o" title={failed ? "Couldn't load songs" : 'No songs here'} colors={colors} />}
      <SongReviewCard
        userId={viewingOther ?? user?.id}
        review={cardSong}
        onClose={() => setCardSong(null)}
        isDark={colors.isDark}
        colors={colors}
      />
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  hero:       { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, borderRadius: 18, marginBottom: 18 },
  photo:      { width: 96, height: 96, borderRadius: 48 },
  info:       { flex: 1, gap: 3 },
  name:       { fontSize: 21, lineHeight: 26, fontWeight: '800', letterSpacing: -0.5 },
  count:      { fontSize: 13, fontWeight: '600' },
  button:     { alignSelf: 'flex-start', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 7, marginTop: 6 },
  buttonText: { fontSize: 13, fontWeight: '700' },
  list: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 48 },
});
