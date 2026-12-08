-- Delete for the records people get wrong. Owners delete their shop's records; the app admin
-- deletes shops, branches, plans and staff accounts. Staff delete nothing.
--
--   * Customers: an owner can delete any customer. Their past orders stay, with the name and
--     phone they were taken with, and no longer count toward a customer.
--   * Cash taken out: an owner can delete one recorded by mistake while its shift is still open.
--     A closed shift keeps what it was closed with.
--   * Staff accounts: an owner (their own shop) or the app admin (any shop) can delete an
--     account that was never used, for example one added with the wrong email. An account with
--     orders, payments, cash or expenses is turned off instead, so names on records stay.
--     The login itself is removed by the manage-staff Edge Function after the checks here.
--   * Branches: the app admin can delete a branch with no orders, shifts, expenses or staff, as
--     long as the shop keeps another branch.
--   * Plans: the app admin can delete a plan no shop is on.
--   * Shops: the app admin can delete a whole shop and everything in it, for example a test
--     shop, by typing its name. The Edge Function then removes its staff logins.

begin;

-------------------------------------------------------------------------------
-- 1. Customers: owners delete any customer; orders stay
-------------------------------------------------------------------------------

create or replace function public.delete_customer(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  shop uuid := laundry_private.require_owner(auth.uid());
begin
  perform 1 from public.customers c where c.id = p_id and c.shop_id = shop for update;
  if not found then
    raise exception 'Customer not found.' using errcode = 'P0002';
  end if;
  update public.orders set customer_id = null where shop_id = shop and customer_id = p_id;
  delete from public.customers c where c.id = p_id and c.shop_id = shop;
end;
$$;

-------------------------------------------------------------------------------
-- 2. Cash taken out: owners delete one from a shift that is still open
-------------------------------------------------------------------------------

create function public.delete_cash_out(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  shop uuid := laundry_private.require_owner(auth.uid());
  staff_branch uuid := public.current_branch_id();
  shift public.cash_shifts%rowtype;
begin
  select s.* into shift
  from public.cash_outs c join public.cash_shifts s on s.id = c.shift_id
  where c.id = p_id and c.shop_id = shop and (staff_branch is null or s.branch_id = staff_branch)
  for update of s;
  if not found then
    raise exception 'This cash out was already removed.' using errcode = 'P0002';
  end if;
  if shift.closed_at is not null then
    raise exception 'This shift is closed, so its cash outs stay as counted.' using errcode = '22023';
  end if;
  delete from public.cash_outs where id = p_id;
end;
$$;

-------------------------------------------------------------------------------
-- 3. Staff accounts: only one that was never used
-------------------------------------------------------------------------------

-- Whether this login has done anything that records carry its id for.
create function laundry_private.staff_has_activity(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.orders where created_by = p_user_id)
    or exists (select 1 from public.order_payments where recorded_by = p_user_id)
    or exists (select 1 from public.order_audit where recorded_by = p_user_id)
    or exists (select 1 from public.cash_shifts
               where p_user_id in (opening_checked_by, closed_by, received_by))
    or exists (select 1 from public.cash_outs where recorded_by = p_user_id)
    or exists (select 1 from public.expenses where recorded_by = p_user_id)
    or exists (select 1 from public.customers where created_by = p_user_id)
    or exists (select 1 from laundry_private.subscription_payments where recorded_by = p_user_id)
$$;

-- Checks shared by owners and the app admin. Returns the login's email.
create function laundry_private.check_staff_delete(p_user_id uuid, p_shop_id uuid, p_caller uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.staff_profiles%rowtype;
  target_email text;
begin
  select * into target from public.staff_profiles where user_id = p_user_id and shop_id = p_shop_id for update;
  if not found then
    raise exception 'Staff member not found.' using errcode = 'P0002';
  end if;
  if p_user_id = p_caller then
    raise exception 'You cannot delete your own account.' using errcode = '22023';
  end if;
  if exists (select 1 from laundry_private.app_admins where user_id = p_user_id) then
    raise exception 'This account is the app administrator''s, so it stays.' using errcode = '22023';
  end if;
  if target.role = 'manager' and not exists (
      select 1 from public.staff_profiles
      where shop_id = p_shop_id and role = 'manager' and active and user_id <> p_user_id) then
    raise exception 'This is the shop''s only owner, so the account stays.' using errcode = '22023';
  end if;
  if laundry_private.staff_has_activity(p_user_id) then
    raise exception 'This account has orders, payments or cash records, so it stays on them. Turn it off instead.'
      using errcode = '22023';
  end if;
  select email::text into target_email from auth.users where id = p_user_id;
  return target_email;
end;
$$;

-- Called by the manage-staff Edge Function before it deletes the login. Owners only.
create function public.staff_admin_delete(p_caller uuid, p_user_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  return laundry_private.check_staff_delete(p_user_id, laundry_private.require_owner(p_caller), p_caller);
end;
$$;

-- The same for the app admin, for any shop.
create function public.app_admin_delete_staff(p_caller uuid, p_user_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_shop uuid;
begin
  perform laundry_private.require_app_admin(p_caller);
  select shop_id into target_shop from public.staff_profiles where user_id = p_user_id;
  if target_shop is null then
    raise exception 'Staff member not found.' using errcode = 'P0002';
  end if;
  return laundry_private.check_staff_delete(p_user_id, target_shop, p_caller);
end;
$$;

-------------------------------------------------------------------------------
-- 4. Branches and plans (app admin)
-------------------------------------------------------------------------------

create function public.admin_delete_branch(p_branch_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.branches%rowtype;
begin
  perform laundry_private.require_app_admin(auth.uid());
  select * into target from public.branches where id = p_branch_id for update;
  if not found then
    raise exception 'This branch was already removed.' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.branches where shop_id = target.shop_id and id <> p_branch_id) then
    raise exception 'A shop needs at least one branch.' using errcode = '22023';
  end if;
  if exists (select 1 from public.orders where branch_id = p_branch_id)
      or exists (select 1 from public.cash_shifts where branch_id = p_branch_id)
      or exists (select 1 from public.expenses where branch_id = p_branch_id) then
    raise exception 'This branch has orders, cash or expenses. Turn it off instead.' using errcode = '22023';
  end if;
  if exists (select 1 from public.staff_profiles where branch_id = p_branch_id) then
    raise exception 'Move this branch''s staff to another branch first.' using errcode = '22023';
  end if;
  delete from public.branches where id = p_branch_id;
end;
$$;

create function public.admin_delete_plan(p_plan_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform laundry_private.require_app_admin(auth.uid());
  perform 1 from laundry_private.plans where id = p_plan_id for update;
  if not found then
    raise exception 'This plan was already removed.' using errcode = 'P0002';
  end if;
  if exists (select 1 from laundry_private.shop_accounts where plan_id = p_plan_id) then
    raise exception 'Shops are on this plan. Move them to another plan, or turn this one off.' using errcode = '22023';
  end if;
  delete from laundry_private.plans where id = p_plan_id;
end;
$$;

-------------------------------------------------------------------------------
-- 5. Whole shops (app admin, through the manage-staff Edge Function)
-------------------------------------------------------------------------------

-- Deletes the shop and everything in it. Returns the logins of its staff, which the Edge
-- Function then deletes (never the app admin's own).
create function public.app_admin_delete_tenant(p_caller uuid, p_shop_id uuid, p_confirm_name text)
returns uuid[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  shop_name text;
  logins uuid[];
begin
  perform laundry_private.require_app_admin(p_caller);
  select name into shop_name from public.shops where id = p_shop_id for update;
  if not found then
    raise exception 'This shop does not exist.' using errcode = 'P0002';
  end if;
  if btrim(coalesce(p_confirm_name, '')) <> btrim(shop_name) then
    raise exception 'Type the shop name exactly as shown to delete it.' using errcode = '22023';
  end if;

  select coalesce(array_agg(p.user_id), '{}') into logins
  from public.staff_profiles p
  where p.shop_id = p_shop_id and not exists (select 1 from laundry_private.app_admins a where a.user_id = p.user_id);

  delete from public.sms_messages where shop_id = p_shop_id;
  delete from public.order_payments where shop_id = p_shop_id;
  delete from public.order_audit where shop_id = p_shop_id;
  delete from public.order_addons where shop_id = p_shop_id;
  delete from public.order_items where shop_id = p_shop_id;
  delete from laundry_private.order_save_requests r
  where r.order_id in (select id from public.orders where shop_id = p_shop_id) or r.actor_id = any(logins);
  delete from public.orders where shop_id = p_shop_id;
  delete from public.cash_outs where shop_id = p_shop_id;
  delete from public.cash_shifts where shop_id = p_shop_id;
  delete from public.expenses where shop_id = p_shop_id;
  delete from public.customers where shop_id = p_shop_id;
  delete from public.services where shop_id = p_shop_id;
  delete from public.addons where shop_id = p_shop_id;
  delete from public.staff_profiles where shop_id = p_shop_id;
  delete from public.branches where shop_id = p_shop_id;
  delete from laundry_private.subscription_payments where shop_id = p_shop_id;
  delete from laundry_private.shop_accounts where shop_id = p_shop_id;
  delete from public.shops where id = p_shop_id;
  return logins;
end;
$$;

-------------------------------------------------------------------------------
-- 6. Permissions
-------------------------------------------------------------------------------

revoke execute on function
  laundry_private.staff_has_activity(uuid),
  laundry_private.check_staff_delete(uuid, uuid, uuid)
  from public, anon, authenticated;

revoke execute on function
  public.delete_cash_out(uuid),
  public.admin_delete_branch(uuid),
  public.admin_delete_plan(bigint)
  from public, anon;
grant execute on function
  public.delete_cash_out(uuid),
  public.admin_delete_branch(uuid),
  public.admin_delete_plan(bigint)
  to authenticated;

revoke execute on function
  public.staff_admin_delete(uuid, uuid),
  public.app_admin_delete_staff(uuid, uuid),
  public.app_admin_delete_tenant(uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function
  public.staff_admin_delete(uuid, uuid),
  public.app_admin_delete_staff(uuid, uuid),
  public.app_admin_delete_tenant(uuid, uuid, text)
  to service_role;

commit;

notify pgrst, 'reload schema';
