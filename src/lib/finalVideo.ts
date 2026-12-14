import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import { entryLabel } from './data';
import { editionName } from './format';
import type { HeatStandings, StandingRow } from './results';
import type { editions } from '../types/database';

const WIDTH = 1280;
const HEIGHT = 720;
const FPS = 25;

export interface FinalVideoOptions {
  edition: editions;
  standings: HeatStandings;
  /** Długość prezentacji jednego jurora (pełna wersja ok. 30 s). */
  secondsPerJury: number;
  /** Długość odsłony punktów widzów dla jednego kraju. */
  secondsPerTele: number;
  onProgress: (percent: number) => void;
  signal?: AbortSignal;
}

type Award = { entryId: number; points: number };

interface Segment {
  frames: number;
  draw: (progress: number) => void;
}

function loadImage(url: string | null | undefined): Promise<HTMLImageElement | null> {
  if (!url) return Promise.resolve(null);
  return new Promise((resolve) => {
    const image = new Image();
    // Bez CORS obraz „zabrudziłby” canvas i VideoFrame by się nie utworzył.
    image.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(null), 8000);
    image.onload = () => { window.clearTimeout(timer); resolve(image); };
    image.onerror = () => { window.clearTimeout(timer); resolve(null); };
    image.src = url;
  });
}

async function pickCodec(): Promise<VideoEncoderConfig> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    throw new Error('Ta przeglądarka nie obsługuje WebCodecs — użyj aktualnego Chrome lub Edge.');
  }
  for (const codec of ['avc1.640028', 'avc1.4d0028', 'avc1.42001f']) {
    const config: VideoEncoderConfig = { codec, width: WIDTH, height: HEIGHT, bitrate: 4_000_000, framerate: FPS };
    const support = await VideoEncoder.isConfigSupported(config);
    if (support.supported) return config;
  }
  throw new Error('Brak obsługi kodeka H.264 w tej przeglądarce.');
}

