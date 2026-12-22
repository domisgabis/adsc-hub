import { useCallback, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Clock, ExternalLink, ImageOff, Link2Off, Merge, Mic2, Music, Plus, Search, Trash2, UserX, Users, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLoad } from '../hooks/useLoad';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { editionName, errorMessage, secondsToTimestamp, timestampToSeconds, youtubeId } from '../lib/format';
import { fetchAllRows, loadCountries } from '../lib/data';
import { buttonClass, inputClass, selectClass } from '../lib/styles';
import { Card, Flag, FeedbackNotice, Loading, SearchField, Tabs, type Feedback } from '../components/ui';
import { ArtistAvatar } from '../components/ArtistAvatar';
import { ArtistPicker } from '../components/ArtistPicker';
import type { ArtistOption } from '../lib/artists';
import type { artist_aliases, artists, countries, entry_songs } from '../types/database';

type Tab = 'artists' | 'songs' | 'missing';

interface ArtistRow extends artists {
  aliases: artist_aliases[];
  songIds: number[];
  country: countries | null;
}

interface SongRow extends entry_songs {
  artistIds: number[];
  editionId: number | null;
  country: countries | null;
  /** Kandydat preselekcji bez własnego entry. */
  candidate: boolean;
}

interface DbData {
  artists: ArtistRow[];
  songs: SongRow[];
  artistById: Map<number, ArtistRow>;
  countryList: countries[];
}

type MissingId = 'artist-country' | 'artist-image' | 'artist-orphan' | 'song-spotify' | 'song-artists' | 'song-youtube' | 'song-recap';

interface MissingCategory {
  id: MissingId;
  kind: 'artist' | 'song';
  label: string;
  hint: string;
  icon: typeof AlertTriangle;
}

const MISSING: MissingCategory[] = [
  { id: 'artist-country', kind: 'artist', label: 'Artyści bez narodowości', hint: 'Brak flagi przy nazwie artysty.', icon: Users },
  { id: 'artist-image', kind: 'artist', label: 'Artyści bez zdjęcia', hint: 'Na stronie artysty widać ikonę mikrofonu.', icon: ImageOff },
  { id: 'artist-orphan', kind: 'artist', label: 'Artyści bez piosenek', hint: 'Prawdopodobnie zbędni — można ich usunąć.', icon: UserX },
  { id: 'song-spotify', kind: 'song', label: 'Piosenki bez linku Spotify', hint: 'Przycisk Spotify prowadzi tylko do wyszukiwarki.', icon: Link2Off },
  { id: 'song-artists', kind: 'song', label: 'Piosenki bez artystów', hint: 'Piosenka nie ma przypisanego żadnego artysty.', icon: Mic2 },
  { id: 'song-youtube', kind: 'song', label: 'Niepoprawny link YouTube', hint: 'Nie da się wyświetlić teledysku.', icon: AlertTriangle },
  { id: 'song-recap', kind: 'song', label: 'Piosenki bez timestampu', hint: 'Brak momentu recapu — YouTube i sorter grają od początku.', icon: Clock },
];

function isMissing(id: MissingId, row: ArtistRow | SongRow): boolean {
  switch (id) {
    case 'artist-country': return (row as ArtistRow).country_id === null;
    case 'artist-image': return !(row as ArtistRow).image_url;
    case 'artist-orphan': return (row as ArtistRow).songIds.length === 0;
    case 'song-spotify': return !(row as SongRow).spotify_url;
    case 'song-artists': return (row as SongRow).artistIds.length === 0;
    case 'song-youtube': return !youtubeId((row as SongRow).youtube_url);
    case 'song-recap': return (row as SongRow).recap_timestamp_sec == null;
  }
}

/** Porównywanie bez wielkości liter i znaków diakrytycznych (ł → l, ä → a). */
function normalize(value: string): string {
  return value.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/ł/g, 'l');
}

