import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Database, RefreshCw, XCircle } from 'lucide-react';
import { isSupabaseConfigured, supabase, supabaseConfigError } from '../lib/supabase';

interface CountryPreview {
  id: string;
  code: string;
  name: string;
}

type ConnectionState =
  | { status: 'missing_env'; message: string }
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'connected'; countries: CountryPreview[] };

async function fetchCountriesPreview(): Promise<ConnectionState> {
  if (!isSupabaseConfigured) {
    return {
      status: 'missing_env',
      message:
        supabaseConfigError ??
        'Brak zmiennych środowiskowych VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY.',
    };
  }

  const { data, error } = await supabase
    .from('countries')
    .select('id, code, name')
    .limit(5);

  if (error) {
    return {
      status: 'error',
      message: error.message,
    };
  }

  return {
    status: 'connected',
    countries: (data ?? []) as CountryPreview[],
  };
}

export function HomePage() {
  const [connState, setConnState] = useState<ConnectionState>(() =>
    isSupabaseConfigured
      ? { status: 'loading' }
      : {
          status: 'missing_env',
          message:
            supabaseConfigError ??
            'Brak zmiennych środowiskowych VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY.',
        }
  );

  const runConnectionTest = useCallback(async () => {
    const next = await fetchCountriesPreview();
    setConnState(next);
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      const next = await fetchCountriesPreview();
      if (active) {
        setConnState(next);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="space-y-6">
      <section className="adsc-card adsc-glow-border rounded-2xl p-6 sm:p-8 space-y-2">
        <span className="inline-flex items-center rounded-full border border-cyan-400/35 bg-cyan-500/15 px-3 py-1 text-xs font-semibold text-cyan-200">
          Etap 0 — Konfiguracja bazowa
        </span>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-white">
          ADSC Hub — Szkic aplikacji SPA
        </h1>
        <p className="text-sm text-slate-300 max-w-2xl">
          Fundament aplikacji pod GitHub Pages (`HashRouter`, względne ścieżki `base: &apos;./&apos;`)
          oraz typowane połączenie z bazą PostgreSQL w Supabase.
        </p>
      </section>

      {/* Diagnostyczny blok połączenia z Supabase */}
      <section className="adsc-card rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Database className="h-5 w-5 text-cyan-400" />
            <h2 className="text-lg font-bold text-white">Status połączenia z Supabase</h2>
          </div>

          <button
            type="button"
            onClick={() => {
              setConnState({ status: 'loading' });
              void runConnectionTest();
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/10 transition cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${connState.status === 'loading' ? 'animate-spin' : ''}`} />
            Sprawdź ponownie
          </button>
        </div>

        {connState.status === 'loading' && (
          <div className="rounded-xl border border-white/10 bg-white/5 p-4 text-sm text-slate-300">
            Łączenie z Supabase i pobieranie próbki z tabeli <code className="text-cyan-300">countries</code>...
          </div>
        )}

        {connState.status === 'missing_env' && (
          <div className="rounded-xl border border-amber-400/40 bg-amber-500/10 p-4 text-sm text-amber-100 flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-amber-300 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="font-bold">Wymagane uzupełnienie konfiguracji (.env.local / .env)</div>
              <p className="text-xs text-amber-100/90">{connState.message}</p>
            </div>
          </div>
        )}

        {connState.status === 'error' && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 p-4 text-sm text-rose-100 flex items-start gap-3">
            <XCircle className="h-5 w-5 text-rose-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="font-bold">Błąd zapytania do bazy Supabase</div>
              <p className="text-xs font-mono text-rose-200">{connState.message}</p>
              <p className="text-xs text-rose-100/80">
                Sprawdź poprawność kluczy w <code>.env.local</code>, istnienie tabeli{' '}
                <code>public.countries</code> oraz polityki RLS dla roli <code>anon</code>.
              </p>
            </div>
          </div>
        )}

        {connState.status === 'connected' && (
          <div className="space-y-3">
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/15 p-4 text-sm text-emerald-100 flex items-start gap-3">
              <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <div className="font-bold">Połączenie z Supabase działa poprawnie</div>
                <p className="text-xs text-emerald-100/85 mt-0.5">
                  Zapytanie <code>from(&apos;countries&apos;).select(&apos;id, code, name&apos;).limit(5)</code>{' '}
                  zwróciło {connState.countries.length} rekord(ów).
                </p>
              </div>
            </div>

            {connState.countries.length > 0 ? (
              <div className="overflow-x-auto rounded-xl border border-white/10">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-white/10 bg-white/[0.03] uppercase text-slate-400">
                    <tr>
                      <th className="px-3 py-2">Kod</th>
                      <th className="px-3 py-2">Nazwa kraju</th>
                      <th className="px-3 py-2 font-mono">ID</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {connState.countries.map((c) => (
                      <tr key={c.id}>
                        <td className="px-3 py-2 font-mono font-bold text-cyan-300">{c.code}</td>
                        <td className="px-3 py-2 text-white">{c.name}</td>
                        <td className="px-3 py-2 font-mono text-slate-400">{c.id}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-3 text-xs text-amber-100">
                Połączenie działa, ale tabela <code>countries</code> jest obecnie pusta (lub polityka RLS blokuje odczyt dla niezalogowanych użytkowników).
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
