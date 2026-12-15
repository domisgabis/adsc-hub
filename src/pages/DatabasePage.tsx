import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ExternalLink, Library, Loader2, Search } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLoad } from '../hooks/useLoad';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { buildEntryViews, fetchAllRows, loadArtistRefsForSongs, loadCountries, loadEditionsMap, type ArtistRef, type EntryView } from '../lib/data';
import { loadArtistAppearances, mainStartsByArtist, MAX_MAIN_STARTS, searchArtists } from '../lib/artists';
import { editionName, errorMessage, SONG_ROLE_LABELS, youtubeAtTimestamp } from '../lib/format';
import { inputClass } from '../lib/styles';
import { Card, Flag, Notice, Tabs } from '../components/ui';
import { ArtistLinks, EditionLink, ParticipantBadge, SongLink } from '../components/links';
import { ArtistAvatar } from '../components/ArtistAvatar';
import type { artist_aliases, artists, countries, editions, entry_songs } from '../types/database';

type Tab = 'artists' | 'songs' | 'participants';
const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'artists', label: 'Artyści' },
  { id: 'songs', label: 'Piosenki' },
  { id: 'participants', label: 'Uczestnicy' },
];

export function DatabasePage() {
  const [params, setParams] = useSearchParams();
  const tab: Tab = TABS.some((item) => item.id === params.get('tab')) ? params.get('tab') as Tab : 'artists';
  return (
    <div className="space-y-5">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-extrabold text-white"><Library className="h-6 w-6 text-violet-400" /> Archiwum</h1>
        <p className="mt-1 text-sm text-slate-400">Wszyscy artyści, piosenki i uczestnicy z historii ADSC — z wynikami i historią startów.</p>
      </div>
      <Tabs tabs={TABS} active={tab} onChange={(id) => setParams(id === 'artists' ? {} : { tab: id }, { replace: true })} />
      {tab === 'artists' && <ArtistsBrowser />}
      {tab === 'songs' && <SongsBrowser />}
      {tab === 'participants' && <ParticipantsBrowser />}
    </div>
  );
}

/** Pole wyszukiwania — wyniki odświeżają się same po chwili bez pisania. */
function SearchBox({ value, onChange, placeholder, busy, children }: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  busy?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-60 flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input type="search" value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} aria-label={placeholder}
            className={`w-full pl-10 pr-9 ${inputClass}`} />
          {busy && <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-slate-500" />}
        </div>
        {children}
      </div>
    </Card>
  );
}

type ArtistRow = artists & { aliases: artist_aliases[]; starts: number; matchedAlias: string | null; country: countries | null };

