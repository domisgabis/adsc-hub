import { supabase } from './supabase';
import type { artists, entries, entry_songs } from '../types/database';

export const MAX_MAIN_STARTS = 3;
export const MAX_PRESELECTION_ARTISTS = 5;

export interface ArtistOption {
  id: number;
  name: string;
}

export interface ArtistAppearance {
  artistId: number;
  song: entry_songs;
  entry: Pick<entries, 'id' | 'edition_id' | 'status' | 'country_id' | 'user_id' | 'selection_type' | 'is_dsq' | 'is_dnf'>;
}

/** Wszystkie występy (piosenki we wpisach) wskazanych artystów. */
export async function loadArtistAppearances(artistIds: number[]): Promise<ArtistAppearance[]> {
  const unique = Array.from(new Set(artistIds));
  if (!unique.length) return [];
  const { data: links } = await supabase.from('song_artists').select('*').in('artist_id', unique);
  const linkRows = links ?? [];
  const songIds = Array.from(new Set(linkRows.map((link) => link.song_id)));
  if (!songIds.length) return [];
  const { data: songRows } = await supabase.from('entry_songs').select('*').in('id', songIds);
  const songs = new Map((songRows ?? []).map((song) => [song.id, song]));
  const entryIds = Array.from(new Set((songRows ?? []).map((song) => song.entry_id)));
  const { data: entryRows } = entryIds.length
    ? await supabase.from('entries').select('id,edition_id,status,country_id,user_id,selection_type,is_dsq,is_dnf').in('id', entryIds)
    : { data: [] };
  const entryMap = new Map((entryRows ?? []).map((entry) => [entry.id, entry]));
  return linkRows.flatMap((link) => {
    const song = songs.get(link.song_id);
    const entry = song ? entryMap.get(song.entry_id) : undefined;
    return song && entry ? [{ artistId: link.artist_id, song, entry }] : [];
  });
}

/**
 * Start w głównej edycji = piosenka zatwierdzona do edycji w zaakceptowanym
 * wpisie. Udział jedynie jako kandydatka preselekcji się nie liczy.
 */
export function isMainStart(appearance: ArtistAppearance): boolean {
  return appearance.song.is_approved_for_edition && appearance.entry.status === 'accepted';
}

/** artist_id → zbiór edycji, w których artysta wystąpił w konkursie głównym. */
export function mainStartsByArtist(appearances: ArtistAppearance[], excludeEditionId?: number): Map<number, Set<number>> {
  const result = new Map<number, Set<number>>();
  for (const appearance of appearances) {
    if (!isMainStart(appearance) || appearance.entry.edition_id === excludeEditionId) continue;
    const set = result.get(appearance.artistId) ?? new Set<number>();
    set.add(appearance.entry.edition_id);
    result.set(appearance.artistId, set);
  }
  return result;
}

/**
 * artist_id → id kraju, który zarezerwował artystę w danej edycji
 * (aktywne zgłoszenie innego uczestnika, piosenka inna niż zapasowa).
 */
export function reservationsInEdition(appearances: ArtistAppearance[], editionId: number, ownEntryId: number | null): Map<number, number> {
  const result = new Map<number, number>();
  for (const appearance of appearances) {
    const { entry, song } = appearance;
    if (entry.edition_id !== editionId || entry.id === ownEntryId) continue;
    if (entry.status !== 'submitted' && entry.status !== 'accepted') continue;
    if (song.song_role === 'backup' && !song.is_approved_for_edition) continue;
    result.set(appearance.artistId, entry.country_id);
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
