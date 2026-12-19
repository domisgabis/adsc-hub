import { useRef, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, Info, Loader2, Search, ShieldAlert, X, type LucideIcon } from 'lucide-react';
import { inputClass } from '../lib/styles';
import type { countries } from '../types/database';

type Tone = 'info' | 'success' | 'warning' | 'danger';

const TONE_CLASSES: Record<Tone, string> = {
  info: 'border-cyan-400/30 bg-cyan-500/10 text-cyan-100',
  success: 'border-emerald-400/30 bg-emerald-500/10 text-emerald-100',
  warning: 'border-amber-400/35 bg-amber-500/10 text-amber-100',
  danger: 'border-rose-500/40 bg-rose-500/10 text-rose-100',
};

const TONE_ICONS: Record<Tone, typeof Info> = {
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  danger: ShieldAlert,
};

export function Notice({ tone = 'info', children, className = '' }: { tone?: Tone; children: ReactNode; className?: string }) {
  const Icon = TONE_ICONS[tone];
  return (
    <div className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs sm:text-sm ${TONE_CLASSES[tone]} ${className}`} role={tone === 'danger' ? 'alert' : 'status'}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** Komunikat zwrotny: { tone, text } albo null. */
export type Feedback = { tone: Tone; text: string } | null;

export function FeedbackNotice({ feedback, className }: { feedback: Feedback; className?: string }) {
  if (!feedback) return null;
  return <Notice tone={feedback.tone} className={className}>{feedback.text}</Notice>;
}

export function Flag({ country, className = 'h-5 w-7' }: {
  country?: Pick<countries, 'flag_url' | 'code' | 'name'> | null;
  className?: string;
}) {
  if (country?.flag_url) {
    return <img src={country.flag_url} alt={country.name} title={country.name} className={`${className} shrink-0 rounded object-cover`} />;
  }
  return (
    <span className={`${className} inline-flex shrink-0 items-center justify-center rounded bg-white/10 text-[9px] font-bold text-slate-300`} title={country?.name}>
      {country?.code ?? '—'}
    </span>
  );
}

export interface TabItem<T extends string | number> {
  id: T;
  label: string;
  accent?: boolean;
  /** Kropka „teraz” — tu toczy się bieżący etap. */
  live?: boolean;
}

export function Tabs<T extends string | number>({ tabs, active, onChange }: { tabs: TabItem<T>[]; active: T; onChange: (id: T) => void }) {
  return (
    <div className="flex gap-1.5 overflow-x-auto pb-1" role="tablist">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={active === tab.id}
          onClick={() => onChange(tab.id)}
          className={`shrink-0 rounded-xl border px-3 py-2 text-xs font-bold transition sm:text-sm ${active === tab.id
            ? tab.accent ? 'border-fuchsia-400/45 bg-fuchsia-500/20 text-white' : 'border-cyan-400/40 bg-cyan-500/15 text-white'
            : tab.accent ? 'border-fuchsia-400/25 text-fuchsia-200 hover:bg-fuchsia-500/10' : 'border-white/10 text-slate-300 hover:bg-white/5'}`}
        >
          {tab.live ? (
            <span className="inline-flex items-center gap-1.5">
              {tab.label}
              <span className="relative flex h-2 w-2" title="Bieżący etap">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
              </span>
            </span>
          ) : tab.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Wyraźny nagłówek sekcji (np. na stronie heatu: wyniki / moje głosy / mój ranking).
 * `children` — elementy po prawej stronie (przyciski, plakietki).
 */
export function SectionHeading({ icon: Icon, title, subtitle, children }: {
  icon: LucideIcon;
  title: ReactNode;
  subtitle?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-cyan-400/30 bg-gradient-to-br from-fuchsia-500/20 to-cyan-500/20">
          <Icon className="h-5 w-5 text-cyan-200" />
        </span>
        <div className="min-w-0">
          <h2 className="text-lg font-extrabold leading-tight text-white">{title}</h2>
          {subtitle && <div className="text-xs text-slate-400">{subtitle}</div>}
        </div>
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`adsc-card rounded-2xl p-5 ${className}`}>{children}</section>;
}

/** Numery stron do pokazania: pierwsza, ostatnia i sąsiedzi bieżącej; null = wielokropek. */
function pageItems(page: number, pageCount: number): Array<number | null> {
  const wanted = new Set([1, pageCount, page - 1, page, page + 1].filter((value) => value >= 1 && value <= pageCount));
  const sorted = Array.from(wanted).sort((a, b) => a - b);
  const items: Array<number | null> = [];
  sorted.forEach((value, index) => {
    const previous = sorted[index - 1];
    if (previous != null && value - previous === 2) items.push(previous + 1);
    else if (previous != null && value - previous > 2) items.push(null);
    items.push(value);
  });
  return items;
}

/** Paginacja: poprzednia / numery stron / następna. Ukryta, gdy jest tylko jedna strona. */
export function Pagination({ page, pageCount, onChange, total, className = '' }: {
  page: number;
  pageCount: number;
  onChange: (page: number) => void;
  total?: number;
  className?: string;
}) {
  if (pageCount <= 1) return null;
  const buttonClass = 'inline-flex h-9 min-w-9 items-center justify-center rounded-lg border px-2 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-40';
  return (
    <nav className={`flex flex-wrap items-center justify-center gap-1.5 ${className}`} aria-label="Strony">
      <button type="button" className={`${buttonClass} border-white/10 text-slate-300 hover:bg-white/5`} disabled={page <= 1} onClick={() => onChange(page - 1)} aria-label="Poprzednia strona">
        <ChevronLeft className="h-4 w-4" />
      </button>
      {pageItems(page, pageCount).map((item, index) => item == null
        ? <span key={`gap-${index}`} className="px-1 text-slate-500">…</span>
        : (
          <button key={item} type="button" onClick={() => onChange(item)} aria-current={item === page ? 'page' : undefined}
            className={`${buttonClass} ${item === page ? 'border-cyan-400/40 bg-cyan-500/15 text-white' : 'border-white/10 text-slate-300 hover:bg-white/5'}`}>
            {item}
          </button>
        ))}
      <button type="button" className={`${buttonClass} border-white/10 text-slate-300 hover:bg-white/5`} disabled={page >= pageCount} onClick={() => onChange(page + 1)} aria-label="Następna strona">
        <ChevronRight className="h-4 w-4" />
      </button>
      {total != null && <span className="ml-2 text-xs text-slate-500">{total} wyników</span>}
    </nav>
  );
}

/**
 * Pole wyszukiwania z lupą, wskaźnikiem ładowania i krzyżykiem. Krzyżyk czyści
 * pole i zostawia w nim kursor (także gdy pole nie było aktywne), żeby od razu pisać dalej.
 */
export function SearchField({ value, onChange, placeholder, busy = false, className = '' }: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  busy?: boolean;
  className?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className={`relative ${className}`}>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
      <input ref={inputRef} type="search" value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} aria-label={placeholder}
        className={`w-full pl-9 pr-16 [&::-webkit-search-cancel-button]:appearance-none ${inputClass}`} />
      {busy && <Loader2 className="pointer-events-none absolute right-10 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-slate-500" />}
      {value && (
        <button type="button" aria-label="Wyczyść wyszukiwanie"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => { onChange(''); inputRef.current?.focus(); }}
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 transition hover:bg-white/10 hover:text-white">
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

export function Loading({ label = 'Wczytywanie...' }: { label?: string }) {
  return <div className="adsc-card rounded-2xl p-6 text-sm text-slate-400">{label}</div>;
}

export function AccessDenied() {
  return <div className="adsc-card rounded-2xl p-8 text-center text-sm text-slate-300">Brak dostępu do tej sekcji.</div>;
}

/** Okno modalne zamykane przyciskiem, kliknięciem w tło albo klawiszem Esc. */
export function Modal({ title, onClose, children, className = 'max-w-lg' }: { title: ReactNode; onClose: () => void; children: ReactNode; className?: string }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
      onKeyDown={(event) => { if (event.key === 'Escape') onClose(); }}>
      <div className={`adsc-card w-full space-y-4 rounded-2xl p-5 ${className}`}>
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-lg font-extrabold text-white">{title}</h2>
          <button type="button" onClick={onClose} className="rounded-lg px-2 py-1 text-slate-400 hover:bg-white/10 hover:text-white" aria-label="Zamknij">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}
