-- Run with psql as the database owner on a disposable database after all migrations.
-- Checks the optional payment date (owners only, from the order's day up to today, still in the
-- open shift) and the app admin's reset of chosen parts of a shop. Rolls back its fixture rows.
begin;

insert into auth.users (id, email) values
  ('2b000000-0000-4000-8000-0000000000b1', 'owner-paydate@example.test'),
  ('2b000000-0000-4000-8000-0000000000b2', 'cashier-paydate@example.test'),
  ('2b000000-0000-4000-8000-0000000000b3', 'admin-reset@example.test');
insert into public.shops (id, name) values
  ('2b000000-0000-4000-8000-00000000000b', 'Reset Shop'),
  ('2b000000-0000-4000-8000-00000000000c', 'Other Shop');
insert into public.branches (id, shop_id, name) values
  ('2b000000-1111-4000-8000-0000000000b1', '2b000000-0000-4000-8000-00000000000b', 'Main'),
  ('2b000000-1111-4000-8000-0000000000c1', '2b000000-0000-4000-8000-00000000000c', 'Main');
insert into public.staff_profiles (user_id, shop_id, branch_id, display_name, role, must_change_password) values
  ('2b000000-0000-4000-8000-0000000000b1', '2b000000-0000-4000-8000-00000000000b', null, 'Owner Pay', 'manager', false),
  ('2b000000-0000-4000-8000-0000000000b2', '2b000000-0000-4000-8000-00000000000b',
    '2b000000-1111-4000-8000-0000000000b1', 'Cashier Pay', 'employee', false);
insert into public.services (id, shop_id, name, price) values
  (-7001, '2b000000-0000-4000-8000-00000000000b', 'Wash', 100),
  (-7002, '2b000000-0000-4000-8000-00000000000c', 'Wash', 100);
select laundry_private.add_app_admin('admin-reset@example.test');

set local role authenticated;

-- Cashier: pays today, but cannot date a payment on an earlier day.
select set_config('request.jwt.claims', '{"sub":"2b000000-0000-4000-8000-0000000000b2"}', true);
do $$
declare
  today date := (now() at time zone 'Asia/Manila')::date;
  oid uuid;
begin
  oid := public.save_order(gen_random_uuid(), null, 'Cashier order', null, null, null,
    '[{"id":-7001,"quantity":1}]', '[]', null, 100, null);
  begin
    perform public.record_order_payment(oid, gen_random_uuid(), 'cash', 100, today - 1);
    raise exception 'A cashier dated a payment on an earlier day';
  exception when insufficient_privilege then null;
  end;
  perform public.record_order_payment(oid, gen_random_uuid(), 'cash', 100, today);
  if (select (recorded_at at time zone 'Asia/Manila')::date from public.order_payments where order_id = oid) <> today then
    raise exception 'A payment dated today was not recorded today';
  end if;
end;
$$;

-- Owner: a late order paid today counts today; one paid on its own day counts that day.
select set_config('request.jwt.claims', '{"sub":"2b000000-0000-4000-8000-0000000000b1"}', true);
do $$
declare
  today date := (now() at time zone 'Asia/Manila')::date;
  oid uuid;
  pay public.order_payments%rowtype;
begin
  oid := public.save_order(gen_random_uuid(), null, 'Late paid today', null, null, null,
    '[{"id":-7001,"quantity":1}]', '[]', 'cash', 100, null,
    '2b000000-1111-4000-8000-0000000000b1', p_order_date => today - 5);
  if (select (recorded_at at time zone 'Asia/Manila')::date from public.order_payments where order_id = oid) <> today then
    raise exception 'A late order''s payment without a date was not dated today';
  end if;

  oid := public.save_order(gen_random_uuid(), null, 'Late paid that day', null, null, null,
    '[{"id":-7001,"quantity":1}]', '[]', 'gcash', 100, null,
    '2b000000-1111-4000-8000-0000000000b1', p_order_date => today - 5, p_paid_on => today - 5);
  select * into pay from public.order_payments where order_id = oid;
  if (pay.recorded_at at time zone 'Asia/Manila')::date <> today - 5 then
    raise exception 'The payment was not dated on the chosen day';
  end if;
  if pay.shift_id is null or exists (select 1 from public.cash_shifts where id = pay.shift_id and closed_at is not null) then
    raise exception 'A dated payment did not go into the open shift';
  end if;

  -- Never before the order's own day, never a future day, never without a payment.
  oid := public.save_order(gen_random_uuid(), null, 'Pay later', null, null, null,
    '[{"id":-7001,"quantity":1}]', '[]', null, 100, null,
    '2b000000-1111-4000-8000-0000000000b1', p_order_date => today - 2);
  begin
    perform public.record_order_payment(oid, gen_random_uuid(), 'cash', 100, today - 3);
    raise exception 'A payment was dated before its order';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.record_order_payment(oid, gen_random_uuid(), 'cash', 100, today + 1);
    raise exception 'A payment was dated in the future';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.save_order(gen_random_uuid(), null, 'No payment', null, null, null,
      '[{"id":-7001,"quantity":1}]', '[]', null, 100, null,
      '2b000000-1111-4000-8000-0000000000b1', p_paid_on => today);
    raise exception 'A payment date was saved without a payment';
  exception when invalid_parameter_value then null;
  end;
  perform public.record_order_payment(oid, gen_random_uuid(), 'cash', 100, today - 1);
  if (select (recorded_at at time zone 'Asia/Manila')::date from public.order_payments where order_id = oid) <> today - 1 then
    raise exception 'A later payment was not dated on the chosen day';
  end if;

  -- The owner cannot reset the shop: that is for the app admin.
  begin
    perform public.admin_reset_tenant('2b000000-0000-4000-8000-00000000000b', array['orders'], 'Reset Shop');
    raise exception 'An owner reset the shop';
  exception when insufficient_privilege then null;
  end;
