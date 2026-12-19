import { supabase } from './supabase';
import type { countries, editions, entries, entry_status_enum, entry_songs } from '../types/database';
import { ENTRY_STATUS_LABELS } from './format';

/** Wpis wzbogacony o kraj, nick uczestnika, piosenki i wykonawców. */
export type EntryView = entries & {
  country: countries | null;
  displayName: string | null;
  songs: entry_songs[];
  /** Piosenka reprezentująca wpis w edycji (zatwierdzona → główna → pierwsza). */
  song: entry_songs | null;
  /** song_id → „Artysta A & Artysta B” w kolejności artist_order. */
  artistsBySong: Map<number, string>;
  /** song_id → artyści (id + nazwa) w kolejności artist_order — do linków. */
  artistRefsBySong: Map<number, ArtistRef[]>;
};

export type ArtistRef = { id: number; name: string; country?: countries | null; imageUrl?: string | null };

/** Maksymalna liczba wierszy zwracana przez PostgREST w jednym zapytaniu. */
const PAGE_SIZE = 1000;

/**
 * Pobiera wszystkie wiersze zapytania stronami (PostgREST obcina wynik do
 * 1000 wierszy). `page` musi budować zapytanie z deterministycznym order().
 */
export async function fetchAllRows<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await page(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) return rows;
  }
}

/** Dzieli listę id na porcje, żeby filtr .in() nie wydłużał nadmiernie URL. */
export function chunk<T>(items: T[], size = 150): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) result.push(items.slice(index, index + size));
  return result;
}

export function pickEditionSong(songs: entry_songs[]): entry_songs | null {
  return songs.find((song) => song.is_approved_for_edition)
    ?? songs.find((song) => song.song_role === 'primary')
    ?? songs[0]
    ?? null;
}

export function entryArtists(entry: EntryView, song: entry_songs | null = entry.song): string {
  return song ? entry.artistsBySong.get(song.id) ?? '' : '';
}

export function entryArtistRefs(entry: EntryView, song: entry_songs | null = entry.song): ArtistRef[] {
  return song ? entry.artistRefsBySong.get(song.id) ?? [] : [];
}

export function entryLabel(entry: Pick<EntryView, 'country' | 'displayName'>): string {
  return entry.country?.name ?? entry.displayName ?? 'Nieznany kraj';
}

export function songLabel(entry: EntryView, song: entry_songs | null = entry.song): string {
  if (!song) return 'Brak utworu';
  const artists = entryArtists(entry, song);
  return artists ? `${artists} — ${song.title}` : song.title;
}

export async function loadCountries(ids?: number[]): Promise<Map<number, countries>> {
  if (ids && !ids.length) return new Map();
  let query = supabase.from('countries').select('*');
  if (ids) query = query.in('id', Array.from(new Set(ids)));
  const { data } = await query;
  return new Map((data ?? []).map((country) => [country.id, country]));
}

export async function loadProfileNames(ids: Array<string | null>): Promise<Map<string, { display_name: string; country_id: number | null }>> {
  const unique = Array.from(new Set(ids.filter((id): id is string => Boolean(id))));
  if (!unique.length) return new Map();
  const { data } = await supabase.from('profiles').select('id,display_name,country_id').in('id', unique);
  return new Map((data ?? []).map((profile) => [profile.id, { display_name: profile.display_name, country_id: profile.country_id }]));
}

/** song_id → artyści (id + nazwa) w kolejności artist_order. */
export async function loadArtistRefsForSongs(songIds: number[]): Promise<Map<number, ArtistRef[]>> {
  const unique = Array.from(new Set(songIds));
  if (!unique.length) return new Map();
  const linkRows = (await Promise.all(chunk(unique).map(async (ids) => {
    const { data, error } = await supabase.from('song_artists').select('*').in('song_id', ids);
    if (error) throw error;
    return data ?? [];
  }))).flat();
  const artistIds = Array.from(new Set(linkRows.map((link) => link.artist_id)));
  const artistRows = (await Promise.all(chunk(artistIds).map(async (ids) => {
    const { data, error } = await supabase.from('artists').select('id,canonical_name,country_id,image_url').in('id', ids);
    if (error) throw error;
    return data ?? [];
  }))).flat();
  const names = new Map(artistRows.map((artist) => [artist.id, artist.canonical_name]));
  const images = new Map(artistRows.map((artist) => [artist.id, artist.image_url]));
  const countryIds = artistRows.map((artist) => artist.country_id).filter((value): value is number => value != null);
  const countryMap = countryIds.length ? await loadCountries(countryIds) : new Map<number, countries>();
  const countryOf = new Map(artistRows.map((artist) => [artist.id, artist.country_id != null ? countryMap.get(artist.country_id) ?? null : null]));
  const result = new Map<number, ArtistRef[]>();
  for (const link of [...linkRows].sort((a, b) => a.artist_order - b.artist_order)) {
    const name = names.get(link.artist_id);
    if (!name) continue;
    const list = result.get(link.song_id) ?? [];
    list.push({ id: link.artist_id, name, country: countryOf.get(link.artist_id) ?? null, imageUrl: images.get(link.artist_id) ?? null });
    result.set(link.song_id, list);
  }
  return result;
}