export async function renderFinalVideo(options: FinalVideoOptions): Promise<Blob> {
  const { edition, standings, secondsPerJury, secondsPerTele, onProgress, signal } = options;
  const config = await pickCodec();
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Nie udało się utworzyć kontekstu canvas.');

  const rows = standings.rows;
  const flags = new Map<number, HTMLImageElement | null>();
  await Promise.all(rows.map(async (row) => flags.set(row.entry.id, await loadImage(row.entry.country?.flag_url))));
  const juryColumns = standings.columns.filter((column) => column.bucket === 'final_jury' || column.bucket === 'heat_jury' || column.bucket === 'host_jury');
  const juryFlags = new Map<string, HTMLImageElement | null>();
  await Promise.all(juryColumns.map(async (column) => juryFlags.set(column.key, await loadImage(column.country?.flag_url))));

  // ---------------------------------------------------------------- rysowanie
  const title = `${editionName(edition.edition_number)} • ${standings.heat.name || 'Finał'}`;

  function background() {
    const gradient = ctx!.createLinearGradient(0, 0, WIDTH, HEIGHT);
    gradient.addColorStop(0, '#0b0f2a');
    gradient.addColorStop(0.55, '#140a2e');
    gradient.addColorStop(1, '#03161f');
    ctx!.fillStyle = gradient;
    ctx!.fillRect(0, 0, WIDTH, HEIGHT);
  }

  function drawFlag(image: HTMLImageElement | null | undefined, code: string, x: number, y: number, w: number, h: number) {
    if (image) ctx!.drawImage(image, x, y, w, h);
    else {
      ctx!.fillStyle = 'rgba(255,255,255,0.15)';
      ctx!.fillRect(x, y, w, h);
      ctx!.fillStyle = '#e2e8f0';
      ctx!.font = `bold ${Math.round(h * 0.5)}px sans-serif`;
      ctx!.textAlign = 'center';
      ctx!.fillText(code, x + w / 2, y + h * 0.68);
      ctx!.textAlign = 'left';
    }
  }

  function header(subtitle: string, flagKey?: string, flagCode?: string) {
    ctx!.fillStyle = '#ffffff';
    ctx!.font = 'bold 34px sans-serif';
    ctx!.fillText(title, 40, 58);
    ctx!.textAlign = 'right';
    ctx!.fillStyle = '#67e8f9';
    ctx!.font = 'bold 28px sans-serif';
    const offset = flagKey ? 76 : 0;
    ctx!.fillText(subtitle, WIDTH - 40 - offset, 58);
    ctx!.textAlign = 'left';
    if (flagKey) drawFlag(juryFlags.get(flagKey), flagCode ?? '?', WIDTH - 104, 28, 64, 42);
  }

  function board(scores: Map<number, number>, highlights: Map<number, number>, spotlight?: number) {
    const ordered = [...rows].sort((a, b) =>
      Number(a.excluded) - Number(b.excluded) || (scores.get(b.entry.id) ?? 0) - (scores.get(a.entry.id) ?? 0)
      || entryLabel(a.entry).localeCompare(entryLabel(b.entry), 'pl'));
    const perColumn = Math.ceil(ordered.length / (ordered.length > 13 ? 2 : 1));
    const columns = ordered.length > 13 ? 2 : 1;
    const top = 96;
    const rowHeight = Math.min(46, (HEIGHT - top - 24) / perColumn);
    const columnWidth = (WIDTH - 80 - (columns - 1) * 24) / columns;
    ordered.forEach((row, index) => {
      const column = Math.floor(index / perColumn);
      const x = 40 + column * (columnWidth + 24);
      const y = top + (index % perColumn) * rowHeight;
      const h = rowHeight - 6;
      const isSpot = spotlight === row.entry.id;
      ctx!.fillStyle = row.isDsq ? 'rgba(244,63,94,0.18)' : row.isDnf ? 'rgba(148,163,184,0.18)' : isSpot ? 'rgba(217,70,239,0.35)' : highlights.has(row.entry.id) ? 'rgba(34,211,238,0.18)' : 'rgba(255,255,255,0.06)';
      ctx!.fillRect(x, y, columnWidth, h);
      ctx!.fillStyle = '#94a3b8';
      ctx!.font = `bold ${Math.round(h * 0.42)}px sans-serif`;
      ctx!.fillText(String(index + 1), x + 10, y + h * 0.66);
      drawFlag(flags.get(row.entry.id), row.entry.country?.code ?? '?', x + 44, y + h * 0.15, h * 1.05, h * 0.7);
      ctx!.fillStyle = '#ffffff';
      ctx!.font = `600 ${Math.round(h * 0.45)}px sans-serif`;
      ctx!.fillText(entryLabel(row.entry), x + 56 + h * 1.05, y + h * 0.66, columnWidth - 220);
      const highlight = highlights.get(row.entry.id);
      if (highlight != null) {
        ctx!.fillStyle = highlight >= 12 ? '#f5c451' : '#22d3ee';
        ctx!.fillRect(x + columnWidth - 140, y + 4, 56, h - 8);
        ctx!.fillStyle = '#0b0f2a';
        ctx!.textAlign = 'center';
        ctx!.font = `bold ${Math.round(h * 0.45)}px sans-serif`;
        ctx!.fillText(String(highlight), x + columnWidth - 112, y + h * 0.66);
        ctx!.textAlign = 'left';
      }
      ctx!.fillStyle = row.isDsq ? '#f43f5e' : row.isDnf ? '#94a3b8' : '#ffffff';
      ctx!.textAlign = 'right';
      ctx!.font = `bold ${Math.round(h * 0.5)}px sans-serif`;
      ctx!.fillText(row.isDsq ? 'DSQ' : row.isDnf ? 'DNF' : String(scores.get(row.entry.id) ?? 0), x + columnWidth - 14, y + h * 0.68);
      ctx!.textAlign = 'left';
    });
  }

  function centerText(lines: Array<[string, string, string]>) {
    ctx!.textAlign = 'center';
    let y = HEIGHT / 2 - (lines.length - 1) * 34;
    for (const [text, font, color] of lines) {
      ctx!.font = font;
      ctx!.fillStyle = color;
      ctx!.fillText(text, WIDTH / 2, y);
      y += 68;
    }
    ctx!.textAlign = 'left';
  }

  // ---------------------------------------------------------------- oś czasu
  const segments: Segment[] = [];
  const scores = new Map<number, number>(rows.map((row) => [row.entry.id, 0]));
  const seconds = (value: number) => Math.max(1, Math.round(value * FPS));

  segments.push({
    frames: seconds(3),
    draw: () => {
      background();
      centerText([
        [editionName(edition.edition_number), 'bold 72px sans-serif', '#ffffff'],
        [`${standings.heat.name || 'Finał'} — ogłoszenie wyników`, '36px sans-serif', '#67e8f9'],
      ]);
    },
  });

  for (const column of juryColumns) {
    const awards: Award[] = rows
      .filter((row) => !row.excluded && (row.cells.get(column.key) ?? 0) > 0)
      .map((row) => ({ entryId: row.entry.id, points: row.cells.get(column.key) ?? 0 }))
      .sort((a, b) => a.points - b.points);
    const before = new Map(scores);
    for (const award of awards) scores.set(award.entryId, (scores.get(award.entryId) ?? 0) + award.points);
    const top = awards[awards.length - 1];
    const lower = awards.slice(0, -1);
    const voterName = column.country?.name ?? column.label;
    segments.push({
      frames: seconds(secondsPerJury),
      draw: (progress) => {
        const current = new Map(before);
        const highlights = new Map<number, number>();
        lower.forEach((award, index) => {
          const revealAt = 0.15 + (0.55 * (index + 1)) / Math.max(1, lower.length);
          if (progress >= revealAt) {
            current.set(award.entryId, (current.get(award.entryId) ?? 0) + award.points);
            highlights.set(award.entryId, award.points);
          }
        });
        if (top && progress >= 0.8) {
          current.set(top.entryId, (current.get(top.entryId) ?? 0) + top.points);
          highlights.set(top.entryId, top.points);
        }
        background();
        header(`Głosy jury: ${voterName}`, column.key, column.country?.code ?? column.label);
        board(current, highlights, top && progress >= 0.8 ? top.entryId : undefined);
      },
    });
  }

  if (rows.some((row) => row.tele > 0)) {
    const teleOrder = rows.filter((row) => !row.excluded).sort((a, b) => (scores.get(a.entry.id) ?? 0) - (scores.get(b.entry.id) ?? 0));
    segments.push({
      frames: seconds(3),
      draw: () => {
        background();
        header('Głosy widzów');
        board(scores, new Map());
        ctx!.fillStyle = 'rgba(6,8,20,0.72)';
        ctx!.fillRect(0, HEIGHT / 2 - 70, WIDTH, 140);
        centerText([['Czas na głosy widzów!', 'bold 56px sans-serif', '#f5c451']]);
      },
    });
    for (const row of teleOrder) {
      const before = new Map(scores);
      scores.set(row.entry.id, (scores.get(row.entry.id) ?? 0) + row.tele);
      const after = new Map(scores);
      segments.push({
        frames: seconds(secondsPerTele),
        draw: (progress) => {
          const revealed = progress >= 0.55;
          background();
          header(`Widzowie: ${entryLabel(row.entry)}`);
          board(revealed ? after : before, revealed ? new Map([[row.entry.id, row.tele]]) : new Map(), row.entry.id);
          if (!revealed) {
            // Suspense — pulsujący napis przed odsłonięciem punktów.
            const pulse = 0.55 + 0.45 * Math.abs(Math.sin(progress * Math.PI * 6));
            ctx!.globalAlpha = pulse;
            ctx!.fillStyle = 'rgba(6,8,20,0.8)';
            ctx!.fillRect(WIDTH / 2 - 260, HEIGHT - 110, 520, 70);
            ctx!.fillStyle = '#f5c451';
            ctx!.font = 'bold 34px sans-serif';
            ctx!.textAlign = 'center';
            ctx!.fillText(`${entryLabel(row.entry)}...`, WIDTH / 2, HEIGHT - 62);
            ctx!.textAlign = 'left';
            ctx!.globalAlpha = 1;
          }
        },
      });
    }
  }

  const winner: StandingRow | undefined = [...rows].filter((row) => !row.excluded).sort((a, b) => (scores.get(b.entry.id) ?? 0) - (scores.get(a.entry.id) ?? 0))[0];
  segments.push({
    frames: seconds(5),
    draw: () => {
      background();
      if (winner) {
        const flag = flags.get(winner.entry.id);
        drawFlag(flag, winner.entry.country?.code ?? '?', WIDTH / 2 - 120, 110, 240, 160);
        centerText([
          ['Zwycięzca', '32px sans-serif', '#67e8f9'],
          [entryLabel(winner.entry), 'bold 64px sans-serif', '#ffffff'],
          [`${scores.get(winner.entry.id) ?? 0} pkt`, 'bold 40px sans-serif', '#f5c451'],
        ]);
      } else {
        centerText([['Brak rozstrzygnięcia', 'bold 56px sans-serif', '#ffffff']]);
      }
    },
  });

  // ---------------------------------------------------------------- kodowanie
  const muxer = new Muxer({ target: new ArrayBufferTarget(), video: { codec: 'avc', width: WIDTH, height: HEIGHT }, fastStart: 'in-memory' });
  let encodeError: unknown = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (error) => { encodeError = error; },
  });
  encoder.configure(config);

  const totalFrames = segments.reduce((sum, segment) => sum + segment.frames, 0);
  let frameIndex = 0;
  try {
    for (const segment of segments) {
      for (let frame = 0; frame < segment.frames; frame += 1) {
        if (signal?.aborted) throw new DOMException('Przerwano generowanie filmu.', 'AbortError');
        if (encodeError) throw encodeError;
        segment.draw(frame / segment.frames);
        const videoFrame = new VideoFrame(canvas, { timestamp: Math.round((frameIndex * 1_000_000) / FPS), duration: Math.round(1_000_000 / FPS) });
        encoder.encode(videoFrame, { keyFrame: frameIndex % (FPS * 2) === 0 });
        videoFrame.close();
        frameIndex += 1;
        while (encoder.encodeQueueSize > 10) await new Promise((resolve) => window.setTimeout(resolve, 2));
        if (frameIndex % 25 === 0) {
          onProgress(Math.round((frameIndex / totalFrames) * 100));
          await new Promise((resolve) => window.setTimeout(resolve, 0));
        }
      }
    }
    await encoder.flush();
  } finally {
    if (encoder.state !== 'closed') encoder.close();
  }
  if (encodeError) throw encodeError;
  muxer.finalize();
  onProgress(100);
  const buffer = muxer.target.buffer;
  if (!buffer) throw new Error('Pusty plik wyjściowy.');
  return new Blob([buffer], { type: 'video/mp4' });
}
