-- Free trial and Premium features.
--
-- Plans now say two more things:
--   * premium: shops on the plan get the Premium features (SMS texts and Expenses). Shops on a
--     plan without it see those pages with an "Upgrade" message instead.
--   * trial_days: the plan is a free trial that lasts this many days from the day a shop is put
--     on it. When the trial ends the shop keeps the POS but loses the Premium features, and its
--     owner sees a banner asking them to upgrade, until the app admin moves it to another plan.
--
-- A shop with no plan (a custom price) keeps every feature, so shops set up before plans
-- existed lose nothing.
--
-- The checks run in the database too, so a Basic shop cannot send texts or save expenses by
-- calling the API directly.

begin;

-------------------------------------------------------------------------------
-- 1. Plans and shops
-------------------------------------------------------------------------------

alter table laundry_private.plans
  add column premium boolean not null default false,
  add column trial_days integer check (trial_days between 1 and 365);

-- The plans that include texts already were the "premium" ones.
update laundry_private.plans set premium = true where sms_monthly_limit > 0;

-- The last day of a shop's free trial (Philippine date). Null when the shop is not on a trial.
alter table laundry_private.shop_accounts
  add column trial_ends_on date;

insert into laundry_private.plans (name, monthly_price, sms_monthly_limit, description, premium, trial_days, sort_order)
select 'Free trial', 0, 50, 'Try every feature free for 14 days, including 50 texts.', true, 14, 0
where not exists (select 1 from laundry_private.plans where name = 'Free trial');

create function laundry_private.manila_today()
returns date
language sql
stable
set search_path = ''
as $$
  select (now() at time zone 'Asia/Manila')::date
$$;

-- Whether a shop may use the Premium features today.
create function laundry_private.has_premium(p_shop_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case
      when a.plan_id is null then true
      else p.premium and (a.trial_ends_on is null or a.trial_ends_on >= laundry_private.manila_today())
    end
    from laundry_private.shop_accounts a
    left join laundry_private.plans p on p.id = a.plan_id
    where a.shop_id = p_shop_id), true)
$$;

-- The trial end date for a shop moving onto p_plan_id. A shop that stays on the same trial
-- plan keeps its end date, so saving its fee again does not restart the trial.
create function laundry_private.trial_end_for(p_shop_id uuid, p_plan_id bigint)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p.trial_days is null then null
    when a.plan_id = p.id and a.trial_ends_on is not null then a.trial_ends_on
    else laundry_private.manila_today() + p.trial_days - 1
  end
  from laundry_private.plans p
  left join laundry_private.shop_accounts a on a.shop_id = p_shop_id
  where p.id = p_plan_id
$$;

-------------------------------------------------------------------------------
-- 2. What the shop sees: its plan, its trial and what an upgrade gives
-------------------------------------------------------------------------------

create function public.shop_plan()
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

-------------------------------------------------------------------------------
-- 3. Premium features are checked in the database
-------------------------------------------------------------------------------

-- Expenses: saving one needs Premium. Removing one never does.
create function laundry_private.expenses_require_premium()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not laundry_private.has_premium(new.shop_id) then
    raise exception 'Expenses are a Premium feature. Upgrade your plan to use them.' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger expenses_require_premium before insert or update on public.expenses
for each row execute function laundry_private.expenses_require_premium();

-- Texts: none are queued for a shop without Premium.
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
  if not shop.sms_enabled or not laundry_private.has_premium(shop.id) then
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
  if not laundry_private.has_premium(target_order.shop_id) then
    raise exception 'Text messages are a Premium feature. Upgrade your plan to send them.' using errcode = '42501';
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
  if p_enabled and not laundry_private.has_premium(shop) then
    raise exception 'Text messages are a Premium feature. Upgrade your plan to turn them on.' using errcode = '42501';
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

-------------------------------------------------------------------------------
-- 4. App admin: plans, a shop's plan, and the tenant pages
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
  trial_days integer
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
    p.premium, p.trial_days
  from laundry_private.plans p
  order by p.active desc, p.sort_order, p.monthly_price, p.name;
end;
$$;

