import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Copy, ExternalLink, KeyRound, Search, ShieldBan, UserPlus, Users } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';
import { useNow } from '../hooks/useNow';
import { banScopeLabel, buildEntryViews, loadEditionsMap, type EntryView } from '../lib/data';
import { editionName, formatDateTime, ROLE_LABELS, roleLabel } from '../lib/format';
import { buttonClass, inputClass, selectClass } from '../lib/styles';
import { Card, Flag, FeedbackNotice, Loading, Modal, type Feedback } from '../components/ui';
import { CountryBlacklist } from '../components/CountryBlacklist';
import { EntryHistory } from '../components/EntryHistory';
import { loadWinnersForEntries } from '../lib/results';
import { SYSTEM_ROLE_VALUES, type countries, type editions, type invites, type profiles, type UserRole } from '../types/database';

type ProfileRow = profiles & { country: countries | null };

const appLink = () => `${window.location.origin}${window.location.pathname}`;
const inviteLink = (token: string) => `${appLink()}#/register?token=${token}`;

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Sortowanie: alfabetycznie po kraju, użytkownicy bez kraju na końcu. */
function byCountry(a: ProfileRow, b: ProfileRow): number {
  if (!a.country !== !b.country) return a.country ? -1 : 1;
  return (a.country?.name ?? '').localeCompare(b.country?.name ?? '', 'pl')
    || (a.display_name ?? '').localeCompare(b.display_name ?? '', 'pl');
}