async function loadDatabase(): Promise<DbData> {
  const [artistRows, aliasRows, links, songRows, entryRows, candidateRows, submissionRows, countryMap] = await Promise.all([
    fetchAllRows<artists>((from, to) => supabase.from('artists').select('*').order('id').range(from, to)),
    fetchAllRows<artist_aliases>((from, to) => supabase.from('artist_aliases').select('*').order('id').range(from, to)),
    fetchAllRows<{ song_id: number; artist_id: number; artist_order: number }>((from, to) => supabase.from('song_artists').select('song_id,artist_id,artist_order').order('song_id').order('artist_order').range(from, to)),
    fetchAllRows<entry_songs>((from, to) => supabase.from('entry_songs').select('*').order('id').range(from, to)),
    fetchAllRows<{ id: number; edition_id: number; country_id: number }>((from, to) => supabase.from('entries').select('id,edition_id,country_id').order('id').range(from, to)),
    // Kandydaci preselekcji nie mają entry — kontekst (edycja, kraj) bierzemy ze zgłoszenia.
    fetchAllRows<{ song_id: number | null; submission_id: number }>((from, to) => supabase.from('submission_songs').select('song_id,submission_id').not('song_id', 'is', null).order('id').range(from, to)),
    fetchAllRows<{ id: number; edition_id: number; country_id: number }>((from, to) => supabase.from('submissions').select('id,edition_id,country_id').order('id').range(from, to)),
    loadCountries(),
  ]);

  const entryById = new Map(entryRows.map((entry) => [entry.id, entry]));
  const contextBySong = new Map<number, { edition_id: number; country_id: number }>();
  const submissionById = new Map(submissionRows.map((submission) => [submission.id, submission]));
  for (const row of candidateRows) {
    const submission = submissionById.get(row.submission_id);
    if (row.song_id !== null && submission) contextBySong.set(row.song_id, submission);
  }

  const artistIdsBySong = new Map<number, number[]>();
  const songIdsByArtist = new Map<number, number[]>();
  for (const link of links) {
    artistIdsBySong.set(link.song_id, [...(artistIdsBySong.get(link.song_id) ?? []), link.artist_id]);
    songIdsByArtist.set(link.artist_id, [...(songIdsByArtist.get(link.artist_id) ?? []), link.song_id]);
  }
  const aliasesByArtist = new Map<number, artist_aliases[]>();
  for (const alias of aliasRows) aliasesByArtist.set(alias.artist_id, [...(aliasesByArtist.get(alias.artist_id) ?? []), alias]);

  const artistList: ArtistRow[] = artistRows
    .map((artist) => ({
      ...artist,
      aliases: aliasesByArtist.get(artist.id) ?? [],
      songIds: songIdsByArtist.get(artist.id) ?? [],
      country: artist.country_id !== null ? countryMap.get(artist.country_id) ?? null : null,
    }))
    .sort((a, b) => a.canonical_name.localeCompare(b.canonical_name, 'pl'));

  const songList: SongRow[] = songRows
    .map((song) => {
      const entry = song.entry_id !== null ? entryById.get(song.entry_id) : undefined;
      const context = entry ?? contextBySong.get(song.id);
      return {
        ...song,
        artistIds: artistIdsBySong.get(song.id) ?? [],
        editionId: context?.edition_id ?? null,
        country: context ? countryMap.get(context.country_id) ?? null : null,
        candidate: !entry,
      };
    })
    .sort((a, b) => (b.editionId ?? 0) - (a.editionId ?? 0) || a.title.localeCompare(b.title, 'pl'));

  return {
    artists: artistList,
    songs: songList,
    artistById: new Map(artistList.map((artist) => [artist.id, artist])),
    countryList: Array.from(countryMap.values()).sort((a, b) => a.name.localeCompare(b.name, 'pl')),
  };
}

/**
 * „Edytuj bazę” — moderator, technik, zastępca i admin: artyści, piosenki
 * i automatyczna lista rekordów z brakującymi danymi.
 */
export function DatabaseEditorPage() {
  const [params, setParams] = useSearchParams();
  const tab = (['artists', 'songs', 'missing'].includes(params.get('tab') ?? '') ? params.get('tab') : 'artists') as Tab;
  const selectedArtistId = Number(params.get('artist')) || null;
  const selectedSongId = Number(params.get('song')) || null;
  const missingId = (MISSING.some((item) => item.id === params.get('missing')) ? params.get('missing') : 'artist-country') as MissingId;

  const [data, setData] = useState<DbData | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);

  const reload = useCallback(async () => {
    try {
      setData(await loadDatabase());
    } catch (error) {
      setFeedback({ tone: 'danger', text: errorMessage(error) });
    }
  }, []);
  useLoad(reload);

  const update = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value === null) next.delete(key);
      else next.set(key, value);
    }
    setParams(next, { replace: true });
  };
  const selectArtist = (id: number | null) => update({ artist: id ? String(id) : null, song: null });
  const selectSong = (id: number | null) => update({ song: id ? String(id) : null, artist: null });

  const missingCounts = useMemo(() => {
    const counts = new Map<MissingId, number>();
    if (!data) return counts;
    for (const category of MISSING) {
      const rows: Array<ArtistRow | SongRow> = category.kind === 'artist' ? data.artists : data.songs;
      counts.set(category.id, rows.filter((row) => isMissing(category.id, row)).length);
    }
    return counts;
  }, [data]);
  const missingTotal = Array.from(missingCounts.values()).reduce((sum, count) => sum + count, 0);

  if (!data) {
    return (
      <div className="space-y-5">
        <h1 className="text-2xl font-extrabold text-white">Edytuj bazę</h1>
        <FeedbackNotice feedback={feedback} />
        {!feedback && <Loading />}
      </div>
    );
  }

  const selectedArtist = selectedArtistId ? data.artistById.get(selectedArtistId) ?? null : null;
  const selectedSong = selectedSongId ? data.songs.find((song) => song.id === selectedSongId) ?? null : null;

  const editor = selectedArtist
    ? <ArtistEditor key={`a${selectedArtist.id}`} artist={selectedArtist} data={data} notify={setFeedback}
        onChanged={async (removedOrMergedInto) => {
          if (removedOrMergedInto !== undefined) selectArtist(removedOrMergedInto);
          await reload();
        }}
        onOpenSong={(id) => update({ tab: tab === 'missing' ? 'songs' : tab, song: String(id), artist: null })} />
    : selectedSong
      ? <SongEditor key={`s${selectedSong.id}`} song={selectedSong} data={data} notify={setFeedback} onChanged={reload}
          onOpenArtist={(id) => update({ tab: tab === 'missing' ? 'artists' : tab, artist: String(id), song: null })} />
      : <EmptyEditor tab={tab} />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-white">Edytuj bazę</h1>
          <p className="text-sm text-slate-400">{data.artists.length} artystów · {data.songs.length} piosenek</p>
        </div>
      </div>
      <Tabs<Tab>
        tabs={[
          { id: 'artists', label: `Artyści (${data.artists.length})` },
          { id: 'songs', label: `Piosenki (${data.songs.length})` },
          { id: 'missing', label: `Braki danych (${missingTotal})`, accent: true },
        ]}
        active={tab}
        onChange={(id) => update({ tab: id, artist: null, song: null })}
      />
      <FeedbackNotice feedback={feedback} />
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <Card className="space-y-3">
          {tab === 'artists' && <ArtistList data={data} selectedId={selectedArtistId} onSelect={selectArtist} notify={setFeedback} onAdded={async (id) => { await reload(); selectArtist(id); }} />}
          {tab === 'songs' && <SongList data={data} selectedId={selectedSongId} onSelect={selectSong} />}
          {tab === 'missing' && (
            <MissingPanel data={data} counts={missingCounts} active={missingId}
              onCategory={(id) => update({ missing: id, artist: null, song: null })}
              selectedArtistId={selectedArtistId} selectedSongId={selectedSongId}
              onSelectArtist={selectArtist} onSelectSong={selectSong} />
          )}
        </Card>
        <Card className="lg:sticky lg:top-20">{editor}</Card>
      </div>
    </div>
  );
}

