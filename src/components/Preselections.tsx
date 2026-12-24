import { useCallback, useState } from 'react';
import { ArrowLeft, Check, ChevronRight, Clock3, Pencil } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLoad } from '../hooks/useLoad';
import { useNow } from '../hooks/useNow';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';
import { can } from '../lib/permissions';
import { preselectionVotingOpen, relativeTime } from '../lib/editionStage';
import { fetchSubmissions, type SubmissionView } from '../lib/submissions';
import { usePreselectionStandings } from '../hooks/usePreselectionStandings';
import { formatDateTime } from '../lib/format';
import { buttonClass } from '../lib/styles';
import { Card, Flag, Loading } from './ui';
import { RankingWorkspace } from './RankingWorkspace';
import { PreselectionInfoEditor } from './PreselectionInfoEditor';
import { PreselectionResults } from './PreselectionResults';
import type { editions } from '../types/database';

type Phase = 'voting' | 'awaiting' | 'external' | 'preparing' | 'closed';

function phaseOf(submission: SubmissionView, now: number): Phase {
  if (submission.preselection_closed_at) return 'closed';
  if (!submission.preselection_mode) return 'preparing';
  if (submission.preselection_mode === 'external') return 'external';
  return preselectionVotingOpen(submission, now) ? 'voting' : 'awaiting';
}

/** Kolejność na liście: najpierw trwające głosowania (najbliższy termin pierwszy). */
const PHASE_ORDER: Record<Phase, number> = { voting: 0, awaiting: 1, external: 2, preparing: 3, closed: 4 };

/**
 * Preselekcje edycji: lista krajów z terminami (zielone — te, w których już
 * głosowano), a po wybraniu kraju widok jak dla heatu/finału: szczegółowe
 * wyniki → moje głosy → mój ranking.
 */
export function Preselections({ edition, activeId, onSelect }: {
  edition: editions;
  activeId: number | null;
  onSelect: (submissionId: number | null) => void;
}) {
  const { user, profile } = useAuthAndProfile();
  const now = useNow(30000);
  const [items, setItems] = useState<SubmissionView[] | null>(null);
  const [votedIn, setVotedIn] = useState<Set<number>>(new Set());
  const [editing, setEditing] = useState(false);
  const canManage = can.manageEditions(profile?.role);

  const load = useCallback(async () => {
    const views = (await fetchSubmissions({ editionId: edition.id, statuses: ['accepted'] }))
      .filter((item) => item.kind === 'preselection');
    setItems(views);
    if (views.length && user) {
      const { data } = await supabase.from('preselection_votes').select('submission_id')
        .eq('voter_user_id', user.id).in('submission_id', views.map((item) => item.id));
      setVotedIn(new Set((data ?? []).map((row) => row.submission_id)));
    } else {
      setVotedIn(new Set());
    }
  }, [edition.id, user]);

  useLoad(load);

  if (!items) return <Loading label="Wczytywanie preselekcji..." />;
  if (!items.length) return <Card><p className="text-sm text-slate-400">W tej edycji nie ma zaakceptowanych preselekcji.</p></Card>;

  const active = activeId != null ? items.find((item) => item.id === activeId) ?? null : null;
  if (active) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={() => onSelect(null)} className={buttonClass.ghost}>
            <ArrowLeft className="h-3.5 w-3.5" /> Wszystkie preselekcje
          </button>
          <Flag country={active.country} className="h-5 w-8" />
          <h2 className="text-lg font-extrabold text-white">
            {active.country?.name ?? '?'}{active.preselection_name && <span className="font-semibold text-violet-200"> — {active.preselection_name}</span>}
          </h2>
          <PhaseBadge submission={active} now={now} />
          {votedIn.has(active.id) && <VotedChip />}
          {(active.user_id === user?.id || can.editPreselections(profile?.role)) && (
            <button type="button" onClick={() => setEditing(true)} className={`${buttonClass.ghost} ml-auto`}>
              <Pencil className="h-3.5 w-3.5" /> Edytuj informacje
            </button>
          )}
        </div>
        {editing && <PreselectionInfoEditor submission={active} onClose={() => setEditing(false)} onSaved={load} />}
        <PreselectionDetail key={active.id} edition={edition} submission={active}
          showResults={Boolean(active.preselection_closed_at) || active.user_id === user?.id || canManage}
          onVoted={load} />
      </div>
    );
  }

  const sorted = [...items].sort((a, b) => PHASE_ORDER[phaseOf(a, now)] - PHASE_ORDER[phaseOf(b, now)]
    || (a.preselection_voting_closes_at ?? '9').localeCompare(b.preselection_voting_closes_at ?? '9')
    || (a.country?.name ?? '').localeCompare(b.country?.name ?? '', 'pl'));

  return (
    <Card className="space-y-2">
      {sorted.map((submission) => {
        const voted = votedIn.has(submission.id);
        return (
          <button key={submission.id} type="button" onClick={() => onSelect(submission.id)}
            className={`flex w-full flex-wrap items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition hover:bg-white/10 ${voted ? 'border-emerald-400/40 bg-emerald-500/10' : 'border-white/10 bg-white/5'}`}>
            <Flag country={submission.country} className="h-5 w-8" />
            <div className="min-w-0 flex-1">
              <div className="truncate font-bold text-white">
                {submission.country?.name ?? '?'}{submission.preselection_name && <span className="font-semibold text-violet-200"> — {submission.preselection_name}</span>}
              </div>
              <div className="truncate text-xs text-slate-400">
                {submission.displayName ?? 'Uczestnik'} • kandydatów: {submission.candidates.length}
              </div>
            </div>
            <PhaseBadge submission={submission} now={now} />
            {voted && <VotedChip />}
            <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
          </button>
        );
      })}
    </Card>
  );
}

