-- Kto obsługuje zgłoszenie błędu/uwagi: osoba, która ostatnio zmieniła jego
-- status w panelu technika. Wartość ustawia wyłącznie trigger, więc nie da się
-- przypisać zgłoszenia komuś innemu. Powrót do „Otwarte” czyści przypisanie.
-- Zgłoszenia obsłużone przed tą migracją zostają bez przypisanej osoby.

alter table public.support_tickets
  add column handled_by uuid references public.profiles (id) on delete set null;

create index idx_support_tickets_handled_by on public.support_tickets (handled_by);

create or replace function private.set_ticket_handler()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.handled_by := null;
  elsif new.status is distinct from old.status then
    new.handled_by := case
      when new.status = 'open'::public.ticket_status_enum then null
      else coalesce((select auth.uid()), old.handled_by)
    end;
  elsif new.handled_by is not null then
    -- NULL przepuszczamy: tak działa „on delete set null” po usunięciu profilu.
    new.handled_by := old.handled_by;
  end if;
  return new;
end;
$$;

create trigger trg_set_ticket_handler before insert or update on public.support_tickets
  for each row execute function private.set_ticket_handler();

notify pgrst, 'reload schema';