function ArtistsBrowser() {
  const [query, setQuery] = useState('');
  const term = useDebouncedValue(query.trim());
  const [rows, setRows] = useState<ArtistRow[] | null>(null);
  const [loadedTerm, setLoadedTerm] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const list = term
          ? await searchArtists(term, 60)
          : ((await supabase.from('artists').select('*').order('canonical_name').limit(100)).data ?? []).map((artist) => ({ ...artist, matchedAlias: null }));
        const ids = list.map((artist) => artist.id);
        const countryIds = list.map((artist) => artist.country_id).filter((value): value is number => value != null);
        const [{ data: aliasRows }, appearances, countryMap] = await Promise.all([
          ids.length ? supabase.from('artist_aliases').select('*').in('artist_id', ids) : Promise.resolve({ data: [] as artist_aliases[] }),
          loadArtistAppearances(ids),
          countryIds.length ? loadCountries(countryIds) : Promise.resolve(new Map<number, countries>()),
        ]);
        if (cancelled) return;
        const starts = mainStartsByArtist(appearances);
        setRows(list.map((artist) => ({
          ...artist,
          aliases: (aliasRows ?? []).filter((alias) => alias.artist_id === artist.id),
          starts: starts.get(artist.id)?.size ?? 0,
          country: artist.country_id != null ? countryMap.get(artist.country_id) ?? null : null,
        })));
        setError(null);
      } catch (loadError) {
        if (!cancelled) setError(errorMessage(loadError));
      } finally {
        if (!cancelled) setLoadedTerm(term);
      }
    })();
    return () => { cancelled = true; };
  }, [term]);

  const busy = loadedTerm !== query.trim();
  return (
    <div className="space-y-4">
      <SearchBox value={query} onChange={setQuery} placeholder="Szukaj artysty lub pseudonimu..." busy={busy} />
      {error && <Notice tone="danger">{error}</Notice>}
      <Card className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {rows?.map((artist) => (
          <Link key={artist.id} to={`/artists/${artist.id}`}
            className="rounded-xl border border-white/10 bg-white/[0.03] p-3 transition hover:border-cyan-400/40 hover:bg-white/[0.07]">
            <div className="flex items-center justify-between gap-3">
              <span className="flex min-w-0 items-center gap-2">
                <ArtistAvatar url={artist.image_url} name={artist.canonical_name} className="h-9 w-9" />
                {artist.country && <Flag country={artist.country} className="h-3.5 w-5" />}
                <span className="truncate font-bold text-white">{artist.canonical_name}</span>
              </span>
              <span className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-bold ${artist.starts >= MAX_MAIN_STARTS ? 'bg-rose-500/20 text-rose-200' : 'bg-emerald-500/15 text-emerald-200'}`}>
                {artist.starts}/{MAX_MAIN_STARTS} startów
              </span>
            </div>
            {artist.aliases.length > 0 && <div className="mt-1 truncate text-xs text-slate-400">AKA: {artist.aliases.map((alias) => alias.alias_name).join(', ')}</div>}
            {artist.matchedAlias && <div className="mt-1 text-[11px] text-cyan-300">Znaleziono po pseudonimie „{artist.matchedAlias}”</div>}
          </Link>
        ))}
        {rows && !rows.length && <p className="p-3 text-sm text-slate-400">Brak wyników.</p>}
        {!rows && <p className="p-3 text-sm text-slate-500">Wczytywanie...</p>}
      </Card>
    </div>
  );
}

type SongRow = { song: entry_songs; artists: ArtistRef[]; entry: EntryView | null; edition: editions | null };

function SongsBrowser() {
  const [query, setQuery] = useState('');
  const term = useDebouncedValue(query.trim());
  const [includeCandidates, setIncludeCandidates] = useState(false);
  const [rows, setRows] = useState<SongRow[] | null>(null);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        let songQuery = supabase.from('entry_songs').select('*').order('title').limit(150);
        if (!includeCandidates) songQuery = songQuery.eq('is_approved_for_edition', true);
        if (term) songQuery = songQuery.ilike('title', `%${term}%`);
        const { data: songs, error: songsError } = await songQuery;
        if (songsError) throw songsError;
        const songList = songs ?? [];
        const entryIds = Array.from(new Set(songList.flatMap((song) => (song.entry_id != null ? [song.entry_id] : []))));
        const { data: entryRows } = entryIds.length ? await supabase.from('entries').select('*').in('id', entryIds) : { data: [] };
        const [views, artistRefs] = await Promise.all([buildEntryViews(entryRows ?? []), loadArtistRefsForSongs(songList.map((song) => song.id))]);
        const editionMap = await loadEditionsMap(views.map((entry) => entry.edition_id));
        if (cancelled) return;
        const entryMap = new Map(views.map((entry) => [entry.id, entry]));
        setRows(songList.map((song) => {
          const entry = song.entry_id != null ? entryMap.get(song.entry_id) : undefined;
          return {
            song,
            artists: artistRefs.get(song.id) ?? [],
            entry: entry ?? null,
            edition: entry ? editionMap.get(entry.edition_id) ?? null : null,
          };
        }));
        setError(null);
      } catch (loadError) {
        if (!cancelled) {
          setError(errorMessage(loadError));
          setRows([]);
        }
      } finally {
        if (!cancelled) setLoadedKey(`${term}|${includeCandidates}`);
      }
    })();
    return () => { cancelled = true; };
  }, [term, includeCandidates]);

  const busy = loadedKey !== `${query.trim()}|${includeCandidates}`;
  return (
    <div className="space-y-4">
      <SearchBox value={query} onChange={setQuery} placeholder="Szukaj po tytule..." busy={busy}>
        <label className="flex items-center gap-2 text-xs text-slate-300">
          <input type="checkbox" checked={includeCandidates} onChange={(event) => setIncludeCandidates(event.target.checked)} />
          Także kandydatki preselekcji i zapasowe
        </label>
      </SearchBox>
      {error && <Notice tone="danger">{error}</Notice>}
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="border-b border-white/10 text-xs uppercase text-slate-400">
            <tr><th className="px-2 py-2">Utwór</th><th className="px-2 py-2">Kraj</th><th className="px-2 py-2">Edycja</th><th className="px-2 py-2">Rola</th><th className="px-2 py-2" /></tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {rows?.map((row) => (
              <tr key={row.song.id}>
                <td className="px-2 py-2">
                  <SongLink songId={row.song.id} className="font-semibold text-white">{row.song.title}</SongLink>
                  <div className="text-xs text-slate-400"><ArtistLinks artists={row.artists} /></div>
                </td>
                <td className="px-2 py-2 text-slate-200">
                  {row.entry ? <ParticipantBadge userId={row.entry.user_id} country={row.entry.country} countryId={row.entry.country_id} displayName={row.entry.displayName} /> : '?'}
                </td>
                <td className="px-2 py-2 text-slate-300">{row.edition ? <EditionLink editionId={row.edition.id}>{editionName(row.edition.edition_number)}</EditionLink> : '—'}</td>
                <td className="px-2 py-2 text-xs text-slate-400">{row.song.is_approved_for_edition ? 'W konkursie' : SONG_ROLE_LABELS[row.song.song_role]}</td>
                <td className="px-2 py-2 text-right">
                  {row.song.youtube_url && <a href={youtubeAtTimestamp(row.song.youtube_url, row.song.recap_timestamp_sec)} target="_blank" rel="noreferrer" className="inline-flex text-cyan-300" aria-label="YouTube"><ExternalLink className="h-4 w-4" /></a>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows && !rows.length && <p className="mt-3 text-sm text-slate-400">Brak wyników.</p>}
        {!rows && <p className="mt-3 text-sm text-slate-500">Wczytywanie...</p>}
      </Card>
    </div>
  );
}

type ParticipantRow = {
  country: countries;
  user: { id: string; display_name: string } | null;
  starts: number;
  editions: number[];
};

function ParticipantsBrowser() {
  const [query, setQuery] = useState('');
  const term = useDebouncedValue(query.trim().toLocaleLowerCase('pl'));
  const [rows, setRows] = useState<ParticipantRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [entryRows, { data: profileRows }, { data: editionRows }] = await Promise.all([
        fetchAllRows<{ country_id: number; edition_id: number; status: string }>((from, to) =>
          supabase.from('entries').select('country_id,edition_id,status').eq('status', 'accepted').order('id').range(from, to)),
        supabase.from('profiles').select('id,display_name,country_id').not('country_id', 'is', null),
        supabase.from('editions').select('id,edition_number'),
      ]);
      const numberById = new Map((editionRows ?? []).map((edition) => [edition.id, edition.edition_number]));
      const userByCountry = new Map((profileRows ?? []).map((profile) => [profile.country_id!, { id: profile.id, display_name: profile.display_name }]));
      const editionsByCountry = new Map<number, Set<number>>();
      for (const entry of entryRows) {
        const set = editionsByCountry.get(entry.country_id) ?? new Set<number>();
        const number = numberById.get(entry.edition_id);
        if (number != null) set.add(number);
        editionsByCountry.set(entry.country_id, set);
      }
      const countryIds = Array.from(new Set([...editionsByCountry.keys(), ...userByCountry.keys()]));
      const countryMap = await loadCountries(countryIds);
      setRows(countryIds
        .map((id) => countryMap.get(id))
        .filter((country): country is countries => !!country)
        .map((country) => {
          const numbers = Array.from(editionsByCountry.get(country.id) ?? []).sort((a, b) => a - b);
          return { country, user: userByCountry.get(country.id) ?? null, starts: numbers.length, editions: numbers };
        })
        .sort((a, b) => a.country.name.localeCompare(b.country.name, 'pl')));
    } catch (loadError) {
      setError(errorMessage(loadError));
      setRows([]);
    }
  }, []);

  useLoad(load);

  const visible = useMemo(() => (rows ?? []).filter((row) => !term
    || row.country.name.toLocaleLowerCase('pl').includes(term)
    || row.country.code.toLocaleLowerCase('pl').includes(term)
    || (row.user?.display_name.toLocaleLowerCase('pl').includes(term) ?? false)), [rows, term]);

  return (
    <div className="space-y-4">
      <SearchBox value={query} onChange={setQuery} placeholder="Szukaj kraju lub nicku..." busy={query.trim().toLocaleLowerCase('pl') !== term} />
      {error && <Notice tone="danger">{error}</Notice>}
      <Card className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {visible.map((row) => (
          <Link key={row.country.id} to={row.user ? `/users/${row.user.id}` : `/countries/${row.country.id}`}
            className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-3 transition hover:border-cyan-400/40 hover:bg-white/[0.07]">
            <Flag country={row.country} className="h-7 w-10 shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="truncate font-bold text-white">{row.country.name}</div>
              <div className="truncate text-xs text-slate-400">{row.user?.display_name ?? 'bez konta'}</div>
            </div>
            <div className="shrink-0 text-right">
              <div className="text-sm font-extrabold text-white">{row.starts}</div>
              <div className="text-[10px] uppercase text-slate-500">{row.starts === 1 ? 'start' : row.starts >= 2 && row.starts <= 4 ? 'starty' : 'startów'}</div>
            </div>
          </Link>
        ))}
        {rows && !visible.length && <p className="p-3 text-sm text-slate-400">Brak wyników.</p>}
        {!rows && <p className="p-3 text-sm text-slate-500">Wczytywanie...</p>}
      </Card>
    </div>
  );
}
