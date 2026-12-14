import { useRef, useState } from 'react';
import { Dices, FastForward, X } from 'lucide-react';
import { entryLabel, type EntryView } from '../lib/data';
import { randomInt, shuffle } from '../lib/format';
import { buttonClass } from '../lib/styles';
import { Flag } from './ui';
import type { heats } from '../types/database';

export interface DrawAssignment {
  entryId: number;
  heatId: number;
  runningOrder: number;
}

const COLORS = ['#d946ef', '#22d3ee', '#f5c451', '#8b5cf6', '#34d399', '#fb7185', '#60a5fa', '#f97316', '#a3e635', '#e879f9', '#2dd4bf', '#facc15'];
const SIZE = 260;
const RADIUS = SIZE / 2 - 6;

function segmentPath(index: number, count: number): string {
  if (count === 1) return `M ${SIZE / 2} ${SIZE / 2 - RADIUS} A ${RADIUS} ${RADIUS} 0 1 1 ${SIZE / 2 - 0.01} ${SIZE / 2 - RADIUS} Z`;
  const toPoint = (deg: number) => {
    const rad = ((deg - 90) * Math.PI) / 180;
    return [SIZE / 2 + RADIUS * Math.cos(rad), SIZE / 2 + RADIUS * Math.sin(rad)];
  };
  const [x0, y0] = toPoint((index * 360) / count);
  const [x1, y1] = toPoint(((index + 1) * 360) / count);
  const large = 360 / count > 180 ? 1 : 0;
  return `M ${SIZE / 2} ${SIZE / 2} L ${x0} ${y0} A ${RADIUS} ${RADIUS} 0 ${large} 1 ${x1} ${y1} Z`;
}

/**
 * Wizualne losowanie: koło fortuny przydziela kolejne kraje do heatów
 * (zawsze do jednego z najmniej licznych, aby heaty były równe), a na końcu
 * losowana jest kolejność startowa w każdym heacie.
 */
