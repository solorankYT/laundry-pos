-- Names of everyone in the caller's shop, so order history and the dashboard can say
-- "Maricel took payment" instead of showing an email. staff_profiles itself stays
-- owner-only; this returns just the user id and display name, for any signed-in staff
-- member of the same shop. Former staff are included so old history keeps their names.

begin;

create function public.staff_names()
returns table (user_id uuid, display_name text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.user_id, p.display_name
  from public.staff_profiles p
  where p.shop_id = public.current_shop_id()
$$;

revoke execute on function public.staff_names() from public, anon;
grant execute on function public.staff_names() to authenticated;

commit;
