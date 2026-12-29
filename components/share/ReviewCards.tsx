import { useEffect, useState } from 'react';
import { Image, Text, View } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import Ionicons from '@expo/vector-icons/Ionicons';
import { SpeakerIcon } from '@/components/SpeakerIcon';
import VolumeBars from '@/components/VolumeBars';
import { cleanSongTitle } from '@/components/TopSongsCredits';
import { APP_ICON, CARD_H, CARD_W, type CardColors, Cover, cardTitle, coverAt, useCardCover } from '@/components/share/ShareCards';

// The two images a review can be shared as: the review, or the review with the
// tracklist and your ratings. Both are one flat block in the cover's colour, the
// same as opening the review in the app.

export type ReviewCardAlbum = { id?: string; title: string; artist: string; year?: number; artworkUrl?: string };
/** Whose review it is. `handle` has its @, and is left out for made-up usernames. */
export type ReviewCardPerson = { name: string; handle?: string | null; avatarUrl?: string | null };
export type FavoriteSong = { title: string; rating: number };
/** `rating` is 0 for a song you haven't rated. */
export type RatedTrack = { id: string; title: string; rating: number; isFavorite: boolean };

const COVER = CARD_W;
const AVATAR = 40;
// Instagram lays its own name bar over the top of a story, so nothing but
// artwork goes up there.
const STORY_BAR = 50;
const SIDE = 24;

export function reviewCardImages(album: ReviewCardAlbum, person?: ReviewCardPerson | null): string[] {
  return [coverAt(album.artworkUrl, COVER), person?.avatarUrl].filter((u): u is string => !!u);
}

/** The person on the left, Listend on the right. */
function CardFooter({ person, colors }: { person: ReviewCardPerson; colors: CardColors }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: SIDE, paddingBottom: 22, paddingTop: 14 }}>
      <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ width: AVATAR, height: AVATAR, borderRadius: AVATAR / 2, overflow: 'hidden', backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' }}>
          {person.avatarUrl
            ? <ExpoImage source={{ uri: person.avatarUrl }} style={{ width: AVATAR, height: AVATAR }} contentFit="cover" cachePolicy="memory-disk" transition={0} />
            : <Text style={{ color: colors.text, fontSize: 17, fontWeight: '800' }}>{person.name.replace(/^@/, '').charAt(0).toUpperCase()}</Text>}
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.text, fontSize: 16, fontWeight: '800', letterSpacing: -0.3 }} numberOfLines={1}>{person.name}</Text>
          {!!person.handle && person.handle !== person.name && (
            <Text style={{ color: colors.subtext, fontSize: 12.5, fontWeight: '600' }} numberOfLines={1}>{person.handle}</Text>
          )}
        </View>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
        <Image source={APP_ICON} style={{ width: 28, height: 28, borderRadius: 7.5 }} />
        <View>
          <Text style={{ color: colors.text, fontSize: 14, fontWeight: '800', letterSpacing: -0.3 }}>Listend</Text>
          <Text style={{ color: colors.subtext, fontSize: 11, fontWeight: '600' }}>listend.uk</Text>
        </View>
      </View>
    </View>
  );
}

function useCardColors(album: ReviewCardAlbum, theme: CardColors) {
  const c = useCardCover(coverAt(album.artworkUrl, COVER), theme);
  const colors: CardColors = { background: c.bg, surface: c.chip, text: c.text, subtext: c.subtext, tint: c.text };
  return { colors, off: c.off };
}

const HEAD_BARS = [4, 5, 6.5, 8, 9.5, 11, 12.5, 14, 15.5, 17];
const SMALL_BARS = [3, 4, 5, 6.1, 7.2, 8.3, 9.5, 10.6, 11.8, 13];

