-- Run with psql as the database owner on a disposable database after all migrations.
-- Checks the free trial and plan features: Basic has texts but not Expenses, Standard has both
-- and is highlighted, a trial gives Expenses (not texts) until its last day, and a shop with
-- no plan keeps every feature. Rolls back its fixture rows.
begin;

insert into auth.users (id, email) values
  ('c1000000-0000-4000-8000-0000000000c1', 'prem-admin@example.test'),
  ('c2000000-0000-4000-8000-0000000000c2', 'prem-owner@example.test'),
  ('c3000000-0000-4000-8000-0000000000c3', 'prem-staff@example.test');
insert into public.shops (id, name) values ('cccccccc-0000-4000-8000-00000000000c', 'Premium Shop');
insert into public.branches (id, shop_id, name) values
  ('cccccccc-1111-4000-8000-0000000000c1', 'cccccccc-0000-4000-8000-00000000000c', 'Main');
insert into public.staff_profiles (user_id, shop_id, branch_id, display_name, role, must_change_password) values
  ('c2000000-0000-4000-8000-0000000000c2', 'cccccccc-0000-4000-8000-00000000000c', null, 'Prem Owner', 'manager', false),
  ('c3000000-0000-4000-8000-0000000000c3', 'cccccccc-0000-4000-8000-00000000000c',
    'cccccccc-1111-4000-8000-0000000000c1', 'Prem Staff', 'employee', false);
select laundry_private.add_app_admin('prem-admin@example.test');

do $$
declare
  basic bigint := (select id from laundry_private.plans where name = 'Basic');
  trial laundry_private.plans%rowtype;
begin
  select * into trial from laundry_private.plans where name = 'Free trial';
  if trial.id is null or trial.premium or trial.trial_days <> 14 or trial.monthly_price <> 0
      or trial.sms_monthly_limit <> 0 then
    raise exception 'the Free trial plan is missing or wrong: %', trial;
  end if;
  if (select premium or expenses or monthly_price <> 299 or sms_monthly_limit <> 50 from laundry_private.plans where id = basic)
      or not (select premium and expenses and featured and monthly_price = 499 and sms_monthly_limit = 250
              from laundry_private.plans where name = 'Standard')
      or (select count(*) from laundry_private.plans where featured) <> 1 then
    raise exception 'Basic should be 299 with 50 texts and no Expenses, Standard 499 with 250 texts, Expenses, highlighted';
  end if;
  perform set_config('test.basic', basic::text, true);
  perform set_config('test.trial', trial.id::text, true);
end $$;

create temporary table seen (plan jsonb) on commit drop;
grant all on seen to authenticated;

set local role authenticated;

-- No plan yet (a custom price): every feature stays on.
select set_config('request.jwt.claims', '{"sub":"c2000000-0000-4000-8000-0000000000c2"}', true);
do $$
begin
  if not (public.shop_plan()->>'premium')::boolean then
    raise exception 'a shop with no plan lost Premium';
  end if;
  perform public.save_sms_settings(true, 'Laundry {claim} is ready.');
  perform public.save_expense(null, (now() at time zone 'Asia/Manila')::date, 'rent', 100, null, null);
end $$;

-- The app admin puts the shop on Basic.
select set_config('request.jwt.claims', '{"sub":"c1000000-0000-4000-8000-0000000000c1"}', true);
do $$
begin
  perform public.admin_save_subscription('cccccccc-0000-4000-8000-00000000000c',
    current_setting('test.basic')::bigint, 499, (now() at time zone 'Asia/Manila')::date);
  if (select premium from public.admin_tenants() where shop_id = 'cccccccc-0000-4000-8000-00000000000c') then
    raise exception 'admin_tenants shows Premium for a Basic shop';
  end if;
end $$;

-- On Basic: texts, but no Expenses.
select set_config('request.jwt.claims', '{"sub":"c2000000-0000-4000-8000-0000000000c2"}', true);
do $$
declare
  plan jsonb := public.shop_plan();
begin
  if (plan->>'premium')::boolean or plan->>'plan_name' <> 'Basic' or (plan->>'trial')::boolean
      or not (plan->'features'->>'sms')::boolean or (plan->'features'->>'expenses')::boolean then
    raise exception 'shop_plan is wrong on Basic: %', plan;
  end if;
  if exists (select 1 from jsonb_array_elements(plan->'upgrade_plans') u where u->>'name' = 'Free trial')
      or not exists (select 1 from jsonb_array_elements(plan->'upgrade_plans') u
                     where u->>'name' = 'Basic' and (u->>'current')::boolean)
      or not exists (select 1 from jsonb_array_elements(plan->'upgrade_plans') u
                     where u->>'name' = 'Standard' and (u->>'featured')::boolean and (u->>'expenses')::boolean) then
    raise exception 'upgrade choices are wrong: %', plan->'upgrade_plans';
  end if;
  perform public.save_sms_settings(true, 'Laundry {claim} is ready.');
  perform public.save_sms_settings(false, 'Laundry {claim} is ready.');
  begin
    perform public.save_expense(null, (now() at time zone 'Asia/Manila')::date, 'rent', 100, null, null);
    raise exception 'a Basic shop saved an expense';
  exception when insufficient_privilege then null;
  end;
