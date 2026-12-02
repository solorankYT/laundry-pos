-- Run with psql as the database owner on a disposable database after all migrations.
-- Checks that shops and branches cannot see or change each other's data.
-- Auth identities are isolated test fixtures. The transaction rolls them back.
begin;

insert into auth.users (id, email) values
  ('a0000000-0000-4000-8000-00000000000a', 'owner-a@example.test'),
  ('a0000000-0000-4000-8000-0000000000a1', 'cashier-a1@example.test'),
  ('a0000000-0000-4000-8000-0000000000a9', 'manager-a1@example.test'),
  ('b0000000-0000-4000-8000-00000000000b', 'owner-b@example.test'),
  ('c0000000-0000-4000-8000-00000000000c', 'owner-c@example.test'),
  ('d0000000-0000-4000-8000-00000000000d', 'unassigned@example.test');

insert into public.shops (id, name) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'Shop A'),
  ('bbbbbbbb-0000-4000-8000-00000000000b', 'Shop B');
insert into public.shops (id, name, active) values
  ('cccccccc-0000-4000-8000-00000000000c', 'Suspended shop', false);
insert into public.branches (id, shop_id, name) values
  ('aaaaaaaa-1111-4000-8000-0000000000a1', 'aaaaaaaa-0000-4000-8000-00000000000a', 'A1'),
  ('aaaaaaaa-2222-4000-8000-0000000000a2', 'aaaaaaaa-0000-4000-8000-00000000000a', 'A2'),
  ('bbbbbbbb-1111-4000-8000-0000000000b1', 'bbbbbbbb-0000-4000-8000-00000000000b', 'B1'),
  ('cccccccc-1111-4000-8000-0000000000c1', 'cccccccc-0000-4000-8000-00000000000c', 'C1');
insert into public.staff_profiles (user_id, shop_id, branch_id, display_name, role) values
  ('a0000000-0000-4000-8000-00000000000a', 'aaaaaaaa-0000-4000-8000-00000000000a', null, 'Owner A', 'manager'),
  ('a0000000-0000-4000-8000-0000000000a1', 'aaaaaaaa-0000-4000-8000-00000000000a',
    'aaaaaaaa-1111-4000-8000-0000000000a1', 'Cashier A1', 'employee'),
  ('a0000000-0000-4000-8000-0000000000a9', 'aaaaaaaa-0000-4000-8000-00000000000a',
    'aaaaaaaa-1111-4000-8000-0000000000a1', 'Manager A1', 'manager'),
  ('b0000000-0000-4000-8000-00000000000b', 'bbbbbbbb-0000-4000-8000-00000000000b', null, 'Owner B', 'manager'),
  ('c0000000-0000-4000-8000-00000000000c', 'cccccccc-0000-4000-8000-00000000000c', null, 'Owner C', 'manager');
-- Same service name in two shops is allowed.
insert into public.services (id, shop_id, name, price) values
  (-2001, 'aaaaaaaa-0000-4000-8000-00000000000a', 'Wash', 100),
  (-2002, 'bbbbbbbb-0000-4000-8000-00000000000b', 'Wash', 120),
  (-2003, 'cccccccc-0000-4000-8000-00000000000c', 'Wash', 90);

-- A staff member cannot be attached to another shop's branch.
do $$
begin
  begin
    insert into public.staff_profiles (user_id, shop_id, branch_id, display_name, role)
    values ('d0000000-0000-4000-8000-00000000000d', 'aaaaaaaa-0000-4000-8000-00000000000a',
      'bbbbbbbb-1111-4000-8000-0000000000b1', 'Cross-shop', 'employee');
    raise exception 'Staff was attached to another shop''s branch';
  exception when foreign_key_violation then null;
  end;
end;
$$;

set local role authenticated;

-- Cashier of branch A1
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-4000-8000-0000000000a1","email":"cashier-a1@example.test"}', true);
do $$
declare
  order_id uuid;
