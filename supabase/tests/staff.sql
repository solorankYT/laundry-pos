-- Run with psql as the database owner on a disposable database after all migrations.
-- Checks that only owners see and change their own shop's staff, that owners cannot lock
-- themselves out, and that the manage-staff helpers are for the Edge Function only.
-- Rolls back its fixture rows.
begin;

insert into auth.users (id, email) values
  ('71000000-0000-4000-8000-000000000071', 'owner-a@example.test'),
  ('72000000-0000-4000-8000-000000000072', 'staff-a@example.test'),
  ('73000000-0000-4000-8000-000000000073', 'owner-b@example.test'),
  ('74000000-0000-4000-8000-000000000074', 'new-a@example.test'),
  ('75000000-0000-4000-8000-000000000075', 'new-owner-a@example.test');
insert into public.shops (id, name) values
  ('77777777-0000-4000-8000-000000000007', 'Staff Shop A'),
  ('88888888-0000-4000-8000-000000000008', 'Staff Shop B');
insert into public.branches (id, shop_id, name) values
  ('77777777-1111-4000-8000-000000000071', '77777777-0000-4000-8000-000000000007', 'Main'),
  ('88888888-1111-4000-8000-000000000081', '88888888-0000-4000-8000-000000000008', 'North'),
  ('88888888-1111-4000-8000-000000000082', '88888888-0000-4000-8000-000000000008', 'South');
insert into public.staff_profiles (user_id, shop_id, branch_id, display_name, role, must_change_password) values
  ('71000000-0000-4000-8000-000000000071', '77777777-0000-4000-8000-000000000007', null, 'Owner A', 'manager', false),
  ('72000000-0000-4000-8000-000000000072', '77777777-0000-4000-8000-000000000007',
    '77777777-1111-4000-8000-000000000071', 'Staff A', 'employee', false),
  ('73000000-0000-4000-8000-000000000073', '88888888-0000-4000-8000-000000000008', null, 'Owner B', 'manager', false);

-- The Edge Function's helpers: not callable from the app.
do $$
begin
  if has_function_privilege('authenticated', 'public.staff_admin_add(uuid, uuid, text, text, uuid)', 'execute')
      or has_function_privilege('authenticated', 'public.staff_admin_reset(uuid, uuid)', 'execute')
      or has_function_privilege('anon', 'public.staff_list()', 'execute')
      or not has_function_privilege('service_role', 'public.staff_admin_add(uuid, uuid, text, text, uuid)', 'execute') then
    raise exception 'manage-staff helpers have the wrong permissions';
  end if;
end $$;

-- Adding: staff get the shop's only branch, must choose a password, and owners get no branch.
do $$
declare
  added_shop uuid;
begin
  added_shop := public.staff_admin_add('71000000-0000-4000-8000-000000000071',
    '74000000-0000-4000-8000-000000000074', '  Kuya Ben ', 'employee');
  if added_shop <> '77777777-0000-4000-8000-000000000007' then
    raise exception 'staff_admin_add returned the wrong shop';
  end if;
  perform 1 from public.staff_profiles
  where user_id = '74000000-0000-4000-8000-000000000074' and display_name = 'Kuya Ben' and role = 'employee'
    and active and must_change_password and branch_id = '77777777-1111-4000-8000-000000000071';
  if not found then raise exception 'new staff were not set up correctly'; end if;

  perform public.staff_admin_add('71000000-0000-4000-8000-000000000071',
    '75000000-0000-4000-8000-000000000075', 'Co-owner', 'manager');
  perform 1 from public.staff_profiles
  where user_id = '75000000-0000-4000-8000-000000000075' and role = 'manager' and branch_id is null;
  if not found then raise exception 'a new owner should see every branch'; end if;

  -- A staff member cannot add people, and a login cannot be added twice.
  begin
    perform public.staff_admin_add('72000000-0000-4000-8000-000000000072',
      gen_random_uuid(), 'Sneaky', 'manager');
    raise exception 'staff added someone';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.staff_admin_add('73000000-0000-4000-8000-000000000073',
      '74000000-0000-4000-8000-000000000074', 'Stolen', 'manager');
    raise exception 'another shop took over a login';
  exception when unique_violation then null;
  end;
  begin
    perform public.staff_admin_add('71000000-0000-4000-8000-000000000071', gen_random_uuid(), '  ', 'employee');
    raise exception 'blank name accepted';
  exception when invalid_parameter_value then null;
  end;
