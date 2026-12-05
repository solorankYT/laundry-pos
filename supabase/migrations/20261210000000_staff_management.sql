-- Owners manage their own staff in the app: see everyone with their email, add staff, change a
-- name or role, turn access off or on, and give someone a new temporary password.
--
-- Roles stay 'manager' (shown in the app as Owner) and 'employee' (shown as Staff).
--
-- Creating a login and setting a password need Supabase's admin API, so the manage-staff Edge
-- Function does those two steps. It may only call staff_admin_add and staff_admin_reset, which
-- check again here that the caller is an active owner of the same shop.

begin;

-- Who is calling: an active owner of an active shop. Returns the shop id.
create function laundry_private.require_owner(p_user_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  owner_shop uuid;
begin
  select p.shop_id into owner_shop
  from public.staff_profiles p
  join public.shops s on s.id = p.shop_id
  where p.user_id = p_user_id and p.active and s.active and p.role = 'manager';
  if owner_shop is null then
    raise exception 'Only an owner can manage staff.' using errcode = '42501';
  end if;
  return owner_shop;
end;
$$;

-- Everyone who can sign in to the caller's shop, for the Staff page. Owners only.
create function public.staff_list()
returns table (
  user_id uuid,
  display_name text,
  email text,
  role text,
  active boolean,
  must_change_password boolean,
  last_sign_in_at timestamptz,
  is_me boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  owner_shop uuid := laundry_private.require_owner(auth.uid());
begin
  return query
  select p.user_id, p.display_name, u.email::text, p.role, p.active, p.must_change_password,
         u.last_sign_in_at, p.user_id = auth.uid()
  from public.staff_profiles p
  join auth.users u on u.id = p.user_id
  where p.shop_id = owner_shop
  order by p.active desc, p.role desc, lower(p.display_name);
end;
$$;

-- Changes a person's name, role and access. An owner cannot change their own role or turn off
-- their own access, so a shop always keeps at least one owner who can sign in.
create function public.save_staff(p_user_id uuid, p_display_name text, p_role text, p_active boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner_shop uuid := laundry_private.require_owner(auth.uid());
  target public.staff_profiles%rowtype;
  clean_name text := btrim(coalesce(p_display_name, ''));
begin
  if char_length(clean_name) not between 1 and 100 then
    raise exception 'Enter a name of up to 100 characters.' using errcode = '22023';
  end if;
  if p_role is null or p_role not in ('manager', 'employee') or p_active is null then
    raise exception 'Choose Owner or Staff.' using errcode = '22023';
  end if;
  select * into target from public.staff_profiles where user_id = p_user_id and shop_id = owner_shop for update;
  if not found then
    raise exception 'This person is not on your staff.' using errcode = 'P0002';
  end if;
  if p_user_id = auth.uid() and (p_role <> target.role or not p_active) then
    raise exception 'You cannot change your own role or turn off your own access.' using errcode = '22023';
  end if;
  update public.staff_profiles
  set display_name = clean_name, role = p_role, active = p_active
  where user_id = p_user_id;
end;
$$;

-- manage-staff Edge Function only. Adds a just-created login to the caller's shop. Staff work at
-- the shop's branch when it has exactly one; owners and staff of multi-branch shops see all
-- branches until someone assigns one.
create function public.staff_admin_add(p_caller uuid, p_user_id uuid, p_display_name text, p_role text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner_shop uuid := laundry_private.require_owner(p_caller);
  clean_name text := btrim(coalesce(p_display_name, ''));
  only_branch uuid;
begin
  if char_length(clean_name) not between 1 and 100 then
    raise exception 'Enter a name of up to 100 characters.' using errcode = '22023';
  end if;
  if p_role is null or p_role not in ('manager', 'employee') then
    raise exception 'Choose Owner or Staff.' using errcode = '22023';
  end if;
  if p_role = 'employee' and (select count(*) from public.branches where shop_id = owner_shop) = 1 then
    select id into only_branch from public.branches where shop_id = owner_shop;
  end if;
  insert into public.staff_profiles (user_id, shop_id, branch_id, display_name, role, active, must_change_password)
  values (p_user_id, owner_shop, only_branch, clean_name, p_role, true, true);
  return owner_shop;
end;
$$;

-- manage-staff Edge Function only, before it sets a new temporary password: checks the person is
-- on the caller's shop and is not the caller, and makes them choose their own password at next
-- sign-in. Returns their email.
create function public.staff_admin_reset(p_caller uuid, p_user_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner_shop uuid := laundry_private.require_owner(p_caller);
  target_email text;
begin
  if p_user_id = p_caller then
    raise exception 'Use Change password for your own account.' using errcode = '22023';
  end if;
  update public.staff_profiles set must_change_password = true
  where user_id = p_user_id and shop_id = owner_shop;
  if not found then
    raise exception 'This person is not on your staff.' using errcode = 'P0002';
  end if;
  select email::text into target_email from auth.users where id = p_user_id;
  return target_email;
end;
$$;

-- The check behind prices, discounts settings and texts: same rule, owner wording.
create or replace function laundry_private.require_manager_shop()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if public.get_staff_role() is distinct from 'manager' then
    raise exception 'Only an owner can change this.' using errcode = '42501';
  end if;
  return laundry_private.require_shop();
end;
$$;

revoke execute on function laundry_private.require_manager_shop() from public, anon, authenticated;
revoke execute on function laundry_private.require_owner(uuid) from public, anon, authenticated;
revoke execute on function public.staff_list(), public.save_staff(uuid, text, text, boolean)
  from public, anon;
grant execute on function public.staff_list(), public.save_staff(uuid, text, text, boolean)
  to authenticated;
revoke execute on function public.staff_admin_add(uuid, uuid, text, text), public.staff_admin_reset(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.staff_admin_add(uuid, uuid, text, text), public.staff_admin_reset(uuid, uuid)
  to service_role;

commit;
