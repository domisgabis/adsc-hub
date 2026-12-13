import { useState } from 'react';
import { Ban, Bell, BellOff, Flag, LogOut, Mail, Shield, Ticket, User as UserIcon } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';

export function ProfilePage() {
  const { user, profile, country, refreshProfile, signOut } = useAuthAndProfile();
  const [savingPref, setSavingPref] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [ticketKind, setTicketKind] = useState<'bug' | 'idea'>('bug');
  const [ticketTitle, setTicketTitle] = useState('');
  const [ticketDescription, setTicketDescription] = useState('');
  const [ticketStatus, setTicketStatus] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState(profile?.display_name ?? '');
  const [accountEmail, setAccountEmail] = useState(user?.email ?? '');
  const [accountPassword, setAccountPassword] = useState('');

  if (!user || !profile) {
    return null;
  }

  async function toggleEmailReminders() {
    setSavingPref(true);
    setStatusMsg(null);
    const nextValue = !profile!.email_reminders_enabled;

    const { error } = await supabase
      .from('profiles')
      .update({ email_reminders_enabled: nextValue })
      .eq('id', profile!.id);

    setSavingPref(false);
    if (error) {
      setStatusMsg(`Błąd zapisu: ${error.message}`);
      return;
    }

    await refreshProfile();
    setStatusMsg(
      nextValue
        ? 'Przypomnienia e-mailowe zostały włączone.'
        : 'Przypomnienia e-mailowe zostały wyłączone.'
    );
  }

  async function submitTicket(event: React.FormEvent) {
    event.preventDefault();
    setTicketStatus(null);
    if (!user || !ticketTitle.trim() || !ticketDescription.trim()) {
      setTicketStatus('Wypełnij tytuł i opis zgłoszenia.');
      return;
    }
    const { error } = await supabase.from('support_tickets').insert({
      user_id: user.id,
      kind: ticketKind,
      title: ticketTitle.trim(),
      description: ticketDescription.trim(),
      status: 'open',
    });
    if (error) {
      setTicketStatus(`Błąd: ${error.message}`);
      return;
    }
    setTicketTitle('');
    setTicketDescription('');
    setTicketStatus('Zgłoszenie zostało przesłane do zespołu technicznego.');
  }

  async function saveAccount(event: React.FormEvent) {
    event.preventDefault();
    setStatusMsg(null);
    const { error: profileError } = await supabase
      .from('profiles')
      .update({ display_name: displayName.trim() })
      .eq('id', profile!.id);
    if (profileError) {
      setStatusMsg(`Błąd profilu: ${profileError.message}`);
      return;
    }
    if (accountPassword || accountEmail !== user?.email) {
      const payload: { email?: string; password?: string } = {};
      if (accountEmail !== user?.email) payload.email = accountEmail.trim();
      if (accountPassword) payload.password = accountPassword;
      const { error: authError } = await supabase.auth.updateUser(payload);
      if (authError) {
        setStatusMsg(`Błąd danych logowania: ${authError.message}`);
        return;
      }
    }
    await refreshProfile();
    setAccountPassword('');
    setStatusMsg('Dane profilu zostały zapisane.');
  }

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="adsc-card adsc-glow-border rounded-2xl p-6 space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="h-14 w-14 rounded-2xl bg-gradient-to-br from-fuchsia-500 to-cyan-400 flex items-center justify-center text-slate-950">
              <UserIcon className="h-7 w-7" />
            </div>
            <div>
              <h1 className="text-2xl font-extrabold text-white">
                {profile.display_name || 'Mój profil'}
              </h1>
              <div className="flex items-center gap-2 text-sm text-slate-400 mt-0.5">
                <Mail className="h-3.5 w-3.5" />
                <span>{user.email}</span>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 min-w-[190px]">
            <div className="text-[11px] uppercase tracking-wider text-slate-400 flex items-center gap-1.5 mb-1">
              <Flag className="h-3.5 w-3.5 text-cyan-400" /> Przypisany kraj (`country_id`)
            </div>
            {country ? (
              <div className="flex items-center gap-2 text-sm font-bold text-white">
                <span>{country.code}</span>
                <span>{country.name}</span>
                <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] text-cyan-300">
                  {country.code}
                </span>
              </div>
            ) : (
              <div className="text-xs font-mono text-slate-300">
                {profile.country_id ?? 'Nie przypisano kraju'}
              </div>
            )}
          </div>
        </div>

        {/* Informacja o banie za DSQ */}
        {profile.banned_until_edition_number !== null &&
        profile.banned_until_edition_number !== undefined ? (
          <div className="rounded-xl border border-rose-500/45 bg-rose-500/15 p-4 text-rose-100">
            <div className="flex items-start gap-3">
              <Ban className="h-5 w-5 text-rose-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-bold text-sm">
                  Blokada za DSQ do edycji #{profile.banned_until_edition_number} włącznie
                </div>
                <p className="text-xs text-rose-100/85">
                  Powód (`ban_reason`): {profile.ban_reason || 'Brak podanego powodu.'}
                </p>
              </div>
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
            Brak aktywnych blokad za DSQ (`banned_until_edition_number = null`).
          </div>
        )}

        {/* Rola systemowa z public.profiles.role */}
        <div>
          <div className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2 flex items-center gap-1.5">
            <Shield className="h-3.5 w-3.5 text-fuchsia-400" /> Rola systemowa
          </div>
          <span className="rounded-lg border border-cyan-400/35 bg-cyan-500/15 px-3 py-1 font-mono text-xs font-semibold text-cyan-100">
            {profile.role ?? 'Uczestnik'}
          </span>
        </div>

        {/* Przełącznik email_reminders_enabled */}
        <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            {profile.email_reminders_enabled ? (
              <Bell className="h-5 w-5 text-emerald-400 mt-0.5" />
            ) : (
              <BellOff className="h-5 w-5 text-slate-400 mt-0.5" />
            )}
            <div>
              <div className="text-sm font-bold text-white">
                Przypomnienia e-mailowe (`email_reminders_enabled`)
              </div>
              <div className="text-xs text-slate-400">
                Powiadomienia o terminach zgłoszeń i głosowań w ADSC.
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={savingPref}
            onClick={() => void toggleEmailReminders()}
            className={`rounded-xl px-4 py-2 text-xs font-bold transition cursor-pointer ${
              profile.email_reminders_enabled
                ? 'bg-emerald-500/20 border border-emerald-400/40 text-emerald-100 hover:bg-emerald-500/30'
                : 'bg-white/10 border border-white/15 text-slate-200 hover:bg-white/15'
            }`}
          >
            {savingPref
              ? 'Zapisywanie...'
              : profile.email_reminders_enabled
                ? 'Włączone — Wyłącz'
                : 'Wyłączone — Włącz'}
          </button>
        </div>

        {statusMsg && (
          <div className="rounded-xl border border-cyan-400/35 bg-cyan-500/10 px-4 py-2.5 text-xs text-cyan-100">
            {statusMsg}
          </div>
        )}

        <form onSubmit={saveAccount} className="rounded-xl border border-white/10 bg-white/[0.03] p-4 space-y-3">
          <div className="text-sm font-bold text-white">Edycja danych</div>
          <div className="grid gap-3 sm:grid-cols-2">
            <input value={displayName} onChange={(event) => setDisplayName(event.target.value)} placeholder="Nick"
              className="rounded-lg border border-white/10 bg-slate-950/70 px-3 py-2 text-sm text-white" />
            <input type="email" value={accountEmail} onChange={(event) => setAccountEmail(event.target.value)} placeholder="E-mail"
              className="rounded-lg border border-white/10 bg-slate-950/70 px-3 py-2 text-sm text-white" />
          </div>
          <input type="password" value={accountPassword} onChange={(event) => setAccountPassword(event.target.value)} placeholder="Nowe hasło (pozostaw puste, aby nie zmieniać)"
            className="w-full rounded-lg border border-white/10 bg-slate-950/70 px-3 py-2 text-sm text-white" />
          <button type="submit" className="rounded-xl border border-cyan-400/35 bg-cyan-500/15 px-4 py-2 text-xs font-bold text-cyan-100">Zapisz dane</button>
        </form>

        <form onSubmit={submitTicket} className="rounded-xl border border-white/10 bg-white/[0.03] p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Ticket className="h-4 w-4 text-cyan-400" /> Zgłoszenie techniczne
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => setTicketKind('bug')}
              className={`rounded-lg border px-3 py-1.5 text-xs font-bold ${ticketKind === 'bug' ? 'border-rose-400/40 bg-rose-500/15 text-rose-100' : 'border-white/10 text-slate-300'}`}>
              Błąd
            </button>
            <button type="button" onClick={() => setTicketKind('idea')}
              className={`rounded-lg border px-3 py-1.5 text-xs font-bold ${ticketKind === 'idea' ? 'border-cyan-400/40 bg-cyan-500/15 text-cyan-100' : 'border-white/10 text-slate-300'}`}>
              Pomysł
            </button>
          </div>
          <input value={ticketTitle} onChange={(event) => setTicketTitle(event.target.value)} placeholder="Krótki tytuł"
            className="w-full rounded-lg border border-white/10 bg-slate-950/70 px-3 py-2 text-sm text-white" />
          <textarea value={ticketDescription} onChange={(event) => setTicketDescription(event.target.value)} rows={4} placeholder="Opisz problem lub pomysł"
            className="w-full resize-y rounded-lg border border-white/10 bg-slate-950/70 px-3 py-2 text-sm text-white" />
          {ticketStatus && <div className="text-xs text-cyan-100">{ticketStatus}</div>}
          <button type="submit" className="rounded-xl border border-cyan-400/35 bg-cyan-500/15 px-4 py-2 text-xs font-bold text-cyan-100">
            Wyślij zgłoszenie
          </button>
        </form>
        <button type="button" onClick={() => void signOut()}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-sm font-bold text-rose-100">
          <LogOut className="h-4 w-4" /> Wyloguj się
        </button>
      </div>
    </div>
  );
}
