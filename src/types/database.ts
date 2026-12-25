export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

// ============================================================================
// Typy ENUM z bazy PostgreSQL w Supabase
// ============================================================================

/**
 * Wartości public.system_role_enum. Rozszerzenie ENUM w bazie
 * (ALTER TYPE ... ADD VALUE) wymaga dopisania nowej wartości tutaj
 * oraz w src/lib/permissions.ts.
 */
export const SYSTEM_ROLE_VALUES = [
  'moderator',
  'technician',
  'deputy_admin',
  'admin',
] as const;

export type system_role_enum = (typeof SYSTEM_ROLE_VALUES)[number];

/** Jedyna rola wyższa w public.profiles.role (null = zwykły uczestnik). */
export type UserRole = system_role_enum;

export type edition_status_enum =
  | 'draft'
  | 'submissions_open'
  | 'submissions_review'
  | 'heats_draw'
  | 'heats_voting'
  | 'heats_closed'
  | 'heats_show'
  | 'final_draw'
  | 'final_voting'
  | 'final_closed'
  | 'final_show'
  | 'results_published';

export type qualifiers_rule_enum = 'ceil_half' | 'floor_half' | 'custom';

export type selection_type_enum = 'internal' | 'preselection';

export type entry_status_enum =
  | 'draft'
  | 'submitted'
  | 'accepted'
  | 'rejected'
  | 'withdrawn';

export type song_role_enum = 'primary' | 'backup' | 'preselection_candidate';

/** Rodzaj zgłoszenia: wybór wewnętrzny, preselekcje, zgłoszenie zwycięzcy preselekcji. */
export type submission_kind_enum = 'internal' | 'preselection' | 'preselection_winner';

/** Sposób przeprowadzenia preselekcji: głosowanie w hubie albo wyniki z zewnątrz. */
export type preselection_mode_enum = 'hub' | 'external';

export type ranking_scope_enum = 'edition' | 'heat' | 'final' | 'preselection';

export type vote_bucket_enum =
  | 'heat_jury'
  | 'host_jury'
  | 'non_heat_voter'
  | 'final_jury'
  | 'final_tele';

/** heat = DSQ zeruje kraj w całej edycji, final = tylko w finale (wynik heatu zostaje). */
export type dsq_stage_enum = 'heat' | 'final';


export type ticket_status_enum = 'open' | 'in_progress' | 'resolved' | 'closed';

export type notification_status_enum = 'pending' | 'sent' | 'failed';

export type bookmaker_market_type_enum = 'to_qualify_final' | 'to_win_edition';

// ============================================================================
// Tabele bazy danych (zgodne z public.* w Supabase — bigint/smallint → number)
// ============================================================================

export interface countries {
  id: number;
  code: string;
  name: string;
  flag_url: string | null;
  /** Czarna lista: kraju nie można wybrać podczas rejestracji. */
  registration_blocked: boolean;
  created_at: string;
}

export interface profiles {
  id: string;
  display_name: string;
  country_id: number | null;
  role: UserRole | null;
  email_reminders_enabled: boolean;
  banned_until_edition_number: number | null;
  /** Ban bezterminowy (niezależny od banned_until_edition_number). */
  ban_permanent: boolean;
  ban_reason: string | null;
  created_at: string;
  updated_at: string;
}

export interface invites {
  id: string;
  token: string;
  role: UserRole | null;
  created_by: string;
  expires_at: string;
  created_at: string;
}

export interface artists {
  id: number;
  canonical_name: string;
  /** Kraj pochodzenia artysty; NULL = nieznany. */
  country_id: number | null;
  /** Link (https) do zdjęcia artysty w zewnętrznym serwisie. */
  image_url: string | null;
  /** Wystąpił na Eurowizji — nie może już startować w ADSC. */
  is_esc_artist: boolean;
  created_at: string;
}

