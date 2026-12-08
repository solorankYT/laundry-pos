-- Owners set up their own shop, without asking the app admin:
--
--   * The shop's name, shown at the top of the app and printed on claim stubs.
--   * Their own login email, and the email of anyone on their staff (for example one added
--     with a typo). The login itself is changed by the manage-staff Edge Function after the
--     check here; owners change their own name with save_staff, as before.

begin;

-- Rename the signed-in owner's shop.
create function public.save_shop_name(p_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  shop uuid := laundry_private.require_owner(auth.uid());
  clean_name text := btrim(coalesce(p_name, ''));
begin
  if char_length(clean_name) not between 1 and 120 then
    raise exception 'Enter a shop name of up to 120 characters.' using errcode = '22023';
  end if;
  update public.shops set name = clean_name where id = shop;
end;
$$;

revoke execute on function public.save_shop_name(text) from public, anon;
grant execute on function public.save_shop_name(text) to authenticated;

-- manage-staff Edge Function only, before it changes a login's email: the caller must be an
-- owner, and the person must be the caller or on the caller's shop. Returns their current email.
create function public.staff_admin_email_check(p_caller uuid, p_user_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner_shop uuid := laundry_private.require_owner(p_caller);
  target_email text;
begin
  if not exists (select 1 from public.staff_profiles where user_id = p_user_id and shop_id = owner_shop) then
    raise exception 'This person is not on your staff.' using errcode = 'P0002';
  end if;
  select email::text into target_email from auth.users where id = p_user_id;
  return target_email;
end;
$$;

revoke execute on function public.staff_admin_email_check(uuid, uuid) from public, anon, authenticated;
grant execute on function public.staff_admin_email_check(uuid, uuid) to service_role;

commit;

notify pgrst, 'reload schema';
