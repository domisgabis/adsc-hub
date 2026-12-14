// Dopasowanie piosenek ADSC do utworów w Spotify (Client Credentials + Search API).
// Użycie: node match.mjs <ścieżka do .env> <songs.tsv> <results.json>
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const [envPath, songsPath, outPath] = process.argv.slice(2);
const env = Object.fromEntries(readFileSync(envPath, 'utf8').split(/\r?\n/)
  .filter((line) => /^\s*SPOTIFY_\w+\s*=/.test(line))
  .map((line) => { const i = line.indexOf('='); return [line.slice(0, i).trim(), line.slice(i + 1).trim().replace(/^["']|["']$/g, '')]; }));
const { SPOTIFY_CLIENT_ID: id, SPOTIFY_CLIENT_SECRET: secret } = env;
if (!id || !secret) throw new Error('Brak SPOTIFY_CLIENT_ID / SPOTIFY_CLIENT_SECRET w .env');

const songs = readFileSync(songsPath, 'utf8').split(/\r?\n/).filter(Boolean).map((line) => {
  const [songId, title, artists] = line.split('\t');
  return { id: Number(songId), title, artists: artists.split(';') };
});
const results = existsSync(outPath) ? JSON.parse(readFileSync(outPath, 'utf8')) : {};

let token = null;
async function auth() {
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials',
  });
  if (!res.ok) throw new Error(`Autoryzacja Spotify nie powiodła się: ${res.status} ${await res.text()}`);
  token = (await res.json()).access_token;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function search(q) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const res = await fetch(`https://api.spotify.com/v1/search?type=track&limit=10&q=${encodeURIComponent(q)}`, { headers: { Authorization: `Bearer ${token}` } });
    if (res.status === 401) { await auth(); continue; }
    if (res.status === 429) { await sleep((Number(res.headers.get('retry-after')) || 5) * 1000 + 500); continue; }
    if (!res.ok) throw new Error(`Search ${res.status}: ${await res.text()}`);
    return (await res.json()).tracks?.items ?? [];
  }
  throw new Error('Za dużo prób (limit zapytań)');
}

const norm = (value) => value.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/ø/g, 'o').replace(/ł/g, 'l').replace(/đ/g, 'd').replace(/ß/g, 'ss').replace(/[^\p{L}\p{N}]+/gu, '');
// Tytuł bez dopisków wersji: „ - Radio Edit”, „(feat. X)”, „[Remastered]”.
const VERSION = /\s+-\s+.*$|\s*[([](feat\.?|ft\.?|with|from|radio|single|edit|original|remaster|explicit|prod\.?)[^)\]]*[)\]]/gi;
const baseTitle = (value) => norm(value.replace(VERSION, ''));
const BAD = /karaoke|instrumental|sped up|slowed|nightcore|8d audio|cover|tribute|originally performed/i;

function score(song, track) {
  const ours = [norm(song.title), baseTitle(song.title)];
  const theirs = [norm(track.name), baseTitle(track.name)];
  const titleExact = ours.some((a) => a && theirs.includes(a));
  const titlePartial = !titleExact && ours.some((a) => a && theirs.some((b) => b && (a.includes(b) || b.includes(a))));
  const ourArtists = song.artists.map(norm).filter(Boolean);
  const theirArtists = track.artists.map((artist) => norm(artist.name)).filter(Boolean);
  const artistHits = ourArtists.filter((a) => theirArtists.some((b) => a === b)).length;
  const artistLoose = artistHits === 0 && ourArtists.some((a) => theirArtists.some((b) => a.length > 2 && b.length > 2 && (a.includes(b) || b.includes(a))));
  const bad = BAD.test(`${track.name} ${track.album?.name ?? ''}`) && !BAD.test(song.title);
  let points = (titleExact ? 100 : titlePartial ? 40 : 0) + artistHits * 50 + (artistLoose ? 20 : 0) + (track.popularity ?? 0) / 10;
  if (track.album?.album_type === 'compilation') points -= 15;
  if (bad) points -= 80;
  const level = titleExact && artistHits > 0 && !bad ? 'sure'
    : (titleExact && artistLoose) || (titlePartial && artistHits > 0) ? 'unsure'
      : titleExact && !bad ? 'unsure-title-only'
        : 'none';
  return { points, level };
}

const strip = (value) => value.replace(/["']/g, ' ');
await auth();
let done = 0;
for (const song of songs) {
  done += 1;
  if (results[song.id]?.level === 'sure') continue;
  const first = song.artists[0] ?? '';
  const queries = [
    `track:${strip(song.title)} artist:${strip(first)}`,
    `${strip(song.title)} ${strip(first)}`,
    `track:${strip(song.title.replace(VERSION, ''))}`,
  ];
  let best = null;
  for (const q of queries) {
    const items = await search(q);
    for (const track of items) {
      const s = score(song, track);
      if (!best || s.points > best.points) best = { ...s, track };
    }
    if (best?.level === 'sure') break;
    await sleep(1000);
  }
  results[song.id] = best && best.level !== 'none'
    ? {
      level: best.level,
      url: `https://open.spotify.com/track/${best.track.id}`,
      ours: `${song.artists.join(', ')} — ${song.title}`,
      found: `${best.track.artists.map((artist) => artist.name).join(', ')} — ${best.track.name}`,
      album: best.track.album?.name ?? '',
    }
    : { level: 'none', ours: `${song.artists.join(', ')} — ${song.title}` };
  if (done % 25 === 0) {
    writeFileSync(outPath, JSON.stringify(results, null, 1));
    console.log(`${done}/${songs.length}`);
  }
  await sleep(1000);
}
writeFileSync(outPath, JSON.stringify(results, null, 1));
const counts = Object.values(results).reduce((acc, item) => ({ ...acc, [item.level]: (acc[item.level] ?? 0) + 1 }), {});
console.log('Gotowe:', counts);
