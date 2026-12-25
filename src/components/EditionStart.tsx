import { useEffect, useState } from 'react';
import { ArrowRight, CalendarDays, Check, Circle, Clock3 } from 'lucide-react';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';
import { useNow } from '../hooks/useNow';
import { EDITION_MILESTONES, loadEditionTodos, relativeTime, STAGE_DESCRIPTIONS, stageDeadline, type EditionTab, type EditionTodo } from '../lib/editionStage';
import { formatDateRange, formatDateTime, QUALIFIERS_RULE_LABELS, STATUS_LABELS } from '../lib/format';
import { Card } from './ui';
import type { editions, heats } from '../types/database';

/**
 * Zakładka „Start”: co dzieje się teraz i co mam do zrobienia (z odnośnikami
 * do zakładek), harmonogram i szczegóły edycji.
 */
export function EditionStart({ edition, heats, onNavigate }: {
  edition: editions;
  heats: heats[];
  onNavigate: (tab: EditionTab, sub?: number) => void;
}) {
  const { user, profile } = useAuthAndProfile();
  const now = useNow(30000);
  const [todos, setTodos] = useState<EditionTodo[] | null>(null);

  useEffect(() => {
    if (!user) return;
    let active = true;
    void loadEditionTodos(edition, user.id, profile).then((list) => { if (active) setTodos(list); });
    return () => { active = false; };
  }, [edition, profile, user]);

  const deadline = stageDeadline(edition, now);
  const regularHeats = heats.filter((heat) => !heat.is_final);
  const finished = edition.status === 'results_published';
  const nextIndex = finished ? -1 : EDITION_MILESTONES.findIndex(({ key }) => new Date(edition[key] ?? 0).getTime() > now);

  return (
    <div className="space-y-5">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="text-xs font-bold uppercase tracking-widest text-emerald-300">Teraz: {STATUS_LABELS[edition.status]}</div>
            <p className="mt-1 text-sm text-slate-300">{STAGE_DESCRIPTIONS[edition.status]}</p>
          </div>
          {deadline && (
            <div className="rounded-xl border border-cyan-400/30 bg-cyan-500/10 px-4 py-2 text-right">
              <div className="flex items-center justify-end gap-1.5 text-xs text-cyan-200"><Clock3 className="h-3.5 w-3.5" /> {deadline.label}</div>
              <div className="text-lg font-black text-white">{relativeTime(deadline.at, now)}</div>
              <div className="text-[11px] text-slate-400">{formatDateTime(deadline.at)}</div>
            </div>
          )}
        </div>

        {user && (
          <div className="mt-4 space-y-2">
            <h2 className="text-sm font-bold text-white">Do zrobienia</h2>
            {todos?.map((todo) => (
              <button key={todo.label} type="button" onClick={() => onNavigate(todo.tab, todo.sub)}
                className={`flex w-full items-center gap-3 rounded-xl border px-3 py-3 text-left transition hover:bg-white/[0.06] ${todo.done ? 'border-emerald-500/25 bg-emerald-500/10' : 'border-white/10 bg-white/[0.03]'}`}>
                {todo.done ? <Check className="h-5 w-5 shrink-0 text-emerald-400" /> : <Circle className="h-5 w-5 shrink-0 text-slate-600" />}
                <span className={`flex-1 text-sm ${todo.done ? 'text-slate-400 line-through' : 'text-slate-100'}`}>{todo.label}</span>
                {todo.deadline && !todo.done && new Date(todo.deadline).getTime() > now && (
                  <span className="hidden text-xs text-amber-200 sm:inline">do {formatDateTime(todo.deadline)} ({relativeTime(todo.deadline, now)})</span>
                )}
                <ArrowRight className="h-4 w-4 shrink-0 text-slate-500" />
              </button>
            ))}
            {todos && !todos.length && <p className="text-sm text-slate-400">Na tym etapie nie masz zadań do wykonania.</p>}
            {!todos && <p className="text-sm text-slate-500">Wczytywanie...</p>}
          </div>
        )}
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <h2 className="flex items-center gap-2 font-bold text-white"><CalendarDays className="h-5 w-5 text-cyan-400" /> Harmonogram</h2>
          <ol className="mt-4">
            {EDITION_MILESTONES.map(({ key, label }, index) => {
              const value = edition[key];
              const next = index === nextIndex;
              const past = finished || Boolean(value && new Date(value).getTime() <= now);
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
          <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
            <div className="col-span-2 rounded-xl border border-white/10 bg-white/5 p-3"><dt className="text-xs text-slate-400">Miejsce</dt><dd className="font-bold text-white">{edition.location || 'nieustalone'}</dd></div>
            <div className="col-span-2 rounded-xl border border-white/10 bg-white/5 p-3"><dt className="text-xs text-slate-400">Limit wyświetleń</dt><dd className="font-bold text-white">{edition.views_limit ? edition.views_limit.toLocaleString('pl-PL') : 'brak'}</dd></div>
            <div className="col-span-2 rounded-xl border border-white/10 bg-white/5 p-3"><dt className="text-xs text-slate-400">Data wydania piosenki</dt><dd className="font-bold text-white">{formatDateRange(edition.song_release_from, edition.song_release_to)}</dd></div>
            <div className="rounded-xl border border-white/10 bg-white/5 p-3"><dt className="text-xs text-slate-400">Heaty</dt><dd className="font-bold text-white">{regularHeats.length || edition.heats_count}</dd></div>
            <div className="rounded-xl border border-white/10 bg-white/5 p-3"><dt className="text-xs text-slate-400">Awanse z heatu</dt><dd className="font-bold text-white">{QUALIFIERS_RULE_LABELS[edition.qualifiers_rule]}</dd></div>
            <div className="rounded-xl border border-white/10 bg-white/5 p-3"><dt className="text-xs text-slate-400">Bukmacherka</dt><dd className="font-bold text-white">{edition.bookmaker_published ? 'opublikowana' : edition.bookmaker_open ? 'otwarta' : 'zamknięta'}</dd></div>
            <div className="rounded-xl border border-white/10 bg-white/5 p-3"><dt className="text-xs text-slate-400">Etap</dt><dd className="font-bold text-white">{STATUS_LABELS[edition.status]}</dd></div>
          </dl>
        </Card>
      </div>
    </div>
  );
}
