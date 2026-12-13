import { useEffect, useState } from 'react';
import { Database, Search } from 'lucide-react';
import { supabase } from '../lib/supabase';
import type { artist_aliases, artists, entries, entry_songs, song_artists } from '../types/database';

type ArtistRow = artists & { aliases: artist_aliases[]; appearances: number };

export function DatabasePage() {
  const [query, setQuery] = useState('');
  const [artists, setArtists] = useState<ArtistRow[]>([]);
  const [selected, setSelected] = useState<ArtistRow | null>(null);
  const [history, setHistory] = useState<Array<{ entry: entries; song: entry_songs }>>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void loadArtists();
  }, []);

  async function loadArtists(search = '') {
    setError(null);
    let artistQuery = supabase.from('artists').select('*').order('canonical_name').limit(100);
    if (search.trim()) artistQuery = artistQuery.ilike('canonical_name', `%${search.trim()}%`);
    const { data: artistData, error: artistError } = await artistQuery;
    if (artistError) {
      setError(artistError.message);
      return;
    }
    const list = (artistData ?? []) as unknown as artists[];
    if (!list.length) {
      setArtists([]);
      return;
    }
    const ids = list.map((item) => item.id);
    const [{ data: aliasData }, { data: linkData }] = await Promise.all([
      supabase.from('artist_aliases').select('*').in('artist_id', ids),
      supabase.from('song_artists').select('song_id, artist_id').in('artist_id', ids),
    ]);
    const aliases = (aliasData ?? []) as unknown as artist_aliases[];
    const links = (linkData ?? []) as unknown as song_artists[];
    const songIds = Array.from(new Set(links.map((link) => link.song_id)));
    let appearances = 0;
    if (songIds.length) {
      const { count } = await supabase
        .from('entry_songs')
        .select('entry_id', { count: 'exact', head: true })
        .in('id', songIds);
      appearances = count ?? 0;
    }
    setArtists(list.map((artist) => ({
      ...artist,
      aliases: aliases.filter((alias) => alias.artist_id === artist.id),
      appearances: links.filter((link) => link.artist_id === artist.id).length ? appearances : 0,
    })));
  }

  async function openArtist(artist: ArtistRow) {
    setSelected(artist);
    setHistory([]);
    const { data: linkData } = await supabase
      .from('song_artists')
      .select('song_id')
      .eq('artist_id', artist.id);
    const songIds = Array.from(new Set(((linkData ?? []) as Array<{ song_id: string }>).map((link) => link.song_id)));
    if (!songIds.length) return;
    const { data: songData } = await supabase.from('entry_songs').select('*').in('id', songIds);
    const songs = (songData ?? []) as unknown as entry_songs[];
    if (!songs.length) return;
    const entryIds = Array.from(new Set(songs.map((song) => song.entry_id)));
    const { data: entryData } = await supabase.from('entries').select('*').in('id', entryIds);
    const entriesData = (entryData ?? []) as unknown as entries[];
    setHistory(songs.map((song) => ({
      song,
      entry: entriesData.find((entry) => entry.id === song.entry_id)!,
    })).filter((item) => item.entry));
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-extrabold text-white"><Database className="h-6 w-6 text-violet-400" /> Baza artystów i piosenek</h1>
        <p className="mt-1 text-sm text-slate-400">Wyszukiwanie po nazwie głównej i pseudonimach, historia występów i limit 3 startów.</p>
      </div>

      <div className="adsc-card rounded-2xl p-5">
        <form onSubmit={(event) => { event.preventDefault(); void loadArtists(query); }} className="flex gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Szukaj artysty lub pseudonimu..."
              className="w-full rounded-xl border border-white/10 bg-slate-950/70 py-2.5 pl-10 pr-3 text-sm text-white" />
          </div>
          <button type="submit" className="rounded-xl border border-cyan-400/30 bg-cyan-500/15 px-4 text-sm font-bold text-cyan-100">Szukaj</button>
        </form>
        {error && <p className="mt-3 text-sm text-rose-300">{error}</p>}
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
        <section className="adsc-card rounded-2xl p-4">
          <div className="space-y-2">
            {artists.map((artist) => (
              <button key={artist.id} type="button" onClick={() => void openArtist(artist)}
                className={`w-full rounded-xl border p-3 text-left transition ${selected?.id === artist.id ? 'border-cyan-400/40 bg-cyan-500/10' : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.07]'}`}>
                <div className="flex items-center justify-between gap-3">
                  <span className="font-bold text-white">{artist.canonical_name}</span>
                  <span className={`rounded-full px-2 py-1 text-[10px] font-bold ${artist.appearances >= 3 ? 'bg-rose-500/20 text-rose-200' : 'bg-emerald-500/15 text-emerald-200'}`}>
                    {artist.appearances}/3 startów
                  </span>
                </div>
                {artist.aliases.length > 0 && <div className="mt-1 text-xs text-slate-400">AKA: {artist.aliases.map((alias) => alias.alias_name).join(', ')}</div>}
              </button>
            ))}
            {!artists.length && <p className="p-3 text-sm text-slate-400">Brak wyników.</p>}
          </div>
        </section>

        <section className="adsc-card rounded-2xl p-5">
          {selected ? (
            <>
              <h2 className="text-xl font-bold text-white">{selected.canonical_name}</h2>
              <p className="mt-1 text-sm text-slate-400">Starty w głównych edycjach: {selected.appearances}/3</p>
              <div className="mt-4 space-y-2">
                {history.map(({ entry, song }) => (
                  <div key={song.id} className="flex items-center justify-between rounded-xl border border-white/10 bg-white/5 px-3 py-2.5">
                    <div><div className="text-sm font-semibold text-white">{song.title}</div><div className="text-xs text-slate-400">Edycja ID: {entry.edition_id}</div></div>
                    {entry.is_dsq && <span className="rounded-full bg-rose-500/20 px-2 py-1 text-[10px] font-bold text-rose-200">DSQ</span>}
                  </div>
                ))}
                {!history.length && <p className="text-sm text-slate-400">Brak zapisanej historii piosenek.</p>}
              </div>
            </>
          ) : <p className="text-sm text-slate-400">Wybierz artystę, aby zobaczyć historię.</p>}
        </section>
      </div>
    </div>
  );
}
