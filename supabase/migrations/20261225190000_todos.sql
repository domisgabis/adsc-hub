-- Lista „Do zrobienia”. Rodzaje zadań (todo_types) konfiguruje admin, a uczestnik
-- wybiera, które chce dostawać (todo_preferences), i może usunąć pojedyncze
-- zadanie (todo_dismissals). Samych zadań nie zapisujemy: get_my_todos() wylicza
-- je z aktualnego stanu edycji, więc wykonane i przedawnione znikają same,
-- a zmiana harmonogramu nie zostawia nieaktualnych wpisów.

create table public.todo_types (
  id bigint generated always as identity primary key,
  -- Reguła: kto dostaje zadanie i kiedy jest wykonane (obsługuje ją get_my_todos).
  rule text not null check (rule in (
    'submission', 'close_preselection', 'preselection_winner', 'preselection_vote',
    'heat_vote', 'final_vote', 'heat_odds', 'final_odds', 'manual')),
  -- Nazwa rodzaju w ustawieniach profilu.
  name text not null check (btrim(name) <> '' and char_length(name) <= 100),
  -- Treść na liście; znaczniki: {heat}, {rola}, {kraj}, {edycja}.
  title text not null check (btrim(title) <> '' and char_length(title) <= 150),
  -- Zakładka edycji, adres w aplikacji (/...) albo link https.
  target text not null check (
    target in ('start', 'submit', 'preselections', 'ranking', 'heats', 'final', 'bookmaker', 'awards')
    or target ~ '^/([^/]|$)' or target ~ '^https://'),
  from_stage public.edition_status_enum not null,
  until_stage public.edition_status_enum not null,
  default_on boolean not null default true,
  enabled boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  constraint todo_types_stages_check check (
    from_stage <= until_stage and from_stage >= 'submissions_open' and until_stage <= 'final_show')
);

create table public.todo_preferences (
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  todo_type_id bigint not null references public.todo_types(id) on delete cascade,
  enabled boolean not null,
  primary key (user_id, todo_type_id)
);
create index todo_preferences_type_idx on public.todo_preferences (todo_type_id);

create table public.todo_dismissals (
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  todo_type_id bigint not null references public.todo_types(id) on delete cascade,
  edition_id bigint not null references public.editions(id) on delete cascade,
  -- Heat albo preselekcje, których dotyczy zadanie; 0 = cała edycja.
  ref_id bigint not null default 0,
  created_at timestamptz not null default now(),
  primary key (user_id, todo_type_id, edition_id, ref_id)
);
create index todo_dismissals_type_idx on public.todo_dismissals (todo_type_id);
create index todo_dismissals_edition_idx on public.todo_dismissals (edition_id);

alter table public.todo_types enable row level security;
alter table public.todo_preferences enable row level security;
alter table public.todo_dismissals enable row level security;

revoke all on public.todo_types, public.todo_preferences, public.todo_dismissals from anon, authenticated;
grant select, insert, update, delete on public.todo_types, public.todo_preferences, public.todo_dismissals to authenticated;

create policy todo_types_select on public.todo_types for select to authenticated using (true);
create policy todo_types_insert on public.todo_types for insert to authenticated with check ((select private.is_admin()));
create policy todo_types_update on public.todo_types for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy todo_types_delete on public.todo_types for delete to authenticated using ((select private.is_admin()));

create policy todo_preferences_own on public.todo_preferences for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy todo_dismissals_own on public.todo_dismissals for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

insert into public.todo_types (sort_order, rule, name, title, target, from_stage, until_stage, default_on) values
  (10, 'submission', 'Wyślij zgłoszenie', 'Wyślij zgłoszenie do {edycja}', 'submit', 'submissions_open', 'submissions_open', true),
  (20, 'close_preselection', 'Zakończ preselekcje', 'Zakończ swoje preselekcje', 'submit', 'submissions_open', 'submissions_review', true),
  (30, 'preselection_winner', 'Zgłoś zwycięzcę preselekcji', 'Zgłoś zwycięzcę swoich preselekcji', 'submit', 'submissions_open', 'submissions_review', true),
  (40, 'preselection_vote', 'Zagłosuj w preselekcjach', 'Zagłosuj w preselekcjach — {kraj}', 'preselections', 'submissions_open', 'submissions_review', false),
  (50, 'heat_vote', 'Oddaj głos w heacie (jury/rotw)', 'Oddaj głos — {heat} ({rola})', 'heats', 'heats_voting', 'heats_voting', true),
  (60, 'heat_odds', 'Wypełnij oddsy dla heatów', 'Wypełnij oddsy — {heat}', 'bookmaker', 'submissions_review', 'heats_voting', true),
  (70, 'final_vote', 'Oddaj głos w finale (jury/tele)', 'Oddaj głos w finale ({rola})', 'final', 'final_voting', 'final_voting', true),
  (80, 'final_odds', 'Wypełnij oddsy dla finału', 'Wypełnij oddsy — finał', 'bookmaker', 'heats_show', 'final_voting', true);

