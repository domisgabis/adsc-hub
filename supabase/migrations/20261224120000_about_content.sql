-- Edytowalna treść strony „O konkursie”: jeden wiersz na sekcję. Układ strony
-- jest w kodzie, w bazie są tylko teksty, link do filmu oraz kolejność pozycji.
create table public.about_content (
  section text primary key check (section in ('intro', 'steps', 'rules', 'faq')),
  content jsonb not null check (jsonb_typeof(content) = 'object' and pg_column_size(content) < 200000),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);

create index about_content_updated_by_idx on public.about_content (updated_by);

alter table public.about_content enable row level security;

create policy about_content_select on public.about_content
  for select to authenticated using (true);

-- Moderator, technik, zastępca i admin.
create policy about_content_update_mod on public.about_content
  for update to authenticated
  using ((select private.is_moderator_plus()))
  with check ((select private.is_moderator_plus()));

-- Sekcje są stałe — z aplikacji zmienia się wyłącznie ich treść.
revoke all on public.about_content from anon, authenticated;
grant select on public.about_content to authenticated;
grant update (content) on public.about_content to authenticated;

create or replace function private.stamp_about_content()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.updated_at := clock_timestamp();
  new.updated_by := (select auth.uid());
  return new;
end;
$$;

revoke all on function private.stamp_about_content() from public, anon, authenticated;

create trigger trg_stamp_about_content before update on public.about_content
  for each row execute function private.stamp_about_content();

-- Artyści z wyczerpanym limitem 3 startów; liczenie jak w private.assert_artist_limit.
create or replace function public.get_banned_artists()
returns table (id bigint, name text)
language sql stable set search_path = ''
as $$
  select a.id, a.canonical_name::text
  from public.artists a
  join public.song_artists sa on sa.artist_id = a.id
  join public.entry_songs es on es.id = sa.song_id
  join public.entries en on en.id = es.entry_id
  where en.status = 'accepted'
    and es.is_approved_for_edition
    and es.song_role <> 'preselection_candidate'
  group by a.id, a.canonical_name
  having count(distinct en.edition_id) >= 3
  order by lower(a.canonical_name);
$$;

revoke all on function public.get_banned_artists() from public, anon;
grant execute on function public.get_banned_artists() to authenticated;

