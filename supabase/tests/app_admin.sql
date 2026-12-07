-- Run with psql as the database owner on a disposable database after all migrations.
-- Checks that only app admins see and change tenants, billing and plans; that "paid this month"
-- and unpaid months follow recorded payments; and that the manage-staff helpers for app admins
-- are for the Edge Function only. Rolls back its fixture rows.
begin;

insert into auth.users (id, email) values
  ('a1000000-0000-4000-8000-0000000000a1', 'admin@example.test'),
  ('a2000000-0000-4000-8000-0000000000a2', 'owner-x@example.test'),
  ('a3000000-0000-4000-8000-0000000000a3', 'staff-x@example.test'),
  ('a4000000-0000-4000-8000-0000000000a4', 'new-owner@example.test'),
  ('a5000000-0000-4000-8000-0000000000a5', 'new-staff@example.test');
insert into public.shops (id, name) values ('aaaaaaaa-0000-4000-8000-00000000000a', 'Admin Shop X');
insert into public.branches (id, shop_id, name) values
  ('aaaaaaaa-1111-4000-8000-0000000000a1', 'aaaaaaaa-0000-4000-8000-00000000000a', 'Main'),
  ('aaaaaaaa-1111-4000-8000-0000000000a2', 'aaaaaaaa-0000-4000-8000-00000000000a', 'Annex');
insert into public.staff_profiles (user_id, shop_id, branch_id, display_name, role) values
  ('a2000000-0000-4000-8000-0000000000a2', 'aaaaaaaa-0000-4000-8000-00000000000a', null, 'Owner X', 'manager'),
  ('a3000000-0000-4000-8000-0000000000a3', 'aaaaaaaa-0000-4000-8000-00000000000a',
    'aaaaaaaa-1111-4000-8000-0000000000a1', 'Staff X', 'employee');
select laundry_private.add_app_admin('ADMIN@example.test');

-- Every shop gets a billing row as soon as it exists, starting this month at no fee.
do $$
begin
  perform 1 from laundry_private.shop_accounts
  where shop_id = 'aaaaaaaa-0000-4000-8000-00000000000a' and monthly_fee = 0
    and billing_start = date_trunc('month', now() at time zone 'Asia/Manila')::date;
  if not found then raise exception 'a new shop did not get a billing row'; end if;
end $$;

-- Permissions: admin pages for signed-in users (checked inside), Edge Function helpers for the
-- service role only, and the billing tables for nobody but the database.
do $$
begin
  if not has_function_privilege('authenticated', 'public.admin_tenants()', 'execute')
      or has_function_privilege('anon', 'public.admin_tenants()', 'execute')
      or has_function_privilege('authenticated', 'public.app_admin_create_tenant(uuid, uuid, text, text, text, bigint, numeric)', 'execute')
      or has_function_privilege('authenticated', 'public.app_admin_reset(uuid, uuid)', 'execute')
      or not has_function_privilege('service_role', 'public.app_admin_add_staff(uuid, uuid, uuid, text, text)', 'execute')
      or has_table_privilege('authenticated', 'laundry_private.subscription_payments', 'select')
      or has_table_privilege('authenticated', 'laundry_private.shop_accounts', 'select') then
    raise exception 'app admin functions or tables have the wrong permissions';
  end if;
end $$;

-- A shop owner is not an app admin.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a2000000-0000-4000-8000-0000000000a2"}', true);
do $$
begin
  if public.is_app_admin() then raise exception 'a shop owner must not be an app admin'; end if;
  begin
    perform * from public.admin_tenants();
    raise exception 'a shop owner listed every tenant';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.admin_save_tenant('aaaaaaaa-0000-4000-8000-00000000000a', 'Renamed', true, null, null, null);
    raise exception 'a shop owner changed a tenant through the admin functions';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.admin_record_payment('aaaaaaaa-0000-4000-8000-00000000000a', current_date, 1, 'cash', current_date, null);
    raise exception 'a shop owner recorded their own subscription payment';
  exception when insufficient_privilege then null;
  end;
end $$;

-- The app admin sees the tenant and changes its subscription.
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-4000-8000-0000000000a1","email":"admin@example.test"}', true);
do $$
declare
  row record;
  plan_id bigint;
  payment uuid;
  this_month date := date_trunc('month', now() at time zone 'Asia/Manila')::date;
