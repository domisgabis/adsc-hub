import { useEffect, useState } from 'react';
import { BarChart3, Play } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { buttonClass } from '../lib/styles';
import { Card, Notice } from '../components/ui';
import type { stat_queries } from '../types/database';

/**
 * Publiczne statystyki. Zapytanie z public.stat_queries wykonuje RPC
 * run_stat_query (tylko do odczytu, z RLS oglądającego) — frontend przekazuje
 * wyłącznie slug, nigdy surowy SQL.
 */
export function StatsPage() {
  const [queries, setQueries] = useState<stat_queries[]>([]);
  const [selected, setSelected] = useState<stat_queries | null>(null);
  const [rows, setRows] = useState<Array<Record<string, unknown>> | null>(null);
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    void supabase.from('stat_queries').select('*').eq('is_public', true).order('title').then(({ data, error }) => {
      if (error) setMessage(error.message);
      const list = data ?? [];
      setQueries(list);
      setSelected(list[0] ?? null);
    });
  }, []);

  async function runQuery() {
    if (!selected) return;
    setMessage(null);
    setRunning(true);
    const { data, error } = await supabase.rpc('run_stat_query', { p_slug: selected.slug });
    setRunning(false);
    if (error) {
      setMessage(`Nie udało się uruchomić raportu „${selected.title}”: ${error.message}`);
      setRows(null);
      return;
    }
    setRows(Array.isArray(data) ? (data as Array<Record<string, unknown>>) : data == null ? [] : [{ wynik: data }]);
  }

  const formatValue = (value: unknown) => {
    if (value == null) return '—';
    if (typeof value === 'number') return value.toLocaleString('pl-PL');
    if (typeof value === 'object') return JSON.stringify(value);
    return String(value);
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-extrabold text-white"><BarChart3 className="h-6 w-6 text-amber-400" /> Statystyki</h1>
        <p className="mt-1 text-sm text-slate-400">Zestawienia z historii konkursu.</p>
      </div>
      <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
        <Card className="h-fit space-y-1 p-3">
          {queries.map((query) => (
            <button key={query.id} type="button" onClick={() => { setSelected(query); setRows(null); }}
              className={`w-full rounded-xl px-3 py-3 text-left ${selected?.id === query.id ? 'border border-amber-400/35 bg-amber-500/10' : 'text-slate-300 hover:bg-white/5'}`}>
              <div className="text-sm font-bold text-white">{query.title}</div>
              {query.description && <div className="mt-1 text-xs text-slate-400">{query.description}</div>}
            </button>
          ))}
          {!queries.length && <p className="p-3 text-sm text-slate-400">Brak publicznych zestawień.</p>}
        </Card>
        <section className="adsc-card overflow-hidden rounded-2xl">
          {selected ? (
            <>
              <div className="flex items-center justify-between gap-3 border-b border-white/10 p-4">
                <div><h2 className="font-bold text-white">{selected.title}</h2>{selected.description && <p className="text-xs text-slate-400">{selected.description}</p>}</div>
                <button type="button" disabled={running} onClick={() => void runQuery()} className={buttonClass.accent}>
                  <Play className="h-3.5 w-3.5" /> {running ? 'Liczenie...' : 'Pokaż'}
                </button>
              </div>
              {rows && rows.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-white/10 bg-white/[0.03] text-slate-400">
                      <tr>{Object.keys(rows[0]).map((key) => <th key={key} className="px-3 py-2">{key}</th>)}</tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {rows.map((row, index) => <tr key={index}>{Object.keys(rows[0]).map((key) => <td key={key} className="px-3 py-2 text-slate-200">{formatValue(row[key])}</td>)}</tr>)}
                    </tbody>
                  </table>
                </div>
              ) : <p className="p-5 text-sm text-slate-400">{rows ? 'Zestawienie nie zwróciło danych.' : 'Kliknij „Pokaż”, aby wyświetlić zestawienie.'}</p>}
            </>
          ) : <p className="p-5 text-sm text-slate-400">Wybierz zestawienie.</p>}
        </section>
      </div>
      {message && <Notice tone="danger">{message}</Notice>}
    </div>
  );
}
