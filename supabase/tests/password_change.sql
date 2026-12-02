-- Run with psql as the database owner on a disposable database after all migrations.
-- Checks the temporary-password flag. The transaction rolls back its fixture rows.
begin;

insert into auth.users (id, email) values
  ('e0000000-0000-4000-8000-00000000000e', 'new-cashier@example.test'),
  ('f0000000-0000-4000-8000-00000000000f', 'other-cashier@example.test');

do $$
declare
  shop uuid := laundry_private.create_shop('Password Test Shop');
begin
  perform laundry_private.add_staff(shop, 'e0000000-0000-4000-8000-00000000000e', 'New cashier', 'employee');
  perform laundry_private.add_staff(shop, 'f0000000-0000-4000-8000-00000000000f', 'Other cashier', 'employee');
  if exists (select 1 from public.staff_profiles where shop_id = shop and not must_change_password) then
    raise exception 'New staff do not have to change their temporary password';
  end if;
end;
$$;

set local role anon;
do $$
begin
  begin
    perform public.mark_password_changed();
    raise exception 'Signed-out visitors can clear the password flag';
  exception when insufficient_privilege then null;
  end;
end;
$$;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e0000000-0000-4000-8000-00000000000e"}', true);
do $$
begin
  if not public.must_change_password() then
    raise exception 'must_change_password() does not report the flag';
  end if;
  perform public.mark_password_changed();
  if public.must_change_password() then
    raise exception 'mark_password_changed() did not clear the flag';
  end if;
  begin
    perform laundry_private.require_password_change('new-cashier@example.test');
    raise exception 'Staff can call the admin helper';
  exception when insufficient_privilege then null;
  end;
end;
$$;

reset role;
do $$
begin
  if not (select must_change_password from public.staff_profiles
      where user_id = 'f0000000-0000-4000-8000-00000000000f') then
    raise exception 'One user cleared another user''s password flag';
  end if;

  perform laundry_private.require_password_change(' New-Cashier@Example.test ');
  if not (select must_change_password from public.staff_profiles
      where user_id = 'e0000000-0000-4000-8000-00000000000e') then
    raise exception 'require_password_change() did not set the flag';
  end if;

  begin
    perform laundry_private.require_password_change('nobody@example.test');
    raise exception 'require_password_change() accepted an unknown email';
  exception when raise_exception then
    if sqlerrm not like 'No staff account%' then raise; end if;
  end;
end;
$$;

rollback;
