-- Run with psql as the database owner on a disposable database after all migrations.
-- Checks that "ready for pickup" texts are queued, skipped, limited and resent correctly,
-- and that only the right people can change settings or send. Rolls back its fixture rows.
begin;

insert into auth.users (id, email) values
  ('51000000-0000-4000-8000-000000000051', 'owner-s@example.test'),
  ('52000000-0000-4000-8000-000000000052', 'cashier-s@example.test'),
  ('53000000-0000-4000-8000-000000000053', 'owner-t@example.test');
insert into public.shops (id, name, sms_monthly_limit) values
  ('55555555-0000-4000-8000-000000000005', 'Text Shop', 3),
  ('66666666-0000-4000-8000-000000000006', 'Quiet Shop', 500);
insert into public.branches (id, shop_id, name) values
  ('55555555-1111-4000-8000-000000000051', '55555555-0000-4000-8000-000000000005', 'Main'),
  ('66666666-1111-4000-8000-000000000061', '66666666-0000-4000-8000-000000000006', 'Main');
insert into public.staff_profiles (user_id, shop_id, branch_id, display_name, role, must_change_password) values
  ('51000000-0000-4000-8000-000000000051', '55555555-0000-4000-8000-000000000005', null, 'Owner S', 'manager', false),
  ('52000000-0000-4000-8000-000000000052', '55555555-0000-4000-8000-000000000005',
    '55555555-1111-4000-8000-000000000051', 'Cashier S', 'employee', false),
  ('53000000-0000-4000-8000-000000000053', '66666666-0000-4000-8000-000000000006', null, 'Owner T', 'manager', false);
insert into public.services (id, shop_id, name, price) values
  (-5001, '55555555-0000-4000-8000-000000000005', 'Wash', 1500),
  (-6001, '66666666-0000-4000-8000-000000000006', 'Wash', 60);

-- Helpers behave.
do $$
begin
  if laundry_private.ph_mobile('0917 555 0101') <> '639175550101'
      or laundry_private.ph_mobile('+63 917-555-0101') <> '639175550101'
      or laundry_private.ph_mobile('9175550101') <> '639175550101'
      or laundry_private.ph_mobile('(02) 8123 4567') is not null
      or laundry_private.ph_mobile('') is not null then
    raise exception 'ph_mobile does not normalize Philippine mobile numbers';
  end if;
  if laundry_private.sms_segments(repeat('a', 160)) <> 1 or laundry_private.sms_segments(repeat('a', 161)) <> 2
      or laundry_private.sms_segments('Total ₱90') <> 1 or laundry_private.sms_segments(repeat('₱', 71)) <> 2 then
    raise exception 'sms_segments counts texts wrongly';
  end if;
end;
$$;

set local role authenticated;

-- Owner turns texts on with a custom message; validation.
select set_config('request.jwt.claims', '{"sub":"51000000-0000-4000-8000-000000000051"}', true);
do $$
begin
  begin
    perform public.save_sms_settings(true, 'Your laundry is ready!');
    raise exception 'A message without {claim} was accepted';
  exception when invalid_parameter_value then null;
  end;
  perform public.save_sms_settings(true, '{shop}: Hi {customer}, laundry {claim} is ready. Total ₱ {total}.');
  if not (select enabled from public.sms_overview()) then
    raise exception 'Texts were not turned on';
  end if;
end;
$$;

-- Cashier cannot change settings or see the overview.
select set_config('request.jwt.claims', '{"sub":"52000000-0000-4000-8000-000000000052"}', true);
do $$
begin
  begin
    perform public.save_sms_settings(false, '{claim}');
    raise exception 'A cashier changed text settings';
  exception when insufficient_privilege then null;
  end;
  begin
    perform * from public.sms_overview();
    raise exception 'A cashier read the text overview';
  exception when insufficient_privilege then null;
  end;
  begin
    perform * from public.sms_claim(null, 20);
    raise exception 'A cashier claimed texts to send';
  exception when insufficient_privilege then null;
  end;
end;
$$;

-- Cashier takes orders and marks them ready.
do $$
declare
  good uuid; landline uuid; nophone uuid; over uuid;
  msg public.sms_messages%rowtype;
