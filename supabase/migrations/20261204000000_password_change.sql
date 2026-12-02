-- Temporary passwords: staff added from now on must choose their own password at first sign-in.
--
-- Staff who already exist keep working as before (must_change_password = false). New rows,
-- including those from laundry_private.add_staff, start with must_change_password = true. The
-- app sends those staff to the "Set a new password" screen until they change it.

begin;

alter table public.staff_profiles add column must_change_password boolean not null default false;
alter table public.staff_profiles alter column must_change_password set default true;

-- Whether the signed-in user still has to replace a temporary password.
create function public.must_change_password()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select p.must_change_password from public.staff_profiles p where p.user_id = auth.uid()),
    false)
$$;

-- Called by the app right after the signed-in user has set a new password.
create function public.mark_password_changed()
returns void
language sql
security definer
set search_path = ''
as $$
  update public.staff_profiles set must_change_password = false where user_id = auth.uid()
$$;

-- Admin helper (SQL Editor only). After giving someone a new temporary password in
-- Authentication → Users, make them choose their own again at next sign-in:
-- select laundry_private.require_password_change('joy@sunshine.ph');
create function laundry_private.require_password_change(p_email text)
returns void
language plpgsql
set search_path = ''
as $$
begin
  update public.staff_profiles p set must_change_password = true
  from auth.users u
  where u.id = p.user_id and lower(u.email) = lower(btrim(p_email));
  if not found then
    raise exception 'No staff account uses the email %.', p_email;
  end if;
end;
$$;

revoke execute on function public.must_change_password(), public.mark_password_changed()
  from public, anon, authenticated;
grant execute on function public.must_change_password(), public.mark_password_changed()
  to authenticated;
revoke execute on function laundry_private.require_password_change(text) from public, anon, authenticated;

commit;