begin
  if not public.is_app_admin() then raise exception 'the app admin was not recognised'; end if;

  select * into row from public.admin_tenants() where shop_id = 'aaaaaaaa-0000-4000-8000-00000000000a';
  if row.owners <> 'Owner X' or row.owner_emails <> 'owner-x@example.test' or row.branches <> 2
      or row.active_staff <> 2 or row.paid_this_month or row.unpaid_months <> 0 then
    raise exception 'tenant overview is wrong: %', row;
  end if;

  plan_id := public.admin_save_plan(null, ' Test plan ', 750, 300, 'For tests', true, true, null, false, null);
  -- Billed for the last three months, nothing paid yet.
  perform public.admin_save_subscription('aaaaaaaa-0000-4000-8000-00000000000a', plan_id, 750,
    (this_month - interval '2 months')::date + 14);
  select * into row from public.admin_tenants() where shop_id = 'aaaaaaaa-0000-4000-8000-00000000000a';
  if row.plan_name <> 'Test plan' or row.monthly_fee <> 750 or row.unpaid_months <> 3
      or row.billing_start <> (this_month - interval '2 months')::date then
    raise exception 'subscription was not saved: %', row;
  end if;

  payment := public.admin_record_payment('aaaaaaaa-0000-4000-8000-00000000000a', this_month + 9, 750, 'gcash', current_date, ' Dec ');
  select * into row from public.admin_tenants() where shop_id = 'aaaaaaaa-0000-4000-8000-00000000000a';
  if not row.paid_this_month or row.paid_amount <> 750 or row.unpaid_months <> 2 then
    raise exception 'payment did not mark this month paid: %', row;
  end if;
  if not (public.admin_tenant('aaaaaaaa-0000-4000-8000-00000000000a')->'payments' @>
      jsonb_build_array(jsonb_build_object('id', payment, 'period', this_month, 'note', 'Dec', 'method', 'gcash'))) then
    raise exception 'payment was not stored as the first of the month';
  end if;

  begin
    perform public.admin_record_payment('aaaaaaaa-0000-4000-8000-00000000000a', this_month, 750, 'cash', current_date, null);
    raise exception 'the same month was paid twice';
  exception when invalid_parameter_value then null;
  end;

  perform public.admin_delete_payment(payment);
  if (select paid_this_month from public.admin_tenants() where shop_id = 'aaaaaaaa-0000-4000-8000-00000000000a') then
    raise exception 'removing the payment did not mark the month unpaid';
  end if;

  -- A free shop is never unpaid.
  perform public.admin_save_subscription('aaaaaaaa-0000-4000-8000-00000000000a', null, 0, this_month);
  if (select unpaid_months from public.admin_tenants() where shop_id = 'aaaaaaaa-0000-4000-8000-00000000000a') <> 0 then
    raise exception 'a shop with no fee counted as unpaid';
  end if;
  if (select shops from public.admin_plans() p where p.id = plan_id) <> 0 then
    raise exception 'plan shop count is wrong';
  end if;
end $$;

-- Settings, texts, branches and staff.
do $$
declare
  detail jsonb;
  new_branch uuid;
begin
  perform public.admin_save_tenant('aaaaaaaa-0000-4000-8000-00000000000a', ' Admin Shop X2 ', true, 'Aling X', '0917', 'Pays by GCash');
  perform public.admin_save_sms('aaaaaaaa-0000-4000-8000-00000000000a', true, 1000, ' SHOPX ');
  detail := public.admin_tenant('aaaaaaaa-0000-4000-8000-00000000000a');
  if detail->>'name' <> 'Admin Shop X2' or detail->>'contact_name' <> 'Aling X' or detail->>'notes' <> 'Pays by GCash'
      or (detail->'sms'->>'monthly_limit')::int <> 1000 or detail->'sms'->>'sender_name' <> 'SHOPX'
      or jsonb_array_length(detail->'branches') <> 2 or jsonb_array_length(detail->'staff') <> 2 then
    raise exception 'tenant details are wrong: %', detail;
  end if;

  begin
    perform public.admin_save_sms('aaaaaaaa-0000-4000-8000-00000000000a', true, 10, 'TOOLONGNAME1');
    raise exception 'a sender name over 11 characters was saved';
  exception when invalid_parameter_value then null;
  end;

  -- A branch with staff cannot close; moving them first allows it.
  begin
    perform public.admin_save_branch('aaaaaaaa-0000-4000-8000-00000000000a', 'aaaaaaaa-1111-4000-8000-0000000000a1', 'Main', false);
    raise exception 'a branch with active staff was closed';
  exception when invalid_parameter_value then null;
  end;
  perform public.admin_save_staff('a3000000-0000-4000-8000-0000000000a3', 'Staff X', 'employee', true,
    'aaaaaaaa-1111-4000-8000-0000000000a2');
  perform public.admin_save_branch('aaaaaaaa-0000-4000-8000-00000000000a', 'aaaaaaaa-1111-4000-8000-0000000000a1', 'Main', false);
  begin
    perform public.admin_save_branch('aaaaaaaa-0000-4000-8000-00000000000a', 'aaaaaaaa-1111-4000-8000-0000000000a2', 'Annex', false);
    raise exception 'a shop lost its last open branch';
  exception when invalid_parameter_value then null;
  end;
  new_branch := public.admin_save_branch('aaaaaaaa-0000-4000-8000-00000000000a', null, 'Sta. Mesa', true);
  if not (public.admin_tenant('aaaaaaaa-0000-4000-8000-00000000000a')->'branches' @>
      jsonb_build_array(jsonb_build_object('id', new_branch, 'name', 'Sta. Mesa', 'active', true))) then
    raise exception 'new branch was not added';
  end if;

  -- Staff cannot be put on a closed branch.
  begin
    perform public.admin_save_staff('a3000000-0000-4000-8000-0000000000a3', 'Staff X', 'employee', true,
      'aaaaaaaa-1111-4000-8000-0000000000a1');
    raise exception 'staff were moved to a closed branch';
  exception when invalid_parameter_value then null;
  end;

  -- Suspending the shop turns off its staff's access.
  perform public.admin_save_tenant('aaaaaaaa-0000-4000-8000-00000000000a', 'Admin Shop X2', false, null, null, null);