/** The small cover, title and rating side by side. */
function AlbumRow({ album, rating, cover, colors, off }: {
  album: ReviewCardAlbum; rating: number; cover: number; colors: CardColors; off: string;
}) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
      <Cover url={album.artworkUrl} size={cover} fetchSize={COVER} colors={colors} radius={12} />
      <View style={{ flex: 1 }}>
        <Text style={{ color: colors.text, fontSize: 20, lineHeight: 23, fontWeight: '800', letterSpacing: -0.6 }} numberOfLines={2}>{cardTitle(album.title)}</Text>
        <Text style={{ color: colors.subtext, fontSize: 13.5, fontWeight: '600', marginTop: 3 }} numberOfLines={1}>
          {album.artist}{album.year ? ` · ${album.year}` : ''}
        </Text>
        {rating > 0 && (
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6, marginTop: 9 }}>
            <SpeakerIcon rating={rating} offColor={off} size={14} color={colors.text} />
            <VolumeBars rating={rating} activeColor={colors.text} inactiveColor={off} heights={HEAD_BARS} barWidth={3} gap={2} />
            <Text style={{ color: colors.text, fontSize: 20, lineHeight: 21, fontWeight: '800', marginBottom: -2 }}>{rating}</Text>
          </View>
        )}
      </View>
    </View>
  );
}

/** Just the song's name: guests and edition notes don't fit in a row. */
const songName = (title: string) => cleanSongTitle(title).replace(/\s*[([](feat|ft|with)\.?\s[^)\]]*[)\]]/gi, '').trim() || title;

/** Your favourite song on the album, under the review as it is in the app. */
function FavoriteRow({ song, colors, off }: { song: FavoriteSong; colors: CardColors; off: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 11, marginTop: 14, backgroundColor: colors.surface, borderRadius: 14, paddingHorizontal: 13, paddingVertical: 8 }}>
      <Ionicons name="trophy" size={16} color={colors.text} />
      <View style={{ flex: 1 }}>
        <Text style={{ color: colors.subtext, fontSize: 11.5, fontWeight: '600' }}>Favourite song</Text>
        <Text style={{ color: colors.text, fontSize: 15, lineHeight: 18, fontWeight: '800', letterSpacing: -0.3 }} numberOfLines={2}>{songName(song.title)}</Text>
      </View>
      {song.rating > 0 && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          <SpeakerIcon rating={song.rating} offColor={off} size={14} color={colors.text} />
          <Text style={{ color: colors.text, fontSize: 15, fontWeight: '800' }}>{song.rating}</Text>
        </View>
      )}
    </View>
  );
}

// ─── Review ───────────────────────────────────────────────────────────────────

// The whole review always goes on the card, never "…". A short one gets the
// cover edge to edge and big type; as the text grows the card steps down these
// until it fits. The cover is made smaller, never cropped. Album reviews cap at
// 1000 characters; the smallest steps are for ones that are also mostly line breaks.
type ReviewLayout = { cover: number; kind: 'full' | 'inset' | 'row'; font: number };
const REVIEW_LAYOUTS: ReviewLayout[] = [
  { cover: CARD_W, kind: 'full', font: 19 },
  { cover: CARD_W, kind: 'full', font: 17 },
  { cover: CARD_W, kind: 'full', font: 15 },
  { cover: 236, kind: 'inset', font: 16 },
  { cover: 190, kind: 'inset', font: 15 },
  { cover: 96, kind: 'row', font: 16 },
  { cover: 96, kind: 'row', font: 14 },
  { cover: 88, kind: 'row', font: 12.5 },
  { cover: 80, kind: 'row', font: 11 },
  { cover: 72, kind: 'row', font: 10 },
  { cover: 64, kind: 'row', font: 9 },
  { cover: 64, kind: 'row', font: 8 },
  { cover: 64, kind: 'row', font: 7 },
];

const FIRST_ROW = REVIEW_LAYOUTS.findIndex(l => l.kind === 'row');
const SMALLEST_WITH_FAVORITE = REVIEW_LAYOUTS.findIndex(l => l.font === 10);

/** The review as paragraphs: runs of blank lines count as one, and take half a line on the card. */
const paragraphs = (review?: string) => (review ?? '').trim().split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);