insert into public.about_content (section, content) values
  ('intro', $about${
  "title": "Czym jest Anti Diaspora Song Contest?",
  "text": "Anti Diaspora Song Contest to fanowski konkurs piosenki inspirowany Eurowizją, stworzony przez Bedoesiarę i Michuja. Wystartował 19 marca 2023 roku.\n\nKażdy uczestnik reprezentuje wybrany kraj i w każdej edycji wystawia jedną piosenkę. Wykonawca nie musi pochodzić z tego kraju — liczy się muzyka, odkrywanie nowych utworów i sprawiedliwa rywalizacja.",
  "video_url": ""
}$about$::jsonb),
  ('steps', $about${
  "items": [
    {
      "title": "Zgłoszenia",
      "text": "Wybierasz piosenkę samodzielnie (wybór wewnętrzny) albo organizujesz preselekcje i zgłaszasz ich zwycięzcę."
    },
    {
      "title": "Weryfikacja",
      "text": "Organizatorzy sprawdzają zgodność piosenek z regulaminem. W tym czasie możesz już układać swój ranking edycji."
    },
    {
      "title": "Heaty",
      "text": "Kraje są losowane do heatów. Punkty przyznają uczestnicy heatu, host oraz reszta świata, czyli wspólny głos pozostałych krajów."
    },
    {
      "title": "Finał",
      "text": "Grają kraje z awansem i host edycji. Głosy finalistów to jury, a głosy pozostałych krajów to televote."
    },
    {
      "title": "Wyniki",
      "text": "Suma punktów jury i televote wyłania zwycięzcę, który zostaje hostem kolejnej edycji."
    }
  ]
}$about$::jsonb),
  ('rules', $about${
  "items": [
    {
      "text": "Głównym celem powstania tego konkursu jest poznawanie nowych piosenek oraz sprawiedliwa rywalizacja, dlatego osoby, które będą wydawać się podejrzane przez zarząd ADSC o „diasporę”, będą otrzymywać ostrzeżenia, a jeśli to nie zadziała – zostaną zbanowane. (Nie obrażajcie się, jeśli ktoś nie da Wam punktów :))",
      "show_banned": false
    },
    {
      "text": "Wybieramy kraj, który będziemy reprezentować, lecz nie ma on wpływu na wybór reprezentanta.",
      "show_banned": false
    },
    {
      "text": "Gdy artysta pojawi się w konkursie 3 razy, zarząd ADBU ma prawo go zbanować.",
      "show_banned": true
    },
    {
      "text": "W jednej edycji wykonawca może reprezentować tylko jeden kraj.",
      "show_banned": false
    },
    {
      "text": "Limit wyświetleń będzie podawany z wyprzedzeniem przed każdą edycją.",
      "show_banned": false
    },
    {
      "text": "Wykonawcy eurowizyjni mają zakaz udziału, lecz osoby, które brały udział w preselekcjach, mogą uczestniczyć – pod warunkiem że zgłoszona piosenka różni się od tej, którą wykonywali podczas preselekcji.",
      "show_banned": false
    },
    {
      "text": "Jeśli artysta pojawił się w preselekcjach innego kraju podczas trwającej edycji, nie można zgłosić jego piosenki w swoim kraju do momentu zakończenia tamtych preselekcji.",
      "show_banned": false
    },
    {
      "text": "Można wysyłać remixy, edity, remake’i itp., lecz wyświetlenia będą sprawdzane pod oryginalną piosenką.",
      "show_banned": false
    },
    {
      "text": "Brak oddania głosu skutkuje dyskwalifikacją i banem na kolejną edycję.",
      "show_banned": false
    },
    {
      "text": "W przypadku remisu wygrywa kraj, który uzyskał większą liczbę wyższych ocen.",
      "show_banned": false
    },
    {
      "text": "Zaklepywanie utworów/wykonawców możliwe jest dopiero po otwarciu zgłoszeń do danej edycji na kanale 📨│wybory.",
      "show_banned": false
    },
    {
      "text": "Limit wykonawców, którzy mogą wziąć udział w preselekcjach danego kraju, wynosi 5. (Jeśli w piosence występuje więcej niż jeden wykonawca, będzie to nadal traktowane jako jeden – np. Senhit & Flo Rida – „Adrenalina” = jeden wykonawca).",
      "show_banned": false
    },
    {
      "text": "Zgłaszanie „troll entry” nie jest dozwolone. O tym, czy piosenka zalicza się do tej kategorii, decyduje administracja.",
      "show_banned": false
    },
    {
      "text": "Reklama bez zgody administracji jest zabroniona.",
      "show_banned": false
    },
    {
      "text": "W przypadku, gdy dwie osoby mają tyle samo punktów w rankingu #masterADSC, wyżej plasuje się osoba, która zajęła lepsze miejsce w ostatniej edycji.",
      "show_banned": false
    },
    {
      "text": "Zakaz Annalisy na ADSC.",
      "show_banned": false
    },
    {
      "text": "Od momentu, gdy piosenka lub stawka preselekcyjna zostanie ogłoszona na kanale #wybory, nie można jej zmieniać ani modyfikować swojego zgłoszenia.",
      "show_banned": false
    },
    {
      "text": "W przypadku, gdy w zgłoszonej piosence pojawia się sampel utworu, który przekracza limit wyświetleń dla danej edycji i nie jest dostatecznie zmieniony względem oryginału, wyświetlenia będą sprawdzane pod oryginalnym utworem. O tym, czy sampel jest wystarczająco zmieniony, decyduje administracja.",
      "show_banned": false
    },
    {
      "text": "ADBU nie odpowiada za zgodność piosenek z regulaminem podczas preselekcji danego kraju. Dopiero ostateczne zgłoszenie piosenki konkursowej zostanie sprawdzone przed dopuszczeniem do konkursu. (Wyjątek: punkty 7. oraz 12. regulaminu).",
      "show_banned": false
    }
  ]
}$about$::jsonb),
  ('faq', $about${
  "items": [
    {
      "question": "Czy wykonawca musi pochodzić z kraju, który reprezentuję?",
      "answer": "Nie. Wybrany kraj nie ogranicza Cię w wyborze wykonawcy ani piosenki."
    },
    {
      "question": "Czy mogę zmienić swój kraj?",
      "answer": "Nie możesz zrobić tego samodzielnie. Kraj wybierasz przy rejestracji i reprezentujesz go we wszystkich kolejnych edycjach."
    },
    {
      "question": "Jak zgłosić piosenkę?",
      "answer": "Gdy zgłoszenia są otwarte, wejdź w bieżącą edycję i wypełnij formularz zgłoszenia. Możesz zapisać szkic, ale pamiętaj, żeby wysłać zgłoszenie przed terminem."
    },
    {
      "question": "Czym różni się wybór wewnętrzny od preselekcji?",
      "answer": "W wyborze wewnętrznym od razu wskazujesz jedną piosenkę. W preselekcjach wystawiasz co najmniej dwie kandydatki, a o zwycięstwie decyduje głosowanie w hubie albo poza nim. Zwycięską piosenkę musisz potem zgłosić do konkursu."
    },
    {
      "question": "Po co są piosenki zapasowe?",
      "answer": "Przydają się, gdy wybranego wykonawcę zarezerwuje wcześniej inny kraj. Organizatorzy sięgają po nie w ustalonej przez Ciebie kolejności."
    },
    {
      "question": "Jak działa głosowanie?",
      "answer": "Układasz ranking piosenek, a hub zamienia go na punkty: 12, 10, 8, 7, 6, 5, 4, 3, 2 i 1. Twoja własna piosenka jest pomijana."
    },
    {
      "question": "Czy mogę zmienić oddany głos?",
      "answer": "Nie, oddany głos jest ostateczny. Do momentu oddania głosu możesz dowolnie zmieniać swój ranking."
    },
    {
      "question": "Co się stanie, jeśli nie zagłosuję?",
      "answer": "Uczestnikowi, który nie odda wymaganego głosu, grozi dyskwalifikacja, utrata punktów i ban na kolejną edycję. Terminy znajdziesz na stronie głównej i na stronie edycji."
    },
    {
      "question": "Czym jest ROTW?",
      "answer": "To skrót od „rest of the world”, czyli reszta świata. Głosy krajów spoza danego heatu są sumowane i przeliczane na jeden dodatkowy głos jury."
    },
    {
      "question": "Czy host musi przejść przez heat?",
      "answer": "Nie, host edycji ma zapewnione miejsce w finale. Głosuje za to we wszystkich heatach."
    }
  ]
}$about$::jsonb);
