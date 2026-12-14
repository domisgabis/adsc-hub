-- Edycje archiwalne (import historii ADSC 1–17).
-- 1) Etap dyskwalifikacji: 'heat' = kraj traci punkty w całej edycji (dotychczasowe
--    działanie), 'final' = DSQ/wycofanie dopiero w finale; wynik heatu zostaje.
-- 2) Wpisy i głosy z krajów bez konta (np. Izrael w ADSC 1–14, USA, Wielka Brytania)
--    mają user_id / voter_user_id = NULL. Zwykli użytkownicy nie mogą takich
--    wierszy utworzyć: RLS wymaga user_id = auth.uid().

create type public.dsq_stage_enum as enum ('heat', 'final');

alter table public.entries
  add column dsq_stage public.dsq_stage_enum not null default 'heat';

comment on column public.entries.dsq_stage is
  'Etap DSQ: heat = punkty zerowane w całej edycji, final = tylko w finale (wynik heatu zostaje).';

alter table public.entries alter column user_id drop not null;
alter table public.votes alter column voter_user_id drop not null;

comment on column public.entries.user_id is 'Właściciel zgłoszenia; NULL tylko dla historycznych wpisów krajów bez konta.';
comment on column public.votes.voter_user_id is 'Głosujący; NULL tylko dla historycznych głosów krajów bez konta.';

create or replace function private.guard_entries()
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

  if tg_op = 'UPDATE' and (new.edition_id <> old.edition_id or new.user_id is distinct from old.user_id) then
    raise exception 'Nie można przenieść zgłoszenia.' using errcode = '42501';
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
  if coalesce(v_profile.banned_until_edition_number >= v_edition.edition_number, false) then
    raise exception 'Ban DSQ obejmuje tę edycję.' using errcode = '42501';
  end if;
  if new.status not in ('draft', 'submitted', 'withdrawn') then
    raise exception 'Niedozwolony status zgłoszenia.' using errcode = '42501';
  end if;

  new.country_id := v_profile.country_id;
  new.is_host_entry := coalesce(v_edition.host_user_id = v_uid, false);

  if tg_op = 'INSERT' then
    new.heat_id := null;
    new.running_order := null;
    new.qualified_to_final := null;
    new.is_dsq := false;
    new.dsq_stage := 'heat';
    new.dsq_reason := null;
    new.dsq_at := null;
    new.reviewed_by := null;
    new.reviewed_at := null;
    new.created_at := now();
    new.submitted_at := case when new.status = 'submitted' then now() end;
  else
    if old.status in ('accepted', 'rejected') then
      raise exception 'Zgłoszenie zostało już rozpatrzone — zmiany są możliwe tylko przez organizatorów.' using errcode = '42501';
    end if;
    new.heat_id := old.heat_id;
    new.running_order := old.running_order;
    new.qualified_to_final := old.qualified_to_final;
    new.is_dsq := old.is_dsq;
    new.dsq_stage := old.dsq_stage;
    new.dsq_reason := old.dsq_reason;
    new.dsq_at := old.dsq_at;
    new.reviewed_by := old.reviewed_by;
    new.reviewed_at := old.reviewed_at;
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
