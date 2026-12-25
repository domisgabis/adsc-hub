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

/** Miejsce wystąpienia na osi czasu: start w edycji albo (closedAt, place) preselekcje. */
export type Moment = { edition: number; contest: boolean; closedAt: string | null; place: number | null };

export const contestMoment = (item: SongAppearance): Moment => ({ edition: item.edition?.edition_number ?? 0, contest: true, closedAt: null, place: null });
export const preselectionMoment = (pres: PreselectionView): Moment => ({ edition: pres.edition?.edition_number ?? 0, contest: false, closedAt: pres.closedAt, place: pres.place });

/**
 * Od najnowszych: edycja malejąco, w tej samej edycji start w konkursie jest nowszy
 * niż preselekcje do niej, a preselekcje idą od najpóźniej zamkniętych (trwające
 * najwyżej). W obrębie jednych preselekcji decyduje miejsce.
 */
export function compareMoments(a: Moment, b: Moment): number {
  const time = (moment: Moment) => (moment.closedAt ? Date.parse(moment.closedAt) : Number.MAX_SAFE_INTEGER);
  return b.edition - a.edition
    || Number(b.contest) - Number(a.contest)
    || time(b) - time(a)
    || (a.place ?? 999) - (b.place ?? 999);
}

const newestMoment = (group: SongGroup): Moment => group.items
  .flatMap((item) => [...(item.view ? [contestMoment(item)] : []), ...item.preselections.map(preselectionMoment)])
  .sort(compareMoments)[0] ?? { edition: 0, contest: false, closedAt: null, place: null };

/** Łączy zapisy tej samej piosenki w jeden kafelek; kolejność według najnowszego wystąpienia. */
export function groupSongs(appearances: SongAppearance[]): SongGroup[] {
  const groups: SongGroup[] = [];
  for (const item of appearances) {
    const group = groups.find((candidate) => candidate.items.some((other) => isSameSong(other.song, other.artists, item.song, item.artists)));
    if (group) group.items.push(item);
    else groups.push({ song: item.song, artists: item.artists, items: [item] });
  }
  return groups
    .map((group) => ({ group, moment: newestMoment(group) }))
    .sort((a, b) => compareMoments(a.moment, b.moment))
    .map(({ group }) => group);
}