-- Zadania zalogowanego użytkownika. SECURITY DEFINER, bo korzysta z funkcji
-- private.*; zwraca wyłącznie dane dotyczące auth.uid().
create function public.get_my_todos()
returns table (
  todo_type_id bigint, edition_id bigint, edition_number int, ref_id bigint,
  rule text, title text, target text, deadline timestamptz
)
language sql stable security definer set search_path = '' as $$
  with me as (
    select p.id, p.country_id from public.profiles p where p.id = (select auth.uid())
  ), active as (
    -- Rodzaje, które użytkownik dostaje, w edycjach będących na właściwym etapie.
    select t.*, e.id as e_id, e.edition_number as e_number, e.host_user_id,
           e.bookmaker_open and not e.bookmaker_published as odds_open,
           me.id as uid, me.country_id,
           -- Koniec etapu until_stage = najbliższy zaplanowany kamień milowy po nim.
           least(
             case when t.until_stage < 'submissions_review' then e.submissions_closes_at end,
             case when t.until_stage < 'heats_voting' then e.heats_voting_opens_at end,
             case when t.until_stage < 'heats_closed' then e.heats_voting_closes_at end,
             case when t.until_stage < 'heats_show' then e.heats_show_at end,
             case when t.until_stage < 'final_voting' then e.final_voting_opens_at end,
             case when t.until_stage < 'final_closed' then e.final_voting_closes_at end,
             case when t.until_stage < 'final_show' then e.final_show_at end,
             e.results_published_at
           ) as stage_ends_at
    from me
    cross join public.todo_types t
    join public.editions e on e.status between t.from_stage and t.until_stage
    left join public.todo_preferences pr on pr.user_id = me.id and pr.todo_type_id = t.id
    where t.enabled
      and coalesce(pr.enabled, t.default_on)
      and not private.is_banned_for(me.id, e.edition_number::int)
  ), todo as (
    select a.*, 0::bigint as r_id, null::text as heat, null::text as rola, null::text as kraj, a.stage_ends_at as due
    from active a
    where a.rule = 'manual'
       or (a.rule = 'submission' and a.country_id is not null and not exists (
             select 1 from public.submissions s
             where s.edition_id = a.e_id and s.user_id = a.uid and s.kind <> 'preselection_winner'
               and s.status in ('submitted', 'accepted')))

    union all
    -- Własne preselekcje: najpierw zakończenie, potem zgłoszenie zwycięzcy.
    -- Po terminie preselekcji zadanie zostaje (trzeba je zamknąć) z terminem końca etapu.
    select a.*, s.id, null, null, null,
           case when a.rule = 'close_preselection' and s.preselection_voting_closes_at > now()
             then least(s.preselection_voting_closes_at, a.stage_ends_at) else a.stage_ends_at end
    from active a
    join public.submissions s on s.edition_id = a.e_id and s.user_id = a.uid
      and s.kind = 'preselection' and s.status = 'accepted'
    where (a.rule = 'close_preselection' and s.preselection_closed_at is null)
       or (a.rule = 'preselection_winner' and s.preselection_closed_at is not null and not exists (
             select 1 from public.submissions w
             where w.parent_submission_id = s.id and w.status in ('submitted', 'accepted')))

    union all
    select a.*, s.id, null, null, c.name::text, least(s.preselection_voting_closes_at, a.stage_ends_at)
    from active a
    join public.submissions s on s.edition_id = a.e_id and s.kind = 'preselection' and s.status = 'accepted'
      and s.preselection_mode = 'hub' and s.preselection_closed_at is null
    join public.countries c on c.id = s.country_id
    where a.rule = 'preselection_vote' and a.country_id is not null
      and not exists (select 1 from public.preselection_votes v where v.submission_id = s.id and v.voter_user_id = a.uid)

    union all
    -- Rola jak w submit_vote_from_ranking.
    select a.*, h.id, h.name::text,
           case
             when exists (select 1 from private.heat_entries(h.id) en where en.user_id = a.uid) then 'jury'
             when h.is_final then 'tele'
             when a.host_user_id = a.uid then 'jury'
             else 'rotw'
           end, null, a.stage_ends_at
    from active a
    join public.heats h on h.edition_id = a.e_id and h.voting_open
      and h.is_final = (a.rule = 'final_vote')
    where a.rule in ('heat_vote', 'final_vote') and a.country_id is not null
      and not exists (select 1 from public.votes v where v.heat_id = h.id and v.voter_user_id = a.uid)
      and exists (select 1 from private.heat_entries(h.id) en where en.user_id <> a.uid)

    union all
    -- Oddsy są gotowe, gdy każdy kraj heatu/finału ma wpisany typ.
    select a.*, h.id, h.name::text, null, null, a.stage_ends_at
    from active a
    join public.heats h on h.edition_id = a.e_id and h.is_final = (a.rule = 'final_odds')
    where a.rule in ('heat_odds', 'final_odds') and a.odds_open
      and exists (
        select 1 from private.heat_entries(h.id) en
        where not exists (
          select 1 from public.bookmaker_odds o
          where o.edition_id = a.e_id and o.voter_user_id = a.uid and o.entry_id = en.id
            and o.market_type = case when h.is_final then 'to_win_edition' else 'to_qualify_final' end::public.bookmaker_market_type_enum))
  )
  select t.id, t.e_id, t.e_number::int, t.r_id, t.rule,
         replace(replace(replace(replace(t.title,
           '{heat}', coalesce(t.heat, '')), '{rola}', coalesce(t.rola, '')),
           '{kraj}', coalesce(t.kraj, '')), '{edycja}', 'ADSC ' || to_char(t.e_number, 'FM9900')),
         t.target, t.due
  from todo t
  where (t.due is null or t.due > now())
    and not exists (
      select 1 from public.todo_dismissals d
      where d.user_id = t.uid and d.todo_type_id = t.id and d.edition_id = t.e_id and d.ref_id = t.r_id)
  order by t.due nulls last, t.sort_order, t.r_id;
$$;

revoke all on function public.get_my_todos() from public, anon;
grant execute on function public.get_my_todos() to authenticated;

notify pgrst, 'reload schema';
