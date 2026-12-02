import type { LoggedAlbum } from '@/context/AlbumsContext';

// The review text a user actually shows for an album today.
//
// A re-listen's review replaces the original everywhere it's displayed — the
// Reviews screen lists `lastReview ?? review` — so anything that counts
// reviews has to read them the same way. Counting `review` alone silently
// skips every album whose only review was written on a re-listen, which made
// the Reviews tile on Month / Year in Review disagree with the profile.

export function albumReviewText(album: LoggedAlbum): string {
  return (album.lastReview ?? album.review ?? '').trim();
}

export function hasReview(album: LoggedAlbum): boolean {
  return albumReviewText(album).length > 0;
}

export function countReviewWords(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}
