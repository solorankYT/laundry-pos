-- Plans choose SMS and Expenses separately, limit staff, and one plan can be highlighted.
--
--   * SMS: a plan includes texts when its texts a month is above 0.
--   * Expenses: a plan includes Expenses when its new "expenses" switch is on.
--   * featured: the plan shops see highlighted ("Most popular") on the upgrade page. At most one.
--   * staff_limit: how many people besides one owner may sign in (null: no limit). Extra owners
--     count as staff, so the limit cannot be worked around. A shop already over it keeps everyone;
--     it just cannot add or turn on anyone more until it upgrades or turns someone off.
--
-- A free trial gives what its plan includes until its last day, then neither. A shop with no
-- plan (a custom price) keeps every feature. "Premium" now means a plan with both.
--
-- The new prices:
--   * Basic      ₱299 · 50 texts a month · no Expenses · owner + 2 staff
--   * Standard   ₱499 · 250 texts a month · Expenses · owner + 5 staff · highlighted
--   * Pro        no staff limit
--   * Free trial owner + 5 staff, like Standard

begin;

-------------------------------------------------------------------------------
-- 1. Plans
-------------------------------------------------------------------------------

alter table laundry_private.plans
  add column expenses boolean not null default false,
  add column featured boolean not null default false,
  add column staff_limit integer check (staff_limit between 0 and 1000);

-- Plans that had Premium, and the free trial, already gave Expenses.
update laundry_private.plans set expenses = premium or trial_days is not null;

create unique index plans_one_featured on laundry_private.plans (featured) where featured;

update laundry_private.plans
set monthly_price = 299, sms_monthly_limit = 50, expenses = false, staff_limit = 2,
    description = 'POS for one branch with 50 ready-for-pickup texts a month.'
where name = 'Basic';

update laundry_private.plans
set monthly_price = 499, sms_monthly_limit = 250, expenses = true, featured = true, active = true, staff_limit = 5,
    description = '250 texts a month plus Expenses, to track bills and see your profit.'
where name = 'Standard';

update laundry_private.plans set staff_limit = 5 where trial_days is not null;

update laundry_private.plans set premium = expenses and sms_monthly_limit > 0;

-- Shops already on Basic or Standard get the new text limit. Their fee stays as it is.
update public.shops s
set sms_monthly_limit = p.sms_monthly_limit
from laundry_private.shop_accounts a
join laundry_private.plans p on p.id = a.plan_id
where a.shop_id = s.id and p.name in ('Basic', 'Standard') and p.trial_days is null;

-------------------------------------------------------------------------------
-- 2. Who has which feature
-------------------------------------------------------------------------------

-- Whether the shop may use one feature today: 'sms' or 'expenses'.
create or replace function laundry_private.has_feature(p_shop_id uuid, p_feature text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case
      when a.plan_id is null then true
      when a.trial_ends_on is not null and a.trial_ends_on < laundry_private.manila_today() then false
      when p_feature = 'sms' then p.sms_monthly_limit > 0
      when p_feature = 'expenses' then p.expenses
      else false
    end
    from laundry_private.shop_accounts a
    left join laundry_private.plans p on p.id = a.plan_id
    where a.shop_id = p_shop_id), true)
$$;

