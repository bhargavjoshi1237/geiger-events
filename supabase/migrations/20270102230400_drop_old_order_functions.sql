-- RELEASE ORDER: apply this only after the new app version is live, together with 20270102230000 and 20270102230200.
-- Removes earlier versions of two order functions, in case a database still has them. The old buy_ticket was open to
-- signed-out visitors and trusted the caller's price; the current one can only be called by the server.
-- @up
drop function if exists events.buy_ticket(uuid, text, text, text, numeric, integer, numeric, jsonb, text, text, text, text, text);
drop function if exists events.issue_order_refund(uuid, numeric, text, text, text, text);

notify pgrst, 'reload schema';

-- @down
-- Nothing to undo: the old versions must not come back.