/** song_id → nazwy artystów połączone w kolejności artist_order. */
export async function loadArtistNamesForSongs(songIds: number[]): Promise<Map<number, string>> {
  return artistNamesFromRefs(await loadArtistRefsForSongs(songIds));
}

function artistNamesFromRefs(refs: Map<number, ArtistRef[]>): Map<number, string> {
  return new Map(Array.from(refs, ([songId, list]) => [songId, list.map((artist) => artist.name).join(' & ')]));
}

export async function buildEntryViews(entryRows: entries[]): Promise<EntryView[]> {
  if (!entryRows.length) return [];
  const entryIds = entryRows.map((entry) => entry.id);
  const [songs, countryMap, profileMap] = await Promise.all([
    Promise.all(chunk(entryIds).map(async (ids) => {
      const { data, error } = await supabase.from('entry_songs').select('*').in('entry_id', ids);
      if (error) throw error;
      return data ?? [];
    })).then((parts) => parts.flat()),
    loadCountries(entryRows.map((entry) => entry.country_id)),
    loadProfileNames(entryRows.map((entry) => entry.user_id)),
  ]);
  const artistRefsBySong = await loadArtistRefsForSongs(songs.map((song) => song.id));
  const artistsBySong = artistNamesFromRefs(artistRefsBySong);
  return entryRows.map((entry) => {
    const entrySongs = songs
      .filter((song) => song.entry_id === entry.id)
      .sort((a, b) => roleOrder(a) - roleOrder(b) || (a.backup_priority ?? 0) - (b.backup_priority ?? 0));
    return {
      ...entry,
      country: countryMap.get(entry.country_id) ?? null,
      displayName: entry.user_id ? profileMap.get(entry.user_id)?.display_name ?? null : null,
      songs: entrySongs,
      song: pickEditionSong(entrySongs),
      artistsBySong,
      artistRefsBySong,
    };
  });
}

function roleOrder(song: entry_songs): number {
  if (song.song_role === 'primary') return 0;
  if (song.song_role === 'preselection_candidate') return 1;
  return 2;
}

export async function fetchEditionEntries(editionId: number, statuses?: entry_status_enum[]): Promise<EntryView[]> {
  let query = supabase.from('entries').select('*').eq('edition_id', editionId);
  if (statuses?.length) query = query.in('status', statuses);
  const { data, error } = await query;
  if (error) throw error;
  const views = await buildEntryViews(data ?? []);
  return views.sort((a, b) => entryLabel(a).localeCompare(entryLabel(b), 'pl'));
}

/** Bieżąca edycja: najnowsza poza szkicem, a gdy takiej brak — najnowsza w ogóle. */
export async function loadCurrentEdition(): Promise<editions | null> {
  const { data } = await supabase
    .from('editions')
    .select('*')
    .order('edition_number', { ascending: false })
    .limit(5);
  const rows = data ?? [];
  return rows.find((edition) => edition.status !== 'draft') ?? rows[0] ?? null;
}

export async function loadEditionsMap(ids: number[]): Promise<Map<number, editions>> {
  const unique = Array.from(new Set(ids));
  if (!unique.length) return new Map();
  const { data } = await supabase.from('editions').select('*').in('id', unique);
  return new Map((data ?? []).map((edition) => [edition.id, edition]));
}

type BanInfo = { banned_until_edition_number: number | null; ban_permanent?: boolean } | null;

export function isBannedFor(profile: BanInfo, editionNumber: number): boolean {
  if (!profile) return false;
  return Boolean(profile.ban_permanent)
    || (profile.banned_until_edition_number != null && profile.banned_until_edition_number >= editionNumber);
}

/** Opis zakresu bana: „bezterminowy” albo „do ADSC N włącznie”. */
export function banScopeLabel(profile: BanInfo, editionName: (n: number) => string): string | null {
  if (!profile) return null;
  if (profile.ban_permanent) return 'bezterminowy';
  return profile.banned_until_edition_number != null ? `do ${editionName(profile.banned_until_edition_number)} włącznie` : null;
}

/** Wynik zgłoszenia w skrócie: DSQ, DNF, finał, NQ albo status zgłoszenia. */
export function entryOutcome(entry: EntryView, isWinner = false): { label: string; className: string } {
  if (entry.is_dsq) return { label: 'DSQ', className: 'bg-rose-500/20 text-rose-200' };
  if (entry.is_dnf) return { label: 'DNF', className: 'bg-slate-500/25 text-slate-200' };
  if (entry.status === 'accepted') {
    if (isWinner) return { label: 'Zwycięzca', className: 'bg-gradient-to-r from-amber-400/30 to-yellow-300/25 text-amber-100 ring-1 ring-amber-300/40' };
    if (entry.is_host_entry) return { label: 'Host', className: 'bg-amber-500/15 text-amber-200' };
    if (entry.qualified_to_final) return { label: 'Finał', className: 'bg-emerald-500/15 text-emerald-200' };
    if (entry.qualified_to_final === false) return { label: 'NQ', className: 'bg-white/10 text-slate-300' };
  }
  return { label: ENTRY_STATUS_LABELS[entry.status], className: 'bg-cyan-500/10 text-cyan-200' };
}
