import { useCallback, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ClipboardCheck, ExternalLink } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLoad } from '../hooks/useLoad';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';
import { fetchAllRows } from '../lib/data';
import { buildSubmissionViews, SUBMISSION_KIND_LABELS, submissionLabel, type SubmissionView } from '../lib/submissions';
import { ArtistLinks, ParticipantLink, SongLink } from '../components/links';
import { editionName, errorMessage, formatDateTime, youtubeAtTimestamp } from '../lib/format';
import { buttonClass, selectClass } from '../lib/styles';
import { Card, Flag, FeedbackNotice, Loading, Tabs, type Feedback } from '../components/ui';
import type { editions, entry_status_enum, submissions } from '../types/database';

type TabId = 'active' | 'accepted' | 'rejected';

const TAB_STATUS: Record<TabId, entry_status_enum> = { active: 'submitted', accepted: 'accepted', rejected: 'rejected' };
const TAB_LABELS: Record<TabId, string> = { active: 'Aktywne', accepted: 'Zatwierdzone', rejected: 'Odrzucone' };
const EMPTY_TEXT: Record<TabId, string> = {
  active: 'Brak zgłoszeń oczekujących na weryfikację.',
  accepted: 'Brak zatwierdzonych zgłoszeń.',
  rejected: 'Brak odrzuconych zgłoszeń.',
};

function isTab(value: string | null): value is TabId {
  return value === 'active' || value === 'accepted' || value === 'rejected';
}

