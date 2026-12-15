import { useCallback, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, CalendarDays, Crown, Settings2, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLoad } from '../hooks/useLoad';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';
import { useNow } from '../hooks/useNow';
import { can } from '../lib/permissions';
import { banScopeLabel, isBannedFor } from '../lib/data';
import { buttonClass } from '../lib/styles';
import {
  editionName, formatDateTime, isAtLeast, isSubmissionsPhase, QUALIFIERS_RULE_LABELS, STATUS_LABELS,
} from '../lib/format';
import { Card, Loading, Notice, Tabs, type TabItem } from '../components/ui';
import { ParticipantLink } from '../components/links';
import { EditionSubmission } from '../components/EditionSubmission';
import { Preselections } from '../components/Preselections';
import { RankingWorkspace } from '../components/RankingWorkspace';
import { Bookmaker } from '../components/Bookmaker';
import { EditionResults } from '../components/EditionResults';
import { EditionAdminPanel } from '../components/EditionAdminPanel';
import type { countries, editions, heats } from '../types/database';

type Host = { userId: string; name: string | null; country: countries | null } | null;

/** Dawne adresy zakładek (?tab=ranking, ?tab=heat-5, ?tab=final) → sekcja „Moje rankingi”. */
const LEGACY_RANKING_TAB = /^(ranking|final|heat-\d+)$/;

