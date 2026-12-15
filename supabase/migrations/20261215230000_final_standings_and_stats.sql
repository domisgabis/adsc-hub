-- Wyniki finałów jako widok + gotowe zestawienia na stronie Statystyki.
--
-- final_standings odtwarza liczenie z aplikacji (lib/results.ts → computeHeatStandings
-- dla finału): suma punktów jury (heat/host/final jury) i televote, bez punktów
-- wyzerowanych za DSQ; wpisy z DSQ/DNF mają 0 i są na końcu. Remisy: televote,
-- potem liczba 12-tek, 10-tek itd. Uwzględnia tylko finały z opublikowanymi wynikami.
-- security_invoker = true → widok respektuje RLS oglądającego (głosy są czytelne
-- dla wszystkich dopiero po publikacji).

create or replace view public.final_standings
with (security_invoker = true) as
with fin as (
  select h.id as heat_id, h.edition_id, e.edition_number
  from public.heats h
  join public.editions e on e.id = h.edition_id
  where h.is_final and (h.results_published or e.status = 'results_published')
), fe as (
  select en.id as entry_id, en.edition_id, fin.edition_number, fin.heat_id, en.country_id, en.user_id,
         en.is_host_entry, (en.is_dsq or en.is_dnf) as excluded
  from public.entries en
  join fin on fin.edition_id = en.edition_id
  where en.status = 'accepted' and (en.qualified_to_final or en.is_host_entry)
), pts as (
  select es.entry_id, v.vote_bucket, vi.points_awarded as p
  from fin
  join public.votes v on v.heat_id = fin.heat_id
  join public.vote_items vi on vi.vote_id = v.id
  join public.entry_songs es on es.id = vi.song_id
  where not vi.zeroed_by_dsq and vi.points_awarded > 0
    and v.vote_bucket in ('heat_jury', 'host_jury', 'final_jury', 'final_tele')
), agg as (
  select fe.*,
    case when fe.excluded then 0 else coalesce(sum(p.p) filter (where p.vote_bucket <> 'final_tele'), 0) end::int as jury_points,
    case when fe.excluded then 0 else coalesce(sum(p.p) filter (where p.vote_bucket = 'final_tele'), 0) end::int as tele_points,
    case when fe.excluded then 0 else coalesce(sum(p.p), 0) end::int as total_points,
    case when fe.excluded then 0 else count(*) filter (where p.p = 12) end::int as twelves,
    case when fe.excluded then array[]::int[]
      else array(select count(p2.p)::int from generate_series(12, 1, -1) n
                 left join pts p2 on p2.entry_id = fe.entry_id and p2.p = n
                 group by n order by n desc) end as point_counts
  from fe
  left join pts p on p.entry_id = fe.entry_id
  group by fe.entry_id, fe.edition_id, fe.edition_number, fe.heat_id, fe.country_id, fe.user_id, fe.is_host_entry, fe.excluded
)
select
  agg.edition_id, agg.edition_number, agg.heat_id, agg.entry_id, agg.country_id, agg.user_id,
  agg.is_host_entry, agg.excluded, agg.jury_points, agg.tele_points, agg.total_points, agg.twelves,
  row_number() over (partition by agg.edition_id
                     order by agg.excluded, agg.total_points desc, agg.tele_points desc, agg.point_counts desc)::int as place,
  count(*) over (partition by agg.edition_id)::int as finalists,
  (select es.id from public.entry_songs es where es.entry_id = agg.entry_id
    order by es.is_approved_for_edition desc, (es.song_role = 'primary') desc, es.id limit 1) as song_id
from agg;

grant select on public.final_standings to authenticated;
revoke all on public.final_standings from anon;

-- Gotowe zestawienia (strona Statystyki). Kolumny nazwane po polsku — tak
-- wyświetla je tabela. Ponowne uruchomienie migracji aktualizuje treść.
insert into public.stat_queries (slug, title, description, sql_query, is_public) values
('master-adsc', 'Master ADSC',
 'Ranking uczestników wg sumy punktów zdobytych we wszystkich finałach.',
 $q$select row_number() over (order by sum(fs.total_points) desc, count(*) filter (where fs.place = 1) desc) as "#",
  c.name as "Kraj", coalesce(p.display_name, '—') as "Uczestnik",
  sum(fs.total_points)::int as "Punkty w finałach", count(*)::int as "Finały",
  round(avg(fs.total_points))::int as "Średnio na finał", min(fs.place) as "Najlepsze miejsce",
  count(*) filter (where fs.place = 1)::int as "Zwycięstwa"
from public.final_standings fs
join public.countries c on c.id = fs.country_id
left join public.profiles p on p.country_id = fs.country_id
group by c.name, p.display_name
order by 1$q$, true),

('winners-by-points', 'Zwycięzcy ADSC wg punktów',
 'Wszyscy zwycięzcy finałów, od najwyższej liczby punktów. Przewaga = różnica nad 2. miejscem.',
 $q$select row_number() over (order by w.total_points desc) as "#",
  'ADSC ' || lpad(w.edition_number::text, 2, '0') as "Edycja", c.name as "Kraj", coalesce(p.display_name, '—') as "Uczestnik",
  s.title as "Piosenka",
  (select string_agg(a.canonical_name, ', ' order by sa.artist_order) from public.song_artists sa join public.artists a on a.id = sa.artist_id where sa.song_id = w.song_id) as "Artyści",
  w.total_points as "Punkty", w.jury_points as "Jury", w.tele_points as "Tele",
  w.total_points - coalesce(second.total_points, 0) as "Przewaga"
from public.final_standings w
join public.countries c on c.id = w.country_id
left join public.profiles p on p.id = w.user_id
left join public.entry_songs s on s.id = w.song_id
left join public.final_standings second on second.edition_id = w.edition_id and second.place = 2
where w.place = 1
order by 1$q$, true),