end $$;

-- Reset: same shop only, never yourself, and it forces a new password at next sign-in.
do $$
begin
  if public.staff_admin_reset('71000000-0000-4000-8000-000000000071', '72000000-0000-4000-8000-000000000072')
      <> 'staff-a@example.test' then
    raise exception 'staff_admin_reset returned the wrong email';
  end if;
  perform 1 from public.staff_profiles where user_id = '72000000-0000-4000-8000-000000000072' and must_change_password;
  if not found then raise exception 'reset did not require a new password'; end if;
  begin
    perform public.staff_admin_reset('73000000-0000-4000-8000-000000000073', '72000000-0000-4000-8000-000000000072');
    raise exception 'an owner reset another shop''s staff';
  exception when no_data_found then null;
  end;
  begin
    perform public.staff_admin_reset('71000000-0000-4000-8000-000000000071', '71000000-0000-4000-8000-000000000071');
    raise exception 'an owner reset their own password here';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.staff_admin_reset('72000000-0000-4000-8000-000000000072', '71000000-0000-4000-8000-000000000071');
    raise exception 'staff reset an owner''s password';
  exception when insufficient_privilege then null;
  end;
end $$;

set local role authenticated;

-- An owner sees their own shop's people with emails, and knows which row is them.
select set_config('request.jwt.claims', '{"sub":"71000000-0000-4000-8000-000000000071"}', true);
do $$
declare
  listed int;
begin
  select count(*) into listed from public.staff_list();
  if listed <> 4 then raise exception 'owner A should see 4 people, saw %', listed; end if;
  perform 1 from public.staff_list() where email = 'owner-b@example.test';
  if found then raise exception 'owner A saw another shop''s owner'; end if;
  perform 1 from public.staff_list() where is_me and email = 'owner-a@example.test';
  if not found then raise exception 'staff_list did not mark the caller'; end if;

  perform public.save_staff('72000000-0000-4000-8000-000000000072', 'Ate Joy', 'employee', false);
  perform 1 from public.staff_list() where user_id = '72000000-0000-4000-8000-000000000072'
    and display_name = 'Ate Joy' and not active;
  if not found then raise exception 'save_staff did not save'; end if;

  -- Renaming yourself is fine; demoting or turning yourself off is not.
  perform public.save_staff('71000000-0000-4000-8000-000000000071', 'Aling Nena', 'manager', true);
  begin
    perform public.save_staff('71000000-0000-4000-8000-000000000071', 'Aling Nena', 'employee', true);
    raise exception 'an owner demoted themselves';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.save_staff('71000000-0000-4000-8000-000000000071', 'Aling Nena', 'manager', false);
    raise exception 'an owner turned themselves off';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.save_staff('73000000-0000-4000-8000-000000000073', 'Taken', 'employee', false);
    raise exception 'owner A changed another shop''s owner';
  exception when no_data_found then null;
  end;
  begin
    perform public.save_staff('72000000-0000-4000-8000-000000000072', 'Ate Joy', 'admin', true);
    raise exception 'unknown role accepted';
  exception when invalid_parameter_value then null;
  end;
end $$;

-- Staff cannot list or change anyone.
select set_config('request.jwt.claims', '{"sub":"74000000-0000-4000-8000-000000000074"}', true);
do $$
begin
  begin
    perform public.staff_list();
    raise exception 'staff listed the team';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.save_staff('74000000-0000-4000-8000-000000000074', 'Kuya Ben', 'manager', true);
    raise exception 'staff promoted themselves';
  exception when insufficient_privilege then null;
  end;
end $$;

-- Someone whose access was turned off is no longer an owner either.
reset role;
update public.staff_profiles set active = false where user_id = '75000000-0000-4000-8000-000000000075';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"75000000-0000-4000-8000-000000000075"}', true);
do $$
begin
  perform public.staff_list();
  raise exception 'a turned-off owner listed the team';
exception when insufficient_privilege then null;
end $$;

rollback;
