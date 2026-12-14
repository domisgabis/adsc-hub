// Kraj pochodzenia artystów z MusicBrainz, identyfikacja po nagraniach z bazy ADSC.
// Użycie: node country.mjs <songs.tsv> <results.json>
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const [songsPath, outPath] = process.argv.slice(2);
const UA = 'ADSC-Hub-artist-country/1.0 ( https://github.com/ )';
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
let last = 0;
async function mb(path) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const wait = last + 1100 - Date.now();
    if (wait > 0) await sleep(wait);
    last = Date.now();
    try {
      const res = await fetch(`https://musicbrainz.org/ws/2/${path}${path.includes('?') ? '&' : '?'}fmt=json`, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
      if (res.status === 503 || res.status === 429) { await sleep(3000); continue; }
      if (!res.ok) return null;
      return await res.json();
    } catch {
      await sleep(3000);
    }
  }
  return null;
}

const norm = (value) => value.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/ø/g, 'o').replace(/ł/g, 'l').replace(/đ/g, 'd').replace(/ß/g, 'ss').replace(/[^\p{L}\p{N}]+/gu, '');
const esc = (value) => value.replace(/([+\-&|!(){}[\]^"~*?:\\/])/g, '\\$1');
const baseTitle = (value) => norm(value.replace(/\s*[([].*?[)\]]/g, '').replace(/\s+-\s+.*$/, ''));

const areaCache = new Map();
/** Kod ISO kraju artysty: pole country albo kraj, w którym leży jego obszar. */
async function countryOf(mbid) {
  const artist = await mb(`artist/${mbid}?inc=aliases`);
  if (!artist) return null;
  if (artist.country) return { code: artist.country, name: artist.name, type: artist.type, disambiguation: artist.disambiguation ?? '' };
  const area = artist.area ?? artist['begin-area'];
  if (!area) return { code: null, name: artist.name, type: artist.type, disambiguation: artist.disambiguation ?? '' };
  const code = await areaCountry(area.id);
  return { code, name: artist.name, type: artist.type, disambiguation: artist.disambiguation ?? '', viaArea: area.name };
}
async function areaCountry(areaId, depth = 0) {
  if (areaCache.has(areaId)) return areaCache.get(areaId);
  if (depth > 4) return null;
  const area = await mb(`area/${areaId}?inc=area-rels`);
  let code = area?.['iso-3166-1-codes']?.[0] ?? null;
  if (!code && area) {
    const parent = (area.relations ?? []).find((rel) => rel.type === 'part of' && rel.direction === 'backward');
    if (parent?.area?.id) code = await areaCountry(parent.area.id, depth + 1);
  }
  areaCache.set(areaId, code);
  return code;
}

const names = Array.from(titlesByArtist.keys());
let done = 0;
for (const name of names) {
  done += 1;
  if (results[name] && results[name].level !== 'error') continue;
  const key = norm(name);
  let found = null;
  // 1) Po nagraniu: tytuł piosenki z bazy + nazwa artysty.
  for (const title of titlesByArtist.get(name).slice(0, 2)) {
    const data = await mb(`recording?limit=15&query=${encodeURIComponent(`recording:"${esc(title)}" AND artist:"${esc(name)}"`)}`);
    for (const recording of data?.recordings ?? []) {
      if (baseTitle(recording.title) !== baseTitle(title) && norm(recording.title) !== norm(title)) continue;
      const credit = (recording['artist-credit'] ?? []).find((item) => norm(item.artist?.name ?? '') === key || norm(item.name ?? '') === key);
      if (credit) { found = { mbid: credit.artist.id, via: `nagranie „${recording.title}”` }; break; }
    }
    if (found) break;
  }
  let level = found ? 'sure' : 'none';
  // 2) Po samej nazwie — tylko jednoznaczne trafienie (niepewne).
  if (!found) {
    const data = await mb(`artist?limit=10&query=${encodeURIComponent(`artist:"${esc(name)}"`)}`);
    const exact = (data?.artists ?? []).filter((artist) => norm(artist.name) === key || (artist.aliases ?? []).some((alias) => norm(alias.name) === key));
    if (exact.length === 1) { found = { mbid: exact[0].id, via: 'sama nazwa (jedyny artysta o tej nazwie)' }; level = 'name-only'; }
    else if (exact.length > 1) level = 'ambiguous';
  }
  if (found) {
    const info = await countryOf(found.mbid);
    results[name] = info?.code ? { level, code: info.code, mbid: found.mbid, via: found.via, mbName: info.name, type: info.type, note: info.disambiguation, viaArea: info.viaArea }
      : { level: 'no-country', mbid: found.mbid, via: found.via, prev: level };
  } else {
    results[name] = { level };
  }
  if (done % 20 === 0) {
    writeFileSync(outPath, JSON.stringify(results, null, 1));
    console.log(`${done}/${names.length}`);
  }
}
writeFileSync(outPath, JSON.stringify(results, null, 1));
const counts = Object.values(results).reduce((acc, item) => ({ ...acc, [item.level]: (acc[item.level] ?? 0) + 1 }), {});
console.log('Gotowe:', counts);
