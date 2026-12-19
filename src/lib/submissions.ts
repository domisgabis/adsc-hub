import { supabase } from './supabase';
import { chunk, loadCountries, loadProfileNames, type ArtistRef } from './data';
import type { countries, entry_status_enum, submission_kind_enum, submission_songs, submissions } from '../types/database';

/** Piosenka zgłoszenia wraz z artystami (w kolejności artist_order). */
export type SubmissionSongView = submission_songs & { artists: ArtistRef[] };

/** Zgłoszenie wzbogacone o kraj, nick uczestnika i piosenki. */
export type SubmissionView = submissions & {
  country: countries | null;
  displayName: string | null;
  /** Piosenki: główna, kandydaci (wg miejsca), zapasowe (wg priorytetu). */
  songs: SubmissionSongView[];
  /** Piosenka główna (wybór wewnętrzny / zwycięzca) albo zwycięzca preselekcji. */
  primary: SubmissionSongView | null;
  candidates: SubmissionSongView[];
  backups: SubmissionSongView[];
};

export const SUBMISSION_KIND_LABELS: Record<submission_kind_enum, string> = {
  internal: 'Wybór wewnętrzny',
  preselection: 'Preselekcje',
  preselection_winner: 'Zwycięzca preselekcji',
};

function roleOrder(song: submission_songs): number {
  if (song.song_role === 'primary') return 0;
  if (song.song_role === 'preselection_candidate') return 1;
  return 2;
}

/** submission_song_id → artyści (id, nazwa, kraj) w kolejności artist_order. */
export async function loadSubmissionArtists(songIds: number[]): Promise<Map<number, ArtistRef[]>> {
  const unique = Array.from(new Set(songIds));
  if (!unique.length) return new Map();
  const links = (await Promise.all(chunk(unique).map(async (ids) => {
    const { data, error } = await supabase.from('submission_song_artists').select('*').in('submission_song_id', ids);
    if (error) throw error;
    return data ?? [];
  }))).flat();
  const artistIds = Array.from(new Set(links.map((link) => link.artist_id)));
  const artistRows = (await Promise.all(chunk(artistIds).map(async (ids) => {
    const { data, error } = await supabase.from('artists').select('id,canonical_name,country_id,image_url').in('id', ids);
    if (error) throw error;
    return data ?? [];
  }))).flat();
  const countryIds = artistRows.map((artist) => artist.country_id).filter((id): id is number => id != null);
  const countryMap = countryIds.length ? await loadCountries(countryIds) : new Map<number, countries>();
  const byId = new Map(artistRows.map((artist) => [artist.id, artist]));
  const result = new Map<number, ArtistRef[]>();
  for (const link of [...links].sort((a, b) => a.artist_order - b.artist_order)) {
    const artist = byId.get(link.artist_id);
    if (!artist) continue;
    const list = result.get(link.submission_song_id) ?? [];
    list.push({
      id: artist.id,
      name: artist.canonical_name,
      country: artist.country_id != null ? countryMap.get(artist.country_id) ?? null : null,
      imageUrl: artist.image_url ?? null,
    });
    result.set(link.submission_song_id, list);
  }
  return result;
}

export async function buildSubmissionViews(rows: submissions[]): Promise<SubmissionView[]> {
  if (!rows.length) return [];
  const ids = rows.map((row) => row.id);
  const [songRows, countryMap, profileMap] = await Promise.all([
    Promise.all(chunk(ids).map(async (part) => {
      const { data, error } = await supabase.from('submission_songs').select('*').in('submission_id', part);
      if (error) throw error;
      return data ?? [];
    })).then((parts) => parts.flat()),
    loadCountries(rows.map((row) => row.country_id)),
    loadProfileNames(rows.map((row) => row.user_id)),
  ]);
  const artists = await loadSubmissionArtists(songRows.map((song) => song.id));
  return rows.map((row) => {
    const songs = songRows
      .filter((song) => song.submission_id === row.id)
      .sort((a, b) => roleOrder(a) - roleOrder(b)
        || (a.preselection_place ?? 999) - (b.preselection_place ?? 999)
        || (a.backup_priority ?? 0) - (b.backup_priority ?? 0)
        || a.id - b.id)
      .map((song) => ({ ...song, artists: artists.get(song.id) ?? [] }));
    const candidates = songs.filter((song) => song.song_role === 'preselection_candidate');
    return {
      ...row,
      country: countryMap.get(row.country_id) ?? null,
      displayName: row.user_id ? profileMap.get(row.user_id)?.display_name ?? null : null,
      songs,
      primary: songs.find((song) => song.song_role === 'primary') ?? candidates.find((song) => song.preselection_place === 1) ?? null,
      candidates,
      backups: songs.filter((song) => song.song_role === 'backup'),
    };
  });
}

export async function fetchSubmissions(filter: { editionId?: number; statuses?: entry_status_enum[]; userId?: string }): Promise<SubmissionView[]> {
  let query = supabase.from('submissions').select('*');
  if (filter.editionId) query = query.eq('edition_id', filter.editionId);
  if (filter.userId) query = query.eq('user_id', filter.userId);
  if (filter.statuses?.length) query = query.in('status', filter.statuses);
  const { data, error } = await query.order('id');
  if (error) throw error;
  return buildSubmissionViews(data ?? []);
}

export function submissionLabel(submission: Pick<SubmissionView, 'country' | 'displayName'>): string {
  return submission.country?.name ?? submission.displayName ?? 'Nieznany kraj';
}

export function songArtistsText(song: { artists: ArtistRef[] } | null | undefined): string {
  return song?.artists.map((artist) => artist.name).join(' & ') ?? '';
}
