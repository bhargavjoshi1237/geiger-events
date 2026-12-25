-- RELEASE ORDER: apply this only after the new app version is live. The page that is live today still calls this
-- function from the buyer's browser, so applying it earlier stops affiliates from earning commission.
-- @up
revoke all on function events.attribute_affiliate_order(uuid, text, text) from public, anon, authenticated;
grant execute on function events.attribute_affiliate_order(uuid, text, text) to service_role;
notify pgrst, 'reload schema';

-- @down
grant execute on function events.attribute_affiliate_order(uuid, text, text) to anon, authenticated;
notify pgrst, 'reload schema';
