-- Zdjęcie artysty jako link zewnętrzny (bez Supabase Storage).
alter table public.artists add column if not exists image_url text
  check (image_url is null or image_url ~ '^https://');

comment on column public.artists.image_url is 'Link (https) do zdjęcia artysty w zewnętrznym serwisie, np. Deezer/Spotify CDN.';