export function EditionDetailPage() {
  const { id: idParam } = useParams();
  const id = idParam && /^\d+$/.test(idParam) ? Number(idParam) : null;
  const { profile } = useAuthAndProfile();
  const [params, setParams] = useSearchParams();
  const now = useNow(60000);
  const [edition, setEdition] = useState<editions | null>(null);
  const [heatList, setHeatList] = useState<heats[]>([]);
  const [host, setHost] = useState<Host>(null);
  const [notFound, setNotFound] = useState(false);

  const reload = useCallback(async () => {
    if (id == null) {
      setNotFound(true);
      return;
    }
    const [{ data: editionData }, { data: heatsData }] = await Promise.all([
      supabase.from('editions').select('*').eq('id', id).maybeSingle(),
      supabase.from('heats').select('*').eq('edition_id', id).order('heat_number'),
    ]);
    if (!editionData) {
      setNotFound(true);
      return;
    }
    setEdition(editionData);
    setHeatList(heatsData ?? []);
    if (editionData.host_user_id) {
      const { data: hostProfile } = await supabase.from('profiles').select('display_name,country_id').eq('id', editionData.host_user_id).maybeSingle();
      const { data: hostCountry } = hostProfile?.country_id
        ? await supabase.from('countries').select('*').eq('id', hostProfile.country_id).maybeSingle()
        : { data: null };
      setHost({ userId: editionData.host_user_id, name: hostProfile?.display_name ?? null, country: hostCountry ?? null });
    } else {
      setHost(null);
    }
  }, [id]);

  useLoad(reload);

  if (notFound) return <Notice tone="warning">Nie znaleziono edycji. <Link to="/editions" className="underline">Wróć do listy</Link></Notice>;
  if (!edition) return <Loading label="Wczytywanie edycji..." />;

  const regularHeats = heatList.filter((heat) => !heat.is_final);
  const finalHeat = heatList.find((heat) => heat.is_final) ?? null;
  const submissionsPhase = isSubmissionsPhase(edition.status);
  const role = profile?.role;

  const canManage = can.manageEditions(role);
  const showRankings = !submissionsPhase;
  const showResults = isAtLeast(edition.status, 'heats_show') || can.seeLiveVotes(role);

  const tabs: TabItem<string>[] = [{ id: 'overview', label: 'Przegląd' }];
  if (submissionsPhase) {
    if (edition.status !== 'draft') tabs.push({ id: 'submission', label: 'Moje zgłoszenie' });
    tabs.push({ id: 'preselections', label: 'Preselekcje' });
  }
  if (showRankings) tabs.push({ id: 'rankings', label: 'Moje rankingi' });
  if (showResults) tabs.push({ id: 'results', label: 'Wyniki' });
  if (edition.bookmaker_open || edition.bookmaker_published) tabs.push({ id: 'bookmaker', label: 'Bukmacherka' });

  // Podzakładki „Moje rankingi”: ranking całej edycji, heaty, finał.
  const rankingTabs: TabItem<string>[] = [{ id: 'edition', label: 'Edycja' }];
  for (const heat of regularHeats) rankingTabs.push({ id: `heat-${heat.id}`, label: heat.name });
  if (finalHeat) rankingTabs.push({ id: 'final', label: finalHeat.name || 'Finał' });

  const rawTab = params.get('tab') ?? 'overview';
  const legacyRanking = showRankings && LEGACY_RANKING_TAB.test(rawTab);
  const requested = legacyRanking ? 'rankings' : rawTab;
  const managing = requested === 'manage' && canManage;
  const activeTab = managing ? 'manage' : tabs.some((tab) => tab.id === requested) ? requested : 'overview';
  const requestedSub = legacyRanking ? (rawTab === 'ranking' ? 'edition' : rawTab) : params.get('sub') ?? '';
  const activeRanking = rankingTabs.some((tab) => tab.id === requestedSub) ? requestedSub : 'edition';
  const resultsHeatId = activeTab === 'results' && /^\d+$/.test(requestedSub) ? Number(requestedSub) : null;

  const selectTab = (tabId: string, sub?: string) => {
    const next: Record<string, string> = {};
    if (tabId !== 'overview') next.tab = tabId;
    if (sub) next.sub = sub;
    setParams(next, { replace: true });
  };

  const activeHeat = activeTab === 'rankings' && activeRanking.startsWith('heat-')
    ? regularHeats.find((heat) => `heat-${heat.id}` === activeRanking)
    : undefined;

  const schedule = [
    ['Zgłoszenia — otwarcie', edition.submissions_opens_at],
    ['Zgłoszenia — zamknięcie', edition.submissions_closes_at],
    ['Heaty — start głosowania', edition.heats_voting_opens_at],
    ['Heaty — koniec głosowania', edition.heats_voting_closes_at],
    ['Finał — start głosowania', edition.final_voting_opens_at],
    ['Finał — koniec głosowania', edition.final_voting_closes_at],
    ['Publikacja wyników', edition.results_published_at],
  ] as const;
  const nextIndex = schedule.findIndex(([, value]) => value && new Date(value).getTime() > now);

  return (
    <div className="space-y-5">
      <Link to="/editions" className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white"><ArrowLeft className="h-3.5 w-3.5" /> Wszystkie edycje</Link>
      <section className="adsc-card rounded-2xl p-5 sm:p-6">
        <div className="flex flex-wrap items-start gap-4">
          <div className="flex h-16 w-24 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-white/5">
            {host?.country?.flag_url
              ? <Link to={host.country ? `/countries/${host.country.id}` : `/users/${host.userId}`} className="h-full w-full"><img src={host.country.flag_url} alt={host.country.name} title={`Host: ${host.country.name}`} className="h-full w-full object-cover" /></Link>
              : <Crown className="h-7 w-7 text-amber-300" />}
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-extrabold text-white">{editionName(edition.edition_number)}</h1>
            {edition.title && <p className="mt-0.5 text-sm text-slate-400">{edition.title}</p>}
            {host && (
              <div className="mt-2 text-sm text-slate-300">
                Host: <ParticipantLink userId={host.userId} countryId={host.country?.id} className="font-bold text-white">{host.name ?? 'Uczestnik'}</ParticipantLink>
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {edition.status !== 'results_published' && (
              <span className="rounded-xl border border-cyan-400/30 bg-cyan-500/10 px-3 py-1.5 text-xs font-bold text-cyan-100">{STATUS_LABELS[edition.status]}</span>
            )}
            {canManage && (managing
              ? <button type="button" onClick={() => selectTab('overview')} className={buttonClass.ghost}><X className="h-4 w-4" /> Zamknij zarządzanie</button>
              : <button type="button" onClick={() => selectTab('manage')} className={buttonClass.accent}><Settings2 className="h-4 w-4" /> Zarządzaj edycją</button>)}
          </div>
        </div>
        {isBannedFor(profile, edition.edition_number) && (
          <Notice tone="danger" className="mt-4">
            Ban obejmuje tę edycję ({banScopeLabel(profile, editionName)}). {profile?.ban_reason ?? ''}
          </Notice>
        )}
      </section>

      {!managing && <Tabs tabs={tabs} active={activeTab} onChange={(tabId) => selectTab(tabId)} />}

      {activeTab === 'overview' && (
        <div className="grid gap-5 lg:grid-cols-[1fr_1fr]">
          <Card>
            <h2 className="font-bold text-white">Szczegóły</h2>
            <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
              <div className="col-span-2 rounded-xl border border-white/10 bg-white/5 p-3"><dt className="text-xs text-slate-400">Miejsce</dt><dd className="font-bold text-white">{edition.location || 'nieustalone'}</dd></div>
              <div className="rounded-xl border border-white/10 bg-white/5 p-3"><dt className="text-xs text-slate-400">Heaty</dt><dd className="font-bold text-white">{regularHeats.length || edition.heats_count}</dd></div>
              <div className="rounded-xl border border-white/10 bg-white/5 p-3"><dt className="text-xs text-slate-400">Awanse z heatu</dt><dd className="font-bold text-white">{QUALIFIERS_RULE_LABELS[edition.qualifiers_rule]}</dd></div>
              <div className="rounded-xl border border-white/10 bg-white/5 p-3"><dt className="text-xs text-slate-400">Bukmacherka</dt><dd className="font-bold text-white">{edition.bookmaker_published ? 'opublikowana' : edition.bookmaker_open ? 'otwarta' : 'zamknięta'}</dd></div>
              <div className="rounded-xl border border-white/10 bg-white/5 p-3"><dt className="text-xs text-slate-400">Etap</dt><dd className="font-bold text-white">{STATUS_LABELS[edition.status]}</dd></div>
            </dl>
            <div className="mt-4 flex flex-wrap gap-2">
              {tabs.filter((tab) => tab.id !== 'overview').map((tab) => (
                <button key={tab.id} type="button" onClick={() => selectTab(tab.id)}
                  className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10">
                  {tab.label} →
                </button>
              ))}
            </div>
          </Card>
          <Card>
            <h2 className="flex items-center gap-2 font-bold text-white"><CalendarDays className="h-5 w-5 text-cyan-400" /> Harmonogram</h2>
            <div className="mt-3 divide-y divide-white/5">
              {schedule.map(([label, value], index) => {
                const past = value && new Date(value).getTime() <= now;
                return (
                  <div key={label} className={`flex items-center justify-between gap-4 py-2.5 text-sm ${index === nextIndex ? 'text-cyan-100' : ''}`}>
                    <span className={past ? 'text-slate-500' : 'text-slate-300'}>{index === nextIndex && '▶ '}{label}</span>
                    <span className={`text-right ${past ? 'text-slate-500' : 'text-slate-300'}`}>{formatDateTime(value)}</span>
                  </div>
                );
              })}
            </div>
          </Card>
        </div>
      )}

      {activeTab === 'submission' && <EditionSubmission edition={edition} />}
      {activeTab === 'preselections' && <Preselections edition={edition} />}
      {activeTab === 'rankings' && (
        <div className="space-y-4">
          <Tabs tabs={rankingTabs} active={activeRanking} onChange={(sub) => selectTab('rankings', sub)} />
          {activeRanking === 'edition' && <RankingWorkspace key="edition" edition={edition} scope="edition" />}
          {activeHeat && <RankingWorkspace key={activeHeat.id} edition={edition} scope="heat" heat={activeHeat} />}
          {activeRanking === 'final' && finalHeat && <RankingWorkspace key={finalHeat.id} edition={edition} scope="final" heat={finalHeat} />}
        </div>
      )}
      {activeTab === 'bookmaker' && <Bookmaker edition={edition} />}
      {activeTab === 'results' && (
        <EditionResults edition={edition} heats={heatList} activeHeatId={resultsHeatId} onSelectHeat={(heatId) => selectTab('results', String(heatId))} />
      )}
      {activeTab === 'manage' && <EditionAdminPanel edition={edition} heats={heatList} onChanged={reload} />}
    </div>
  );
}
