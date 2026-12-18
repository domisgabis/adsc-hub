import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Film, ImageDown } from 'lucide-react';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';
import { can } from '../lib/permissions';
import { entryArtistRefs } from '../lib/data';
import { editionName, errorMessage, isAtLeast } from '../lib/format';
import { compareByPointCounts, computeHeatStandings, loadEditionResultsData, type HeatStandings, type MatrixColumn, type StandingRow } from '../lib/results';
import { renderFinalVideo } from '../lib/finalVideo';
import { buttonClass } from '../lib/styles';
import { downloadBlob, fileSlug, renderMatrixPng, type MatrixBadge } from '../lib/pngExport';
import { Card, Flag, FeedbackNotice, Loading, Notice, Tabs, type Feedback } from './ui';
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
      <Tabs tabs={visibleHeats.map((item) => ({ id: item.id, label: item.name + (isPublished(item) ? '' : ' 🔒') }))} active={heat.id} onChange={setActiveId} />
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

type ResultsView = 'full' | 'jury' | 'rotw' | 'tele';

const VIEW_LABELS: Record<ResultsView, string> = { full: 'Pełne wyniki', jury: 'Jury', rotw: 'ROTW', tele: 'Televote' };

type ViewRow = StandingRow & { score: number; viewRank: number };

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
  const views: ResultsView[] = heat.is_final ? ['full', 'jury', 'tele'] : ['full', 'jury', 'rotw'];
  const [view, setView] = useState<ResultsView>('full');
  const unavailable = (item: ResultsView) => (item === 'rotw' && !standings.rotwColumns.length) || (item === 'tele' && !standings.teleColumns.length);
  const activeView = views.includes(view) && !unavailable(view) ? view : 'full';

  const juryOnly = standings.columns.filter((column) => column.bucket !== 'tele' && column.bucket !== 'rotw');
  const columns: MatrixColumn[] = activeView === 'full' ? standings.columns.filter((column) => column.bucket !== 'tele')
    : activeView === 'jury' ? juryOnly
      : activeView === 'rotw' ? standings.rotwColumns
        : standings.teleColumns;
  const rows = rowsForView(standings, activeView, columns);
  const showSplit = heat.is_final && activeView === 'full';
  const rotwConverted = activeView === 'rotw';
  const votes = activeView === 'full' ? standings.votesCount : columns.length;

  const footnote = {
    full: heat.is_final ? 'SUMA = JURY + TELE.' : 'SUMA = jury + ROTW (macierz głosów spoza heatu przeliczona na jeden dodatkowy głos jury).',
    jury: 'Tylko głosy jury' + (heat.is_final ? ' — bez televote.' : ' — bez ROTW.'),
    rotw: 'Głosy krajów spoza heatu. SUMA to surowa suma punktów, kolumna ROTW — punkty przyznane po przeliczeniu na jeden głos jury.',
    tele: 'Tylko głosy televote — bez jury.',
  }[activeView];
  const fullFootnote = `${footnote} Remisy rozstrzyga liczba 12-tek, potem 10-tek itd. Punkty wpisu z DSQ są zerowane.`;

  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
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
            rank: row.viewRank,
            country: row.entry.country ?? null,
            name: row.entry.country?.name ?? '?',
            nick: row.entry.displayName || null,
            song: [row.entry.song?.title, artists].filter(Boolean).join(' — '),
            badges,
            tone: row.isDsq ? 'dsq' : row.isDnf ? 'dnf' : row.qualified ? 'qualified' : null,
            cells: columns.map((column) => {
              const value = row.cells.get(column.key) ?? null;
              return { value, zeroed: row.zeroedCells.has(column.key) || (row.excluded && value != null) };
            }),
            trailing: [
              ...(showSplit ? [String(row.excluded ? 0 : row.jury), String(row.excluded ? 0 : row.tele)] : []),
              String(row.score),
              ...(rotwConverted ? [row.rotw ? String(row.rotw) : ''] : []),
            ],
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
        <div>
          <h2 className="font-bold text-white">{heat.name} — {activeView === 'full' ? 'macierz punktów' : VIEW_LABELS[activeView].toLowerCase()}</h2>
          <span className="text-xs text-slate-400">
            Głosów: {votes}{!heat.is_final && ` • awansuje: ${standings.qualifiersCount}`}
          </span>
        </div>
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
            <th className="sticky left-0 z-10 bg-[#0f1530] px-2 py-2">#</th>
            <th className="sticky left-8 z-10 bg-[#0f1530] px-2 py-2">Kraj / utwór</th>
            {columns.map((column) => (
              <th key={column.key} className="px-1 py-2 text-center" title={column.country?.name ?? column.label}>
                <div className="flex flex-col items-center gap-1">
                  {column.country ? <Flag country={column.country} className="h-3.5 w-5" /> : null}
                  <span className={column.bucket === 'rotw' ? 'font-bold text-violet-300' : ''}>{column.label}</span>
                </div>
              </th>
            ))}
            {showSplit && (
              <>
                <th className="px-2 py-2 text-right">JURY</th>
                <th className="px-2 py-2 text-right">TELE</th>
              </>
            )}
            <th className="px-2 py-2 text-right">SUMA</th>
            {rotwConverted && <th className="px-2 py-2 text-right text-violet-300">ROTW</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.entry.id} className={row.isDsq ? 'bg-rose-500/10' : row.isDnf ? 'bg-slate-500/10' : row.qualified ? 'bg-emerald-500/[0.06]' : ''}>
              <td className="sticky left-0 border-t border-white/5 bg-[#0f1530] px-2 py-2 font-bold text-slate-300">{row.viewRank}</td>
              <td className="sticky left-8 border-t border-white/5 bg-[#0f1530] px-2 py-2">
                <div className="flex items-center gap-2">
                  <Flag country={row.entry.country} className="h-4 w-6" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-semibold text-white">
                      <ParticipantLink userId={row.entry.user_id} countryId={row.entry.country_id}>
                        {row.entry.country?.name ?? '?'}{row.entry.displayName && <span className="font-normal text-slate-400"> ({row.entry.displayName})</span>}
                      </ParticipantLink>
                      {row.qualified && <span className="rounded bg-emerald-500/20 px-1.5 text-[10px] font-black text-emerald-200">Q</span>}
                      {row.entry.is_host_entry && <span className="rounded bg-amber-500/20 px-1.5 text-[10px] font-bold text-amber-200">HOST</span>}
                      {row.isDsq && <span className="rounded bg-rose-500/25 px-1.5 text-[10px] font-black text-rose-200" title={row.entry.dsq_reason ?? undefined}>DSQ</span>}
                      {row.isDnf && <span className="rounded bg-slate-500/30 px-1.5 text-[10px] font-black text-slate-200" title={row.entry.dsq_reason ?? undefined}>DNF</span>}
                    </div>
                    <SongCredit songId={row.entry.song?.id} title={row.entry.song?.title} artists={entryArtistRefs(row.entry)} className="block max-w-[240px] truncate text-[11px] text-slate-400" flags={false} />
                  </div>
                </div>
              </td>
              {columns.map((column) => {
                const value = row.cells.get(column.key);
                const zeroed = row.zeroedCells.has(column.key) || (row.excluded && value != null);
                return (
                  <td key={column.key} className={`border-t border-white/5 px-1 py-2 text-center tabular-nums ${zeroed ? 'text-rose-300 line-through' : value === 12 ? 'font-black text-amber-200' : 'text-slate-200'}`}>
                    {value ?? ''}
                  </td>
                );
              })}
              {showSplit && (
                <>
                  <td className="border-t border-white/5 px-2 py-2 text-right tabular-nums text-slate-200">{row.excluded ? 0 : row.jury}</td>
                  <td className="border-t border-white/5 px-2 py-2 text-right tabular-nums text-slate-200">{row.excluded ? 0 : row.tele}</td>
                </>
              )}
              <td className="border-t border-white/5 px-2 py-2 text-right text-sm font-black tabular-nums text-white">{row.score}</td>
              {rotwConverted && <td className="border-t border-white/5 px-2 py-2 text-right font-bold tabular-nums text-violet-200">{row.rotw || ''}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <p className="mt-3 text-sm text-slate-400">Brak wpisów w tym heacie.</p>}
      {rows.length > 0 && !columns.length && activeView !== 'full' && <p className="mt-3 text-sm text-slate-400">Brak głosów w tej kategorii.</p>}
      <p className="mt-3 text-[11px] text-slate-500">
        {fullFootnote}
      </p>
    </Card>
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
