import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, UserPlus } from 'lucide-react';
import { supabase } from '../lib/supabase';
import type { countries } from '../types/database';

export function RegisterPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const navigate = useNavigate();
  const [countries, setCountries] = useState<countries[]>([]);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [countryId, setCountryId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [validating, setValidating] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      setValidating(true);
      setError(null);
      if (!token) {
        setError('Brak tokenu zaproszenia.');
        setValidating(false);
        return;
      }
      const validation = await supabase.rpc('validate_invite_token', { p_token: token });
      if (!active) return;
      if (validation.error) {
        setError(validation.error.message);
        setValidating(false);
        return;
      }
      const value = validation.data as unknown;
      if (value === false || (Array.isArray(value) && value.length === 0)) {
        setError('Zaproszenie jest nieprawidłowe, wygasłe lub zostało już wykorzystane.');
        setValidating(false);
        return;
      }

      const available = await supabase.rpc('get_available_countries');
      if (!active) return;
      if (available.error) {
        setError(available.error.message);
        setValidating(false);
        return;
      }
      setCountries((available.data ?? []) as unknown as countries[]);
      setValidating(false);
    })();
    return () => { active = false; };
  }, [token]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (password !== confirmPassword) {
      setError('Hasła nie są identyczne.');
      return;
    }
    if (!displayName.trim() || !countryId) {
      setError('Podaj nick i wybierz kraj.');
      return;
    }
    setSubmitting(true);
    const signUp = await supabase.auth.signUp({
      email: email.trim(),
      password,
    });
    if (signUp.error || !signUp.data.user) {
      setError(signUp.error?.message ?? 'Nie udało się utworzyć konta.');
      setSubmitting(false);
      return;
    }
    const completion = await supabase.rpc('complete_invited_registration', {
      p_token: token,
      p_user_id: signUp.data.user.id,
      p_display_name: displayName.trim(),
      p_country_id: Number(countryId),
    });
    setSubmitting(false);
    if (completion.error) {
      setError(completion.error.message);
      return;
    }
    navigate('/', { replace: true });
  }

  if (validating) {
    return <div className="min-h-screen flex items-center justify-center text-sm text-slate-300">Sprawdzanie zaproszenia...</div>;
  }
  if (error && !countries.length) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl border border-rose-500/35 bg-rose-500/10 p-6 text-rose-100">
          <div className="flex items-start gap-3"><AlertTriangle className="mt-0.5 h-5 w-5" /><div><h1 className="font-bold">Nie można ukończyć rejestracji</h1><p className="mt-2 text-sm">{error}</p></div></div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <form onSubmit={submit} className="w-full max-w-lg adsc-card adsc-glow-border rounded-3xl p-6 sm:p-8 space-y-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-fuchsia-500 to-cyan-400 text-slate-950"><UserPlus className="h-5 w-5" /></div>
          <div><p className="text-xs uppercase tracking-widest text-cyan-300">Zaproszenie ADSC</p><h1 className="text-2xl font-extrabold text-white">Utwórz konto</h1></div>
        </div>
        <input required type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="E-mail"
          className="w-full rounded-xl border border-white/15 bg-slate-950/75 px-3.5 py-2.5 text-sm" />
        <div className="grid gap-3 sm:grid-cols-2">
          <input required type="password" minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Hasło"
            className="rounded-xl border border-white/15 bg-slate-950/75 px-3.5 py-2.5 text-sm" />
          <input required type="password" minLength={8} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} placeholder="Potwierdź hasło"
            className="rounded-xl border border-white/15 bg-slate-950/75 px-3.5 py-2.5 text-sm" />
        </div>
        <input required value={displayName} onChange={(event) => setDisplayName(event.target.value)} placeholder="Nick"
          className="w-full rounded-xl border border-white/15 bg-slate-950/75 px-3.5 py-2.5 text-sm" />
        <select required value={countryId} onChange={(event) => setCountryId(event.target.value)}
          className="w-full rounded-xl border border-white/15 bg-slate-950 px-3.5 py-2.5 text-sm">
          <option value="">Wybierz jeszcze wolny kraj</option>
          {countries.map((country) => (
            <option key={country.id} value={country.id}>{country.flag_url ? '• ' : ''}{country.name} ({country.code})</option>
          ))}
        </select>
        {error && <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-sm text-rose-200">{error}</div>}
        <button disabled={submitting} type="submit" className="w-full rounded-xl bg-gradient-to-r from-fuchsia-500 to-cyan-500 px-4 py-3 text-sm font-bold">
          {submitting ? 'Tworzenie konta...' : 'Zarejestruj się'}
        </button>
      </form>
    </div>
  );
}