end $$;

select set_config('request.jwt.claims', '{"sub":"a2000000-0000-4000-8000-0000000000a2"}', true);
do $$
begin
  if public.get_staff_role() is not null then
    raise exception 'staff of a suspended shop still have access';
  end if;
end $$;

-- The Edge Function's helpers: create a tenant with an owner, add staff, reset a password.
reset role;
select set_config('request.jwt.claims', '', true);
select set_config('test.standard_plan', (select id::text from laundry_private.plans where name = 'Standard'), true);
set local role service_role;
do $$
declare
  new_shop uuid;
begin
  begin
    perform public.app_admin_create_tenant('a2000000-0000-4000-8000-0000000000a2',
      'a4000000-0000-4000-8000-0000000000a4', 'Sneaky', 'Main', 'Me', null, 0);
    raise exception 'a shop owner created a tenant';
  exception when insufficient_privilege then null;
  end;

  new_shop := public.app_admin_create_tenant('a1000000-0000-4000-8000-0000000000a1',
    'a4000000-0000-4000-8000-0000000000a4', ' Fresh Laundry ', ' Cubao ', ' Aling Fresh ',
    current_setting('test.standard_plan')::bigint, 899);
  perform set_config('test.new_shop', new_shop::text, true);

  perform public.app_admin_add_staff('a1000000-0000-4000-8000-0000000000a1', new_shop,
    'a5000000-0000-4000-8000-0000000000a5', 'Ate New', 'employee');

  if public.app_admin_reset('a1000000-0000-4000-8000-0000000000a1', 'a3000000-0000-4000-8000-0000000000a3')
      <> 'staff-x@example.test' then
    raise exception 'reset returned the wrong email';
  end if;
  begin
    perform public.app_admin_reset('a3000000-0000-4000-8000-0000000000a3', 'a2000000-0000-4000-8000-0000000000a2');
    raise exception 'a staff member reset someone''s password through the admin helper';
  exception when insufficient_privilege then null;
  end;
end $$;

reset role;
do $$
declare
  new_shop uuid := current_setting('test.new_shop')::uuid;
  standard_plan bigint := current_setting('test.standard_plan')::bigint;
begin
  perform 1 from public.shops s
  join public.branches b on b.shop_id = s.id and b.name = 'Cubao'
  join laundry_private.shop_accounts a on a.shop_id = s.id and a.plan_id = standard_plan and a.monthly_fee = 899
  join public.staff_profiles p on p.shop_id = s.id and p.user_id = 'a4000000-0000-4000-8000-0000000000a4'
    and p.role = 'manager' and p.branch_id is null and p.must_change_password and p.display_name = 'Aling Fresh'
  where s.id = new_shop and s.name = 'Fresh Laundry'
    and s.sms_monthly_limit = (select sms_monthly_limit from laundry_private.plans where id = standard_plan);
  if not found then raise exception 'new tenant was not set up correctly'; end if;

  perform 1 from public.staff_profiles p
  join public.branches b on b.id = p.branch_id and b.name = 'Cubao'
  where p.user_id = 'a5000000-0000-4000-8000-0000000000a5' and p.must_change_password;
  if not found then raise exception 'new staff did not get the only branch'; end if;

  perform 1 from public.staff_profiles where user_id = 'a3000000-0000-4000-8000-0000000000a3' and must_change_password;
  if not found then raise exception 'reset did not require a new password'; end if;
end $$;

rollback;
