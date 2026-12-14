import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import { Database, ExternalLink, Merge, Plus, Search, Trash2, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLoad } from '../hooks/useLoad';
import { errorMessage } from '../lib/format';
import { fetchAllRows, loadCountries } from '../lib/data';
import { buttonClass, inputClass, selectClass } from '../lib/styles';
import { Card, FeedbackNotice, type Feedback } from '../components/ui';
import type { artist_aliases, artists, countries } from '../types/database';

type ArtistRow = artists & { aliases: artist_aliases[]; songCount: number };

/** Moderacja bazy artystów: dodawanie, zmiana nazwy, pseudonimy, scalanie duplikatów, usuwanie. */
export function ModerationPage() {
  const [rows, setRows] = useState<ArtistRow[]>([]);
  const [filter, setFilter] = useState('');
  const [newName, setNewName] = useState('');
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('artists').select('*').order('canonical_name');
    if (error) return setFeedback({ tone: 'danger', text: error.message });
    const list = data ?? [];
    // Cała baza — pobierana stronami (PostgREST zwraca maks. 1000 wierszy naraz).
    const [aliasRows, links] = await Promise.all([
      fetchAllRows<artist_aliases>((from, to) => supabase.from('artist_aliases').select('*').order('id').range(from, to)),
      fetchAllRows<{ artist_id: number; song_id: number }>((from, to) => supabase.from('song_artists').select('artist_id,song_id').order('song_id').order('artist_id').range(from, to)),
    ]);
    const songCounts = new Map<number, number>();
    for (const link of links) songCounts.set(link.artist_id, (songCounts.get(link.artist_id) ?? 0) + 1);
    setRows(list.map((artist) => ({
      ...artist,
      aliases: aliasRows.filter((alias) => alias.artist_id === artist.id),
      songCount: songCounts.get(artist.id) ?? 0,
    })));
  }, []);

  useLoad(load);

  async function addArtist(event: React.FormEvent) {
    event.preventDefault();
    const name = newName.trim();
    if (!name) return;
    if (rows.some((artist) => artist.canonical_name.toLowerCase() === name.toLowerCase())) {
      return setFeedback({ tone: 'warning', text: 'Artysta o tej nazwie już istnieje.' });
    }
    const { error } = await supabase.from('artists').insert({ canonical_name: name });
    if (error) return setFeedback({ tone: 'danger', text: error.message });
    setNewName('');
    setFeedback({ tone: 'success', text: `Dodano: ${name}.` });
    await load();
  }

  const term = filter.trim().toLowerCase();
  const visible = rows.filter((artist) => !term
    || artist.canonical_name.toLowerCase().includes(term)
    || artist.aliases.some((alias) => alias.alias_name.toLowerCase().includes(term)));
  const selected = rows.find((artist) => artist.id === selectedId) ?? null;

  return (
    <div className="space-y-5">
      <h1 className="flex items-center gap-2 text-2xl font-extrabold text-white"><Database className="h-6 w-6 text-violet-400" /> Moderacja bazy</h1>
      <FeedbackNotice feedback={feedback} />
      <div className="grid gap-4 lg:grid-cols-[1fr_1.1fr]">
        <Card className="space-y-3">
          <form onSubmit={addArtist} className="flex gap-2">
            <input value={newName} onChange={(event) => setNewName(event.target.value)} placeholder="Nazwa nowego artysty" className={`flex-1 ${inputClass}`} />
            <button type="submit" className={buttonClass.accent}><Plus className="h-4 w-4" /> Dodaj</button>
          </form>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder={`Filtruj (${rows.length} artystów)`} className={`w-full pl-9 ${inputClass}`} />
          </div>
          <div className="max-h-[60vh] space-y-1.5 overflow-y-auto">
            {visible.map((artist) => (
              <button key={artist.id} type="button" onClick={() => setSelectedId(artist.id)}
                className={`w-full rounded-xl border px-3 py-2 text-left ${selectedId === artist.id ? 'border-cyan-400/40 bg-cyan-500/10' : 'border-white/10 bg-white/5 hover:bg-white/10'}`}>
                <div className="flex justify-between gap-2"><span className="font-bold text-white">{artist.canonical_name}</span><span className="text-[11px] text-slate-500">{artist.songCount} piosenek</span></div>
                {artist.aliases.length > 0 && <div className="mt-0.5 text-xs text-slate-400">AKA: {artist.aliases.map((alias) => alias.alias_name).join(', ')}</div>}
              </button>
            ))}
          </div>
        </Card>
        <Card>
          {selected
            ? <ArtistEditor key={selected.id} artist={selected} all={rows} notify={setFeedback} onChanged={async (removed) => { if (removed) setSelectedId(null); await load(); }} />
            : <p className="text-sm text-slate-400">Wybierz artystę, aby edytować nazwę, pseudonimy lub scalić duplikaty.</p>}
        </Card>
      </div>
    </div>
  );
}