drop function public.admin_save_plan(bigint, text, numeric, integer, text, boolean);
-- Adds a plan (p_id null) or changes one. Changing a plan's price does not change what shops
-- already on it pay, and changing a trial's length does not move trials already running.
create function public.admin_save_plan(
  p_id bigint,
  p_name text,
  p_monthly_price numeric,
  p_sms_monthly_limit integer,
  p_description text,
  p_active boolean,
  p_premium boolean,
  p_trial_days integer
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
  if p_premium is null then
    raise exception 'Choose whether the plan includes Premium features.' using errcode = '22023';
  end if;
  if p_trial_days is not null and p_trial_days not between 1 and 365 then
    raise exception 'Enter a trial length from 1 to 365 days.' using errcode = '22023';
  end if;
  if exists (select 1 from laundry_private.plans where name = clean_name and id is distinct from p_id) then
    raise exception 'Another plan already has that name.' using errcode = '22023';
  end if;

  if p_id is null then
    insert into laundry_private.plans (name, monthly_price, sms_monthly_limit, description, active, premium, trial_days, sort_order)
    values (clean_name, round(p_monthly_price, 2), p_sms_monthly_limit, nullif(btrim(p_description), ''), p_active,
      p_premium, p_trial_days, coalesce((select max(sort_order) + 1 from laundry_private.plans), 0))
    returning id into plan_id;
  else
    update laundry_private.plans
    set name = clean_name, monthly_price = round(p_monthly_price, 2), sms_monthly_limit = p_sms_monthly_limit,
        description = nullif(btrim(p_description), ''), active = p_active,
        premium = p_premium, trial_days = p_trial_days
    where id = p_id
    returning id into plan_id;
    if plan_id is null then
      raise exception 'That plan no longer exists.' using errcode = 'P0002';
    end if;
  end if;
  return plan_id;
end;
$$;

-- Plan, monthly fee and the first billed month. p_plan_id null means a custom price.
-- Moving a shop onto a trial plan starts its trial today.
create or replace function public.admin_save_subscription(
  p_shop_id uuid,
  p_plan_id bigint,
  p_monthly_fee numeric,
  p_billing_start date
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  trial_end date;
begin
  perform laundry_private.require_app_admin(auth.uid());
  perform laundry_private.require_tenant(p_shop_id);
  if p_monthly_fee is null or p_monthly_fee < 0 or p_monthly_fee > 1000000 then
    raise exception 'Enter a monthly fee from 0 to 1,000,000.' using errcode = '22023';
  end if;
  if p_billing_start is null then
    raise exception 'Choose the first month to bill.' using errcode = '22023';
  end if;
  if p_plan_id is not null and not exists (select 1 from laundry_private.plans where id = p_plan_id) then
    raise exception 'That plan no longer exists.' using errcode = 'P0002';
  end if;
  trial_end := laundry_private.trial_end_for(p_shop_id, p_plan_id);

  insert into laundry_private.shop_accounts (shop_id, plan_id, monthly_fee, billing_start, trial_ends_on)
  values (p_shop_id, p_plan_id, round(p_monthly_fee, 2), date_trunc('month', p_billing_start)::date, trial_end)
  on conflict (shop_id) do update
  set plan_id = excluded.plan_id, monthly_fee = excluded.monthly_fee,
      billing_start = excluded.billing_start, trial_ends_on = excluded.trial_ends_on,
      updated_at = clock_timestamp();
end;
$$;

-- Creates a shop, its first branch and its owner (a just-created login), on a plan.
create or replace function public.app_admin_create_tenant(
  p_caller uuid,
  p_user_id uuid,
  p_shop_name text,
  p_branch_name text,
  p_owner_name text,
  p_plan_id bigint,
  p_monthly_fee numeric
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_shop uuid;
  shop_name text := btrim(coalesce(p_shop_name, ''));
  branch_name text := btrim(coalesce(p_branch_name, ''));
  owner_name text := btrim(coalesce(p_owner_name, ''));
  plan laundry_private.plans%rowtype;
begin
  perform laundry_private.require_app_admin(p_caller);
  if char_length(shop_name) not between 1 and 120 then
    raise exception 'Enter a shop name of up to 120 characters.' using errcode = '22023';
  end if;
  if char_length(branch_name) not between 1 and 120 then
    raise exception 'Enter the first branch''s name.' using errcode = '22023';
  end if;
  if char_length(owner_name) not between 1 and 100 then
    raise exception 'Enter the owner''s name.' using errcode = '22023';
  end if;
  if p_monthly_fee is null or p_monthly_fee not between 0 and 1000000 then
    raise exception 'Enter a monthly fee from 0 to 1,000,000.' using errcode = '22023';
  end if;
  if p_plan_id is not null then
    select * into plan from laundry_private.plans where id = p_plan_id;
    if not found then
      raise exception 'That plan no longer exists.' using errcode = 'P0002';
    end if;
  end if;

  new_shop := laundry_private.create_shop(shop_name, branch_name);
  if plan.id is not null then
    update public.shops set sms_monthly_limit = plan.sms_monthly_limit where id = new_shop;
  end if;
  update laundry_private.shop_accounts
  set plan_id = p_plan_id, monthly_fee = round(p_monthly_fee, 2), contact_name = owner_name,
      trial_ends_on = case when plan.trial_days is null then null
                           else laundry_private.manila_today() + plan.trial_days - 1 end
  where shop_id = new_shop;
  insert into public.staff_profiles (user_id, shop_id, branch_id, display_name, role, active, must_change_password)
  values (p_user_id, new_shop, null, owner_name, 'manager', true, true);
  return new_shop;
end;
$$;

drop function public.admin_tenants();
create function public.admin_tenants()
returns table (
  shop_id uuid,
  name text,
  active boolean,
  created_at timestamptz,
  plan_id bigint,
  plan_name text,
  monthly_fee numeric,
  billing_start date,
  paid_this_month boolean,
  paid_amount numeric,
  paid_on date,
  unpaid_months integer,
  owners text,
  owner_emails text,
  contact_name text,
  contact_phone text,
  branches integer,
  active_staff integer,
  orders_this_month integer,
  sales_this_month numeric,
  last_order_at timestamptz,
  sms_enabled boolean,
  sms_used integer,
  sms_limit integer,
  premium boolean,
  trial_ends_on date
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  this_month date := laundry_private.manila_month();
  month_start timestamptz := this_month::timestamp at time zone 'Asia/Manila';
begin
  perform laundry_private.require_app_admin(auth.uid());
  return query
  select s.id, s.name, s.active, s.created_at,
    a.plan_id, pl.name, coalesce(a.monthly_fee, 0), a.billing_start,
    pay.id is not null, pay.amount, pay.paid_on,
    laundry_private.unpaid_months(s.id),
    owner_list.names, owner_list.emails,
    a.contact_name, a.contact_phone,
    (select count(*)::integer from public.branches b where b.shop_id = s.id and b.active),
    (select count(*)::integer from public.staff_profiles p where p.shop_id = s.id and p.active),
    coalesce(month_orders.orders, 0), coalesce(month_orders.sales, 0),
    (select max(o.created_at) from public.orders o where o.shop_id = s.id),
    s.sms_enabled, laundry_private.sms_used_this_month(s.id), s.sms_monthly_limit,
    laundry_private.has_premium(s.id), a.trial_ends_on
  from public.shops s
  left join laundry_private.shop_accounts a on a.shop_id = s.id
  left join laundry_private.plans pl on pl.id = a.plan_id
  left join laundry_private.subscription_payments pay on pay.shop_id = s.id and pay.period = this_month
  left join lateral (
    select string_agg(p.display_name, ', ' order by p.display_name) as names,
      string_agg(u.email::text, ', ' order by p.display_name) as emails
    from public.staff_profiles p
    join auth.users u on u.id = p.user_id
    where p.shop_id = s.id and p.role = 'manager' and p.active
  ) owner_list on true
  left join lateral (
    select count(*)::integer as orders, sum(o.total) as sales
    from public.orders o
    where o.shop_id = s.id and o.status <> 'cancelled' and o.created_at >= month_start
  ) month_orders on true
  order by lower(s.name);
end;
$$;

create or replace function public.admin_tenant(p_shop_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  this_month date := laundry_private.manila_month();
  month_start timestamptz := this_month::timestamp at time zone 'Asia/Manila';
  result jsonb;
begin
  perform laundry_private.require_app_admin(auth.uid());

  select jsonb_build_object(
    'id', s.id,
    'name', s.name,
    'active', s.active,
    'created_at', s.created_at,
    'plan_id', a.plan_id,
    'plan_name', (select pl.name from laundry_private.plans pl where pl.id = a.plan_id),
    'monthly_fee', coalesce(a.monthly_fee, 0),
    'premium', laundry_private.has_premium(s.id),
    'trial_ends_on', a.trial_ends_on,
    'billing_start', coalesce(a.billing_start, this_month),
    'contact_name', a.contact_name,
    'contact_phone', a.contact_phone,
    'notes', a.notes,
    'this_month', this_month,
    'unpaid_months', laundry_private.unpaid_months(s.id),
    'sms', jsonb_build_object(
      'enabled', s.sms_enabled,
      'monthly_limit', s.sms_monthly_limit,
      'used_this_month', laundry_private.sms_used_this_month(s.id),
      'sender_name', s.sms_sender_name,
      'template', s.sms_ready_template),
    'discounts', jsonb_build_object(
      'percents', to_jsonb(s.discount_percents),
      'reasons', to_jsonb(s.discount_reasons),
      'owners_only', s.discounts_managers_only),
    'usage', jsonb_build_object(
      'orders_this_month', (select count(*) from public.orders o
                            where o.shop_id = s.id and o.status <> 'cancelled' and o.created_at >= month_start),
      'sales_this_month', (select coalesce(sum(o.total), 0) from public.orders o
                           where o.shop_id = s.id and o.status <> 'cancelled' and o.created_at >= month_start),
      'orders_total', (select count(*) from public.orders o where o.shop_id = s.id and o.status <> 'cancelled'),
      'last_order_at', (select max(o.created_at) from public.orders o where o.shop_id = s.id)),
    'branches', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', b.id, 'name', b.name, 'active', b.active,
        'staff', (select count(*) from public.staff_profiles p where p.branch_id = b.id and p.active))
        order by b.active desc, b.created_at)
      from public.branches b where b.shop_id = s.id), '[]'),
    'staff', coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id', p.user_id, 'display_name', p.display_name, 'email', u.email, 'role', p.role,
        'active', p.active, 'branch_id', p.branch_id, 'must_change_password', p.must_change_password,
        'last_sign_in_at', u.last_sign_in_at)
        order by p.active desc, p.role desc, lower(p.display_name))
      from public.staff_profiles p join auth.users u on u.id = p.user_id
      where p.shop_id = s.id), '[]'),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id, 'period', x.period, 'amount', x.amount, 'method', x.method,
        'paid_on', x.paid_on, 'note', x.note)
        order by x.period desc)
      from (select * from laundry_private.subscription_payments sp
            where sp.shop_id = s.id order by sp.period desc limit 24) x), '[]'),
    'services', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', v.name, 'price', v.price, 'pricing', v.pricing, 'minimum_kg', v.minimum_kg, 'active', v.is_active)
        order by v.sort_order, v.name)
      from public.services v where v.shop_id = s.id and v.deleted_at is null), '[]'),
    'addons', coalesce((
      select jsonb_agg(jsonb_build_object('name', d.name, 'price', d.price, 'active', d.is_active)
        order by d.sort_order, d.name)
      from public.addons d where d.shop_id = s.id and d.deleted_at is null), '[]')
  )
  into result
  from public.shops s
  left join laundry_private.shop_accounts a on a.shop_id = s.id
  where s.id = p_shop_id;

  if result is null then
    raise exception 'This shop does not exist.' using errcode = 'P0002';
  end if;
  return result;
end;
$$;

-------------------------------------------------------------------------------
-- 5. Permissions
-------------------------------------------------------------------------------

revoke execute on all functions in schema laundry_private from public, anon, authenticated;

revoke execute on function
  public.shop_plan(),
  public.admin_plans(),
  public.admin_save_plan(bigint, text, numeric, integer, text, boolean, boolean, integer),
  public.admin_tenants()
  from public, anon;
grant execute on function
  public.shop_plan(),
  public.admin_plans(),
  public.admin_save_plan(bigint, text, numeric, integer, text, boolean, boolean, integer),
  public.admin_tenants()
  to authenticated;

commit;

notify pgrst, 'reload schema';