function EmptyEditor({ tab }: { tab: Tab }) {
  const text = tab === 'songs'
    ? 'Wybierz piosenkę z listy, aby edytować tytuł, linki i artystów.'
    : tab === 'missing'
      ? 'Wybierz kategorię braków, a potem rekord do uzupełnienia. Po zapisaniu zniknie z listy.'
      : 'Wybierz artystę z listy, aby edytować nazwę, narodowość, zdjęcie i pseudonimy lub scalić duplikat.';
  return <p className="text-sm text-slate-400">{text}</p>;
}

function SearchInput({ value, onChange, placeholder, pending }: { value: string; onChange: (value: string) => void; placeholder: string; pending: boolean }) {
  return <SearchField value={value} onChange={onChange} placeholder={placeholder} busy={pending} />;
}

const LIST_LIMIT = 150;

function ShowMore({ total, shown, onMore }: { total: number; shown: number; onMore: () => void }) {
  if (total <= shown) return null;
  return (
    <button type="button" onClick={onMore} className={`w-full ${buttonClass.ghost}`}>
      Pokaż więcej ({total - shown} pozostało)
    </button>
  );
}

function ArtistItem({ artist, active, onSelect }: { artist: ArtistRow; active: boolean; onSelect: () => void }) {
  return (
    <button type="button" onClick={onSelect}
      className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2 text-left transition ${active ? 'border-cyan-400/40 bg-cyan-500/10' : 'border-white/10 bg-white/5 hover:bg-white/10'}`}>
      <ArtistAvatar url={artist.image_url} name={artist.canonical_name} className="h-9 w-9" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          {artist.country && <Flag country={artist.country} className="h-3 w-4.5" />}
          <span className="truncate font-bold text-white">{artist.canonical_name}</span>
        </div>
        {artist.aliases.length > 0 && <div className="truncate text-xs text-slate-400">AKA: {artist.aliases.map((alias) => alias.alias_name).join(', ')}</div>}
      </div>
      <span className="shrink-0 text-[11px] text-slate-500">{artist.songIds.length} {artist.songIds.length === 1 ? 'piosenka' : 'piosenek'}</span>
    </button>
  );
}

function songArtistNames(song: SongRow, data: DbData): string {
  return song.artistIds.map((id) => data.artistById.get(id)?.canonical_name ?? '?').join(', ');
}

function SongItem({ song, data, active, onSelect }: { song: SongRow; data: DbData; active: boolean; onSelect: () => void }) {
  return (
    <button type="button" onClick={onSelect}
      className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2 text-left transition ${active ? 'border-cyan-400/40 bg-cyan-500/10' : 'border-white/10 bg-white/5 hover:bg-white/10'}`}>
      <Flag country={song.country} className="h-4 w-6" />
      <div className="min-w-0 flex-1">
        <div className="truncate font-bold text-white">{song.title}</div>
        <div className="truncate text-xs text-slate-400">{songArtistNames(song, data) || <span className="text-rose-300">brak artystów</span>}</div>
      </div>
      <div className="shrink-0 text-right text-[11px] text-slate-500">
        {song.editionId !== null && <div>{editionName(song.editionId)}</div>}
        {song.candidate && <div className="text-amber-300/80">preselekcje</div>}
      </div>
    </button>
  );
}

