import {
  StyleSheet,
  View,
  Text,
  Pressable,
  FlatList,
  TextInput,
  ActivityIndicator,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { useLocalSearchParams, useRouter, Stack } from 'expo-router';
import { usePro } from '@/context/ProContext';
import { getProTheme, themeToColors } from '@/lib/proThemes';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { useState, useEffect, useRef } from 'react';
import { useLikedArtists, LikedArtist } from '@/context/LikedArtistsContext';
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';
import { SearchToggle } from '@/components/ListChrome';
import { supabase } from '@/lib/supabase';

export default function LikedArtistsScreen() {
  const colorScheme = useColorScheme();
  const { isPro, proTheme: ownProTheme } = usePro();
  const params   = useLocalSearchParams<{ readOnly?: string; userId?: string; proTheme?: string }>();
  const readOnly = params.readOnly === '1';
  const userId   = params.userId ?? null;
  const _themeKey = !readOnly ? ownProTheme : (params.proTheme ?? 'default');
  const colors = ((!readOnly ? isPro : !!params.proTheme) && _themeKey !== 'default')
    ? themeToColors(getProTheme(_themeKey))
    : Colors[colorScheme ?? 'dark'];

  const { likedArtists: ownLikedArtists, unlike } = useLikedArtists();
  const router = useRouter();

  // When viewing another user's profile, fetch their liked artists from Supabase
  const [otherArtists, setOtherArtists] = useState<LikedArtist[]>([]);
  const [loading,       setLoading]      = useState(false);

  useEffect(() => {
    if (!userId) return;
    setLoading(true);
    supabase
      .from('liked_artists')
      .select('artist_id, name, artwork_url')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .then(({ data }) => {
        setOtherArtists(
          (data ?? []).map((r: any) => ({
            id:         r.artist_id,
            name:       r.name,
            artworkUrl: r.artwork_url ?? null,
          }))
        );
        setLoading(false);
      });
  }, [userId]);

  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const searchInputRef = useRef<import('react-native').TextInput>(null);

  const artists = userId ? otherArtists : ownLikedArtists;
  const filtered = query.trim()
    ? artists.filter(a => a.name.toLowerCase().includes(query.toLowerCase()))
    : artists;

  function renderItem({ item }: { item: LikedArtist }) {
    return (
      <>
        <Pressable
          style={({ pressed }) => [s.row, { backgroundColor: colors.background, opacity: pressed ? 0.7 : 1 }]}
          onPress={() => router.push({ pathname: '/artist-detail', params: { id: item.id, name: item.name, artworkUrl: item.artworkUrl ?? '' } })}>
          {item.artworkUrl ? (
            <ExpoImage source={{ uri: item.artworkUrl }} style={s.avatar} 
            contentFit="cover" cachePolicy="disk"
          />
          ) : (
            <View style={[s.avatar, { backgroundColor: colors.border, justifyContent: 'center', alignItems: 'center' }]}>
              <Text style={[s.avatarInitial, { color: colors.tint }]}>{item.name.charAt(0)}</Text>
            </View>
          )}
          <Text style={[s.name, { color: colors.text }]}>{item.name}</Text>
          {!readOnly && (
            <Pressable
              style={({ pressed }) => [s.heartBtn, { opacity: pressed ? 0.6 : 1 }]}
              onPress={() => unlike(item.id)}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <FontAwesome name="heart" size={20} color={colors.tint} />
            </Pressable>
          )}
        </Pressable>
      </>
    );
  }

  if (loading) {
    return (
      <View style={[s.container, { backgroundColor: colors.background, justifyContent: 'center', alignItems: 'center' }]}>
        <ActivityIndicator color="#D4A017" size="large" />
      </View>
    );
  }

  return (
    <View style={[s.container, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.text,
        headerShadowVisible: false,
      }} />
      {/* Count row with search toggle */}
      {artists.length > 0 && (
        <View style={s.countRow}>
          <Text style={[s.countText, { color: colors.text }]}>{artists.length} {artists.length === 1 ? 'artist' : 'artists'}</Text>
          <SearchToggle
            active={searchOpen}
            colors={colors}
            onPress={() => {
              const next = !searchOpen;
              setSearchOpen(next);
              if (!next) setQuery('');
              else setTimeout(() => searchInputRef.current?.focus(), 50);
            }}
          />
        </View>
      )}
      {artists.length > 0 && searchOpen && (
        <View style={[s.searchBar, { backgroundColor: colors.surface }]}>
          <FontAwesome name="search" size={14} color={colors.subtext} />
          <TextInput
            ref={searchInputRef}
            style={[s.searchInput, { color: colors.text }]}
            value={query}
            onChangeText={setQuery}
            placeholder="Search artists…"
            placeholderTextColor={colors.subtext}
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="search"
            clearButtonMode="while-editing"
          />
        </View>
      )}

      {filtered.length === 0 ? (
        <View style={s.emptyWrap}>
          <Text style={[s.emptyText, { color: colors.subtext }]}>
            {query.trim()
              ? `No artists matching "${query}"`
              : userId
                ? 'This user has no liked artists yet.'
                : 'No liked artists yet. Tap ❤️ on any artist page to save them here.'}
          </Text>
        </View>
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={item => item.id}
          renderItem={renderItem}
          contentContainerStyle={s.list}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        />
      )}
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1 },
  list: { paddingVertical: 8 },

  countRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  countText: { fontSize: 17, fontWeight: '800', letterSpacing: -0.4 },

  searchBar: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    marginHorizontal: 16, marginBottom: 8, paddingHorizontal: 14,
    borderRadius: 18,
  },
  searchInput: { flex: 1, fontSize: 16, height: 44 },

  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 9,
    gap: 14,
  },

  avatar: { width: 64, height: 64, borderRadius: 32 },
  avatarInitial: { fontSize: 20, fontWeight: '700' },

  name: { flex: 1, fontSize: 17, fontWeight: '700', letterSpacing: -0.2 },
  heartBtn: { padding: 4 },

  emptyWrap: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 40,
  },
  emptyText: {
    fontSize: 15,
    textAlign: 'center',
    lineHeight: 22,
  },
});