begin
  order_id := public.save_order(gen_random_uuid(), null, 'Customer A1', null, null, null,
    '[{"id":-2001,"quantity":1}]', '[]', null, 100, null);
  if not exists (select 1 from public.orders where id = order_id and order_number = 'L-1'
      and branch_id = 'aaaaaaaa-1111-4000-8000-0000000000a1') then
    raise exception 'Branch staff order did not get claim L-1 in its own branch';
  end if;
  perform set_config('test.order_a1', order_id::text, true);

  begin
    perform public.save_order(gen_random_uuid(), null, 'Uses Shop B price', null, null, null,
      '[{"id":-2002,"quantity":1}]', '[]', null, 120, null);
    raise exception 'Order used another shop''s service';
  exception when invalid_parameter_value then null;
  end;

  begin
    perform public.save_order(gen_random_uuid(), null, 'Wrong branch', null, null, null,
      '[{"id":-2001,"quantity":1}]', '[]', null, 100, null, 'aaaaaaaa-2222-4000-8000-0000000000a2');
    raise exception 'Branch staff saved an order to another branch';
  exception when insufficient_privilege then null;
  end;

  if (select count(*) from public.shops) <> 1 or (select count(*) from public.branches) <> 2
      or (select count(*) from public.services) <> 1 then
    raise exception 'Cashier sees shops, branches, or services of other shops';
  end if;
end;
$$;

-- Owner of Shop A (all branches)
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-4000-8000-00000000000a","email":"owner-a@example.test"}', true);
do $$
declare
  order_id uuid;
begin
  begin
    perform public.save_order(gen_random_uuid(), null, 'No branch chosen', null, null, null,
      '[{"id":-2001,"quantity":1}]', '[]', null, 100, null);
    raise exception 'Owner of a multi-branch shop saved without choosing a branch';
  exception when invalid_parameter_value then null;
  end;

  begin
    perform public.save_order(gen_random_uuid(), null, 'Shop B branch', null, null, null,
      '[{"id":-2001,"quantity":1}]', '[]', null, 100, null, 'bbbbbbbb-1111-4000-8000-0000000000b1');
    raise exception 'Owner saved an order into another shop''s branch';
  exception when invalid_parameter_value then null;
  end;

  order_id := public.save_order(gen_random_uuid(), null, 'Customer A2', null, null, null,
    '[{"id":-2001,"quantity":1}]', '[]', null, 100, null, 'aaaaaaaa-2222-4000-8000-0000000000a2');
  if not exists (select 1 from public.orders where id = order_id and order_number = 'L-2'
      and branch_id = 'aaaaaaaa-2222-4000-8000-0000000000a2') then
    raise exception 'Owner order did not get claim L-2 in branch A2';
  end if;
  perform set_config('test.order_a2', order_id::text, true);
  perform public.record_order_payment(order_id, gen_random_uuid(), 'cash', 100);

  if (select count(*) from public.orders) <> 2 or (select count(*) from public.order_items) <> 2
      or (select count(*) from public.order_payments) <> 1 then
    raise exception 'Owner does not see every branch of the shop';
  end if;
end;
$$;

-- Cashier A1 cannot see or act on branch A2's order
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-4000-8000-0000000000a1","email":"cashier-a1@example.test"}', true);
do $$
begin
  if (select count(*) from public.orders) <> 1 then
    raise exception 'Branch staff can see another branch''s orders';
  end if;
  if exists (select 1 from public.order_items where order_id = current_setting('test.order_a2')::uuid)
      or not exists (select 1 from public.order_items where order_id = current_setting('test.order_a1')::uuid) then
    raise exception 'Branch staff see the wrong branch''s line items';
  end if;
  begin
    perform public.advance_order(current_setting('test.order_a2')::uuid, 'done');
    raise exception 'Branch staff changed another branch''s order';
  exception when no_data_found then null;
  end;
end;
$$;

