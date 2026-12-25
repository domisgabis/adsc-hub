import { Link } from 'react-router-dom';
import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Wrench } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLoad } from '../hooks/useLoad';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';
import { loadProfileNames } from '../lib/data';
import { can } from '../lib/permissions';
import { formatDateTime, TICKET_STATUS_LABELS } from '../lib/format';
import { buttonClass, inputClass, selectClass } from '../lib/styles';
import { Card, FeedbackNotice, Tabs, type Feedback } from '../components/ui';
import { ParticipantLink } from '../components/links';
import type { discord_notifications, email_templates, stat_queries, support_tickets, ticket_status_enum } from '../types/database';

type TabId = 'tickets' | 'emails' | 'stats' | 'discord';

export function TechManagementPage() {
  const [tab, setTab] = useState<TabId>('tickets');
  const [feedback, setFeedback] = useState<Feedback>(null);
  return (
    <div className="space-y-5">
      <h1 className="flex items-center gap-2 text-2xl font-extrabold text-white"><Wrench className="h-6 w-6 text-cyan-400" /> Narzędzia techniczne</h1>
      <Tabs<TabId> tabs={[
        { id: 'tickets', label: 'Zgłoszenia' },
        { id: 'emails', label: 'Szablony e-mail' },
        { id: 'stats', label: 'Zapytania statystyk' },
        { id: 'discord', label: 'Kolejka Discord' },
      ]} active={tab} onChange={(next) => { setTab(next); setFeedback(null); }} />
      <FeedbackNotice feedback={feedback} />
      {tab === 'tickets' && <TicketsTab notify={setFeedback} />}
      {tab === 'emails' && <EmailTemplatesTab notify={setFeedback} />}
      {tab === 'stats' && <StatQueriesTab notify={setFeedback} />}
      {tab === 'discord' && <DiscordTab notify={setFeedback} />}
    </div>
  );
}

type Notify = (feedback: Feedback) => void;

