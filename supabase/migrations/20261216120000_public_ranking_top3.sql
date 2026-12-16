-- Top 3 z osobistego rankingu edycji — do nagłówka strony uczestnika.
--
-- Rankingi (user_rankings / user_ranking_items) zostają prywatne. Ta funkcja ujawnia
-- wyłącznie trzy pierwsze pozycje rankingu edycji (scope = 'edition') i tylko dla
-- edycji z opublikowanymi wynikami. Zwraca ostatnią (wg numeru) taką edycję, dla
-- której użytkownik ma ranking.

create or replace function public.get_ranking_top3(p_user_id uuid)
returns table (edition_id bigint, edition_number integer, song_id bigint, "position" integer)
language sql
stable
security definer
set search_path = public
as $$
  with latest as (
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
  select l.edition_id, l.edition_number, i.song_id, i.position
  from latest l
  join public.user_ranking_items i on i.ranking_id = l.id
  where i.song_id is not null
  order by i.position
  limit 3;
$$;

revoke all on function public.get_ranking_top3(uuid) from public;
grant execute on function public.get_ranking_top3(uuid) to anon, authenticated;