export interface artist_aliases {
  id: number;
  artist_id: number;
  alias_name: string;
  created_at: string;
}

export interface editions {
  id: number;
  edition_number: number;
  title: string;
  /** Miejsce organizacji edycji. */
  location: string | null;
  /** Etap wynika z dat harmonogramu — ustawia go baza, zapis z aplikacji jest ignorowany. */
  status: edition_status_enum;
  host_user_id: string | null;
  host_overridden: boolean;
  heats_count: number;
  qualifiers_rule: qualifiers_rule_enum;
  /** Limit wyświetleń piosenki (sprawdzany ręcznie); NULL = bez limitu. */
  views_limit: number | null;
  /** Widełki daty wydania piosenki (RRRR-MM-DD, włącznie, sprawdzane ręcznie); NULL = bez ograniczenia. */
  song_release_from: string | null;
  song_release_to: string | null;
  submissions_opens_at: string | null;
  submissions_closes_at: string | null;
  heats_voting_opens_at: string | null;
  heats_voting_closes_at: string | null;
  heats_show_at: string | null;
  final_voting_opens_at: string | null;
  final_voting_closes_at: string | null;
  final_show_at: string | null;
  /** Zamknięcie edycji i publikacja wyników: przed publikacją plan, potem faktyczna data. */
  results_published_at: string | null;
  bookmaker_open: boolean;
  bookmaker_published: boolean;
  bookmaker_published_at: string | null;
  created_at: string;
}

export interface heats {
  id: number;
  edition_id: number;
  heat_number: number;
  name: string;
  is_final: boolean;
  /** NULL = liczba awansów według reguły edycji; liczba = ręczna korekta. */
  qualifiers_count: number | null;
  qualifiers_manual_override: boolean;
  voting_open: boolean;
  results_published: boolean;
  created_at: string;
}

export interface heat_point_rules {
  id: number;
  heat_id: number;
  rank_position: number;
  points: number;
}

export interface entries {
  id: number;
  edition_id: number;
  /** NULL tylko w archiwalnych edycjach (kraj bez konta). */
  user_id: string | null;
  country_id: number;
  selection_type: selection_type_enum;
  status: entry_status_enum;
  is_host_entry: boolean;
  heat_id: number | null;
  running_order: number | null;
  /** Kolejność występu w finale. */
  final_running_order: number | null;
  /** Nazwa preselekcji; NULL = „Preselekcje — <kraj>”. */
  preselection_name: string | null;
  qualified_to_final: boolean | null;
  is_dsq: boolean;
  /** DNF — wycofanie się z udziału (bez kary); etap w dsq_stage. */
  is_dnf: boolean;
  /** Etap, którego dotyczy DSQ lub DNF. */
  dsq_stage: dsq_stage_enum;
  dsq_reason: string | null;
  dsq_at: string | null;
  submitted_at: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
}

/**
 * Prawdziwa piosenka: piosenka entry albo (entry_id = NULL) kandydat
 * zamkniętych preselekcji.
 */
export interface entry_songs {
  id: number;
  entry_id: number | null;
  title: string;
  youtube_url: string;
  spotify_url: string | null;
  recap_timestamp_sec: number | null;
  song_role: song_role_enum;
  backup_priority: number | null;
  is_approved_for_edition: boolean;
  created_at: string;
}

export interface song_artists {
  song_id: number;
  artist_id: number;
  artist_order: number;
}

/** Zgłoszenie uczestnika (osobno od entries — entry powstaje po akceptacji). */
export interface submissions {
  id: number;
  edition_id: number;
  user_id: string | null;
  country_id: number;
  kind: submission_kind_enum;
  status: entry_status_enum;
  preselection_name: string | null;
  preselection_mode: preselection_mode_enum | null;
  preselection_closed_at: string | null;
  /** Termin preselekcji: koniec głosowania w hubie / termin wyników zewnętrznych. */
  preselection_voting_closes_at: string | null;
  preselection_points: number[] | null;
  /** Dla zgłoszenia zwycięzcy: preselekcje, z których pochodzi. */
  parent_submission_id: number | null;
  /** Entry utworzone po akceptacji. */
  entry_id: number | null;
  submitted_at: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
}

