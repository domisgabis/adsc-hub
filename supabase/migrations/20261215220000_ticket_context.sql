-- Zgłoszenia błędów/uwag z kontekstem (strona artysty, piosenki, profilu…)
-- i możliwością wysłania anonimowo.
--  * kind jest opcjonalny — zgłoszenia z flagi na stronie nie mają typu;
--  * source_label / source_path — skąd wysłano zgłoszenie (opis + adres w aplikacji);
--  * is_anonymous — anonimowe zgłoszenie NIE zapisuje autora (user_id = NULL),
--    więc nie da się go ustalić także z poziomu bazy.

alter table public.support_tickets
  alter column user_id drop not null,
  alter column kind drop not null,
  add column source_label text,
  add column source_path text,
  add column is_anonymous boolean not null default false;

alter table public.support_tickets
  add constraint support_tickets_anonymous_check
    check ((is_anonymous and user_id is null) or (not is_anonymous and user_id is not null)),
  add constraint support_tickets_source_check
    check (char_length(coalesce(source_label, '')) <= 200
       and char_length(coalesce(source_path, '')) <= 300
       and (source_path is null or source_path ~ '^/')),
  add constraint support_tickets_length_check
    check (char_length(title) <= 200 and char_length(description) <= 5000);

alter policy support_tickets_insert_own on public.support_tickets
  with check (
    status = 'open'::public.ticket_status_enum
    and (
      (not is_anonymous and user_id = (select auth.uid()))
      or (is_anonymous and user_id is null)
    )
  );
