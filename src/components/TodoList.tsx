import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Clock3, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLoad } from '../hooks/useLoad';
import { editionName, formatDateTime } from '../lib/format';
import { relativeTime } from '../lib/editionStage';
import { todoHref, todoKey } from '../lib/todos';
import { Notice } from './ui';
import type { my_todo } from '../types/database';

const URGENT_MS = 24 * 3600 * 1000;

/** Zadania uczestnika: termin i strzałka po prawej, krzyżyk usuwa zadanie z listy. */
export function TodoList({ now }: { now: number }) {
  const [todos, setTodos] = useState<my_todo[] | null>(null);
  const [removed, setRemoved] = useState<my_todo | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error: loadError } = await supabase.rpc('get_my_todos');
    if (loadError) setError(`Nie udało się wczytać zadań: ${loadError.message}`);
    setTodos(data ?? []);
  }, []);
  useLoad(load);

  async function dismiss(todo: my_todo) {
    setError(null);
    const { error: saveError } = await supabase.from('todo_dismissals')
      .insert({ todo_type_id: todo.todo_type_id, edition_id: todo.edition_id, ref_id: todo.ref_id });
    if (saveError) return setError(`Nie usunięto zadania: ${saveError.message}`);
    setTodos((current) => current?.filter((item) => todoKey(item) !== todoKey(todo)) ?? null);
    setRemoved(todo);
  }

  async function restore(todo: my_todo) {
    setError(null);
    const { error: saveError } = await supabase.from('todo_dismissals').delete()
      .eq('todo_type_id', todo.todo_type_id).eq('edition_id', todo.edition_id).eq('ref_id', todo.ref_id);
    if (saveError) return setError(`Nie przywrócono zadania: ${saveError.message}`);
    setRemoved(null);
    await load();
  }

  if (!todos) return <p className="text-sm text-slate-500">Wczytywanie...</p>;

  const visible = todos.filter((todo) => !todo.deadline || new Date(todo.deadline).getTime() > now);
  const manyEditions = new Set(visible.map((todo) => todo.edition_id)).size > 1;

  return (
    <div className="space-y-2">
      {error && <Notice tone="danger">{error}</Notice>}
      {visible.map((todo) => {
        const href = todoHref(todo);
        const urgent = todo.deadline != null && new Date(todo.deadline).getTime() - now < URGENT_MS;
        const className = 'flex min-w-0 flex-1 items-center gap-3 rounded-l-xl py-3 pl-4 pr-2 transition hover:bg-white/[0.06]';
        const content = (
          <>
            <span className="min-w-0 flex-1 text-sm font-semibold text-slate-100">
              {todo.title}
              {manyEditions && <span className="block text-xs font-normal text-slate-500">{editionName(todo.edition_number)}</span>}
            </span>
            {todo.deadline && (
              <span className={`shrink-0 text-right text-xs ${urgent ? 'text-amber-300' : 'text-slate-400'}`}>
                <span className="flex items-center justify-end gap-1 font-semibold"><Clock3 className="h-3.5 w-3.5" />{relativeTime(todo.deadline, now)}</span>
                <span className="block text-[11px] opacity-80">do {formatDateTime(todo.deadline)}</span>
              </span>
            )}
            <ArrowRight className="h-4 w-4 shrink-0 text-cyan-300" />
          </>
        );
        return (
          <div key={todoKey(todo)} className="flex items-stretch rounded-xl border border-white/10 bg-white/[0.03]">
            {href.startsWith('/')
              ? <Link to={href} className={className}>{content}</Link>
              : <a href={href} target="_blank" rel="noreferrer" className={className}>{content}</a>}
            <button type="button" onClick={() => void dismiss(todo)} aria-label={`Usuń zadanie: ${todo.title}`} title="Usuń z listy"
              className="shrink-0 rounded-r-xl border-l border-white/10 px-3 text-slate-500 transition hover:bg-rose-500/10 hover:text-rose-200">
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}
      {!visible.length && !error && <p className="text-sm text-slate-400">Nie masz teraz zadań do wykonania.</p>}
      {removed && (
        <p className="flex flex-wrap items-center gap-2 text-xs text-slate-400" role="status">
          Usunięto „{removed.title}”.
          <button type="button" onClick={() => void restore(removed)} className="font-bold text-cyan-300 hover:text-cyan-100">Cofnij</button>
        </p>
      )}
    </div>
  );
}