function VotedChip() {
  return (
    <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-2 py-1 text-xs font-bold text-emerald-100">
      <Check className="h-3.5 w-3.5" /> Zagłosowano
    </span>
  );
}

function PhaseBadge({ submission, now }: { submission: SubmissionView; now: number }) {
  const phase = phaseOf(submission, now);
  const deadline = submission.preselection_voting_closes_at;
  const when = deadline ? `${formatDateTime(deadline)} (${relativeTime(deadline, now)})` : null;
  const [text, tone] = {
    voting: [when ? `Głosowanie do ${when}` : 'Głosowanie trwa', 'border-emerald-400/35 bg-emerald-500/10 text-emerald-100'],
    awaiting: ['Głosowanie zakończone — wyniki wkrótce', 'border-amber-400/35 bg-amber-500/10 text-amber-100'],
    external: [when ? `Poza hubem — wyniki do ${when}` : 'Poza hubem — w toku', 'border-cyan-400/30 bg-cyan-500/10 text-cyan-100'],
    preparing: ['W przygotowaniu', 'border-white/10 bg-white/5 text-slate-300'],
    closed: [submission.preselection_closed_at ? `Zakończone ${new Date(submission.preselection_closed_at).toLocaleDateString('pl-PL')}` : 'Zakończone', 'border-white/10 bg-white/5 text-slate-300'],
  }[phase];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-xs font-bold ${tone}`}>
      {(phase === 'voting' || phase === 'external') && <Clock3 className="h-3.5 w-3.5" />}{text}
    </span>
  );
}

/** Widok preselekcji jak heatu: wyniki (macierz) → moje głosy → mój ranking. */
function PreselectionDetail({ edition, submission, showResults, onVoted }: {
  edition: editions;
  submission: SubmissionView;
  showResults: boolean;
  onVoted: () => Promise<void>;
}) {
  const hub = submission.preselection_mode === 'hub';
  const closed = Boolean(submission.preselection_closed_at);
  const { standings, reload } = usePreselectionStandings(submission);
  const rankable = (hub || closed) && submission.candidates.every((song) => song.song_id != null);
  return (
    <>
      {(hub ? showResults : closed) && <PreselectionResults edition={edition} submission={submission} standings={standings} />}
      {rankable ? (
        <RankingWorkspace edition={edition} scope="preselection" preselection={submission}
          onVoted={async () => { await Promise.all([reload(), onVoted()]); }} />
      ) : (
        <Card><p className="text-sm text-slate-400">
          {submission.preselection_mode === 'external'
            ? 'Te preselekcje odbywają się poza hubem — własny ranking kandydatów ułożysz po ogłoszeniu wyników.'
            : 'Organizator nie otworzył jeszcze głosowania — ranking kandydatów ułożysz, gdy wybierze sposób przeprowadzenia preselekcji.'}
        </p></Card>
      )}
    </>
  );
}
