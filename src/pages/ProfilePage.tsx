import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Ban, Bell, BellOff, LogOut, Mail, Shield, Ticket } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';
import { banScopeLabel, buildEntryViews, loadCurrentEdition, loadEditionsMap, type EntryView } from '../lib/data';
import { editionName, formatDateTime, roleLabel, TICKET_KIND_LABELS, TICKET_STATUS_LABELS } from '../lib/format';
import { buttonClass, inputClass } from '../lib/styles';
import { Card, Flag, FeedbackNotice, Notice, type Feedback } from '../components/ui';
import { EntryHistory } from '../components/EntryHistory';
import type { editions, support_tickets, ticket_kind_enum } from '../types/database';

export function ProfilePage() {
  const { user, profile, country, refreshProfile, signOut } = useAuthAndProfile();
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [savingPref, setSavingPref] = useState(false);
  const [displayName, setDisplayName] = useState(profile?.display_name ?? '');
  const [accountEmail, setAccountEmail] = useState(user?.email ?? '');
  const [accountPassword, setAccountPassword] = useState('');
  const [myEntries, setMyEntries] = useState<EntryView[]>([]);
  const [editionMap, setEditionMap] = useState<Map<number, editions>>(new Map());
  const [currentNumber, setCurrentNumber] = useState<number | null>(null);
  const [tickets, setTickets] = useState<support_tickets[]>([]);
  const [ticketKind, setTicketKind] = useState<ticket_kind_enum>('bug');
  const [ticketTitle, setTicketTitle] = useState('');
  const [ticketDescription, setTicketDescription] = useState('');
  const [ticketFeedback, setTicketFeedback] = useState<Feedback>(null);

  useEffect(() => {
    if (!user) return;
    void (async () => {
      const [{ data: entryRows }, current, { data: ticketRows }] = await Promise.all([
        supabase.from('entries').select('*').eq('user_id', user.id),
        loadCurrentEdition(),
        supabase.from('support_tickets').select('*').eq('user_id', user.id).order('created_at', { ascending: false }),
      ]);
      const views = await buildEntryViews(entryRows ?? []);
      const map = await loadEditionsMap(views.map((entry) => entry.edition_id));
      setEditionMap(map);
      setMyEntries(views.sort((a, b) => (map.get(b.edition_id)?.edition_number ?? 0) - (map.get(a.edition_id)?.edition_number ?? 0)));
      setCurrentNumber(current?.edition_number ?? null);
      setTickets(ticketRows ?? []);
    })();
  }, [user]);

  if (!user || !profile) return null;

  const hasBan = profile.ban_permanent || profile.banned_until_edition_number != null;
  const banActive = profile.ban_permanent || (profile.banned_until_edition_number != null
    && (currentNumber == null || profile.banned_until_edition_number >= currentNumber));

  async function toggleEmailReminders() {
    setSavingPref(true);
    const nextValue = !profile!.email_reminders_enabled;
    const { error } = await supabase.from('profiles').update({ email_reminders_enabled: nextValue }).eq('id', profile!.id);
    setSavingPref(false);
    if (error) return setFeedback({ tone: 'danger', text: `Błąd zapisu: ${error.message}` });
    await refreshProfile();
    setFeedback({ tone: 'success', text: nextValue ? 'Przypomnienia e-mailowe włączone.' : 'Przypomnienia e-mailowe wyłączone.' });
  }

  async function saveAccount(event: React.FormEvent) {
    event.preventDefault();
    setFeedback(null);
    if (!displayName.trim()) return setFeedback({ tone: 'warning', text: 'Nick nie może być pusty.' });
    if (accountPassword && accountPassword.length < 8) return setFeedback({ tone: 'warning', text: 'Nowe hasło musi mieć co najmniej 8 znaków.' });
    if (displayName.trim() !== profile!.display_name) {
      const { error } = await supabase.from('profiles').update({ display_name: displayName.trim() }).eq('id', profile!.id);
      if (error) return setFeedback({ tone: 'danger', text: `Błąd profilu: ${error.message}` });
    }
    const emailChanged = accountEmail.trim() !== (user!.email ?? '');
    if (accountPassword || emailChanged) {
      const payload: { email?: string; password?: string } = {};
      if (emailChanged) payload.email = accountEmail.trim();
      if (accountPassword) payload.password = accountPassword;
      const { error } = await supabase.auth.updateUser(payload);
      if (error) return setFeedback({ tone: 'danger', text: `Błąd danych logowania: ${error.message}` });
    }
    await refreshProfile();
    setAccountPassword('');
    setFeedback({ tone: 'success', text: emailChanged ? 'Zapisano. Potwierdź zmianę adresu e-mail linkiem wysłanym na nową skrzynkę.' : 'Dane profilu zapisane.' });
  }

  async function submitTicket(event: React.FormEvent) {
    event.preventDefault();
    if (!ticketTitle.trim() || !ticketDescription.trim()) return setTicketFeedback({ tone: 'warning', text: 'Wypełnij tytuł i opis zgłoszenia.' });
    const { data, error } = await supabase.from('support_tickets').insert({
      user_id: user!.id,
      kind: ticketKind,
      title: ticketTitle.trim(),
      description: ticketDescription.trim(),
      status: 'open',
    }).select('*').single();
    if (error || !data) return setTicketFeedback({ tone: 'danger', text: `Błąd: ${error?.message ?? 'brak danych'}` });
    setTickets((items) => [data, ...items]);
    setTicketTitle('');
    setTicketDescription('');
    setTicketFeedback({ tone: 'success', text: 'Zgłoszenie przesłane do zespołu technicznego.' });
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <section className="adsc-card adsc-glow-border space-y-5 rounded-2xl p-6">
        <div className="flex flex-wrap items-center gap-4">
          <Flag country={country} className="h-14 w-20" />
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-2xl font-extrabold text-white">{profile.display_name || 'Mój profil'}</h1>
            <div className="mt-0.5 text-sm text-slate-300">{country ? `${country.name} (${country.code})` : 'Brak przypisanego kraju'}</div>
            <div className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-400"><Mail className="h-3.5 w-3.5" /> {user.email}</div>
            <Link to={`/users/${profile.id}`} className="mt-1 inline-block text-xs font-semibold text-cyan-300 hover:text-cyan-100">Zobacz profil publiczny →</Link>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-400/35 bg-cyan-500/15 px-3 py-1 text-xs font-semibold text-cyan-100">
            <Shield className="h-3.5 w-3.5" /> {roleLabel(profile.role)}
          </span>
        </div>

        {hasBan && (
          <Notice tone={banActive ? 'danger' : 'info'}>
            <span className="inline-flex items-center gap-1.5 font-bold"><Ban className="h-4 w-4" />
              {banActive ? 'Aktywny ban' : 'Ban wygasł'} — {banScopeLabel(profile, editionName)}.
            </span>
            {profile.ban_reason && <span className="block text-xs opacity-85">Powód: {profile.ban_reason}</span>}
          </Notice>
        )}

        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-white/10 bg-white/[0.03] p-4">
          <div className="flex items-start gap-3">
            {profile.email_reminders_enabled ? <Bell className="mt-0.5 h-5 w-5 text-emerald-400" /> : <BellOff className="mt-0.5 h-5 w-5 text-slate-400" />}
            <div>
              <div className="text-sm font-bold text-white">Przypomnienia e-mailowe</div>
              <div className="text-xs text-slate-400">Powiadomienia o terminach zgłoszeń i głosowań.</div>
            </div>
          </div>
          <button type="button" role="switch" aria-checked={profile.email_reminders_enabled} disabled={savingPref} onClick={() => void toggleEmailReminders()}
            className={profile.email_reminders_enabled ? buttonClass.secondary : buttonClass.ghost}>
            {savingPref ? 'Zapisywanie...' : profile.email_reminders_enabled ? 'Włączone' : 'Wyłączone'}
          </button>
        </div>

        <form onSubmit={saveAccount} className="space-y-3 rounded-xl border border-white/10 bg-white/[0.03] p-4">
          <div className="text-sm font-bold text-white">Edycja danych</div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs text-slate-400">Nick
              <input value={displayName} onChange={(event) => setDisplayName(event.target.value)} maxLength={40} className={`mt-1 w-full ${inputClass}`} />
            </label>
            <label className="text-xs text-slate-400">E-mail
              <input type="email" value={accountEmail} onChange={(event) => setAccountEmail(event.target.value)} className={`mt-1 w-full ${inputClass}`} />
            </label>
          </div>
          <label className="block text-xs text-slate-400">Nowe hasło (pozostaw puste, aby nie zmieniać)
            <input type="password" autoComplete="new-password" value={accountPassword} onChange={(event) => setAccountPassword(event.target.value)} className={`mt-1 w-full ${inputClass}`} />
          </label>
          <p className="text-[11px] text-slate-500">Kraj jest przypisany na stałe — zmianę może wykonać tylko administrator.</p>
          <button type="submit" className={buttonClass.secondary}>Zapisz dane</button>
        </form>
        <FeedbackNotice feedback={feedback} />
      </section>

      <Card>
        <h2 className="font-bold text-white">Moje zgłoszenia</h2>
        <div className="mt-3">
          <EntryHistory entries={myEntries} editionMap={editionMap} emptyText="Nie masz jeszcze żadnych zgłoszeń." />
        </div>
      </Card>

      <Card className="space-y-3">
        <h2 className="flex items-center gap-2 font-bold text-white"><Ticket className="h-4 w-4 text-cyan-400" /> Zgłoś błąd lub pomysł</h2>
        <form onSubmit={submitTicket} className="space-y-3">
          <div className="flex gap-2" role="radiogroup" aria-label="Rodzaj zgłoszenia">
            {(['bug', 'idea'] as const).map((kind) => (
              <button key={kind} type="button" role="radio" aria-checked={ticketKind === kind} onClick={() => setTicketKind(kind)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-bold ${ticketKind === kind ? 'border-cyan-400/40 bg-cyan-500/15 text-cyan-100' : 'border-white/10 text-slate-300'}`}>
                {TICKET_KIND_LABELS[kind]}
              </button>
            ))}
          </div>
          <input value={ticketTitle} onChange={(event) => setTicketTitle(event.target.value)} placeholder="Krótki tytuł" className={`w-full ${inputClass}`} />
          <textarea value={ticketDescription} onChange={(event) => setTicketDescription(event.target.value)} rows={4} placeholder="Opisz problem lub pomysł"
            className={`w-full resize-y ${inputClass}`} />
          <FeedbackNotice feedback={ticketFeedback} />
          <button type="submit" className={buttonClass.secondary}>Wyślij zgłoszenie</button>
        </form>
        {tickets.length > 0 && (
          <div className="space-y-1.5 border-t border-white/10 pt-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">Twoje zgłoszenia</h3>
            {tickets.map((ticket) => (
              <div key={ticket.id} className="flex items-center justify-between gap-2 rounded-lg bg-white/5 px-3 py-2 text-sm">
                <span className="truncate text-slate-200">{TICKET_KIND_LABELS[ticket.kind]}: {ticket.title}</span>
                <span className="shrink-0 text-xs text-slate-400">{TICKET_STATUS_LABELS[ticket.status]} • {formatDateTime(ticket.created_at, '')}</span>
              </div>
            ))}
          </div>
        )}
      </Card>

      <button type="button" onClick={() => void signOut()}
        className="flex w-full items-center justify-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-sm font-bold text-rose-100">
        <LogOut className="h-4 w-4" /> Wyloguj się
      </button>
    </div>
  );
}
