import { useCallback, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Check, Clock3, Crown, Settings2, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLoad } from '../hooks/useLoad';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';
import { useNow } from '../hooks/useNow';
import { can } from '../lib/permissions';
import { banScopeLabel, isBannedFor } from '../lib/data';
import { buttonClass } from '../lib/styles';
import { editionName, formatDateTime, isAtLeast, STATUS_LABELS } from '../lib/format';
import { liveTab, relativeTime, STAGE_STEPS, stageDeadline, stageStepIndex, type EditionTab } from '../lib/editionStage';
import { Card, Loading, Notice, Tabs, type TabItem } from '../components/ui';
import { ParticipantLink } from '../components/links';
import { EditionStart } from '../components/EditionStart';
import { EditionSubmission } from '../components/EditionSubmission';
import { Preselections } from '../components/Preselections';
import { RankingWorkspace } from '../components/RankingWorkspace';
import { HeatStage } from '../components/HeatStage';
import { Bookmaker } from '../components/Bookmaker';
import { EditionAdminPanel } from '../components/EditionAdminPanel';
import type { countries, editions, heats } from '../types/database';

type Host = { userId: string; name: string | null; country: countries | null } | null;

/**
 * Dawne adresy (?tab=overview|submission|rankings|results, ?tab=heat-5 itd.)
 * → nowa zakładka i podzakładka.
 */
function mapLegacyTab(tab: string, sub: string | null, heatList: heats[]): { tab: string; sub: string | null } {
  const heatTarget = (heatId: number | null) => {
    const heat = heatList.find((item) => item.id === heatId);
    return heat?.is_final ? { tab: 'final', sub: null } : { tab: 'heats', sub: heat ? String(heat.id) : null };
  };
  if (tab === 'overview') return { tab: 'start', sub: null };
  if (tab === 'submission') return { tab: 'submit', sub: null };
  if (tab === 'final') return { tab: 'final', sub: null };
  const heatTab = /^heat-(\d+)$/.exec(tab);
  if (heatTab) return heatTarget(Number(heatTab[1]));
  if (tab === 'rankings') {
    if (!sub || sub === 'edition') return { tab: 'ranking', sub: null };
    if (sub === 'final') return { tab: 'final', sub: null };
    const heatSub = /^heat-(\d+)$/.exec(sub);
    return heatSub ? heatTarget(Number(heatSub[1])) : { tab: 'ranking', sub: null };
  }
  if (tab === 'results') {
    if (sub && /^\d+$/.test(sub)) return heatTarget(Number(sub));
    return heatList.some((heat) => heat.is_final) ? { tab: 'final', sub: null } : { tab: 'heats', sub: null };
  }
  return { tab, sub };
}

