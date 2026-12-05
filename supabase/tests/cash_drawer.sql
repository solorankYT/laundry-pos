-- Run with psql as the database owner on a disposable database after all migrations.
-- Follows one drawer through two shifts: opening check, payments, cash out, blind count,
-- difference note, change fund carried over, and the owner receiving the envelope.
-- Rolls back its fixture rows.
begin;

insert into auth.users (id, email) values
  ('81000000-0000-4000-8000-000000000081', 'owner-c@example.test'),
  ('82000000-0000-4000-8000-000000000082', 'joy-c@example.test'),
  ('83000000-0000-4000-8000-000000000083', 'ben-c@example.test'),
  ('84000000-0000-4000-8000-000000000084', 'owner-d@example.test');
insert into public.shops (id, name) values
  ('99999999-0000-4000-8000-000000000009', 'Cash Shop'),
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'Other Cash Shop');
insert into public.branches (id, shop_id, name) values
  ('99999999-1111-4000-8000-000000000091', '99999999-0000-4000-8000-000000000009', 'Main'),
  ('aaaaaaaa-1111-4000-8000-0000000000a1', 'aaaaaaaa-0000-4000-8000-00000000000a', 'Main');
insert into public.staff_profiles (user_id, shop_id, branch_id, display_name, role, must_change_password) values
  ('81000000-0000-4000-8000-000000000081', '99999999-0000-4000-8000-000000000009', null, 'Owner C', 'manager', false),
  ('82000000-0000-4000-8000-000000000082', '99999999-0000-4000-8000-000000000009',
    '99999999-1111-4000-8000-000000000091', 'Joy', 'employee', false),
  ('83000000-0000-4000-8000-000000000083', '99999999-0000-4000-8000-000000000009',
    '99999999-1111-4000-8000-000000000091', 'Ben', 'employee', false),
  ('84000000-0000-4000-8000-000000000084', 'aaaaaaaa-0000-4000-8000-00000000000a', null, 'Owner D', 'manager', false);
insert into public.services (id, shop_id, name, price) values
  (-9001, '99999999-0000-4000-8000-000000000009', 'Wash', 500);

-- Counting rules.
do $$
begin
  if laundry_private.count_cash('{"1000": 2, "500": 1, "20": 3, "coins": 12.50}') <> 2572.50 then
    raise exception 'count_cash added up wrongly';
  end if;
  begin
    perform laundry_private.count_cash('{"1000": -1}');
    raise exception 'negative bills accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform laundry_private.count_cash('{"1000": 1.5}');
    raise exception 'half a bill accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform laundry_private.count_cash('{"5000": 1}');
    raise exception 'unknown bill accepted';
  exception when invalid_parameter_value then null;
  end;
end $$;

set local role authenticated;

-- Joy starts the day: nothing open yet, the drawer should hold the change fund.
select set_config('request.jwt.claims', '{"sub":"82000000-0000-4000-8000-000000000082","email":"joy-c@example.test"}', true);
do $$
declare
  drawer jsonb := public.cash_drawer();
  shift uuid;
  paid_order uuid;
begin
  if drawer->'shift' <> 'null'::jsonb or (drawer->>'opening_expected')::numeric <> 1000 then
    raise exception 'A new drawer should expect the change fund: %', drawer;
  end if;
  shift := public.start_shift(1000);
  perform set_config('test.shift1', shift::text, true);

  -- Two cash orders, one GCash order, and P150 for detergent.
  paid_order := public.save_order(gen_random_uuid(), null, 'A', null, null, null, '[{"id":-9001,"quantity":1}]', '[]', null, 500, null);
  perform public.record_order_payment(paid_order, gen_random_uuid(), 'cash', 500);
  paid_order := public.save_order(gen_random_uuid(), null, 'B', null, null, null, '[{"id":-9001,"quantity":2}]', '[]', null, 1000, null);
  perform public.record_order_payment(paid_order, gen_random_uuid(), 'cash', 1000);
  paid_order := public.save_order(gen_random_uuid(), null, 'C', null, null, null, '[{"id":-9001,"quantity":1}]', '[]', null, 500, null);
  perform public.record_order_payment(paid_order, gen_random_uuid(), 'gcash', 500);
  perform public.record_cash_out(150, 'Detergent');

  drawer := public.cash_drawer();
  if (drawer->'shift'->>'id')::uuid <> shift
      or (drawer->'shift'->'payments'->>'cash')::int <> 2 or (drawer->'shift'->'payments'->>'gcash')::int <> 1
      or jsonb_array_length(drawer->'shift'->'cash_outs') <> 1
      or drawer->'shift'->>'opening_checked_by' <> 'Joy' then
    raise exception 'The open shift is not tracked correctly: %', drawer;
  end if;
  -- The blind count: no cash total before closing.
  if drawer::text ~ '2350' or drawer::text ~ 'expected"\s*:\s*2' then
    raise exception 'The drawer showed the expected cash before the count: %', drawer;
  end if;

  begin
    perform public.record_cash_out(50, '  ');
    raise exception 'cash out without a reason accepted';
  exception when invalid_parameter_value then null;
  end;
end $$;

-- Ben from the same branch closes it. Expected 1000 + 1500 - 150 = 2350; he counts 2300.
select set_config('request.jwt.claims', '{"sub":"83000000-0000-4000-8000-000000000083"}', true);
do $$
declare
  shift uuid := current_setting('test.shift1')::uuid;
  result jsonb;
