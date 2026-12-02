-- Multi-tenant: one Supabase project serves many laundry shops.
--
-- Every row now belongs to a shop (shop_id). Branches belong to a shop, and every order
-- belongs to a branch. Staff see only their own shop's data. Staff with a branch_id see only
-- that branch's orders; staff with no branch_id (owners) see every branch in their shop.
--
-- Runs on top of 20261120000000_pilot_baseline.sql. If the project already has data, it is
-- moved into one shop named 'My laundry shop' with a branch named 'Main branch'. Rename them
-- after the migration. Existing claim numbers are kept, and the shop's next number continues
-- after the highest one.

begin;

-------------------------------------------------------------------------------
-- 1. Shops and branches
-------------------------------------------------------------------------------

create table public.shops (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  active boolean not null default true,
  next_order_number bigint not null default 1 check (next_order_number > 0),
  created_at timestamptz not null default now()
);

create table public.branches (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops (id),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint branches_shop_name_key unique (shop_id, name),
  constraint branches_shop_id_id_key unique (shop_id, id)
);

-------------------------------------------------------------------------------
-- 2. Tenant columns
-------------------------------------------------------------------------------

alter table public.staff_profiles
  add column shop_id uuid references public.shops (id),
  add column branch_id uuid;
alter table public.services add column shop_id uuid references public.shops (id);
alter table public.addons add column shop_id uuid references public.shops (id);
alter table public.orders
  add column shop_id uuid references public.shops (id),
  add column branch_id uuid;
alter table public.order_items add column shop_id uuid;
alter table public.order_addons add column shop_id uuid;
alter table public.order_payments add column shop_id uuid;
alter table public.order_audit add column shop_id uuid;

-------------------------------------------------------------------------------
-- 3. Move existing data into a first shop
-------------------------------------------------------------------------------

do $$
declare
  first_shop uuid;
  first_branch uuid;
begin
  if exists (select 1 from public.staff_profiles) or exists (select 1 from public.services)
      or exists (select 1 from public.addons) or exists (select 1 from public.orders) then
    insert into public.shops (name, next_order_number)
    values ('My laundry shop',
      coalesce((select max(substring(order_number from '([0-9]+)$')::bigint) from public.orders), 0) + 1)
    returning id into first_shop;
    insert into public.branches (shop_id, name) values (first_shop, 'Main branch')
    returning id into first_branch;

    update public.staff_profiles set shop_id = first_shop;
    update public.services set shop_id = first_shop;
    update public.addons set shop_id = first_shop;
    update public.orders set shop_id = first_shop, branch_id = first_branch;
    update public.order_items set shop_id = first_shop;
    update public.order_addons set shop_id = first_shop;
    update public.order_payments set shop_id = first_shop;
    update public.order_audit set shop_id = first_shop;
  end if;
end;
$$;

-------------------------------------------------------------------------------
-- 4. Constraints: a row can only point at rows of its own shop
-------------------------------------------------------------------------------

alter table public.staff_profiles
  alter column shop_id set not null,
  add constraint staff_profiles_branch_fk foreign key (shop_id, branch_id)
    references public.branches (shop_id, id);

alter table public.services
  alter column shop_id set not null,
  drop constraint services_name_key,
  add constraint services_shop_name_key unique (shop_id, name),
  add constraint services_shop_id_id_key unique (shop_id, id);

alter table public.addons
  alter column shop_id set not null,
  drop constraint addons_name_key,
  add constraint addons_shop_name_key unique (shop_id, name),
  add constraint addons_shop_id_id_key unique (shop_id, id);

-- Claim numbers now count per shop (shops.next_order_number), so each shop starts at L-1.
alter table public.orders alter column order_number drop default;
drop sequence laundry_private.claim_numbers;

