-- Run with psql as the database owner on a disposable database after all migrations.
-- Checks the delete functions: owners delete customers and cash outs (staff only their own
-- cash outs, while the shift is open); staff
-- accounts are deleted only when never used; the app admin deletes branches, plans and whole
-- shops. Rolls back its fixture rows.
begin;

insert into auth.users (id, email) values
  ('de000000-0000-4000-8000-0000000000a0', 'admin-del@example.test'),
  ('de000000-0000-4000-8000-0000000000a1', 'owner-del@example.test'),
  ('de000000-0000-4000-8000-0000000000a2', 'cashier-del@example.test'),
  ('de000000-0000-4000-8000-0000000000a3', 'typo-del@example.test'),
  ('de000000-0000-4000-8000-0000000000b1', 'owner-gone@example.test');
insert into public.shops (id, name) values
  ('de000000-0000-4000-8000-00000000000a', 'Delete Shop'),
  ('de000000-0000-4000-8000-00000000000b', 'Test Shop To Remove');
insert into public.branches (id, shop_id, name) values
  ('de000000-1111-4000-8000-0000000000a1', 'de000000-0000-4000-8000-00000000000a', 'Main'),
  ('de000000-1111-4000-8000-0000000000b1', 'de000000-0000-4000-8000-00000000000b', 'Main'),
  ('de000000-1111-4000-8000-0000000000b2', 'de000000-0000-4000-8000-00000000000b', 'Typo branch');
insert into public.staff_profiles (user_id, shop_id, branch_id, display_name, role, must_change_password) values
  ('de000000-0000-4000-8000-0000000000a1', 'de000000-0000-4000-8000-00000000000a', null, 'Owner Del', 'manager', false),
  ('de000000-0000-4000-8000-0000000000a2', 'de000000-0000-4000-8000-00000000000a',
    'de000000-1111-4000-8000-0000000000a1', 'Cashier Del', 'employee', false),
  ('de000000-0000-4000-8000-0000000000a3', 'de000000-0000-4000-8000-00000000000a',
    'de000000-1111-4000-8000-0000000000a1', 'Typo Del', 'employee', false),
  ('de000000-0000-4000-8000-0000000000b1', 'de000000-0000-4000-8000-00000000000b', null, 'Owner Gone', 'manager', false);
insert into public.services (id, shop_id, name, price) values
  (-7001, 'de000000-0000-4000-8000-00000000000a', 'Wash', 100),
  (-7002, 'de000000-0000-4000-8000-00000000000b', 'Wash', 100);
select laundry_private.add_app_admin('admin-del@example.test');
insert into laundry_private.plans (name, monthly_price) values ('Unused plan', 1), ('Used plan', 1);
update laundry_private.shop_accounts set plan_id = (select id from laundry_private.plans where name = 'Used plan')
where shop_id = 'de000000-0000-4000-8000-00000000000a';

set local role authenticated;

-- Cashier: takes an order (so the account has activity) and opens a shift with a cash out.
select set_config('request.jwt.claims', '{"sub":"de000000-0000-4000-8000-0000000000a2"}', true);
do $$
declare
  shift uuid;
begin
  perform public.save_order(gen_random_uuid(), null, 'Maria', '09171234567', null, null,
    '[{"id":-7001,"quantity":1}]', '[]', null, 100, null);
  shift := public.start_shift(1000);
  perform set_config('test.cash_out', public.record_cash_out(50, 'Wrong amount')::text, true);
  perform set_config('test.shift', shift::text, true);
  begin
    perform public.delete_customer((select id from public.customers where name = 'Maria'));
    raise exception 'A cashier deleted a customer';
  exception when insufficient_privilege then null;
  end;
end;
$$;

-- Another cashier cannot delete the first cashier's cash out.
select set_config('request.jwt.claims', '{"sub":"de000000-0000-4000-8000-0000000000a3"}', true);
do $$
begin
  perform public.delete_cash_out(current_setting('test.cash_out')::uuid);
  raise exception 'A cashier deleted someone else''s cash out';