export interface submission_songs {
  id: number;
  submission_id: number;
  title: string;
  youtube_url: string;
  spotify_url: string | null;
  recap_timestamp_sec: number | null;
  song_role: song_role_enum;
  backup_priority: number | null;
  preselection_place: number | null;
  preselection_points: number | null;
  /** Prawdziwa piosenka (entry_songs), jeśli ta piosenka zgłoszenia nią się stała. */
  song_id: number | null;
  created_at: string;
}

export interface submission_song_artists {
  submission_song_id: number;
  artist_id: number;
  artist_order: number;
}

export interface preselection_votes {
  id: number;
  submission_id: number;
  submission_song_id: number;
  voter_user_id: string;
  voter_country_id: number | null;
  rank_position: number;
  points: number;
  created_at: string;
}

export interface user_rankings {
  id: number;
  user_id: string;
  edition_id: number;
  scope: ranking_scope_enum;
  heat_id: number | null;
  /** Ranking preselekcji: zgłoszenie preselekcji. */
  submission_id: number | null;
  updated_at: string;
}

export interface user_ranking_items {
  ranking_id: number;
  song_id: number;
  position: number;
}

export interface votes {
  id: number;
  heat_id: number;
  /** NULL tylko w archiwalnych edycjach (kraj bez konta). */
  voter_user_id: string | null;
  voter_country_id: number;
  vote_bucket: vote_bucket_enum;
  submitted_at: string;
}

export interface vote_items {
  id: number;
  vote_id: number;
  song_id: number;
  rank_position: number;
  points_awarded: number;
  zeroed_by_dsq: boolean;
  created_at: string;
}

