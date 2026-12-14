import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import { ClipboardCheck, ExternalLink } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLoad } from '../hooks/useLoad';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';
import { entryArtistRefs, entryLabel, fetchEditionEntries, type EntryView } from '../lib/data';
import { ParticipantLink, SongCredit } from '../components/links';
import { editionName, errorMessage, SELECTION_LABELS, STATUS_LABELS, youtubeAtTimestamp } from '../lib/format';
import { buttonClass } from '../lib/styles';
import { Card, Flag, FeedbackNotice, Loading, type Feedback } from '../components/ui';
import type { editions } from '../types/database';

/** Zarządzanie edycjami dla admina i zastępcy: szybka weryfikacja zgłoszeń i skróty do paneli edycji. */
export function EditionsManagementPage() {
  const { user } = useAuthAndProfile();
  const [editionList, setEditionList] = useState<editions[] | null>(null);
  const [pending, setPending] = useState<Array<EntryView & { edition: editions }>>([]);
  const [feedback, setFeedback] = useState<Feedback>(null);

  const load = useCallback(async () => {
    try {
      const { data } = await supabase.from('editions').select('*').order('edition_number', { ascending: false });
      const rows = data ?? [];
      setEditionList(rows);
      const active = rows.filter((edition) => edition.status === 'submissions_open' || edition.status === 'submissions_review');
      const lists = await Promise.all(active.map(async (edition) =>
        (await fetchEditionEntries(edition.id, ['submitted'])).map((entry) => ({ ...entry, edition }))));
      setPending(lists.flat());
    } catch (loadError) {
      setFeedback({ tone: 'danger', text: errorMessage(loadError) });
      setEditionList([]);
    }
  }, []);

  useLoad(load);

  async function review(entry: EntryView, status: 'accepted' | 'rejected') {
    const songId = entry.song?.id;
    const { error } = await supabase.from('entries').update({ status, reviewed_by: user?.id ?? null, reviewed_at: new Date().toISOString() }).eq('id', entry.id);
    if (error) return setFeedback({ tone: 'danger', text: error.message });
    if (status === 'accepted' && songId && entry.selection_type === 'internal') {
      const { error: songError } = await supabase.from('entry_songs').update({ is_approved_for_edition: true }).eq('id', songId);
      if (songError) setFeedback({ tone: 'warning', text: `Zaakceptowano, ale nie zatwierdzono piosenki: ${songError.message}` });
    }
    setPending((items) => items.filter((item) => item.id !== entry.id));
    setFeedback({ tone: 'success', text: `${entryLabel(entry)}: ${status === 'accepted' ? 'zaakceptowano' : 'odrzucono'}.` });
  }

  if (!editionList) return <Loading label="Wczytywanie..." />;

  return (
    <div className="space-y-5">
      <h1 className="flex items-center gap-2 text-2xl font-extrabold text-white"><ClipboardCheck className="h-6 w-6 text-fuchsia-400" /> Edycje i zgłoszenia</h1>
      <FeedbackNotice feedback={feedback} />

      <Card className="space-y-2">
        <h2 className="font-bold text-white">Zgłoszenia do weryfikacji ({pending.length})</h2>
        <p className="text-xs text-slate-400">Akceptacja wyboru wewnętrznego zatwierdza od razu jego piosenkę główną. Preselekcje i piosenki zapasowe zatwierdzaj w panelu edycji.</p>
        {pending.map((entry) => (
          <div key={entry.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-white/10 bg-white/5 px-3 py-2.5">
            <Flag country={entry.country} className="h-5 w-7" />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-white"><ParticipantLink userId={entry.user_id} countryId={entry.country_id}>{entryLabel(entry)}</ParticipantLink> <span className="text-xs font-normal text-slate-400">• {editionName(entry.edition.edition_number)} • {SELECTION_LABELS[entry.selection_type]}</span></div>
              <div className="truncate text-xs text-slate-400"><SongCredit songId={entry.song?.id} title={entry.song?.title} artists={entryArtistRefs(entry)} /> {entry.songs.length > 1 && `(+${entry.songs.length - 1})`}</div>
            </div>
            {entry.song?.youtube_url && (
              <a href={youtubeAtTimestamp(entry.song.youtube_url, entry.song.recap_timestamp_sec)} target="_blank" rel="noreferrer" className="text-cyan-300" aria-label="YouTube"><ExternalLink className="h-4 w-4" /></a>
            )}
            <button type="button" onClick={() => void review(entry, 'accepted')} className={buttonClass.secondary}>Akceptuj</button>
            <button type="button" onClick={() => void review(entry, 'rejected')} className={buttonClass.danger}>Odrzuć</button>
            <Link to={`/editions/${entry.edition_id}?tab=manage`} className={buttonClass.ghost}>Szczegóły</Link>
          </div>
        ))}
        {!pending.length && <p className="text-sm text-slate-400">Brak zgłoszeń oczekujących na weryfikację.</p>}
      </Card>

      <Card className="space-y-2">
        <h2 className="font-bold text-white">Edycje</h2>
        {editionList.map((edition) => (
          <Link key={edition.id} to={`/editions/${edition.id}?tab=manage`} className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 hover:bg-white/10">
            <span className="font-bold text-white">{editionName(edition.edition_number)} <span className="text-sm font-normal text-slate-400">{edition.title}</span></span>
            <span className="text-xs text-cyan-200">{STATUS_LABELS[edition.status]} →</span>
          </Link>
        ))}
      </Card>
    </div>
  );
}
