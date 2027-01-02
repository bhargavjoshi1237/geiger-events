-- RELEASE ORDER: apply this only after the new app version is live. The pages that are live today still sign guests up
-- through these two functions, so applying it earlier stops sign-ups.
-- @up
revoke all on function events.register(uuid, uuid, text, text, text, integer, jsonb, text, text, jsonb, boolean, boolean, text, boolean) from public, anon, authenticated;
grant execute on function events.register(uuid, uuid, text, text, text, integer, jsonb, text, text, jsonb, boolean, boolean, text, boolean) to service_role;
revoke all on function events.has_waitlisted_registration(uuid, text) from public, anon, authenticated;
grant execute on function events.has_waitlisted_registration(uuid, text) to service_role;
notify pgrst, 'reload schema';

-- @down
grant execute on function events.register(uuid, uuid, text, text, text, integer, jsonb, text, text, jsonb, boolean, boolean, text, boolean) to anon, authenticated;
grant execute on function events.has_waitlisted_registration(uuid, text) to anon, authenticated;
notify pgrst, 'reload schema';
