-- Wyzwalacze zgłoszeń działają z uprawnieniami użytkownika i sprawdzają bana.
grant execute on function private.is_banned_for(uuid, integer) to authenticated;

revoke all on function private.submission_open_for_owner(bigint) from public, anon;
grant execute on function private.submission_open_for_owner(bigint) to authenticated;
revoke all on function private.is_preselection_song(bigint) from public, anon, authenticated;