function TicketsTab({ notify }: { notify: Notify }) {
  const [tickets, setTickets] = useState<support_tickets[]>([]);
  const [authors, setAuthors] = useState<Map<string, { display_name: string | null }>>(new Map());
  const [statusFilter, setStatusFilter] = useState<ticket_status_enum | 'active'>('active');

  useEffect(() => {
    void (async () => {
      const { data, error } = await supabase.from('support_tickets').select('*').order('created_at', { ascending: false });
      if (error) return notify({ tone: 'danger', text: error.message });
      setTickets(data ?? []);
      setAuthors(await loadProfileNames((data ?? []).flatMap((ticket) => [ticket.user_id, ticket.handled_by])));
    })();
  }, [notify]);

  async function updateStatus(id: number, status: ticket_status_enum) {
    // Osobę obsługującą (handled_by) ustawia baza — odczytujemy ją z odpowiedzi.
    const { data, error } = await supabase.from('support_tickets').update({ status }).eq('id', id).select('*').single();
    if (error) return notify({ tone: 'danger', text: error.message });
    setTickets((items) => items.map((item) => (item.id === id ? data : item)));
    const names = await loadProfileNames([data.handled_by]);
    setAuthors((current) => new Map([...current, ...names]));
  }

  const visible = tickets.filter((ticket) => statusFilter === 'active' ? ticket.status === 'open' || ticket.status === 'in_progress' : ticket.status === statusFilter);

  return (
    <Card className="space-y-3">
      <div className="flex justify-end">
        <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as ticket_status_enum | 'active')} className={selectClass} aria-label="Filtr">
          <option value="active">Aktywne</option>
          {Object.entries(TICKET_STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>
      {visible.map((ticket) => (
        <details key={ticket.id} className="rounded-xl border border-white/10 bg-white/5 p-3">
          <summary className="flex cursor-pointer list-none flex-wrap items-center gap-3">
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-white">{ticket.title}</span>
              {ticket.source_label && (
                <span className="block text-[11px] text-slate-400">
                  Wysłano z: {ticket.source_path
                    ? <Link to={ticket.source_path} onClick={(event) => event.stopPropagation()} className="text-cyan-300 hover:underline">{ticket.source_label}</Link>
                    : ticket.source_label}
                </span>
              )}
              {ticket.handled_by && (
                <span className="block text-[11px] text-slate-400">
                  {ticket.status === 'in_progress' ? 'Obsługuje' : 'Obsłużone przez'}:{' '}
                  <ParticipantLink userId={ticket.handled_by} countryId={null}>{authors.get(ticket.handled_by)?.display_name ?? 'Uczestnik'}</ParticipantLink>
                </span>
              )}
            </span>
            <span className="text-xs text-slate-400">
              {ticket.user_id
                ? <ParticipantLink userId={ticket.user_id} countryId={null}>{authors.get(ticket.user_id)?.display_name ?? 'Uczestnik'}</ParticipantLink>
                : <span className="italic text-slate-500">Anonim</span>} • {formatDateTime(ticket.created_at, '')}
            </span>
            <select value={ticket.status} onClick={(event) => event.stopPropagation()} onChange={(event) => void updateStatus(ticket.id, event.target.value as ticket_status_enum)}
              className={`${selectClass} py-1 text-xs`} aria-label="Status">
              {Object.entries(TICKET_STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </summary>
          <p className="mt-3 whitespace-pre-wrap border-t border-white/10 pt-3 text-sm text-slate-300">{ticket.description}</p>
        </details>
      ))}
      {!visible.length && <p className="text-sm text-slate-400">Brak zgłoszeń.</p>}
    </Card>
  );
}

function EmailTemplatesTab({ notify }: { notify: Notify }) {
  const { user } = useAuthAndProfile();
  const [templates, setTemplates] = useState<email_templates[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [draft, setDraft] = useState({ event_key: '', subject: '', body_html: '', is_enabled: true });

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('email_templates').select('*').order('event_key');
    if (error) notify({ tone: 'danger', text: error.message });
    setTemplates(data ?? []);
  }, [notify]);

  useLoad(load);

  function select(template: email_templates | null) {
    setSelectedId(template?.id ?? null);
    setDraft(template
      ? { event_key: template.event_key, subject: template.subject, body_html: template.body_html, is_enabled: template.is_enabled }
      : { event_key: '', subject: '', body_html: '', is_enabled: true });
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!draft.event_key.trim() || !draft.subject.trim()) return notify({ tone: 'warning', text: 'Uzupełnij klucz zdarzenia i temat.' });
    const payload = { ...draft, event_key: draft.event_key.trim(), updated_by: user?.id ?? null };
    const { error } = selectedId
      ? await supabase.from('email_templates').update(payload).eq('id', selectedId)
      : await supabase.from('email_templates').insert(payload);
    notify(error ? { tone: 'danger', text: error.message } : { tone: 'success', text: 'Szablon zapisany.' });
    if (!error) await load();
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
      <Card className="h-fit space-y-1.5">
        <button type="button" onClick={() => select(null)} className={`w-full ${buttonClass.accent}`}>+ Nowy szablon</button>
        {templates.map((template) => (
          <button key={template.id} type="button" onClick={() => select(template)}
            className={`w-full rounded-lg px-3 py-2 text-left text-sm ${selectedId === template.id ? 'bg-cyan-500/15 text-white' : 'text-slate-300 hover:bg-white/5'}`}>
            <div className="font-mono text-xs">{template.event_key}</div>
            <div className="truncate text-[11px] text-slate-400">{template.is_enabled ? template.subject : 'wyłączony'}</div>
          </button>
        ))}
      </Card>
      <Card>
        <form onSubmit={save} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs text-slate-400">Klucz zdarzenia
              <input value={draft.event_key} onChange={(event) => setDraft({ ...draft, event_key: event.target.value })} placeholder="np. voting_reminder" className={`mt-1 w-full font-mono ${inputClass}`} />
            </label>
            <label className="text-xs text-slate-400">Temat
              <input value={draft.subject} onChange={(event) => setDraft({ ...draft, subject: event.target.value })} className={`mt-1 w-full ${inputClass}`} />
            </label>
          </div>
          <label className="block text-xs text-slate-400">Treść (HTML)
            <textarea value={draft.body_html} onChange={(event) => setDraft({ ...draft, body_html: event.target.value })} rows={12} className={`mt-1 w-full font-mono text-xs ${inputClass}`} />
          </label>
          <label className="flex items-center gap-2 text-sm text-slate-300">
            <input type="checkbox" checked={draft.is_enabled} onChange={(event) => setDraft({ ...draft, is_enabled: event.target.checked })} /> Szablon aktywny
          </label>
          <button type="submit" className={buttonClass.primary}>Zapisz szablon</button>
        </form>
      </Card>
    </div>
  );
}

