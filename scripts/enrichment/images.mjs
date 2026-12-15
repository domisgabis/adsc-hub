// Zdjęcia artystów z Deezer API (bez klucza). Artysta identyfikowany po swojej piosence z bazy ADSC.
// Użycie: node images.mjs <songs.tsv> <results.json>
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const [songsPath, outPath] = process.argv.slice(2);
const songs = readFileSync(songsPath, 'utf8').split(/\r?\n/).filter(Boolean).map((line) => {
  const [, title, artists] = line.split('\t');
  return { title, artists: artists.split(';') };
});
const titlesByArtist = new Map();
for (const song of songs) for (const artist of song.artists) {
  if (!titlesByArtist.has(artist)) titlesByArtist.set(artist, []);
  titlesByArtist.get(artist).push(song.title);
}
const results = existsSync(outPath) ? JSON.parse(readFileSync(outPath, 'utf8')) : {};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function deezer(path) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    await sleep(250); // limit Deezera: 50 zapytań / 5 s
    try {
      const res = await fetch(`https://api.deezer.com/${path}`);
      const data = await res.json();
      if (data?.error?.code === 4) { await sleep(5000); continue; } // quota
      if (data?.error) return null;
      return data;
    } catch {
      await sleep(3000);
    }
  }
  return null;
}

const norm = (value) => value.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/ø/g, 'o').replace(/ł/g, 'l').replace(/đ/g, 'd').replace(/ß/g, 'ss').replace(/[^\p{L}\p{N}]+/gu, '');
const baseTitle = (value) => norm(value.replace(/\s*[([].*?[)\]]/g, '').replace(/\s+-\s+.*$/, ''));
const quote = (value) => value.replace(/"/g, ' ');
// Deezer zwraca zastępczą grafikę, gdy artysta nie ma zdjęcia (pusty hash w ścieżce).
const realPicture = (artist) => {
  const url = artist?.picture_xl || artist?.picture_big;
  return url && !/\/artist\/\/|\/images\/artist\/?\d*x/.test(url) ? url : null;
};

const names = Array.from(titlesByArtist.keys());
let done = 0;
for (const name of names) {
  done += 1;
  if (results[name]) continue;
  const key = norm(name);
  let found = null;
  const queries = titlesByArtist.get(name).slice(0, 2).flatMap((title) => [
    [title, `artist:"${quote(name)}" track:"${quote(title)}"`],
    [title, `${quote(name)} ${quote(title)}`],
  ]);
  for (const [title, q] of queries) {
    const data = await deezer(`search?limit=15&q=${encodeURIComponent(q)}`);
    for (const track of data?.data ?? []) {
      const titleOk = baseTitle(track.title) === baseTitle(title) || norm(track.title) === norm(title) || norm(track.title_short ?? '') === norm(title);
      if (!titleOk) continue;
      // Główny artysta utworu albo jeden z współwykonawców.
      let artist = norm(track.artist?.name ?? '') === key ? track.artist : null;
      if (!artist) {
        const full = await deezer(`track/${track.id}`);
        artist = (full?.contributors ?? []).find((item) => norm(item.name) === key) ?? null;
      }
      if (artist) { found = { id: artist.id, via: `utwór „${track.title}”` }; break; }
    }
    if (found) break;
  }
  let level = 'sure';
  if (!found) {
    // Po samej nazwie — tylko gdy jest dokładnie jeden artysta o tej nazwie (niepewne).
    const data = await deezer(`search/artist?limit=10&q=${encodeURIComponent(quote(name))}`);
    const exact = (data?.data ?? []).filter((artist) => norm(artist.name) === key);
    if (exact.length === 1) { found = { id: exact[0].id, via: 'sama nazwa (jedyny artysta o tej nazwie)' }; level = 'name-only'; }
    else if (exact.length > 1) { results[name] = { level: 'ambiguous', candidates: exact.map((artist) => ({ id: artist.id, fans: artist.nb_fan })) }; }
  }
  if (results[name]?.level === 'ambiguous') { /* zostawiamy do przejrzenia */ } else if (found) {
    const artist = await deezer(`artist/${found.id}`);
    const picture = realPicture(artist);
    results[name] = picture
      ? { level, url: picture, deezerId: found.id, deezerName: artist.name, via: found.via }
      : { level: 'no-picture', deezerId: found.id, via: found.via };
  } else {
    results[name] = { level: 'none' };
  }
  if (done % 25 === 0) {
    writeFileSync(outPath, JSON.stringify(results, null, 1));
    console.log(`${done}/${names.length}`);
  }
}
writeFileSync(outPath, JSON.stringify(results, null, 1));
const counts = Object.values(results).reduce((acc, item) => ({ ...acc, [item.level]: (acc[item.level] ?? 0) + 1 }), {});
console.log('Gotowe:', counts);
