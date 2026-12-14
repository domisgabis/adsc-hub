import React, { useState } from 'react';
import { AlertTriangle, LogIn, Sparkles } from 'lucide-react';
import { isSupabaseConfigured, supabaseConfigError } from '../lib/supabase';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';

export function LoginPage() {
  const { signIn } = useAuthAndProfile();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!email.trim() || !password) {
      setError('Podaj adres e-mail oraz hasło.');
      return;
    }

    setSubmitting(true);
    const res = await signIn(email, password);
    setSubmitting(false);

    if (res.error) {
      setError(res.error);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[#060814]">
      <div className="w-full max-w-md adsc-card adsc-glow-border rounded-3xl p-6 sm:p-8 space-y-6">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-fuchsia-500 via-violet-500 to-cyan-400 font-black text-xl text-slate-950 shadow-lg shadow-fuchsia-500/25">
            A
          </div>
          <div>
            <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-widest text-cyan-300">
              <Sparkles className="h-3.5 w-3.5" /> ADSC Hub
            </span>
            <h1 className="text-2xl font-extrabold text-white">Logowanie</h1>
          </div>
        </div>

        <p className="text-xs sm:text-sm text-slate-400">
          Dostęp do platformy jest możliwy wyłącznie po zalogowaniu. Nowe konta zakłada się przez link zaproszenia od administratora.
        </p>

        {!isSupabaseConfigured && (
          <div className="rounded-xl border border-amber-400/40 bg-amber-500/10 p-3.5 text-xs text-amber-100 flex items-start gap-2.5">
            <AlertTriangle className="h-4 w-4 text-amber-300 shrink-0 mt-0.5" />
            <span>{supabaseConfigError}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="login-email"
              className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5"
            >
              E-mail
            </label>
            <input
              id="login-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="ty@example.com"
              className="w-full rounded-xl border border-white/15 bg-slate-950/75 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="login-password"
              className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5"
            >
              Hasło
            </label>
            <input
              id="login-password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full rounded-xl border border-white/15 bg-slate-950/75 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
            />
          </div>

          {error && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3.5 py-2.5 text-xs sm:text-sm text-rose-200">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || !isSupabaseConfigured}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-fuchsia-500 via-violet-500 to-cyan-500 px-4 py-3 text-sm font-bold text-white shadow-lg shadow-fuchsia-500/20 hover:opacity-95 disabled:opacity-45 transition cursor-pointer"
          >
            <LogIn className="h-4 w-4" />
            {submitting ? 'Logowanie...' : 'Zaloguj się'}
          </button>
        </form>
      </div>
    </div>
  );
}
