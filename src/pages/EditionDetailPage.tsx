import { useCallback, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Award, Clock3, Crown, Layers, ListOrdered, Send, Settings2, TrendingUp, Trophy, Vote, type LucideIcon } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLoad } from '../hooks/useLoad';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';
import { useNow } from '../hooks/useNow';
import { can } from '../lib/permissions';
import { banScopeLabel, isBannedFor } from '../lib/data';
import { editionName, formatDateTime, isAtLeast, STATUS_LABELS } from '../lib/format';
import { editionPath, liveTab, relativeTime, stageDeadline, type EditionTab } from '../lib/editionStage';
import { Card, Loading, Notice, Tabs, type TabItem } from '../components/ui';
import { ParticipantLink } from '../components/links';
import { EditionStart } from '../components/EditionStart';
import { EditionSubmission } from '../components/EditionSubmission';
import { Preselections } from '../components/Preselections';
import { RankingWorkspace } from '../components/RankingWorkspace';
import { HeatStage } from '../components/HeatStage';
import { EditionNav, EditionPageHeader } from '../components/EditionNav';
import { Bookmaker } from '../components/Bookmaker';
import { EditionAdminPanel } from '../components/EditionAdminPanel';
import type { countries, editions, heats } from '../types/database';

/** Nagłówki podstron (Start ma własny, z hostem i aktualnym etapem). */
const PAGE_HEADERS: Record<Exclude<EditionTab, 'start'>, { icon: LucideIcon; title: string; subtitle: string }> = {
  submit: { icon: Send, title: 'Moje zgłoszenie', subtitle: 'Zgłoś piosenkę wybraną wewnętrznie albo preselekcje swojego kraju.' },
  ranking: { icon: ListOrdered, title: 'Mój ranking', subtitle: 'Prywatny ranking całej edycji. Przepiszesz go do heatów i finału przyciskiem „Przepisz z rankingu edycji”.' },
  preselections: { icon: Vote, title: 'Preselekcje', subtitle: 'Krajowe preselekcje: kandydaci, głosowanie i wyniki.' },
  heats: { icon: Layers, title: 'Heaty', subtitle: 'Wyniki, Twój głos i Twój ranking w każdym heacie.' },
  final: { icon: Trophy, title: 'Finał', subtitle: 'Wyniki, Twój głos i Twój ranking w finale.' },
  bookmaker: { icon: TrendingUp, title: 'Bukmacherka', subtitle: 'Szanse krajów według uczestników.' },
  awards: { icon: Award, title: 'Nagrody specjalne', subtitle: 'Wyróżnienia przyznane w tej edycji.' },
  manage: { icon: Settings2, title: 'Zarządzaj edycją', subtitle: 'Ustawienia, zgłoszenia, heaty, bukmacherka i publikacja wyników.' },
};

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
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const now = useNow(30000);
  const [edition, setEdition] = useState<editions | null>(null);
  const [heatList, setHeatList] = useState<heats[]>([]);
  const [host, setHost] = useState<Host>(null);
  /** Czy użytkownik ma zgłoszenie w tej edycji (zakładka „Moje zgłoszenie” po zamknięciu zgłoszeń). */
  const [hasSubmission, setHasSubmission] = useState(false);
  /** Czy heaty są już rozlosowane (zakładka „Heaty” przed startem głosowania). */
  const [heatsDrawn, setHeatsDrawn] = useState(false);
  const [preselectionCount, setPreselectionCount] = useState(0);
  const [settingsSaved, setSettingsSaved] = useState(false);
  const [notFound, setNotFound] = useState(false);

  const reload = useCallback(async () => {
    if (id == null) {
      setNotFound(true);
      return;
    }
    const [{ data: editionData }, { data: heatsData }, { count: preselections }, { data: mine }, { count: drawn }] = await Promise.all([
      supabase.from('editions').select('*').eq('id', id).maybeSingle(),
      supabase.from('heats').select('*').eq('edition_id', id).order('heat_number'),
      supabase.from('submissions').select('id', { count: 'exact', head: true }).eq('edition_id', id).eq('kind', 'preselection').eq('status', 'accepted'),
      user
        ? supabase.from('submissions').select('id').eq('edition_id', id).eq('user_id', user.id).neq('kind', 'preselection_winner').limit(1)
        : Promise.resolve({ data: [] as Array<{ id: number }> }),
      supabase.from('entries').select('id', { count: 'exact', head: true }).eq('edition_id', id).not('heat_id', 'is', null),
    ]);
    if (!editionData) {
      setNotFound(true);
      return;
    }
    setEdition(editionData);
    setHeatList(heatsData ?? []);
    setPreselectionCount(preselections ?? 0);
    setHasSubmission(Boolean(mine?.length));
    setHeatsDrawn(Boolean(drawn));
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

  // Podstrony w stałej kolejności: Start i Zarządzaj są zawsze, pozostałe od konkretnych etapów.
  const tabs: TabItem<EditionTab>[] = [{ id: 'start', label: 'Start' }];
  if (status === 'submissions_open') tabs.push({ id: 'submit', label: 'Zgłoś się' });
  else if (status === 'submissions_review' && hasSubmission) tabs.push({ id: 'submit', label: 'Moje zgłoszenie' });
  if (isAtLeast(status, 'submissions_review')) tabs.push({ id: 'ranking', label: 'Mój ranking' });
  if (preselectionCount > 0) tabs.push({ id: 'preselections', label: 'Preselekcje' });
  if ((isAtLeast(status, 'heats_voting') || (heatsDrawn && isAtLeast(status, 'submissions_review'))) && regularHeats.length) tabs.push({ id: 'heats', label: 'Heaty' });
  // Finał przed startem głosowania dopiero po ogłoszeniu wyników wszystkich heatów — wcześniej zdradzałby awanse.
  const heatsRevealed = regularHeats.length > 0 && regularHeats.every((heat) => heat.results_published);
  if ((isAtLeast(status, 'final_voting') || (heatsRevealed && isAtLeast(status, 'heats_show'))) && finalHeat) tabs.push({ id: 'final', label: finalHeat.name || 'Finał' });
  if (edition.bookmaker_open || edition.bookmaker_published) tabs.push({ id: 'bookmaker', label: 'Bukmacherka' });
  if (status === 'results_published') tabs.push({ id: 'awards', label: 'Nagrody specjalne' });
  if (canManage) tabs.push({ id: 'manage', label: 'Zarządzaj edycją', accent: true });
  for (const tab of tabs) {
    // Preselekcje z trwającym głosowaniem też są „teraz”.
    tab.live = tab.id === live || (tab.id === 'preselections' && status === 'submissions_open');
  }

  // Edycja zawsze otwiera się na swojej stronie głównej (Start).
  const legacy = mapLegacyTab(params.get('tab') ?? 'start', params.get('sub'), heatList);
  const activeTab: EditionTab = tabs.find((tab) => tab.id === legacy.tab)?.id ?? 'start';
  const subId = legacy.sub && /^\d+$/.test(legacy.sub) ? Number(legacy.sub) : null;

  const selectTab = (tabId: EditionTab, sub?: number | null) => {
    navigate(editionPath(edition.id, tabId, sub), { replace: tabId === activeTab });
    setSettingsSaved(false);
    if (tabId !== activeTab) window.scrollTo({ top: 0 });
  };

  // Zapis ustawień zamyka zarządzanie i wraca do zakładki Start.
  const closeAfterSave = async () => {
    await reload();
    selectTab('start');
    setSettingsSaved(true);
  };

  const activeHeat = activeTab === 'heats'
    ? regularHeats.find((heat) => heat.id === subId) ?? regularHeats.find((heat) => heat.voting_open) ?? regularHeats[0]
    : undefined;

  const deadline = stageDeadline(edition, now);

  return (
    <div className="space-y-5">
      <EditionNav name={editionName(edition.edition_number)} tabs={tabs} active={activeTab} hrefFor={(tab) => editionPath(edition.id, tab)}
        onNavigate={() => { setSettingsSaved(false); window.scrollTo({ top: 0 }); }} />

      {activeTab === 'start' && (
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
          </div>

          {/* Aktualny etap + najbliższy termin */}
          <div className="mt-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-white/10 pt-4 text-xs">
            <div className="font-bold text-white">{STATUS_LABELS[status]}</div>
            {deadline && (
              <div className="inline-flex items-center gap-1 text-cyan-200">
                <Clock3 className="h-3.5 w-3.5" /> {deadline.label}: {relativeTime(deadline.at, now)} ({formatDateTime(deadline.at)})
              </div>
            )}
          </div>
        </section>
      )}
      {activeTab !== 'start' && activeTab !== 'heats' && <EditionPageHeader {...PAGE_HEADERS[activeTab]} />}
      {activeTab === 'heats' && (
        <EditionPageHeader {...PAGE_HEADERS.heats}>
          {regularHeats.length > 1 && activeHeat && (
            <Tabs
              tabs={regularHeats.map((heat) => ({ id: heat.id, label: heat.name, live: heat.voting_open }))}
              active={activeHeat.id}
              onChange={(heatId) => selectTab('heats', heatId)} />
          )}
        </EditionPageHeader>
      )}

      {isBannedFor(profile, edition.edition_number) && (
        <Notice tone="danger">
          Ban obejmuje tę edycję ({banScopeLabel(profile, editionName)}). {profile?.ban_reason ?? ''}
        </Notice>
      )}
      {settingsSaved && activeTab === 'start' && <Notice tone="success">Ustawienia edycji zapisane.</Notice>}

      {activeTab === 'start' && <EditionStart edition={edition} />}
      {activeTab === 'submit' && <EditionSubmission edition={edition} />}
      {activeTab === 'preselections' && (
        <Preselections edition={edition} activeId={subId} onSelect={(submissionId) => selectTab('preselections', submissionId)} />
      )}
      {activeTab === 'ranking' && <RankingWorkspace key="edition" edition={edition} scope="edition" />}
      {activeTab === 'heats' && activeHeat && <HeatStage key={activeHeat.id} edition={edition} heat={activeHeat} />}
      {activeTab === 'final' && finalHeat && <HeatStage key={finalHeat.id} edition={edition} heat={finalHeat} />}
      {activeTab === 'bookmaker' && <Bookmaker edition={edition} />}
      {activeTab === 'awards' && <Card><p className="text-sm text-slate-400">W tej edycji nie ma jeszcze nagród specjalnych.</p></Card>}
      {activeTab === 'manage' && <EditionAdminPanel edition={edition} heats={heatList} onChanged={reload} onSettingsSaved={closeAfterSave} />}
    </div>
  );
}
