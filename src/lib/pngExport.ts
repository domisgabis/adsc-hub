import type { countries } from '../types/database';

/**
 * Eksport grafik PNG (macierze punktów, prywatne rankingi) rysowanych
 * bezpośrednio na canvasie — bez zrzutu DOM, więc wynik jest ostry i nie
 * zależy od szerokości ekranu ani przewijania tabeli.
 */

const SCALE = 2;
const FONT = "'Outfit', system-ui, 'Segoe UI', sans-serif";
const COLORS = {
  bgTop: '#0a0f24',
  bgBottom: '#160b2e',
  panel: 'rgba(255,255,255,0.045)',
  line: 'rgba(255,255,255,0.08)',
  text: '#ffffff',
  muted: '#94a3b8',
  dim: '#64748b',
  fuchsia: '#e879f9',
  cyan: '#22d3ee',
  violet: '#c4b5fd',
  gold: '#fde68a',
  green: '#6ee7b7',
  rose: '#fda4af',
};

function loadImage(url: string | null | undefined): Promise<HTMLImageElement | null> {
  if (!url) return Promise.resolve(null);
  return new Promise((resolve) => {
    const image = new Image();
    // Bez CORS obraz „zabrudziłby” canvas i eksport do PNG by się nie udał.
    image.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(null), 8000);
    image.onload = () => { window.clearTimeout(timer); resolve(image); };
    image.onerror = () => { window.clearTimeout(timer); resolve(null); };
    image.src = url;
  });
}

async function loadFlags(list: Array<countries | null | undefined>): Promise<Map<string, HTMLImageElement | null>> {
  const urls = Array.from(new Set(list.map((country) => country?.flag_url).filter((url): url is string => Boolean(url))));
  const images = await Promise.all(urls.map((url) => loadImage(url)));
  return new Map(urls.map((url, index) => [url, images[index]]));
}

async function ensureFonts() {
  try {
    await Promise.all(['400', '600', '700', '800'].map((weight) => document.fonts.load(`${weight} 16px Outfit`)));
  } catch {
    // Brak czcionki → rysujemy czcionką systemową.
  }
}

function createCanvas(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * SCALE);
  canvas.height = Math.round(height * SCALE);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Przeglądarka nie obsługuje canvas.');
  ctx.scale(SCALE, SCALE);
  ctx.textBaseline = 'middle';
  const gradient = ctx.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, COLORS.bgTop);
  gradient.addColorStop(1, COLORS.bgBottom);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
  // Delikatne poświaty w rogach, jak w tle strony.
  for (const [x, y, color] of [[0, 0, 'rgba(217,70,239,0.16)'], [width, height, 'rgba(34,211,238,0.12)']] as const) {
    const glow = ctx.createRadialGradient(x, y, 0, x, y, Math.max(width, height) * 0.6);
    glow.addColorStop(0, color);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);
  }
  return { canvas, ctx };
}

function font(weight: number, size: number) {
  return `${weight} ${size}px ${FONT}`;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, fill: string | CanvasGradient) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
}

/** Tekst przycięty do szerokości (z wielokropkiem). */
function fit(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let low = 0;
  let high = text.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (ctx.measureText(`${text.slice(0, mid)}…`).width <= maxWidth) low = mid;
    else high = mid - 1;
  }
  return `${text.slice(0, low).trimEnd()}…`;
}

function text(ctx: CanvasRenderingContext2D, value: string, x: number, y: number, options: { font: string; color: string; align?: CanvasTextAlign; maxWidth?: number }) {
  ctx.font = options.font;
  ctx.fillStyle = options.color;
  ctx.textAlign = options.align ?? 'left';
  ctx.fillText(options.maxWidth ? fit(ctx, value, options.maxWidth) : value, x, y);
}

function drawFlag(ctx: CanvasRenderingContext2D, flags: Map<string, HTMLImageElement | null>, country: countries | null | undefined, x: number, y: number, w: number, h: number) {
  const image = country?.flag_url ? flags.get(country.flag_url) : null;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.min(4, h / 4));
  ctx.clip();
  if (image) {
    // object-fit: cover
    const ratio = Math.max(w / image.width, h / image.height);
    const iw = image.width * ratio;
    const ih = image.height * ratio;
    ctx.drawImage(image, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih);
  } else {
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(x, y, w, h);
    text(ctx, country?.code ?? '—', x + w / 2, y + h / 2, { font: font(700, Math.round(h * 0.45)), color: COLORS.muted, align: 'center' });
  }
  ctx.restore();
}