function StatQueriesTab({ notify }: { notify: Notify }) {
  const { user } = useAuthAndProfile();
  const [queries, setQueries] = useState<stat_queries[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [draft, setDraft] = useState({ slug: '', title: '', description: '', sql_query: '', is_public: false });

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('stat_queries').select('*').order('title');
    if (error) notify({ tone: 'danger', text: error.message });
    setQueries(data ?? []);
  }, [notify]);

  useLoad(load);

  function select(query: stat_queries | null) {
    setSelectedId(query?.id ?? null);
    setDraft(query
      ? { slug: query.slug, title: query.title, description: query.description ?? '', sql_query: query.sql_query, is_public: query.is_public }
      : { slug: '', title: '', description: '', sql_query: '', is_public: false });
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!/^[a-z0-9_]+$/.test(draft.slug)) return notify({ tone: 'warning', text: 'Slug może zawierać tylko małe litery, cyfry i podkreślenia.' });
    const payload = { ...draft, description: draft.description.trim() || null };
    const { error } = selectedId
      ? await supabase.from('stat_queries').update(payload).eq('id', selectedId)
      : await supabase.from('stat_queries').insert({ ...payload, created_by: user?.id ?? null });
    notify(error ? { tone: 'danger', text: error.message } : { tone: 'success', text: 'Zapytanie zapisane.' });
    if (!error) await load();
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
      <Card className="h-fit space-y-1.5">
        <button type="button" onClick={() => select(null)} className={`w-full ${buttonClass.accent}`}>+ Nowe zapytanie</button>
        {queries.map((query) => (
          <button key={query.id} type="button" onClick={() => select(query)}
            className={`w-full rounded-lg px-3 py-2 text-left text-sm ${selectedId === query.id ? 'bg-cyan-500/15 text-white' : 'text-slate-300 hover:bg-white/5'}`}>
            {query.title} <span className="text-[10px] text-slate-500">{query.is_public ? 'publiczne' : 'ukryte'}</span>
          </button>
        ))}
      </Card>
      <Card>
        <form onSubmit={save} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs text-slate-400">Slug (identyfikator raportu)
              <input value={draft.slug} onChange={(event) => setDraft({ ...draft, slug: event.target.value })} className={`mt-1 w-full font-mono ${inputClass}`} />
            </label>
            <label className="text-xs text-slate-400">Tytuł
              <input value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} className={`mt-1 w-full ${inputClass}`} />
            </label>
          </div>
          <label className="block text-xs text-slate-400">Opis
            <input value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} className={`mt-1 w-full ${inputClass}`} />
          </label>
          <label className="block text-xs text-slate-400">SQL — jedno zapytanie SELECT; uruchamiane przez run_stat_query tylko do odczytu, z uprawnieniami (RLS) oglądającego
            <textarea value={draft.sql_query} onChange={(event) => setDraft({ ...draft, sql_query: event.target.value })} rows={10} className={`mt-1 w-full font-mono text-xs ${inputClass}`} />
          </label>
          <label className="flex items-center gap-2 text-sm text-slate-300">
            <input type="checkbox" checked={draft.is_public} onChange={(event) => setDraft({ ...draft, is_public: event.target.checked })} /> Widoczne w zakładce Statystyki
          </label>
          <button type="submit" className={buttonClass.primary}>Zapisz zapytanie</button>
        </form>
      </Card>
    </div>
  );
}

function DiscordTab({ notify }: { notify: Notify }) {
  const { user, profile } = useAuthAndProfile();
  const [items, setItems] = useState<discord_notifications[]>([]);
  const [message, setMessage] = useState('');
  const [channel, setChannel] = useState('contest');

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('discord_notifications').select('*').order('created_at', { ascending: false }).limit(100);
    if (error) notify({ tone: 'danger', text: error.message });
    setItems(data ?? []);
  }, [notify]);

  useLoad(load);

  async function retry(id: number) {
    const { error } = await supabase.from('discord_notifications').update({ status: 'pending', error_message: null }).eq('id', id);
    notify(error ? { tone: 'danger', text: error.message } : { tone: 'success', text: 'Powiadomienie ponownie w kolejce.' });
    if (!error) await load();
  }

  async function broadcast(event: React.FormEvent) {
    event.preventDefault();
    if (!message.trim()) return notify({ tone: 'warning', text: 'Wpisz treść komunikatu.' });
    const { error } = await supabase.from('discord_notifications').insert({
      event_type: 'admin_broadcast',
      channel_key: channel.trim() || null,
      payload: { message: message.trim() },
      status: 'pending',
      created_by: user?.id ?? null,
    });
    notify(error ? { tone: 'danger', text: error.message } : { tone: 'success', text: 'Komunikat dodany do kolejki Discord.' });
    if (!error) {
      setMessage('');
      await load();
    }
  }

  return (
    <div className="space-y-4">
    {can.broadcast(profile?.role) && (
      <Card className="space-y-2">
        <h2 className="font-bold text-white">Komunikat na Discord</h2>
        <form onSubmit={broadcast} className="space-y-2">
          <div className="grid gap-2 sm:grid-cols-[160px_1fr]">
            <input value={channel} onChange={(event) => setChannel(event.target.value)} placeholder="kanał" className={inputClass} aria-label="Kanał" />
            <input value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Treść komunikatu" className={inputClass} aria-label="Treść" />
          </div>
          <button type="submit" className={buttonClass.accent}>Dodaj do kolejki</button>
        </form>
      </Card>
    )}
    <Card className="space-y-2">
      <div className="flex justify-end"><button type="button" onClick={() => void load()} className={buttonClass.ghost}><RefreshCw className="h-3.5 w-3.5" /> Odśwież</button></div>
      {items.map((item) => (
        <div key={item.id} className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs text-slate-200">{item.event_type}</span>
            {item.channel_key && <span className="text-[11px] text-slate-500">#{item.channel_key}</span>}
            <span className={`ml-auto text-xs font-bold ${item.status === 'sent' ? 'text-emerald-300' : item.status === 'failed' ? 'text-rose-300' : 'text-amber-200'}`}>{item.status}</span>
            <span className="text-[11px] text-slate-500">{formatDateTime(item.created_at, '')}</span>
            {item.status === 'failed' && <button type="button" onClick={() => void retry(item.id)} className={buttonClass.ghost}>Ponów</button>}
          </div>
          {item.error_message && <p className="mt-1 text-xs text-rose-300">{item.error_message}</p>}
        </div>
      ))}
      {!items.length && <p className="text-sm text-slate-400">Kolejka jest pusta.</p>}
    </Card>
    </div>
  );
}
