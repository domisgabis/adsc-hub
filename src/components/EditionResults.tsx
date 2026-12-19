import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Film, ImageDown, Trophy } from 'lucide-react';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';
import { can } from '../lib/permissions';
import { entryArtistRefs } from '../lib/data';
import { editionName, errorMessage, isAtLeast, randomInt } from '../lib/format';
import { compareByPointCounts, computeHeatStandings, loadEditionResultsData, type HeatStandings, type MatrixColumn, type StandingRow } from '../lib/results';
import { renderFinalVideo } from '../lib/finalVideo';
import { buttonClass } from '../lib/styles';
import { downloadBlob, fileSlug, renderMatrixPng, type MatrixBadge } from '../lib/pngExport';
import { Card, Flag, FeedbackNotice, Loading, Notice, SectionHeading, Tabs, type Feedback } from './ui';
import { ParticipantLink, SongCredit } from './links';
import type { editions, heats } from '../types/database';

type ResultsData = Awaited<ReturnType<typeof loadEditionResultsData>>;

export function EditionResults({ edition, heats, activeHeatId, onSelectHeat }: {
  edition: editions;
  heats: heats[];
  activeHeatId?: number | null;
  onSelectHeat?: (heatId: number) => void;
}) {
  const { profile } = useAuthAndProfile();
  const isAdmin = can.seeLiveVotes(profile?.role);
  const isPublished = (heat: heats) => heat.results_published || edition.status === 'results_published';
  const visibleHeats = useMemo(
    // Finał na początku, potem heaty w kolejności.
    () => heats
      .filter((heat) => isAdmin || heat.results_published || edition.status === 'results_published')
      .sort((a, b) => Number(b.is_final) - Number(a.is_final) || a.heat_number - b.heat_number),
    [edition.status, heats, isAdmin],
  );
  const [localId, setLocalId] = useState<number | null>(null);
  const activeId = activeHeatId ?? localId;
  const setActiveId = onSelectHeat ?? setLocalId;
  const [data, setData] = useState<ResultsData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visibleHeats.length) return;
    let active = true;
    // Głosy pobieramy tylko dla heatów, które użytkownik ma prawo zobaczyć.
    loadEditionResultsData(edition.id, visibleHeats.map((heat) => heat.id))
      .then((result) => { if (active) setData(result); })
      .catch((loadError) => { if (active) setError(errorMessage(loadError)); });
    return () => { active = false; };
  }, [edition.id, visibleHeats]);

  if (!visibleHeats.length) {
    return <Card><p className="text-sm text-slate-400">Wyniki nie zostały jeszcze opublikowane.</p></Card>;
  }
  if (error) return <Notice tone="danger">Nie udało się wczytać wyników: {error}</Notice>;
  if (!data) return <Loading label="Wczytywanie wyników..." />;

  const heat = visibleHeats.find((item) => item.id === activeId) ?? visibleHeats[0];
  const standings = computeHeatStandings({ heat, edition, ...data });

  return (
    <div className="space-y-4">
      {visibleHeats.length > 1 && (
        <Tabs tabs={visibleHeats.map((item) => ({ id: item.id, label: item.name + (isPublished(item) ? '' : ' 🔒') }))} active={heat.id} onChange={setActiveId} />
      )}
      {!isPublished(heat) && (
        <Notice tone="warning">Wyniki niepubliczne — widoczne wyłącznie dla administratora{heat.voting_open ? ' (głosowanie wciąż trwa)' : ''}.</Notice>
      )}
      <ResultsMatrix edition={edition} standings={standings} />
      {heat.is_final && isAdmin && !heat.voting_open && isAtLeast(edition.status, 'final_voting') && (
        <FinalVideoPanel edition={edition} standings={standings} />
      )}
    </div>
  );
}

type ResultsView = 'full' | 'jury' | 'rotw' | 'tele' | 'qnq';

const VIEW_LABELS: Record<ResultsView, string> = { full: 'Pełne wyniki', jury: 'Jury', rotw: 'ROTW', tele: 'Televote', qnq: 'Q/NQ' };

/**
 * `hidden` — finalista w widoku Q/NQ: bez miejsca i punktów.
 * `gapToQ` — najlepszy wpis bez awansu: strata punktowa do ostatniego kwalifikanta.
 */
