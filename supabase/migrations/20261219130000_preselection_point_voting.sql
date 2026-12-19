-- Preselekcje głosowane w hubie działają jak heat: organizator ustala skalę
-- punktów (np. 3, 2, 1), a każdy chętny układa ranking kandydatek i oddaje z
-- niego głos. Głos jest zamrożony; wynik to suma punktów, remisy rozstrzyga
-- liczba najwyższych not (potem kolejnych), a na końcu wybór organizatora.

-- ---------------------------------------------------------------------------
-- Skala punktów
-- ---------------------------------------------------------------------------

alter table public.submissions add column preselection_points integer[];

comment on column public.submissions.preselection_points is
  'Skala punktów głosowania w hubie: punkty za 1., 2., ... miejsce w rankingu głosującego.';

alter table public.submissions drop constraint submissions_preselection_fields;
alter table public.submissions add constraint submissions_preselection_fields check (
  kind = 'preselection'
  or (preselection_mode is null and preselection_closed_at is null
      and preselection_voting_closes_at is null and preselection_points is null)
);
alter table public.submissions add constraint submissions_preselection_points_valid check (
  preselection_points is null
  or (cardinality(preselection_points) between 1 and 50
      and array_position(preselection_points, null) is null
      and 0 <= all (preselection_points))
);

-- Uczestnik nie ustawia skali bezpośrednio — tylko przez set_preselection_mode.
create or replace function private.guard_submissions()
returns trigger
language plpgsql
set search_path to ''
as $function$
declare
  v_uid uuid := (select auth.uid());
  v_edition public.editions%rowtype;
  v_profile public.profiles%rowtype;
begin
  if current_user not in ('authenticated', 'anon') or (select private.is_deputy_or_admin()) then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if old.status in ('accepted', 'rejected') then
      raise exception 'Zgłoszenie zostało już rozpatrzone — zmiany są możliwe tylko przez organizatorów.' using errcode = '42501';
    end if;
    if new.edition_id <> old.edition_id or new.user_id is distinct from old.user_id then
      raise exception 'Nie można przenieść zgłoszenia.' using errcode = '42501';
    end if;
    if old.kind = 'preselection_winner' then
      if new.status <> 'withdrawn' then
        raise exception 'Zgłoszenie zwycięzcy preselekcji można tylko wycofać.' using errcode = '42501';
      end if;
      new := old;
      new.status := 'withdrawn';
      new.submitted_at := null;
      return new;
    end if;
  end if;

  if new.kind = 'preselection_winner' then
    raise exception 'Zwycięzcę preselekcji zgłasza się przyciskiem „Zgłoś zwycięzcę preselekcji”.' using errcode = '42501';
  end if;

  select * into v_edition from public.editions where id = new.edition_id;
  select * into v_profile from public.profiles where id = v_uid;
  if v_edition.id is null then
    raise exception 'Nie znaleziono edycji.';
  end if;
  if v_edition.status <> 'submissions_open'
     or (v_edition.submissions_opens_at is not null and now() < v_edition.submissions_opens_at)
     or (v_edition.submissions_closes_at is not null and now() > v_edition.submissions_closes_at) then
    raise exception 'Przyjmowanie zgłoszeń w tej edycji jest zamknięte.' using errcode = '42501';
  end if;
  if v_profile.country_id is null then
    raise exception 'Twój profil nie ma przypisanego kraju.' using errcode = '42501';
  end if;
  if private.is_banned_for(v_uid, v_edition.edition_number) then
    raise exception 'Ban obejmuje tę edycję.' using errcode = '42501';
  end if;
  if new.status not in ('draft', 'submitted', 'withdrawn') then
    raise exception 'Niedozwolony status zgłoszenia.' using errcode = '42501';
  end if;

  new.country_id := v_profile.country_id;
  new.parent_submission_id := null;
  new.preselection_mode := null;
  new.preselection_closed_at := null;
  new.preselection_voting_closes_at := null;
  new.preselection_points := null;
  new.entry_id := null;
  new.reviewed_by := null;
  new.reviewed_at := null;
  if new.kind <> 'preselection' then
    new.preselection_name := null;
  end if;
  if tg_op = 'INSERT' then
    new.user_id := v_uid;
    new.created_at := now();
    new.submitted_at := case when new.status = 'submitted' then now() end;
  else
    new.created_at := old.created_at;
    new.submitted_at := case
      when new.status <> 'submitted' then null
      when old.status = 'submitted' then old.submitted_at
      else now()
    end;
  end if;
  return new;
end;
$function$;