-- Manager of branch A1 cannot see branch A2's payments or audit log
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-4000-8000-0000000000a9","email":"manager-a1@example.test"}', true);
do $$
declare
  order_a2 uuid := current_setting('test.order_a2')::uuid;
begin
  if exists (select 1 from public.order_payments where order_id = order_a2)
      or exists (select 1 from public.order_audit where order_id = order_a2)
      or exists (select 1 from public.order_items where order_id = order_a2) then
    raise exception 'Branch manager sees another branch''s order details';
  end if;
  if not exists (select 1 from public.order_audit where order_id = current_setting('test.order_a1')::uuid) then
    raise exception 'Branch manager cannot see their own branch''s audit log';
  end if;
end;
$$;

-- Owner of Shop B
select set_config('request.jwt.claims', '{"sub":"b0000000-0000-4000-8000-00000000000b","email":"owner-b@example.test"}', true);
do $$
declare
  order_id uuid;
  shop_a_order uuid := current_setting('test.order_a1')::uuid;
begin
  order_id := public.save_order(gen_random_uuid(), null, 'Customer B', null, null, null,
    '[{"id":-2002,"quantity":1}]', '[]', null, 120, null);
  if not exists (select 1 from public.orders where id = order_id and order_number = 'L-1') then
    raise exception 'Claim numbers are not counted per shop';
  end if;

  if (select count(*) from public.orders) <> 1 or exists (select 1 from public.orders where id = shop_a_order)
      or (select count(*) from public.staff_profiles) <> 1 or (select count(*) from public.services) <> 1 then
    raise exception 'Shop B can read Shop A data';
  end if;

  begin
    perform public.advance_order(shop_a_order, 'done');
    raise exception 'Shop B advanced a Shop A order';
  exception when no_data_found then null;
  end;
  begin
    perform public.record_order_payment(shop_a_order, gen_random_uuid(), 'cash', 100);
    raise exception 'Shop B recorded a payment on a Shop A order';
  exception when no_data_found then null;
  end;
  begin
    perform public.void_order(shop_a_order, 'Not ours');
    raise exception 'Shop B voided a Shop A order';
  exception when no_data_found then null;
  end;
  begin
    perform public.save_order(gen_random_uuid(), shop_a_order, 'Hijacked', null, null, null,
      '[{"id":-2002,"quantity":1}]', '[]', null, 120, now());
    raise exception 'Shop B edited a Shop A order';
  exception when no_data_found then null;
  end;
end;
$$;

-- Owner of a suspended shop
select set_config('request.jwt.claims', '{"sub":"c0000000-0000-4000-8000-00000000000c","email":"owner-c@example.test"}', true);
do $$
begin
  if public.get_staff_role() is not null or exists (select 1 from public.services)
      or exists (select 1 from public.shops) then
    raise exception 'Suspended shop still has access';
  end if;
  begin
    perform public.save_order(gen_random_uuid(), null, 'Suspended', null, null, null,
      '[{"id":-2003,"quantity":1}]', '[]', null, 90, null);
    raise exception 'Suspended shop saved an order';
  exception when insufficient_privilege then null;
  end;
end;
$$;

-- The shops' own data is untouched by the attempts above.
reset role;
do $$
begin
  if exists (select 1 from public.orders where customer_name = 'Hijacked')
      or exists (select 1 from public.orders where id = current_setting('test.order_a1')::uuid and status <> 'pending')
      or exists (select 1 from public.order_payments where order_id = current_setting('test.order_a1')::uuid) then
    raise exception 'A cross-shop attempt changed Shop A data';
  end if;
  begin
    insert into public.order_items (shop_id, order_id, service_id, service_name, price, quantity)
    values ('bbbbbbbb-0000-4000-8000-00000000000b', current_setting('test.order_a1')::uuid, -2002, 'Wash', 120, 1);
    raise exception 'A line item was linked to another shop''s order';
  exception when foreign_key_violation then null;
  end;
end;
$$;

rollback;