type ViewRow = StandingRow & { score: number; viewRank: number; hidden?: boolean; gapToQ?: number };

/** Znacznik straty najlepszego wpisu bez awansu do ostatniego kwalifikanta. */
function gapLabel(gap: number): string {
  return gap > 0 ? `−${gap} pkt do Q` : 'remis z Q';
}

/** Tasowanie z ziarnem — ta sama kolejność przy każdym renderze danego wejścia na stronę. */
function seededShuffle<T>(items: readonly T[], seed: number): T[] {
  let state = (seed * 2654435761) >>> 0 || 1;
  const random = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    [result[index], result[swap]] = [result[swap], result[index]];
  }
  return result;
}

/**
 * Widok Q/NQ: finaliści w losowej kolejności bez punktów, pod nimi kraje bez
 * awansu z punktami jak w pełnej macierzy. Kolumny jury zanonimizowane
 * (J1, J2… w losowej kolejności), kolumna ROTW zostaje oznaczona.
 */
function qnqView(standings: HeatStandings, seed: number): { columns: MatrixColumn[]; rows: ViewRow[] } {
  const jury = standings.columns.filter((column) => column.bucket !== 'rotw' && column.bucket !== 'tele');
  const columns: MatrixColumn[] = [
    ...seededShuffle(jury, seed).map((column, index) => ({ ...column, label: `J${index + 1}`, country: null })),
    ...standings.columns.filter((column) => column.bucket === 'rotw'),
  ];
  const full = standings.rows.map((row) => ({ ...row, score: row.total, viewRank: row.rank }));
  const qualified = seededShuffle(full.filter((row) => row.qualified), seed + 1).map((row) => ({ ...row, hidden: true }));
  const lastQualifier = Math.min(...qualified.filter((row) => !row.excluded).map((row) => row.total));
  let bestMarked = false;
  const rest = full.filter((row) => !row.qualified).map((row) => {
    if (bestMarked || row.excluded || !Number.isFinite(lastQualifier)) return row;
    bestMarked = true;
    return { ...row, gapToQ: lastQualifier - row.total };
  });
  return { columns, rows: [...qualified, ...rest] };
}

/** Wiersze w wybranym widoku: punkty tylko z danej części głosowania i ranking według nich. */
function rowsForView(standings: HeatStandings, view: ResultsView, columns: MatrixColumn[]): ViewRow[] {
  if (view === 'full') return standings.rows.map((row) => ({ ...row, score: row.total, viewRank: row.rank }));
  const scored = standings.rows.map((row) => {
    const counts = new Map<number, number>();
    for (const column of columns) {
      const value = row.cells.get(column.key) ?? 0;
      if (value > 0 && !row.zeroedCells.has(column.key)) counts.set(value, (counts.get(value) ?? 0) + 1);
    }
    const score = row.excluded ? 0 : view === 'jury' ? row.jury : view === 'tele' ? row.tele : row.rotwRaw;
    return { row, score, counts };
  });
  scored.sort((a, b) => Number(a.row.excluded) - Number(b.row.excluded)
    || b.score - a.score
    || compareByPointCounts(a.counts, b.counts)
    || a.row.rank - b.row.rank);
  return scored.map(({ row, score }, index) => ({ ...row, score, viewRank: index + 1 }));
}