export function DrawWheel({ heats, entries, saving, onConfirm, onClose }: {
  heats: heats[];
  entries: EntryView[];
  saving: boolean;
  onConfirm: (assignments: DrawAssignment[]) => void;
  onClose: () => void;
}) {
  const [queue, setQueue] = useState<EntryView[]>(() => shuffle(entries));
  const [assigned, setAssigned] = useState<Record<string, EntryView[]>>(() => Object.fromEntries(heats.map((heat) => [heat.id, []])));
  const [rotation, setRotation] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [current, setCurrent] = useState<EntryView | null>(null);
  const [orders, setOrders] = useState<Record<string, EntryView[]> | null>(null);
  const pending = useRef<{ entry: EntryView; heatId: number } | null>(null);

  function pickHeat(state: Record<string, EntryView[]>): heats {
    const min = Math.min(...heats.map((heat) => state[heat.id].length));
    const eligible = heats.filter((heat) => state[heat.id].length === min);
    return eligible[randomInt(eligible.length)];
  }

  function commit(entry: EntryView, heatId: number) {
    setAssigned((state) => ({ ...state, [heatId]: [...state[heatId], entry] }));
    setQueue((items) => items.filter((item) => item.id !== entry.id));
    setSpinning(false);
    pending.current = null;
  }

  function spin() {
    const entry = queue[0];
    if (!entry || spinning) return;
    const heat = pickHeat(assigned);
    const index = heats.findIndex((item) => item.id === heat.id);
    setCurrent(entry);
    if (heats.length === 1) {
      commit(entry, heat.id);
      return;
    }
    const center = ((index + 0.5) * 360) / heats.length;
    const delta = (((-center - rotation) % 360) + 360) % 360;
    pending.current = { entry, heatId: heat.id };
    setSpinning(true);
    setRotation(rotation + 360 * 5 + delta);
  }

  function drawAll() {
    const state = Object.fromEntries(Object.entries(assigned).map(([key, value]) => [key, [...value]]));
    const rest = pending.current ? queue.filter((item) => item.id !== pending.current!.entry.id) : queue;
    if (pending.current) state[pending.current.heatId].push(pending.current.entry);
    for (const entry of rest) state[pickHeat(state).id].push(entry);
    pending.current = null;
    setSpinning(false);
    setAssigned(state);
    setQueue([]);
  }

  function drawRunningOrder() {
    setOrders(Object.fromEntries(Object.entries(assigned).map(([heatId, list]) => [heatId, shuffle(list)])));
  }

  function confirm() {
    if (!orders) return;
    onConfirm(Object.entries(orders).flatMap(([heatId, list]) => list.map((entry, index) => ({ entryId: entry.id, heatId: Number(heatId), runningOrder: index + 1 }))));
  }

  const lists = orders ?? assigned;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4" role="dialog" aria-modal="true" aria-labelledby="draw-title">
      <div className="adsc-card max-h-[92vh] w-full max-w-5xl overflow-y-auto rounded-2xl p-5">
        <div className="flex items-center justify-between">
          <h2 id="draw-title" className="text-lg font-bold text-white">Losowanie heatów</h2>
          <button type="button" onClick={onClose} className={buttonClass.ghost} aria-label="Zamknij"><X className="h-4 w-4" /></button>
        </div>
        <div className="mt-4 grid gap-6 lg:grid-cols-[300px_1fr]">
          <div className="flex flex-col items-center gap-4">
            <div className="relative" style={{ width: SIZE, height: SIZE }}>
              <div className="absolute left-1/2 top-[-6px] z-10 h-0 w-0 -translate-x-1/2 border-x-[12px] border-t-[20px] border-x-transparent border-t-white drop-shadow" aria-hidden="true" />
              <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`}
                style={{ transform: `rotate(${rotation}deg)`, transition: spinning ? 'transform 2.6s cubic-bezier(0.15, 0.7, 0.2, 1)' : 'none' }}
                onTransitionEnd={() => pending.current && commit(pending.current.entry, pending.current.heatId)}>
                {heats.map((heat, index) => {
                  const mid = ((index + 0.5) * 360) / heats.length;
                  return (
                    <g key={heat.id}>
                      <path d={segmentPath(index, heats.length)} fill={COLORS[index % COLORS.length]} stroke="#060814" strokeWidth="2" />
                      <text x={SIZE / 2} y={SIZE / 2 - RADIUS * 0.62} fill="#060814" fontSize="14" fontWeight="800" textAnchor="middle"
                        transform={`rotate(${mid} ${SIZE / 2} ${SIZE / 2})`}>{heat.name}</text>
                    </g>
                  );
                })}
                <circle cx={SIZE / 2} cy={SIZE / 2} r="18" fill="#060814" stroke="#fff" strokeWidth="2" />
              </svg>
            </div>
            <div className="min-h-12 text-center">
              {current && (
                <div className="flex items-center justify-center gap-2 text-sm text-white">
                  <Flag country={current.country} className="h-5 w-7" /> <strong>{entryLabel(current)}</strong>
                  {!spinning && queue.every((item) => item.id !== current.id) && <span className="text-cyan-300">→ {heats.find((heat) => assigned[heat.id].some((entry) => entry.id === current.id))?.name}</span>}
                </div>
              )}
              <p className="mt-1 text-xs text-slate-400">Pozostało: {queue.length}</p>
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              <button type="button" onClick={spin} disabled={!queue.length || spinning} className={buttonClass.accent}><Dices className="h-4 w-4" /> Zakręć kołem</button>
              <button type="button" onClick={drawAll} disabled={!queue.length} className={buttonClass.ghost}><FastForward className="h-4 w-4" /> Rozlosuj resztę</button>
            </div>
          </div>

          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              {heats.map((heat, index) => (
                <div key={heat.id} className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                  <div className="mb-2 flex items-center gap-2 text-sm font-bold text-white">
                    <span className="h-3 w-3 rounded-full" style={{ background: COLORS[index % COLORS.length] }} /> {heat.name}
                    <span className="ml-auto text-xs text-slate-400">{lists[heat.id]?.length ?? 0}</span>
                  </div>
                  <ol className="space-y-1">
                    {(lists[heat.id] ?? []).map((entry, position) => (
                      <li key={entry.id} className="flex items-center gap-2 text-xs text-slate-200">
                        {orders && <span className="w-5 text-right font-bold text-cyan-300">{position + 1}.</span>}
                        <Flag country={entry.country} className="h-3.5 w-5" /> {entryLabel(entry)}
                      </li>
                    ))}
                  </ol>
                </div>
              ))}
            </div>
            {!queue.length && !spinning && (
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={drawRunningOrder} className={buttonClass.secondary}>{orders ? 'Losuj kolejność ponownie' : 'Losuj kolejność startową'}</button>
                <button type="button" onClick={confirm} disabled={!orders || saving} className={buttonClass.primary}>{saving ? 'Zapisywanie...' : 'Zapisz losowanie'}</button>
                <button type="button" onClick={() => { setQueue(shuffle(entries)); setAssigned(Object.fromEntries(heats.map((heat) => [heat.id, []]))); setOrders(null); setCurrent(null); }}
                  className={buttonClass.ghost}>Zacznij od nowa</button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