function ArtistList({ data, selectedId, onSelect, notify, onAdded }: {
  data: DbData;
  selectedId: number | null;
  onSelect: (id: number) => void;
  notify: (feedback: Feedback) => void;
  onAdded: (id: number) => Promise<void>;
}) {
  const [query, setQuery] = useState('');
  const [countryFilter, setCountryFilter] = useState('');
  const [limit, setLimit] = useState(LIST_LIMIT);
  const [newName, setNewName] = useState('');
  const debounced = useDebouncedValue(query, 300);

  const visible = useMemo(() => {
    const term = normalize(debounced.trim());
    return data.artists.filter((artist) => {
      if (countryFilter === 'none' ? artist.country_id !== null : countryFilter && artist.country_id !== Number(countryFilter)) return false;
      return !term || normalize(artist.canonical_name).includes(term) || artist.aliases.some((alias) => normalize(alias.alias_name).includes(term));
    });
  }, [data.artists, debounced, countryFilter]);

  const usedCountries = useMemo(() => {
    const ids = new Set(data.artists.map((artist) => artist.country_id));
    return data.countryList.filter((country) => ids.has(country.id));
  }, [data]);

  async function addArtist(event: React.FormEvent) {
    event.preventDefault();
    const name = newName.trim();
    if (!name) return;
    const existing = data.artists.find((artist) => normalize(artist.canonical_name) === normalize(name));
    if (existing) {
      notify({ tone: 'warning', text: `Artysta „${existing.canonical_name}” już istnieje.` });
      return onSelect(existing.id);
    }
    const { data: created, error } = await supabase.from('artists').insert({ canonical_name: name }).select('id').single();
    if (error || !created) return notify({ tone: 'danger', text: error?.message ?? 'Nie udało się dodać artysty.' });
    setNewName('');
    notify({ tone: 'success', text: `Dodano: ${name}.` });
    await onAdded(created.id);
  }

  return (
    <>
      <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
        <SearchInput value={query} onChange={(value) => { setQuery(value); setLimit(LIST_LIMIT); }} placeholder="Szukaj po nazwie lub pseudonimie" pending={query !== debounced} />
        <select value={countryFilter} onChange={(event) => { setCountryFilter(event.target.value); setLimit(LIST_LIMIT); }} className={selectClass} aria-label="Narodowość">
          <option value="">Każda narodowość</option>
          <option value="none">— nieznana —</option>
          {usedCountries.map((country) => <option key={country.id} value={country.id}>{country.name}</option>)}
        </select>
      </div>
      <p className="text-xs text-slate-500">Wyniki: {visible.length}</p>
      <div className="max-h-[62vh] space-y-1.5 overflow-y-auto pr-1">
        {visible.slice(0, limit).map((artist) => <ArtistItem key={artist.id} artist={artist} active={artist.id === selectedId} onSelect={() => onSelect(artist.id)} />)}
        {!visible.length && <p className="py-6 text-center text-sm text-slate-500">Brak artystów pasujących do wyszukiwania.</p>}
        <ShowMore total={visible.length} shown={limit} onMore={() => setLimit((value) => value + LIST_LIMIT)} />
      </div>
      <form onSubmit={addArtist} className="flex gap-2 border-t border-white/10 pt-3">
        <input value={newName} onChange={(event) => setNewName(event.target.value)} placeholder="Nazwa nowego artysty" className={`flex-1 ${inputClass}`} aria-label="Nazwa nowego artysty" />
        <button type="submit" disabled={!newName.trim()} className={buttonClass.accent}><Plus className="h-4 w-4" /> Dodaj</button>
      </form>
    </>
  );
}

function SongList({ data, selectedId, onSelect }: { data: DbData; selectedId: number | null; onSelect: (id: number) => void }) {
  const [query, setQuery] = useState('');
  const [editionFilter, setEditionFilter] = useState('');
  const [limit, setLimit] = useState(LIST_LIMIT);
  const debounced = useDebouncedValue(query, 300);

  const editions = useMemo(() => Array.from(new Set(data.songs.map((song) => song.editionId).filter((id): id is number => id !== null))).sort((a, b) => b - a), [data.songs]);

  const visible = useMemo(() => {
    const term = normalize(debounced.trim());
    return data.songs.filter((song) => {
      if (editionFilter && song.editionId !== Number(editionFilter)) return false;
      if (!term) return true;
      return normalize(song.title).includes(term)
        || normalize(songArtistNames(song, data)).includes(term)
        || (song.country ? normalize(song.country.name).includes(term) : false);
    });
  }, [data, debounced, editionFilter]);

  return (
    <>
      <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
        <SearchInput value={query} onChange={(value) => { setQuery(value); setLimit(LIST_LIMIT); }} placeholder="Szukaj po tytule, artyście lub kraju" pending={query !== debounced} />
        <select value={editionFilter} onChange={(event) => { setEditionFilter(event.target.value); setLimit(LIST_LIMIT); }} className={selectClass} aria-label="Edycja">
          <option value="">Wszystkie edycje</option>
          {editions.map((id) => <option key={id} value={id}>{editionName(id)}</option>)}
        </select>
      </div>
      <p className="text-xs text-slate-500">Wyniki: {visible.length}</p>
      <div className="max-h-[66vh] space-y-1.5 overflow-y-auto pr-1">
        {visible.slice(0, limit).map((song) => <SongItem key={song.id} song={song} data={data} active={song.id === selectedId} onSelect={() => onSelect(song.id)} />)}
        {!visible.length && <p className="py-6 text-center text-sm text-slate-500">Brak piosenek pasujących do wyszukiwania.</p>}
        <ShowMore total={visible.length} shown={limit} onMore={() => setLimit((value) => value + LIST_LIMIT)} />
      </div>
    </>
  );
}