export function ReviewCard({ album, rating, review, favorite, colors: theme, person }: {
  album: ReviewCardAlbum; rating: number; review?: string; favorite?: FavoriteSong | null; colors: CardColors; person: ReviewCardPerson;
}) {
  const { colors, off } = useCardColors(album, theme);
  const text = (review ?? '').trim();
  const paras = paragraphs(review);
  const [step, setStep] = useState(0);
  const [space, setSpace] = useState(0);
  const [content, setContent] = useState(0);
  const [noFavorite, setNoFavorite] = useState(false);
  const L = REVIEW_LAYOUTS[step];
  const line = Math.round(L.font * 1.38);
  useEffect(() => { setStep(0); setContent(0); setNoFavorite(false); }, [text, rating, album.title, favorite?.title]);
  // Measure, and drop a step while the content is taller than the space.
  const last = step === REVIEW_LAYOUTS.length - 1;
  const over = space > 0 && content > space + 0.5;
  useEffect(() => {
    if (!over || last) return;
    // Forget the old height so the next step waits for its own measurement.
    setContent(0);
    // Past here the words get hard to read, so the favourite song makes room first.
    if (favorite && !noFavorite && step === SMALLEST_WITH_FAVORITE) { setNoFavorite(true); setStep(FIRST_ROW); }
    else setStep(step + 1);
  }, [over, last, step, favorite, noFavorite]);

  const full = L.kind === 'full';
  const title = cardTitle(album.title);
  // With no review to show, the title and score take its room.
  const titleFont = title.length > 26 ? (text ? 20 : 25) : (text ? 23 : 31);
  const scoreFont = text ? 48 : 68;
  return (
    <View style={{ width: CARD_W, height: CARD_H, backgroundColor: colors.background }}>
      <View style={{ flex: 1, overflow: 'hidden', justifyContent: full || over ? 'flex-start' : 'center', paddingTop: full ? 0 : STORY_BAR }}>
        {/* Measured apart from the padding, so `space` is what the content really has. */}
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, top: full ? 0 : STORY_BAR }} onLayout={e => setSpace(e.nativeEvent.layout.height)} />
        <View key={`${step}${noFavorite}`} onLayout={e => setContent(e.nativeEvent.layout.height)}>
          {L.kind !== 'row' && (
            <View style={{ alignItems: 'center' }}>
              <Cover url={album.artworkUrl} size={L.cover} fetchSize={COVER} colors={colors} radius={full ? 0 : 14} />
            </View>
          )}
          <View style={{ paddingHorizontal: SIDE, paddingTop: L.kind === 'row' ? 0 : text ? 18 : 30 }}>
            {L.kind === 'row' ? <AlbumRow album={album} rating={rating} cover={L.cover} colors={colors} off={off} /> : (
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 14 }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.text, fontSize: titleFont, lineHeight: Math.round(titleFont * 1.16), fontWeight: '800', letterSpacing: -0.7 }} numberOfLines={3}>{title}</Text>
                  <Text style={{ color: colors.subtext, fontSize: text ? 15 : 17, fontWeight: '600', marginTop: 3 }} numberOfLines={text ? 1 : 2}>
                    {album.artist}{album.year ? ` · ${album.year}` : ''}
                  </Text>
                </View>
                {rating > 0 && (
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={{ color: colors.text, fontSize: scoreFont, lineHeight: scoreFont + 2, marginTop: -6, fontWeight: '800', letterSpacing: -2 }}>{rating}</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 5, marginTop: 2 }}>
                      <SpeakerIcon rating={rating} offColor={off} size={12} color={colors.text} />
                      <VolumeBars rating={rating} activeColor={colors.text} inactiveColor={off} heights={SMALL_BARS} barWidth={2.6} gap={1.6} />
                    </View>
                  </View>
                )}
              </View>
            )}
            {paras.map((p, i) => (
              <Text key={i} style={{ color: colors.text, fontSize: L.font, lineHeight: line, marginTop: i > 0 ? Math.round(line / 2) : L.kind === 'row' ? 16 : 12, fontWeight: '600', letterSpacing: -0.2 }}>
                {p}
              </Text>
            ))}
            {favorite && !noFavorite && <FavoriteRow song={favorite} colors={colors} off={off} />}
          </View>
        </View>
      </View>
      <CardFooter person={person} colors={colors} />
    </View>
  );
}

// ─── Tracklist ────────────────────────────────────────────────────────────────