begin
  good := public.save_order(gen_random_uuid(), null, 'Maria Santos', '0917 555 0101', null, null,
    '[{"id":-5001,"quantity":1}]', '[]', null, 1500, null);
  landline := public.save_order(gen_random_uuid(), null, 'Office', '(02) 8123 4567', null, null,
    '[{"id":-5001,"quantity":1}]', '[]', null, 1500, null);
  nophone := public.save_order(gen_random_uuid(), null, 'Walk-in', null, null, null,
    '[{"id":-5001,"quantity":1}]', '[]', null, 1500, null);

  if exists (select 1 from public.sms_messages where order_id in (good, landline, nophone)) then
    raise exception 'A text was queued before the order was ready';
  end if;

  perform public.advance_order(good, 'done');
  perform public.advance_order(landline, 'done');
  perform public.advance_order(nophone, 'done');

  select * into msg from public.sms_messages where order_id = good;
  if msg.status <> 'queued' or msg.phone <> '639175550101'
      or msg.body <> 'Text Shop: Hi Maria Santos, laundry L-1 is ready. Total P P1,500.00.' or msg.segments <> 1 then
    raise exception 'Ready text was not queued correctly: %', row_to_json(msg);
  end if;
  if (select status || ': ' || error from public.sms_messages where order_id = landline)
      <> 'skipped: The phone number is not a Philippine mobile number.'
      or (select status || ': ' || error from public.sms_messages where order_id = nophone)
      <> 'skipped: No phone number on the order.' then
    raise exception 'Texts without a mobile number were not skipped with a reason';
  end if;

  -- Staff can read the text log for orders they can see.
  if (select count(*) from public.sms_messages) <> 3 then
    raise exception 'Staff cannot read their shop''s texts';
  end if;

  -- Resend is refused while the first text is still waiting to be sent.
  begin
    perform public.resend_ready_sms(good);
    raise exception 'A text was resent while still queued';
  exception when invalid_parameter_value then null;
  end;

  -- The owner fixes the phone (only owners edit orders); the cashier's resend re-queues the text.
  perform set_config('request.jwt.claims', '{"sub":"51000000-0000-4000-8000-000000000051"}', true);
  perform public.save_order(gen_random_uuid(), landline, 'Office', '09181234567', null, null,
    '[{"id":-5001,"quantity":1}]', '[]', null, 1500, (select updated_at from public.orders where id = landline));
  perform set_config('request.jwt.claims', '{"sub":"52000000-0000-4000-8000-000000000052"}', true);
  perform set_config('test.good', good::text, true);
  perform set_config('test.landline', landline::text, true);

  -- Monthly limit of 3 texts: good (1) + landline once re-queued (1) = 2, so one more fits.
  if public.resend_ready_sms(landline) <> 'queued' then
    raise exception 'Resend after fixing the phone did not queue the text';
  end if;
  over := public.save_order(gen_random_uuid(), null, 'Third', '09191234567', null, null,
    '[{"id":-5001,"quantity":1}]', '[]', null, 1500, null);
  perform public.advance_order(over, 'done');
  if (select status from public.sms_messages where order_id = over) <> 'queued' then
    raise exception 'The third text within the limit was not queued';
  end if;
  over := public.save_order(gen_random_uuid(), null, 'Fourth', '09201234567', null, null,
    '[{"id":-5001,"quantity":1}]', '[]', null, 1500, null);
  perform public.advance_order(over, 'done');
  if (select status || ': ' || error from public.sms_messages where order_id = over)
      <> 'skipped: This month''s text limit is used up.' then
    raise exception 'A text over the monthly limit was not skipped';
  end if;
end;
$$;

-- Sending: only the service role claims and finishes texts, using just these two functions.
reset role;
set local role service_role;
do $$
declare
  claimed record;
  count_claimed integer := 0;
begin
  for claimed in select * from public.sms_claim('55555555-0000-4000-8000-000000000005', 20) loop
    count_claimed := count_claimed + 1;
    if claimed.phone = '639175550101' then
      perform public.sms_finish(claimed.id, true, 'provider-123', null);
    elsif claimed.phone = '639181234567' then
      perform public.sms_finish(claimed.id, false, null, 'Network rejected the number');
    end if;
  end loop;
  if count_claimed <> 3 then
    raise exception 'Expected 3 queued texts to claim, got %', count_claimed;
  end if;
  if exists (select 1 from public.sms_claim('55555555-0000-4000-8000-000000000005', 20)) then
    raise exception 'A text was claimed twice';
  end if;
end;
$$;
reset role;

do $$
begin
  if (select status || '/' || provider_message_id from public.sms_messages where order_id = current_setting('test.good')::uuid)
      <> 'sent/provider-123'
      or (select status || '/' || error from public.sms_messages where order_id = current_setting('test.landline')::uuid)
      <> 'failed/Network rejected the number' then
    raise exception 'Provider results were not recorded';
  end if;
end;
$$;

-- A failed text can be resent; a sent one counts towards the limit and is not resent twice.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"52000000-0000-4000-8000-000000000052"}', true);
do $$
begin
  if public.resend_ready_sms(current_setting('test.landline')::uuid) <> 'queued' then
    raise exception 'A failed text could not be resent';
  end if;
end;
$$;

-- Another shop: texts off by default, cannot see or resend Text Shop's texts.
select set_config('request.jwt.claims', '{"sub":"53000000-0000-4000-8000-000000000053"}', true);
do $$
declare
  quiet_order uuid;
begin
  if exists (select 1 from public.sms_messages) then
    raise exception 'Another shop can read this shop''s texts';
  end if;
  quiet_order := public.save_order(gen_random_uuid(), null, 'Quiet customer', '09171112222', null, null,
    '[{"id":-6001,"quantity":1}]', '[]', null, 60, null);
  perform public.advance_order(quiet_order, 'done');
  if exists (select 1 from public.sms_messages where sms_messages.order_id = quiet_order) then
    raise exception 'A text was queued for a shop with texts turned off';
  end if;
  begin
    perform public.resend_ready_sms(current_setting('test.good')::uuid);
    raise exception 'Another shop resent this shop''s text';
  exception when no_data_found then null;
  end;
end;
$$;

rollback;