end;
$$;

-- A customer, and an order in the other shop that a reset must not touch.
reset role;
insert into public.customers (shop_id, name) values ('2b000000-0000-4000-8000-00000000000b', 'Saved Customer');
insert into public.expenses (shop_id, spent_on, category, amount, recorded_by)
values ('2b000000-0000-4000-8000-00000000000b', (now() at time zone 'Asia/Manila')::date, 'rent', 50,
  '2b000000-0000-4000-8000-0000000000b1');
insert into public.orders (shop_id, branch_id, order_number, customer_name, subtotal, total, created_by)
values ('2b000000-0000-4000-8000-00000000000c', '2b000000-1111-4000-8000-0000000000c1', 'L-1', 'Other', 100, 100,
  '2b000000-0000-4000-8000-0000000000b3');
set local role authenticated;

-- App admin: the shop name must match, numbers need orders, then each chosen part goes.
select set_config('request.jwt.claims', '{"sub":"2b000000-0000-4000-8000-0000000000b3"}', true);
do $$
declare
  shop uuid := '2b000000-0000-4000-8000-00000000000b';
  result jsonb;
begin
  begin
    perform public.admin_reset_tenant(shop, array['orders'], 'Wrong Name');
    raise exception 'A reset ran with the wrong shop name';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.admin_reset_tenant(shop, array['numbers'], 'Reset Shop');
    raise exception 'Claim numbers restarted while orders remain';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.admin_reset_tenant(shop, array['nothing'], 'Reset Shop');
    raise exception 'A reset ran with an unknown part';
  exception when invalid_parameter_value then null;
  end;

  -- Cash and customers alone first; orders, expenses and claim numbers after (checked below).
  result := public.admin_reset_tenant(shop, array['cash', 'customers'], ' Reset Shop ');
  if (result->>'customers')::int < 1 or (result->>'cash_shifts')::int < 1 then
    raise exception 'Cash or customers were not reset: %', result;
  end if;
end;
$$;

-- Checked as the database owner: the app admin cannot read a shop's rows.
reset role;
do $$
declare
  shop uuid := '2b000000-0000-4000-8000-00000000000b';
begin
  if exists (select 1 from public.cash_shifts where shop_id = shop)
      or exists (select 1 from public.customers where shop_id = shop)
      or exists (select 1 from public.order_payments where shop_id = shop and shift_id is not null)
      or (select count(*) from public.order_payments where shop_id = shop) <> 4 then
    raise exception 'Resetting cash and customers left the wrong records';
  end if;
end;
$$;

set local role authenticated;
do $$
declare
  result jsonb := public.admin_reset_tenant('2b000000-0000-4000-8000-00000000000b',
    array['orders', 'expenses', 'numbers'], 'Reset Shop');
begin
  if (result->>'orders')::int <> 4 or (result->>'expenses')::int <> 1 then
    raise exception 'Orders or expenses were not reset: %', result;
  end if;
end;
$$;

reset role;
do $$
declare
  shop uuid := '2b000000-0000-4000-8000-00000000000b';
begin
  if exists (select 1 from public.orders where shop_id = shop)
      or exists (select 1 from public.order_payments where shop_id = shop)
      or exists (select 1 from public.order_audit where shop_id = shop)
      or (select next_order_number from public.shops where id = shop) <> 1 then
    raise exception 'The reset left orders, payments or the claim number';
  end if;
  if not exists (select 1 from public.services where shop_id = shop)
      or not exists (select 1 from public.staff_profiles where shop_id = shop)
      or not exists (select 1 from public.orders where shop_id = '2b000000-0000-4000-8000-00000000000c') then
    raise exception 'The reset removed prices, staff or another shop''s orders';
  end if;
end;
$$;

set local role authenticated;
-- The next order starts again at L-1.
select set_config('request.jwt.claims', '{"sub":"2b000000-0000-4000-8000-0000000000b1"}', true);
do $$
declare
  oid uuid;
begin
  oid := public.save_order(gen_random_uuid(), null, 'Fresh start', null, null, null,
    '[{"id":-7001,"quantity":1}]', '[]', null, 100, null, '2b000000-1111-4000-8000-0000000000b1');
  if (select order_number from public.orders where id = oid) <> 'L-1' then
    raise exception 'The first order after a reset is not L-1';
  end if;
end;
$$;

rollback;
