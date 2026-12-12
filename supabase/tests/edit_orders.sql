-- Run with psql as the database owner on a disposable database after all migrations.
-- Checks order editing: staff can edit like owners, a paid order can be edited while its total
-- stays the same, and released orders cannot be edited. Rolls back its fixture rows.
begin;

insert into auth.users (id, email) values
  ('2b000000-0000-4000-8000-0000000000a1', 'owner-edit@example.test'),
  ('2b000000-0000-4000-8000-0000000000a2', 'cashier-edit@example.test');
insert into public.shops (id, name) values ('2b000000-0000-4000-8000-00000000000a', 'Edit Orders Shop');
insert into public.branches (id, shop_id, name) values
  ('2b000000-1111-4000-8000-0000000000a1', '2b000000-0000-4000-8000-00000000000a', 'Main');
insert into public.staff_profiles (user_id, shop_id, branch_id, display_name, role, must_change_password) values
  ('2b000000-0000-4000-8000-0000000000a1', '2b000000-0000-4000-8000-00000000000a', null, 'Owner Edit', 'manager', false),
  ('2b000000-0000-4000-8000-0000000000a2', '2b000000-0000-4000-8000-00000000000a',
    '2b000000-1111-4000-8000-0000000000a1', 'Cashier Edit', 'employee', false);
insert into public.services (id, shop_id, name, price) values
  (-5001, '2b000000-0000-4000-8000-00000000000a', 'Wash', 100),
  (-5002, '2b000000-0000-4000-8000-00000000000a', 'Dry', 100),
  (-5003, '2b000000-0000-4000-8000-00000000000a', 'Fold', 50);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"2b000000-0000-4000-8000-0000000000a2"}', true);
do $$
declare
  unpaid uuid;
  paid uuid;
  o public.orders%rowtype;
begin
  -- Staff edit an unpaid order, price included.
  unpaid := public.save_order(gen_random_uuid(), null, 'Ana', null, null, null,
    '[{"id":-5001,"quantity":1}]', '[]', null, 100, null);
  select * into o from public.orders where id = unpaid;
  perform public.save_order(gen_random_uuid(), unpaid, 'Ana Cruz', '09170000000', null, 'Extra',
    '[{"id":-5001,"quantity":2}]', '[]', null, 200, o.updated_at);
  select * into o from public.orders where id = unpaid;
  if o.customer_name <> 'Ana Cruz' or o.total <> 200 or o.payment_status then
    raise exception 'Staff could not edit an unpaid order: %', row_to_json(o);
  end if;

  -- A paid order: details and services can change while the total stays the same.
  perform public.start_shift(0);
  paid := public.save_order(gen_random_uuid(), null, 'Ben', null, null, null,
    '[{"id":-5001,"quantity":1}]', '[]', 'cash', 100, null);
  select * into o from public.orders where id = paid;
  perform public.save_order(gen_random_uuid(), paid, 'Ben Reyes', null, null, 'Swap wash for dry',
    '[{"id":-5002,"quantity":1}]', '[]', null, 100, o.updated_at);
  select * into o from public.orders where id = paid;
  if o.customer_name <> 'Ben Reyes' or not o.payment_status or o.total <> 100
      or (select service_id from public.order_items where order_id = paid) <> -5002 then
    raise exception 'A paid order was not edited as expected: %', row_to_json(o);
  end if;
  begin
    perform public.save_order(gen_random_uuid(), paid, 'Ben Reyes', null, null, null,
      '[{"id":-5002,"quantity":1},{"id":-5003,"quantity":1}]', '[]', null, 150, o.updated_at);
    raise exception 'A paid order''s total changed';
  exception when invalid_parameter_value then null;
  end;
  if (select amount from public.order_payments where order_id = paid) <> 100 then
    raise exception 'The payment of an edited order changed';
  end if;

  -- Released orders stay locked.
  perform public.advance_order(paid, 'done');
  perform public.advance_order(paid, 'released');
  select * into o from public.orders where id = paid;
  begin
    perform public.save_order(gen_random_uuid(), paid, 'Late change', null, null, null,
      '[{"id":-5002,"quantity":1}]', '[]', null, 100, o.updated_at);
    raise exception 'A released order was edited';
  exception when invalid_parameter_value then null;
  end;
end;
$$;

rollback;