function MissingPanel({ data, counts, active, onCategory, selectedArtistId, selectedSongId, onSelectArtist, onSelectSong }: {
  data: DbData;
  counts: Map<MissingId, number>;
  active: MissingId;
  onCategory: (id: MissingId) => void;
  selectedArtistId: number | null;
  selectedSongId: number | null;
  onSelectArtist: (id: number) => void;
  onSelectSong: (id: number) => void;
}) {
  const [limit, setLimit] = useState(LIST_LIMIT);
  const category = MISSING.find((item) => item.id === active) ?? MISSING[0];
  const artistRows = category.kind === 'artist' ? data.artists.filter((row) => isMissing(category.id, row)) : [];
  const songRows = category.kind === 'song' ? data.songs.filter((row) => isMissing(category.id, row)) : [];
  const total = category.kind === 'artist' ? artistRows.length : songRows.length;

  return (
    <>
      <div className="grid gap-1.5 sm:grid-cols-2">
        {MISSING.map((item) => {
          const count = counts.get(item.id) ?? 0;
          const Icon = item.icon;
          return (
            <button key={item.id} type="button" onClick={() => { onCategory(item.id); setLimit(LIST_LIMIT); }}
              className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition ${item.id === active ? 'border-fuchsia-400/45 bg-fuchsia-500/15' : 'border-white/10 bg-white/5 hover:bg-white/10'}`}>
              <Icon className={`h-4 w-4 shrink-0 ${count ? 'text-amber-300' : 'text-emerald-400'}`} />
              <span className="min-w-0 flex-1 truncate text-xs font-semibold text-slate-200">{item.label}</span>
              <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-bold ${count ? 'bg-amber-500/15 text-amber-200' : 'bg-emerald-500/15 text-emerald-200'}`}>{count}</span>
            </button>
          );
        })}
      </div>
      <div className="border-t border-white/10 pt-3">
        <h2 className="flex items-center gap-2 text-sm font-bold text-white">
          {category.kind === 'artist' ? <Users className="h-4 w-4 text-violet-300" /> : <Music className="h-4 w-4 text-violet-300" />}
          {category.label}
        </h2>
        <p className="text-xs text-slate-400">{category.hint}</p>
      </div>
      <div className="max-h-[52vh] space-y-1.5 overflow-y-auto pr-1">
        {artistRows.slice(0, limit).map((artist) => <ArtistItem key={artist.id} artist={artist} active={artist.id === selectedArtistId} onSelect={() => onSelectArtist(artist.id)} />)}
        {songRows.slice(0, limit).map((song) => <SongItem key={song.id} song={song} data={data} active={song.id === selectedSongId} onSelect={() => onSelectSong(song.id)} />)}
        {!total && (
          <p className="flex items-center justify-center gap-2 py-8 text-sm text-emerald-300"><CheckCircle2 className="h-4 w-4" /> Wszystko uzupełnione.</p>
        )}
        <ShowMore total={total} shown={limit} onMore={() => setLimit((value) => value + LIST_LIMIT)} />
      </div>
    </>
  );
}