alter table public.orders
  alter column shop_id set not null,
  alter column branch_id set not null,
  drop constraint orders_order_number_key,
  add constraint orders_shop_order_number_key unique (shop_id, order_number),
  add constraint orders_shop_id_id_key unique (shop_id, id),
  add constraint orders_branch_fk foreign key (shop_id, branch_id)
    references public.branches (shop_id, id);

alter table public.order_items
  alter column shop_id set not null,
  add constraint order_items_order_fk foreign key (shop_id, order_id)
    references public.orders (shop_id, id),
  add constraint order_items_service_fk foreign key (shop_id, service_id)
    references public.services (shop_id, id);

alter table public.order_addons
  alter column shop_id set not null,
  add constraint order_addons_order_fk foreign key (shop_id, order_id)
    references public.orders (shop_id, id),
  add constraint order_addons_addon_fk foreign key (shop_id, addon_id)
    references public.addons (shop_id, id);

alter table public.order_payments
  alter column shop_id set not null,
  add constraint order_payments_order_fk foreign key (shop_id, order_id)
    references public.orders (shop_id, id);

alter table public.order_audit
  alter column shop_id set not null,
  add constraint order_audit_order_fk foreign key (shop_id, order_id)
    references public.orders (shop_id, id);

-------------------------------------------------------------------------------
-- 5. Indexes: every list query is filtered by shop first
-------------------------------------------------------------------------------

drop index public.orders_recent_idx;
drop index public.orders_status_recent_idx;
drop index public.order_payments_recorded_idx;

create index orders_shop_recent_idx on public.orders (shop_id, created_at desc, id desc);
create index orders_shop_status_recent_idx on public.orders (shop_id, status, created_at desc, id desc);
create index orders_branch_recent_idx on public.orders (shop_id, branch_id, created_at desc, id desc);
create index order_payments_shop_recorded_idx on public.order_payments (shop_id, recorded_at, id);
create index staff_profiles_shop_idx on public.staff_profiles (shop_id);
create index branches_shop_idx on public.branches (shop_id);

-------------------------------------------------------------------------------
-- 6. Who is signed in: role, shop and branch
-------------------------------------------------------------------------------

-- A staff account works only while both the account and its shop are active.
-- Set shops.active = false to suspend a shop (for example, an unpaid subscription).
create or replace function public.get_staff_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.role
  from public.staff_profiles p
  join public.shops s on s.id = p.shop_id
  where p.user_id = auth.uid() and p.active and s.active
$$;

create function public.current_shop_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.shop_id
  from public.staff_profiles p
  join public.shops s on s.id = p.shop_id
  where p.user_id = auth.uid() and p.active and s.active
$$;

-- Null means the staff member works across all branches of the shop.
create function public.current_branch_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.branch_id
  from public.staff_profiles p
  join public.shops s on s.id = p.shop_id
  where p.user_id = auth.uid() and p.active and s.active
$$;

create function laundry_private.require_shop()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  shop uuid := public.current_shop_id();
begin
  if shop is null then
    raise exception 'An active staff account is required.' using errcode = '42501';
  end if;
  return shop;
end;
$$;

-- Locks an order the signed-in staff member may act on. Orders of other shops, and of other
-- branches for branch staff, behave as if they do not exist.
create function laundry_private.lock_order(p_order_id uuid)
returns setof public.orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  staff_branch uuid := public.current_branch_id();
  target public.orders%rowtype;
begin
  select * into target from public.orders o
  where o.id = p_order_id
    and o.shop_id = public.current_shop_id()
    and (staff_branch is null or o.branch_id = staff_branch)
  for update;
  if not found then
    raise exception 'Order not found.' using errcode = 'P0002';
  end if;
  return next target;
end;
$$;

create or replace function laundry_private.audit_order(p_order_id uuid, p_action text, p_reason text default null)
returns void
language sql
set search_path = ''
as $$
  insert into public.order_audit (shop_id, order_id, action, reason, recorded_by, recorded_by_email)
  select o.shop_id, o.id, p_action, p_reason, auth.uid(), auth.jwt()->>'email'
  from public.orders o
  where o.id = p_order_id