function drawBrand(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.font = font(800, 15);
  const gradient = ctx.createLinearGradient(x, 0, x + 90, 0);
  gradient.addColorStop(0, COLORS.fuchsia);
  gradient.addColorStop(1, COLORS.cyan);
  ctx.fillStyle = gradient;
  ctx.textAlign = 'left';
  ctx.fillText('ADSC HUB', x, y);
}

function drawFooter(ctx: CanvasRenderingContext2D, width: number, height: number, note?: string) {
  const date = new Date().toLocaleDateString('pl-PL', { day: 'numeric', month: 'long', year: 'numeric' });
  if (note) text(ctx, note, 32, height - 26, { font: font(400, 12), color: COLORS.dim, maxWidth: width - 260 });
  text(ctx, `ADSC Hub · ${date}`, width - 32, height - 26, { font: font(500, 12), color: COLORS.dim, align: 'right' });
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  // toBlob bywa bardzo wolne przy dużych obrazach w niektórych przeglądarkach —
  // po 5 s przechodzimy na synchroniczne toDataURL.
  const fallback = () => {
    const [, base64] = canvas.toDataURL('image/png').split(',');
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return new Blob([bytes], { type: 'image/png' });
  };
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      try { resolve(fallback()); } catch (error) { reject(error instanceof Error ? error : new Error('Nie udało się utworzyć pliku PNG.')); }
    }, 5000);
    canvas.toBlob((blob) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (blob) resolve(blob);
      else reject(new Error('Nie udało się utworzyć pliku PNG.'));
    }, 'image/png');
  });
}

/** Pobiera plik PNG w przeglądarce. */
export function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** Nazwa pliku bez znaków diakrytycznych i spacji. */
export function fileSlug(...parts: string[]): string {
  return parts.join('-').normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/ł/g, 'l').replace(/Ł/g, 'L')
    .replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase();
}

// ---------------------------------------------------------------------------
// Macierz punktów
// ---------------------------------------------------------------------------

export type MatrixBadge = 'Q' | 'HOST' | 'DSQ' | 'DNF';

export interface MatrixImageRow {
  /** null — miejsce ukryte (np. finalista w widoku Q/NQ). */
  rank: number | null;
  country: countries | null;
  name: string;
  nick: string | null;
  song: string;
  badges: MatrixBadge[];
  tone: 'qualified' | 'dsq' | 'dnf' | null;
  cells: Array<{ value: number | null; zeroed: boolean }>;
  /** Wartości kolumn końcowych (JURY, TELE, SUMA, ROTW) w kolejności `trailing`. */
  trailing: string[];
  /** Mały znacznik nad sumą (kolumna `strong`), np. „−7 pkt do Q”. */
  sumNote?: string;
}

export interface MatrixImageSpec {
  title: string;
  subtitle: string;
  columns: Array<{ label: string; country: countries | null; accent?: boolean }>;
  trailing: Array<{ label: string; strong?: boolean; accent?: boolean }>;
  rows: MatrixImageRow[];
  footnote: string;
}

const BADGE_COLORS: Record<MatrixBadge, [string, string]> = {
  Q: ['rgba(16,185,129,0.25)', COLORS.green],
  HOST: ['rgba(245,158,11,0.22)', COLORS.gold],
  DSQ: ['rgba(244,63,94,0.28)', COLORS.rose],
  DNF: ['rgba(100,116,139,0.35)', '#e2e8f0'],
};