end $$;

-- Staff can read the plan too (for the trial banner).
select set_config('request.jwt.claims', '{"sub":"c3000000-0000-4000-8000-0000000000c3"}', true);
do $$
begin
  if public.shop_plan()->>'plan_name' <> 'Basic' then
    raise exception 'staff cannot read the shop plan';
  end if;
end $$;

-- A free trial: Expenses (not texts) for 14 days counting today. Saving it again does not restart it.
select set_config('request.jwt.claims', '{"sub":"c1000000-0000-4000-8000-0000000000c1"}', true);
do $$
begin
  perform public.admin_save_subscription('cccccccc-0000-4000-8000-00000000000c',
    current_setting('test.trial')::bigint, 0, (now() at time zone 'Asia/Manila')::date);
end $$;
reset role;
do $$
begin
  if (select trial_ends_on from laundry_private.shop_accounts where shop_id = 'cccccccc-0000-4000-8000-00000000000c')
      <> (now() at time zone 'Asia/Manila')::date + 13 then
    raise exception 'the trial does not end 14 days from today';
  end if;
  update laundry_private.shop_accounts set trial_ends_on = trial_ends_on - 5
  where shop_id = 'cccccccc-0000-4000-8000-00000000000c';
end $$;
set local role authenticated;
do $$
begin
  perform public.admin_save_subscription('cccccccc-0000-4000-8000-00000000000c',
    current_setting('test.trial')::bigint, 0, (now() at time zone 'Asia/Manila')::date);
end $$;

select set_config('request.jwt.claims', '{"sub":"c2000000-0000-4000-8000-0000000000c2"}', true);
do $$
declare
  plan jsonb := public.shop_plan();
begin
  if (plan->>'premium')::boolean or not (plan->>'trial')::boolean or (plan->>'trial_days_left')::integer <> 9
      or not (plan->'features'->>'expenses')::boolean or (plan->'features'->>'sms')::boolean then
    raise exception 'shop_plan is wrong during the trial (or saving restarted it): %', plan;
  end if;
  perform public.save_expense(null, (now() at time zone 'Asia/Manila')::date, 'rent', 100, null, null);
  begin
    perform public.save_sms_settings(true, 'Laundry {claim} is ready.');
    raise exception 'a trial shop turned texts on';
  exception when insufficient_privilege then null;
  end;
end $$;

-- The trial ended yesterday: Premium is gone, the POS is not.
reset role;
update laundry_private.shop_accounts set trial_ends_on = (now() at time zone 'Asia/Manila')::date - 1
where shop_id = 'cccccccc-0000-4000-8000-00000000000c';
set local role authenticated;
do $$
declare
  plan jsonb := public.shop_plan();
begin
  if (plan->>'premium')::boolean or (plan->>'trial_days_left')::integer <> 0
      or (plan->'features'->>'expenses')::boolean then
    raise exception 'shop_plan is wrong after the trial: %', plan;
  end if;
  begin
    perform public.save_expense(null, (now() at time zone 'Asia/Manila')::date, 'rent', 100, null, null);
    raise exception 'an ended trial saved an expense';
  exception when insufficient_privilege then null;
  end;
end $$;

-- Moving to a paid plan clears the trial.
select set_config('request.jwt.claims', '{"sub":"c1000000-0000-4000-8000-0000000000c1"}', true);
do $$
begin
  perform public.admin_save_subscription('cccccccc-0000-4000-8000-00000000000c',
    (select id from public.admin_plans() where name = 'Standard'), 999, (now() at time zone 'Asia/Manila')::date);
  if (public.admin_tenant('cccccccc-0000-4000-8000-00000000000c')->>'trial_ends_on') is not null
      or not (public.admin_tenant('cccccccc-0000-4000-8000-00000000000c')->>'premium')::boolean then
    raise exception 'upgrading did not clear the trial';
  end if;
  begin
    perform public.admin_save_plan(null, 'Bad trial', 0, 0, null, true, true, 0, false, null);
    raise exception 'a 0-day trial was accepted';
  exception when invalid_parameter_value then null;
  end;
  -- Highlighting another plan takes the highlight off Standard.
  perform public.admin_save_plan((select id from public.admin_plans() where name = 'Pro'), 'Pro', 1999, 2000,
    null, true, true, null, true, null);
  if (select string_agg(name, ',') from public.admin_plans() where featured) <> 'Pro' then
    raise exception 'two plans are highlighted';
  end if;
end $$;

-- Only staff and app admins read plans.
reset role;
do $$
begin
  if has_function_privilege('anon', 'public.shop_plan()', 'execute')
      or has_function_privilege('authenticated', 'laundry_private.has_premium(uuid)', 'execute') then
    raise exception 'plan functions are exposed too widely';
  end if;
end $$;

rollback;