$$;

-------------------------------------------------------------------------------
-- 7. Row-level security: each shop sees only its own rows
-------------------------------------------------------------------------------

alter table public.shops enable row level security;
alter table public.branches enable row level security;
revoke all on table public.shops, public.branches from public, anon, authenticated;
grant select on table public.shops, public.branches to authenticated;

create policy shops_read on public.shops for select to authenticated
  using (id = (select public.current_shop_id()));
create policy branches_read on public.branches for select to authenticated
  using (shop_id = (select public.current_shop_id()));

drop policy staff_profiles_read on public.staff_profiles;
drop policy services_read on public.services;
drop policy addons_read on public.addons;
drop policy orders_read on public.orders;
drop policy order_items_read on public.order_items;
drop policy order_addons_read on public.order_addons;
drop policy order_payments_read on public.order_payments;
drop policy order_audit_read on public.order_audit;

create policy staff_profiles_read on public.staff_profiles for select to authenticated
  using (shop_id = (select public.current_shop_id())
    and ((select public.get_staff_role()) = 'manager' or (user_id = (select auth.uid()) and active)));
create policy services_read on public.services for select to authenticated
  using (shop_id = (select public.current_shop_id()));
create policy addons_read on public.addons for select to authenticated
  using (shop_id = (select public.current_shop_id()));
create policy orders_read on public.orders for select to authenticated
  using (shop_id = (select public.current_shop_id())
    and ((select public.current_branch_id()) is null or branch_id = (select public.current_branch_id())));
create policy order_items_read on public.order_items for select to authenticated
  using (shop_id = (select public.current_shop_id()));
create policy order_addons_read on public.order_addons for select to authenticated
  using (shop_id = (select public.current_shop_id()));
create policy order_payments_read on public.order_payments for select to authenticated
  using (shop_id = (select public.current_shop_id()) and (select public.get_staff_role()) = 'manager');
create policy order_audit_read on public.order_audit for select to authenticated
  using (shop_id = (select public.current_shop_id()) and (select public.get_staff_role()) = 'manager');

-------------------------------------------------------------------------------
-- 8. Order functions, now scoped to the signed-in shop and branch
-------------------------------------------------------------------------------

create or replace function public.record_order_payment(p_order_id uuid, p_request_id uuid, p_method text, p_expected_total numeric)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := laundry_private.require_staff();
  target_order public.orders%rowtype;
  existing_payment public.order_payments%rowtype;
  payment_id uuid;
begin
  if p_request_id is null or p_method is null or p_method not in ('cash', 'gcash', 'other') or p_expected_total is null then
    raise exception 'A valid payment method and request ID are required.' using errcode = '22023';
  end if;

  select * into target_order from laundry_private.lock_order(p_order_id);

  select * into existing_payment from public.order_payments where request_id = p_request_id;
  if found then
    if existing_payment.order_id <> p_order_id or existing_payment.recorded_by <> actor_id
        or existing_payment.method <> p_method or existing_payment.amount <> p_expected_total then
      raise exception 'Payment request does not match the original payment.' using errcode = '22023';
    end if;
    return existing_payment.id;
  end if;

  if target_order.status in ('cancelled', 'released') or target_order.payment_status then
    raise exception 'This order cannot accept another payment.' using errcode = '22023';
  end if;
  if target_order.total <> p_expected_total then
    raise exception 'The amount due changed. Refresh the order and confirm the new total.' using errcode = '22023';
  end if;

  insert into public.order_payments (shop_id, request_id, order_id, amount, method, recorded_by, recorded_by_email)
  values (target_order.shop_id, p_request_id, p_order_id, target_order.total, p_method, actor_id, auth.jwt()->>'email')
  returning id into payment_id;
  update public.orders set payment_status = true, updated_at = clock_timestamp() where id = p_order_id;
  perform laundry_private.audit_order(p_order_id, 'paid');
  return payment_id;
