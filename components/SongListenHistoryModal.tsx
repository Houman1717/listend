import { Alert } from 'react-native';
import { ListenHistorySheet, type HistoryEntry } from '@/components/ListenHistorySheet';
import { useSongReviews } from '@/context/SongReviewsContext';
import { firstListenView, type SongReview, type SongReListen } from '@/lib/songReviews';

function formatDate(raw: string): string {
  const d = new Date(raw);
  if (isNaN(d.getTime())) return raw;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

/**
 * Every listen of one song — the first listen plus each re-listen — newest
 * first, like the album Listen History on Re-listend. Pass `reListens` for
 * someone else's song; leave it out for your own, which also lets you delete
 * re-listens.
 */
export function SongListenHistoryModal({ song, reListens: reListensProp, isDark, colors, onClose, onSongPress }: {
  song:        SongReview;
  reListens?:  SongReListen[];
  isDark:      boolean;
  /** The page's own colours, not the cover's. */
  colors:      { background: string; text: string };
  onClose:     () => void;
  onSongPress?: () => void;
}) {
  const { reListensFor, removeSongReListen } = useSongReviews();
  const isOwn = !reListensProp;
  const reListens = (reListensProp ?? reListensFor(song))
    .slice()
    .sort((a, b) => b.listenedAt.localeCompare(a.listenedAt));
  const first = firstListenView(song);

  const entries: HistoryEntry[] = [
    ...reListens.map((r, i): HistoryEntry => {
      const label = `Re-listen #${reListens.length - i}`;
      return {
        key:        r.id,
        label,
        rating:     r.rating,
        review:     r.review,
        listenedAt: r.listenedAt,
        onDelete:   isOwn ? () => confirmDelete({ label, listenedAt: r.listenedAt, reListenId: r.id }) : undefined,
      };
    }),
    { key: 'first', label: 'First listen', rating: first.rating, review: first.review, listenedAt: first.listenedAt },
  ];

  function confirmDelete(entry: { label: string; listenedAt: string; reListenId: string }) {
    Alert.alert('Delete this listen?', `${entry.label} on ${formatDate(entry.listenedAt)} will be removed.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          const ok = await removeSongReListen(entry.reListenId);
          if (!ok) Alert.alert("Couldn't delete", 'Check your connection and try again.');
          else if (reListens.length <= 1) onClose();
        },
      },
    ]);
  }

  return (
    <ListenHistorySheet
      artworkUrl={song.artworkUrl}
      title={song.title}
      artist={song.artist}
      entries={entries}
      isDark={isDark}
      colors={colors}
      onClose={onClose}
      onPress={onSongPress}
    />
  );
}
