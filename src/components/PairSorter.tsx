import { useEffect, useRef, useState } from 'react';
import { ExternalLink, Heart, Mic2, Pause, Play, RotateCcw, Undo2, X } from 'lucide-react';
import {
  choose, createSorter, currentPair, isDone, sorterProgress, sorterResult, type SorterState,
} from '../lib/sorter';
import { shuffle, youtubeAtTimestamp, youtubeId } from '../lib/format';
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
  /** Zdjęcie (pierwszego) artysty — tło karty w pojedynku. */
  imageUrl: string | null;
}

type Side = 'left' | 'right';

/** Czas animacji wyboru, zanim pokaże się kolejna para. */
const PICK_ANIMATION_MS = 420;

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
  // Losowa kolejność startowa — wynik nie zależy od tego, jak ranking był ułożony wcześniej.
  return { signature, state: createSorter(shuffle(ids)), history: [] };
}

/**
 * Sorter parowy: porównania par (sortowanie przez scalanie), cofanie,
 * pasek postępu, zapis stanu w localStorage i przeniesienie wyniku do rankingu.
 */
export function PairSorter({ items, storageKey, onApply, onClose }: {
  items: SorterItem[];
  storageKey: string;
  /** Zapisuje wynik; false = anulowano albo zapis się nie udał (wynik zostaje w sorterze). */
  onApply: (orderedIds: string[]) => Promise<boolean>;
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

  const commitPick = (id: string) => setData((current) => ({
    ...current,
    history: [...current.history, current.state].slice(-HISTORY_LIMIT),
    state: choose(current.state, id),
  }));
  const undo = () => setData((current) => current.history.length
    ? { ...current, state: current.history[current.history.length - 1], history: current.history.slice(0, -1) }
    : current);
  const reset = () => setData({ signature: signatureOf(ids), state: createSorter(shuffle(ids)), history: [] });

  // Wybór z krótką animacją: zwycięska karta rozbłyska, przegrana gaśnie.
  const [picked, setPicked] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const pick = (id: string) => {
    if (picked) return;
    setPicked(id);
    timer.current = window.setTimeout(() => {
      commitPick(id);
      setPicked(null);
      setPlaying(null);
    }, PICK_ANIMATION_MS);
  };

  // Muzyka gra tylko w jednej karcie naraz, żeby dźwięki się nie nakładały.
  const [playing, setPlaying] = useState<string | null>(null);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (pair && event.key === 'ArrowLeft') pick(pair[0]);
      else if (pair && event.key === 'ArrowRight') pick(pair[1]);
      else if (event.key === 'Backspace' && !picked) undo();
      else return;
      event.preventDefault();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const [applying, setApplying] = useState(false);
  async function apply() {
    setApplying(true);
    const saved = await onApply(sorterResult(data.state));
    setApplying(false);
    if (saved) localStorage.removeItem(storageKey);
  }

  return (
    <div className="space-y-5 rounded-2xl border border-white/10 bg-[#070a18]/80 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-extrabold text-white">Sorter parowy</h3>
          <p className="text-xs text-slate-400">Decyzje: {data.state.comparisons} z maks. ok. {data.state.estimate}</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={undo} disabled={!data.history.length || !!picked} className={buttonClass.ghost}><Undo2 className="h-3.5 w-3.5" /> Cofnij</button>
          <button type="button" onClick={reset} disabled={!!picked} className={buttonClass.ghost}><RotateCcw className="h-3.5 w-3.5" /> Od nowa</button>
          <button type="button" onClick={onClose} className={buttonClass.ghost} aria-label="Zamknij sorter"><X className="h-3.5 w-3.5" /></button>
        </div>
      </div>
      <div className="relative h-1.5 overflow-hidden rounded-full bg-white/10">
        <div className="h-full rounded-full bg-gradient-to-r from-fuchsia-500 via-violet-500 to-cyan-400 transition-all duration-500" style={{ width: `${progress}%` }} />
      </div>

      {pair && (
        <>
          <p className="text-center text-sm font-semibold text-slate-200">
            Która bardziej? Kliknij kartę. <span className="text-xs font-normal text-slate-500">(← / → na klawiaturze, Backspace cofa)</span>
          </p>
          <div className="relative mx-auto grid max-w-4xl gap-4 sm:grid-cols-2 sm:gap-6">
            {pair.map((id, index) => {
              const item = byId.get(id);
              if (!item) return null;
              const side: Side = index === 0 ? 'left' : 'right';
              return (
                <DuelCard key={id} item={item} side={side}
                  state={picked == null ? 'idle' : picked === id ? 'won' : 'lost'}
                  playing={playing === id}
                  onTogglePlay={() => setPlaying((current) => (current === id ? null : id))}
                  onPick={() => pick(id)} />
              );
            })}
            <div className="pointer-events-none absolute left-1/2 top-1/2 z-20 hidden -translate-x-1/2 -translate-y-1/2 sm:block">
              <div className={`flex h-14 w-14 items-center justify-center rounded-full border border-white/20 bg-[#070a18] text-lg font-black italic text-white shadow-[0_0_40px_rgba(168,85,247,0.55)] transition duration-300 ${picked ? 'scale-75 opacity-0' : ''}`}>
                VS
              </div>
            </div>
          </div>
        </>
      )}

      {done && (
        <div className="space-y-3">
          <p className="text-sm font-semibold text-emerald-200">Sortowanie zakończone. Twój ranking:</p>
          <ol className="max-h-72 space-y-1.5 overflow-y-auto pr-1 text-sm">
            {sorterResult(data.state).map((id, index) => {
              const item = byId.get(id);
              return (
                <li key={id} className="flex items-center gap-3 rounded-lg bg-white/[0.04] px-2 py-1.5 text-slate-200">
                  <span className="w-6 text-right text-xs font-bold text-slate-500">{index + 1}.</span>
                  <Thumb url={item?.imageUrl ?? null} />
                  <Flag country={item?.country} className="h-3.5 w-5" />
                  <span className="min-w-0 flex-1 truncate"><span className="font-semibold text-white">{item?.title}</span> <span className="text-slate-400">— {item?.subtitle}</span></span>
                </li>
              );
            })}
          </ol>
          <button type="button" onClick={() => void apply()} disabled={applying} className={buttonClass.primary}>{applying ? 'Zapisywanie...' : 'Przenieś wynik do rankingu'}</button>
        </div>
      )}
    </div>
  );
}

const SIDE_STYLES: Record<Side, { ring: string; glow: string }> = {
  left: {
    ring: 'hover:border-fuchsia-400/70',
    glow: 'shadow-[0_0_60px_-10px_rgba(236,72,153,0.75)] border-fuchsia-300',
  },
  right: {
    ring: 'hover:border-cyan-400/70',
    glow: 'shadow-[0_0_60px_-10px_rgba(34,211,238,0.75)] border-cyan-300',
  },
};

/** Karta pojedynku: zdjęcie artysty w tle, kraj, tytuł, przycisk play (YouTube od recapu, w tle) i przycisk wyboru. */
function DuelCard({ item, side, state, playing, onTogglePlay, onPick }: {
  item: SorterItem;
  side: Side;
  state: 'idle' | 'won' | 'lost';
  playing: boolean;
  onTogglePlay: () => void;
  onPick: () => void;
}) {
  const [imageFailed, setImageFailed] = useState(false);
  const styles = SIDE_STYLES[side];
  const ytId = youtubeId(item.youtubeUrl);
  const hasImage = Boolean(item.imageUrl) && !imageFailed;
  const stateClass = state === 'won'
    ? `${styles.glow} scale-[1.03] z-10`
    : state === 'lost' ? 'scale-95 opacity-30 grayscale' : `border-white/10 ${styles.ring} hover:-translate-y-1`;

  return (
    // Cała karta wybiera piosenkę (z klawiatury: strzałki ← / →); przycisk play jej nie wybiera.
    <article onClick={state === 'idle' ? onPick : undefined} aria-label={`Wybierz: ${item.title}`}
      className={`group relative isolate flex aspect-[3/4] w-full flex-col overflow-hidden rounded-3xl border bg-slate-950 transition duration-300 ${state === 'idle' ? 'cursor-pointer' : ''} ${stateClass}`}>
      {/* Tło: zdjęcie artysty (albo rozmyta flaga, gdy zdjęcia brak). */}
      {hasImage ? (
        <img src={item.imageUrl!} alt="" aria-hidden referrerPolicy="no-referrer" onError={() => setImageFailed(true)}
          className="absolute inset-0 -z-20 h-full w-full object-cover object-[center_25%] transition duration-700 group-hover:scale-105" />
      ) : (
        <div className="absolute inset-0 -z-20 overflow-hidden bg-gradient-to-br from-violet-900 via-slate-900 to-cyan-900">
          {item.country?.flag_url
            ? <img src={item.country.flag_url} alt="" aria-hidden className="h-full w-full scale-125 object-cover opacity-40 blur-2xl" />
            : <Mic2 className="absolute left-1/2 top-1/3 h-24 w-24 -translate-x-1/2 text-white/10" />}
        </div>
      )}
      {/* Niewidoczny odtwarzacz YouTube pod zdjęciem — słychać tylko dźwięk. Zatrzymanie = usunięcie odtwarzacza. */}
      {playing && ytId && (
        <iframe src={`https://www.youtube-nocookie.com/embed/${ytId}?autoplay=1&controls=0&playsinline=1${item.recapSec ? `&start=${item.recapSec}` : ''}`}
          title={`${item.title} — odtwarzanie`} allow="autoplay; encrypted-media" aria-hidden tabIndex={-1}
          className="pointer-events-none absolute inset-0 -z-30 h-full w-full opacity-0" />
      )}
      <div className="absolute inset-0 -z-10 bg-gradient-to-t from-black via-black/55 to-black/10" />
      {state === 'won' && <Heart className="absolute left-1/2 top-1/3 z-10 h-20 w-20 -translate-x-1/2 -translate-y-1/2 animate-ping fill-white/80 text-white/80" />}

      <div className="flex items-start justify-between gap-2 p-4">
        <span className="inline-flex items-center gap-2 rounded-full bg-black/55 px-2.5 py-1 text-xs font-semibold text-white backdrop-blur">
          <Flag country={item.country} className="h-3.5 w-5" /> {item.country?.name ?? '—'}
        </span>
        <span className="rounded-full bg-black/55 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-300 backdrop-blur">{side === 'left' ? '←' : '→'}</span>
      </div>

      <div className="mt-auto flex items-end gap-3 p-4 sm:p-5">
        <div className="min-w-0 flex-1">
          <h4 className="text-2xl font-black leading-tight text-white drop-shadow-lg sm:text-3xl">{item.title}</h4>
          <p className="mt-1 text-sm font-medium text-slate-200 drop-shadow">{item.subtitle}</p>
          {/* Miejsce na słupki jest zarezerwowane na stałe, żeby tytuł nie podskakiwał po włączeniu odtwarzania. */}
          {ytId && <div className="mt-2 flex h-5 items-center">{playing && <Equalizer />}</div>}
          {!ytId && item.youtubeUrl && (
            <a href={youtubeAtTimestamp(item.youtubeUrl, item.recapSec)} target="_blank" rel="noreferrer" onClick={(event) => event.stopPropagation()}
              className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-black/50 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur hover:bg-white/15">
              <ExternalLink className="h-3.5 w-3.5" /> Posłuchaj
            </a>
          )}
        </div>
        {ytId && (
          <button type="button" onClick={(event) => { event.stopPropagation(); onTogglePlay(); }} aria-label={playing ? 'Zatrzymaj' : 'Odtwórz od recapu'}
            className={`flex h-16 w-16 shrink-0 items-center justify-center rounded-full border-2 shadow-xl transition hover:scale-110 active:scale-95 sm:h-20 sm:w-20 ${playing ? 'border-white bg-white text-slate-900' : 'border-white/40 bg-black/45 text-white backdrop-blur hover:bg-white/20'}`}>
            {playing ? <Pause className="h-7 w-7 fill-current sm:h-8 sm:w-8" /> : <Play className="ml-1 h-7 w-7 fill-current sm:h-8 sm:w-8" />}
          </button>
        )}
      </div>
    </article>
  );
}

/** Animowane słupki „teraz gra”. */
function Equalizer() {
  return (
    <span className="flex h-5 items-end gap-0.5" aria-label="Odtwarzanie">
      {[0, 150, 300, 450].map((delay) => (
        <span key={delay} className="w-1 animate-[eq_0.9s_ease-in-out_infinite] rounded-full bg-white" style={{ animationDelay: `${delay}ms` }} />
      ))}
    </span>
  );
}

function Thumb({ url }: { url: string | null }) {
  const [failed, setFailed] = useState(false);
  if (!url || failed) return <span className="h-7 w-7 shrink-0 rounded-md bg-gradient-to-br from-violet-500/30 to-cyan-500/30" />;
  return <img src={url} alt="" referrerPolicy="no-referrer" onError={() => setFailed(true)} className="h-7 w-7 shrink-0 rounded-md object-cover" />;
}
