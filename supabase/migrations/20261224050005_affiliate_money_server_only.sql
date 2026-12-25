-- RELEASE ORDER: apply this only after the new app version is live. The version that is live today still approves commissions,
-- makes payouts, counts clicks and sends the sponsor form straight from the browser, so applying it earlier stops those from working.
-- @up
-- Drafts made by the old version marked their commission as paid before any money was sent.
update events.affiliate_commissions c set state = 'approved' from events.affiliate_payouts p where p.id = c.payout_id and p.state = 'draft' and p.deleted_at is null and c.state = 'paid';

drop policy if exists affiliate_commissions_member_all on events.affiliate_commissions;
drop policy if exists affiliate_commissions_member_read on events.affiliate_commissions;
create policy affiliate_commissions_member_read on events.affiliate_commissions for select to authenticated using (events.can_access_project(project_id));
drop policy if exists affiliate_payouts_member_all on events.affiliate_payouts;
drop policy if exists affiliate_payouts_member_read on events.affiliate_payouts;
create policy affiliate_payouts_member_read on events.affiliate_payouts for select to authenticated using (events.can_access_project(project_id));
revoke insert, update, delete on events.affiliate_commissions, events.affiliate_payouts from anon, authenticated;
revoke all on function events.log_affiliate_click(uuid, text, text, text, text) from public, anon, authenticated;
-- The sponsor form goes through the server now, which checks it and limits how often it can be sent.
drop policy if exists sponsor_enquiries_public_insert on events.sponsor_enquiries;
notify pgrst, 'reload schema';

-- @down
do $$
begin
  if to_regprocedure('events.sponsor_form_open(uuid, uuid)') is not null then
    drop policy if exists sponsor_enquiries_public_insert on events.sponsor_enquiries;
    create policy sponsor_enquiries_public_insert on events.sponsor_enquiries for insert to anon, authenticated
      with check (status = 'new' and sponsor_id is null and deleted_at is null and events.sponsor_form_open(event_id, project_id));
  end if;
end;
$$;
grant execute on function events.log_affiliate_click(uuid, text, text, text, text) to anon, authenticated;
grant insert, update, delete on events.affiliate_commissions, events.affiliate_payouts to authenticated;
drop policy if exists affiliate_commissions_member_read on events.affiliate_commissions;
create policy affiliate_commissions_member_all on events.affiliate_commissions for all to authenticated using (events.can_access_project(project_id)) with check (events.can_access_project(project_id));
drop policy if exists affiliate_payouts_member_read on events.affiliate_payouts;
create policy affiliate_payouts_member_all on events.affiliate_payouts for all to authenticated using (events.can_access_project(project_id)) with check (events.can_access_project(project_id));
notify pgrst, 'reload schema';
