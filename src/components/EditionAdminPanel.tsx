import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarClock, Dices, Flag as FlagIcon, Info, MapPin, Minus, Plus, RefreshCw, RotateCcw, Save, Settings, ShieldAlert, Users, X,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLoad } from '../hooks/useLoad';
import { useNow } from '../hooks/useNow';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';
import { can } from '../lib/permissions';
import { currentMilestoneIndex, EDITION_MILESTONES, scheduleOrderError, type MilestoneKey } from '../lib/editionStage';
import { buildEntryViews, entryLabel, fetchEditionEntries, loadCountries, loadProfileNames, type EntryView } from '../lib/data';
import {
  BUCKET_LABELS, defaultPointsFor, editionName, errorMessage, formatDateTime,
  fromLocalInputValue, isAtLeast, QUALIFIERS_RULE_LABELS, qualifiersFor, secondsToTimestamp, SELECTION_LABELS,
  STATUS_LABELS, timestampToSeconds, toLocalInputValue,
} from '../lib/format';
import { fetchSubmissions, type SubmissionView } from '../lib/submissions';
import { entriesForHeat, loadHeatVotes, requiredVoters, type VoteWithItems } from '../lib/results';
import { buttonClass, inputClass, selectClass } from '../lib/styles';
import { DrawWheel, type DrawAssignment } from './DrawWheel';
import { ArtistLinks, ParticipantLink, SongLink } from './links';
import { Card, Flag, FeedbackNotice, Loading, Notice, type Feedback } from './ui';
import type { countries, editions, entries, entry_songs, heat_point_rules, heats, qualifiers_rule_enum } from '../types/database';

type Notify = (feedback: Feedback) => void;

/**
 * Zarządzanie edycją. Admin: pełnia władzy (ustawienia, harmonogram, host,
 * bukmacherka, publikacja, głosy na żywo). Zastępca: zgłoszenia, losowanie,
 * punktacja, awanse i DSQ.
 */
