-- App admin: the person who runs this app for many shops (tenants) gets their own pages to see
-- every shop, what each pays and whether this month is paid, and to change a shop's settings,
-- branches and staff without SQL.
--
-- App admins are listed in laundry_private.app_admins. They do not need a staff profile, and
-- shop staff never become app admins. Add yourself once in the SQL Editor:
--
--   select laundry_private.add_app_admin('you@example.com');
--
-- Billing data (plans, each shop's fee, payments, notes) lives in laundry_private, which the
-- app's API cannot read directly, so shop owners never see it. Everything goes through the
-- admin_* functions below, which check that the caller is an app admin.
--
-- Creating a login and setting a password need Supabase's secret key, so the manage-staff Edge
-- Function does those steps for app admins too, through the app_admin_* functions at the end.

begin;

-------------------------------------------------------------------------------
-- 1. Who is an app admin
-------------------------------------------------------------------------------

create table laundry_private.app_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create function laundry_private.add_app_admin(p_email text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  admin_id uuid;
begin
  select id into admin_id from auth.users where lower(email) = lower(btrim(p_email));
  if admin_id is null then
    raise exception 'No login with the email %. Create it in Authentication → Users first.', p_email;
  end if;
  insert into laundry_private.app_admins (user_id) values (admin_id) on conflict do nothing;
end;
$$;

create function public.is_app_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from laundry_private.app_admins where user_id = auth.uid())
$$;

create function laundry_private.require_app_admin(p_user_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_user_id is null or not exists (select 1 from laundry_private.app_admins where user_id = p_user_id) then
    raise exception 'Only the app administrator can do this.' using errcode = '42501';
  end if;
end;
$$;

-- The first day of the current month in Philippine time.
create function laundry_private.manila_month()
returns date
language sql
stable
set search_path = ''
as $$
  select date_trunc('month', now() at time zone 'Asia/Manila')::date
$$;

-------------------------------------------------------------------------------
-- 2. Plans, each shop's subscription, and payments
-------------------------------------------------------------------------------

-- A plan is a starting point: choosing one fills in a shop's fee and text limit, which can
-- then be changed for that shop alone (for example a discount for an early client).
create table laundry_private.plans (
  id bigint generated always as identity primary key,
  name text not null unique check (char_length(btrim(name)) between 1 and 60),
  monthly_price numeric(10, 2) not null check (monthly_price between 0 and 1000000),
  sms_monthly_limit integer not null default 0 check (sms_monthly_limit between 0 and 100000),
  description text check (char_length(description) <= 300),
  active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

-- Example plans to edit on the Plans page. Prices are placeholders.
insert into laundry_private.plans (name, monthly_price, sms_monthly_limit, description, sort_order) values
  ('Basic', 499, 0, 'POS for one branch, no text messages.', 1),
  ('Standard', 999, 500, 'POS with text messages when laundry is ready.', 2),
  ('Pro', 1999, 2000, 'Several branches and more text messages.', 3);

-- One row per shop once the admin sets anything. A shop with no row pays nothing.
create table laundry_private.shop_accounts (
  shop_id uuid primary key references public.shops (id),
  plan_id bigint references laundry_private.plans (id),
  monthly_fee numeric(10, 2) not null default 0 check (monthly_fee between 0 and 1000000),
  -- The first month the shop is billed for. Months before it never count as unpaid.
  billing_start date not null default laundry_private.manila_month()
    check (extract(day from billing_start) = 1),
  contact_name text check (char_length(contact_name) <= 100),
  contact_phone text check (char_length(contact_phone) <= 40),
  notes text check (char_length(notes) <= 2000),
  updated_at timestamptz not null default now()
);

-- Shops that already exist start being billed this month.
insert into laundry_private.shop_accounts (shop_id) select id from public.shops;

-- Every new shop gets a row, however it is created (the app or laundry_private.create_shop).
create function laundry_private.add_shop_account()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into laundry_private.shop_accounts (shop_id) values (new.id) on conflict do nothing;
  return new;
end;
$$;

create trigger shops_add_account after insert on public.shops
for each row execute function laundry_private.add_shop_account();

-- One payment per shop per month. "Paid this month" means a row for this month exists.
create table laundry_private.subscription_payments (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops (id),
  period date not null check (extract(day from period) = 1),
  amount numeric(10, 2) not null check (amount between 0 and 10000000),
  method text not null check (method in ('cash', 'gcash', 'bank', 'other')),
  paid_on date not null,
  note text check (char_length(note) <= 200),
  recorded_by uuid,
  recorded_by_email text,
  created_at timestamptz not null default now(),
  constraint subscription_payments_shop_period_key unique (shop_id, period)
);

-- Months from billing_start to this month with no payment, for shops that pay a fee.
create function laundry_private.unpaid_months(p_shop_id uuid)
returns integer
language sql
stable
set search_path = ''
as $$
  select count(*)::integer
  from laundry_private.shop_accounts a
  cross join lateral generate_series(a.billing_start, laundry_private.manila_month(), interval '1 month') as m(period)
  where a.shop_id = p_shop_id
    and a.monthly_fee > 0
    and not exists (select 1 from laundry_private.subscription_payments p
                    where p.shop_id = a.shop_id and p.period = m.period::date)
$$;

-------------------------------------------------------------------------------
-- 3. Reading: every tenant, and one tenant in detail
-------------------------------------------------------------------------------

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
  sms_limit integer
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
    s.sms_enabled, laundry_private.sms_used_this_month(s.id), s.sms_monthly_limit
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

-- Everything on a tenant's page, as one JSON object.
create function public.admin_tenant(p_shop_id uuid)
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
-- 4. Changing a tenant
-------------------------------------------------------------------------------

create function laundry_private.require_tenant(p_shop_id uuid)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if not exists (select 1 from public.shops where id = p_shop_id) then
    raise exception 'This shop does not exist.' using errcode = 'P0002';
  end if;
end;
$$;

-- Name, access and contact details. Turning a shop off (active = false) signs all its staff
-- out of shop data until it is turned back on; nothing is deleted.
create function public.admin_save_tenant(
  p_shop_id uuid,
  p_name text,
  p_active boolean,
  p_contact_name text,
  p_contact_phone text,
  p_notes text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  clean_name text := btrim(coalesce(p_name, ''));
begin
  perform laundry_private.require_app_admin(auth.uid());
  perform laundry_private.require_tenant(p_shop_id);
  if char_length(clean_name) not between 1 and 120 then
    raise exception 'Enter a shop name of up to 120 characters.' using errcode = '22023';
  end if;
  if p_active is null then
    raise exception 'Choose whether the shop can use the app.' using errcode = '22023';
  end if;
  if char_length(btrim(p_contact_name)) > 100 or char_length(btrim(p_contact_phone)) > 40
      or char_length(btrim(p_notes)) > 2000 then
    raise exception 'Contact name, phone or notes are too long.' using errcode = '22023';
  end if;

  update public.shops set name = clean_name, active = p_active where id = p_shop_id;
  insert into laundry_private.shop_accounts (shop_id, contact_name, contact_phone, notes)
  values (p_shop_id, nullif(btrim(p_contact_name), ''), nullif(btrim(p_contact_phone), ''), nullif(btrim(p_notes), ''))
  on conflict (shop_id) do update
  set contact_name = excluded.contact_name, contact_phone = excluded.contact_phone,
      notes = excluded.notes, updated_at = clock_timestamp();
end;
$$;

-- Plan, monthly fee and the first billed month. p_plan_id null means a custom price.
create function public.admin_save_subscription(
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

  insert into laundry_private.shop_accounts (shop_id, plan_id, monthly_fee, billing_start)
  values (p_shop_id, p_plan_id, round(p_monthly_fee, 2), date_trunc('month', p_billing_start)::date)
  on conflict (shop_id) do update
  set plan_id = excluded.plan_id, monthly_fee = excluded.monthly_fee,
      billing_start = excluded.billing_start, updated_at = clock_timestamp();
end;
$$;

-- Text messages: on or off, how many per month, and the approved sender name.
create function public.admin_save_sms(
  p_shop_id uuid,
  p_enabled boolean,
  p_monthly_limit integer,
  p_sender_name text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  sender text := nullif(btrim(p_sender_name), '');
begin
  perform laundry_private.require_app_admin(auth.uid());
  perform laundry_private.require_tenant(p_shop_id);
  if p_enabled is null or p_monthly_limit is null or p_monthly_limit not between 0 and 100000 then
    raise exception 'Enter a monthly text limit from 0 to 100,000.' using errcode = '22023';
  end if;
  if char_length(sender) > 11 then
    raise exception 'A sender name has at most 11 characters.' using errcode = '22023';
  end if;
  update public.shops
  set sms_enabled = p_enabled, sms_monthly_limit = p_monthly_limit, sms_sender_name = sender
  where id = p_shop_id;
end;
$$;

-- Adds a branch (p_branch_id null) or renames, closes or reopens one. Returns its id.
create function public.admin_save_branch(p_shop_id uuid, p_branch_id uuid, p_name text, p_active boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  clean_name text := btrim(coalesce(p_name, ''));
  target_id uuid;
  assigned integer;
begin
  perform laundry_private.require_app_admin(auth.uid());
  perform laundry_private.require_tenant(p_shop_id);
  if char_length(clean_name) not between 1 and 120 or p_active is null then
    raise exception 'Enter a branch name of up to 120 characters.' using errcode = '22023';
  end if;
  if exists (select 1 from public.branches
             where shop_id = p_shop_id and name = clean_name and id is distinct from p_branch_id) then
    raise exception 'This shop already has a branch with that name.' using errcode = '22023';
  end if;

  if p_branch_id is null then
    insert into public.branches (shop_id, name, active) values (p_shop_id, clean_name, p_active)
    returning id into target_id;
    return target_id;
  end if;

  if not p_active then
    select count(*) into assigned from public.staff_profiles
    where branch_id = p_branch_id and shop_id = p_shop_id and active;
    if assigned > 0 then
      raise exception 'Move this branch''s % active staff to another branch first, or they cannot take orders.', assigned
        using errcode = '22023';
    end if;
    if not exists (select 1 from public.branches
                   where shop_id = p_shop_id and active and id <> p_branch_id) then
      raise exception 'A shop needs at least one open branch.' using errcode = '22023';
    end if;
  end if;

  update public.branches set name = clean_name, active = p_active
  where id = p_branch_id and shop_id = p_shop_id
  returning id into target_id;
  if target_id is null then
    raise exception 'This branch is not part of the shop.' using errcode = 'P0002';
  end if;
  return target_id;
end;
$$;

-- Changes anyone's name, role, branch and access in any shop. p_branch_id null means all branches.
create function public.admin_save_staff(
  p_user_id uuid,
  p_display_name text,
  p_role text,
  p_active boolean,
  p_branch_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.staff_profiles%rowtype;
  clean_name text := btrim(coalesce(p_display_name, ''));
begin
  perform laundry_private.require_app_admin(auth.uid());
  if char_length(clean_name) not between 1 and 100 then
    raise exception 'Enter a name of up to 100 characters.' using errcode = '22023';
  end if;
  if p_role is null or p_role not in ('manager', 'employee') or p_active is null then
    raise exception 'Choose Owner or Staff.' using errcode = '22023';
  end if;
  select * into target from public.staff_profiles where user_id = p_user_id for update;
  if not found then
    raise exception 'This person is not on any shop''s staff.' using errcode = 'P0002';
  end if;
  if p_branch_id is not null and not exists (
      select 1 from public.branches where id = p_branch_id and shop_id = target.shop_id and active) then
    raise exception 'Choose an open branch of this shop.' using errcode = '22023';
  end if;
  update public.staff_profiles
  set display_name = clean_name, role = p_role, active = p_active, branch_id = p_branch_id
  where user_id = p_user_id;
end;
$$;

-- Records a month as paid. One payment per shop per month.
create function public.admin_record_payment(
  p_shop_id uuid,
  p_period date,
  p_amount numeric,
  p_method text,
  p_paid_on date,
  p_note text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  payment_id uuid;
  month date := date_trunc('month', p_period)::date;
begin
  perform laundry_private.require_app_admin(auth.uid());
  perform laundry_private.require_tenant(p_shop_id);
  if p_period is null or p_paid_on is null then
    raise exception 'Choose the month and the date it was paid.' using errcode = '22023';
  end if;
  if p_amount is null or p_amount < 0 or p_amount > 10000000 then
    raise exception 'Enter the amount paid.' using errcode = '22023';
  end if;
  if p_method is null or p_method not in ('cash', 'gcash', 'bank', 'other') then
    raise exception 'Choose how they paid.' using errcode = '22023';
  end if;
  if char_length(btrim(p_note)) > 200 then
    raise exception 'Keep the note to 200 characters.' using errcode = '22023';
  end if;
  if exists (select 1 from laundry_private.subscription_payments where shop_id = p_shop_id and period = month) then
    raise exception 'A payment for % is already recorded. Remove it first to change it.',
      to_char(month, 'FMMonth YYYY') using errcode = '22023';
  end if;

  insert into laundry_private.subscription_payments
    (shop_id, period, amount, method, paid_on, note, recorded_by, recorded_by_email)
  values (p_shop_id, month, round(p_amount, 2), p_method, p_paid_on, nullif(btrim(p_note), ''),
    auth.uid(), auth.jwt()->>'email')
  returning id into payment_id;
  return payment_id;
end;
$$;

create function public.admin_delete_payment(p_payment_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform laundry_private.require_app_admin(auth.uid());
  delete from laundry_private.subscription_payments where id = p_payment_id;
  if not found then
    raise exception 'This payment was already removed.' using errcode = 'P0002';
  end if;
end;
$$;

-------------------------------------------------------------------------------
-- 5. Plans
-------------------------------------------------------------------------------

create function public.admin_plans()
returns table (
  id bigint,
  name text,
  monthly_price numeric,
  sms_monthly_limit integer,
  description text,
  active boolean,
  shops integer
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
    (select count(*)::integer from laundry_private.shop_accounts a where a.plan_id = p.id)
  from laundry_private.plans p
  order by p.active desc, p.sort_order, p.monthly_price, p.name;
end;
$$;

-- Adds a plan (p_id null) or changes one. Changing a plan's price does not change what shops
-- already on it pay: each shop keeps its own fee until it is changed on the shop's page.
create function public.admin_save_plan(
  p_id bigint,
  p_name text,
  p_monthly_price numeric,
  p_sms_monthly_limit integer,
  p_description text,
  p_active boolean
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
  if exists (select 1 from laundry_private.plans where name = clean_name and id is distinct from p_id) then
    raise exception 'Another plan already has that name.' using errcode = '22023';
  end if;

  if p_id is null then
    insert into laundry_private.plans (name, monthly_price, sms_monthly_limit, description, active, sort_order)
    values (clean_name, round(p_monthly_price, 2), p_sms_monthly_limit, nullif(btrim(p_description), ''), p_active,
      coalesce((select max(sort_order) + 1 from laundry_private.plans), 0))
    returning id into plan_id;
  else
    update laundry_private.plans
    set name = clean_name, monthly_price = round(p_monthly_price, 2), sms_monthly_limit = p_sms_monthly_limit,
        description = nullif(btrim(p_description), ''), active = p_active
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
-- 6. For the manage-staff Edge Function only (service role)
-------------------------------------------------------------------------------

-- Creates a shop, its first branch and its owner (a just-created login), on a plan.
create function public.app_admin_create_tenant(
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
  set plan_id = p_plan_id, monthly_fee = round(p_monthly_fee, 2), contact_name = owner_name
  where shop_id = new_shop;
  insert into public.staff_profiles (user_id, shop_id, branch_id, display_name, role, active, must_change_password)
  values (p_user_id, new_shop, null, owner_name, 'manager', true, true);
  return new_shop;
end;
$$;

-- Adds a just-created login to a shop. Staff of a one-branch shop work at that branch.
create function public.app_admin_add_staff(
  p_caller uuid,
  p_shop_id uuid,
  p_user_id uuid,
  p_display_name text,
  p_role text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  clean_name text := btrim(coalesce(p_display_name, ''));
  only_branch uuid;
begin
  perform laundry_private.require_app_admin(p_caller);
  perform laundry_private.require_tenant(p_shop_id);
  if char_length(clean_name) not between 1 and 100 then
    raise exception 'Enter a name of up to 100 characters.' using errcode = '22023';
  end if;
  if p_role is null or p_role not in ('manager', 'employee') then
    raise exception 'Choose Owner or Staff.' using errcode = '22023';
  end if;
  if p_role = 'employee' and (select count(*) from public.branches where shop_id = p_shop_id and active) = 1 then
    select id into only_branch from public.branches where shop_id = p_shop_id and active;
  end if;
  insert into public.staff_profiles (user_id, shop_id, branch_id, display_name, role, active, must_change_password)
  values (p_user_id, p_shop_id, only_branch, clean_name, p_role, true, true);
end;
$$;

-- Before the function sets a new temporary password for anyone on any shop's staff.
-- Returns their email.
create function public.app_admin_reset(p_caller uuid, p_user_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_email text;
begin
  perform laundry_private.require_app_admin(p_caller);
  if p_user_id = p_caller then
    raise exception 'Use Change password for your own account.' using errcode = '22023';
  end if;
  update public.staff_profiles set must_change_password = true where user_id = p_user_id;
  if not found then
    raise exception 'This person is not on any shop''s staff.' using errcode = 'P0002';
  end if;
  select email::text into target_email from auth.users where id = p_user_id;
  return target_email;
end;
$$;

-------------------------------------------------------------------------------
-- 7. Permissions
-------------------------------------------------------------------------------

revoke all on table laundry_private.app_admins, laundry_private.plans, laundry_private.shop_accounts,
  laundry_private.subscription_payments from public, anon, authenticated;
revoke execute on all functions in schema laundry_private from public, anon, authenticated;

revoke execute on function
  public.is_app_admin(),
  public.admin_tenants(),
  public.admin_tenant(uuid),
  public.admin_save_tenant(uuid, text, boolean, text, text, text),
  public.admin_save_subscription(uuid, bigint, numeric, date),
  public.admin_save_sms(uuid, boolean, integer, text),
  public.admin_save_branch(uuid, uuid, text, boolean),
  public.admin_save_staff(uuid, text, text, boolean, uuid),
  public.admin_record_payment(uuid, date, numeric, text, date, text),
  public.admin_delete_payment(uuid),
  public.admin_plans(),
  public.admin_save_plan(bigint, text, numeric, integer, text, boolean)
  from public, anon;
grant execute on function
  public.is_app_admin(),
  public.admin_tenants(),
  public.admin_tenant(uuid),
  public.admin_save_tenant(uuid, text, boolean, text, text, text),
  public.admin_save_subscription(uuid, bigint, numeric, date),
  public.admin_save_sms(uuid, boolean, integer, text),
  public.admin_save_branch(uuid, uuid, text, boolean),
  public.admin_save_staff(uuid, text, text, boolean, uuid),
  public.admin_record_payment(uuid, date, numeric, text, date, text),
  public.admin_delete_payment(uuid),
  public.admin_plans(),
  public.admin_save_plan(bigint, text, numeric, integer, text, boolean)
  to authenticated;

revoke execute on function
  public.app_admin_create_tenant(uuid, uuid, text, text, text, bigint, numeric),
  public.app_admin_add_staff(uuid, uuid, uuid, text, text),
  public.app_admin_reset(uuid, uuid)
  from public, anon, authenticated;
grant execute on function
  public.app_admin_create_tenant(uuid, uuid, text, text, text, bigint, numeric),
  public.app_admin_add_staff(uuid, uuid, uuid, text, text),
  public.app_admin_reset(uuid, uuid)
  to service_role;

commit;
