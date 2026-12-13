import { useEffect, useState } from 'react';
import { BarChart3, Play } from 'lucide-react';
import { supabase } from '../lib/supabase';
import type { stat_queries } from '../types/database';

export function StatsPage() {
  const [queries, setQueries] = useState<stat_queries[]>([]);
  const [selected, setSelected] = useState<stat_queries | null>(null);
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    void supabase.from('stat_queries').select('*').eq('is_public', true).order('title').then(({ data, error }) => {
      if (error) setMessage(error.message);
      const list = (data ?? []) as unknown as stat_queries[];
      setQueries(list);
      setSelected(list[0] ?? null);
    });
  }, []);

  async function runQuery() {
    if (!selected) return;
    setMessage(null);
    setRows([]);
    const { data, error } = await supabase.rpc(selected.slug as never);
    if (error) {
      setMessage(error.message);
      return;
    }
    setRows((data ?? []) as Array<Record<string, unknown>>);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-extrabold text-white"><BarChart3 className="h-6 w-6 text-amber-400" /> Statystyki</h1>
        <p className="mt-1 text-sm text-slate-400">Publiczne raporty i zapytania statystyczne z Supabase.</p>
      </div>
      <div className="grid gap-4 lg:grid-cols-[250px_1fr]">
        <aside className="adsc-card h-fit rounded-2xl p-3">
          {queries.map((query) => (
            <button key={query.id} type="button" onClick={() => { setSelected(query); setRows([]); }}
              className={`w-full rounded-xl px-3 py-3 text-left ${selected?.id === query.id ? 'border border-amber-400/35 bg-amber-500/10' : 'text-slate-300 hover:bg-white/5'}`}>
              <div className="text-sm font-bold text-white">{query.title}</div>
              {query.description && <div className="mt-1 text-xs text-slate-400">{query.description}</div>}
            </button>
          ))}
          {!queries.length && <p className="p-3 text-sm text-slate-400">Brak publicznych zestawień.</p>}
        </aside>
        <section className="adsc-card overflow-hidden rounded-2xl">
          {selected ? (
            <>
              <div className="flex items-center justify-between gap-3 border-b border-white/10 p-4">
                <div><h2 className="font-bold text-white">{selected.title}</h2><code className="text-xs text-slate-400">{selected.slug}</code></div>
                <button type="button" onClick={() => void runQuery()} className="inline-flex items-center gap-2 rounded-xl border border-amber-400/30 bg-amber-500/15 px-3 py-2 text-xs font-bold text-amber-100">
                  <Play className="h-3.5 w-3.5" /> Uruchom
                </button>
              </div>
              {rows.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-white/10 bg-white/[0.03] text-slate-400">
                      <tr>{Object.keys(rows[0]).map((key) => <th key={key} className="px-3 py-2">{key}</th>)}</tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {rows.map((row, index) => <tr key={index}>{Object.values(row).map((value, i) => <td key={i} className="px-3 py-2 text-slate-200">{String(value ?? '')}</td>)}</tr>)}
                    </tbody>
                  </table>
                </div>
              ) : <p className="p-5 text-sm text-slate-400">Wyniki pojawią się po uruchomieniu raportu.</p>}
            </>
          ) : <p className="p-5 text-sm text-slate-400">Wybierz zestawienie.</p>}
        </section>
      </div>
      {message && <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-sm text-rose-200">{message}</div>}
    </div>
  );
}