function ArtistEditor({ artist, all, notify, onChanged }: {
  artist: ArtistRow;
  all: ArtistRow[];
  notify: (feedback: Feedback) => void;
  onChanged: (removed?: boolean) => Promise<void>;
}) {
  const [name, setName] = useState(artist.canonical_name);
  const [alias, setAlias] = useState('');
  const [mergeTarget, setMergeTarget] = useState('');
  const [busy, setBusy] = useState(false);
  const [countryList, setCountryList] = useState<countries[]>([]);

  useLoad(useCallback(async () => {
    const map = await loadCountries();
    setCountryList(Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'pl')));
  }, []));

  async function run(action: () => Promise<void>, success: string, removed = false) {
    setBusy(true);
    try {
      await action();
      notify({ tone: 'success', text: success });
      await onChanged(removed);
    } catch (error) {
      notify({ tone: 'danger', text: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  }

  const rename = () => run(async () => {
    const { error } = await supabase.from('artists').update({ canonical_name: name.trim() }).eq('id', artist.id);
    if (error) throw error;
  }, 'Nazwa zmieniona.');

  const setCountry = (value: string) => run(async () => {
    const { error } = await supabase.from('artists').update({ country_id: value ? Number(value) : null }).eq('id', artist.id);
    if (error) throw error;
  }, 'Narodowość zapisana.');

  const addAlias = () => run(async () => {
    const { error } = await supabase.from('artist_aliases').insert({ artist_id: artist.id, alias_name: alias.trim() });
    if (error) throw error;
    setAlias('');
  }, 'Pseudonim dodany.');

  const removeAlias = (aliasId: number) => run(async () => {
    const { error } = await supabase.from('artist_aliases').delete().eq('id', aliasId);
    if (error) throw error;
  }, 'Pseudonim usunięty.');

  const merge = () => {
    const target = all.find((item) => item.id === Number(mergeTarget));
    if (!target || !window.confirm(`Scalić „${artist.canonical_name}” z „${target.canonical_name}”? Piosenki i pseudonimy zostaną przeniesione, a duplikat usunięty.`)) return;
    void run(async () => {
      const { data: links, error: linkError } = await supabase.from('song_artists').select('*').eq('artist_id', artist.id);
      if (linkError) throw linkError;
      const { data: targetLinks } = await supabase.from('song_artists').select('song_id').eq('artist_id', target.id);
      const targetSongs = new Set((targetLinks ?? []).map((link) => link.song_id));
      for (const link of links ?? []) {
        if (targetSongs.has(link.song_id)) {
          const { error } = await supabase.from('song_artists').delete().eq('song_id', link.song_id).eq('artist_id', artist.id);
          if (error) throw error;
        } else {
          const { error } = await supabase.from('song_artists').update({ artist_id: target.id }).eq('song_id', link.song_id).eq('artist_id', artist.id);
          if (error) throw error;
        }
      }
      const { error: aliasError } = await supabase.from('artist_aliases').update({ artist_id: target.id }).eq('artist_id', artist.id);
      if (aliasError) throw aliasError;
      if (target.country_id == null && artist.country_id != null) {
        const { error: countryError } = await supabase.from('artists').update({ country_id: artist.country_id }).eq('id', target.id);
        if (countryError) throw countryError;
      }
      const { error: keepNameError } = await supabase.from('artist_aliases').insert({ artist_id: target.id, alias_name: artist.canonical_name });
      if (keepNameError) throw keepNameError;
      const { error: deleteError } = await supabase.from('artists').delete().eq('id', artist.id);
      if (deleteError) throw deleteError;
    }, `Scalono z „${target.canonical_name}” (dawna nazwa zapisana jako pseudonim).`, true);
  };

  const remove = () => {
    if (!window.confirm(`Usunąć „${artist.canonical_name}”?`)) return;
    void run(async () => {
      const { error } = await supabase.from('artists').delete().eq('id', artist.id);
      if (error) throw error;
    }, 'Artysta usunięty.', true);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-bold text-white">{artist.canonical_name}</h2>
        <Link to={`/artists/${artist.id}`} className={buttonClass.ghost}><ExternalLink className="h-3.5 w-3.5" /> Strona artysty</Link>
      </div>
      <div className="flex gap-2">
        <input value={name} onChange={(event) => setName(event.target.value)} className={`flex-1 ${inputClass}`} aria-label="Nazwa główna" />
        <button type="button" disabled={busy || !name.trim() || name.trim() === artist.canonical_name} onClick={() => void rename()} className={buttonClass.secondary}>Zmień nazwę</button>
      </div>
      <label className="block space-y-1">
        <span className="text-sm font-bold text-white">Narodowość</span>
        <select value={artist.country_id ?? ''} disabled={busy} onChange={(event) => void setCountry(event.target.value)} className={`w-full ${selectClass}`}>
          <option value="">— nieznana —</option>
          {countryList.map((country) => <option key={country.id} value={country.id}>{country.name}</option>)}
        </select>
      </label>
      <div className="space-y-2">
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
        <div className="flex gap-2">
          <input value={alias} onChange={(event) => setAlias(event.target.value)} placeholder="Nowy pseudonim" className={`flex-1 ${inputClass}`} />
          <button type="button" disabled={busy || !alias.trim()} onClick={() => void addAlias()} className={buttonClass.ghost}><Plus className="h-3.5 w-3.5" /> Dodaj</button>
        </div>
      </div>
      <div className="space-y-2 border-t border-white/10 pt-3">
        <h3 className="text-sm font-bold text-white">Scal duplikat</h3>
        <div className="flex gap-2">
          <select value={mergeTarget} onChange={(event) => setMergeTarget(event.target.value)} className={`flex-1 ${selectClass}`}>
            <option value="">Wybierz artystę docelowego</option>
            {all.filter((item) => item.id !== artist.id).map((item) => <option key={item.id} value={item.id}>{item.canonical_name}</option>)}
          </select>
          <button type="button" disabled={busy || !mergeTarget} onClick={merge} className={buttonClass.accent}><Merge className="h-3.5 w-3.5" /> Scal</button>
        </div>
      </div>
      <div className="border-t border-white/10 pt-3">
        <button type="button" disabled={busy || artist.songCount > 0} onClick={remove} className={buttonClass.danger} title={artist.songCount ? 'Artysta ma przypisane piosenki — użyj scalania.' : undefined}>
          <Trash2 className="h-3.5 w-3.5" /> Usuń artystę
        </button>
      </div>
    </div>
  );
}