export async function renderMatrixPng(spec: MatrixImageSpec): Promise<Blob> {
  await ensureFonts();
  const flags = await loadFlags([...spec.columns.map((column) => column.country), ...spec.rows.map((row) => row.country)]);

  const pad = 32;
  const rankW = 40;
  const infoW = 330;
  const cellW = 38;
  const trailW = 62;
  const headerH = 128;
  const columnHeadH = 54;
  const rowH = 46;
  const footerH = 66;
  const tableW = rankW + infoW + spec.columns.length * cellW + spec.trailing.length * trailW;
  const width = Math.max(960, tableW + pad * 2);
  const height = headerH + columnHeadH + spec.rows.length * rowH + footerH;
  const { canvas, ctx } = createCanvas(width, height);

  drawBrand(ctx, pad, 38);
  text(ctx, spec.title, pad, 74, { font: font(800, 30), color: COLORS.text, maxWidth: width - pad * 2 });
  text(ctx, spec.subtitle, pad, 106, { font: font(500, 15), color: COLORS.muted, maxWidth: width - pad * 2 });

  const tableX = pad + (width - pad * 2 - tableW) / 2;
  const top = headerH;
  roundRect(ctx, tableX - 12, top - 6, tableW + 24, columnHeadH + spec.rows.length * rowH + 18, 18, COLORS.panel);

  // Nagłówki kolumn
  text(ctx, '#', tableX + rankW / 2, top + columnHeadH / 2, { font: font(700, 12), color: COLORS.muted, align: 'center' });
  text(ctx, 'Kraj / utwór', tableX + rankW + 8, top + columnHeadH / 2, { font: font(700, 12), color: COLORS.muted });
  let x = tableX + rankW + infoW;
  for (const column of spec.columns) {
    const cx = x + cellW / 2;
    if (column.country) {
      drawFlag(ctx, flags, column.country, cx - 11, top + 10, 22, 15);
      text(ctx, column.label, cx, top + 39, { font: font(600, 10), color: column.accent ? COLORS.violet : COLORS.muted, align: 'center', maxWidth: cellW - 2 });
    } else {
      text(ctx, column.label, cx, top + columnHeadH / 2, { font: font(800, 11), color: column.accent ? COLORS.violet : COLORS.muted, align: 'center', maxWidth: cellW - 2 });
    }
    x += cellW;
  }
  for (const column of spec.trailing) {
    text(ctx, column.label, x + trailW - 10, top + columnHeadH / 2, { font: font(800, 12), color: column.accent ? COLORS.violet : COLORS.muted, align: 'right' });
    x += trailW;
  }

  // Wiersze
  spec.rows.forEach((row, index) => {
    const y = top + columnHeadH + index * rowH;
    const mid = y + rowH / 2;
    if (row.tone) {
      const tint = row.tone === 'qualified' ? 'rgba(16,185,129,0.09)' : row.tone === 'dsq' ? 'rgba(244,63,94,0.12)' : 'rgba(100,116,139,0.14)';
      roundRect(ctx, tableX - 4, y + 2, tableW + 8, rowH - 4, 8, tint);
    }
    ctx.fillStyle = COLORS.line;
    ctx.fillRect(tableX, y, tableW, 1);

    text(ctx, row.rank == null ? '—' : String(row.rank), tableX + rankW / 2, mid, { font: font(800, 15), color: row.rank != null && row.rank <= 3 && row.tone !== 'dsq' && row.tone !== 'dnf' ? COLORS.gold : '#cbd5e1', align: 'center' });
    const infoX = tableX + rankW + 6;
    drawFlag(ctx, flags, row.country, infoX, mid - 11, 33, 22);
    const nameX = infoX + 43;
    const maxName = infoW - 55;
    ctx.font = font(700, 14);
    const nameText = fit(ctx, row.name, maxName - 90);
    text(ctx, nameText, nameX, mid - 8, { font: font(700, 14), color: COLORS.text });
    let bx = nameX + ctx.measureText(nameText).width + 6;
    if (row.nick) {
      ctx.font = font(400, 12);
      const nick = fit(ctx, `(${row.nick})`, Math.max(0, nameX + maxName - bx - row.badges.length * 40));
      text(ctx, nick, bx, mid - 8, { font: font(400, 12), color: COLORS.muted });
      bx += ctx.measureText(nick).width + 6;
    }
    for (const badge of row.badges) {
      ctx.font = font(800, 9);
      const w = ctx.measureText(badge).width + 10;
      const [bg, fg] = BADGE_COLORS[badge];
      roundRect(ctx, bx, mid - 16, w, 15, 4, bg);
      text(ctx, badge, bx + w / 2, mid - 8, { font: font(800, 9), color: fg, align: 'center' });
      bx += w + 4;
    }
    text(ctx, row.song, nameX, mid + 10, { font: font(400, 11.5), color: COLORS.muted, maxWidth: maxName });

    let cx = tableX + rankW + infoW;
    for (const cell of row.cells) {
      if (cell.value != null) {
        const center = cx + cellW / 2;
        if (cell.value === 12 && !cell.zeroed) roundRect(ctx, center - 14, mid - 12, 28, 24, 6, 'rgba(253,230,138,0.14)');
        const color = cell.zeroed ? COLORS.rose : cell.value === 12 ? COLORS.gold : '#e2e8f0';
        text(ctx, String(cell.value), center, mid, { font: font(cell.value === 12 ? 800 : 500, 13), color, align: 'center' });
        if (cell.zeroed) {
          ctx.font = font(500, 13);
          const w = ctx.measureText(String(cell.value)).width;
          ctx.fillStyle = COLORS.rose;
          ctx.fillRect(center - w / 2 - 1, mid, w + 2, 1.5);
        }
      }
      cx += cellW;
    }
    spec.trailing.forEach((column, columnIndex) => {
      const value = row.trailing[columnIndex] ?? '';
      const note = column.strong ? row.sumNote : undefined;
      if (note) {
        ctx.font = font(800, 9);
        const w = Math.min(trailW - 4, ctx.measureText(note).width + 8);
        const right = cx + trailW - 6;
        roundRect(ctx, right - w, mid - 20, w, 14, 4, 'rgba(245,158,11,0.18)');
        text(ctx, note, right - w / 2, mid - 13, { font: font(800, 9), color: COLORS.gold, align: 'center', maxWidth: w - 4 });
      }
      text(ctx, value, cx + trailW - 10, note ? mid + 8 : mid, {
        font: font(column.strong ? 800 : 600, column.strong ? 16 : 13),
        color: column.accent ? COLORS.violet : column.strong ? COLORS.text : '#e2e8f0',
        align: 'right',
      });
      cx += trailW;
    });
  });

  drawFooter(ctx, width, height, spec.footnote);
  return canvasToBlob(canvas);
}

