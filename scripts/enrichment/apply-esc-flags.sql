-- Artyści z bazy, którzy wystąpili na Eurowizji (ESC 1956–2026), sprawdzeni po
-- nazwie, pseudonimach, kraju i piosenkach. Zastosowane 2026-12-22.
update public.artists set is_esc_artist = true where id in (
  165, -- LUNA (PL) — ESC 2024, „The Tower”
  264, -- 5MIINUST (EE) — ESC 2024 z Puuluup
  280, -- Melody (ES) — ESC 2025, „Esa diva”
  289, -- Louane (FR) — ESC 2025, „Maman”
  300, -- AIDAN (MT) — ESC 2026, „Bella”
  787  -- FELICIA (SE) — ESC 2026, „My System”
);
-- Odrzucone zbieżności nazw (inni artyści): Luna (DE, id 271), Stefan (id 112,
-- „Lonewolf” z Becko), Mabel (UK), Đana (HR), Camille (BE), Vicky (AT), Marie (PL).
