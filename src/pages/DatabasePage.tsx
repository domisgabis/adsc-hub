import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import { Database, ExternalLink, Search } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLoad } from '../hooks/useLoad';
import { buildEntryViews, loadArtistRefsForSongs, loadEditionsMap, type ArtistRef, type EntryView } from '../lib/data';
import { loadArtistAppearances, mainStartsByArtist, MAX_MAIN_STARTS, searchArtists } from '../lib/artists';
import { editionName, errorMessage, SONG_ROLE_LABELS, youtubeAtTimestamp } from '../lib/format';
import { buttonClass, inputClass } from '../lib/styles';
import { Card, Notice, Tabs } from '../components/ui';
import { ArtistLinks, EditionLink, ParticipantBadge, SongLink } from '../components/links';
import type { artist_aliases, artists, editions, entry_songs } from '../types/database';

type ArtistRow = artists & { aliases: artist_aliases[]; starts: number; matchedAlias: string | null };

export function DatabasePage() {
  const [tab, setTab] = useState<'artists' | 'songs'>('artists');
  return (
    <div className="space-y-5">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-extrabold text-white"><Database className="h-6 w-6 text-violet-400" /> Piosenki i artyści</h1>
        <p className="mt-1 text-sm text-slate-400">Wyszukiwanie po nazwie i pseudonimach, historia występów oraz limit {MAX_MAIN_STARTS} startów w głównych edycjach.</p>
      </div>
      <Tabs tabs={[{ id: 'artists', label: 'Artyści' }, { id: 'songs', label: 'Piosenki' }]} active={tab} onChange={setTab} />
      {tab === 'artists' ? <ArtistsBrowser /> : <SongsBrowser />}
    </div>
  );
}

function ArtistsBrowser() {
  const [query, setQuery] = useState('');
  const [rows, setRows] = useState<ArtistRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (term: string) => {
    setError(null);
    try {
      const list = term.trim()
        ? await searchArtists(term, 60)
        : ((await supabase.from('artists').select('*').order('canonical_name').limit(100)).data ?? []).map((artist) => ({ ...artist, matchedAlias: null }));
      const ids = list.map((artist) => artist.id);
      const [{ data: aliasRows }, appearances] = await Promise.all([
        ids.length ? supabase.from('artist_aliases').select('*').in('artist_id', ids) : Promise.resolve({ data: [] as artist_aliases[] }),
        loadArtistAppearances(ids),
      ]);
      const starts = mainStartsByArtist(appearances);
      setRows(list.map((artist) => ({
        ...artist,
        aliases: (aliasRows ?? []).filter((alias) => alias.artist_id === artist.id),
        starts: starts.get(artist.id)?.size ?? 0,
      })));
    } catch (loadError) {
      setError(errorMessage(loadError));
    }
  }, []);

  useLoad(useCallback(() => load(''), [load]));

  return (
    <div className="space-y-4">
      <Card>
        <form onSubmit={(event) => { event.preventDefault(); void load(query); }} className="flex gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Szukaj artysty lub pseudonimu..." className={`w-full pl-10 ${inputClass}`} />
          </div>
          <button type="submit" className={buttonClass.secondary}>Szukaj</button>
        </form>
        {error && <Notice tone="danger" className="mt-3">{error}</Notice>}
      </Card>
      <Card className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {rows.map((artist) => (
          <Link key={artist.id} to={`/artists/${artist.id}`}
            className="rounded-xl border border-white/10 bg-white/[0.03] p-3 transition hover:border-cyan-400/40 hover:bg-white/[0.07]">
            <div className="flex items-center justify-between gap-3">
              <span className="truncate font-bold text-white">{artist.canonical_name}</span>
              <span className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-bold ${artist.starts >= MAX_MAIN_STARTS ? 'bg-rose-500/20 text-rose-200' : 'bg-emerald-500/15 text-emerald-200'}`}>
                {artist.starts}/{MAX_MAIN_STARTS} startów
              </span>
            </div>
            {artist.aliases.length > 0 && <div className="mt-1 truncate text-xs text-slate-400">AKA: {artist.aliases.map((alias) => alias.alias_name).join(', ')}</div>}
            {artist.matchedAlias && <div className="mt-1 text-[11px] text-cyan-300">Znaleziono po pseudonimie „{artist.matchedAlias}”</div>}
          </Link>
        ))}
        {!rows.length && <p className="p-3 text-sm text-slate-400">Brak wyników.</p>}
      </Card>
    </div>
  );
}

type SongRow = { song: entry_songs; artists: ArtistRef[]; entry: EntryView | null; edition: editions | null };

function SongsBrowser() {
  const [query, setQuery] = useState('');
  const [includeCandidates, setIncludeCandidates] = useState(false);
  const [rows, setRows] = useState<SongRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (term: string, candidates: boolean) => {
    setError(null);
    try {
      let songQuery = supabase.from('entry_songs').select('*').order('title').limit(150);
      if (!candidates) songQuery = songQuery.eq('is_approved_for_edition', true);
      if (term.trim()) songQuery = songQuery.ilike('title', `%${term.trim()}%`);
      const { data: songs, error: songsError } = await songQuery;
      if (songsError) throw songsError;
      const songList = songs ?? [];
      const entryIds = Array.from(new Set(songList.map((song) => song.entry_id)));
      const { data: entryRows } = entryIds.length ? await supabase.from('entries').select('*').in('id', entryIds) : { data: [] };
      const [views, artistRefs] = await Promise.all([buildEntryViews(entryRows ?? []), loadArtistRefsForSongs(songList.map((song) => song.id))]);
      const editionMap = await loadEditionsMap(views.map((entry) => entry.edition_id));
      const entryMap = new Map(views.map((entry) => [entry.id, entry]));
      setRows(songList.map((song) => {
        const entry = entryMap.get(song.entry_id);
        return {
          song,
          artists: artistRefs.get(song.id) ?? [],
          entry: entry ?? null,
          edition: entry ? editionMap.get(entry.edition_id) ?? null : null,
        };
      }));
    } catch (loadError) {
      setError(errorMessage(loadError));
      setRows([]);
    }
  }, []);

  useLoad(useCallback(() => load('', false), [load]));

  return (
    <div className="space-y-4">
      <Card>
        <form onSubmit={(event) => { event.preventDefault(); void load(query, includeCandidates); }} className="flex flex-wrap gap-2">
          <div className="relative min-w-60 flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Szukaj po tytule..." className={`w-full pl-10 ${inputClass}`} />
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-300">
            <input type="checkbox" checked={includeCandidates} onChange={(event) => { setIncludeCandidates(event.target.checked); void load(query, event.target.checked); }} />
            Także kandydatki preselekcji i zapasowe
          </label>
          <button type="submit" className={buttonClass.secondary}>Szukaj</button>
        </form>
        {error && <Notice tone="danger" className="mt-3">{error}</Notice>}
      </Card>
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