export function UsersManagementPage() {
  const now = useNow(60000);
  const [profileRows, setProfileRows] = useState<ProfileRow[] | null>(null);
  const [countryRows, setCountryRows] = useState<countries[]>([]);
  const [inviteRows, setInviteRows] = useState<invites[]>([]);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [query, setQuery] = useState('');
  const [inviteRole, setInviteRole] = useState<UserRole | ''>('');
  const [inviteDays, setInviteDays] = useState(7);

  useEffect(() => {
    void (async () => {
      const [profileResult, countryResult, inviteResult] = await Promise.all([
        supabase.from('profiles').select('*').order('display_name'),
        supabase.from('countries').select('*'),
        supabase.from('invites').select('*').gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }),
      ]);
      const error = profileResult.error ?? countryResult.error ?? inviteResult.error;
      if (error) setFeedback({ tone: 'danger', text: error.message });
      const countryMap = new Map((countryResult.data ?? []).map((country) => [country.id, country]));
      setProfileRows((profileResult.data ?? []).map((item) => ({ ...item, country: item.country_id ? countryMap.get(item.country_id) ?? null : null })));
      setCountryRows(countryResult.data ?? []);
      setInviteRows(inviteResult.data ?? []);
    })();
  }, []);

  async function createInvite() {
    setFeedback(null);
    const token = Array.from(crypto.getRandomValues(new Uint8Array(24)), (byte) => byte.toString(16).padStart(2, '0')).join('');
    const { data, error } = await supabase.from('invites').insert({
      token,
      role: inviteRole || null,
      expires_at: new Date(Date.now() + inviteDays * 86400000).toISOString(),
    }).select('*').single();
    if (error || !data) return setFeedback({ tone: 'danger', text: error?.message ?? 'Nie utworzono zaproszenia.' });
    setInviteRows((items) => [data, ...items]);
    const link = inviteLink(token);
    setFeedback(await copy(link)
      ? { tone: 'success', text: `Zaproszenie${inviteRole ? ` (rola: ${ROLE_LABELS[inviteRole]})` : ''} utworzone — link skopiowany do schowka.` }
      : { tone: 'info', text: `Zaproszenie utworzone: ${link}` });
  }

  async function revokeInvite(invite: invites) {
    if (!window.confirm('Unieważnić to zaproszenie? Link przestanie działać.')) return;
    const { error } = await supabase.from('invites').delete().eq('id', invite.id);
    if (error) setFeedback({ tone: 'danger', text: error.message });
    else setInviteRows((items) => items.filter((item) => item.id !== invite.id));
  }

  if (!profileRows) return <Loading label="Wczytywanie użytkowników..." />;

  // Wykorzystane zaproszenia są usuwane z bazy — pokazujemy tylko ważne.
  const shownInvites = inviteRows.filter((invite) => new Date(invite.expires_at).getTime() > now);
  const term = query.trim().toLowerCase();
  const shownProfiles = profileRows.filter((item) => !term
    || (item.display_name ?? '').toLowerCase().includes(term)
    || (item.country?.name ?? '').toLowerCase().includes(term)).sort(byCountry);

  return (
    <div className="space-y-5">
      <Card className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="flex items-center gap-2 text-2xl font-extrabold text-white"><Users className="h-6 w-6 text-cyan-400" /> Użytkownicy</h1>
          <div className="flex flex-wrap items-center gap-2">
            <select value={inviteRole} onChange={(event) => setInviteRole(event.target.value as UserRole | '')} className={selectClass} aria-label="Rola z zaproszenia">
              <option value="">Uczestnik</option>
              {SYSTEM_ROLE_VALUES.map((role) => <option key={role} value={role}>{ROLE_LABELS[role]}</option>)}
            </select>
            <select value={inviteDays} onChange={(event) => setInviteDays(Number(event.target.value))} className={selectClass} aria-label="Ważność zaproszenia">
              {[1, 3, 7, 14, 30].map((days) => <option key={days} value={days}>ważne {days} dni</option>)}
            </select>
            <button type="button" onClick={() => void createInvite()} className={buttonClass.accent}>
              <UserPlus className="h-4 w-4" /> Zaproś nowego uczestnika
            </button>
          </div>
        </div>
        <FeedbackNotice feedback={feedback} />
      </Card>

      <Card className="space-y-2">
        <h2 className="font-bold text-white">Aktywne zaproszenia</h2>
        <div className="divide-y divide-white/5">
          {shownInvites.map((invite) => (
            <div key={invite.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <div className="text-xs font-bold text-emerald-300">
                  {roleLabel(invite.role)} <span className="font-normal text-slate-500">• ważne do {formatDateTime(invite.expires_at)}</span>
                </div>
                <div className="mt-1 max-w-[560px] truncate font-mono text-[11px] text-slate-500">{inviteLink(invite.token)}</div>
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => void copy(inviteLink(invite.token)).then((ok) => setFeedback(ok ? { tone: 'success', text: 'Link skopiowany.' } : { tone: 'warning', text: 'Nie udało się skopiować linku.' }))}
                  className={buttonClass.ghost}><Copy className="h-3.5 w-3.5" /> Kopiuj</button>
                <button type="button" onClick={() => void revokeInvite(invite)} className={buttonClass.danger}>Unieważnij</button>
              </div>
            </div>
          ))}
          {!shownInvites.length && <p className="py-3 text-sm text-slate-400">Brak aktywnych zaproszeń.</p>}
        </div>
      </Card>

      {countryRows.length > 0 && <CountryBlacklist initialCountries={countryRows} />}

      <Card className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-bold text-white">Uczestnicy <span className="font-normal text-slate-500">({shownProfiles.length})</span></h2>
          <div className="relative w-full max-w-sm">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Szukaj po nicku lub kraju" className={`w-full pl-9 ${inputClass}`} />
          </div>
        </div>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {shownProfiles.map((item) => {
            const ban = banScopeLabel(item, editionName);
            return (
              <Link key={item.id} to={`/management/users/${item.id}`}
                className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 transition hover:border-cyan-400/40 hover:bg-white/10">
                <Flag country={item.country} className="h-8 w-11" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-bold text-white">{item.country?.name ?? 'Brak kraju'}</div>
                  <div className="truncate text-xs text-slate-400">{item.display_name || 'bez nicku'}</div>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  {item.role && <span className="rounded-full border border-fuchsia-400/30 bg-fuchsia-500/10 px-2 py-0.5 text-[10px] font-bold text-fuchsia-200">{roleLabel(item.role)}</span>}
                  {ban && <span className="rounded-full border border-rose-500/35 bg-rose-500/10 px-2 py-0.5 text-[10px] font-bold text-rose-200">ban {ban}</span>}
                </div>
              </Link>
            );
          })}
        </div>
        {!shownProfiles.length && <p className="text-sm text-slate-400">Brak użytkowników.</p>}
      </Card>
    </div>
  );
}