export interface support_tickets {
  id: number;
  /** NULL przy zgłoszeniu anonimowym. */
  user_id: string | null;
  title: string;
  description: string;
  status: ticket_status_enum;
  /** Skąd wysłano zgłoszenie, np. „Strona artysty: adamusic”. */
  source_label: string | null;
  /** Adres w aplikacji, np. /artists/12. */
  source_path: string | null;
  is_anonymous: boolean;
  /** Kto ostatnio zmienił status (ustawia trigger w bazie); NULL dla otwartych. */
  handled_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface email_templates {
  id: number;
  event_key: string;
  subject: string;
  body_html: string;
  is_enabled: boolean;
  updated_by: string | null;
  updated_at: string;
}

export interface discord_notifications {
  id: number;
  event_type: string;
  channel_key: string | null;
  payload: Json;
  status: notification_status_enum;
  error_message: string | null;
  created_by: string | null;
  created_at: string;
  sent_at: string | null;
}

export interface stat_queries {
  id: number;
  slug: string;
  title: string;
  description: string | null;
  sql_query: string;
  is_public: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface bookmaker_odds {
  id: number;
  edition_id: number;
  market_type: bookmaker_market_type_enum;
  voter_user_id: string;
  entry_id: number;
  probability_pct: number;
  is_locked: boolean;
  created_at: string;
  updated_at: string;
}

/** Wiersz zwracany przez RPC get_published_odds. */
export interface published_odds {
  market_type: bookmaker_market_type_enum;
  entry_id: number;
  avg_probability_pct: number;
  votes_count: number;
}

export interface about_content {
  section: string;
  content: Json;
  updated_at: string;
  updated_by: string | null;
}

/** Reguła zadania: kto je dostaje i kiedy jest wykonane (obsługuje ją get_my_todos). */
export type todo_rule =
  | 'submission'
  | 'close_preselection'
  | 'preselection_winner'
  | 'preselection_vote'
  | 'heat_vote'
  | 'final_vote'
  | 'heat_odds'
  | 'final_odds'
  | 'manual';

/** Rodzaj zadania na liście „Do zrobienia” (konfiguruje admin). */
export interface todo_types {
  id: number;
  rule: todo_rule;
  /** Nazwa w ustawieniach profilu. */
  name: string;
  /** Treść na liście; znaczniki {heat}, {rola}, {kraj}, {edycja}. */
  title: string;
  /** Zakładka edycji, adres w aplikacji (/...) albo link https. */
  target: string;
  from_stage: edition_status_enum;
  until_stage: edition_status_enum;
  default_on: boolean;
  enabled: boolean;
  sort_order: number;
  created_at: string;
}

/** Wybór uczestnika; brak wiersza = todo_types.default_on. */
export interface todo_preferences {
  user_id: string;
  todo_type_id: number;
  enabled: boolean;
}

/** Zadanie usunięte z listy przez uczestnika. */
export interface todo_dismissals {
  user_id: string;
  todo_type_id: number;
  edition_id: number;
  /** Heat albo preselekcje; 0 = cała edycja. */
  ref_id: number;
  created_at: string;
}

/** Wiersz zwracany przez RPC get_my_todos. */
export interface my_todo {
  todo_type_id: number;
  edition_id: number;
  edition_number: number;
  ref_id: number;
  rule: todo_rule;
  title: string;
  target: string;
  deadline: string | null;
}

export interface invite_validation {
  valid: boolean;
  reason: string | null;
  role: UserRole | null;
  expires_at: string | null;
}

// ============================================================================
// Definicja schematu dla klienta @supabase/supabase-js
// ============================================================================

/** Typ mapowany — interfejsy nie mają sygnatury indeksu wymaganej przez supabase-js. */
type Plain<T> = { [K in keyof T]: T[K] };

type TableDef<Row> = {
  Row: Plain<Row>;
  Insert: Plain<Partial<Row>>;
  Update: Plain<Partial<Row>>;
  Relationships: [];
};

export interface Database {
  public: {
    Tables: {
      countries: TableDef<countries>;
      profiles: TableDef<profiles>;
      artists: TableDef<artists>;
      artist_aliases: TableDef<artist_aliases>;
      editions: TableDef<editions>;
      heats: TableDef<heats>;
      heat_point_rules: TableDef<heat_point_rules>;
      entries: TableDef<entries>;
      entry_songs: TableDef<entry_songs>;
      song_artists: TableDef<song_artists>;
      preselection_votes: TableDef<preselection_votes>;
      submissions: TableDef<submissions>;
      submission_songs: TableDef<submission_songs>;
      submission_song_artists: TableDef<submission_song_artists>;
      user_rankings: TableDef<user_rankings>;
      user_ranking_items: TableDef<user_ranking_items>;
      votes: TableDef<votes>;
      vote_items: TableDef<vote_items>;
      support_tickets: TableDef<support_tickets>;
      email_templates: TableDef<email_templates>;
      discord_notifications: TableDef<discord_notifications>;
      stat_queries: TableDef<stat_queries>;
      bookmaker_odds: TableDef<bookmaker_odds>;
      invites: TableDef<invites>;
      about_content: TableDef<about_content>;
      todo_types: TableDef<todo_types>;
      todo_preferences: TableDef<todo_preferences>;
      todo_dismissals: TableDef<todo_dismissals>;
    };
    Views: Record<string, never>;
    Functions: {
      validate_invite_token: {
        Args: { p_token: string };
        Returns: Plain<invite_validation>[];
      };
      get_available_countries: {
        Args: Record<string, never>;
        Returns: Array<{ id: number; code: string; name: string; flag_url: string | null }>;
      };
      complete_invited_registration: {
        Args: { p_token: string; p_user_id: string; p_display_name: string; p_country_id: number };
        Returns: undefined;
      };
      /** Top 3 z rankingu edycji użytkownika (bez własnego kraju) — ostatnia edycja z opublikowanymi wynikami. */
      get_ranking_top3: {
        Args: { p_user_id: string };
        Returns: Array<{ edition_id: number; edition_number: number; song_id: number; position: number }>;
      };
      get_my_todos: {
        Args: Record<string, never>;
        Returns: Plain<my_todo>[];
      };
      submit_vote_from_ranking: {
        Args: { p_heat_id: number };
        Returns: number;
      };
      apply_dsq_for_missing_vote: {
        Args: { p_edition_id: number; p_user_id: string; p_reason?: string };
        Returns: undefined;
      };
      close_bookmaker_and_publish: {
        Args: { p_edition_id: number };
        Returns: undefined;
      };
      advance_edition_stage: {
        Args: { p_edition_id: number; p_expected: string };
        Returns: undefined;
      };
      publish_edition_results: {
        Args: { p_edition_id: number };
        Returns: undefined;
      };
      get_published_odds: {
        Args: { p_edition_id: number };
        Returns: Plain<published_odds>[];
      };
      run_stat_query: {
        Args: { p_slug: string };
        Returns: Json;
      };
      /** Artyści z wyczerpanym limitem 3 startów. */
      get_banned_artists: {
        Args: Record<string, never>;
        Returns: Array<{ id: number; name: string }>;
      };
      get_song_of_the_day: {
        Args: Record<string, never>;
        Returns: number | null;
      };
      review_submission: {
        Args: { p_submission_id: number; p_status: entry_status_enum };
        Returns: undefined;
      };
      set_preselection_mode: {
        Args: { p_submission_id: number; p_mode: preselection_mode_enum; p_points?: number[] };
        Returns: undefined;
      };
      submit_preselection_vote_from_ranking: {
        Args: { p_submission_id: number };
        Returns: undefined;
      };
      update_preselection_info: {
        Args: { p_submission_id: number; p_name: string | null; p_closes_at: string | null; p_closed_at: string | null };
        Returns: undefined;
      };
      set_preselection_deadline: {
        Args: { p_submission_id: number; p_closes_at: string };
        Returns: undefined;
      };
      close_preselection: {
        Args: { p_submission_id: number; p_results?: Json; p_winner?: number };
        Returns: undefined;
      };
      submit_preselection_winner: {
        Args: { p_parent_id: number };
        Returns: number;
      };
      substitute_backup_song: {
        Args: { p_entry_id: number; p_backup_id: number };
        Returns: number;
      };
      merge_artists: {
        Args: { p_source: number; p_target: number; p_keep_name_as_alias?: boolean };
        Returns: undefined;
      };
      update_song_data: {
        Args: {
          p_song_id: number;
          p_title: string;
          p_youtube_url: string;
          p_spotify_url: string | null;
          p_recap_timestamp_sec: number | null;
          p_artist_ids: number[];
        };
        Returns: undefined;
      };
      admin_reset_user_password: {
        Args: { p_user_id: string };
        Returns: Array<{ email: string; password: string }>;
      };
    };
    Enums: {
      system_role_enum: system_role_enum;
      edition_status_enum: edition_status_enum;
      qualifiers_rule_enum: qualifiers_rule_enum;
      selection_type_enum: selection_type_enum;
      entry_status_enum: entry_status_enum;
      song_role_enum: song_role_enum;
      submission_kind_enum: submission_kind_enum;
      preselection_mode_enum: preselection_mode_enum;
      ranking_scope_enum: ranking_scope_enum;
      vote_bucket_enum: vote_bucket_enum;
      dsq_stage_enum: dsq_stage_enum;
      ticket_status_enum: ticket_status_enum;
      notification_status_enum: notification_status_enum;
      bookmaker_market_type_enum: bookmaker_market_type_enum;
    };
    CompositeTypes: Record<string, never>;
  };
}
