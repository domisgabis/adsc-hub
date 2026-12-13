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

export const USER_ROLE_VALUES = [
  'moderator',
  'technician',
  'deputy_admin',
  'admin',
] as const;

export type user_role_enum = (typeof USER_ROLE_VALUES)[number];

/**
 * Jedyna rola użytkownika w public.profiles.role.
 * Rozszerzenie o nową rolę wymaga dopisania jej do USER_ROLE_VALUES.
 */
export type UserRole = user_role_enum;
export type system_role_enum = user_role_enum;

export const PANEL_ROLES: readonly UserRole[] = [
  'moderator',
  'technician',
  'deputy_admin',
  'admin',
] as const;

export type edition_status_enum =
  | 'draft'
  | 'submissions_open'
  | 'submissions_review'
  | 'heats_draw'
  | 'heats_voting'
  | 'heats_show'
  | 'final_draw'
  | 'final_voting'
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

export type ranking_scope_enum = 'edition' | 'heat' | 'final';

export type vote_bucket_enum =
  | 'heat_jury'
  | 'host_jury'
  | 'non_heat_voter'
  | 'final_jury'
  | 'final_tele';

export type ticket_kind_enum = 'bug' | 'idea';

export type ticket_status_enum = 'open' | 'in_progress' | 'resolved' | 'closed';

export type notification_status_enum = 'pending' | 'sent' | 'failed';

export type bookmaker_market_type_enum = 'to_qualify_final' | 'to_win_edition';

// ============================================================================
// Tabele i widoki bazy danych
// ============================================================================

export interface countries {
  id: string;
  code: string;
  name: string;
  flag_url: string | null;
  created_at?: string;
}