/** Wszystkie zgłoszenia (admin i zastępca) z podziałem na aktywne, zatwierdzone i odrzucone. */
export function EditionsManagementPage() {
  const { profile } = useAuthAndProfile();
  const [params, setParams] = useSearchParams();
  const tab: TabId = isTab(params.get('tab')) ? params.get('tab') as TabId : 'active';
  const editionFilter = params.get('edition') ? Number(params.get('edition')) : null;
  const [editionMap, setEditionMap] = useState<Map<number, editions> | null>(null);
  const [items, setItems] = useState<SubmissionView[] | null>(null);
  const [counts, setCounts] = useState<Partial<Record<TabId, number>>>({});
  const [feedback, setFeedback] = useState<Feedback>(null);

  function setParam(key: string, value: string | null) {
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (value) next.set(key, value);
      else next.delete(key);
      return next;
    }, { replace: true });
  }

  const load = useCallback(async () => {
    setItems(null);
    try {
      const { data: editionRows, error: editionError } = await supabase.from('editions').select('*').order('edition_number', { ascending: false });
      if (editionError) throw editionError;
      setEditionMap(new Map((editionRows ?? []).map((edition) => [edition.id, edition])));

      const countEntries = async (status: entry_status_enum) => {
        let query = supabase.from('submissions').select('id', { count: 'exact', head: true }).eq('status', status);
        if (editionFilter) query = query.eq('edition_id', editionFilter);
        const { count } = await query;
        return count ?? 0;
      };
      const [active, accepted, rejected] = await Promise.all((['active', 'accepted', 'rejected'] as TabId[]).map((id) => countEntries(TAB_STATUS[id])));
      setCounts({ active, accepted, rejected });

      const rows = await fetchAllRows<submissions>((from, to) => {
        let query = supabase.from('submissions').select('*').eq('status', TAB_STATUS[tab]);
        if (editionFilter) query = query.eq('edition_id', editionFilter);
        return query.order('edition_id', { ascending: false }).order('id').range(from, to);
      });
      setItems(await buildSubmissionViews(rows));
    } catch (loadError) {
      setFeedback({ tone: 'danger', text: errorMessage(loadError) });
      setItems([]);
      setEditionMap((current) => current ?? new Map());
    }
  }, [editionFilter, tab]);

  useLoad(load);

  const groups = useMemo(() => {
    const byEdition = new Map<number, SubmissionView[]>();
    for (const entry of items ?? []) {
      const list = byEdition.get(entry.edition_id) ?? [];
      list.push(entry);
      byEdition.set(entry.edition_id, list);
    }
    return Array.from(byEdition.entries())
      .map(([editionId, list]) => ({
        edition: editionMap?.get(editionId) ?? null,
        editionId,
        entries: list.sort((a, b) => submissionLabel(a).localeCompare(submissionLabel(b), 'pl')),
      }))
      .sort((a, b) => (b.edition?.edition_number ?? 0) - (a.edition?.edition_number ?? 0));
  }, [editionMap, items]);

  async function review(entry: SubmissionView, status: 'accepted' | 'rejected' | 'submitted') {
    if (status === 'rejected' && entry.status === 'accepted' && entry.entry_id
      && !window.confirm(`Odrzucić zaakceptowane zgłoszenie ${submissionLabel(entry)}? Entry w konkursie i jego piosenka zostaną usunięte.`)) return;
    const { error } = await supabase.rpc('review_submission', { p_submission_id: entry.id, p_status: status });
    if (error) return setFeedback({ tone: 'danger', text: `${submissionLabel(entry)}: ${error.message}` });
    setItems((current) => current?.filter((item) => item.id !== entry.id) ?? null);
    const moved: Record<typeof status, TabId> = { accepted: 'accepted', rejected: 'rejected', submitted: 'active' };
    setCounts((current) => ({
      ...current,
      [tab]: Math.max(0, (current[tab] ?? 1) - 1),
      [moved[status]]: (current[moved[status]] ?? 0) + 1,
    }));
    const verb = status === 'accepted'
      ? entry.kind === 'preselection' ? 'preselekcja zaakceptowana — uczestnik może ją przeprowadzić' : 'zaakceptowano, entry utworzone'
      : status === 'rejected' ? 'odrzucono' : 'przywrócono do weryfikacji';
    setFeedback({ tone: 'success', text: `${submissionLabel(entry)}: ${verb}.` });
  }

  const editionOptions = useMemo(() => Array.from(editionMap?.values() ?? []), [editionMap]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="flex items-center gap-2 text-2xl font-extrabold text-white"><ClipboardCheck className="h-6 w-6 text-fuchsia-400" /> Zgłoszenia</h1>
        <select value={editionFilter ?? ''} onChange={(event) => setParam('edition', event.target.value || null)} className={selectClass} aria-label="Edycja">
          <option value="">Wszystkie edycje</option>
          {editionOptions.map((edition) => <option key={edition.id} value={edition.id}>{editionName(edition.edition_number)}</option>)}
        </select>
      </div>

      <Tabs<TabId>
        tabs={(['active', 'accepted', 'rejected'] as TabId[]).map((id) => ({ id, label: counts[id] === undefined ? TAB_LABELS[id] : `${TAB_LABELS[id]} (${counts[id]})` }))}
        active={tab}
        onChange={(next) => { setFeedback(null); setParam('tab', next === 'active' ? null : next); }}
      />
      <FeedbackNotice feedback={feedback} />
      {tab === 'active' && (
        <p className="text-xs text-slate-400">Akceptacja wyboru wewnętrznego lub zwycięzcy preselekcji tworzy entry w konkursie. Akceptacja preselekcji pozwala uczestnikowi ją przeprowadzić — entry powstanie dopiero po zgłoszeniu i akceptacji zwycięzcy.</p>
      )}

      {!items ? <Loading label="Wczytywanie zgłoszeń..." /> : !groups.length ? (
        <Card><p className="text-sm text-slate-400">{EMPTY_TEXT[tab]}</p></Card>
      ) : groups.map((group) => (
        <Card key={group.editionId} className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-bold text-white">
              {group.edition ? editionName(group.edition.edition_number) : `Edycja #${group.editionId}`}
              <span className="ml-2 text-sm font-normal text-slate-400">{group.entries.length}</span>
            </h2>
            <Link to={`/editions/${group.editionId}?tab=manage`} className="text-xs text-cyan-200 hover:text-cyan-100">Panel edycji →</Link>
          </div>
          {group.entries.map((entry) => {
            const song = entry.primary;
            return (
              <div key={entry.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-white/10 bg-white/5 px-3 py-2.5">
                <Flag country={entry.country} className="h-5 w-7" />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-white">
                    <ParticipantLink userId={entry.user_id} countryId={entry.country_id}>{submissionLabel(entry)}</ParticipantLink>{' '}
                    <span className="text-xs font-normal text-slate-400">
                      • {SUBMISSION_KIND_LABELS[entry.kind]}
                      {entry.kind !== 'internal' && entry.preselection_name && ` „${entry.preselection_name}”`}
                      {entry.reviewed_at && tab !== 'active' && ` • ${formatDateTime(entry.reviewed_at, '')}`}
                    </span>
                  </div>
                  <div className="truncate text-xs text-slate-400">
                    {entry.kind === 'preselection' ? (
                      <>{entry.candidates.length} kandydatek{entry.preselection_closed_at ? ' • zamknięta' : entry.preselection_mode ? ` • ${entry.preselection_mode === 'hub' ? 'głosowanie w hubie' : 'preselekcja zewnętrzna'}` : ''}: {entry.candidates.map((item) => item.title).join(', ')}</>
                    ) : song ? (
                      <><ArtistLinks artists={song.artists} fallback="?" /> — {song.song_id ? <SongLink songId={song.song_id}>{song.title}</SongLink> : song.title}</>
                    ) : 'brak piosenki'}
                    {entry.backups.length > 0 && ` • zapasowe: ${entry.backups.length}`}
                  </div>
                </div>
                {song?.youtube_url && entry.kind !== 'preselection' && (
                  <a href={youtubeAtTimestamp(song.youtube_url, song.recap_timestamp_sec)} target="_blank" rel="noreferrer" className="text-cyan-300" aria-label="YouTube"><ExternalLink className="h-4 w-4" /></a>
                )}
                {tab === 'active' && <>
                  <button type="button" onClick={() => void review(entry, 'accepted')} className={buttonClass.secondary}>Akceptuj</button>
                  <button type="button" onClick={() => void review(entry, 'rejected')} className={buttonClass.danger}>Odrzuć</button>
                </>}
                {tab === 'accepted' && profile?.role === 'admin' && (
                  <button type="button" onClick={() => void review(entry, 'rejected')} className={buttonClass.ghost}>Cofnij akceptację</button>
                )}
                {tab === 'rejected' && (
                  <button type="button" onClick={() => void review(entry, 'submitted')} className={buttonClass.secondary}>Przywróć do weryfikacji</button>
                )}
                <Link to={`/editions/${entry.edition_id}?tab=manage`} className={buttonClass.ghost}>Panel edycji</Link>
              </div>
            );
          })}
        </Card>
      ))}
    </div>
  );
}
