-- Run with psql as the database owner on a disposable database after all migrations.
-- Checks the plan staff limit: Basic allows the owner and 2 staff, extra owners count as staff,
-- turning someone off frees a place, a shop over the limit keeps everyone, and a shop with no
-- plan has no limit. Rolls back its fixture rows.
begin;

insert into auth.users (id, email) values
  ('d1000000-0000-4000-8000-0000000000d1', 'lim-owner@example.test'),
  ('d2000000-0000-4000-8000-0000000000d2', 'lim-s1@example.test'),
  ('d3000000-0000-4000-8000-0000000000d3', 'lim-s2@example.test'),
  ('d4000000-0000-4000-8000-0000000000d4', 'lim-s3@example.test'),
  ('d5000000-0000-4000-8000-0000000000d5', 'lim-s4@example.test');
insert into public.shops (id, name) values ('dddddddd-0000-4000-8000-00000000000d', 'Limit Shop');
insert into public.branches (id, shop_id, name) values
  ('dddddddd-1111-4000-8000-0000000000d1', 'dddddddd-0000-4000-8000-00000000000d', 'Main');
insert into public.staff_profiles (user_id, shop_id, branch_id, display_name, role, must_change_password) values
  ('d1000000-0000-4000-8000-0000000000d1', 'dddddddd-0000-4000-8000-00000000000d', null, 'Lim Owner', 'manager', false);

do $$
declare
  shop constant uuid := 'dddddddd-0000-4000-8000-00000000000d';
  owner constant uuid := 'd1000000-0000-4000-8000-0000000000d1';
begin
  if (select staff_limit from laundry_private.plans where name = 'Basic') <> 2
      or (select staff_limit from laundry_private.plans where name = 'Standard') <> 5
      or (select staff_limit from laundry_private.plans where name = 'Pro') is not null
      or (select staff_limit from laundry_private.plans where name = 'Free trial') <> 5 then
    raise exception 'the plan staff limits are wrong';
  end if;

  -- No plan yet: no limit.
  perform public.staff_admin_add(owner, 'd2000000-0000-4000-8000-0000000000d2', 'S1', 'employee');
  perform public.staff_admin_add(owner, 'd3000000-0000-4000-8000-0000000000d3', 'S2', 'employee');
  perform public.staff_admin_add(owner, 'd4000000-0000-4000-8000-0000000000d4', 'S3', 'employee');

  -- Moved to Basic with 3 staff: everyone keeps access, and names can still change.
  update laundry_private.shop_accounts set plan_id = (select id from laundry_private.plans where name = 'Basic')
  where shop_id = shop;
  update public.staff_profiles set display_name = 'S3 renamed' where user_id = 'd4000000-0000-4000-8000-0000000000d4';
  if (select count(*) from public.staff_profiles where shop_id = shop and active) <> 4 then
    raise exception 'moving to Basic took access away';
  end if;

  -- Over the limit: no one more, not even an owner.
  begin
    perform public.staff_admin_add(owner, 'd5000000-0000-4000-8000-0000000000d5', 'S4', 'manager');
    raise exception 'a Basic shop over its limit added someone';
  exception when insufficient_privilege then null;
  end;

  -- Turn one off: back to 2 staff. Turning them back on is refused.
  update public.staff_profiles set active = false where user_id = 'd4000000-0000-4000-8000-0000000000d4';
  begin
    update public.staff_profiles set active = true where user_id = 'd4000000-0000-4000-8000-0000000000d4';
    raise exception 'a Basic shop at its limit turned someone back on';
  exception when insufficient_privilege then null;
  end;

  -- One off: a place is free again.
  update public.staff_profiles set active = false where user_id = 'd2000000-0000-4000-8000-0000000000d2';
  update public.staff_profiles set active = true where user_id = 'd4000000-0000-4000-8000-0000000000d4';

  -- Standard allows 5.
  update laundry_private.shop_accounts set plan_id = (select id from laundry_private.plans where name = 'Standard')
  where shop_id = shop;
  update public.staff_profiles set active = true where shop_id = shop;
  perform public.staff_admin_add(owner, 'd5000000-0000-4000-8000-0000000000d5', 'S4', 'employee');
  if (select count(*) from public.staff_profiles where shop_id = shop and active) <> 5 then
    raise exception 'Standard did not allow 4 staff';
  end if;
end $$;

-- The shop sees its limit.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d1000000-0000-4000-8000-0000000000d1"}', true);
do $$
begin
  if (public.shop_plan()->>'staff_limit')::integer <> 5
      or not exists (select 1 from jsonb_array_elements(public.shop_plan()->'upgrade_plans') u
                     where u->>'name' = 'Basic' and (u->>'staff_limit')::integer = 2) then
    raise exception 'shop_plan does not show the staff limit: %', public.shop_plan();
  end if;
end $$;

rollback;