function useRunner(notify: (feedback: Feedback) => void) {
  const [busy, setBusy] = useState(false);
  const run = async (action: () => Promise<void>, success: string, after: () => Promise<void> | void) => {
    setBusy(true);
    try {
      await action();
      notify({ tone: 'success', text: success });
      await after();
    } catch (error) {
      notify({ tone: 'danger', text: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <div className="space-y-1">
      <span className="text-sm font-bold text-white">{label}</span>
      {children}
      {hint && <p className="text-[11px] text-slate-500">{hint}</p>}
    </div>
  );
}

/** Wybór artysty docelowego przy scalaniu — wyszukiwarka zamiast listy 800 pozycji. */
function ArtistSearchSelect({ data, excludeId, value, onChange }: { data: DbData; excludeId: number; value: ArtistRow | null; onChange: (artist: ArtistRow | null) => void }) {
  const [term, setTerm] = useState('');
  const normalized = normalize(term.trim());
  const matches = normalized
    ? data.artists.filter((artist) => artist.id !== excludeId
      && (normalize(artist.canonical_name).includes(normalized) || artist.aliases.some((alias) => normalize(alias.alias_name).includes(normalized)))).slice(0, 8)
    : [];
  if (value) {
    return (
      <div className="flex flex-1 items-center gap-2 rounded-lg border border-fuchsia-400/30 bg-fuchsia-500/10 px-3 py-1.5 text-sm text-white">
        <ArtistAvatar url={value.image_url} name={value.canonical_name} className="h-6 w-6" />
        <span className="flex-1 truncate">{value.canonical_name}</span>
        <button type="button" onClick={() => onChange(null)} aria-label="Wyczyść wybór" className="text-slate-400 hover:text-white"><X className="h-4 w-4" /></button>
      </div>
    );
  }
  return (
    <div className="relative flex-1">
      <input value={term} onChange={(event) => setTerm(event.target.value)} placeholder="Szukaj artysty docelowego" className={`w-full ${inputClass}`} aria-label="Artysta docelowy" />
      {normalized && (
        <div className="absolute z-20 mt-1 max-h-60 w-full overflow-y-auto rounded-xl border border-white/10 bg-[#0d1328] p-1 shadow-2xl">
          {matches.map((artist) => (
            <button key={artist.id} type="button" onClick={() => { onChange(artist); setTerm(''); }}
              className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-slate-200 hover:bg-white/8">
              <ArtistAvatar url={artist.image_url} name={artist.canonical_name} className="h-6 w-6" />
              <span className="flex-1 truncate">{artist.canonical_name}</span>
              <span className="text-[11px] text-slate-500">{artist.songIds.length} piosenek</span>
            </button>
          ))}
          {!matches.length && <p className="px-3 py-2 text-sm text-slate-500">Brak wyników.</p>}
        </div>
      )}
    </div>
  );
}

function ArtistEditor({ artist, data, notify, onChanged, onOpenSong }: {
  artist: ArtistRow;
  data: DbData;
  notify: (feedback: Feedback) => void;
  /** Argument: null po usunięciu, id artysty docelowego po scaleniu. */
  onChanged: (selectAfter?: number | null) => Promise<void>;
  onOpenSong: (songId: number) => void;
}) {
  const { busy, run } = useRunner(notify);
  const [name, setName] = useState(artist.canonical_name);
  const [countryId, setCountryId] = useState(artist.country_id === null ? '' : String(artist.country_id));
  const [imageUrl, setImageUrl] = useState(artist.image_url ?? '');
  const [isEsc, setIsEsc] = useState(artist.is_esc_artist);
  const [alias, setAlias] = useState('');
  const [mergeTarget, setMergeTarget] = useState<ArtistRow | null>(null);

  const songs = artist.songIds
    .map((id) => data.songs.find((song) => song.id === id))
    .filter((song): song is SongRow => Boolean(song))
    .sort((a, b) => (a.editionId ?? 0) - (b.editionId ?? 0));

  const trimmedName = name.trim();
  const trimmedImage = imageUrl.trim() || null;
  const newCountry = countryId ? Number(countryId) : null;
  const dirty = trimmedName !== artist.canonical_name || newCountry !== artist.country_id || trimmedImage !== artist.image_url || isEsc !== artist.is_esc_artist;

  const save = () => run(async () => {
    if (!trimmedName) throw new Error('Nazwa nie może być pusta.');
    if (trimmedImage && !/^https:\/\/\S+$/.test(trimmedImage)) throw new Error('Link do zdjęcia musi zaczynać się od https://');
    const duplicate = data.artists.find((item) => item.id !== artist.id && normalize(item.canonical_name) === normalize(trimmedName));
    if (duplicate) throw new Error(`Artysta „${duplicate.canonical_name}” już istnieje — użyj scalania.`);
    const { error } = await supabase.from('artists').update({ canonical_name: trimmedName, country_id: newCountry, image_url: trimmedImage, is_esc_artist: isEsc }).eq('id', artist.id);
    if (error) throw error;
  }, 'Zapisano dane artysty.', () => onChanged());

  const addAlias = () => run(async () => {
    const { error } = await supabase.from('artist_aliases').insert({ artist_id: artist.id, alias_name: alias.trim() });
    if (error) throw error;
    setAlias('');
  }, 'Pseudonim dodany.', () => onChanged());

  const removeAlias = (aliasId: number) => run(async () => {
    const { error } = await supabase.from('artist_aliases').delete().eq('id', aliasId);
    if (error) throw error;
  }, 'Pseudonim usunięty.', () => onChanged());

  const merge = () => {
    const target = mergeTarget;
    if (!target || !window.confirm(`Scalić „${artist.canonical_name}” z „${target.canonical_name}”? Piosenki i pseudonimy zostaną przeniesione, a duplikat usunięty.`)) return;
    void run(async () => {
      const { error } = await supabase.rpc('merge_artists', { p_source: artist.id, p_target: target.id, p_keep_name_as_alias: true });
      if (error) throw error;
    }, `Scalono z „${target.canonical_name}” (dawna nazwa zapisana jako pseudonim).`, () => onChanged(target.id));
  };

  const remove = () => {
    if (!window.confirm(`Usunąć „${artist.canonical_name}”?`)) return;
    void run(async () => {
      const { error } = await supabase.from('artists').delete().eq('id', artist.id);
      if (error) throw error;
    }, 'Artysta usunięty.', () => onChanged(null));
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <ArtistAvatar url={trimmedImage} name={artist.canonical_name} className="aspect-[3/4] w-20" rounded="rounded-xl" />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-lg font-bold text-white">{artist.canonical_name}</h2>
          <p className="flex items-center gap-1.5 text-xs text-slate-400">
            {artist.country ? <><Flag country={artist.country} className="h-3 w-4.5" /> {artist.country.name}</> : 'Narodowość nieznana'}
          </p>
        </div>
        <Link to={`/artists/${artist.id}`} target="_blank" rel="noopener" className={buttonClass.ghost} title="Otwiera się w nowej karcie"><ExternalLink className="h-3.5 w-3.5" /> Strona</Link>
      </div>

      <Field label="Nazwa">
        <input value={name} onChange={(event) => setName(event.target.value)} className={`w-full ${inputClass}`} aria-label="Nazwa" />
      </Field>
      <Field label="Narodowość">
        <select value={countryId} onChange={(event) => setCountryId(event.target.value)} className={`w-full ${selectClass}`} aria-label="Narodowość">
          <option value="">— nieznana —</option>
          {data.countryList.map((country) => <option key={country.id} value={country.id}>{country.name}</option>)}
        </select>
      </Field>
      <Field label="Zdjęcie (link)" hint="Link https do zdjęcia w zewnętrznym serwisie, np. Deezer albo Spotify. Podgląd jest u góry.">
        <input value={imageUrl} onChange={(event) => setImageUrl(event.target.value)} placeholder="https://..." className={`w-full ${inputClass}`} aria-label="Link do zdjęcia" />
      </Field>
      <label className="flex items-start gap-2 text-sm text-slate-200">
        <input type="checkbox" checked={isEsc} onChange={(event) => setIsEsc(event.target.checked)} className="mt-0.5" />
        <span>
          Wystąpił(a) na Eurowizji
          <span className="block text-[11px] text-slate-400">Nie może już startować w ADSC. Wcześniejsze starty w ADSC zostają bez zmian.</span>
        </span>
      </label>
      <div className="flex justify-end gap-2">
        {dirty && (
          <button type="button" disabled={busy} onClick={() => { setName(artist.canonical_name); setCountryId(artist.country_id === null ? '' : String(artist.country_id)); setImageUrl(artist.image_url ?? ''); setIsEsc(artist.is_esc_artist); }} className={buttonClass.ghost}>
            Cofnij zmiany
          </button>
        )}
        <button type="button" disabled={busy || !dirty} onClick={() => void save()} className={buttonClass.secondary}>Zapisz</button>
      </div>

      <div className="space-y-2 border-t border-white/10 pt-3">
        <h3 className="text-sm font-bold text-white">Pseudonimy</h3>
        <div className="flex flex-wrap gap-1.5">
          {artist.aliases.map((item) => (
            <span key={item.id} className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-xs text-slate-200">
              {item.alias_name}
              <button type="button" disabled={busy} onClick={() => void removeAlias(item.id)} aria-label={`Usuń ${item.alias_name}`}><X className="h-3 w-3" /></button>
            </span>
          ))}
          {!artist.aliases.length && <span className="text-xs text-slate-500">Brak.</span>}
        </div>
        <form onSubmit={(event) => { event.preventDefault(); if (alias.trim()) void addAlias(); }} className="flex gap-2">
          <input value={alias} onChange={(event) => setAlias(event.target.value)} placeholder="Nowy pseudonim" className={`flex-1 ${inputClass}`} aria-label="Nowy pseudonim" />
          <button type="submit" disabled={busy || !alias.trim()} className={buttonClass.ghost}><Plus className="h-3.5 w-3.5" /> Dodaj</button>
        </form>
      </div>

      <div className="space-y-2 border-t border-white/10 pt-3">
        <h3 className="text-sm font-bold text-white">Piosenki ({songs.length})</h3>
        {songs.length ? (
          <ul className="space-y-1">
            {songs.map((song) => (
              <li key={song.id}>
                <button type="button" onClick={() => onOpenSong(song.id)} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm text-slate-200 hover:bg-white/5">
                  <Flag country={song.country} className="h-3.5 w-5" />
                  <span className="flex-1 truncate">{song.title}</span>
                  <span className="text-[11px] text-slate-500">{song.editionId !== null ? editionName(song.editionId) : ''}{song.candidate ? ' · preselekcje' : ''}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="text-xs text-slate-500">Artysta nie ma żadnej piosenki.</p>}
      </div>

      <div className="space-y-2 border-t border-white/10 pt-3">
        <h3 className="text-sm font-bold text-white">Scal duplikat</h3>
        <p className="text-xs text-slate-400">Ten artysta zostanie usunięty, a jego piosenki, pseudonimy, narodowość i zdjęcie (jeśli brakuje) przejdą na artystę docelowego.</p>
        <div className="flex gap-2">
          <ArtistSearchSelect data={data} excludeId={artist.id} value={mergeTarget} onChange={setMergeTarget} />
          <button type="button" disabled={busy || !mergeTarget} onClick={merge} className={buttonClass.accent}><Merge className="h-3.5 w-3.5" /> Scal</button>
        </div>
      </div>

      <div className="border-t border-white/10 pt-3">
        <button type="button" disabled={busy || artist.songIds.length > 0} onClick={remove} className={buttonClass.danger} title={artist.songIds.length ? 'Artysta ma przypisane piosenki — użyj scalania.' : undefined}>
          <Trash2 className="h-3.5 w-3.5" /> Usuń artystę
        </button>
      </div>
    </div>
  );
}

function SongEditor({ song, data, notify, onChanged, onOpenArtist }: {
  song: SongRow;
  data: DbData;
  notify: (feedback: Feedback) => void;
  onChanged: () => Promise<void>;
  onOpenArtist: (artistId: number) => void;
}) {
  const { busy, run } = useRunner(notify);
  const initialArtists: ArtistOption[] = song.artistIds.map((id) => ({ id, name: data.artistById.get(id)?.canonical_name ?? '?' }));
  const [title, setTitle] = useState(song.title);
  const [youtube, setYoutube] = useState(song.youtube_url);
  const [spotify, setSpotify] = useState(song.spotify_url ?? '');
  const [recap, setRecap] = useState(secondsToTimestamp(song.recap_timestamp_sec));
  const [artistList, setArtistList] = useState<ArtistOption[]>(initialArtists);

  const recapSeconds = recap.trim() ? timestampToSeconds(recap) : null;
  const recapInvalid = recap.trim() !== '' && recapSeconds === null;
  const videoId = youtubeId(youtube);
  const dirty = title.trim() !== song.title
    || youtube.trim() !== song.youtube_url
    || (spotify.trim() || null) !== song.spotify_url
    || recapSeconds !== song.recap_timestamp_sec
    || artistList.map((artist) => artist.id).join(',') !== song.artistIds.join(',');

  const searchQuery = encodeURIComponent(`${title} ${artistList.map((artist) => artist.name).join(' ')}`.trim());

  const save = () => run(async () => {
    if (recapInvalid) throw new Error('Timestamp recapu ma format mm:ss, np. 1:23.');
    if (!videoId) throw new Error('Link do YouTube jest niepoprawny.');
    const { error } = await supabase.rpc('update_song_data', {
      p_song_id: song.id,
      p_title: title,
      p_youtube_url: youtube,
      p_spotify_url: spotify.trim() || null,
      p_recap_timestamp_sec: recapSeconds,
      p_artist_ids: artistList.map((artist) => artist.id),
    });
    if (error) throw error;
  }, 'Zapisano dane piosenki.', onChanged);

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-lg font-bold text-white">{song.title}</h2>
          <p className="flex flex-wrap items-center gap-1.5 text-xs text-slate-400">
            <Flag country={song.country} className="h-3 w-4.5" />
            {song.country?.name ?? 'Nieznany kraj'}
            {song.editionId !== null && <> · {editionName(song.editionId)}</>}
            {song.candidate && <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-200">kandydat preselekcji</span>}
          </p>
        </div>
        <Link to={`/songs/${song.id}`} target="_blank" rel="noopener" className={buttonClass.ghost} title="Otwiera się w nowej karcie"><ExternalLink className="h-3.5 w-3.5" /> Strona</Link>
      </div>

      {videoId && (
        <div className="aspect-video overflow-hidden rounded-xl border border-white/10 bg-black">
          <iframe src={`https://www.youtube-nocookie.com/embed/${videoId}`} title={song.title} className="h-full w-full" allowFullScreen
            allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture" />
        </div>
      )}

      <Field label="Tytuł">
        <input value={title} onChange={(event) => setTitle(event.target.value)} className={`w-full ${inputClass}`} aria-label="Tytuł" />
      </Field>
      <Field label="Artyści" hint="Kolejność ma znaczenie (pierwszy to główny wykonawca). Kliknij nazwę poniżej, aby edytować artystę.">
        <ArtistPicker value={artistList} onChange={setArtistList} disabled={busy} />
        {song.artistIds.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {song.artistIds.map((id) => {
              const artist = data.artistById.get(id);
              return artist ? (
                <button key={id} type="button" onClick={() => onOpenArtist(id)} className="inline-flex items-center gap-1.5 rounded-lg px-1.5 py-0.5 text-[11px] text-cyan-200 hover:bg-white/5">
                  <ArtistAvatar url={artist.image_url} name={artist.canonical_name} className="h-4 w-4" /> {artist.canonical_name} →
                </button>
              ) : null;
            })}
          </div>
        )}
      </Field>
      <Field label="Link YouTube">
        <input value={youtube} onChange={(event) => setYoutube(event.target.value)} placeholder="https://www.youtube.com/watch?v=..." className={`w-full ${inputClass} ${videoId ? '' : 'border-rose-500/60'}`} aria-label="Link YouTube" />
      </Field>
      <Field label="Link Spotify" hint="Link do utworu, np. https://open.spotify.com/track/...">
        <div className="flex gap-2">
          <input value={spotify} onChange={(event) => setSpotify(event.target.value)} placeholder="https://open.spotify.com/track/..." className={`flex-1 ${inputClass}`} aria-label="Link Spotify" />
          <a href={`https://open.spotify.com/search/${searchQuery}`} target="_blank" rel="noreferrer" className={buttonClass.ghost}><Search className="h-3.5 w-3.5" /> Szukaj</a>
        </div>
      </Field>
      <Field label="Timestamp recapu" hint="Moment teledysku pokazywany w recapie, format mm:ss. Puste = od początku.">
        <input value={recap} onChange={(event) => setRecap(event.target.value)} placeholder="np. 1:05" className={`w-32 ${inputClass} ${recapInvalid ? 'border-rose-500/60' : ''}`} aria-label="Timestamp recapu" />
      </Field>
      <div className="flex justify-end gap-2 border-t border-white/10 pt-3">
        {dirty && (
          <button type="button" disabled={busy} onClick={() => { setTitle(song.title); setYoutube(song.youtube_url); setSpotify(song.spotify_url ?? ''); setRecap(secondsToTimestamp(song.recap_timestamp_sec)); setArtistList(initialArtists); }} className={buttonClass.ghost}>
            Cofnij zmiany
          </button>
        )}
        <button type="button" disabled={busy || !dirty || !title.trim() || !artistList.length} onClick={() => void save()} className={buttonClass.secondary}>Zapisz piosenkę</button>
      </div>
    </div>
  );
}
