-- Miejsce organizacji edycji oraz status DNF (wycofanie się) dla zgłoszeń.

alter table public.editions add column if not exists location text;
comment on column public.editions.location is 'Miejsce organizacji edycji (np. arena, miasto, kraj).';

alter table public.entries add column if not exists is_dnf boolean not null default false;
comment on column public.entries.is_dnf is
  'DNF — kraj wycofał się z udziału (bez kary). Etap wycofania określa dsq_stage, powód dsq_reason; wpis traci punkty tylko w tym etapie.';
comment on column public.entries.dsq_stage is
  'Etap, którego dotyczy DSQ lub DNF: heat (cały udział) albo final (tylko finał; wynik heatu zostaje).';

alter table public.entries drop constraint if exists entries_dsq_xor_dnf;
alter table public.entries add constraint entries_dsq_xor_dnf check (not (is_dsq and is_dnf));

-- guard_entries: uczestnik nie może sam ustawić ani zmienić DNF.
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
    new.is_dnf := false;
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
    new.is_dnf := old.is_dnf;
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
