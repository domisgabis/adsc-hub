import { CalendarDays, Check } from 'lucide-react';
import { useNow } from '../hooks/useNow';
import { currentMilestoneIndex, EDITION_MILESTONES, relativeTime } from '../lib/editionStage';
import { formatDateRange, formatDateTime } from '../lib/format';
import { Card } from './ui';
import type { editions } from '../types/database';

/** Zakładka „Start”: harmonogram (z niego wynika aktualny etap) i szczegóły edycji. */
export function EditionStart({ edition }: { edition: editions }) {
  const now = useNow(30000);
  const currentIndex = currentMilestoneIndex(edition, now);

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card>
        <h2 className="flex items-center gap-2 font-bold text-white"><CalendarDays className="h-5 w-5 text-cyan-400" /> Harmonogram</h2>
        <ol className="mt-4">
          {EDITION_MILESTONES.map(({ key, label }, index) => {
            const value = edition[key];
            const next = index === currentIndex + 1;
            const past = index <= currentIndex;
            return (
              <li key={key} aria-current={next ? 'step' : undefined} className="relative flex gap-3 pb-2 last:pb-0">
                {index < EDITION_MILESTONES.length - 1 && (
                  <span aria-hidden className={`absolute bottom-0 left-[11px] top-8 w-0.5 ${past ? 'bg-emerald-500/40' : 'bg-white/10'}`} />
                )}
                <span aria-hidden className={`mt-2 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${past
                  ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                  : next ? 'border-cyan-300 bg-cyan-500/25 text-cyan-100' : 'border-white/20 bg-white/5 text-slate-500'}`}>
                  {past ? <Check className="h-3.5 w-3.5" /> : <span className="h-2 w-2 rounded-full bg-current" />}
                </span>
                <div className={`flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-4 rounded-lg border px-3 py-2 text-sm ${next ? 'border-cyan-400/30 bg-cyan-500/10' : 'border-transparent'}`}>
                  <span className={`font-bold ${past ? 'text-slate-400' : 'text-white'}`}>{label}</span>
                  <span className={value && !past ? 'text-slate-200' : 'text-slate-500'}>
                    {formatDateTime(value)}
                    {next && value && <span className="text-cyan-200"> • {relativeTime(value, now)}</span>}
                  </span>
                </div>
              </li>
            );
          })}
        </ol>
      </Card>
      <Card>
        <h2 className="font-bold text-white">Szczegóły</h2>
        <dl className="mt-3 grid gap-2 text-sm">
          <div className="rounded-xl border border-white/10 bg-white/5 p-3"><dt className="text-xs text-slate-400">Miejsce</dt><dd className="font-bold text-white">{edition.location || 'nieustalone'}</dd></div>
          <div className="rounded-xl border border-white/10 bg-white/5 p-3"><dt className="text-xs text-slate-400">Limit wyświetleń</dt><dd className="font-bold text-white">{edition.views_limit ? edition.views_limit.toLocaleString('pl-PL') : 'brak'}</dd></div>
          <div className="rounded-xl border border-white/10 bg-white/5 p-3"><dt className="text-xs text-slate-400">Data wydania piosenki</dt><dd className="font-bold text-white">{formatDateRange(edition.song_release_from, edition.song_release_to)}</dd></div>
        </dl>
      </Card>
    </div>
  );
}
