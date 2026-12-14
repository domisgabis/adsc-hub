import { useEffect, useState } from 'react';
import { ExternalLink, RotateCcw, Undo2, X } from 'lucide-react';
import {
  choose, createSorter, currentPair, isDone, sorterProgress, sorterResult, type SorterState,
} from '../lib/sorter';
import { secondsToTimestamp, youtubeAtTimestamp } from '../lib/format';
import { buttonClass } from '../lib/styles';
import { Flag } from './ui';
import type { countries } from '../types/database';

export interface SorterItem {
  id: string;
  title: string;
  subtitle: string;
  country: countries | null;
  youtubeUrl: string | null;
  recapSec: number | null;
}

interface Persisted {
  signature: string;
  state: SorterState;
  history: SorterState[];
}

export const MAX_SORTER_ITEMS = 60;
const HISTORY_LIMIT = 300;

const signatureOf = (ids: string[]) => [...ids].sort().join('|');

function restore(storageKey: string, ids: string[]): Persisted {
  const signature = signatureOf(ids);
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw) {
      const parsed = JSON.parse(raw) as Persisted;
      if (parsed.signature === signature && parsed.state) return parsed;
    }
  } catch {
    // Uszkodzony zapis — zaczynamy od nowa.
  }
  return { signature, state: createSorter(ids), history: [] };
}

/**
 * Sorter parowy: porównania par (sortowanie przez scalanie), cofanie,
 * pasek postępu, zapis stanu w localStorage i przeniesienie wyniku do rankingu.
 */
export function PairSorter({ items, storageKey, onApply, onClose }: {
  items: SorterItem[];
  storageKey: string;
  onApply: (orderedIds: string[]) => void;
  onClose: () => void;
}) {
  const ids = items.map((item) => item.id);
  const [data, setData] = useState<Persisted>(() => restore(storageKey, ids));
  const byId = new Map(items.map((item) => [item.id, item]));
  const pair = currentPair(data.state);
  const done = isDone(data.state);
  const progress = sorterProgress(data.state);

  useEffect(() => {
    localStorage.setItem(storageKey, JSON.stringify(data));
  }, [data, storageKey]);

  const pick = (id: string) => setData((current) => ({
    ...current,
    history: [...current.history, current.state].slice(-HISTORY_LIMIT),
    state: choose(current.state, id),
  }));
  const undo = () => setData((current) => current.history.length
    ? { ...current, state: current.history[current.history.length - 1], history: current.history.slice(0, -1) }
    : current);
  const reset = () => setData({ signature: signatureOf(ids), state: createSorter(ids), history: [] });

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (pair && event.key === 'ArrowLeft') pick(pair[0]);
      else if (pair && event.key === 'ArrowRight') pick(pair[1]);
      else if (event.key === 'Backspace') undo();
      else return;
      event.preventDefault();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  function apply() {
    onApply(sorterResult(data.state));
    localStorage.removeItem(storageKey);
  }

  return (
    <div className="space-y-4 rounded-2xl border border-violet-400/30 bg-violet-500/10 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold text-violet-100">Sorter parowy</h3>
        <div className="flex gap-2">
          <button type="button" onClick={undo} disabled={!data.history.length} className={buttonClass.ghost}><Undo2 className="h-3.5 w-3.5" /> Cofnij</button>
          <button type="button" onClick={reset} className={buttonClass.ghost}><RotateCcw className="h-3.5 w-3.5" /> Od nowa</button>
          <button type="button" onClick={onClose} className={buttonClass.ghost} aria-label="Zamknij sorter"><X className="h-3.5 w-3.5" /></button>
        </div>
      </div>
      <div>
        <div className="h-2 overflow-hidden rounded-full bg-white/10">
          <div className="h-full bg-gradient-to-r from-fuchsia-500 to-cyan-400 transition-all" style={{ width: `${progress}%` }} />
        </div>
        <div className="mt-1 flex justify-between text-[11px] text-slate-400">
          <span>Decyzje: {data.state.comparisons} (maks. ok. {data.state.estimate})</span>
          <span>{progress}%</span>
        </div>
      </div>

      {pair && (
        <>
          <p className="text-center text-sm text-violet-100">Która piosenka podoba Ci się bardziej? <span className="text-xs text-slate-400">(← / → na klawiaturze)</span></p>
          <div className="grid gap-3 sm:grid-cols-2">
            {pair.map((id) => {
              const item = byId.get(id);
              if (!item) return null;
              return (
                <div key={id} className="flex flex-col rounded-xl border border-white/10 bg-slate-950/70">
                  <button type="button" onClick={() => pick(id)} className="flex-1 p-4 text-left transition hover:bg-white/5">
                    <div className="flex items-center gap-2 text-xs text-slate-400"><Flag country={item.country} className="h-4 w-6" /> {item.country?.name}</div>
                    <div className="mt-2 text-lg font-extrabold text-white">{item.title}</div>
                    <div className="text-sm text-slate-300">{item.subtitle}</div>
                  </button>
                  {item.youtubeUrl && (
                    <a href={youtubeAtTimestamp(item.youtubeUrl, item.recapSec)} target="_blank" rel="noreferrer"
                      className="flex items-center gap-1 border-t border-white/10 px-4 py-2 text-xs text-cyan-300 hover:bg-white/5">
                      <ExternalLink className="h-3 w-3" /> Posłuchaj {item.recapSec ? `od ${secondsToTimestamp(item.recapSec)}` : ''}
                    </a>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}

      {done && (
        <div className="space-y-3">
          <p className="text-sm text-emerald-200">Sortowanie zakończone. Wynik:</p>
          <ol className="max-h-64 space-y-1 overflow-y-auto text-sm">
            {sorterResult(data.state).map((id, index) => (
              <li key={id} className="flex items-center gap-2 text-slate-200">
                <span className="w-7 text-right text-xs text-slate-500">{index + 1}.</span>
                <Flag country={byId.get(id)?.country} className="h-3.5 w-5" /> {byId.get(id)?.title}
              </li>
            ))}
          </ol>
          <button type="button" onClick={apply} className={buttonClass.primary}>Przenieś wynik do rankingu</button>
        </div>
      )}
    </div>
  );
}