exception when insufficient_privilege then null;
end;
$$;

-- Owner: deletes a customer with orders (the orders stay) and the cash out of the open shift.
select set_config('request.jwt.claims', '{"sub":"de000000-0000-4000-8000-0000000000a1"}', true);
do $$
declare
  maria uuid := (select id from public.customers where name = 'Maria');
  second_out uuid;
begin
  perform public.delete_customer(maria);
  if exists (select 1 from public.customers where id = maria)
      or not exists (select 1 from public.orders where customer_name = 'Maria' and customer_id is null) then
    raise exception 'Deleting a customer did not keep their orders unlinked';
  end if;
  begin
    perform public.delete_customer(maria);
    raise exception 'A deleted customer was deleted again';
  exception when no_data_found then null;
  end;

  perform public.delete_cash_out(current_setting('test.cash_out')::uuid);
  if exists (select 1 from public.cash_outs where id = current_setting('test.cash_out')::uuid) then
    raise exception 'The cash out was not deleted';
  end if;

  second_out := public.record_cash_out(20, 'Ice');
  perform public.close_shift(current_setting('test.shift')::uuid, '{"100": 9, "20": 4}', 980);
  -- The owner can still delete it; the counted shift should then have had P20 more.
  perform public.delete_cash_out(second_out);
  if (select cash_out_total from public.cash_shifts where id = current_setting('test.shift')::uuid) <> 0 then
    raise exception 'Deleting a counted shift''s cash out did not update the shift';
  end if;
end;
$$;

-- The Edge Function's checks for deleting staff logins (service role only).
reset role;
do $$
begin
  if has_function_privilege('authenticated', 'public.staff_admin_delete(uuid, uuid)', 'execute')
      or has_function_privilege('authenticated', 'public.app_admin_delete_staff(uuid, uuid)', 'execute')
      or has_function_privilege('authenticated', 'public.app_admin_delete_tenant(uuid, uuid, text)', 'execute')
      or not has_function_privilege('service_role', 'public.app_admin_delete_tenant(uuid, uuid, text)', 'execute') then
    raise exception 'Delete helpers are open to the wrong roles';
  end if;
end;
$$;
set local role service_role;
do $$
declare
  owner uuid := 'de000000-0000-4000-8000-0000000000a1';
begin
  if public.staff_admin_delete(owner, 'de000000-0000-4000-8000-0000000000a3') <> 'typo-del@example.test' then
    raise exception 'An unused staff account could not be deleted';
  end if;
  begin
    perform public.staff_admin_delete(owner, 'de000000-0000-4000-8000-0000000000a2');
    raise exception 'A staff account with orders could be deleted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.staff_admin_delete(owner, owner);
    raise exception 'An owner could delete their own account';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.staff_admin_delete('de000000-0000-4000-8000-0000000000a2', 'de000000-0000-4000-8000-0000000000a3');
    raise exception 'A cashier could delete a staff account';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.staff_admin_delete(owner, 'de000000-0000-4000-8000-0000000000b1');
    raise exception 'An owner could delete another shop''s staff';
  exception when no_data_found then null;
  end;
  begin
    perform public.app_admin_delete_staff('de000000-0000-4000-8000-0000000000b1', 'de000000-0000-4000-8000-0000000000a3');
    raise exception 'A shop owner used the app admin staff delete';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.app_admin_delete_staff('de000000-0000-4000-8000-0000000000a0', 'de000000-0000-4000-8000-0000000000b1');
    raise exception 'The app admin deleted a shop''s only owner';
  exception when invalid_parameter_value then null;
  end;

  -- Deleting a whole shop needs its exact name, and only the app admin.
  begin
    perform public.app_admin_delete_tenant('de000000-0000-4000-8000-0000000000a1', 'de000000-0000-4000-8000-00000000000b', 'Test Shop To Remove');
    raise exception 'A shop owner deleted a shop';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.app_admin_delete_tenant('de000000-0000-4000-8000-0000000000a0', 'de000000-0000-4000-8000-00000000000b', 'Test shop');
    raise exception 'A shop was deleted without its exact name';
  exception when invalid_parameter_value then null;
  end;
