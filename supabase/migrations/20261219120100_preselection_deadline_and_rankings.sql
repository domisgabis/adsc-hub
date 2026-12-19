-- ---------------------------------------------------------------------------
-- 1. Termin preselekcji
-- ---------------------------------------------------------------------------
-- Do kiedy trwa preselekcja: przy głosowaniu w hubie — koniec głosowania
-- (po terminie nie można oddać ani zmienić głosu), przy zewnętrznej — termin
-- podania wyników. Zamknięcie i ogłoszenie zwycięzcy nadal robi organizator.
alter table public.submissions add column preselection_voting_closes_at timestamptz;

alter table public.submissions drop constraint submissions_preselection_fields;
alter table public.submissions add constraint submissions_preselection_fields check (
  kind = 'preselection'
  or (preselection_mode is null and preselection_closed_at is null and preselection_voting_closes_at is null)
);

-- Uczestnik nie ustawia terminu przy wysyłaniu zgłoszenia (tylko przez set_preselection_deadline).
create or replace function private.guard_submissions()
returns trigger
language plpgsql set search_path = ''
as $$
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
$$;

-- Wybór sposobu: przy braku terminu domyślnie zamknięcie zgłoszeń edycji.
create or replace function public.set_preselection_mode(p_submission_id bigint, p_mode public.preselection_mode_enum)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_s public.submissions%rowtype;
  v_default timestamptz;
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
  if p_mode <> 'hub' then
    delete from public.preselection_votes where submission_id = v_s.id;
  end if;
  select e.submissions_closes_at into v_default from public.editions e where e.id = v_s.edition_id;
  update public.submissions
  set preselection_mode = p_mode,
      preselection_voting_closes_at = coalesce(
        preselection_voting_closes_at,
        case when v_default > now() then v_default end
      )
  where id = v_s.id;
end;
$$;

-- Organizator preselekcji (lub admin) ustawia albo przesuwa termin.
create function public.set_preselection_deadline(p_submission_id bigint, p_closes_at timestamptz)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_s public.submissions%rowtype;
begin
  select * into v_s from public.submissions where id = p_submission_id for update;
  if v_s.id is null or (v_s.user_id is distinct from (select auth.uid()) and not private.is_deputy_or_admin()) then
    raise exception 'Brak uprawnień.' using errcode = '42501';
  end if;
  if v_s.kind <> 'preselection' or v_s.status <> 'accepted' then
    raise exception 'Termin ustawia się dla zaakceptowanej preselekcji.';
  end if;
  if v_s.preselection_closed_at is not null then
    raise exception 'Preselekcja jest już zamknięta.';
  end if;
  if p_closes_at is null then
    raise exception 'Podaj termin preselekcji.';
  end if;
  if p_closes_at <= now() and not private.is_deputy_or_admin() then
    raise exception 'Termin musi być w przyszłości.';
  end if;
  update public.submissions set preselection_voting_closes_at = p_closes_at where id = v_s.id;
end;
$$;

revoke all on function public.set_preselection_deadline(bigint, timestamptz) from public, anon;
grant execute on function public.set_preselection_deadline(bigint, timestamptz) to authenticated;

-- Cofnięcie akceptacji preselekcji czyści też termin.
create or replace function public.review_submission(p_submission_id bigint, p_status public.entry_status_enum)
returns void
language plpgsql security definer set search_path = ''
as $$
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
      update public.submissions set preselection_mode = null, preselection_voting_closes_at = null where id = v_s.id;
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
$$;

-- Po terminie nie można oddać ani zmienić (usunąć) głosu.
drop policy preselection_votes_insert_own on public.preselection_votes;
create policy preselection_votes_insert_own on public.preselection_votes for insert to authenticated
  with check (
    voter_user_id = (select auth.uid())
    and points = 1
    and exists (
      select 1
      from public.submissions s
      join public.submission_songs ss on ss.submission_id = s.id
      where s.id = preselection_votes.submission_id
        and ss.id = preselection_votes.submission_song_id
        and ss.song_role = 'preselection_candidate'
        and s.kind = 'preselection'
        and s.status = 'accepted'
        and s.preselection_mode = 'hub'
        and s.preselection_closed_at is null
        and (s.preselection_voting_closes_at is null or now() <= s.preselection_voting_closes_at)
        and s.user_id <> (select auth.uid())
    )
  );

drop policy preselection_votes_delete_own on public.preselection_votes;
create policy preselection_votes_delete_own on public.preselection_votes for delete to authenticated
  using (
    voter_user_id = (select auth.uid())
    and exists (
      select 1 from public.submissions s
      where s.id = preselection_votes.submission_id
        and s.preselection_closed_at is null
        and (s.preselection_voting_closes_at is null or now() <= s.preselection_voting_closes_at)
    )
  );

-- ---------------------------------------------------------------------------
-- 2. Ranking preselekcji
-- ---------------------------------------------------------------------------
alter table public.user_rankings
  add column submission_id bigint references public.submissions(id) on delete cascade;
create index idx_user_rankings_submission on public.user_rankings (submission_id);

alter table public.user_rankings drop constraint user_rankings_unique_scope;
alter table public.user_rankings add constraint user_rankings_unique_scope
  unique nulls not distinct (user_id, edition_id, scope, heat_id, submission_id);
alter table public.user_rankings add constraint chk_ranking_preselection_scope
  check ((scope = 'preselection') = (submission_id is not null) and (scope <> 'preselection' or heat_id is null));

-- Pozycja rankingu: piosenka wpisu tej edycji albo (ranking preselekcji)
-- kandydatka tej preselekcji — także przegrana, która nie ma wpisu.
drop policy user_ranking_items_own_all on public.user_ranking_items;
create policy user_ranking_items_own_all on public.user_ranking_items for all to authenticated
  using (exists (
    select 1 from public.user_rankings ur
    where ur.id = user_ranking_items.ranking_id and ur.user_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.user_rankings ur
    where ur.id = user_ranking_items.ranking_id
      and ur.user_id = (select auth.uid())
      and (
        (ur.scope <> 'preselection' and exists (
          select 1 from public.entry_songs es
          join public.entries en on en.id = es.entry_id
          where es.id = user_ranking_items.song_id and en.edition_id = ur.edition_id
        ))
        or (ur.scope = 'preselection' and exists (
          select 1 from public.submission_songs ss
          where ss.song_id = user_ranking_items.song_id
            and ss.submission_id = ur.submission_id
            and ss.song_role = 'preselection_candidate'
        ))
      )
  ));