/** More than this and the rows are too small to read on a phone. */
export const MAX_CARD_TRACKS = 44;
const ONE_COLUMN = 18;


export function TracklistCard({ album, rating, review, tracks, colors: theme, person }: {
  album: ReviewCardAlbum; rating: number; review?: string; tracks: RatedTrack[]; colors: CardColors; person: ReviewCardPerson;
}) {
  const { colors, off } = useCardColors(album, theme);
  const text = paragraphs(review).join('\n');
  const [textH, setTextH] = useState(0);
  useEffect(() => { setTextH(0); }, [text]);

  const two = tracks.length > ONE_COLUMN;
  const rows = two ? Math.ceil(tracks.length / 2) : tracks.length;
  const cover = rows <= 8 ? 120 : 96;
  // What's left for the review and the songs between the album and the footer.
  const room = CARD_H - STORY_BAR - 76 - cover - 14;
  const forSongs = (reviewH: number) => (room - 12 - (reviewH > 0 ? reviewH + 12 : 0)) / rows;
  // The songs are the point of this one: a review that would squash them is left off.
  const showReview = text.length > 0 && forSongs(textH || 1) >= (two ? 18 : 19);
  const rowH = Math.min(forSongs(showReview ? textH : 0), two ? 34 : 40);
  const font = two ? Math.min(12.5, rowH * 0.62) : Math.min(rows > 9 ? 13.5 : 15.5, rowH * 0.58);
  // Wide enough for the longest rating here, so the speakers line up down the column.
  const numberW = Math.ceil(font * Math.max(...tracks.map(t => (t.rating % 1 ? 1.75 : t.rating === 10 ? 1.4 : 0.8))));
  // A long name takes a second line when the rows are tall enough.
  const nameLine = Math.round(font * 1.2);
  const nameLines = rowH >= nameLine * 2 ? 2 : 1;
  const columns = two ? [tracks.slice(0, rows), tracks.slice(rows)] : [tracks];

  return (
    <View style={{ width: CARD_W, height: CARD_H, backgroundColor: colors.background }}>
      <View style={{ flex: 1, paddingTop: STORY_BAR, paddingHorizontal: SIDE, justifyContent: 'center', gap: 13 }}>
        <AlbumRow album={album} rating={rating} cover={cover} colors={colors} off={off} />
        {showReview && (
          <Text style={{ color: colors.text, fontSize: 14, lineHeight: 19, fontWeight: '600' }} onLayout={e => setTextH(e.nativeEvent.layout.height)}>{text}</Text>
        )}
        <View style={{ flexDirection: 'row', gap: two ? 13 : 18, backgroundColor: colors.surface, borderRadius: 16, paddingHorizontal: two ? 11 : 14, paddingVertical: 6 }}>
          {columns.map((col, ci) => (
            <View key={ci} style={{ flex: 1 }}>
              {col.map((t, i) => (
                <View key={t.id} style={{ height: rowH, flexDirection: 'row', alignItems: 'center', gap: two ? 5 : 7 }}>
                  <Text style={{ width: two ? 15 : 18, color: colors.subtext, fontSize: font - 2, fontWeight: '700' }} numberOfLines={1}>{ci * rows + i + 1}</Text>
                  <Text style={{ flex: 1, color: t.rating > 0 ? colors.text : colors.subtext, fontSize: font, lineHeight: nameLine, fontWeight: '700' }} numberOfLines={nameLines}>{songName(t.title)}</Text>
                  {t.isFavorite && <Ionicons name="trophy" size={font - 1.5} color={colors.text} />}
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    {/* Two columns need the room for the names. */}
                    {!two && t.rating > 0 && <SpeakerIcon rating={t.rating} offColor={off} size={font - 1.5} color={colors.text} />}
                    <Text style={{ ...(two ? { minWidth: 14, textAlign: 'right' } : { width: numberW }), color: t.rating > 0 ? colors.text : colors.subtext, fontSize: font, fontWeight: '800' }} numberOfLines={1}>{t.rating > 0 ? t.rating : '–'}</Text>
                  </View>
                </View>
              ))}
            </View>
          ))}
        </View>
      </View>
      <CardFooter person={person} colors={colors} />
    </View>
  );
}
