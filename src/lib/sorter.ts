/**
 * Interaktywny sorter parowy oparty na sortowaniu przez scalanie.
 * Stan jest w pełni serializowalny (localStorage), a każdy krok można cofnąć.
 */
export interface SorterState {
  /** Kolejka posortowanych serii czekających na scalenie. */
  runs: string[][];
  left: string[];
  right: string[];
  merged: string[];
  comparisons: number;
  estimate: number;
}

export function estimateComparisons(count: number): number {
  if (count <= 1) return 0;
  const levels = Math.ceil(Math.log2(count));
  return count * levels - 2 ** levels + 1;
}

function advance(state: SorterState): SorterState {
  let { runs, left, right, merged } = state;
  for (;;) {
    if (left.length && right.length) return { ...state, runs, left, right, merged };
    if (left.length || right.length || merged.length) {
      runs = [...runs, [...merged, ...left, ...right]];
      left = [];
      right = [];
      merged = [];
    }
    if (runs.length <= 1) return { ...state, runs, left, right, merged };
    [left, right] = [runs[0], runs[1]];
    runs = runs.slice(2);
  }
}

export function createSorter(ids: string[]): SorterState {
  return advance({
    runs: ids.map((id) => [id]),
    left: [],
    right: [],
    merged: [],
    comparisons: 0,
    estimate: estimateComparisons(ids.length),
  });
}

export function currentPair(state: SorterState): [string, string] | null {
  return state.left.length && state.right.length ? [state.left[0], state.right[0]] : null;
}

export function choose(state: SorterState, winnerId: string): SorterState {
  const pair = currentPair(state);
  if (!pair) return state;
  const fromLeft = winnerId === pair[0];
  return advance({
    ...state,
    merged: [...state.merged, fromLeft ? state.left[0] : state.right[0]],
    left: fromLeft ? state.left.slice(1) : state.left,
    right: fromLeft ? state.right : state.right.slice(1),
    comparisons: state.comparisons + 1,
  });
}

export function isDone(state: SorterState): boolean {
  return !currentPair(state) && state.runs.length <= 1;
}

export function sorterResult(state: SorterState): string[] {
  return isDone(state) ? state.runs[0] ?? [] : [];
}

export function sorterProgress(state: SorterState): number {
  if (isDone(state)) return 100;
  if (!state.estimate) return 0;
  return Math.min(99, Math.round((state.comparisons / state.estimate) * 100));
}
