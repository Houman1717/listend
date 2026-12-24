import { useColorScheme } from '@/components/useColorScheme';
import Colors, { VOLUME_EMPTY_DARK, VOLUME_EMPTY_LIGHT } from '@/constants/Colors';
import { useCoverColors } from '@/hooks/useCoverColors';
import { coverPage, type CoverColors } from '@/lib/coverColor';

/**
 * Everything a page needs to be painted in its cover's colour: the background,
 * cards a shade off it, and the text colour in place of gold, which can't be
 * read on most covers. That way it never clashes with light mode, dark mode or
 * a Pro theme. `page` is null until the colour is known (or for good, if the
 * image isn't Apple's), and the rest is then just the normal theme.
 */
export function useCoverPage(artworkUrl?: string | null) {
  const dark = useColorScheme() === 'dark';
  const theme = Colors[dark ? 'dark' : 'light'];
  const cover = useCoverColors(artworkUrl);
  const page = cover && coverPage(cover, dark);
  const colors = page
    ? { ...theme, background: page.bg, text: page.text, subtext: page.subtext, tint: page.text, card: page.card, surface: page.card, border: page.off, isDark: page.isDark }
    : theme;
  /** A card on the page, and what's inside it. */
  const card: CoverColors = {
    bg: colors.card, text: colors.text, subtext: colors.subtext, isDark: colors.isDark,
    // Boxes inside a card take the page's shade: `chip` is too close to `card`.
    chip: page?.bg ?? (dark ? '#3a2820' : '#F2EBE0'),
    off: page?.off ?? (dark ? VOLUME_EMPTY_DARK : VOLUME_EMPTY_LIGHT),
  };
  return {
    page,
    colors,
    card,
    /** For a sheet sliding up over the page: the card's shade, so its edge shows. */
    sheet: page ? { ...colors, background: page.card, surface: page.bg } : colors,
    accent: page ? page.text : '#D4A017',
    onAccent: page ? page.bg : '#1A0F0A',
  };
}