-- ---------------------------------------------------------------------------
-- Głosy: wiele pozycji na głosującego, punkty ze skali
-- ---------------------------------------------------------------------------

alter table public.preselection_votes drop constraint preselection_votes_points_check;
alter table public.preselection_votes drop constraint preselection_votes_submission_id_voter_user_id_key;
alter table public.preselection_votes add column rank_position integer not null check (rank_position >= 1);
alter table public.preselection_votes add column voter_country_id smallint references public.countries(id);
alter table public.preselection_votes add constraint preselection_votes_points_check check (points >= 0);
alter table public.preselection_votes add constraint preselection_votes_song_once unique (submission_id, voter_user_id, submission_song_id);
alter table public.preselection_votes add constraint preselection_votes_rank_once unique (submission_id, voter_user_id, rank_position);
create index if not exists preselection_votes_song_idx on public.preselection_votes (submission_song_id);

comment on column public.preselection_votes.voter_country_id is 'Kraj głosującego w chwili oddania głosu (flaga w macierzy).';

-- Głos oddaje się wyłącznie przez submit_preselection_vote_from_ranking i nie można go zmienić.
drop policy if exists preselection_votes_insert_own on public.preselection_votes;
drop policy if exists preselection_votes_delete_own on public.preselection_votes;

-- ---------------------------------------------------------------------------
-- Wybór sposobu i skali
-- ---------------------------------------------------------------------------

drop function if exists public.set_preselection_mode(bigint, public.preselection_mode_enum);

create or replace function public.set_preselection_mode(
  p_submission_id bigint,
  p_mode public.preselection_mode_enum,
  p_points integer[] default null
)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_s public.submissions%rowtype;
  v_default timestamptz;
  v_candidates int;
  v_points integer[];
  v_candidate bigint;
begin
  select * into v_s from public.submissions where id = p_submission_id for update;
  if v_s.id is null or (v_s.user_id is distinct from (select auth.uid()) and not private.is_deputy_or_admin()) then
    raise exception 'Brak uprawnień.' using errcode = '42501';
  end if;
  if v_s.kind <> 'preselection' or v_s.status <> 'accepted' then
    raise exception 'Sposób przeprowadzenia wybiera się dla zaakceptowanej preselekcji.';
  end if;
  if v_s.preselection_closed_at is not null then
    raise exception 'Preselekcja jest już zamknięta.';
  end if;

  if p_mode = 'hub' then
    select count(*) into v_candidates from public.submission_songs
    where submission_id = v_s.id and song_role = 'preselection_candidate';
    v_points := coalesce(
      p_points,
      v_s.preselection_points,
      (select array_agg(p order by o) from unnest(array[12, 10, 8, 7, 6, 5, 4, 3, 2, 1]) with ordinality as t(p, o)
       where o <= greatest(1, least(10, v_candidates)))
    );
    if cardinality(v_points) not between 1 and 50 or array_position(v_points, null) is not null or not (0 <= all (v_points)) then
      raise exception 'Skala punktów musi mieć od 1 do 50 nieujemnych wartości.';
    end if;
    if not (0 < any (v_points)) then
      raise exception 'Skala punktów musi przyznawać jakieś punkty.';
    end if;
    if v_points is distinct from v_s.preselection_points
       and exists (select 1 from public.preselection_votes where submission_id = v_s.id) then
      raise exception 'Skali punktów nie można zmienić po oddaniu pierwszego głosu.';
    end if;
    -- Kandydatki dostają piosenki w bazie od razu — są potrzebne do rankingu głosujących.
    for v_candidate in
      select id from public.submission_songs
      where submission_id = v_s.id and song_role = 'preselection_candidate' and song_id is null
    loop
      perform private.song_from_submission_song(v_candidate, null, 'preselection_candidate', false);
    end loop;
  else
    delete from public.preselection_votes where submission_id = v_s.id;
    v_points := null;
  end if;

  select e.submissions_closes_at into v_default from public.editions e where e.id = v_s.edition_id;
  update public.submissions
  set preselection_mode = p_mode,
      preselection_points = v_points,
      preselection_voting_closes_at = coalesce(
        preselection_voting_closes_at,
        case when v_default > now() then v_default end
      )
  where id = v_s.id;
end;
$function$;

revoke all on function public.set_preselection_mode(bigint, public.preselection_mode_enum, integer[]) from public, anon;
grant execute on function public.set_preselection_mode(bigint, public.preselection_mode_enum, integer[]) to authenticated;

-- ---------------------------------------------------------------------------
-- Oddanie głosu z rankingu
-- ---------------------------------------------------------------------------

