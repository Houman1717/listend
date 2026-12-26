import { useCoverCard, useCoverColors } from '@/hooks/useCoverColors';
import { coverPage, type CoverColors } from '@/lib/coverColor';

type Theme = { background: string; text: string; subtext: string; tint: string };

/**
 * Colours for a review that opens over whatever page you're on: the whole
 * pop-up is painted in its cover, like the album page. `theme` is the page's
 * own (Pro themes included) and is what you get when there's no cover colour.
 */
export function useReviewSheet<T extends Theme>(artworkUrl: string | null | undefined, theme: T, isDark: boolean) {
  const cover = useCoverColors(artworkUrl);
  const plain = useCoverCard(artworkUrl, isDark);
  const page = cover && coverPage(cover, isDark);
  const colors: T = page
    ? { ...theme, background: page.bg, text: page.text, subtext: page.subtext, tint: page.text, card: page.card, surface: page.card, border: page.off, isDark: page.isDark }
    : theme;
  const card: CoverColors = page
    ? { bg: page.card, text: page.text, subtext: page.subtext, chip: page.bg, off: page.off, isDark: page.isDark }
    : plain;
  return { page, colors, card, /** For CommentsSection; unset on a plain page, which keeps its gold. */ accent: page?.text };
}