end;
$$;

-- Shop B gets orders, payments, cash and customers, so deleting it covers every table.
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"de000000-0000-4000-8000-0000000000b1"}', true);
do $$
declare
  shift uuid;
begin
  shift := public.start_shift(500, 'de000000-1111-4000-8000-0000000000b1');
  perform public.save_order(gen_random_uuid(), null, 'Juan', '09181234567', null, null,
    '[{"id":-7002,"quantity":1}]', '[]', 'cash', 100, null, 'de000000-1111-4000-8000-0000000000b1');
  perform public.record_cash_out(10, 'Soap', 'de000000-1111-4000-8000-0000000000b1');
end;
$$;

-- App admin: branches and plans.
select set_config('request.jwt.claims', '{"sub":"de000000-0000-4000-8000-0000000000a0"}', true);
do $$
declare
  unused_plan bigint;
  used_plan bigint;
begin
  begin
    perform public.admin_delete_branch('de000000-1111-4000-8000-0000000000b1');
    raise exception 'A branch with orders was deleted';
  exception when invalid_parameter_value then null;
  end;
  perform public.admin_delete_branch('de000000-1111-4000-8000-0000000000b2');
  begin
    perform public.admin_delete_branch('de000000-1111-4000-8000-0000000000a1');
    raise exception 'A shop''s only branch was deleted';
  exception when invalid_parameter_value then null;
  end;

  select id into unused_plan from public.admin_plans() where name = 'Unused plan';
  select id into used_plan from public.admin_plans() where name = 'Used plan';
  perform public.admin_delete_plan(unused_plan);
  begin
    perform public.admin_delete_plan(used_plan);
    raise exception 'A plan in use was deleted';
  exception when invalid_parameter_value then null;
  end;
  if exists (select 1 from public.admin_plans() where id = unused_plan) then
    raise exception 'The unused plan was not deleted';
  end if;
end;
$$;

-- Owners cannot use the admin deletes.
select set_config('request.jwt.claims', '{"sub":"de000000-0000-4000-8000-0000000000a1"}', true);
do $$
begin
  begin
    perform public.admin_delete_plan(-1);
    raise exception 'An owner deleted a plan';
  exception when insufficient_privilege then null;
  end;
end;
$$;

-- App admin deletes shop B and everything in it; shop A is untouched.
reset role;
set local role service_role;
do $$
declare
  logins uuid[];
begin
  logins := public.app_admin_delete_tenant('de000000-0000-4000-8000-0000000000a0',
    'de000000-0000-4000-8000-00000000000b', ' Test Shop To Remove ');
  if logins <> array['de000000-0000-4000-8000-0000000000b1'::uuid] then
    raise exception 'The shop''s logins were not returned for removal';
  end if;
end;
$$;
reset role;
do $$
declare
  shop_b uuid := 'de000000-0000-4000-8000-00000000000b';
begin
  if exists (select 1 from public.shops where id = shop_b)
      or exists (select 1 from public.orders where shop_id = shop_b)
      or exists (select 1 from public.order_payments where shop_id = shop_b)
      or exists (select 1 from public.cash_shifts where shop_id = shop_b)
      or exists (select 1 from public.customers where shop_id = shop_b)
      or exists (select 1 from public.staff_profiles where shop_id = shop_b)
      or exists (select 1 from laundry_private.shop_accounts where shop_id = shop_b) then
    raise exception 'Deleting a shop left records behind';
  end if;
  if not exists (select 1 from public.orders where shop_id = 'de000000-0000-4000-8000-00000000000a') then
    raise exception 'Deleting one shop touched another';
  end if;
  -- The login can now be removed without anything pointing at it.
  delete from auth.users where id = 'de000000-0000-4000-8000-0000000000b1';
end;
$$;

rollback;
