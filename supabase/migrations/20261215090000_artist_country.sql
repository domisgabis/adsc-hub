-- Narodowość artysty (flaga przy nazwie).
alter table public.artists
  add column if not exists country_id bigint references public.countries(id) on delete set null;

comment on column public.artists.country_id is 'Kraj pochodzenia artysty (narodowość), NULL = nieznany.';

create index if not exists artists_country_id_idx on public.artists(country_id);