export function EditionAdminPanel({ edition, heats, onChanged, onSettingsSaved }: {
  edition: editions;
  heats: heats[];
  onChanged: () => Promise<void> | void;
  /** Po zapisaniu ustawień edycji — strona zamyka wtedy zarządzanie. */
  onSettingsSaved: () => Promise<void> | void;
}) {
  const { profile } = useAuthAndProfile();
  const full = can.fullPower(profile?.role);
  const [entries, setEntries] = useState<EntryView[] | null>(null);
  const [rules, setRules] = useState<heat_point_rules[]>([]);
  const [feedback, setFeedback] = useState<Feedback>(null);

  const reload = useCallback(async () => {
    try {
      const [entryViews, { data: ruleRows }] = await Promise.all([
        fetchEditionEntries(edition.id),
        heats.length ? supabase.from('heat_point_rules').select('*').in('heat_id', heats.map((heat) => heat.id)) : Promise.resolve({ data: [] as heat_point_rules[] }),
      ]);
      setEntries(entryViews);
      setRules(ruleRows ?? []);
    } catch (loadError) {
      setFeedback({ tone: 'danger', text: errorMessage(loadError) });
      setEntries([]);
    }
  }, [edition.id, heats]);

  useLoad(reload);

  const notify: Notify = (next) => {
    setFeedback(next);
    if (next) window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (!entries) return <Loading label="Wczytywanie panelu zarządzania..." />;

  return (
    <div className="space-y-5">
      <FeedbackNotice feedback={feedback} />
      {/* Klucz: po zmianie harmonogramu poza formularzem (następny etap, publikacja) wczytuje on nowe daty, zamiast nadpisać je starymi. */}
      {full && <SettingsSection key={EDITION_MILESTONES.map(({ key }) => edition[key] ?? '').join('|')} edition={edition} heats={heats} notify={notify} onChanged={onChanged} onSaved={onSettingsSaved} />}
      {full && <PublicationSection edition={edition} notify={notify} onSaved={onChanged} />}
      <EntriesSection edition={edition} heats={heats} entries={entries} setEntries={setEntries} notify={notify} />
      <HeatsSection edition={edition} heats={heats} entries={entries} rules={rules} notify={notify} onSaved={async () => { await reload(); await onChanged(); }} />
      <MissingVotesSection edition={edition} heats={heats} entries={entries} notify={notify} onSaved={reload} />
      {full && <LiveVotesSection heats={heats} entries={entries} />}
    </div>
  );
}

// ============================================================================
// Ustawienia edycji (admin)
// ============================================================================

/** Harmonogram w grupach — jeden wiersz na etap, pola w kolejności chronologicznej. */
const SCHEDULE_PHASES: Array<{ label: string; hint: string; fields: Array<{ key: MilestoneKey; label: string }> }> = [
  { label: 'Zgłoszenia', hint: 'Uczestnicy zgłaszają piosenki i preselekcje.', fields: [
    { key: 'submissions_opens_at', label: 'Otwarcie' }, { key: 'submissions_closes_at', label: 'Zamknięcie' },
  ] },
  { label: 'Heaty', hint: 'Głosy jury w półfinałach i show z wynikami.', fields: [
    { key: 'heats_voting_opens_at', label: 'Otwarcie' }, { key: 'heats_voting_closes_at', label: 'Zamknięcie' }, { key: 'heats_show_at', label: 'Heats show' },
  ] },
  { label: 'Finał', hint: 'Głosy jury i televote w finale oraz show z wynikami.', fields: [
    { key: 'final_voting_opens_at', label: 'Otwarcie' }, { key: 'final_voting_closes_at', label: 'Zamknięcie' }, { key: 'final_show_at', label: 'Final show' },
  ] },
  { label: 'Zamknięcie edycji i publikacja wyników', hint: 'O tej porze wyniki opublikują się same.', fields: [
    { key: 'results_published_at', label: 'Termin' },
  ] },
];

/** Zamknięcie musi być po otwarciu, a show nie wcześniej niż zamknięcie. Puste pola pomijamy. */
function phaseOrderError(fields: Array<{ key: MilestoneKey }>, schedule: Record<MilestoneKey, string>): string | null {
  const [open, close, show] = fields.map(({ key }) => (schedule[key] ? new Date(schedule[key]).getTime() : null));
  if (open != null && close != null && close < open) return 'Zamknięcie nie może być przed otwarciem.';
  const beforeShow = close ?? open;
  if (show != null && beforeShow != null && show < beforeShow) return 'Show nie może być przed zamknięciem głosowania.';
  return null;
}

const QUALIFIERS_RULE_HINTS: Record<qualifiers_rule_enum, string> = {
  ceil_half: 'Połowa krajów z heatu, zaokrąglona w górę.',
  floor_half: 'Połowa krajów z heatu, zaokrąglona w dół.',
  custom: 'Liczbę awansów ustawiasz ręcznie przy każdym heacie.',
};

function FormGroup({ icon: Icon, title, description, children }: { icon: typeof Settings; title: string; description: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-4 border-t border-white/10 pt-5 first:border-t-0 first:pt-0 lg:grid-cols-[220px_1fr]">
      <div>
        <h3 className="flex items-center gap-2 text-sm font-bold text-white"><Icon className="h-4 w-4 text-cyan-400" /> {title}</h3>
        <p className="mt-1 text-xs text-slate-400">{description}</p>
      </div>
      <div className="space-y-4">{children}</div>
    </div>
  );
}

function Field({ label, hint, children, className = '' }: { label: string; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="text-xs font-semibold text-slate-300">{label}</span>
      <div className="mt-1.5">{children}</div>
      {hint && <span className="mt-1 block text-[11px] text-slate-500">{hint}</span>}
    </label>
  );
}

async function syncHeats(edition: editions, heats: heats[], count: number): Promise<void> {
  const regular = heats.filter((heat) => !heat.is_final).sort((a, b) => a.heat_number - b.heat_number);
  const finalHeat = heats.find((heat) => heat.is_final);
  if (count < regular.length) {
    const toRemove = regular.slice(count);
    const { count: assigned } = await supabase.from('entries').select('id', { count: 'exact', head: true }).in('heat_id', toRemove.map((heat) => heat.id));
    if (assigned) throw new Error('Nie można usunąć heatów, do których są przypisane zgłoszenia — najpierw zmień przydział.');
    const { error } = await supabase.from('heats').delete().in('id', toRemove.map((heat) => heat.id));
    if (error) throw error;
  }
  if (finalHeat && finalHeat.heat_number !== count + 1) {
    const { error } = await supabase.from('heats').update({ heat_number: count + 1 }).eq('id', finalHeat.id);
    if (error) throw error;
  }
  const newHeats = [];
  for (let number = regular.length + 1; number <= count; number += 1) {
    newHeats.push({ edition_id: edition.id, name: `Heat ${number}`, heat_number: number, is_final: false });
  }
  if (!finalHeat) newHeats.push({ edition_id: edition.id, name: 'Finał', heat_number: count + 1, is_final: true });
  if (newHeats.length) {
    const { data, error } = await supabase.from('heats')
      .insert(newHeats.map((heat) => ({ ...heat, qualifiers_count: null, qualifiers_manual_override: false, voting_open: false, results_published: false })))
      .select('id,is_final');
    if (error || !data) throw error ?? new Error('Nie utworzono heatów.');
    const points = defaultPointsFor(10);
    const { error: rulesError } = await supabase.from('heat_point_rules')
      .insert(data.flatMap((heat) => points.map((value, index) => ({ heat_id: heat.id, rank_position: index + 1, points: value }))));
    if (rulesError) throw rulesError;
  }
}

function initialSettings(edition: editions, heats: heats[]) {
  return {
    title: edition.title,
    location: edition.location ?? '',
    views_limit: edition.views_limit ? String(edition.views_limit) : '',
    song_release_from: edition.song_release_from ?? '',
    song_release_to: edition.song_release_to ?? '',
    heats_count: heats.filter((heat) => !heat.is_final).length || edition.heats_count,
    qualifiers_rule: edition.qualifiers_rule,
    host_user_id: edition.host_user_id ?? '',
    schedule: Object.fromEntries(EDITION_MILESTONES.map(({ key }) => [key, toLocalInputValue(edition[key])])) as Record<MilestoneKey, string>,
  };
}

function SettingsSection({ edition, heats, notify, onChanged, onSaved }: {
  edition: editions;
  heats: heats[];
  notify: Notify;
  onChanged: () => Promise<void> | void;
  onSaved: () => Promise<void> | void;
}) {
  const [profiles, setProfiles] = useState<Array<{ id: string; label: string }>>([]);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState(() => initialSettings(edition, heats));
  const initial = useMemo(() => initialSettings(edition, heats), [edition, heats]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const currentIndex = currentMilestoneIndex(edition, useNow(30000));
  const nextMilestone = EDITION_MILESTONES[currentIndex + 1] as (typeof EDITION_MILESTONES)[number] | undefined;
  const outOfOrder = scheduleOrderError(draft.schedule);
  const scheduleErrors = SCHEDULE_PHASES.filter((phase) => phaseOrderError(phase.fields, draft.schedule)).map((phase) => phase.label);

  useEffect(() => {
    void (async () => {
      const { data } = await supabase.from('profiles').select('id,display_name,country_id');
      const rows = data ?? [];
      const countryMap = await loadCountries(rows.map((row) => row.country_id).filter((id): id is number => id != null));
      setProfiles(rows
        .map((row) => {
          const country = row.country_id ? countryMap.get(row.country_id)?.name : null;
          return { id: row.id, label: country ? `${country} — ${row.display_name ?? ''}` : `${row.display_name ?? row.id} (bez kraju)` };
        })
        .sort((a, b) => a.label.localeCompare(b.label, 'pl')));
    })();
  }, []);

  const setSchedule = (key: MilestoneKey, value: string) => setDraft({ ...draft, schedule: { ...draft.schedule, [key]: value } });

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (scheduleErrors.length) {
      notify({ tone: 'warning', text: `Popraw kolejność terminów w harmonogramie: ${scheduleErrors.join(', ')}.` });
      return;
    }
    if (outOfOrder) {
      notify({ tone: 'warning', text: outOfOrder });
      return;
    }
    setSaving(true);
    try {
      const hostChanged = (draft.host_user_id || null) !== edition.host_user_id;
      const { error } = await supabase.from('editions').update({
        title: draft.title.trim(),
        location: draft.location.trim() || null,
        views_limit: draft.views_limit ? Number(draft.views_limit) : null,
        song_release_from: draft.song_release_from || null,
        song_release_to: draft.song_release_to || null,
        heats_count: draft.heats_count,
        qualifiers_rule: draft.qualifiers_rule,
        host_user_id: draft.host_user_id || null,
        host_overridden: edition.host_overridden || hostChanged,
        ...Object.fromEntries(EDITION_MILESTONES.map(({ key }) => [key, fromLocalInputValue(draft.schedule[key])])),
      }).eq('id', edition.id);
      if (error) throw error;
      if (draft.heats_count !== heats.filter((heat) => !heat.is_final).length || !heats.some((heat) => heat.is_final)) {
        await syncHeats(edition, heats, draft.heats_count);
      }
      if (hostChanged && draft.host_user_id) {
        // Piosenka hosta trafia od razu do finału.
        await supabase.from('entries').update({ is_host_entry: false }).eq('edition_id', edition.id).eq('is_host_entry', true);
        await supabase.from('entries').update({ is_host_entry: true, qualified_to_final: true, heat_id: null }).eq('edition_id', edition.id).eq('user_id', draft.host_user_id);
      }
      await onSaved();
    } catch (saveError) {
      notify({ tone: 'danger', text: `Nie zapisano ustawień: ${errorMessage(saveError)}` });
    } finally {
      setSaving(false);
    }
  }

  async function advanceStage() {
    if (!nextMilestone) return;
    const planned = edition[nextMilestone.key];
    const effects: Partial<Record<MilestoneKey, string>> = {
      heats_voting_opens_at: 'Głosowanie w heatach otworzy się od razu.',
      heats_voting_closes_at: 'Głosowanie w heatach zamknie się od razu.',
      final_voting_opens_at: 'Głosowanie w finale otworzy się od razu.',
      final_voting_closes_at: 'Głosowanie w finale zamknie się od razu.',
      results_published_at: 'Wyniki całej edycji zostaną opublikowane dla wszystkich.',
    };
    const message = [
      `Uwaga: to nadpisze harmonogram. „${nextMilestone.label}” dostanie datę i godzinę z tej chwili${planned ? ` zamiast ${formatDateTime(planned)}` : ''}.`,
      effects[nextMilestone.key],
      'Kontynuować?',
    ].filter(Boolean).join('\n\n');
    if (!window.confirm(message)) return;
    setSaving(true);
    try {
      const { error } = await supabase.rpc('advance_edition_stage', { p_edition_id: edition.id, p_expected: nextMilestone.key });
      if (error) throw error;
      notify({ tone: 'success', text: `Nowy etap: ${nextMilestone.label}.` });
    } catch (advanceError) {
      notify({ tone: 'danger', text: `Nie zmieniono etapu: ${errorMessage(advanceError)}` });
    } finally {
      setSaving(false);
      await onChanged();
    }
  }

  return (
    <section className="adsc-card rounded-2xl">
      <form onSubmit={save}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-5 py-4">
          <h2 className="flex items-center gap-2 text-lg font-bold text-white"><Settings className="h-5 w-5 text-fuchsia-300" /> Ustawienia edycji</h2>
          {dirty && <span className="rounded-full border border-amber-400/35 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-bold text-amber-200">Niezapisane zmiany</span>}
        </div>

        <div className="space-y-6 px-5 py-5">
          <FormGroup icon={Info} title="Podstawowe informacje" description="Widoczne w nagłówku i przeglądzie edycji.">
            <Field label="Slogan / podtytuł" hint="Opcjonalny — wyświetlany pod nazwą edycji.">
              <input value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} placeholder="np. United by Music" className={`w-full ${inputClass}`} />
            </Field>
            <Field label="Miejsce organizacji">
              <div className="relative">
                <MapPin className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input value={draft.location} onChange={(event) => setDraft({ ...draft, location: event.target.value })} placeholder="np. Air Albania Stadium, Tirana, Albania" className={`w-full pl-9 ${inputClass}`} />
              </div>
            </Field>
            <Field label="Limit wyświetleń" hint="Puste pole = bez limitu. Widoczny w szczegółach edycji; zgłoszenia sprawdzasz ręcznie.">
              <input type="number" min="1" step="1" value={draft.views_limit} onChange={(event) => setDraft({ ...draft, views_limit: event.target.value })} placeholder="np. 1000000" className={`w-full ${inputClass}`} />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Data wydania piosenki — od" hint="Włącznie. Puste pole = bez ograniczenia.">
                <input type="date" max={draft.song_release_to || undefined} value={draft.song_release_from} onChange={(event) => setDraft({ ...draft, song_release_from: event.target.value })} className={`w-full ${inputClass}`} />
              </Field>
              <Field label="Data wydania piosenki — do" hint="Włącznie. Zgłoszenia sprawdzasz ręcznie.">
                <input type="date" min={draft.song_release_from || undefined} value={draft.song_release_to} onChange={(event) => setDraft({ ...draft, song_release_to: event.target.value })} className={`w-full ${inputClass}`} />
              </Field>
            </div>
          </FormGroup>

          <FormGroup icon={FlagIcon} title="Etap edycji" description="Wynika z dat w harmonogramie i zmienia się sam. Decyduje, co widzą uczestnicy.">
            <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3">
              <div className="text-sm font-bold text-white">{STATUS_LABELS[edition.status]}</div>
              <p className="mt-1 text-xs text-slate-400">
                {nextMilestone
                  ? <>Następny kamień milowy: {nextMilestone.label} — {formatDateTime(edition[nextMilestone.key], 'termin nieustalony')}</>
                  : 'Edycja jest zakończona.'}
              </p>
              {nextMilestone && (
                <button type="button" disabled={saving || dirty} onClick={() => void advanceStage()} className={`mt-3 ${buttonClass.accent}`}>
                  Przejdź do następnego etapu
                </button>
              )}
              {nextMilestone && dirty && <p className="mt-2 text-[11px] text-amber-200">Najpierw zapisz lub cofnij zmiany w formularzu.</p>}
            </div>
          </FormGroup>

          <FormGroup icon={Users} title="Host i heaty" description="Host trafia od razu do finału. Zmiana liczby heatów tworzy lub usuwa puste heaty.">
            <Field label="Host edycji">
              <select value={draft.host_user_id} onChange={(event) => setDraft({ ...draft, host_user_id: event.target.value })} className={`w-full ${selectClass}`}>
                <option value="">— brak hosta —</option>
                {profiles.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
              </select>
            </Field>
            <div className="grid gap-4 sm:grid-cols-[auto_1fr]">
              <Field label="Liczba heatów">
                <div className="flex items-center gap-1">
                  <button type="button" aria-label="Mniej heatów" disabled={draft.heats_count <= 1}
                    onClick={() => setDraft({ ...draft, heats_count: Math.max(1, draft.heats_count - 1) })} className={`${buttonClass.ghost} h-10 w-10 px-0`}><Minus className="h-4 w-4" /></button>
                  <input type="number" min="1" max="12" value={draft.heats_count}
                    onChange={(event) => setDraft({ ...draft, heats_count: Math.min(12, Math.max(1, Number(event.target.value) || 1)) })}
                    className={`w-16 text-center ${inputClass}`} />
                  <button type="button" aria-label="Więcej heatów" disabled={draft.heats_count >= 12}
                    onClick={() => setDraft({ ...draft, heats_count: Math.min(12, draft.heats_count + 1) })} className={`${buttonClass.ghost} h-10 w-10 px-0`}><Plus className="h-4 w-4" /></button>
                </div>
              </Field>
              <div>
                <span className="text-xs font-semibold text-slate-300">Reguła awansów z heatu</span>
                <div className="mt-1.5 grid gap-2 sm:grid-cols-3">
                  {(Object.keys(QUALIFIERS_RULE_LABELS) as qualifiers_rule_enum[]).map((rule) => (
                    <label key={rule} className={`cursor-pointer rounded-xl border px-3 py-2 transition ${draft.qualifiers_rule === rule ? 'border-cyan-400/50 bg-cyan-500/10' : 'border-white/10 hover:bg-white/5'}`}>
                      <input type="radio" name="qualifiers_rule" value={rule} checked={draft.qualifiers_rule === rule} onChange={() => setDraft({ ...draft, qualifiers_rule: rule })} className="sr-only" />
                      <span className="block text-xs font-bold text-white">{QUALIFIERS_RULE_LABELS[rule]}</span>
                      <span className="mt-0.5 block text-[11px] text-slate-400">{QUALIFIERS_RULE_HINTS[rule]}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>
          </FormGroup>

          <FormGroup icon={CalendarClock} title="Harmonogram" description="Czas lokalny. Puste pole = termin nieustalony.">
            {SCHEDULE_PHASES.map((phase) => {
              const invalid = phaseOrderError(phase.fields, draft.schedule);
              return (
                <div key={phase.label} className={`rounded-xl border p-3 ${invalid ? 'border-rose-500/40 bg-rose-500/5' : 'border-white/10 bg-white/[0.02]'}`}>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-sm font-bold text-white">{phase.label}</span>
                    <span className="text-[11px] text-slate-500">{phase.hint}</span>
                  </div>
                  <div className="mt-2 grid gap-3 sm:grid-cols-2">
                    {phase.fields.map(({ key, label }) => (
                      <Field key={key} label={label}>
                        <div className="flex gap-1">
                          <input type="datetime-local" value={draft.schedule[key]} onChange={(event) => setSchedule(key, event.target.value)} className={`min-w-0 flex-1 ${inputClass}`} />
                          {draft.schedule[key] && (
                            <button type="button" onClick={() => setSchedule(key, '')} className={`${buttonClass.ghost} px-2`} aria-label={`Wyczyść: ${phase.label} — ${label}`}><X className="h-3.5 w-3.5" /></button>
                          )}
                        </div>
                      </Field>
                    ))}
                  </div>
                  {invalid && <p className="mt-2 text-[11px] font-semibold text-rose-300">{invalid}</p>}
                </div>
              );
            })}
            {outOfOrder && !scheduleErrors.length && <p className="text-[11px] font-semibold text-rose-300">{outOfOrder}</p>}
          </FormGroup>
        </div>

        <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-2 rounded-b-2xl border-t border-white/10 bg-[#0b1024]/95 px-5 py-3 backdrop-blur">
          <button type="button" disabled={!dirty || saving} onClick={() => setDraft(initial)} className={buttonClass.ghost}><RotateCcw className="h-3.5 w-3.5" /> Cofnij zmiany</button>
          <button type="submit" disabled={!dirty || saving} className={buttonClass.primary}><Save className="h-4 w-4" /> {saving ? 'Zapisywanie...' : 'Zapisz ustawienia'}</button>
        </div>
      </form>
    </section>
  );
}

// ============================================================================
// Bukmacherka i publikacja (admin)
// ============================================================================

function PublicationSection({ edition, notify, onSaved }: { edition: editions; notify: Notify; onSaved: () => Promise<void> | void }) {
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<{ error: { message: string } | null }>, success: string) {
    setBusy(true);
    const { error } = await action();
    setBusy(false);
    notify(error ? { tone: 'danger', text: error.message } : { tone: 'success', text: success });
    if (!error) await onSaved();
  }

  async function publishResults() {
    if (!window.confirm('Opublikować wyniki całej edycji? Wszyscy uczestnicy zobaczą wyniki i szczegóły głosów.')) return;
    setBusy(true);
    try {
      // Status edycji, publikacja heatów i powiadomienie Discord — atomowo w jednym RPC.
      const { error } = await supabase.rpc('publish_edition_results', { p_edition_id: edition.id });
      if (error) throw error;
      notify({ tone: 'success', text: 'Wyniki opublikowane, powiadomienie Discord w kolejce.' });
      await onSaved();
    } catch (publishError) {
      notify({ tone: 'danger', text: errorMessage(publishError) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="space-y-3">
      <h2 className="text-lg font-bold text-white">Bukmacherka i publikacja</h2>
      <p className="text-xs text-slate-400">
        Bukmacherka: {edition.bookmaker_published ? `opublikowana ${formatDateTime(edition.bookmaker_published_at)}` : edition.bookmaker_open ? 'otwarta' : 'zamknięta'}.
        Wyniki: {edition.status === 'results_published' ? `opublikowane ${formatDateTime(edition.results_published_at)}` : 'nieopublikowane'}.
      </p>
      <div className="flex flex-wrap gap-2">
        {!edition.bookmaker_published && (
          <button type="button" disabled={busy} className={buttonClass.secondary}
            onClick={() => void run(async () => supabase.from('editions').update({ bookmaker_open: !edition.bookmaker_open }).eq('id', edition.id), edition.bookmaker_open ? 'Bukmacherka wstrzymana.' : 'Bukmacherka otwarta.')}>
            {edition.bookmaker_open ? 'Wstrzymaj bukmacherkę' : 'Otwórz bukmacherkę'}
          </button>
        )}
        {!edition.bookmaker_published && (
          <button type="button" disabled={busy} className={buttonClass.accent}
            onClick={() => window.confirm('Zamknąć bukmacherkę i opublikować zestawienie?') && void run(async () => supabase.rpc('close_bookmaker_and_publish', { p_edition_id: edition.id }), 'Bukmacherka zamknięta, notowania opublikowane.')}>
            Zamknij i opublikuj notowania
          </button>
        )}
        {edition.status !== 'results_published' && (
          <button type="button" disabled={busy} onClick={() => void publishResults()}
            className="rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-3 py-2 text-xs font-bold text-emerald-100 disabled:opacity-45">
            Opublikuj wyniki edycji
          </button>
        )}
      </div>
    </Card>
  );
}

// ============================================================================
// Zgłoszenia
// ============================================================================

function EntriesSection({ edition, heats, entries, setEntries, notify }: {
  edition: editions;
  heats: heats[];
  entries: EntryView[];
  setEntries: React.Dispatch<React.SetStateAction<EntryView[] | null>>;
  notify: Notify;
}) {
  const [dsqReason, setDsqReason] = useState<Record<string, string>>({});
  const [submissionByEntry, setSubmissionByEntry] = useState<Map<number, SubmissionView>>(new Map());
  const [busy, setBusy] = useState(false);
  const regularHeats = heats.filter((heat) => !heat.is_final);
  const accepted = entries.filter((entry) => entry.status === 'accepted');

  const loadSubmissions = useCallback(async () => {
    const list = await fetchSubmissions({ editionId: edition.id, statuses: ['accepted'] });
    setSubmissionByEntry(new Map(list.flatMap((item) => (item.entry_id != null ? [[item.entry_id, item] as const] : []))));
  }, [edition.id]);

  useLoad(loadSubmissions);

  const patchLocal = (entryId: number, patch: (entry: EntryView) => EntryView) =>
    setEntries((list) => list?.map((entry) => (entry.id === entryId ? patch(entry) : entry)) ?? list);

  async function updateEntry(entry: EntryView, patch: Partial<entries>) {
    const { error } = await supabase.from('entries').update(patch).eq('id', entry.id);
    if (error) notify({ tone: 'danger', text: `${entryLabel(entry)}: ${error.message}` });
    else patchLocal(entry.id, (current) => ({ ...current, ...patch }));
  }

  async function updateSong(entry: EntryView, song: entry_songs, patch: Partial<entry_songs>) {
    const { error } = await supabase.from('entry_songs').update(patch).eq('id', song.id);
    if (error) return notify({ tone: 'danger', text: `${song.title}: ${error.message}` });
    patchLocal(entry.id, (current) => {
      const songs = current.songs.map((item) => (item.id === song.id ? { ...item, ...patch } : item));
      return { ...current, songs, song: current.song?.id === song.id ? { ...current.song, ...patch } : current.song };
    });
  }

  async function substitute(entry: EntryView, backupId: number, title: string) {
    if (!window.confirm(`Zastąpić piosenkę ${entryLabel(entry)} zapasową „${title}”? Obecna piosenka zniknie z bazy (kandydat preselekcji wróci do preselekcji).`)) return;
    setBusy(true);
    const { error } = await supabase.rpc('substitute_backup_song', { p_entry_id: entry.id, p_backup_id: backupId });
    setBusy(false);
    if (error) return notify({ tone: 'danger', text: `${entryLabel(entry)}: ${error.message}` });
    notify({ tone: 'success', text: `${entryLabel(entry)}: piosenka zastąpiona przez „${title}”.` });
    const [fresh] = await fetchEditionEntriesById(entry.id);
    if (fresh) patchLocal(entry.id, () => fresh);
    await loadSubmissions();
  }

  async function applyDsq(entry: EntryView) {
    const reason = (dsqReason[entry.id] ?? '').trim();
    if (!reason) return notify({ tone: 'warning', text: 'Podaj powód DSQ.' });
    if (!entry.user_id) return notify({ tone: 'warning', text: 'To zgłoszenie nie ma właściciela (archiwalny kraj bez konta) — DSQ z banem nie jest możliwe.' });
    if (!window.confirm(`Nadać DSQ: ${entryLabel(entry)}? Punkty zostaną wyzerowane, a uczestnik otrzyma ban na tę i następną edycję.`)) return;
    const { error } = await supabase.rpc('apply_dsq_for_missing_vote', { p_edition_id: edition.id, p_user_id: entry.user_id, p_reason: reason });
    if (error) return notify({ tone: 'danger', text: error.message });
    patchLocal(entry.id, (current) => ({ ...current, is_dsq: true, dsq_reason: reason, dsq_at: new Date().toISOString() }));
    notify({ tone: 'success', text: `DSQ nadane: ${entryLabel(entry)} (ban do ${editionName(edition.edition_number + 1)}).` });
  }

  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold text-white">Uczestnicy konkursu ({accepted.length})</h2>
        <span className="text-xs text-slate-400">Zgłoszenia akceptujesz w Zarządzanie → Zgłoszenia.</span>
      </div>
      <div className="space-y-2">
        {accepted.map((entry) => {
          const submission = submissionByEntry.get(entry.id);
          const backups = submission?.backups.filter((song) => song.song_id == null) ?? [];
          const song = entry.song;
          return (
            <details key={entry.id} className={`group rounded-xl border p-3 ${entry.is_dsq ? 'border-rose-500/35 bg-rose-500/5' : entry.is_dnf ? 'border-slate-400/30 bg-slate-500/5' : 'border-white/10 bg-white/[0.03]'}`}>
              <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2">
                <Flag country={entry.country} className="h-5 w-7" />
                <span className="font-bold text-white">{entryLabel(entry)}</span>
                <span className="text-xs text-slate-400">{entry.displayName}</span>
                <span className="text-xs text-slate-500">• {SELECTION_LABELS[entry.selection_type]}</span>
                {entry.is_host_entry && <span className="rounded bg-amber-500/20 px-1.5 text-[10px] font-bold text-amber-200">HOST</span>}
                {entry.is_dsq && <span className="rounded bg-rose-500/25 px-1.5 text-[10px] font-black text-rose-200">DSQ</span>}
                {entry.is_dnf && <span className="rounded bg-slate-500/30 px-1.5 text-[10px] font-black text-slate-200">DNF</span>}
                {entry.qualified_to_final && <span className="rounded bg-emerald-500/20 px-1.5 text-[10px] font-black text-emerald-200">FINAŁ</span>}
                <span className="ml-auto w-full truncate text-[11px] text-slate-400 sm:w-auto">{song ? `${entry.artistsBySong.get(song.id) ?? ''} — ${song.title}` : 'brak piosenki'}</span>
              </summary>
              <div className="mt-3 space-y-3 border-t border-white/10 pt-3">
                <div className="grid gap-2 sm:grid-cols-4">
                  <label className="text-[11px] text-slate-400">Heat
                    <select value={entry.heat_id ?? ''} disabled={entry.is_host_entry} onChange={(event) => void updateEntry(entry, { heat_id: event.target.value ? Number(event.target.value) : null })} className={`mt-1 w-full ${selectClass} py-1.5 text-xs`}>
                      <option value="">{entry.is_host_entry ? 'Host — bezpośrednio w finale' : '— nieprzypisany —'}</option>
                      {regularHeats.map((heat) => <option key={heat.id} value={heat.id}>{heat.name}</option>)}
                    </select>
                  </label>
                  <label className="text-[11px] text-slate-400">{entry.is_host_entry ? 'Kolejność startowa' : 'Kolejność w heacie'}
                    <input type="number" min="1" defaultValue={entry.running_order ?? ''} key={`ro-${entry.id}-${entry.running_order}`}
                      onBlur={(event) => {
                        const value = event.target.value ? Number(event.target.value) : null;
                        if (value !== entry.running_order) void updateEntry(entry, { running_order: value });
                      }}
                      className={`mt-1 w-full ${inputClass} py-1.5 text-xs`} />
                  </label>
                  <label className="text-[11px] text-slate-400">Kolejność w finale
                    <input type="number" min="1" defaultValue={entry.final_running_order ?? ''} key={`fro-${entry.id}-${entry.final_running_order}`}
                      onBlur={(event) => {
                        const value = event.target.value ? Number(event.target.value) : null;
                        if (value !== entry.final_running_order) void updateEntry(entry, { final_running_order: value });
                      }}
                      className={`mt-1 w-full ${inputClass} py-1.5 text-xs`} />
                  </label>
                  <label className="flex items-center gap-2 self-end rounded-lg border border-white/10 px-2 py-2 text-xs text-slate-300">
                    <input type="checkbox" checked={entry.qualified_to_final ?? false} onChange={(event) => void updateEntry(entry, { qualified_to_final: event.target.checked })} /> Awans do finału
                  </label>
                </div>
                {entry.selection_type === 'preselection' && (
                  <label className="block text-[11px] text-slate-400">Nazwa preselekcji
                    <input defaultValue={entry.preselection_name ?? ''} key={`pn-${entry.id}-${entry.preselection_name}`} placeholder={`Preselekcje — ${entry.country?.name ?? ''}`}
                      onBlur={(event) => {
                        const value = event.target.value.trim() || null;
                        if (value !== entry.preselection_name) void updateEntry(entry, { preselection_name: value });
                      }}
                      className={`mt-1 w-full ${inputClass} py-1.5 text-xs`} />
                  </label>
                )}
                {song && (
                  <div className="grid gap-2 rounded-lg border border-emerald-400/30 bg-emerald-500/5 p-2 md:grid-cols-[1.4fr_90px]">
                    <div className="min-w-0">
                      <input defaultValue={song.title} key={`t-${song.id}-${song.title}`} aria-label="Tytuł"
                        onBlur={(event) => event.target.value.trim() !== song.title && void updateSong(entry, song, { title: event.target.value.trim() })}
                        className={`w-full ${inputClass} py-1.5 text-xs`} />
                      <div className="mt-1 truncate text-[11px] text-slate-400">
                        {entry.artistsBySong.get(song.id) ?? 'brak artystów'} • <a href={song.youtube_url} target="_blank" rel="noreferrer" className="text-cyan-300 hover:underline">YouTube</a>
                        {' • '}<SongLink songId={song.id} className="text-cyan-300 hover:underline">strona piosenki</SongLink>
                      </div>
                      <input defaultValue={song.spotify_url ?? ''} key={`sp-${song.id}-${song.spotify_url}`} placeholder="Link Spotify" aria-label="Link Spotify"
                        onBlur={(event) => {
                          const value = event.target.value.trim() || null;
                          if (value !== song.spotify_url) void updateSong(entry, song, { spotify_url: value });
                        }}
                        className={`mt-1 w-full ${inputClass} py-1.5 text-xs`} />
                    </div>
                    <input defaultValue={secondsToTimestamp(song.recap_timestamp_sec)} key={`ts-${song.id}-${song.recap_timestamp_sec}`} placeholder="M:SS" aria-label="Recap (M:SS)"
                      onBlur={(event) => {
                        const seconds = timestampToSeconds(event.target.value);
                        if (event.target.value && seconds === null) notify({ tone: 'warning', text: 'Timestamp musi mieć format M:SS.' });
                        else if (seconds !== song.recap_timestamp_sec) void updateSong(entry, song, { recap_timestamp_sec: seconds });
                      }}
                      className={`${inputClass} self-start py-1.5 text-xs`} />
                  </div>
                )}
                {backups.length > 0 && (
                  <div className="space-y-1">
                    <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Piosenki zapasowe ze zgłoszenia</h4>
                    {backups.map((backup) => (
                      <div key={backup.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-white/5 px-2 py-1.5 text-xs">
                        <span className="text-slate-500">#{backup.backup_priority}</span>
                        <span className="min-w-0 flex-1 truncate text-slate-200">{backup.title} <span className="text-slate-400">— <ArtistLinks artists={backup.artists} fallback="?" flags={false} /></span></span>
                        <a href={backup.youtube_url} target="_blank" rel="noreferrer" className="text-cyan-300 hover:underline">YouTube</a>
                        <button type="button" disabled={busy} onClick={() => void substitute(entry, backup.id, backup.title)} className={buttonClass.ghost}>Zamień na tę piosenkę</button>
                      </div>
                    ))}
                  </div>
                )}
                {entry.is_dsq ? (
                  <Notice tone="danger">DSQ {formatDateTime(entry.dsq_at, '')}: {entry.dsq_reason ?? 'brak powodu'}</Notice>
                ) : entry.is_dnf ? (
                  <Notice>DNF ({entry.dsq_stage === 'final' ? 'przed finałem' : 'w heacie'}): {entry.dsq_reason ?? 'wycofanie się z udziału'}</Notice>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <input value={dsqReason[entry.id] ?? ''} onChange={(event) => setDsqReason({ ...dsqReason, [entry.id]: event.target.value })}
                      placeholder="Powód DSQ (np. brak głosu w Heat 2)" className={`min-w-60 flex-1 ${inputClass} py-1.5 text-xs`} />
                    <button type="button" onClick={() => void applyDsq(entry)} className={buttonClass.danger}><ShieldAlert className="h-3.5 w-3.5" /> Nadaj DSQ</button>
                  </div>
                )}
              </div>
            </details>
          );
        })}
        {!accepted.length && <p className="text-sm text-slate-400">W konkursie nie ma jeszcze uczestników — zaakceptuj zgłoszenia w Zarządzanie → Zgłoszenia.</p>}
      </div>
    </Card>
  );
}

async function fetchEditionEntriesById(entryId: number): Promise<EntryView[]> {
  const { data } = await supabase.from('entries').select('*').eq('id', entryId);
  return buildEntryViews(data ?? []);
}

// ============================================================================
// Heaty: losowanie, awanse, punktacja
// ============================================================================

function HeatsSection({ edition, heats, entries, rules, notify, onSaved }: {
  edition: editions;
  heats: heats[];
  entries: EntryView[];
  rules: heat_point_rules[];
  notify: Notify;
  onSaved: () => Promise<void>;
}) {
  const [drawOpen, setDrawOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const regularHeats = heats.filter((heat) => !heat.is_final);
  const drawable = entries.filter((entry) => entry.status === 'accepted' && !entry.is_host_entry);

  async function saveDraw(assignments: DrawAssignment[]) {
    setSaving(true);
    try {
      const results = await Promise.all(assignments.map((item) =>
        supabase.from('entries').update({ heat_id: item.heatId, running_order: item.runningOrder }).eq('id', item.entryId)));
      const failed = results.find((result) => result.error);
      if (failed?.error) throw failed.error;
      const hostEntries = entries.filter((entry) => entry.is_host_entry && entry.status === 'accepted');
      if (hostEntries.length) {
        const { error } = await supabase.from('entries').update({ heat_id: null, qualified_to_final: true }).in('id', hostEntries.map((entry) => entry.id));
        if (error) throw error;
      }
      setDrawOpen(false);
      notify({ tone: 'success', text: 'Losowanie heatów i kolejności startowej zapisane.' });
      await onSaved();
    } catch (saveError) {
      notify({ tone: 'danger', text: `Nie zapisano losowania: ${errorMessage(saveError)}` });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold text-white">Heaty, awanse i punktacja</h2>
        <button type="button" onClick={() => setDrawOpen(true)} disabled={!drawable.length || !regularHeats.length} className={buttonClass.accent}>
          <Dices className="h-4 w-4" /> Losowanie heatów (koło fortuny)
        </button>
      </div>
      {!isAtLeast(edition.status, 'submissions_review') && <Notice tone="info">Losowanie przeprowadza się po zamknięciu i weryfikacji zgłoszeń ({drawable.length} zaakceptowanych bez hosta).</Notice>}
      {drawOpen && <DrawWheel heats={regularHeats} entries={drawable} saving={saving} onClose={() => setDrawOpen(false)} onConfirm={(assignments) => void saveDraw(assignments)} />}
      <div className="grid gap-3 xl:grid-cols-2">
        {heats.map((heat) => (
          <HeatCard key={heat.id} edition={edition} heat={heat} entries={entriesForHeat(heat, entries)} rules={rules.filter((rule) => rule.heat_id === heat.id)} notify={notify} onSaved={onSaved} />
        ))}
      </div>
    </Card>
  );
}

function HeatCard({ edition, heat, entries, rules, notify, onSaved }: {
  edition: editions;
  heat: heats;
  entries: EntryView[];
  rules: heat_point_rules[];
  notify: Notify;
  onSaved: () => Promise<void>;
}) {
  const sortedRules = useMemo(() => [...rules].sort((a, b) => a.rank_position - b.rank_position), [rules]);
  const [points, setPoints] = useState<number[]>(() => sortedRules.map((rule) => rule.points));
  const [busy, setBusy] = useState(false);
  const ruleQualifiers = qualifiersFor(edition.qualifiers_rule, entries.length, null);
  // Głosujący pomijają własną piosenkę, więc miejsc z punktami jest co najwyżej (n − 1).
  const suggestedPositions = Math.max(1, entries.length - 1);

  async function updateHeat(patch: Partial<heats>, success: string) {
    setBusy(true);
    const { error } = await supabase.from('heats').update(patch).eq('id', heat.id);
    setBusy(false);
    notify(error ? { tone: 'danger', text: `${heat.name}: ${error.message}` } : { tone: 'success', text: success });
    if (!error) await onSaved();
  }

  async function savePoints() {
    if (points.some((value) => !Number.isInteger(value) || value < 0)) return notify({ tone: 'warning', text: 'Punkty muszą być nieujemnymi liczbami całkowitymi.' });
    setBusy(true);
    try {
      const { error: deleteError } = await supabase.from('heat_point_rules').delete().eq('heat_id', heat.id);
      if (deleteError) throw deleteError;
      if (points.length) {
        const { error } = await supabase.from('heat_point_rules').insert(points.map((value, index) => ({ heat_id: heat.id, rank_position: index + 1, points: value })));
        if (error) throw error;
      }
      notify({ tone: 'success', text: `${heat.name}: punktacja zapisana (${points.join(', ')}).` });
      await onSaved();
    } catch (saveError) {
      notify({ tone: 'danger', text: `${heat.name}: ${errorMessage(saveError)}` });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`space-y-3 rounded-xl border p-3 ${heat.is_final ? 'border-amber-400/30 bg-amber-500/5' : 'border-white/10 bg-white/[0.03]'}`}>
      <div className="flex flex-wrap items-center gap-2">
        <input defaultValue={heat.name} key={`n-${heat.id}-${heat.name}`} aria-label="Nazwa heatu"
          onBlur={(event) => event.target.value.trim() && event.target.value.trim() !== heat.name && void updateHeat({ name: event.target.value.trim() }, 'Nazwa zapisana.')}
          className={`w-36 ${inputClass} py-1.5 text-sm font-bold`} />
        <span className="text-xs text-slate-400">{entries.length} piosenek</span>
        <div className="ml-auto flex flex-wrap gap-2">
          <label className="flex items-center gap-1.5 text-xs text-slate-300">
            <input type="checkbox" checked={heat.voting_open} disabled={busy} onChange={(event) => void updateHeat({ voting_open: event.target.checked }, event.target.checked ? 'Głosowanie otwarte.' : 'Głosowanie zamknięte.')} /> Głosowanie
          </label>
          <label className="flex items-center gap-1.5 text-xs text-slate-300">
            <input type="checkbox" checked={heat.results_published} disabled={busy} onChange={(event) => void updateHeat({ results_published: event.target.checked }, event.target.checked ? 'Wyniki heatu opublikowane.' : 'Wyniki heatu ukryte.')} /> Wyniki publiczne
          </label>
        </div>
      </div>
      {entries.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {[...entries].sort((a, b) => (a.running_order ?? 99) - (b.running_order ?? 99)).map((entry) => (
            <span key={entry.id} className="inline-flex items-center gap-1 rounded bg-white/5 px-1.5 py-0.5 text-[10px] text-slate-300" title={entryLabel(entry)}>
              {entry.running_order ?? '–'}. <Flag country={entry.country} className="h-3 w-4" />{entry.country?.code}
            </span>
          ))}
        </div>
      )}
      {!heat.is_final && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-[11px] text-slate-400">Awanse (reguła: {ruleQualifiers})
            <input type="number" min="0" max={entries.length} defaultValue={heat.qualifiers_count ?? ''} key={`q-${heat.id}-${heat.qualifiers_count}`} placeholder={String(ruleQualifiers)}
              onBlur={(event) => {
                const value = event.target.value ? Number(event.target.value) : null;
                if (value !== heat.qualifiers_count) void updateHeat({ qualifiers_count: value, qualifiers_manual_override: value != null }, 'Liczba awansów zapisana.');
              }}
              className={`mt-1 block w-24 ${inputClass} py-1.5 text-xs`} />
          </label>
          {heat.qualifiers_manual_override && (
            <button type="button" disabled={busy} onClick={() => void updateHeat({ qualifiers_manual_override: false, qualifiers_count: null }, 'Przywrócono regułę awansów.')} className={buttonClass.ghost}>Przywróć regułę</button>
          )}
        </div>
      )}
      <div>
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
          <span>Punkty za miejsca ({points.length} pozycji)</span>
          <span className="flex gap-1">
            <button type="button" onClick={() => setPoints(defaultPointsFor(suggestedPositions))} className="rounded border border-white/10 px-1.5 py-0.5 hover:bg-white/5">Dopasuj do {suggestedPositions}</button>
            <button type="button" onClick={() => setPoints([...points, 0])} className="rounded border border-white/10 px-1.5 py-0.5 hover:bg-white/5">+ pozycja</button>
            <button type="button" onClick={() => setPoints(points.slice(0, -1))} disabled={!points.length} className="rounded border border-white/10 px-1.5 py-0.5 hover:bg-white/5">− pozycja</button>
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {points.map((value, index) => (
            <label key={index} className="flex items-center gap-1 rounded-lg border border-white/10 px-1.5 py-1 text-[10px] text-slate-400">
              #{index + 1}
              <input type="number" min="0" value={value} onChange={(event) => setPoints(points.map((item, i) => (i === index ? Number(event.target.value) : item)))}
                className="w-11 rounded border border-white/10 bg-slate-950 px-1 py-0.5 text-center text-white" />
            </label>
          ))}
        </div>
        <button type="button" disabled={busy} onClick={() => void savePoints()} className={`mt-2 ${buttonClass.secondary}`}>Zapisz punktację</button>
      </div>
    </div>
  );
}

// ============================================================================
// Brakujące głosy → DSQ
// ============================================================================

function MissingVotesSection({ edition, heats, entries, notify, onSaved }: {
  edition: editions;
  heats: heats[];
  entries: EntryView[];
  notify: Notify;
  onSaved: () => Promise<void>;
}) {
  const [voted, setVoted] = useState<Array<{ heat_id: number; voter_user_id: string | null }> | null>(null);
  const [names, setNames] = useState<Map<string, { display_name: string; country_id: number | null }>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const closedHeats = heats.filter((heat) => !heat.voting_open && isAtLeast(edition.status, heat.is_final ? 'final_closed' : 'heats_closed'));

  useEffect(() => {
    if (!closedHeats.length) return;
    let active = true;
    void (async () => {
      const { data, error: loadError } = await supabase.from('votes').select('heat_id,voter_user_id').in('heat_id', closedHeats.map((heat) => heat.id));
      if (!active) return;
      if (loadError) setError(loadError.message);
      else setVoted(data ?? []);
      if (edition.host_user_id) setNames(await loadProfileNames([edition.host_user_id]));
    })();
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- lista heatów zmienia się tylko po przeładowaniu edycji
  }, [edition.id, edition.status, heats]);

  if (!closedHeats.length) return null;

  const missing = voted ? closedHeats.flatMap((heat) => requiredVoters(heat, edition, entries)
    .filter((userId) => !voted.some((vote) => vote.heat_id === heat.id && vote.voter_user_id === userId))
    .map((userId) => ({ heat, userId, entry: entries.find((entry) => entry.user_id === userId) ?? null }))) : [];

  async function dsq(userId: string, heat: heats) {
    const reason = `Brak wymaganego głosu: ${heat.name}`;
    if (!window.confirm(`${reason}. Nadać DSQ? Punkty zostaną wyzerowane, ban na tę i następną edycję.`)) return;
    const { error: rpcError } = await supabase.rpc('apply_dsq_for_missing_vote', { p_edition_id: edition.id, p_user_id: userId, p_reason: reason });
    notify(rpcError ? { tone: 'danger', text: rpcError.message } : { tone: 'success', text: 'DSQ nadane.' });
    if (!rpcError) await onSaved();
  }

  return (
    <Card className="space-y-3">
      <h2 className="text-lg font-bold text-white">Brakujące głosy</h2>
      <p className="text-xs text-slate-400">Wymagany głos: uczestnicy heatu oraz host w każdym heacie; w finale wszyscy zaakceptowani uczestnicy.</p>
      {error && <Notice tone="warning">Nie można odczytać listy głosujących: {error}</Notice>}
      {voted && !missing.length && <Notice tone="success">Wszystkie wymagane głosy zostały oddane.</Notice>}
      <div className="space-y-1.5">
        {missing.map(({ heat, userId, entry }) => (
          <div key={`${heat.id}-${userId}`} className="flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm">
            <Flag country={entry?.country} className="h-4 w-6" />
            <span className="font-semibold text-white">
              <ParticipantLink userId={userId} countryId={entry?.country_id}>{entry ? entryLabel(entry) : names.get(userId)?.display_name ?? 'Host'}</ParticipantLink>
            </span>
            <span className="text-xs text-slate-400">nie zagłosował(a) w: {heat.name}</span>
            {entry?.is_dsq
              ? <span className="ml-auto text-xs font-bold text-rose-300">DSQ</span>
              : <button type="button" onClick={() => void dsq(userId, heat)} className={`ml-auto ${buttonClass.danger}`}>Nadaj DSQ</button>}
          </div>
        ))}
      </div>
    </Card>
  );
}

// ============================================================================
// Głosy na żywo (tylko admin)
// ============================================================================

function LiveVotesSection({ heats, entries }: { heats: heats[]; entries: EntryView[] }) {
  const [votes, setVotes] = useState<VoteWithItems[] | null>(null);
  const [voters, setVoters] = useState<Map<string, { display_name: string; country_id: number | null }>>(new Map());
  const [countryMap, setCountryMap] = useState<Map<number, countries>>(new Map());
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const rows = await loadHeatVotes(heats.map((heat) => heat.id));
      setVotes(rows);
      setVoters(await loadProfileNames(rows.map((vote) => vote.voter_user_id)));
      setCountryMap(await loadCountries(rows.map((vote) => vote.voter_country_id)));
    } catch (loadError) {
      setError(errorMessage(loadError));
    }
  }, [heats]);

  useLoad(load);

  const songName = (songId: number) => {
    const entry = entries.find((item) => item.songs.some((song) => song.id === songId));
    return entry ? entry.country?.code ?? entryLabel(entry) : '?';
  };

  return (
    <Card className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold text-white">Głosy na żywo <span className="text-xs font-normal text-slate-400">(widoczne tylko dla admina)</span></h2>
        <button type="button" onClick={() => void load()} className={buttonClass.ghost}><RefreshCw className="h-3.5 w-3.5" /> Odśwież</button>
      </div>
      {error && <Notice tone="danger">{error}</Notice>}
      {!votes && !error && <p className="text-sm text-slate-400">Wczytywanie...</p>}
      {votes && heats.map((heat) => {
        const heatVotes = votes.filter((vote) => vote.heat_id === heat.id);
        return (
          <details key={heat.id} className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
            <summary className="cursor-pointer text-sm font-bold text-white">{heat.name} — {heatVotes.length} głosów</summary>
            <div className="mt-2 space-y-1.5">
              {heatVotes.map((vote) => (
                <div key={vote.id} className="rounded-lg bg-white/5 px-2 py-1.5 text-xs text-slate-300">
                  <div className="flex flex-wrap items-center gap-2">
                    <Flag country={countryMap.get(vote.voter_country_id)} className="h-3.5 w-5" />
                    <strong className="text-white">{vote.voter_user_id ? voters.get(vote.voter_user_id)?.display_name ?? 'Uczestnik' : 'Kraj bez konta'}</strong>
                    <span className="text-cyan-300">{BUCKET_LABELS[vote.vote_bucket]}</span>
                    <span className="ml-auto text-slate-500">{formatDateTime(vote.submitted_at, '')}</span>
                  </div>
                  <div className="mt-1 text-[11px]">
                    {vote.items.map((item) => `${item.rank_position}. ${songName(item.song_id)} ${item.points_awarded}${item.zeroed_by_dsq ? ' (DSQ→0)' : ''}`).join(' • ')}
                  </div>
                </div>
              ))}
              {!heatVotes.length && <p className="text-xs text-slate-500">Brak głosów.</p>}
            </div>
          </details>
        );
      })}
    </Card>
  );
}