end;
$$;

-- save_order gains an optional p_branch_id at the end. Branch staff always save to their own
-- branch. Owners (no branch) must pass p_branch_id when the shop has more than one branch.
drop function public.save_order(uuid, uuid, text, text, timestamptz, text, jsonb, jsonb, text, numeric, timestamptz);

create function public.save_order(
  p_request_id uuid,
  p_order_id uuid,
  p_customer_name text,
  p_customer_phone text,
  p_pickup_at timestamptz,
  p_notes text,
  p_items jsonb,
  p_addons jsonb,
  p_payment_method text,
  p_expected_total numeric,
  p_expected_updated_at timestamptz,
  p_branch_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  acting_user uuid := laundry_private.require_staff();
  acting_shop uuid := laundry_private.require_shop();
  staff_branch uuid := public.current_branch_id();
  target_branch uuid;
  target_order public.orders%rowtype;
  existing_request laundry_private.order_save_requests%rowtype;
  order_uuid uuid;
  claim_number bigint;
  request_hash bytea;
  normalized_name text := btrim(p_customer_name);
  normalized_phone text := nullif(btrim(p_customer_phone), '');
  normalized_notes text := nullif(btrim(p_notes), '');
  item_count integer;
  addon_count integer;
  item_snapshot jsonb;
  addon_snapshot jsonb;
  item_total numeric;
  addon_total numeric;
begin
  if p_request_id is null or normalized_name is null or char_length(normalized_name) not between 1 and 120
      or char_length(normalized_phone) > 40 or char_length(normalized_notes) > 2000 or p_expected_total is null then
    raise exception 'Enter a customer name and valid order details.' using errcode = '22023';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_typeof(p_addons) is distinct from 'array' then
    raise exception 'Services and add-ons must be lists.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) not between 1 and 100 or jsonb_array_length(p_addons) > 100 then
    raise exception 'Select at least one service and up to 100 services or add-ons per order.' using errcode = '22023';
  end if;
  if p_payment_method is not null and (p_order_id is not null or p_payment_method not in ('cash', 'gcash', 'other')) then
    raise exception 'Select a valid payment method for a new order.' using errcode = '22023';
  end if;

  request_hash := sha256(convert_to(jsonb_build_array(
    p_order_id, normalized_name, normalized_phone, extract(epoch from p_pickup_at), normalized_notes,
    p_items, p_addons, p_payment_method, trim_scale(p_expected_total), extract(epoch from p_expected_updated_at),
    p_branch_id
  )::text, 'UTF8'));
  insert into laundry_private.order_save_requests (request_id, actor_id, payload_hash)
  values (p_request_id, acting_user, request_hash) on conflict (request_id) do nothing;
  if not found then
    select * into existing_request from laundry_private.order_save_requests where request_id = p_request_id;
    if existing_request.actor_id <> acting_user or existing_request.payload_hash <> request_hash then
      raise exception 'Order request does not match the original save.' using errcode = '22023';
    end if;
    return existing_request.order_id;
  end if;

  if p_order_id is not null then
    select * into target_order from laundry_private.lock_order(p_order_id);
    if p_branch_id is not null and p_branch_id <> target_order.branch_id then
      raise exception 'An order cannot move to another branch.' using errcode = '22023';
    end if;
    if target_order.status not in ('pending', 'done') or target_order.payment_status then
      raise exception 'Only unpaid, unreleased orders can be edited.' using errcode = '22023';
    end if;
    if target_order.updated_at is distinct from p_expected_updated_at then
      raise exception 'This order changed. Reopen it before saving.' using errcode = '22023';
    end if;
  elsif staff_branch is not null then
    if p_branch_id is not null and p_branch_id <> staff_branch then
      raise exception 'You can only take orders for your own branch.' using errcode = '42501';
    end if;
    target_branch := staff_branch;
  elsif p_branch_id is not null then
    select b.id into target_branch from public.branches b
    where b.id = p_branch_id and b.shop_id = acting_shop and b.active;
    if not found then
      raise exception 'Choose an active branch of your shop.' using errcode = '22023';
    end if;
  else
    select b.id into target_branch from public.branches b
    where b.shop_id = acting_shop and b.active;
    if (select count(*) from public.branches b where b.shop_id = acting_shop and b.active) <> 1 then
      raise exception 'Choose the branch for this order.' using errcode = '22023';
    end if;
  end if;

  -- Preserve prices and names for existing lines. Use active catalog values for newly added lines.
  select count(*), jsonb_agg(jsonb_build_object('id', s.id, 'quantity', i.quantity,
    'name', coalesce(old.service_name, s.name), 'price', coalesce(old.price, s.price))),
    sum(coalesce(old.price, s.price) * i.quantity)
  into item_count, item_snapshot, item_total
  from jsonb_to_recordset(p_items) as i(id bigint, quantity integer)
  join public.services s on s.id = i.id and s.shop_id = acting_shop
  left join public.order_items old on old.order_id = p_order_id and old.service_id = s.id
  where (old.id is not null or s.is_active) and i.quantity between 1 and 1000;

  select count(*), jsonb_agg(jsonb_build_object('id', a.id, 'quantity', i.quantity,
    'name', coalesce(old.addon_name, a.name), 'price', coalesce(old.unit_price, a.price))),
    coalesce(sum(coalesce(old.unit_price, a.price) * i.quantity), 0)
  into addon_count, addon_snapshot, addon_total
  from jsonb_to_recordset(p_addons) as i(id bigint, quantity integer)
  join public.addons a on a.id = i.id and a.shop_id = acting_shop
  left join public.order_addons old on old.order_id = p_order_id and old.addon_id = a.id
  where (old.id is not null or a.is_active) and i.quantity between 1 and 1000;

  if item_count <> jsonb_array_length(p_items) or addon_count <> jsonb_array_length(p_addons) then
    raise exception 'Check service and add-on availability and quantities.' using errcode = '22023';
  end if;
  if item_total + addon_total <> p_expected_total then
    raise exception 'The price changed. Reopen the order form and confirm the new total.' using errcode = '22023';
  end if;

  if p_order_id is null then
    update public.shops set next_order_number = next_order_number + 1
    where id = acting_shop
    returning next_order_number - 1 into claim_number;

    insert into public.orders (shop_id, branch_id, order_number, customer_name, customer_phone, pickup_at, notes,
      total, created_by, created_by_email)
    values (acting_shop, target_branch, 'L-' || claim_number, normalized_name, normalized_phone, p_pickup_at,
      normalized_notes, item_total + addon_total, acting_user, auth.jwt()->>'email')
    returning id into order_uuid;
    perform laundry_private.audit_order(order_uuid, 'created');
  else
    order_uuid := p_order_id;
    update public.orders set customer_name = normalized_name, customer_phone = normalized_phone, pickup_at = p_pickup_at,
      notes = normalized_notes, total = item_total + addon_total, updated_at = clock_timestamp()
    where id = order_uuid;
    delete from public.order_addons where order_id = order_uuid;
    delete from public.order_items where order_id = order_uuid;
    perform laundry_private.audit_order(order_uuid, 'edited');
  end if;

  insert into public.order_items (shop_id, order_id, service_id, service_name, price, quantity)
  select acting_shop, order_uuid, i.id, i.name, i.price, i.quantity
  from jsonb_to_recordset(item_snapshot) as i(id bigint, name text, price numeric, quantity integer);
  insert into public.order_addons (shop_id, order_id, addon_id, addon_name, unit_price, quantity)
  select acting_shop, order_uuid, a.id, a.name, a.price, a.quantity
  from jsonb_to_recordset(coalesce(addon_snapshot, '[]')) as a(id bigint, name text, price numeric, quantity integer);

  if p_payment_method is not null then
    perform public.record_order_payment(order_uuid, p_request_id, p_payment_method, p_expected_total);
  end if;

  update laundry_private.order_save_requests set order_id = order_uuid where request_id = p_request_id;
  return order_uuid;
end;
$$;

create or replace function public.advance_order(p_order_id uuid, p_status text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_order public.orders%rowtype;
begin
  perform laundry_private.require_staff();
  if p_status is null or p_status not in ('done', 'released') then
    raise exception 'Select a valid next status.' using errcode = '22023';
  end if;
  select * into target_order from laundry_private.lock_order(p_order_id);
  if target_order.status = p_status then
    return p_order_id;
  end if;
  if not ((p_status = 'done' and target_order.status = 'pending')
       or (p_status = 'released' and target_order.status = 'done' and target_order.payment_status)) then
    raise exception 'Finish the laundry and collect payment before release.' using errcode = '22023';
  end if;
  update public.orders set status = p_status, updated_at = clock_timestamp() where id = p_order_id;
  perform laundry_private.audit_order(p_order_id, p_status);
  return p_order_id;
end;
$$;

create or replace function public.void_order(p_order_id uuid, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_order public.orders%rowtype;
  normalized_reason text := btrim(p_reason);
begin
  if public.get_staff_role() is distinct from 'manager' then
    raise exception 'A manager account is required to void an order.' using errcode = '42501';
  end if;
  if normalized_reason is null or char_length(normalized_reason) not between 1 and 500 then
    raise exception 'Enter a reason for voiding the order.' using errcode = '22023';
  end if;
  select * into target_order from laundry_private.lock_order(p_order_id);
  if target_order.status = 'cancelled' then
    return p_order_id;
  end if;
  if target_order.status = 'released' or target_order.payment_status then
    raise exception 'Paid or released orders cannot be voided.' using errcode = '22023';
  end if;
  update public.orders set status = 'cancelled', updated_at = clock_timestamp() where id = p_order_id;
  perform laundry_private.audit_order(p_order_id, 'cancelled', normalized_reason);
  return p_order_id;
end;
$$;

-------------------------------------------------------------------------------
-- 9. Admin helpers for onboarding shops (SQL Editor only, never from the app)
-------------------------------------------------------------------------------

-- select laundry_private.create_shop('Sunshine Laundry', 'Sampaloc');
create function laundry_private.create_shop(p_shop_name text, p_branch_name text default 'Main branch')
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  new_shop uuid;
begin
  insert into public.shops (name) values (btrim(p_shop_name)) returning id into new_shop;
  insert into public.branches (shop_id, name) values (new_shop, btrim(p_branch_name));
  return new_shop;
end;
$$;

-- Leave p_branch_id null for an owner who manages every branch.
-- select laundry_private.add_staff('<shop id>', '<auth user id>', 'Aling Nena', 'manager');
create function laundry_private.add_staff(
  p_shop_id uuid,
  p_user_id uuid,
  p_display_name text,
  p_role text,
  p_branch_id uuid default null
)
returns void
language sql
set search_path = ''
as $$
  insert into public.staff_profiles (user_id, shop_id, branch_id, display_name, role)
  values (p_user_id, p_shop_id, p_branch_id, btrim(p_display_name), p_role)
$$;

-------------------------------------------------------------------------------
-- 10. Permissions
-------------------------------------------------------------------------------

revoke execute on all functions in schema laundry_private from public, anon, authenticated;
revoke execute on function public.current_shop_id(), public.current_branch_id(),
  public.save_order(uuid, uuid, text, text, timestamptz, text, jsonb, jsonb, text, numeric, timestamptz, uuid)
  from public, anon, authenticated;
grant execute on function public.current_shop_id(), public.current_branch_id(),
  public.save_order(uuid, uuid, text, text, timestamptz, text, jsonb, jsonb, text, numeric, timestamptz, uuid)
  to authenticated;

commit;
