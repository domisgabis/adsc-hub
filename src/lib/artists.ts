import { supabase } from './supabase';
import type { artists, entries, entry_songs } from '../types/database';

export const MAX_MAIN_STARTS = 3;
export const MAX_PRESELECTION_ARTISTS = 5;

export interface ArtistOption {
  id: number;
  name: string;
}

export interface PreselectionStart {
  submissionId: number;
  editionId: number;
  countryId: number;
  userId: string | null;
  name: string | null;
  place: number | null;
  /** Data zamknięcia preselekcji (ISO); NULL = jeszcze trwają. */
  closedAt: string | null;
}

export interface ArtistAppearance {
  artistId: number;
  song: entry_songs;
  /** Entry, do którego należy piosenka (NULL = kandydat preselekcji). */
  entry: Pick<entries, 'id' | 'edition_id' | 'status' | 'country_id' | 'user_id' | 'selection_type' | 'is_dsq' | 'is_dnf'> | null;
  /** Wszystkie preselekcje, w których piosenka startowała jako kandydat. */
  preselections: PreselectionStart[];
  editionId: number | null;
}

/** Wszystkie piosenki wskazanych artystów: w konkursie i w preselekcjach. */
export async function loadArtistAppearances(artistIds: number[]): Promise<ArtistAppearance[]> {
  const unique = Array.from(new Set(artistIds));
  if (!unique.length) return [];
  const { data: links } = await supabase.from('song_artists').select('*').in('artist_id', unique);
  const linkRows = links ?? [];
  const songIds = Array.from(new Set(linkRows.map((link) => link.song_id)));
  if (!songIds.length) return [];
  const { data: songRows } = await supabase.from('entry_songs').select('*').in('id', songIds);
  const songs = new Map((songRows ?? []).map((song) => [song.id, song]));
  const entryIds = Array.from(new Set((songRows ?? []).map((song) => song.entry_id).filter((id): id is number => id != null)));
  const [{ data: entryRows }, { data: presRows }] = await Promise.all([
    entryIds.length
      ? supabase.from('entries').select('id,edition_id,status,country_id,user_id,selection_type,is_dsq,is_dnf').in('id', entryIds)
      : Promise.resolve({ data: [] as NonNullable<ArtistAppearance['entry']>[] }),
    supabase.from('submission_songs').select('song_id,preselection_place,submission_id').in('song_id', songIds).eq('song_role', 'preselection_candidate'),
  ]);
  const subIds = Array.from(new Set((presRows ?? []).map((row) => row.submission_id)));
  const { data: subRows } = subIds.length
    ? await supabase.from('submissions').select('id,edition_id,country_id,user_id,preselection_name,preselection_closed_at,kind').in('id', subIds).eq('kind', 'preselection')
    : { data: [] };
  const subMap = new Map((subRows ?? []).map((sub) => [sub.id, sub]));
  const presBySong = new Map<number, PreselectionStart[]>();
  for (const row of presRows ?? []) {
    const sub = subMap.get(row.submission_id);
    if (!sub || row.song_id == null) continue;
    const list = presBySong.get(row.song_id) ?? [];
    list.push({
      submissionId: sub.id, editionId: sub.edition_id, countryId: sub.country_id, userId: sub.user_id,
      name: sub.preselection_name, place: row.preselection_place, closedAt: sub.preselection_closed_at,
    });
    presBySong.set(row.song_id, list);
  }
  const entryMap = new Map((entryRows ?? []).map((entry) => [entry.id, entry]));
  return linkRows.flatMap((link) => {
    const song = songs.get(link.song_id);
    if (!song) return [];
    const entry = song.entry_id != null ? entryMap.get(song.entry_id) ?? null : null;
    const preselections = presBySong.get(song.id) ?? [];
    return [{ artistId: link.artist_id, song, entry, preselections, editionId: entry?.edition_id ?? preselections[0]?.editionId ?? null }];
  });
}

/**
 * Start w głównej edycji = piosenka zatwierdzona do edycji w zaakceptowanym
 * entry. Udział jedynie jako kandydat preselekcji się nie liczy.
 */
