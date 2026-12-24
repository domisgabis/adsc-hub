import type { ArtistAppearance, PreselectionStart } from './artists';
import type { ArtistRef, EntryView } from './data';
import { isSameSong } from './songs';
import type { countries, editions, entry_songs } from '../types/database';

export type PreselectionView = PreselectionStart & { edition: editions | null; country: countries | null; owner: string | null };

export type SongAppearance = Omit<ArtistAppearance, 'preselections'> & {
  view: EntryView | null;
  edition: editions | null;
  artists: ArtistRef[];
  preselections: PreselectionView[];
};

export type SongGroup = { song: entry_songs; artists: ArtistRef[]; items: SongAppearance[] };

const newestEdition = (item: SongAppearance) => Math.max(
  item.edition?.edition_number ?? 0,
  ...item.preselections.map((pres) => pres.edition?.edition_number ?? 0),
);

/** Łączy zapisy tej samej piosenki w jeden kafelek; najnowsze piosenki na górze. */
export function groupSongs(appearances: SongAppearance[]): SongGroup[] {
  const groups: SongGroup[] = [];
  for (const item of [...appearances].sort((a, b) => newestEdition(b) - newestEdition(a))) {
    const group = groups.find((candidate) => candidate.items.some((other) => isSameSong(other.song, other.artists, item.song, item.artists)));
    if (group) group.items.push(item);
    else groups.push({ song: item.song, artists: item.artists, items: [item] });
  }
  return groups;
}
