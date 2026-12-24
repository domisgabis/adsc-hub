import { youtubeId } from './format';

type SongLike = { title: string; youtube_url: string | null };

export const normalizeTitle = (title: string) => title.toLocaleLowerCase('pl').replace(/\s+/g, ' ').trim();
export const artistKey = (artists: Array<{ id: number }>) => artists.map((artist) => artist.id).sort((a, b) => a - b).join(',');

/**
 * Ta sama piosenka bywa w bazie kilka razy (np. start w innej edycji albo z innego
 * kraju). Ta sama = ten sam film na YouTube albo ten sam tytuł i zestaw artystów.
 */
export function isSameSong(a: SongLike, aArtists: Array<{ id: number }>, b: SongLike, bArtists: Array<{ id: number }>): boolean {
  const videoId = youtubeId(a.youtube_url);
  if (videoId && videoId === youtubeId(b.youtube_url)) return true;
  const key = artistKey(aArtists);
  return Boolean(key) && key === artistKey(bArtists) && normalizeTitle(a.title) === normalizeTitle(b.title);
}
