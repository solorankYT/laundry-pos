-- Run with psql as the database owner on a disposable database after all migrations.
-- Checks that staff_names() gives every member of a shop the names of their own shop only.
-- Rolls back its fixture rows.
begin;

insert into auth.users (id, email) values
  ('91000000-0000-4000-8000-000000000091', 'names-owner-a@example.test'),
  ('92000000-0000-4000-8000-000000000092', 'names-staff-a@example.test'),
  ('93000000-0000-4000-8000-000000000093', 'names-owner-b@example.test');
insert into public.shops (id, name) values
  ('99999999-0000-4000-8000-000000000091', 'Names Shop A'),
  ('99999999-0000-4000-8000-000000000092', 'Names Shop B');
insert into public.branches (id, shop_id, name) values
  ('99999999-1111-4000-8000-000000000091', '99999999-0000-4000-8000-000000000091', 'Main');
insert into public.staff_profiles (user_id, shop_id, branch_id, display_name, role, must_change_password) values
  ('91000000-0000-4000-8000-000000000091', '99999999-0000-4000-8000-000000000091', null, 'Names Owner A', 'manager', false),
  ('92000000-0000-4000-8000-000000000092', '99999999-0000-4000-8000-000000000091',
    '99999999-1111-4000-8000-000000000091', 'Names Staff A', 'employee', false),
  ('93000000-0000-4000-8000-000000000093', '99999999-0000-4000-8000-000000000092', null, 'Names Owner B', 'manager', false);

set local role authenticated;

-- An employee sees both names in their shop, and none from the other shop.
select set_config('request.jwt.claims', '{"sub":"92000000-0000-4000-8000-000000000092"}', true);
do $$
begin
  if (select array_agg(display_name order by display_name) from public.staff_names())
      is distinct from array['Names Owner A', 'Names Staff A'] then
    raise exception 'Employee should see exactly the names in their own shop.';
  end if;
end;
$$;

-- Someone with no staff profile sees nothing.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000000"}', true);
do $$
begin
  if exists (select 1 from public.staff_names()) then
    raise exception 'A user outside every shop should see no names.';
  end if;
end;
$$;

reset role;
do $$
begin
  if has_function_privilege('anon', 'public.staff_names()', 'execute') then
    raise exception 'Signed-out visitors must not list staff names.';
  end if;
end;
$$;

rollback;
