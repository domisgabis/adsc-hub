import { useCallback, useState } from 'react';
import { ListChecks } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLoad } from '../hooks/useLoad';
import { Card, FeedbackNotice, type Feedback } from './ui';
import type { todo_types } from '../types/database';

/** Ustawienia profilu: które rodzaje zadań mają trafiać na listę „Do zrobienia”. */
export function TodoPreferences({ userId }: { userId: string }) {
  const [types, setTypes] = useState<todo_types[] | null>(null);
  const [chosen, setChosen] = useState<Map<number, boolean>>(new Map());
  const [savingId, setSavingId] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);

  const load = useCallback(async () => {
    const [{ data: typeRows, error }, { data: preferences, error: preferencesError }] = await Promise.all([
      supabase.from('todo_types').select('*').eq('enabled', true).order('sort_order').order('id'),
      supabase.from('todo_preferences').select('*').eq('user_id', userId),
    ]);
    const failed = error ?? preferencesError;
    if (failed) setFeedback({ tone: 'danger', text: `Nie wczytano zadań: ${failed.message}` });
    setTypes(failed ? [] : typeRows ?? []);
    setChosen(new Map((preferences ?? []).map((row) => [row.todo_type_id, row.enabled])));
  }, [userId]);
  useLoad(load);

  async function toggle(type: todo_types, enabled: boolean) {
    setSavingId(type.id);
    setFeedback(null);
    const { error } = await supabase.from('todo_preferences')
      .upsert({ user_id: userId, todo_type_id: type.id, enabled }, { onConflict: 'user_id,todo_type_id' });
    setSavingId(null);
    if (error) return setFeedback({ tone: 'danger', text: `Błąd zapisu: ${error.message}` });
    setChosen((current) => new Map(current).set(type.id, enabled));
  }

  return (
    <Card className="space-y-3">
      <h2 className="flex items-center gap-2 font-bold text-white"><ListChecks className="h-4 w-4 text-cyan-400" /> Moje zadania</h2>
      <p className="text-xs text-slate-400">Zaznacz, które zadania mają się pojawiać na liście „Do zrobienia” na stronie głównej. Zmiany zapisują się od razu.</p>
      <FeedbackNotice feedback={feedback} />
      {!types ? <p className="text-sm text-slate-500">Wczytywanie...</p> : (
        <div className="grid gap-1.5 sm:grid-cols-2">
          {types.map((type) => (
            <label key={type.id} className="flex cursor-pointer items-center gap-3 rounded-lg bg-white/5 px-3 py-2.5 text-sm text-slate-200 hover:bg-white/[0.08]">
              <input type="checkbox" className="h-4 w-4 shrink-0 accent-cyan-500" disabled={savingId === type.id}
                checked={chosen.get(type.id) ?? type.default_on} onChange={(event) => void toggle(type, event.target.checked)} />
              {type.name}
            </label>
          ))}
          {!types.length && !feedback && <p className="text-sm text-slate-500">Nie ma teraz żadnych rodzajów zadań.</p>}
        </div>
      )}
    </Card>
  );
}
