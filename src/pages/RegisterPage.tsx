import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertTriangle, MailCheck, UserPlus } from 'lucide-react';
import { isSupabaseConfigured, supabase, supabaseConfigError } from '../lib/supabase';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';
import { CountryPicker } from '../components/CountryPicker';
import { HelpTip } from '../components/HelpTip';
import { Notice } from '../components/ui';
import type { countries } from '../types/database';

/** RPC może zwrócić bool, wiersz zaproszenia, tablicę wierszy lub obiekt { valid }. */
function isInviteValid(value: unknown): boolean {
  if (value == null || value === false) return false;
  if (value === true) return true;
  if (Array.isArray(value)) return value.length > 0 && isInviteValid(value[0]);
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    if ('valid' in record) return record.valid === true;
    if ('is_valid' in record) return record.is_valid === true;
    return true;
  }
  return Boolean(value);
}

const fieldClass = 'w-full rounded-xl border border-white/15 bg-slate-950/75 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none';

const COUNTRY_FACTS = [
  { title: 'Artysta może być skądkolwiek.', text: 'Nie musi pochodzić z Twojego kraju ani śpiewać w jego języku.' },
  { title: 'Nie daje przewagi.', text: 'Kraje trafiają do heatów w losowaniu, więc wybierz ten, który po prostu lubisz.' },
  { title: 'Jeden kraj, jedna osoba.', text: 'Na liście są tylko kraje, których nikt jeszcze nie reprezentuje.' },
  { title: 'Wybór jest na stałe.', text: 'Reprezentujesz ten sam kraj w każdej edycji i nie możesz go zmienić. W uzasadnionych przypadkach może to zrobić tylko admin.' },
];

