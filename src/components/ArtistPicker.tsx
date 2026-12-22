import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { searchArtists, type ArtistOption } from '../lib/artists';
import { inputClass } from '../lib/styles';

/**
 * Wybór artystów piosenki w zadanej kolejności (artist_order) — kolaboracje
 * wpisuje się jako kilku artystów. Wyszukiwanie obejmuje też pseudonimy.
 * `blockEsc` — artystów eurowizyjnych nie da się wybrać (zgłoszenia uczestników).
 */
export function ArtistPicker({ value, onChange, disabled, blockEsc }: {
  value: ArtistOption[];
  onChange: (artists: ArtistOption[]) => void;
  disabled?: boolean;
  blockEsc?: boolean;
}) {
  const [term, setTerm] = useState('');
  const [results, setResults] = useState<Array<ArtistOption & { alias: string | null; isEsc: boolean }>>([]);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    const trimmed = term.trim();
    if (!trimmed) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void searchArtists(trimmed, 12).then((rows) => {
        if (active) setResults(rows.map((row) => ({ id: row.id, name: row.canonical_name, alias: row.matchedAlias, isEsc: row.is_esc_artist })));
      });
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [term]);

  const visibleResults = term.trim() ? results.filter((row) => !value.some((item) => item.id === row.id)) : [];
  const exactMatch = results.some((row) => row.name.toLowerCase() === term.trim().toLowerCase());

  function add(artist: ArtistOption) {
    onChange([...value, artist]);
    setTerm('');
    setResults([]);
  }

  function move(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= value.length) return;
    const next = [...value];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  }

  async function createArtist() {
    const name = term.trim();
    if (!name) return;
    setCreating(true);
    setError(null);
    const { data, error: insertError } = await supabase.from('artists').insert({ canonical_name: name }).select('id,canonical_name').single();
    setCreating(false);
    if (insertError || !data) {
      setError(`Nie udało się dodać artysty (${insertError?.message ?? 'brak danych'}). Poproś moderatora o dodanie go do bazy.`);
      return;
    }
    add({ id: data.id, name: data.canonical_name });
  }

  return (
    <div className="space-y-2">
      {value.length > 0 && (
        <ol className="flex flex-wrap gap-1.5">
          {value.map((artist, index) => (
            <li key={artist.id} className="inline-flex items-center gap-1 rounded-lg border border-violet-400/30 bg-violet-500/15 py-1 pl-2 pr-1 text-xs text-violet-100">
              <span className="font-bold text-violet-300">{index + 1}.</span> {artist.name}
              {!disabled && (
                <>
                  {value.length > 1 && (
                    <>
                      <button type="button" onClick={() => move(index, -1)} aria-label={`Przesuń ${artist.name} wcześniej`} className="rounded p-0.5 hover:bg-white/10"><ArrowUp className="h-3 w-3" /></button>
                      <button type="button" onClick={() => move(index, 1)} aria-label={`Przesuń ${artist.name} później`} className="rounded p-0.5 hover:bg-white/10"><ArrowDown className="h-3 w-3" /></button>
                    </>
                  )}
                  <button type="button" onClick={() => onChange(value.filter((item) => item.id !== artist.id))} aria-label={`Usuń ${artist.name}`} className="rounded p-0.5 hover:bg-white/10"><X className="h-3 w-3" /></button>
                </>
              )}
            </li>
          ))}
        </ol>
      )}
      {!disabled && (
        <div className="relative">
          <input value={term} onChange={(event) => setTerm(event.target.value)} placeholder={value.length ? 'Dodaj kolejnego artystę (feat.)' : 'Szukaj artysty lub pseudonimu'}
            className={`w-full ${inputClass}`} aria-label="Szukaj artysty" />
          {term.trim() && (
            <div className="absolute z-20 mt-1 max-h-60 w-full overflow-y-auto rounded-xl border border-white/10 bg-[#0d1328] p-1 shadow-2xl">
              {visibleResults.map((artist) => (
                <button key={artist.id} type="button" onClick={() => add({ id: artist.id, name: artist.name })}
                  disabled={blockEsc && artist.isEsc}
                  title={artist.isEsc ? 'Wystąpił(a) na Eurowizji — nie może startować w ADSC' : undefined}
                  className="block w-full rounded-lg px-3 py-2 text-left text-sm text-slate-200 hover:bg-white/8 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent">
                  {artist.name}{artist.alias && <span className="ml-2 text-xs text-slate-400">(AKA {artist.alias})</span>}
                  {artist.isEsc && <span className="ml-2 rounded-full bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-200">ESC{blockEsc ? ' — niedostępny' : ''}</span>}
                </button>
              ))}
              {!exactMatch && (
                <button type="button" disabled={creating} onClick={() => void createArtist()}
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-cyan-200 hover:bg-white/8">
                  <Plus className="h-4 w-4" /> Dodaj „{term.trim()}” jako nowego artystę
                </button>
              )}
            </div>
          )}
        </div>
      )}
      {error && <p className="text-xs text-rose-300">{error}</p>}
    </div>
  );
}