create or replace function public.submit_preselection_vote_from_ranking(p_submission_id bigint)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := (select auth.uid());
  v_profile public.profiles%rowtype;
  v_s public.submissions%rowtype;
  v_edition public.editions%rowtype;
  v_ranking_id bigint;
  v_expected int;
  v_ranked int;
  v_rank int := 0;
  v_item record;
begin
  if v_uid is null then
    raise exception 'Musisz być zalogowany, aby oddać głos.';
  end if;
  select * into v_profile from public.profiles where id = v_uid;
  if v_profile.country_id is null then
    raise exception 'Konto nie ma przypisanego kraju.';
  end if;

  select * into v_s from public.submissions where id = p_submission_id;
  if v_s.id is null or v_s.kind <> 'preselection' or v_s.status <> 'accepted' then
    raise exception 'Nie znaleziono preselekcji.';
  end if;
  if v_s.preselection_mode is distinct from 'hub' or v_s.preselection_points is null then
    raise exception 'Ta preselekcja nie jest głosowana w hubie.';
  end if;
  if v_s.preselection_closed_at is not null
     or (v_s.preselection_voting_closes_at is not null and now() > v_s.preselection_voting_closes_at) then
    raise exception 'Głosowanie w tej preselekcji jest zamknięte.';
  end if;

  select * into v_edition from public.editions where id = v_s.edition_id;
  if private.is_banned_for(v_uid, v_edition.edition_number) then
    raise exception 'Ban obejmuje tę edycję — nie możesz głosować.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':preselection:' || p_submission_id::text, 0));
  if exists (select 1 from public.preselection_votes where submission_id = v_s.id and voter_user_id = v_uid) then
    raise exception 'Głos w tej preselekcji został już oddany i nie można go zmienić.';
  end if;

  select ur.id into v_ranking_id
  from public.user_rankings ur
  where ur.user_id = v_uid and ur.edition_id = v_s.edition_id
    and ur.scope = 'preselection' and ur.submission_id = v_s.id;
  if v_ranking_id is null then
    raise exception 'Brak zapisanego rankingu tej preselekcji.';
  end if;

  select count(*) into v_expected from public.submission_songs
  where submission_id = v_s.id and song_role = 'preselection_candidate';
  select count(distinct ss.id) into v_ranked
  from public.user_ranking_items uri
  join public.submission_songs ss on ss.song_id = uri.song_id
  where uri.ranking_id = v_ranking_id and ss.submission_id = v_s.id and ss.song_role = 'preselection_candidate';
  if v_expected < 2 or v_ranked <> v_expected then
    raise exception 'Ranking jest niekompletny lub nieaktualny — zapisz go ponownie i spróbuj jeszcze raz.';
  end if;

  for v_item in
    select x.id
    from (
      select distinct on (ss.id) ss.id, uri.position
      from public.user_ranking_items uri
      join public.submission_songs ss on ss.song_id = uri.song_id
      where uri.ranking_id = v_ranking_id and ss.submission_id = v_s.id and ss.song_role = 'preselection_candidate'
      order by ss.id, uri.position
    ) x
    order by x.position
  loop
    v_rank := v_rank + 1;
    insert into public.preselection_votes (submission_id, submission_song_id, voter_user_id, voter_country_id, rank_position, points)
    values (v_s.id, v_item.id, v_uid, v_profile.country_id, v_rank, coalesce(v_s.preselection_points[v_rank], 0));
  end loop;
end;
$function$;

revoke all on function public.submit_preselection_vote_from_ranking(bigint) from public, anon;
grant execute on function public.submit_preselection_vote_from_ranking(bigint) to authenticated;

-- ---------------------------------------------------------------------------
-- Zamknięcie: suma punktów, remis — liczba najwyższych not, potem wybór organizatora
-- ---------------------------------------------------------------------------

create or replace function public.close_preselection(p_submission_id bigint, p_results jsonb default null, p_winner bigint default null)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_s public.submissions%rowtype;
  v_candidate bigint;
  v_leaders int;