-- Premium: every feature.
create or replace function laundry_private.has_premium(p_shop_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select laundry_private.has_feature(p_shop_id, 'sms') and laundry_private.has_feature(p_shop_id, 'expenses')
$$;

-- Texts check the SMS feature alone (they checked Premium before).
create or replace function laundry_private.queue_ready_sms(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_order public.orders%rowtype;
  shop public.shops%rowtype;
  mobile text;
  message text;
  parts integer;
  next_status text := 'queued';
  reason text;
begin
  select * into target_order from public.orders where id = p_order_id;
  select * into shop from public.shops where id = target_order.shop_id;
  if not shop.sms_enabled or not laundry_private.has_feature(shop.id, 'sms') then
    return;
  end if;

  mobile := laundry_private.ph_mobile(target_order.customer_phone);
  message := laundry_private.render_sms(shop.sms_ready_template, p_order_id);
  parts := least(laundry_private.sms_segments(message), 10);

  if target_order.customer_phone is null or btrim(target_order.customer_phone) = '' then
    next_status := 'skipped';
    reason := 'No phone number on the order.';
  elsif mobile is null then
    next_status := 'skipped';
    reason := 'The phone number is not a Philippine mobile number.';
  elsif laundry_private.sms_used_this_month(shop.id)
        - coalesce((select m.segments from public.sms_messages m
                    where m.order_id = p_order_id and m.kind = 'ready' and m.status in ('queued', 'sending')), 0)
        + parts > shop.sms_monthly_limit then
    next_status := 'skipped';
    reason := 'This month''s text limit is used up.';
  end if;

  insert into public.sms_messages (shop_id, order_id, kind, phone, body, segments, status, error)
  values (shop.id, p_order_id, 'ready', mobile, message, parts, next_status, reason)
  on conflict (order_id, kind) do update
    set phone = excluded.phone, body = excluded.body, segments = excluded.segments,
        status = excluded.status, error = excluded.error, provider_message_id = null,
        sent_at = null, updated_at = clock_timestamp();
end;
$$;

create or replace function public.resend_ready_sms(p_order_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_order public.orders%rowtype;
  result_status text;
  result_error text;
begin
  perform laundry_private.require_staff();
  select * into target_order from laundry_private.lock_order(p_order_id);
  if target_order.status <> 'done' then
    raise exception 'Only orders that are ready for pickup get a ready text.' using errcode = '22023';
  end if;
  if not laundry_private.has_feature(target_order.shop_id, 'sms') then
    raise exception 'Your plan does not include text messages. Upgrade your plan to send them.' using errcode = '42501';
  end if;
  if not (select sms_enabled from public.shops where id = target_order.shop_id) then
    raise exception 'Text messages are turned off for this shop.' using errcode = '22023';
  end if;
  if exists (select 1 from public.sms_messages m
             where m.order_id = p_order_id and m.kind = 'ready' and m.status in ('queued', 'sending')) then
    raise exception 'This text is already being sent.' using errcode = '22023';
  end if;

  perform laundry_private.queue_ready_sms(p_order_id);
  select status, error into result_status, result_error
  from public.sms_messages where order_id = p_order_id and kind = 'ready';
  if result_status = 'skipped' then
    raise exception '%', result_error using errcode = '22023';
  end if;
  return result_status;
end;
$$;

create or replace function public.save_sms_settings(p_enabled boolean, p_template text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  shop uuid := laundry_private.require_manager_shop();
  clean text := btrim(p_template);
begin
  if p_enabled and not laundry_private.has_feature(shop, 'sms') then
    raise exception 'Your plan does not include text messages. Upgrade your plan to turn them on.' using errcode = '42501';
  end if;
  if p_enabled is null or clean is null or char_length(clean) not between 1 and 320 then
    raise exception 'Write a message of up to 320 characters.' using errcode = '22023';
  end if;
  if clean !~ '\{claim\}' then
    raise exception 'Keep {claim} in the message so customers know which order is ready.' using errcode = '22023';
  end if;
  update public.shops set sms_enabled = p_enabled, sms_ready_template = clean where id = shop;
end;
$$;

create or replace function laundry_private.expenses_require_premium()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not laundry_private.has_feature(new.shop_id, 'expenses') then
    raise exception 'Your plan does not include Expenses. Upgrade your plan to use them.' using errcode = '42501';
  end if;
  return new;
end;
$$;

-------------------------------------------------------------------------------
-- 3. Staff limit
-------------------------------------------------------------------------------

-- How many people besides one owner the shop may have signed in. Null: no limit (also for a
-- shop with no plan).
create function laundry_private.staff_limit(p_shop_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select p.staff_limit
  from laundry_private.shop_accounts a
  join laundry_private.plans p on p.id = a.plan_id
  where a.shop_id = p_shop_id
$$;

-- Runs whenever someone is added with access, gets access back, or moves to another shop.
create function laundry_private.staff_within_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  staff_cap integer;
  others integer;
  plan_name text;
begin
  if not new.active or (tg_op = 'UPDATE' and old.active and old.shop_id = new.shop_id) then
    return new;
  end if;
  staff_cap := laundry_private.staff_limit(new.shop_id);
  if staff_cap is null then
    return new;
  end if;
  -- One add at a time per shop, so two adds at once cannot both take the last place.
  perform 1 from public.shops where id = new.shop_id for update;
  select count(*) into others from public.staff_profiles
  where shop_id = new.shop_id and active and user_id <> new.user_id;
  if others + 1 > staff_cap + 1 then
    select p.name into plan_name
    from laundry_private.shop_accounts a join laundry_private.plans p on p.id = a.plan_id
    where a.shop_id = new.shop_id;
    raise exception 'Your % plan allows the owner and up to % staff. Upgrade your plan, or turn off someone''s access first.',
      plan_name, staff_cap using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger staff_within_limit before insert or update of active, shop_id on public.staff_profiles
for each row execute function laundry_private.staff_within_limit();

-------------------------------------------------------------------------------
-- 4. What the shop sees: every paid plan, what each includes, the highlighted one
-------------------------------------------------------------------------------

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
    'staff_limit', p.staff_limit,
    'trial', p.trial_days is not null,
    'trial_ends_on', a.trial_ends_on,
    'trial_days_left', case when a.trial_ends_on is null then null
                            else greatest(a.trial_ends_on - laundry_private.manila_today() + 1, 0) end,
    'upgrade_plans', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', u.name, 'monthly_price', u.monthly_price,
        'sms_monthly_limit', u.sms_monthly_limit, 'expenses', u.expenses, 'staff_limit', u.staff_limit,
        'featured', u.featured, 'current', u.id = a.plan_id, 'description', u.description)
        order by u.sort_order, u.monthly_price)
      from laundry_private.plans u
      where u.active and u.trial_days is null), '[]'))
  into result
  from (select shop as id) s
  left join laundry_private.shop_accounts a on a.shop_id = s.id
  left join laundry_private.plans p on p.id = a.plan_id;
  return result;