('medal-table', 'Tabela medalowa',
 'Miejsca 1–3 w finałach. Kolejność: złota, srebra, brązy.',
 $q$select row_number() over (order by count(*) filter (where fs.place = 1) desc, count(*) filter (where fs.place = 2) desc, count(*) filter (where fs.place = 3) desc) as "#",
  c.name as "Kraj", coalesce(p.display_name, '—') as "Uczestnik",
  count(*) filter (where fs.place = 1)::int as "🥇", count(*) filter (where fs.place = 2)::int as "🥈",
  count(*) filter (where fs.place = 3)::int as "🥉", count(*)::int as "Razem podium"
from public.final_standings fs
join public.countries c on c.id = fs.country_id
left join public.profiles p on p.country_id = fs.country_id
where fs.place <= 3
group by c.name, p.display_name
order by 1$q$, true),

('top-final-songs', 'Najwyżej punktowane piosenki finałów',
 '25 piosenek z największą liczbą punktów w finale.',
 $q$select row_number() over (order by fs.total_points desc, fs.tele_points desc) as "#",
  s.title as "Piosenka",
  (select string_agg(a.canonical_name, ', ' order by sa.artist_order) from public.song_artists sa join public.artists a on a.id = sa.artist_id where sa.song_id = fs.song_id) as "Artyści",
  c.name as "Kraj", 'ADSC ' || lpad(fs.edition_number::text, 2, '0') as "Edycja",
  fs.place || '/' || fs.finalists as "Miejsce", fs.total_points as "Punkty", fs.jury_points as "Jury", fs.tele_points as "Tele"
from public.final_standings fs
join public.countries c on c.id = fs.country_id
left join public.entry_songs s on s.id = fs.song_id
where not fs.excluded
order by 1
limit 25$q$, true),

('douze-points', 'Najwięcej 12 punktów w finałach',
 'Ile razy kraj dostał maksymalną notę w finale (jury i televote).',
 $q$select row_number() over (order by sum(fs.twelves) desc, sum(fs.total_points) desc) as "#",
  c.name as "Kraj", coalesce(p.display_name, '—') as "Uczestnik",
  sum(fs.twelves)::int as "12 pkt", count(*)::int as "Finały",
  round(sum(fs.twelves)::numeric / count(*), 1) as "12 pkt na finał"
from public.final_standings fs
join public.countries c on c.id = fs.country_id
left join public.profiles p on p.country_id = fs.country_id
group by c.name, p.display_name
having sum(fs.twelves) > 0
order by 1$q$, true),

('qualification-rate', 'Skuteczność awansów',
 'Odsetek startów w heatach zakończonych awansem do finału (bez piosenek hosta, min. 3 starty).',
 $q$select row_number() over (order by count(*) filter (where e.qualified_to_final)::numeric / count(*) desc, count(*) desc) as "#",
  c.name as "Kraj", coalesce(p.display_name, '—') as "Uczestnik",
  count(*)::int as "Starty w heatach", count(*) filter (where e.qualified_to_final)::int as "Awanse",
  round(100.0 * count(*) filter (where e.qualified_to_final) / count(*))::int || '%' as "Skuteczność"
from public.entries e
join public.countries c on c.id = e.country_id
left join public.profiles p on p.country_id = e.country_id
where e.status = 'accepted' and not e.is_host_entry and e.qualified_to_final is not null
group by c.name, p.display_name
having count(*) >= 3
order by 1$q$, true),

('best-friends', 'Najlepsi przyjaciele',
 'Pary krajów: kto komu dał najwięcej punktów łącznie (heaty i finały, opublikowane wyniki).',
 $q$select row_number() over (order by sum(vi.points_awarded) desc) as "#",
  giver.name as "Dający", receiver.name as "Otrzymujący",
  sum(vi.points_awarded)::int as "Punkty", count(*) filter (where vi.points_awarded = 12)::int as "12 pkt",
  count(distinct h.edition_id)::int as "Edycje"
from public.votes v
join public.heats h on h.id = v.heat_id
join public.editions ed on ed.id = h.edition_id
join public.vote_items vi on vi.vote_id = v.id
join public.entry_songs es on es.id = vi.song_id
join public.entries en on en.id = es.entry_id
join public.countries giver on giver.id = v.voter_country_id
join public.countries receiver on receiver.id = en.country_id
where (h.results_published or ed.status = 'results_published')
  and not vi.zeroed_by_dsq and v.voter_country_id <> en.country_id
group by giver.name, receiver.name
order by 1
limit 30$q$, true),

('artists-most-starts', 'Najczęściej startujący artyści',
 'Artyści z największą liczbą piosenek w konkursie (zaakceptowane zgłoszenia).',
 $q$select row_number() over (order by count(distinct en.id) desc, a.canonical_name) as "#",
  a.canonical_name as "Artysta", count(distinct en.id)::int as "Starty",
  string_agg(distinct c.name, ', ') as "Kraje",
  string_agg('ADSC ' || lpad(ed.edition_number::text, 2, '0'), ', ' order by 'ADSC ' || lpad(ed.edition_number::text, 2, '0')) as "Edycje"
from public.artists a
join public.song_artists sa on sa.artist_id = a.id
join public.entry_songs es on es.id = sa.song_id and es.is_approved_for_edition
join public.entries en on en.id = es.entry_id and en.status = 'accepted'
join public.editions ed on ed.id = en.edition_id
join public.countries c on c.id = en.country_id
group by a.id, a.canonical_name
having count(distinct en.id) >= 2
order by 1$q$, true)
on conflict (slug) do update
  set title = excluded.title, description = excluded.description,
      sql_query = excluded.sql_query, is_public = excluded.is_public, updated_at = now();
