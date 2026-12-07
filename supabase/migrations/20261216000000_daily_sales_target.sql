-- Daily sales target: the amount an owner hopes to collect in a day, shown on Owner Today as
-- the washer-door mark filling with water. One target for the whole shop, set by a manager.
-- Empty (null) means no target, and Owner Today shows no gauge.

begin;

alter table public.shops
  add column daily_sales_target numeric(12, 2)
    check (daily_sales_target is null or daily_sales_target > 0);

-- Set or clear the daily sales target of the signed-in manager's shop.
create function public.save_daily_sales_target(p_target numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  shop uuid;
begin
  if public.get_staff_role() is distinct from 'manager' then
    raise exception 'Only a manager can set the daily sales target.' using errcode = '42501';
  end if;
  shop := laundry_private.require_shop();
  if p_target is not null and (p_target <= 0 or p_target >= 10000000000 or p_target <> round(p_target, 2)) then
    raise exception 'Enter a target above zero, in pesos and centavos.' using errcode = '22023';
  end if;

  update public.shops set daily_sales_target = p_target where id = shop;
end;
$$;

revoke execute on function public.save_daily_sales_target(numeric) from public, anon, authenticated;
grant execute on function public.save_daily_sales_target(numeric) to authenticated;

commit;

notify pgrst, 'reload schema';
