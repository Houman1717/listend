import { useEffect, useRef, useState } from 'react';
import { useAlbums } from '@/context/AlbumsContext';
import { usePro } from '@/context/ProContext';
import { fetchAlbumDurations } from '@/lib/albumDurations';
import { ShareCardSheet } from '@/components/share/ShareCardSheet';
import { useOwnCardColors } from '@/components/share/ShareCards';
import { yearSlides } from '@/components/share/YearCards';

const API_URL = process.env.EXPO_PUBLIC_API_URL ?? '';

/**
 * Your year's story slides, opened straight from Home's banner, without the
 * Year in Review screen behind them. It loads what the screen would have:
 * artist photos for the top artists, and durations for albums missing one
 * (so the hours aren't undercounted; ours are written back).
 *
 * A Modal: no router in here. Leaving for the paywall or the full screen
 * goes through the parent's callbacks.
 */
export function YearStorySheet({ year, onClose, onSeePro, onOpenFull }: {
  /** The year to show; null = closed. */
  year: number | null;
  onClose: () => void;
  onSeePro: () => void;
  /** Pro: the full Year in Review screen. */
  onOpenFull: (year: number) => void;
}) {
  const { loggedAlbums, updateDurations } = useAlbums();
  const { isPro, proLoaded } = usePro();
  const colors = useOwnCardColors();
  const [photos, setPhotos] = useState<Record<string, string>>({});
  const requested = useRef(new Set<string>());
  const hydrated = useRef<number | null>(null);

  const albums = year ? loggedAlbums.filter(a => new Date(a.dateLogged).getFullYear() === year) : [];

  // Artist photos — the same /search?type=artist lookup the screen uses, top 5 only.
  useEffect(() => {
    if (!year || !API_URL) return;
    const counts = new Map<string, number>();
    for (const a of albums) if (a.artist) counts.set(a.artist, (counts.get(a.artist) ?? 0) + 1);
    const names = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([n]) => n)
      .filter(n => !requested.current.has(n));
    if (names.length === 0) return;
    names.forEach(n => requested.current.add(n));
    Promise.allSettled(names.map(name =>
      fetch(`${API_URL}/search?q=${encodeURIComponent(name)}&type=artist`)
        .then(r => (r.ok ? r.json() : []))
        .then((rs: { artworkUrl: string }[]) => ({ name, url: rs[0]?.artworkUrl ?? '' }))
    )).then(results => {
      const found: Record<string, string> = {};
      for (const r of results) if (r.status === 'fulfilled' && r.value.url) found[r.value.name] = r.value.url;
      if (Object.keys(found).length) setPhotos(prev => ({ ...prev, ...found }));
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [year, albums.length]);

  // Durations, once per year opened.
  useEffect(() => {
    if (!year || hydrated.current === year) return;
    hydrated.current = year;
    const missing = albums
      .filter(a => !a.durationMs && (/^\d+$/.test(a.id) || a.id.startsWith('lst-')))
      .map(a => a.id);
    if (missing.length === 0) return;
    let cancelled = false;
    fetchAlbumDurations(missing, () => cancelled).then(found => {
      if (!cancelled && Object.keys(found).length) updateDurations(found);
    });
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [year]);

  return (
    <ShareCardSheet
      visible={!!year}
      onClose={onClose}
      kind="year_home"
      slides={year ? yearSlides(albums, year, colors, photos, {
        isPro: proLoaded && isPro,
        onUnlock: () => { onClose(); setTimeout(onSeePro, 400); },
      }) : []}
      note={!year || !proLoaded ? undefined : isPro ? {
        text: '',
        action: `See all your ${year} stats`,
        onPress: () => { onClose(); setTimeout(() => onOpenFull(year), 300); },
      } : {
        text: 'Unlock all-time stats, month by month and compare with friends.',
        action: 'Get Pro',
        onPress: () => { onClose(); setTimeout(onSeePro, 400); },
      }}
    />
  );
}