begin
  begin
    perform public.close_shift(shift, '{"1000": 2, "100": 3}', 2500);
    raise exception 'left more in the drawer than was counted';
  exception when invalid_parameter_value then null;
  end;
  result := public.close_shift(shift, '{"1000": 2, "100": 3}', 1000);
  if (result->>'expected')::numeric <> 2350 or (result->>'counted')::numeric <> 2300
      or (result->>'difference')::numeric <> -50 or (result->>'gcash_sales')::numeric <> 500
      or (result->>'to_remit')::numeric <> 1300 or (result->>'cash_out_total')::numeric <> 150 then
    raise exception 'close_shift summary is wrong: %', result;
  end if;
  begin
    perform public.close_shift(shift, '{"1000": 3}', 1000);
    raise exception 'a count was changed after closing';
  exception when invalid_parameter_value then null;
  end;

  -- Joy did not count, so she cannot explain Ben's count; Ben can, once.
  perform public.explain_cash_difference(shift, 'count', 'Gave P50 too much change to customer B');
  begin
    perform public.explain_cash_difference(shift, 'count', 'Changed my mind');
    raise exception 'a reason was rewritten';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.receive_cash(shift, '{"1000": 1}');
    raise exception 'staff received cash';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.cash_history();
    raise exception 'staff read the cash history';
  exception when insufficient_privilege then null;
  end;
  perform 1 from public.cash_shifts;
  if found then raise exception 'staff read cash_shifts directly'; end if;
end $$;

-- The next payment opens a new shift that expects the P1,000 left behind.
select set_config('request.jwt.claims', '{"sub":"82000000-0000-4000-8000-000000000082","email":"joy-c@example.test"}', true);
do $$
declare
  paid_order uuid;
  drawer jsonb;
begin
  paid_order := public.save_order(gen_random_uuid(), null, 'D', null, null, null, '[{"id":-9001,"quantity":1}]', '[]', null, 500, null);
  perform public.record_order_payment(paid_order, gen_random_uuid(), 'cash', 500);
  drawer := public.cash_drawer();
  if (drawer->'shift'->>'id')::uuid = current_setting('test.shift1')::uuid
      or (drawer->'shift'->>'opening_expected')::numeric <> 1000
      or drawer->'shift'->'opening_counted' <> 'null'::jsonb
      or (drawer->'shift'->'payments'->>'cash')::int <> 1 then
    raise exception 'A payment after closing did not open a new shift: %', drawer;
  end if;
  -- She finds only P980, so the new shift starts from what is really there.
  perform public.start_shift(980);
  perform set_config('test.shift2', drawer->'shift'->>'id', true);
end $$;

-- Owner D of another shop sees nothing and receives nothing.
select set_config('request.jwt.claims', '{"sub":"84000000-0000-4000-8000-000000000084"}', true);
do $$
begin
  if jsonb_array_length(public.cash_history()) <> 0 then
    raise exception 'another shop''s owner saw this shop''s shifts';
  end if;
  begin
    perform public.receive_cash(current_setting('test.shift1')::uuid, '{"1000": 1}');
    raise exception 'another shop''s owner received the cash';
  exception when no_data_found then null;
  end;
end $$;

-- The owner counts the envelope: P1,300 expected, P1,300 received.
select set_config('request.jwt.claims', '{"sub":"81000000-0000-4000-8000-000000000081"}', true);
do $$
declare
  history jsonb;
  result jsonb;
begin
  history := public.cash_history();
  if jsonb_array_length(history) <> 1 or history->0->>'closed_by' <> 'Ben'
      or history->0->>'difference_note' <> 'Gave P50 too much change to customer B'
      or (history->0->>'difference')::numeric <> -50
      or history->0->'received_at' <> 'null'::jsonb then
    raise exception 'cash_history is wrong: %', history;
  end if;
  result := public.receive_cash(current_setting('test.shift1')::uuid, '{"1000": 1, "100": 3}');
  if (result->>'difference')::numeric <> 0 then
    raise exception 'receive_cash difference is wrong: %', result;
  end if;
  begin
    perform public.receive_cash(current_setting('test.shift1')::uuid, '{"1000": 1}');
    raise exception 'cash received twice';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.receive_cash(current_setting('test.shift2')::uuid, '{"1000": 1}');
    raise exception 'an open shift was received';
  exception when invalid_parameter_value then null;
  end;

  -- Close shift 2 as the owner: 980 + 500 = 1480 expected.
  result := public.close_shift(current_setting('test.shift2')::uuid, '{"1000": 1, "200": 2, "50": 1, "20": 1, "coins": 10}', 1000);
  if (result->>'expected')::numeric <> 1480 or (result->>'difference')::numeric <> 0 then
    raise exception 'second shift summary is wrong: %', result;
  end if;

  perform public.save_change_fund(1500);
  if (select change_fund from public.shops where id = '99999999-0000-4000-8000-000000000009') <> 1500 then
    raise exception 'change fund not saved';
  end if;
  if (select count(*) from public.cash_shifts) <> 2 then
    raise exception 'the owner should read their shop''s shifts';
  end if;
end $$;

-- Staff cannot change the change fund.
select set_config('request.jwt.claims', '{"sub":"82000000-0000-4000-8000-000000000082"}', true);
do $$
begin
  perform public.save_change_fund(0);
  raise exception 'staff changed the change fund';
exception when insufficient_privilege then null;
end $$;

rollback;