export interface profiles {
  id: string;
  display_name: string | null;
  country_id: string | null;
  role: UserRole | null;
  email_reminders_enabled: boolean;
  banned_until_edition_number: number | null;
  ban_reason: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface invites {
  id: string;
  token: string;
  role: UserRole | null;
  created_by: string | null;
  expires_at: string | null;
  used_at: string | null;
  used_by: string | null;
  created_at: string;
}

export interface artists {
  id: string;
  canonical_name: string;
  notes: string | null;
  created_at?: string;
}

export interface artist_aliases {
  id: string;
  artist_id: string;
  alias_name: string;
  created_at?: string;
}

export interface editions {
  id: string;
  edition_number: number;
  title: string;
  status: edition_status_enum;
  host_user_id: string | null;
  host_overridden: boolean;
  heats_count: number;
  qualifiers_rule: qualifiers_rule_enum;
  submissions_opens_at: string | null;
  submissions_closes_at: string | null;
  heats_voting_opens_at: string | null;
  heats_voting_closes_at: string | null;
  final_voting_opens_at: string | null;
  final_voting_closes_at: string | null;
  results_published_at: string | null;
  bookmaker_open: boolean;
  bookmaker_published: boolean;
  bookmaker_published_at: string | null;
  created_at?: string;
}

export interface heats {
  id: string;
  edition_id: string;
  heat_number: number;
  name: string;
  is_final: boolean;
  qualifiers_count: number | null;
  qualifiers_manual_override: boolean;
  voting_open: boolean;
  results_published: boolean;
  created_at?: string;
}

export interface heat_point_rules {
  id: string;
  heat_id: string;
  rank_position: number;
  points: number;
}

export interface entries {
  id: string;
  edition_id: string;
  user_id: string;
  country_id: string;
  selection_type: selection_type_enum;
  status: entry_status_enum;
  is_host_entry: boolean;
  heat_id: string | null;
  running_order: number | null;
  qualified_to_final: boolean;
  is_dsq: boolean;
  dsq_reason: string | null;
  dsq_at: string | null;
  submitted_at: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at?: string;
}

export interface entry_songs {
  id: string;
  entry_id: string;
  title: string;
  youtube_url: string;
  recap_timestamp_sec: number | null;
  song_role: song_role_enum;
  backup_priority: number | null;
  is_approved_for_edition: boolean;
  created_at?: string;
}

export interface song_artists {
  song_id: string;
  artist_id: string;
  artist_order: number;
}

export interface preselection_votes {
  id: string;
  entry_id: string;
  song_id: string;
  voter_user_id: string;
  points: number;
  created_at?: string;
}

export interface user_rankings {
  id: string;
  user_id: string;
  edition_id: string;
  scope: ranking_scope_enum;
  heat_id: string | null;
  updated_at?: string;
}

export interface user_ranking_items {
  ranking_id: string;
  song_id: string;
  position: number;
}

export interface votes {
  id: string;
  heat_id: string | null;
  voter_user_id: string;
  voter_country_id: string | null;
  vote_bucket: vote_bucket_enum;
  submitted_at?: string;
}

export interface vote_items {
  id: string;
  vote_id: string;
  song_id: string;
  rank_position: number;
  points_awarded: number;
  zeroed_by_dsq: boolean;
  created_at?: string;
}

export interface support_tickets {
  id: string;
  user_id: string;
  kind: ticket_kind_enum;
  title: string;
  description: string;
  status: ticket_status_enum;
  created_at?: string;
  updated_at?: string;
}

export interface email_templates {
  id: string;
  event_key: string;
  subject: string;
  body_html: string;
  is_enabled: boolean;
  updated_by: string | null;
  updated_at?: string;
}

export interface discord_notifications {
  id: string;
  event_type: string;
  channel_key: string | null;
  payload: Json;
  status: notification_status_enum;
  error_message: string | null;
  created_by: string | null;
  created_at?: string;
  sent_at: string | null;
}

export interface stat_queries {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  sql_query: string;
  is_public: boolean;
  created_by: string | null;
  created_at?: string;
}

export interface bookmaker_odds {
  id: string;
  edition_id: string;
  market_type: bookmaker_market_type_enum;
  voter_user_id: string;
  entry_id: string;
  probability_pct: number;
  is_locked: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface bookmaker_published_odds {
  edition_id: string;
  market_type: bookmaker_market_type_enum;
  entry_id: string;
  country_id: string;
  country_name: string;
  country_code: string;
  flag_url: string | null;
  avg_probability_pct: number;
  sum_probability_pct: number;
  votes_count: number;
}

// ============================================================================
// Definicja schematu dla klienta @supabase/supabase-js
// ============================================================================

type TableDef<Row, Insert = Partial<Row>, Update = Partial<Row>> = {
  Row: Row;
  Insert: Insert;
  Update: Update;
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
    };
    Views: {
      bookmaker_published_odds: {
        Row: bookmaker_published_odds;
        Relationships: [];
      };
    };
    Functions: {
      validate_invite_token: {
        Args: { p_token: string };
        Returns: unknown;
      };
      get_available_countries: {
        Args: Record<string, never>;
        Returns: unknown;
      };
      complete_invited_registration: {
        Args: { p_token: string; p_user_id: string; p_display_name: string; p_country_id: string };
        Returns: unknown;
      };
      submit_vote_from_ranking: {
        Args: { p_heat_id: string; p_vote_bucket: vote_bucket_enum };
        Returns: unknown;
      };
      recalculate_heat_qualifiers: {
        Args: { p_heat_id: string };
        Returns: unknown;
      };
      apply_dsq_for_missing_vote: {
        Args: { p_edition_id: string; p_user_id: string; p_reason: string };
        Returns: unknown;
      };
      close_bookmaker_and_publish: {
        Args: { p_edition_id: string };
        Returns: unknown;
      };
    };
    Enums: {
      user_role_enum: user_role_enum;
      edition_status_enum: edition_status_enum;
      qualifiers_rule_enum: qualifiers_rule_enum;
      selection_type_enum: selection_type_enum;
      entry_status_enum: entry_status_enum;
      song_role_enum: song_role_enum;
      ranking_scope_enum: ranking_scope_enum;
      vote_bucket_enum: vote_bucket_enum;
      ticket_kind_enum: ticket_kind_enum;
      ticket_status_enum: ticket_status_enum;
      notification_status_enum: notification_status_enum;
      bookmaker_market_type_enum: bookmaker_market_type_enum;
    };
    CompositeTypes: Record<string, never>;
  };
}
