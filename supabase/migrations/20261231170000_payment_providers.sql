-- Events: which provider takes a project's money
--
--   payment_settings.card_provider  who takes cards: the organization's Stripe account or its Square one
--   payment_settings.paypal         whether PayPal and Venmo are offered as well
--
-- The accounts themselves are in the shared pay schema (geiger-dash). Run this before the app code.

-- @up
alter table events.payment_settings add column if not exists card_provider text not null default 'stripe';
alter table events.payment_settings drop constraint if exists payment_settings_card_provider_check;
alter table events.payment_settings add constraint payment_settings_card_provider_check check (card_provider in ('stripe', 'square'));
alter table events.payment_settings add column if not exists paypal boolean not null default false;

-- @down
alter table events.payment_settings drop column if exists paypal;
alter table events.payment_settings drop constraint if exists payment_settings_card_provider_check;
alter table events.payment_settings drop column if exists card_provider;
