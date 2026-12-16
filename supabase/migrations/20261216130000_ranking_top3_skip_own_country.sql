-- Top 3 z rankingu bez własnego kraju: pomija wpisy kraju użytkownika (i jego
-- własne zgłoszenia), a pozostałe numeruje od nowa 1–3.

create or replace function public.get_ranking_top3(p_user_id uuid)
returns table (edition_id bigint, edition_number integer, song_id bigint, "position" integer)
language sql
stable
security definer
set search_path = public
as $$
  with me as (
    select p.country_id from public.profiles p where p.id = p_user_id
  ), latest as (
    select r.id, e.id as edition_id, e.edition_number
    from public.user_rankings r
    join public.editions e on e.id = r.edition_id
    where r.user_id = p_user_id
      and r.scope = 'edition'
      and r.heat_id is null
      and (e.status = 'results_published' or exists (
        select 1 from public.heats h where h.edition_id = e.id and h.is_final and h.results_published
      ))
      and exists (select 1 from public.user_ranking_items i where i.ranking_id = r.id)
    order by e.edition_number desc, r.updated_at desc
    limit 1
  )
  select l.edition_id, l.edition_number, i.song_id,
         (row_number() over (order by i.position))::integer as "position"
  from latest l
  join public.user_ranking_items i on i.ranking_id = l.id
  join public.entry_songs s on s.id = i.song_id
  join public.entries en on en.id = s.entry_id
  where en.country_id is distinct from (select country_id from me)
    and en.user_id is distinct from p_user_id
  order by i.position
  limit 3;
$$;