begin
  select * into v_s from public.submissions where id = p_submission_id for update;
  if v_s.id is null or (v_s.user_id is distinct from (select auth.uid()) and not private.is_deputy_or_admin()) then
    raise exception 'Brak uprawnień.' using errcode = '42501';
  end if;
  if v_s.kind <> 'preselection' or v_s.status <> 'accepted' then
    raise exception 'Można zamknąć tylko zaakceptowaną preselekcję.';
  end if;
  if v_s.preselection_closed_at is not null then
    raise exception 'Preselekcja jest już zamknięta.';
  end if;
  if v_s.preselection_mode is null then
    raise exception 'Najpierw wybierz sposób przeprowadzenia preselekcji.';
  end if;
  if (select count(*) from public.submission_songs where submission_id = v_s.id and song_role = 'preselection_candidate') < 2 then
    raise exception 'Preselekcja wymaga co najmniej dwóch kandydatek.';
  end if;

  if v_s.preselection_mode = 'hub' then
    with tally as (
      select ss.id,
             coalesce((select sum(pv.points) from public.preselection_votes pv where pv.submission_song_id = ss.id), 0) as points,
             -- Liczba głosów na 1. miejscu, potem na 2. itd. — porównywana leksykograficznie.
             array(
               select (select count(*) from public.preselection_votes pv
                       where pv.submission_song_id = ss.id and pv.rank_position = r)
               from generate_series(1, greatest(1, cardinality(v_s.preselection_points))) r
               order by r
             ) as counts
      from public.submission_songs ss
      where ss.submission_id = v_s.id and ss.song_role = 'preselection_candidate'
    ), ranked as (
      select id, points, rank() over (order by points desc, counts desc, (id = p_winner) desc) as place from tally
    )
    update public.submission_songs ss
    set preselection_points = ranked.points, preselection_place = ranked.place
    from ranked where ranked.id = ss.id;
  else
    if p_results is null or jsonb_typeof(p_results) <> 'array' then
      raise exception 'Podaj wyniki preselekcji.';
    end if;
    update public.submission_songs ss
    set preselection_place = (r->>'place')::int,
        preselection_points = nullif(r->>'points', '')::numeric
    from jsonb_array_elements(p_results) r
    where ss.submission_id = v_s.id
      and ss.song_role = 'preselection_candidate'
      and ss.id = (r->>'id')::bigint;
    if exists (select 1 from public.submission_songs
               where submission_id = v_s.id and song_role = 'preselection_candidate' and preselection_place is null) then
      raise exception 'Każda kandydatka musi mieć miejsce.';
    end if;
  end if;

  select count(*) into v_leaders from public.submission_songs
  where submission_id = v_s.id and song_role = 'preselection_candidate' and preselection_place = 1;
  if v_leaders <> 1 then
    raise exception 'Dokładnie jedna kandydatka musi zająć 1. miejsce%.',
      case when v_s.preselection_mode = 'hub' then ' — przy remisie wskaż zwycięzcę' else '' end;
  end if;

  for v_candidate in
    select id from public.submission_songs
    where submission_id = v_s.id and song_role = 'preselection_candidate' and song_id is null
  loop
    perform private.song_from_submission_song(v_candidate, null, 'preselection_candidate', false);
  end loop;

  update public.submissions set preselection_closed_at = now() where id = v_s.id;
end;
$function$;

-- Cofnięcie akceptacji czyści też skalę.
create or replace function public.review_submission(p_submission_id bigint, p_status public.entry_status_enum)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_s public.submissions%rowtype;
  v_song bigint;
begin
  if not private.is_deputy_or_admin() then
    raise exception 'Brak uprawnień.' using errcode = '42501';
  end if;
  if p_status not in ('accepted', 'rejected', 'submitted') then
    raise exception 'Niedozwolony status.';
  end if;
  select * into v_s from public.submissions where id = p_submission_id for update;
  if v_s.id is null then
    raise exception 'Nie znaleziono zgłoszenia.';
  end if;
  if v_s.status = p_status then
    return;
  end if;

  if v_s.status = 'accepted' then
    if v_s.kind = 'preselection' then
      if v_s.preselection_closed_at is not null then
        raise exception 'Preselekcja jest już zamknięta — nie można cofnąć akceptacji.';
      end if;
      delete from public.preselection_votes where submission_id = v_s.id;
      update public.submissions
      set preselection_mode = null, preselection_voting_closes_at = null, preselection_points = null
      where id = v_s.id;
    elsif v_s.entry_id is not null then
      for v_song in select id from public.entry_songs where entry_id = v_s.entry_id loop
        perform private.release_entry_song(v_song);
      end loop;
      delete from public.entries where id = v_s.entry_id;
    end if;
  end if;

  update public.submissions
  set status = p_status,
      entry_id = case when p_status = 'accepted' then entry_id end,
      reviewed_by = case when p_status = 'submitted' then null else (select auth.uid()) end,
      reviewed_at = case when p_status = 'submitted' then null else now() end
  where id = v_s.id;

  if p_status = 'accepted' and v_s.kind in ('internal', 'preselection_winner') then
    perform private.create_entry_from_submission(v_s.id);
  end if;
end;
$function$;