export function UserDetailPage() {
  const { userId } = useParams();
  const { profile: me } = useAuthAndProfile();
  const [userProfile, setUserProfile] = useState<profiles | null>(null);
  const [countryList, setCountryList] = useState<countries[]>([]);
  const [takenCountries, setTakenCountries] = useState<Set<number>>(new Set());
  const [entryList, setEntryList] = useState<EntryView[]>([]);
  const [editionMap, setEditionMap] = useState<Map<number, editions>>(new Map());
  const [winnerIds, setWinnerIds] = useState<Set<number> | undefined>(undefined);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [draft, setDraft] = useState({ display_name: '', banned_until: '', ban_reason: '', ban_permanent: false });
  const [credentials, setCredentials] = useState<{ email: string; password: string } | null>(null);
  const [resetting, setResetting] = useState(false);

  useEffect(() => {
    if (!userId) return;
    void (async () => {
      const [{ data: profileData }, { data: entryData }, { data: countryRows }, { data: takenRows }] = await Promise.all([
        supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
        supabase.from('entries').select('*').eq('user_id', userId),
        supabase.from('countries').select('*').order('name'),
        supabase.from('profiles').select('country_id').neq('id', userId),
      ]);
      setUserProfile(profileData ?? null);
      if (profileData) {
        setDraft({
          display_name: profileData.display_name ?? '',
          banned_until: profileData.banned_until_edition_number?.toString() ?? '',
          ban_reason: profileData.ban_reason ?? '',
          ban_permanent: profileData.ban_permanent,
        });
      }
      setCountryList(countryRows ?? []);
      setTakenCountries(new Set((takenRows ?? []).map((row) => row.country_id).filter((id): id is number => id != null)));
      const views = await buildEntryViews(entryData ?? []);
      const map = await loadEditionsMap(views.map((entry) => entry.edition_id));
      setEditionMap(map);
      setEntryList(views.sort((a, b) => (map.get(b.edition_id)?.edition_number ?? 0) - (map.get(a.edition_id)?.edition_number ?? 0)));
      // Zwycięzców liczymy osobno (wyniki finałów) — historia pokazuje się od razu.
      setWinnerIds(undefined);
      setWinnerIds(await loadWinnersForEntries(views, map));
    })();
  }, [userId]);

  async function update(patch: Partial<profiles>, success: string) {
    if (!userProfile) return;
    setFeedback(null);
    const { error } = await supabase.from('profiles').update(patch).eq('id', userProfile.id);
    if (error) setFeedback({ tone: 'danger', text: error.message });
    else {
      setUserProfile({ ...userProfile, ...patch });
      setFeedback({ tone: 'success', text: success });
    }
  }

  async function resetCredentials() {
    if (!userProfile) return;
    if (!window.confirm(`Wygenerować nowe hasło dla ${userProfile.display_name || 'tego użytkownika'}? Dotychczasowe hasło przestanie działać, a użytkownik zostanie wylogowany ze wszystkich urządzeń.`)) return;
    setFeedback(null);
    setResetting(true);
    const { data, error } = await supabase.rpc('admin_reset_user_password', { p_user_id: userProfile.id });
    setResetting(false);
    const row = Array.isArray(data) ? data[0] : null;
    if (error || !row) return setFeedback({ tone: 'danger', text: error?.message ?? 'Nie udało się zresetować danych logowania.' });
    setCredentials(row);
  }

  if (!userProfile) return <Loading label="Wczytywanie użytkownika..." />;
  const country = countryList.find((item) => item.id === userProfile.country_id) ?? null;
  const isSelf = me?.id === userProfile.id;
  const hasBan = userProfile.ban_permanent || userProfile.banned_until_edition_number != null;
  const banDirty = draft.ban_permanent !== userProfile.ban_permanent
    || draft.banned_until !== (userProfile.banned_until_edition_number?.toString() ?? '')
    || draft.ban_reason.trim() !== (userProfile.ban_reason ?? '');
  const credentialsText = credentials ? [
    'ADSC Hub — nowe dane logowania',
    `Strona: ${appLink()}`,
    `Login (e-mail): ${credentials.email}`,
    `Hasło: ${credentials.password}`,
    'Po zalogowaniu możesz zmienić hasło w zakładce Profil.',
  ].join('\n') : '';

  return (
    <div className="space-y-5">
      <Link to="/management/users" className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white"><ArrowLeft className="h-3.5 w-3.5" /> Lista użytkowników</Link>
      <div className="flex items-center gap-3">
        <Flag country={country} className="h-10 w-14" />
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-extrabold text-white">{userProfile.display_name || 'Użytkownik'}</h1>
          <p className="text-sm text-slate-400">{country?.name ?? 'Brak kraju'} • {roleLabel(userProfile.role)}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to={userProfile.country_id != null ? `/countries/${userProfile.country_id}` : `/users/${userProfile.id}`} className={buttonClass.ghost}><ExternalLink className="h-3.5 w-3.5" /> Strona uczestnika</Link>
          <button type="button" disabled={resetting} onClick={() => void resetCredentials()} className={buttonClass.accent}>
            <KeyRound className="h-3.5 w-3.5" /> {resetting ? 'Resetowanie...' : 'Resetuj dane logowania'}
          </button>
        </div>
      </div>
      <FeedbackNotice feedback={feedback} />

      {credentials && (
        <Modal title="Nowe dane logowania" onClose={() => setCredentials(null)}>
          <p className="text-sm text-slate-300">Hasło jest widoczne tylko teraz — skopiuj wiadomość i wyślij ją uczestnikowi.</p>
          <textarea readOnly value={credentialsText} rows={6} onFocus={(event) => event.currentTarget.select()}
            className={`w-full resize-none font-mono text-xs ${inputClass}`} />
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className={buttonClass.ghost}
              onClick={() => void copy(credentials.password).then((ok) => setFeedback(ok ? { tone: 'success', text: 'Hasło skopiowane.' } : { tone: 'warning', text: 'Nie udało się skopiować.' }))}>
              <Copy className="h-3.5 w-3.5" /> Tylko hasło
            </button>
            <button type="button" className={buttonClass.primary}
              onClick={() => void copy(credentialsText).then((ok) => setFeedback(ok ? { tone: 'success', text: 'Dane logowania skopiowane do schowka.' } : { tone: 'warning', text: 'Nie udało się skopiować — zaznacz tekst ręcznie.' }))}>
              <Copy className="h-4 w-4" /> Kopiuj wiadomość
            </button>
          </div>
        </Modal>
      )}

      <Card className="grid gap-4 md:grid-cols-2">
        <label className="text-xs text-slate-400">Nick
          <div className="mt-1 flex gap-2">
            <input value={draft.display_name} onChange={(event) => setDraft({ ...draft, display_name: event.target.value })} className={`flex-1 ${inputClass}`} />
            <button type="button" disabled={draft.display_name.trim() === (userProfile.display_name ?? '')} onClick={() => void update({ display_name: draft.display_name.trim() }, 'Nick zapisany.')} className={buttonClass.secondary}>Zapisz</button>
          </div>
        </label>
        <label className="text-xs text-slate-400">Rola systemowa (jedna na użytkownika)
          <select value={userProfile.role ?? ''} disabled={isSelf}
            onChange={(event) => {
              const role = (event.target.value || null) as UserRole | null;
              if (window.confirm(`Zmienić rolę na: ${roleLabel(role)}?`)) void update({ role }, 'Rola zaktualizowana.');
            }}
            className={`mt-1 w-full ${selectClass}`}>
            <option value="">Uczestnik</option>
            {SYSTEM_ROLE_VALUES.map((role) => <option key={role} value={role}>{ROLE_LABELS[role]}</option>)}
          </select>
          {isSelf && <span className="mt-1 block text-[11px] text-slate-500">Nie możesz zmienić własnej roli.</span>}
        </label>
        <label className="text-xs text-slate-400">Stały kraj (zmiana tylko w wyjątkowych sytuacjach)
          <select value={userProfile.country_id ?? ''}
            onChange={(event) => {
              const next = event.target.value ? Number(event.target.value) : null;
              if (window.confirm('Kraj uczestnika jest przypisany na stałe. Na pewno zmienić?')) void update({ country_id: next }, 'Kraj zmieniony.');
            }}
            className={`mt-1 w-full ${selectClass}`}>
            <option value="">— brak —</option>
            {countryList.map((item) => (
              <option key={item.id} value={item.id} disabled={takenCountries.has(item.id)}>{item.name}{takenCountries.has(item.id) ? ' (zajęty)' : ''}</option>
            ))}
          </select>
        </label>
      </Card>

      <Card className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 font-bold text-white"><ShieldBan className="h-5 w-5 text-rose-300" /> Ban</h2>
          <span className={`text-xs font-bold ${hasBan ? 'text-rose-300' : 'text-slate-500'}`}>
            {hasBan ? `Aktywny: ${banScopeLabel(userProfile, editionName)}` : 'Brak bana'}
          </span>
        </div>
        <div className="grid gap-3 sm:grid-cols-[220px_1fr]">
          <div className="space-y-2">
            <label className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/5 px-3 py-2 text-sm text-rose-100">
              <input type="checkbox" checked={draft.ban_permanent} onChange={(event) => setDraft({ ...draft, ban_permanent: event.target.checked })} />
              Ban bezterminowy
            </label>
            <label className="block text-xs text-slate-400">Ban do edycji nr (włącznie)
              <input type="number" min="1" value={draft.banned_until} disabled={draft.ban_permanent}
                onChange={(event) => setDraft({ ...draft, banned_until: event.target.value })} className={`mt-1 w-full ${inputClass}`} />
            </label>
          </div>
          <label className="text-xs text-slate-400">Powód bana
            <textarea value={draft.ban_reason} rows={4} onChange={(event) => setDraft({ ...draft, ban_reason: event.target.value })} className={`mt-1 w-full resize-y ${inputClass}`} />
          </label>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          {hasBan && (
            <button type="button" className={buttonClass.danger}
              onClick={() => {
                if (!window.confirm('Zdjąć ban z użytkownika?')) return;
                setDraft({ ...draft, banned_until: '', ban_reason: '', ban_permanent: false });
                void update({ banned_until_edition_number: null, ban_reason: null, ban_permanent: false }, 'Ban zdjęty.');
              }}>Zdejmij ban</button>
          )}
          <button type="button" disabled={!banDirty} className={buttonClass.secondary}
            onClick={() => {
              if (draft.ban_permanent && !userProfile.ban_permanent && !window.confirm('Nałożyć ban bezterminowy? Użytkownik nie będzie mógł zgłaszać piosenek ani głosować do czasu zdjęcia bana.')) return;
              void update({
                ban_permanent: draft.ban_permanent,
                banned_until_edition_number: draft.ban_permanent || !draft.banned_until ? null : Number(draft.banned_until),
                ban_reason: draft.ban_reason.trim() || null,
              }, 'Ban zapisany.');
            }}>Zapisz ban</button>
        </div>
      </Card>

      <Card>
        <h2 className="font-bold text-white">Zgłoszenia i historia</h2>
        <div className="mt-3">
          <EntryHistory entries={entryList} editionMap={editionMap} winnerEntryIds={winnerIds} manageLinks />
        </div>
      </Card>
    </div>
  );
}
