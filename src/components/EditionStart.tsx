import { useEffect, useState } from 'react';
import { ArrowRight, CalendarDays, Check, Circle, Clock3 } from 'lucide-react';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';
import { useNow } from '../hooks/useNow';
import { loadEditionTodos, relativeTime, STAGE_DESCRIPTIONS, stageDeadline, type EditionTab, type EditionTodo } from '../lib/editionStage';
import { formatDateTime, QUALIFIERS_RULE_LABELS, STATUS_LABELS } from '../lib/format';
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
  const schedule = [
    ['Zgłoszenia — otwarcie', edition.submissions_opens_at],
    ['Zgłoszenia — zamknięcie', edition.submissions_closes_at],
    ['Heaty — start głosowania', edition.heats_voting_opens_at],
    ['Heaty — koniec głosowania', edition.heats_voting_closes_at],
    ['Finał — start głosowania', edition.final_voting_opens_at],
    ['Finał — koniec głosowania', edition.final_voting_closes_at],
    ['Publikacja wyników', edition.results_published_at],
  ] as const;
  const nextIndex = schedule.findIndex(([, value]) => value && new Date(value).getTime() > now);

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
          <div className="mt-3 divide-y divide-white/5">
            {schedule.map(([label, value], index) => {
              const past = value && new Date(value).getTime() <= now;
              return (
                <div key={label} className={`flex items-center justify-between gap-4 py-2.5 text-sm ${index === nextIndex ? 'text-cyan-100' : ''}`}>
                  <span className={past ? 'text-slate-500' : 'text-slate-300'}>{index === nextIndex && '▶ '}{label}</span>
                  <span className={`text-right ${past ? 'text-slate-500' : 'text-slate-300'}`}>{formatDateTime(value)}</span>
                </div>
              );
            })}
          </div>
        </Card>
        <Card>
          <h2 className="font-bold text-white">Szczegóły</h2>
          <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
            <div className="col-span-2 rounded-xl border border-white/10 bg-white/5 p-3"><dt className="text-xs text-slate-400">Miejsce</dt><dd className="font-bold text-white">{edition.location || 'nieustalone'}</dd></div>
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
