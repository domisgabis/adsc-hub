-- Edycja informacji o preselekcjach (nazwa, termin, data zakończenia) także po
-- ich zaakceptowaniu i zamknięciu. Może to robić właściciel preselekcji i admin.
-- Funkcja nie otwiera ani nie zamyka preselekcji i nie zmienia wyników.

create or replace function public.update_preselection_info(
  p_submission_id bigint,
  p_name text,
  p_closes_at timestamptz,
  p_closed_at timestamptz
)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_s public.submissions%rowtype;
  v_name text := nullif(btrim(coalesce(p_name, '')), '');
  v_uid uuid := (select auth.uid());
begin
  select * into v_s from public.submissions where id = p_submission_id for update;
  if v_s.id is null or v_uid is null
     or (v_s.user_id is distinct from v_uid and not private.is_admin()) then
    raise exception 'Informacje o preselekcjach może zmienić tylko ich właściciel albo admin.' using errcode = '42501';
  end if;
  if v_s.kind <> 'preselection' or v_s.status <> 'accepted' then
    raise exception 'Można edytować tylko zaakceptowane preselekcje.';
  end if;
  if char_length(v_name) > 100 then
    raise exception 'Nazwa preselekcji może mieć maks. 100 znaków.';
  end if;

  if v_s.preselection_closed_at is null then
    if p_closed_at is not null then
      raise exception 'Preselekcje jeszcze trwają — datę zakończenia ustawia ich zamknięcie.';
    end if;
    if p_closes_at is distinct from v_s.preselection_voting_closes_at then
      if p_closes_at is null then
        raise exception 'Podaj termin preselekcji.';
      end if;
      if p_closes_at <= now() and not private.is_admin() then
        raise exception 'Termin musi być w przyszłości.';
      end if;
    end if;
  else
    if p_closed_at is null then
      raise exception 'Podaj datę zakończenia preselekcji.';
    end if;
    if p_closed_at > now() then
      raise exception 'Data zakończenia nie może być w przyszłości.';
    end if;
  end if;

  update public.submissions
  set preselection_name = v_name,
      preselection_voting_closes_at = p_closes_at,
      preselection_closed_at = p_closed_at
  where id = v_s.id;

  -- Nazwa jest skopiowana do zgłoszenia zwycięzcy i jego startu w edycji.
  if v_name is distinct from v_s.preselection_name then
    update public.entries e set preselection_name = v_name
    from public.submissions w
    where w.parent_submission_id = v_s.id and e.id = w.entry_id;
    update public.submissions set preselection_name = v_name where parent_submission_id = v_s.id;
  end if;
end;
$function$;

revoke all on function public.update_preselection_info(bigint, text, timestamptz, timestamptz) from public, anon;
grant execute on function public.update_preselection_info(bigint, text, timestamptz, timestamptz) to authenticated;

notify pgrst, 'reload schema';