end;
$$;

-------------------------------------------------------------------------------
-- 5. App admin: the Plans page
-------------------------------------------------------------------------------

drop function public.admin_plans();
create function public.admin_plans()
returns table (
  id bigint,
  name text,
  monthly_price numeric,
  sms_monthly_limit integer,
  description text,
  active boolean,
  shops integer,
  premium boolean,
  trial_days integer,
  expenses boolean,
  featured boolean,
  staff_limit integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform laundry_private.require_app_admin(auth.uid());
  return query
  select p.id, p.name, p.monthly_price, p.sms_monthly_limit, p.description, p.active,
    (select count(*)::integer from laundry_private.shop_accounts a where a.plan_id = p.id),
    p.premium, p.trial_days, p.expenses, p.featured, p.staff_limit
  from laundry_private.plans p
  order by p.active desc, p.sort_order, p.monthly_price, p.name;
end;
$$;

drop function public.admin_save_plan(bigint, text, numeric, integer, text, boolean, boolean, integer);
-- Adds a plan (p_id null) or changes one. Changing a plan's price does not change what shops
-- already on it pay. Highlighting a plan takes the highlight off any other.
create function public.admin_save_plan(
  p_id bigint,
  p_name text,
  p_monthly_price numeric,
  p_sms_monthly_limit integer,
  p_description text,
  p_active boolean,
  p_expenses boolean,
  p_trial_days integer,
  p_featured boolean,
  p_staff_limit integer
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  clean_name text := btrim(coalesce(p_name, ''));
  plan_id bigint;
begin
  perform laundry_private.require_app_admin(auth.uid());
  if char_length(clean_name) not between 1 and 60 then
    raise exception 'Enter a plan name of up to 60 characters.' using errcode = '22023';
  end if;
  if p_monthly_price is null or p_monthly_price not between 0 and 1000000 then
    raise exception 'Enter a monthly price from 0 to 1,000,000.' using errcode = '22023';
  end if;
  if p_sms_monthly_limit is null or p_sms_monthly_limit not between 0 and 100000 then
    raise exception 'Enter texts per month from 0 to 100,000.' using errcode = '22023';
  end if;
  if char_length(btrim(p_description)) > 300 or p_active is null then
    raise exception 'Keep the description to 300 characters.' using errcode = '22023';
  end if;
  if p_expenses is null or p_featured is null then
    raise exception 'Choose whether the plan includes Expenses and whether it is highlighted.' using errcode = '22023';
  end if;
  if p_staff_limit is not null and p_staff_limit not between 0 and 1000 then
    raise exception 'Enter a staff limit from 0 to 1,000, or leave it empty for no limit.' using errcode = '22023';
  end if;
  if p_trial_days is not null and p_trial_days not between 1 and 365 then
    raise exception 'Enter a trial length from 1 to 365 days.' using errcode = '22023';
  end if;
  if exists (select 1 from laundry_private.plans where name = clean_name and id is distinct from p_id) then
    raise exception 'Another plan already has that name.' using errcode = '22023';
  end if;

  if p_featured then
    update laundry_private.plans set featured = false where featured and id is distinct from p_id;
  end if;

  if p_id is null then
    insert into laundry_private.plans (name, monthly_price, sms_monthly_limit, description, active,
      expenses, premium, featured, staff_limit, trial_days, sort_order)
    values (clean_name, round(p_monthly_price, 2), p_sms_monthly_limit, nullif(btrim(p_description), ''), p_active,
      p_expenses, p_expenses and p_sms_monthly_limit > 0, p_featured, p_staff_limit, p_trial_days,
      coalesce((select max(sort_order) + 1 from laundry_private.plans), 0))
    returning id into plan_id;
  else
    update laundry_private.plans
    set name = clean_name, monthly_price = round(p_monthly_price, 2), sms_monthly_limit = p_sms_monthly_limit,
        description = nullif(btrim(p_description), ''), active = p_active,
        expenses = p_expenses, premium = p_expenses and p_sms_monthly_limit > 0,
        featured = p_featured, staff_limit = p_staff_limit, trial_days = p_trial_days
    where id = p_id
    returning id into plan_id;
    if plan_id is null then
      raise exception 'That plan no longer exists.' using errcode = 'P0002';
    end if;
  end if;
  return plan_id;
end;
$$;

-------------------------------------------------------------------------------
-- 6. Permissions
-------------------------------------------------------------------------------

revoke execute on all functions in schema laundry_private from public, anon, authenticated;

revoke execute on function
  public.admin_plans(),
  public.admin_save_plan(bigint, text, numeric, integer, text, boolean, boolean, integer, boolean, integer)
  from public, anon;
grant execute on function
  public.admin_plans(),
  public.admin_save_plan(bigint, text, numeric, integer, text, boolean, boolean, integer, boolean, integer)
  to authenticated;

commit;

notify pgrst, 'reload schema';