function ResultsMatrix({ edition, standings }: { edition: editions; standings: HeatStandings }) {
  const { heat } = standings;
  const views: ResultsView[] = heat.is_final ? ['full', 'jury', 'tele'] : ['full', 'jury', 'rotw', 'qnq'];
  const [view, setView] = useState<ResultsView>('full');
  /** Losowa kolejność finalistów w Q/NQ — nowa przy każdym wejściu na stronę. */
  const [qnqSeed] = useState(() => randomInt(2 ** 31));
  const unavailable = (item: ResultsView) => (item === 'rotw' && !standings.rotwColumns.length) || (item === 'tele' && !standings.teleColumns.length);
  const activeView = views.includes(view) && !unavailable(view) ? view : 'full';

  const juryOnly = standings.columns.filter((column) => column.bucket !== 'tele' && column.bucket !== 'rotw');
  const qnq = activeView === 'qnq' ? qnqView(standings, qnqSeed) : null;
  const columns: MatrixColumn[] = qnq ? qnq.columns
    : activeView === 'full' ? standings.columns.filter((column) => column.bucket !== 'tele')
      : activeView === 'jury' ? juryOnly
        : activeView === 'rotw' ? standings.rotwColumns
          : standings.teleColumns;
  const rows = qnq ? qnq.rows : rowsForView(standings, activeView === 'qnq' ? 'full' : activeView, columns);
  const showSplit = heat.is_final && activeView === 'full';
  const rotwConverted = activeView === 'rotw';
  const votes = activeView === 'full' || activeView === 'qnq' ? standings.votesCount : columns.length;

  const footnote = {
    full: heat.is_final ? 'SUMA = JURY + TELE.' : 'SUMA = jury + ROTW (macierz głosów spoza heatu przeliczona na jeden dodatkowy głos jury).',
    jury: 'Tylko głosy jury' + (heat.is_final ? ' — bez televote.' : ' — bez ROTW.'),
    rotw: 'Głosy krajów spoza heatu. SUMA to surowa suma punktów, kolumna ROTW — punkty przyznane po przeliczeniu na jeden głos jury.',
    tele: 'Tylko głosy televote — bez jury.',
    qnq: 'Finaliści (Q) w losowej kolejności, bez punktów; poniżej kraje bez awansu z miejscem i punktami. Głosy jury są zanonimizowane (J1, J2…), kolumna ROTW to przeliczone głosy spoza heatu.',
  }[activeView];
  const fullFootnote = `${footnote} Remisy rozstrzyga liczba 12-tek, potem 10-tek itd. Punkty wpisu z DSQ są zerowane.`;

  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [tip, setTip] = useState<CellTip | null>(null);

  // Okienko jest pozycjonowane względem ekranu — przy przewijaniu je chowamy.
  useEffect(() => {
    if (!tip) return;
    const hide = () => setTip(null);
    window.addEventListener('scroll', hide, true);
    return () => window.removeEventListener('scroll', hide, true);
  }, [tip]);
  async function exportPng() {
    setExporting(true);
    setExportError(null);
    try {
      const trailing = [
        ...(showSplit ? [{ label: 'JURY' }, { label: 'TELE' }] : []),
        { label: 'SUMA', strong: true },
        ...(rotwConverted ? [{ label: 'ROTW', accent: true }] : []),
      ];
      const blob = await renderMatrixPng({
        title: `${editionName(edition.edition_number)} — ${heat.name}`,
        subtitle: `${activeView === 'full' ? 'Macierz punktów' : VIEW_LABELS[activeView]} · głosów: ${votes}${heat.is_final ? '' : ` · awansuje: ${standings.qualifiersCount}`}`,
        columns: columns.map((column) => ({ label: column.label, country: column.country, accent: column.bucket === 'rotw' })),
        trailing,
        rows: rows.map((row) => {
          const badges: MatrixBadge[] = [];
          if (row.qualified) badges.push('Q');
          if (row.entry.is_host_entry) badges.push('HOST');
          if (row.isDsq) badges.push('DSQ');
          if (row.isDnf) badges.push('DNF');
          const artists = entryArtistRefs(row.entry).map((artist) => artist.name).join(', ');
          return {
            rank: row.hidden ? null : row.viewRank,
            country: row.entry.country ?? null,
            name: row.entry.country?.name ?? '?',
            nick: row.entry.displayName || null,
            song: [row.entry.song?.title, artists].filter(Boolean).join(' — '),
            badges,
            tone: row.isDsq ? 'dsq' : row.isDnf ? 'dnf' : row.qualified ? 'qualified' : null,
            cells: columns.map((column) => {
              if (row.hidden) return { value: null, zeroed: false };
              const value = row.cells.get(column.key) ?? null;
              return { value, zeroed: row.zeroedCells.has(column.key) || (row.excluded && value != null) };
            }),
            trailing: [
              ...(showSplit ? [String(row.excluded ? 0 : row.jury), String(row.excluded ? 0 : row.tele)] : []),
              row.hidden ? '' : String(row.score),
              ...(rotwConverted ? [row.rotw ? String(row.rotw) : ''] : []),
            ],
            sumNote: row.gapToQ != null ? gapLabel(row.gapToQ) : undefined,
          };
        }),
        footnote: fullFootnote,
      });
      downloadBlob(blob, `${fileSlug(editionName(edition.edition_number), heat.name, activeView === 'full' ? 'macierz' : VIEW_LABELS[activeView])}.png`);
    } catch (error) {
      setExportError(errorMessage(error));
    } finally {
      setExporting(false);
    }
  }

  return (
    <Card className="overflow-x-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SectionHeading icon={Trophy} title={`Szczegółowe wyniki — ${heat.name}`}
          subtitle={<>{activeView === 'full' ? 'Macierz punktów' : VIEW_LABELS[activeView]} • głosów: {votes}{!heat.is_final && ` • awansuje: ${standings.qualifiersCount}`}</>} />
        <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-xl border border-white/10 bg-white/5 p-0.5" role="radiogroup" aria-label="Widok wyników">
          {views.map((item) => (
            <button key={item} type="button" role="radio" aria-checked={activeView === item} onClick={() => setView(item)}
              disabled={unavailable(item)} title={unavailable(item) ? 'Brak takich głosów w tym etapie' : undefined}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-35 ${activeView === item ? 'bg-cyan-500/20 text-white' : 'text-slate-400 hover:text-white'}`}>
              {VIEW_LABELS[item]}
            </button>
          ))}
        </div>
          <button type="button" onClick={() => void exportPng()} disabled={exporting || !rows.length} className={buttonClass.ghost} title="Pobierz widoczną macierz jako obraz PNG">
            <ImageDown className="h-3.5 w-3.5" /> {exporting ? 'Generowanie...' : 'PNG'}
          </button>
        </div>
      </div>
      {exportError && <Notice tone="danger" className="mt-3">Nie udało się wyeksportować PNG: {exportError}</Notice>}
      <table className="mt-3 w-full min-w-[720px] border-separate border-spacing-0 text-left text-xs">
        <thead className="text-slate-400">
          <tr>
            {/* w-[1%] — kolumna dopasowana do treści; nadmiar miejsca trafia do kolumn głosów. */}
            <th className="sticky left-0 z-10 w-[1%] bg-[#0f1530] px-2 py-2">#</th>
            <th className="sticky left-8 z-10 w-[1%] bg-[#0f1530] px-2 py-2">Kraj / utwór</th>
            {columns.map((column) => (
              <th key={column.key} className="min-w-7 px-0.5 py-2 text-center" title={column.country?.name ?? column.label}>
                <div className="flex flex-col items-center gap-1">
                  {column.country ? <Flag country={column.country} className="h-3.5 w-5" /> : null}
                  <span className={column.bucket === 'rotw' ? 'font-bold text-violet-300' : ''}>{column.label}</span>
                </div>
              </th>
            ))}
            {showSplit && (
              <>
                <th className="w-[1%] px-1.5 py-2 text-right">JURY</th>
                <th className="w-[1%] px-1.5 py-2 text-right">TELE</th>
              </>
            )}
            <th className="w-[1%] px-1.5 py-2 text-right">SUMA</th>
            {rotwConverted && <th className="w-[1%] px-2 py-2 text-right text-violet-300">ROTW</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <Fragment key={row.entry.id}>
            {qnq && !row.hidden && (index === 0 || rows[index - 1].hidden) && (
              <tr>
                <td colSpan={columns.length + 3 + (rotwConverted ? 1 : 0)} className="border-t border-cyan-400/30 px-2 pb-1 pt-3 text-[10px] font-bold uppercase tracking-widest text-slate-400">Bez awansu</td>
              </tr>
            )}
            {qnq && row.hidden && index === 0 && (
              <tr>
                <td colSpan={columns.length + 3 + (rotwConverted ? 1 : 0)} className="px-2 pb-1 pt-2 text-[10px] font-bold uppercase tracking-widest text-emerald-300">Awans do finału — kolejność losowa</td>
              </tr>
            )}
            <tr className={`${row.isDsq ? 'bg-rose-500/10' : row.isDnf ? 'bg-slate-500/10' : row.qualified ? 'bg-emerald-500/[0.06]' : ''}`}>
              <td className="sticky left-0 border-t border-white/5 bg-[#0f1530] px-2 py-2 font-bold text-slate-300">{row.hidden ? '—' : row.viewRank}</td>
              <td className="sticky left-8 border-t border-white/5 bg-[#0f1530] px-2 py-2">
                <div className="flex w-[190px] items-center gap-2">
                  <Flag country={row.entry.country} className="h-4 w-6" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-semibold text-white">
                      <ParticipantLink userId={row.entry.user_id} countryId={row.entry.country_id} className="min-w-0 truncate">
                        {row.entry.country?.name ?? '?'}{row.entry.displayName && <span className="font-normal text-slate-400"> ({row.entry.displayName})</span>}
                      </ParticipantLink>
                      {row.qualified && <span className="rounded bg-emerald-500/20 px-1.5 text-[10px] font-black text-emerald-200">Q</span>}
                      {row.entry.is_host_entry && <span className="rounded bg-amber-500/20 px-1.5 text-[10px] font-bold text-amber-200">HOST</span>}
                      {row.isDsq && <span className="rounded bg-rose-500/25 px-1.5 text-[10px] font-black text-rose-200" title={row.entry.dsq_reason ?? undefined}>DSQ</span>}
                      {row.isDnf && <span className="rounded bg-slate-500/30 px-1.5 text-[10px] font-black text-slate-200" title={row.entry.dsq_reason ?? undefined}>DNF</span>}
                    </div>
                    <SongCredit songId={row.entry.song?.id} title={row.entry.song?.title} artists={entryArtistRefs(row.entry)} className="block truncate text-[11px] text-slate-400" flags={false} />
                  </div>
                </div>
              </td>
              {columns.map((column) => {
                const value = row.hidden ? undefined : row.cells.get(column.key);
                const zeroed = row.zeroedCells.has(column.key) || (row.excluded && value != null);
                const active = tip?.rowId === row.entry.id && tip.column.key === column.key;
                return (
                  <td key={column.key}
                    onMouseEnter={value == null ? undefined : (event) => {
                      const rect = event.currentTarget.getBoundingClientRect();
                      setTip({ x: rect.left + rect.width / 2, y: rect.top, rowId: row.entry.id, row, column, value, zeroed });
                    }}
                    onMouseLeave={value == null ? undefined : () => setTip(null)}
                    className={`border-t border-white/5 px-0.5 py-2 text-center tabular-nums ${value != null ? 'cursor-default' : ''} ${active ? 'bg-cyan-500/20' : ''} ${zeroed ? 'text-rose-300 line-through' : value === 12 ? 'font-black text-amber-200' : 'text-slate-200'}`}>
                    {value ?? ''}
                  </td>
                );
              })}
              {showSplit && (
                <>
                  <td className="border-t border-white/5 px-1.5 py-2 text-right tabular-nums text-slate-200">{row.excluded ? 0 : row.jury}</td>
                  <td className="border-t border-white/5 px-1.5 py-2 text-right tabular-nums text-slate-200">{row.excluded ? 0 : row.tele}</td>
                </>
              )}
              <td className="border-t border-white/5 px-1.5 py-2 text-right text-sm font-black tabular-nums text-white">
                {row.gapToQ != null && (
                  <span className="mb-0.5 block whitespace-nowrap text-right" title="Strata punktowa do ostatniego kraju z awansem">
                    <span className="rounded bg-amber-500/15 px-1.5 text-[10px] font-bold text-amber-200">{gapLabel(row.gapToQ)}</span>
                  </span>
                )}
                {row.hidden ? '' : row.score}
              </td>
              {rotwConverted && <td className="border-t border-white/5 px-2 py-2 text-right font-bold tabular-nums text-violet-200">{row.rotw || ''}</td>}
            </tr>
            </Fragment>
          ))}
        </tbody>
      </table>
      {!rows.length && <p className="mt-3 text-sm text-slate-400">Brak wpisów w tym heacie.</p>}
      {rows.length > 0 && !columns.length && activeView !== 'full' && <p className="mt-3 text-sm text-slate-400">Brak głosów w tej kategorii.</p>}
      <p className="mt-3 text-[11px] text-slate-500">
        {fullFootnote}
      </p>
      {tip && <CellTooltip tip={tip} />}
    </Card>
  );
}

type CellTip = { x: number; y: number; rowId: number; row: ViewRow; column: MatrixColumn; value: number; zeroed: boolean };

/** Okienko nad komórką macierzy: kto → komu: ile punktów. */
function CellTooltip({ tip }: { tip: CellTip }) {
  const { row, column, value, zeroed } = tip;
  const giver = column.bucket === 'rotw' ? 'ROTW (głosy spoza heatu)'
    : column.bucket === 'tele' && !column.country ? 'Televote'
      : column.country?.name ?? column.label;
  const reason = row.isDsq ? 'DSQ' : row.isDnf ? 'DNF' : null;
  // Portal do <body>: .adsc-card ma backdrop-filter, który psuje position: fixed wewnątrz karty.
  return createPortal(
    <div role="tooltip" className="pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-full pb-2" style={{ left: tip.x, top: tip.y }}>
      <div className="whitespace-nowrap rounded-xl border border-white/15 bg-[#0b1026] px-3 py-2 text-xs text-slate-200 shadow-xl shadow-black/40">
        <div className="flex items-center gap-2">
          {column.country && <Flag country={column.country} className="h-4 w-6" />}
          <span className={column.bucket === 'rotw' ? 'font-bold text-violet-300' : 'font-semibold'}>{giver}</span>
          <span className="text-slate-500">→</span>
          <Flag country={row.entry.country} className="h-4 w-6" />
          <span className="font-semibold">{row.entry.country?.name ?? '?'}</span>
          <span className={`ml-1 font-black ${zeroed ? 'text-rose-300 line-through' : value === 12 ? 'text-amber-200' : 'text-white'}`}>{value} pkt</span>
        </div>
        {zeroed && <div className="mt-1 text-[11px] text-rose-300">Punkty wyzerowane{reason ? ` (${reason})` : ''}</div>}
      </div>
    </div>,
    document.body,
  );
}

function FinalVideoPanel({ edition, standings }: { edition: editions; standings: HeatStandings }) {
  const [progress, setProgress] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const abortRef = useRef<AbortController | null>(null);

  async function generate(testMode: boolean) {
    setFeedback(null);
    setProgress(0);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const blob = await renderFinalVideo({
        edition,
        standings,
        secondsPerJury: testMode ? 3 : 30,
        secondsPerTele: testMode ? 1.5 : 6,
        onProgress: setProgress,
        signal: controller.signal,
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${editionName(edition.edition_number).replace(' ', '-')}-final${testMode ? '-test' : ''}.mp4`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 10000);
      setFeedback({ tone: 'success', text: 'Film MP4 wygenerowany i pobrany.' });
    } catch (renderError) {
      setFeedback({ tone: controller.signal.aborted ? 'info' : 'danger', text: errorMessage(renderError) });
    } finally {
      setProgress(null);
      abortRef.current = null;
    }
  }

  const juryCount = standings.columns.filter((column) => column.bucket === 'final_jury').length;
  return (
    <Card className="space-y-3">
      <h2 className="flex items-center gap-2 font-bold text-white"><Film className="h-5 w-5 text-fuchsia-400" /> Film z ogłoszeniem wyników (MP4)</h2>
      <p className="text-xs text-slate-400">
        Ok. 30 s na każdego jurora ({juryCount}), potem odsłanianie głosów widzów z napięciem — od najsłabszego po jury.
        Wpisy z DSQ są wyraźnie oznaczone. Generowanie odbywa się lokalnie (WebCodecs, Chrome/Edge).
      </p>
      {progress != null ? (
        <div>
          <div className="h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full bg-gradient-to-r from-fuchsia-500 to-cyan-400" style={{ width: `${progress}%` }} /></div>
          <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400">
            <span>Renderowanie: {progress}%</span>
            <button type="button" onClick={() => abortRef.current?.abort()} className="text-rose-300 underline">Przerwij</button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void generate(false)} className={buttonClass.accent}><Download className="h-3.5 w-3.5" /> Pobierz pełny film</button>
          <button type="button" onClick={() => void generate(true)} className={buttonClass.ghost}>Wersja skrócona (test)</button>
        </div>
      )}
      <FeedbackNotice feedback={feedback} />
    </Card>
  );
}