export function EditionDetailPage() {
  const { id: idParam } = useParams();
  const id = idParam && /^\d+$/.test(idParam) ? Number(idParam) : null;
  const { user, profile } = useAuthAndProfile();
  const [params, setParams] = useSearchParams();
  const now = useNow(30000);
  const [edition, setEdition] = useState<editions | null>(null);
  const [heatList, setHeatList] = useState<heats[]>([]);
  const [host, setHost] = useState<Host>(null);
  /** Czy użytkownik ma zgłoszenie w tej edycji (zakładka „Moje zgłoszenie” po zamknięciu zgłoszeń). */
  const [hasSubmission, setHasSubmission] = useState(false);
  const [preselectionCount, setPreselectionCount] = useState(0);
  const [notFound, setNotFound] = useState(false);

  const reload = useCallback(async () => {
    if (id == null) {
      setNotFound(true);
      return;
    }
    const [{ data: editionData }, { data: heatsData }, { count: preselections }, { data: mine }] = await Promise.all([
      supabase.from('editions').select('*').eq('id', id).maybeSingle(),
      supabase.from('heats').select('*').eq('edition_id', id).order('heat_number'),
      supabase.from('submissions').select('id', { count: 'exact', head: true }).eq('edition_id', id).eq('kind', 'preselection').eq('status', 'accepted'),
      user
        ? supabase.from('submissions').select('id').eq('edition_id', id).eq('user_id', user.id).neq('kind', 'preselection_winner').limit(1)
        : Promise.resolve({ data: [] as Array<{ id: number }> }),
    ]);
    if (!editionData) {
      setNotFound(true);
      return;
    }
    setEdition(editionData);
    setHeatList(heatsData ?? []);
    setPreselectionCount(preselections ?? 0);
    setHasSubmission(Boolean(mine?.length));
    if (editionData.host_user_id) {
      const { data: hostProfile } = await supabase.from('profiles').select('display_name,country_id').eq('id', editionData.host_user_id).maybeSingle();
      const { data: hostCountry } = hostProfile?.country_id
        ? await supabase.from('countries').select('*').eq('id', hostProfile.country_id).maybeSingle()
        : { data: null };
      setHost({ userId: editionData.host_user_id, name: hostProfile?.display_name ?? null, country: hostCountry ?? null });
    } else {
      setHost(null);
    }
  }, [id, user]);

  useLoad(reload);

  if (notFound) return <Notice tone="warning">Nie znaleziono edycji. <Link to="/editions" className="underline">Wróć do listy</Link></Notice>;
  if (!edition) return <Loading label="Wczytywanie edycji..." />;

  const status = edition.status;
  const regularHeats = heatList.filter((heat) => !heat.is_final);
  const finalHeat = heatList.find((heat) => heat.is_final) ?? null;
  const canManage = can.manageEditions(profile?.role);
  const live = liveTab(status);

  // Zakładki w stałej, chronologicznej kolejności — każda pojawia się, gdy ma sens.
  const tabs: TabItem<EditionTab>[] = [{ id: 'start', label: 'Start' }];
  if (status === 'submissions_open') tabs.push({ id: 'submit', label: 'Zgłoś się' });
  else if (status === 'submissions_review' && hasSubmission) tabs.push({ id: 'submit', label: 'Moje zgłoszenie' });
  if (preselectionCount > 0) tabs.push({ id: 'preselections', label: 'Preselekcje' });
  if (isAtLeast(status, 'submissions_review')) tabs.push({ id: 'ranking', label: 'Mój ranking' });
  if (isAtLeast(status, 'heats_draw') && regularHeats.length) tabs.push({ id: 'heats', label: 'Heaty' });
  if (isAtLeast(status, 'final_draw') && finalHeat) tabs.push({ id: 'final', label: finalHeat.name || 'Finał' });
  if (edition.bookmaker_open || edition.bookmaker_published) tabs.push({ id: 'bookmaker', label: 'Bukmacherka' });
  for (const tab of tabs) {
    // Preselekcje z trwającym głosowaniem też są „teraz”.
    tab.live = tab.id === live || (tab.id === 'preselections' && status === 'submissions_open');
  }

  // Zakończona edycja otwiera się na wynikach finału; w trakcie — na zakładce Start.
  const defaultTab: EditionTab = status === 'results_published' && tabs.some((tab) => tab.id === 'final') ? 'final' : 'start';
  const legacy = mapLegacyTab(params.get('tab') ?? defaultTab, params.get('sub'), heatList);
  const managing = legacy.tab === 'manage' && canManage;
  const activeTab: EditionTab = managing ? 'manage' : tabs.find((tab) => tab.id === legacy.tab)?.id ?? 'start';
  const subId = legacy.sub && /^\d+$/.test(legacy.sub) ? Number(legacy.sub) : null;

  const selectTab = (tabId: EditionTab, sub?: number | null) => {
    const next: Record<string, string> = {};
    if (tabId !== defaultTab) next.tab = tabId;
    if (sub != null) next.sub = String(sub);
    setParams(next, { replace: tabId === activeTab });
    if (tabId !== activeTab) window.scrollTo({ top: 0 });
  };

  const activeHeat = activeTab === 'heats'
    ? regularHeats.find((heat) => heat.id === subId) ?? regularHeats.find((heat) => heat.voting_open) ?? regularHeats[0]
    : undefined;

  const stepIndex = stageStepIndex(status);
  const deadline = stageDeadline(edition, now);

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
          {canManage && (
            <div className="flex flex-wrap items-center gap-2">
              {managing
                ? <button type="button" onClick={() => selectTab('start')} className={buttonClass.ghost}><X className="h-4 w-4" /> Zamknij zarządzanie</button>
                : <button type="button" onClick={() => selectTab('manage')} className={buttonClass.accent}><Settings2 className="h-4 w-4" /> Zarządzaj edycją</button>}
            </div>
          )}
        </div>

        {/* Pasek etapów + najbliższy termin */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4">
          <ol className="flex flex-wrap items-center gap-1 text-xs" aria-label="Etapy edycji">
            {STAGE_STEPS.map((step, index) => {
              const done = index < stepIndex || status === 'results_published';
              const current = index === stepIndex && status !== 'results_published';
              return (
                <li key={step.label} className="flex items-center gap-1" aria-current={current ? 'step' : undefined}>
                  {index > 0 && <span className={`h-px w-4 sm:w-6 ${index <= stepIndex ? 'bg-cyan-400/50' : 'bg-white/10'}`} />}
                  <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-bold ${current
                    ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-100'
                    : done ? 'border-cyan-400/25 text-cyan-200' : 'border-white/10 text-slate-500'}`}>
                    {done && <Check className="h-3 w-3" />}{step.label}
                  </span>
                </li>
              );
            })}
          </ol>
          <div className="text-right text-xs">
            <div className="font-bold text-white">{STATUS_LABELS[status]}</div>
            {deadline && (
              <div className="inline-flex items-center gap-1 text-cyan-200" title={formatDateTime(deadline.at)}>
                <Clock3 className="h-3.5 w-3.5" /> {deadline.label}: {relativeTime(deadline.at, now)} ({formatDateTime(deadline.at)})
              </div>
            )}
          </div>
        </div>

        {isBannedFor(profile, edition.edition_number) && (
          <Notice tone="danger" className="mt-4">
            Ban obejmuje tę edycję ({banScopeLabel(profile, editionName)}). {profile?.ban_reason ?? ''}
          </Notice>
        )}
      </section>

      {!managing && <Tabs tabs={tabs} active={activeTab} onChange={(tabId) => selectTab(tabId)} />}

      {activeTab === 'start' && <EditionStart edition={edition} heats={heatList} onNavigate={selectTab} />}
      {activeTab === 'submit' && <EditionSubmission edition={edition} />}
      {activeTab === 'preselections' && (
        <Preselections edition={edition} activeId={subId} onSelect={(submissionId) => selectTab('preselections', submissionId)} />
      )}
      {activeTab === 'ranking' && (
        <div className="space-y-4">
          <Card>
            <p className="text-sm text-slate-300">
              Ranking całej edycji jest prywatny. Możesz go potem przepisać do rankingu każdego heatu i finału
              przyciskiem „Przepisz z rankingu edycji”.
            </p>
          </Card>
          <RankingWorkspace key="edition" edition={edition} scope="edition" />
        </div>
      )}
      {activeTab === 'heats' && activeHeat && (
        <div className="space-y-4">
          {regularHeats.length > 1 && (
            <Tabs
              tabs={regularHeats.map((heat) => ({ id: heat.id, label: heat.name, live: heat.voting_open }))}
              active={activeHeat.id}
              onChange={(heatId) => selectTab('heats', heatId)} />
          )}
          <HeatStage key={activeHeat.id} edition={edition} heat={activeHeat} />
        </div>
      )}
      {activeTab === 'final' && finalHeat && <HeatStage key={finalHeat.id} edition={edition} heat={finalHeat} />}
      {activeTab === 'bookmaker' && <Bookmaker edition={edition} />}
      {activeTab === 'manage' && <EditionAdminPanel edition={edition} heats={heatList} onChanged={reload} />}
    </div>
  );
}