export function RegisterPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const { registerWithInvite } = useAuthAndProfile();
  const [countryList, setCountryList] = useState<countries[]>([]);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [countryId, setCountryId] = useState('');
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [validating, setValidating] = useState(Boolean(token) && isSupabaseConfigured);
  const [submitting, setSubmitting] = useState(false);
  const [awaitingConfirmation, setAwaitingConfirmation] = useState(false);

  useEffect(() => {
    if (!token || !isSupabaseConfigured) return;
    let active = true;
    void (async () => {
      const validation = await supabase.rpc('validate_invite_token', { p_token: token });
      if (!active) return;
      if (validation.error || !isInviteValid(validation.data)) {
        setFatalError(validation.error?.message ?? 'Zaproszenie jest nieprawidłowe, wygasło lub zostało już wykorzystane.');
        setValidating(false);
        return;
      }
      const available = await supabase.rpc('get_available_countries');
      if (!active) return;
      if (available.error) {
        setFatalError(available.error.message);
      } else {
        const rows = (Array.isArray(available.data) ? available.data : []) as countries[];
        setCountryList([...rows].sort((a, b) => a.name.localeCompare(b.name, 'pl')));
      }
      setValidating(false);
    })();
    return () => { active = false; };
  }, [token]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (password.length < 8) return setError('Hasło musi mieć co najmniej 8 znaków.');
    if (password !== confirmPassword) return setError('Hasła nie są identyczne.');
    if (!displayName.trim()) return setError('Podaj nick.');
    if (!countryId) return setError('Wybierz kraj, który będziesz reprezentować.');

    setSubmitting(true);
    const result = await registerWithInvite({ token, email, password, displayName, countryId });
    setSubmitting(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    if (result.needsEmailConfirmation) setAwaitingConfirmation(true);
    // Przy aktywnej sesji AppGate sam przeniesie użytkownika na stronę główną.
  }

  const shell = (content: React.ReactNode) => (
    <div className="flex min-h-screen items-center justify-center bg-[#060814] p-4">{content}</div>
  );

  if (!isSupabaseConfigured) return shell(<Notice tone="warning">{supabaseConfigError}</Notice>);
  if (validating) return shell(<p className="text-sm text-slate-300">Sprawdzanie zaproszenia...</p>);

  if (!token || fatalError) {
    return shell(
      <div className="w-full max-w-md rounded-2xl border border-rose-500/35 bg-rose-500/10 p-6 text-rose-100">
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <h1 className="font-bold">Nie można ukończyć rejestracji</h1>
            <p className="mt-2 text-sm">{fatalError ?? 'Brak tokenu zaproszenia w linku.'}</p>
            <Link to="/" className="mt-4 inline-block text-sm font-bold underline">Przejdź do logowania</Link>
          </div>
        </div>
      </div>,
    );
  }

  if (awaitingConfirmation) {
    return shell(
      <div className="adsc-card w-full max-w-md space-y-3 rounded-3xl p-6 text-center">
        <MailCheck className="mx-auto h-10 w-10 text-emerald-300" />
        <h1 className="text-xl font-extrabold text-white">Potwierdź adres e-mail</h1>
        <p className="text-sm text-slate-300">Konto i profil zostały utworzone. Kliknij link wysłany na {email}, a następnie zaloguj się.</p>
        <Link to="/" className="inline-block text-sm font-bold text-cyan-300 underline">Przejdź do logowania</Link>
      </div>,
    );
  }

  return shell(
    <form onSubmit={submit} className="adsc-card adsc-glow-border w-full max-w-lg space-y-4 rounded-3xl p-6 sm:p-8" noValidate>
      <div className="flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-fuchsia-500 to-cyan-400 text-slate-950"><UserPlus className="h-5 w-5" /></div>
        <div>
          <p className="text-xs uppercase tracking-widest text-cyan-300">Zaproszenie ADSC</p>
          <h1 className="text-2xl font-extrabold text-white">Utwórz konto</h1>
        </div>
      </div>

      <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300">E-mail
        <input required type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)}
          placeholder="ty@example.com" className={`mt-1.5 ${fieldClass}`} />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300">Hasło
          <input required type="password" autoComplete="new-password" minLength={8} value={password}
            onChange={(event) => setPassword(event.target.value)} placeholder="min. 8 znaków" className={`mt-1.5 ${fieldClass}`} />
        </label>
        <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300">Powtórz hasło
          <input required type="password" autoComplete="new-password" minLength={8} value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)} className={`mt-1.5 ${fieldClass}`} />
        </label>
      </div>
      <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300">Nick
        <input required maxLength={40} value={displayName} onChange={(event) => setDisplayName(event.target.value)}
          className={`mt-1.5 ${fieldClass}`} />
      </label>
      <div>
        <div className="relative mb-1 flex items-center gap-1">
          <label htmlFor="register-country" className="text-xs font-semibold uppercase tracking-wider text-slate-300">Kraj (przypisany na stałe)</label>
          <HelpTip label="Co oznacza wybór kraju?">
            <strong className="block text-sm text-white">Kraj to tylko symbol</strong>
            <span className="mt-1 block">Pod jego flagą startujesz w konkursie, ale nie ogranicza Cię on w wyborze muzyki.</span>
            <span className="mt-2 block space-y-1.5">
              {COUNTRY_FACTS.map((fact) => (
                <span key={fact.title} className="block"><strong className="text-cyan-200">{fact.title}</strong> {fact.text}</span>
              ))}
            </span>
          </HelpTip>
        </div>
        <CountryPicker id="register-country" countryList={countryList} value={countryId} onChange={setCountryId} className={fieldClass} />
      </div>
      {!countryList.length && <Notice tone="warning">Brak wolnych krajów — skontaktuj się z administratorem.</Notice>}
      {error && <Notice tone="danger">{error}</Notice>}
      <button disabled={submitting || !countryList.length} type="submit"
        className="w-full rounded-xl bg-gradient-to-r from-fuchsia-500 to-cyan-500 px-4 py-3 text-sm font-bold text-white disabled:opacity-50">
        {submitting ? 'Tworzenie konta...' : 'Zarejestruj się'}
      </button>
      <p className="text-center text-xs text-slate-400">Masz już konto? <Link to="/" className="font-bold text-cyan-300 underline">Zaloguj się</Link></p>
    </form>,
  );
}