// ---------------------------------------------------------------------------
// Prywatny ranking
// ---------------------------------------------------------------------------

export interface RankingImageItem {
  country: countries | null;
  countryName: string;
  title: string;
  artists: string;
}

export interface RankingImageSpec {
  title: string;
  subtitle: string;
  author: string | null;
  items: RankingImageItem[];
}

const MEDALS = [
  ['#fde68a', '#f59e0b'],
  ['#e2e8f0', '#94a3b8'],
  ['#fdba74', '#c2410c'],
];

export async function renderRankingPng(spec: RankingImageSpec): Promise<Blob> {
  await ensureFonts();
  const flags = await loadFlags(spec.items.map((item) => item.country));

  const pad = 40;
  const columns = spec.items.length > 14 ? 2 : 1;
  const perColumn = Math.ceil(spec.items.length / columns);
  const gap = 24;
  const columnW = columns === 2 ? 640 : 820;
  const rowH = 64;
  const headerH = 150;
  const footerH = 70;
  const width = pad * 2 + columns * columnW + (columns - 1) * gap;
  const height = headerH + perColumn * rowH + footerH;
  const { canvas, ctx } = createCanvas(width, height);

  drawBrand(ctx, pad, 44);
  text(ctx, spec.title, pad, 84, { font: font(800, 34), color: COLORS.text, maxWidth: width - pad * 2 });
  text(ctx, spec.subtitle, pad, 118, { font: font(500, 16), color: COLORS.muted, maxWidth: width - pad * 2 - 260 });
  if (spec.author) {
    ctx.font = font(700, 15);
    const label = fit(ctx, spec.author, 300);
    const w = ctx.measureText(label).width + 28;
    const pill = ctx.createLinearGradient(width - pad - w, 0, width - pad, 0);
    pill.addColorStop(0, 'rgba(217,70,239,0.25)');
    pill.addColorStop(1, 'rgba(34,211,238,0.25)');
    roundRect(ctx, width - pad - w, 100, w, 34, 17, pill);
    text(ctx, label, width - pad - w / 2, 117, { font: font(700, 15), color: COLORS.text, align: 'center' });
  }

  spec.items.forEach((item, index) => {
    const column = Math.floor(index / perColumn);
    const x = pad + column * (columnW + gap);
    const y = headerH + (index % perColumn) * rowH;
    const mid = y + (rowH - 8) / 2;
    roundRect(ctx, x, y, columnW, rowH - 8, 14, index < 3 ? 'rgba(255,255,255,0.08)' : COLORS.panel);

    const badgeX = x + 12;
    if (index < 3) {
      const medal = ctx.createLinearGradient(badgeX, mid - 18, badgeX + 36, mid + 18);
      medal.addColorStop(0, MEDALS[index][0]);
      medal.addColorStop(1, MEDALS[index][1]);
      roundRect(ctx, badgeX, mid - 18, 36, 36, 18, medal);
      text(ctx, String(index + 1), badgeX + 18, mid + 1, { font: font(800, 17), color: '#1e1b2e', align: 'center' });
    } else {
      text(ctx, String(index + 1), badgeX + 18, mid + 1, { font: font(800, 18), color: COLORS.muted, align: 'center' });
    }

    drawFlag(ctx, flags, item.country, x + 62, mid - 15, 45, 30);
    const textX = x + 120;
    const countryW = 170;
    const maxW = columnW - (textX - x) - countryW - 16;
    text(ctx, item.title, textX, mid - 9, { font: font(700, 17), color: COLORS.text, maxWidth: maxW });
    text(ctx, item.artists, textX, mid + 12, { font: font(400, 13), color: COLORS.muted, maxWidth: maxW });
    text(ctx, item.countryName, x + columnW - 16, mid, { font: font(600, 13), color: '#cbd5e1', align: 'right', maxWidth: countryW });
  });

  drawFooter(ctx, width, height);
  return canvasToBlob(canvas);
}
