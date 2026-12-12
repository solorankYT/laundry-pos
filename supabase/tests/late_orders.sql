-- Run with psql as the database owner on a disposable database after all migrations.
-- Checks late orders: an owner can enter a new order under an earlier day (up to 7 days back),
-- staff cannot, and a payment taken with it is still recorded now. Rolls back its fixture rows.
begin;

insert into auth.users (id, email) values
  ('1a000000-0000-4000-8000-0000000000a1', 'owner-late@example.test'),
  ('1a000000-0000-4000-8000-0000000000a2', 'cashier-late@example.test');
insert into public.shops (id, name) values ('1a000000-0000-4000-8000-00000000000a', 'Late Shop');
insert into public.branches (id, shop_id, name) values
  ('1a000000-1111-4000-8000-0000000000a1', '1a000000-0000-4000-8000-00000000000a', 'Main');
insert into public.staff_profiles (user_id, shop_id, branch_id, display_name, role, must_change_password) values
  ('1a000000-0000-4000-8000-0000000000a1', '1a000000-0000-4000-8000-00000000000a', null, 'Owner Late', 'manager', false),
  ('1a000000-0000-4000-8000-0000000000a2', '1a000000-0000-4000-8000-00000000000a',
    '1a000000-1111-4000-8000-0000000000a1', 'Cashier Late', 'employee', false);
insert into public.services (id, shop_id, name, price) values (-6001, '1a000000-0000-4000-8000-00000000000a', 'Wash', 100);

set local role authenticated;

-- Cashier: can save today's date, but not an earlier day.
select set_config('request.jwt.claims', '{"sub":"1a000000-0000-4000-8000-0000000000a2"}', true);
do $$
declare
  today date := (now() at time zone 'Asia/Manila')::date;
  oid uuid;
begin
  oid := public.save_order(gen_random_uuid(), null, 'Today', null, null, null,
    '[{"id":-6001,"quantity":1}]', '[]', null, 100, null, p_order_date => today);
  if (select entered_at from public.orders where id = oid) is not null then
    raise exception 'An order for today was marked as entered late';
  end if;
  begin
    perform public.save_order(gen_random_uuid(), null, 'Yesterday', null, null, null,
      '[{"id":-6001,"quantity":1}]', '[]', null, 100, null, p_order_date => today - 1);
    raise exception 'A cashier entered an order for an earlier day';
  exception when insufficient_privilege then null;
  end;
end;
$$;

-- Owner: enters yesterday's missed order, paid in cash now.
select set_config('request.jwt.claims', '{"sub":"1a000000-0000-4000-8000-0000000000a1"}', true);
do $$
declare
  today date := (now() at time zone 'Asia/Manila')::date;
  oid uuid;
  o public.orders%rowtype;
begin
  perform public.start_shift(0);
  oid := public.save_order(gen_random_uuid(), null, 'Missed', null, null, null,
    '[{"id":-6001,"quantity":1}]', '[]', 'cash', 100, null,
    '1a000000-1111-4000-8000-0000000000a1', p_order_date => today - 1);
  select * into o from public.orders where id = oid;
  if (o.created_at at time zone 'Asia/Manila')::date <> today - 1 or o.entered_at is null then
    raise exception 'The late order is not dated yesterday: %', o.created_at;
  end if;
  if (select (recorded_at at time zone 'Asia/Manila')::date from public.order_payments where order_id = oid) <> today
      or (select shift_id from public.order_payments where order_id = oid) is null then
    raise exception 'The late order''s payment was not recorded now in the open shift';
  end if;

  -- Seven days back is the limit; never a future day; never on an edit.
  perform public.save_order(gen_random_uuid(), null, 'Week', null, null, null,
    '[{"id":-6001,"quantity":1}]', '[]', null, 100, null,
    '1a000000-1111-4000-8000-0000000000a1', p_order_date => today - 7);
  begin
    perform public.save_order(gen_random_uuid(), null, 'Too old', null, null, null,
      '[{"id":-6001,"quantity":1}]', '[]', null, 100, null,
      '1a000000-1111-4000-8000-0000000000a1', p_order_date => today - 8);
    raise exception 'An order was entered more than 7 days back';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.save_order(gen_random_uuid(), null, 'Future', null, null, null,
      '[{"id":-6001,"quantity":1}]', '[]', null, 100, null,
      '1a000000-1111-4000-8000-0000000000a1', p_order_date => today + 1);
    raise exception 'An order was entered for a future day';
  exception when invalid_parameter_value then null;
  end;
  select * into o from public.orders where customer_name = 'Today';
  begin
    perform public.save_order(gen_random_uuid(), o.id, 'Today', null, null, null,
      '[{"id":-6001,"quantity":1}]', '[]', null, 100, o.updated_at, p_order_date => today - 1);
    raise exception 'An existing order''s date was changed';
  exception when invalid_parameter_value then null;
  end;
end;
$$;

rollback;
