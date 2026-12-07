-- Free trial: Expenses yes, SMS no.
--
-- A shop on a free trial can use Expenses until the trial ends, but cannot send texts: texts
-- cost money, so they need a paid Premium plan. Premium plans still include both.
--
-- The rule, per feature:
--   * SMS: the shop has Premium (laundry_private.has_premium).
--   * Expenses: the shop has Premium, or its free trial is still running.
-- A trial plan with the Premium switch on still gets both, if you ever want that.

begin;

update laundry_private.plans
set premium = false,
    sms_monthly_limit = 0,
    description = 'Try the POS and Expenses free for 14 days. Texts need a Premium plan.'
where name = 'Free trial' and trial_days is not null;

-- Shops already on the trial: no texts.
update public.shops s
set sms_monthly_limit = 0
from laundry_private.shop_accounts a
join laundry_private.plans p on p.id = a.plan_id
where a.shop_id = s.id and p.name = 'Free trial' and p.trial_days is not null;

-- Whether the shop is on a free trial that has not ended.
create function laundry_private.on_active_trial(p_shop_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select p.trial_days is not null and a.trial_ends_on >= laundry_private.manila_today()
    from laundry_private.shop_accounts a
    join laundry_private.plans p on p.id = a.plan_id
    where a.shop_id = p_shop_id), false)
$$;

-- Whether the shop may use one feature today: 'sms' or 'expenses'.
create function laundry_private.has_feature(p_shop_id uuid, p_feature text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case p_feature
    when 'sms' then laundry_private.has_premium(p_shop_id)
    when 'expenses' then laundry_private.has_premium(p_shop_id) or laundry_private.on_active_trial(p_shop_id)
    else false
  end
$$;

create or replace function laundry_private.expenses_require_premium()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not laundry_private.has_feature(new.shop_id, 'expenses') then
    raise exception 'Expenses are a Premium feature. Upgrade your plan to use them.' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- shop_plan() also says which features the shop has.
create or replace function public.shop_plan()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  shop uuid;
  result jsonb;
begin
  perform laundry_private.require_staff();
  shop := public.current_shop_id();
  if shop is null then
    raise exception 'An active staff account is required.' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'plan_name', p.name,
    'premium', laundry_private.has_premium(shop),
    'features', jsonb_build_object(
      'sms', laundry_private.has_feature(shop, 'sms'),
      'expenses', laundry_private.has_feature(shop, 'expenses')),
    'trial', p.trial_days is not null,
    'trial_ends_on', a.trial_ends_on,
    'trial_days_left', case when a.trial_ends_on is null then null
                            else greatest(a.trial_ends_on - laundry_private.manila_today() + 1, 0) end,
    'upgrade_plans', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', u.name, 'monthly_price', u.monthly_price,
        'sms_monthly_limit', u.sms_monthly_limit, 'description', u.description)
        order by u.sort_order, u.monthly_price)
      from laundry_private.plans u
      where u.active and u.premium and u.trial_days is null), '[]'))
  into result
  from (select shop as id) s
  left join laundry_private.shop_accounts a on a.shop_id = s.id
  left join laundry_private.plans p on p.id = a.plan_id;
  return result;
end;
$$;

revoke execute on all functions in schema laundry_private from public, anon, authenticated;

commit;

notify pgrst, 'reload schema';