export function isMainStart(appearance: ArtistAppearance): boolean {
  return Boolean(appearance.entry && appearance.song.is_approved_for_edition && appearance.entry.status === 'accepted');
}

/** artist_id → zbiór edycji, w których artysta wystąpił w konkursie głównym. */
export function mainStartsByArtist(appearances: ArtistAppearance[], excludeEditionId?: number): Map<number, Set<number>> {
  const result = new Map<number, Set<number>>();
  for (const appearance of appearances) {
    if (!isMainStart(appearance) || !appearance.entry || appearance.entry.edition_id === excludeEditionId) continue;
    const set = result.get(appearance.artistId) ?? new Set<number>();
    set.add(appearance.entry.edition_id);
    result.set(appearance.artistId, set);
  }
  return result;
}

/**
 * artist_id → id kraju, który zarezerwował artystę w danej edycji: aktywne
 * zgłoszenie innego uczestnika (piosenka główna albo kandydat otwartych
 * preselekcji; po ich zamknięciu — tylko zwycięzca). Zapasowe nie rezerwują.
 */
export async function loadReservations(artistIds: number[], editionId: number, ownSubmissionIds: number[]): Promise<Map<number, number>> {
  const result = new Map<number, number>();
  const unique = Array.from(new Set(artistIds));
  if (!unique.length) return result;
  const { data: links } = await supabase.from('submission_song_artists').select('*').in('artist_id', unique);
  const songIds = Array.from(new Set((links ?? []).map((link) => link.submission_song_id)));
  if (!songIds.length) return result;
  const { data: songRows } = await supabase.from('submission_songs').select('id,submission_id,song_role,preselection_place').in('id', songIds);
  const subIds = Array.from(new Set((songRows ?? []).map((song) => song.submission_id)));
  const { data: subRows } = subIds.length
    ? await supabase.from('submissions').select('id,edition_id,country_id,status,kind,preselection_closed_at').in('id', subIds).eq('edition_id', editionId)
    : { data: [] };
  const subMap = new Map((subRows ?? []).map((sub) => [sub.id, sub]));
  const songMap = new Map((songRows ?? []).map((song) => [song.id, song]));
  for (const link of links ?? []) {
    const song = songMap.get(link.submission_song_id);
    const sub = song ? subMap.get(song.submission_id) : undefined;
    if (!song || !sub || ownSubmissionIds.includes(sub.id)) continue;
    if (sub.status !== 'submitted' && sub.status !== 'accepted') continue;
    if (song.song_role === 'backup') continue;
    if (song.song_role === 'preselection_candidate' && sub.preselection_closed_at && song.preselection_place !== 1) continue;
    result.set(link.artist_id, sub.country_id);
  }
  return result;
}

/** Wyszukiwanie artystów po nazwie głównej i pseudonimach. */
export async function searchArtists(term: string, limit = 20): Promise<Array<artists & { matchedAlias: string | null }>> {
  const trimmed = term.trim();
  if (!trimmed) return [];
  const pattern = `%${trimmed.replace(/[%_]/g, (char) => `\\${char}`)}%`;
  const [{ data: byName }, { data: byAlias }] = await Promise.all([
    supabase.from('artists').select('*').ilike('canonical_name', pattern).order('canonical_name').limit(limit),
    supabase.from('artist_aliases').select('*').ilike('alias_name', pattern).limit(limit),
  ]);
  const found = new Map<number, artists & { matchedAlias: string | null }>();
  for (const artist of byName ?? []) found.set(artist.id, { ...artist, matchedAlias: null });
  const aliasRows = (byAlias ?? []).filter((alias) => !found.has(alias.artist_id));
  if (aliasRows.length) {
    const { data: aliasArtists } = await supabase.from('artists').select('*').in('id', aliasRows.map((alias) => alias.artist_id));
    for (const artist of aliasArtists ?? []) {
      found.set(artist.id, { ...artist, matchedAlias: aliasRows.find((alias) => alias.artist_id === artist.id)?.alias_name ?? null });
    }
  }
  return Array.from(found.values()).slice(0, limit);
}
