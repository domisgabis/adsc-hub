import { useEffect, useState } from 'react';
import { BarChart3 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { errorMessage } from '../lib/format';
import { Card, Loading, Notice } from '../components/ui';
import type { stat_queries } from '../types/database';

type Row = Record<string, unknown>;
type Result = { slug: string; rows: Row[] | null; error: string | null };

const RANK_COLORS = ['text-amber-300', 'text-slate-200', 'text-orange-300'];

/**
 * Publiczne statystyki. Zapytanie z public.stat_queries wykonuje RPC
 * run_stat_query (tylko do odczytu, z RLS oglądającego) — frontend przekazuje
 * wyłącznie slug, nigdy surowy SQL. Zestawienie wczytuje się po wybraniu.
 */
export function StatsPage() {
  const [queries, setQueries] = useState<stat_queries[] | null>(null);
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [results, setResults] = useState<Map<string, Result>>(new Map());
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    void supabase.from('stat_queries').select('*').eq('is_public', true).order('title').then(({ data, error }) => {
      if (error) setMessage(error.message);
      const list = data ?? [];
      setQueries(list);
      setSelectedSlug((current) => current ?? list[0]?.slug ?? null);
    });
  }, []);

  useEffect(() => {
    if (!selectedSlug || results.has(selectedSlug)) return;
    let active = true;
    void supabase.rpc('run_stat_query', { p_slug: selectedSlug }).then(({ data, error }) => {
      if (!active) return;
      const result: Result = error
        ? { slug: selectedSlug, rows: null, error: errorMessage(error) }
        : { slug: selectedSlug, rows: Array.isArray(data) ? (data as Row[]) : data == null ? [] : [{ wynik: data }], error: null };
      setResults((current) => new Map(current).set(selectedSlug, result));
    });
    return () => { active = false; };
  }, [results, selectedSlug]);

  const selected = queries?.find((query) => query.slug === selectedSlug) ?? null;
  const result = selectedSlug ? results.get(selectedSlug) : undefined;
  const rows = result?.rows ?? null;
  const columns = rows?.length ? Object.keys(rows[0]) : [];
  const numeric = new Set(columns.filter((key) => rows?.every((row) => row[key] == null || typeof row[key] === 'number')));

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
        <p className="mt-1 text-sm text-slate-400">Zestawienia z historii konkursu — liczone z opublikowanych wyników.</p>
      </div>
      {message && <Notice tone="danger">{message}</Notice>}
      {!queries ? <Loading /> : (
        <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
          <Card className="h-fit space-y-1 p-3">
            {queries.map((query) => (
              <button key={query.id} type="button" onClick={() => setSelectedSlug(query.slug)}
                className={`w-full rounded-xl px-3 py-3 text-left transition ${selectedSlug === query.slug ? 'border border-amber-400/35 bg-amber-500/10' : 'text-slate-300 hover:bg-white/5'}`}>
                <div className="text-sm font-bold text-white">{query.title}</div>
                {query.description && <div className="mt-1 text-xs text-slate-400">{query.description}</div>}
              </button>
            ))}
            {!queries.length && <p className="p-3 text-sm text-slate-400">Brak publicznych zestawień.</p>}
          </Card>
          <section className="adsc-card overflow-hidden rounded-2xl">
            {selected ? (
              <>
                <div className="border-b border-white/10 p-4">
                  <h2 className="font-bold text-white">{selected.title}</h2>
                  {selected.description && <p className="text-xs text-slate-400">{selected.description}</p>}
                </div>
                {!result ? <div className="p-5"><Loading label="Liczenie..." /></div>
                  : result.error ? <Notice tone="danger" className="m-4">Nie udało się wczytać zestawienia: {result.error}</Notice>
                    : rows && rows.length > 0 ? (
                      <div className="max-h-[70vh] overflow-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="sticky top-0 border-b border-white/10 bg-[#0f1530] text-slate-400">
                            <tr>{columns.map((key) => <th key={key} className={`whitespace-nowrap px-3 py-2 ${numeric.has(key) ? 'text-right' : ''}`}>{key}</th>)}</tr>
                          </thead>
                          <tbody className="divide-y divide-white/5">
                            {rows.map((row, index) => (
                              <tr key={index} className="hover:bg-white/[0.03]">
                                {columns.map((key, columnIndex) => {
                                  const isRank = columnIndex === 0 && key === '#';
                                  const rank = Number(row[key]);
                                  return (
                                    <td key={key} className={`px-3 py-2 ${numeric.has(key) ? 'text-right tabular-nums' : ''} ${isRank
                                      ? `w-10 font-extrabold ${RANK_COLORS[rank - 1] ?? 'text-slate-500'}`
                                      : columnIndex === 1 ? 'font-semibold text-white' : 'text-slate-200'}`}>
                                      {formatValue(row[key])}
                                    </td>
                                  );
                                })}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : <p className="p-5 text-sm text-slate-400">Zestawienie nie zwróciło danych.</p>}
              </>
            ) : <p className="p-5 text-sm text-slate-400">Wybierz zestawienie.</p>}
          </section>
        </div>
      )}
    </div>
  );
}
