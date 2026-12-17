-- Launch fixes.
--
--   1. Staff of a shop with more than one branch must belong to one branch. Before this, staff
--      the owner added in such a shop had no branch, so they could see and change every branch.
--      Owners now choose the branch on the Staff page. Owners themselves see all branches.
--   2. Deleting an order keeps a record of it (deleted_orders): who, when, why, and what it was.
--      An order whose cash was already counted at the end of a shift cannot be deleted, so the
--      sales and the counted cash always agree. Void it instead.
--   3. Undo for "Ready" and "Released": a wrong tap can be taken back. Ready can be undone until
--      the customer's text goes out; Released can be undone within 15 minutes.
--   4. A payment dated on an earlier day is never earlier than the order itself.
--   5. A new order's pickup time cannot be in the past.
--   6. App crashes are recorded (laundry_private.client_errors), so you hear about them.

begin;

-------------------------------------------------------------------------------
-- 1. One branch for each staff member
-------------------------------------------------------------------------------

-- The branch a person works at, checked against the shop's open branches.
-- Owners: always all branches (null). Staff: the only branch, or the one chosen.
create function laundry_private.staff_branch(p_shop_id uuid, p_role text, p_branch_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  open_count integer;
  only_branch uuid;
begin
  if p_role = 'manager' then
    return null;
  end if;
  select count(*), min(id::text)::uuid into open_count, only_branch
  from public.branches where shop_id = p_shop_id and active;
  if p_branch_id is not null then
    if not exists (select 1 from public.branches where id = p_branch_id and shop_id = p_shop_id and active) then
      raise exception 'Choose one of the shop''s open branches.' using errcode = '22023';
    end if;
    return p_branch_id;
  end if;
  if open_count = 1 then
    return only_branch;
  end if;
  raise exception 'Choose which branch they work at.' using errcode = '22023';
end;
$$;

drop function public.staff_list();
create function public.staff_list()
returns table (
  user_id uuid,
  display_name text,
  email text,
  role text,
  active boolean,
  must_change_password boolean,
  last_sign_in_at timestamptz,
  is_me boolean,
  branch_id uuid,
  branch_name text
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
         u.last_sign_in_at, p.user_id = auth.uid(), p.branch_id, b.name
  from public.staff_profiles p
  join auth.users u on u.id = p.user_id
  left join public.branches b on b.id = p.branch_id
  where p.shop_id = owner_shop
  order by p.active desc, p.role desc, lower(p.display_name);
end;
$$;

drop function public.save_staff(uuid, text, text, boolean);
create function public.save_staff(p_user_id uuid, p_display_name text, p_role text, p_active boolean,
  p_branch_id uuid default null)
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
  set display_name = clean_name, role = p_role, active = p_active,
      branch_id = laundry_private.staff_branch(owner_shop, p_role, p_branch_id)
  where user_id = p_user_id;
end;
$$;

drop function public.staff_admin_add(uuid, uuid, text, text);
create function public.staff_admin_add(p_caller uuid, p_user_id uuid, p_display_name text, p_role text,
  p_branch_id uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner_shop uuid := laundry_private.require_owner(p_caller);
  clean_name text := btrim(coalesce(p_display_name, ''));
begin
  if char_length(clean_name) not between 1 and 100 then
    raise exception 'Enter a name of up to 100 characters.' using errcode = '22023';
  end if;
  if p_role is null or p_role not in ('manager', 'employee') then
    raise exception 'Choose Owner or Staff.' using errcode = '22023';
  end if;
  insert into public.staff_profiles (user_id, shop_id, branch_id, display_name, role, active, must_change_password)
  values (p_user_id, owner_shop, laundry_private.staff_branch(owner_shop, p_role, p_branch_id),
    clean_name, p_role, true, true);
  return owner_shop;
end;
$$;

drop function public.app_admin_add_staff(uuid, uuid, uuid, text, text);
create function public.app_admin_add_staff(
  p_caller uuid,
  p_shop_id uuid,
  p_user_id uuid,
  p_display_name text,
  p_role text,
  p_branch_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  clean_name text := btrim(coalesce(p_display_name, ''));
begin
  perform laundry_private.require_app_admin(p_caller);
  perform laundry_private.require_tenant(p_shop_id);
  if char_length(clean_name) not between 1 and 100 then
    raise exception 'Enter a name of up to 100 characters.' using errcode = '22023';
  end if;
  if p_role is null or p_role not in ('manager', 'employee') then
    raise exception 'Choose Owner or Staff.' using errcode = '22023';
  end if;
  insert into public.staff_profiles (user_id, shop_id, branch_id, display_name, role, active, must_change_password)
  values (p_user_id, p_shop_id, laundry_private.staff_branch(p_shop_id, p_role, p_branch_id),
    clean_name, p_role, true, true);
end;
$$;

create or replace function public.admin_save_staff(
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
  update public.staff_profiles
  set display_name = clean_name, role = p_role, active = p_active,
      branch_id = laundry_private.staff_branch(target.shop_id, p_role, p_branch_id)
  where user_id = p_user_id;
end;
$$;

-------------------------------------------------------------------------------
-- 2. Deleted orders leave a record
-------------------------------------------------------------------------------

create table public.deleted_orders (
  id uuid primary key default gen_random_uuid(),
  -- Goes with the shop when the app admin deletes a whole shop.
  shop_id uuid not null references public.shops (id) on delete cascade,
  branch_id uuid,
  order_id uuid not null,
  order_number text,
  customer_name text,
  total numeric(12, 2),
  paid_amount numeric(12, 2),
  reason text not null,
  snapshot jsonb not null,
  deleted_by uuid not null,
  deleted_by_email text,
  deleted_at timestamptz not null default clock_timestamp()
);
create index deleted_orders_shop_idx on public.deleted_orders (shop_id, deleted_at desc);

alter table public.deleted_orders enable row level security;
revoke all on public.deleted_orders from public, anon, authenticated;
grant select on public.deleted_orders to authenticated;
create policy deleted_orders_read on public.deleted_orders for select to authenticated
  using (shop_id = public.current_shop_id() and public.get_staff_role() = 'manager');

drop function public.delete_order(uuid);
create function public.delete_order(p_order_id uuid, p_reason text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.orders%rowtype;
  normalized_reason text := coalesce(nullif(btrim(p_reason), ''), 'No reason given');
  paid numeric;
begin
  if public.get_staff_role() is distinct from 'manager' then
    raise exception 'Only an owner can delete an order.' using errcode = '42501';
  end if;
  if char_length(normalized_reason) > 200 then
    raise exception 'Keep the reason under 200 characters.' using errcode = '22023';
  end if;
  select * into target from laundry_private.lock_order(p_order_id);
  -- A text that went out (or is going out) counts toward the month's limit, so its record stays.
  if exists (select 1 from public.sms_messages m
             where m.order_id = p_order_id and m.status in ('sending', 'sent')) then
    raise exception 'A text was already sent for this order, so it cannot be deleted. Void it instead.'
      using errcode = '22023';
  end if;
  -- Cash already counted at the end of a shift stays in the sales, so the two always agree.
  if exists (select 1 from public.order_payments p join public.cash_shifts s on s.id = p.shift_id
             where p.order_id = p_order_id and s.closed_at is not null) then
    raise exception 'The money for this order was already counted at the end of a shift, so it cannot be deleted. Void it instead.'
      using errcode = '22023';
  end if;

  select sum(amount) into paid from public.order_payments where order_id = p_order_id;
  insert into public.deleted_orders (shop_id, branch_id, order_id, order_number, customer_name, total,
    paid_amount, reason, snapshot, deleted_by, deleted_by_email)
  values (target.shop_id, target.branch_id, target.id, target.order_number, target.customer_name, target.total,
    paid, normalized_reason,
    jsonb_build_object(
      'order', to_jsonb(target),
      'items', coalesce((select jsonb_agg(to_jsonb(i)) from public.order_items i where i.order_id = p_order_id), '[]'),
      'addons', coalesce((select jsonb_agg(to_jsonb(a)) from public.order_addons a where a.order_id = p_order_id), '[]'),
      'payments', coalesce((select jsonb_agg(to_jsonb(p)) from public.order_payments p where p.order_id = p_order_id), '[]'),
      'history', coalesce((select jsonb_agg(to_jsonb(h)) from public.order_audit h where h.order_id = p_order_id), '[]')),
    auth.uid(), auth.jwt()->>'email');

  delete from public.sms_messages where order_id = p_order_id;
  delete from public.order_payments where order_id = p_order_id;
  delete from public.order_audit where order_id = p_order_id;
  delete from public.order_addons where order_id = p_order_id;
  delete from public.order_items where order_id = p_order_id;
  delete from laundry_private.order_save_requests where order_id = p_order_id;
  delete from public.orders where id = p_order_id;
  return p_order_id;
end;
$$;

-------------------------------------------------------------------------------
-- 3. Undo Ready and Released
-------------------------------------------------------------------------------

alter table public.order_audit drop constraint if exists order_audit_action_check;
alter table public.order_audit add constraint order_audit_action_check
  check (action in ('created', 'edited', 'done', 'released', 'cancelled', 'paid', 'payment_undone',
                    'ready_undone', 'release_undone'));

-- p_status: 'done' (ready), 'released' (given to the customer), or a step back:
-- 'pending' from Ready (until the text goes out), 'done' from Released (within 15 minutes).
create or replace function public.advance_order(p_order_id uuid, p_status text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_order public.orders%rowtype;
  released_at timestamptz;
begin
  perform laundry_private.require_staff();
  if p_status is null or p_status not in ('pending', 'done', 'released') then
    raise exception 'Select a valid next status.' using errcode = '22023';
  end if;
  select * into target_order from laundry_private.lock_order(p_order_id);
  if target_order.status = p_status then
    return p_order_id;
  end if;

  -- Undo Ready: only while the customer has not been texted.
  if p_status = 'pending' and target_order.status = 'done' then
    if exists (select 1 from public.sms_messages m
               where m.order_id = p_order_id and m.kind = 'ready' and m.status in ('sending', 'sent')) then
      raise exception 'The customer was already texted that it is ready, so it stays Ready.' using errcode = '22023';
    end if;
    delete from public.sms_messages where order_id = p_order_id and kind = 'ready';
    update public.orders set status = 'pending', updated_at = clock_timestamp() where id = p_order_id;
    perform laundry_private.audit_order(p_order_id, 'ready_undone');
    return p_order_id;
  end if;

  -- Undo Released: within 15 minutes.
  if p_status = 'done' and target_order.status = 'released' then
    select max(recorded_at) into released_at from public.order_audit
    where order_id = p_order_id and action = 'released';
    if released_at is null or released_at < clock_timestamp() - interval '15 minutes' then
      raise exception 'It was released more than 15 minutes ago, so it stays Released.' using errcode = '22023';
    end if;
    update public.orders set status = 'done', updated_at = clock_timestamp() where id = p_order_id;
    perform laundry_private.audit_order(p_order_id, 'release_undone');
    return p_order_id;
  end if;

  if not ((p_status = 'done' and target_order.status = 'pending')
       or (p_status = 'released' and target_order.status = 'done' and target_order.payment_status)) then
    raise exception 'Mark it ready and take payment first, then give it to the customer.' using errcode = '22023';
  end if;
  update public.orders set status = p_status, updated_at = clock_timestamp() where id = p_order_id;
  perform laundry_private.audit_order(p_order_id, p_status);
  return p_order_id;
end;
$$;

-------------------------------------------------------------------------------
-- 4 and 5. Payment date and pickup time
-------------------------------------------------------------------------------

create or replace function public.record_order_payment(
  p_order_id uuid,
  p_request_id uuid,
  p_method text,
  p_expected_total numeric,
  p_paid_on date default null
)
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
  shop_today date := (now() at time zone 'Asia/Manila')::date;
  earlier boolean := p_paid_on is not null and p_paid_on <> (now() at time zone 'Asia/Manila')::date;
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
  -- An earlier payment date: owners only, from the order's own day up to today.
  if earlier then
    if public.get_staff_role() is distinct from 'manager' then
      raise exception 'Only an owner can date a payment on an earlier day.' using errcode = '42501';
    end if;
    if p_paid_on > shop_today then
      raise exception 'Choose today or an earlier day for the payment.' using errcode = '22023';
    end if;
    if p_paid_on < (target_order.created_at at time zone 'Asia/Manila')::date then
      raise exception 'The payment date cannot be before the order date.' using errcode = '22023';
    end if;
  end if;

  insert into public.order_payments (shop_id, request_id, order_id, amount, method, recorded_by, recorded_by_email, recorded_at)
  values (target_order.shop_id, p_request_id, p_order_id, target_order.total, p_method, actor_id, auth.jwt()->>'email',
    -- The chosen day at the current Manila time of day.
    -- Never before the order itself was taken.
    case when earlier
      then greatest(target_order.created_at,
        (p_paid_on + (now() at time zone 'Asia/Manila')::time) at time zone 'Asia/Manila')
      else clock_timestamp() end)
  returning id into payment_id;
  update public.orders set payment_status = true, updated_at = clock_timestamp() where id = p_order_id;
  perform laundry_private.audit_order(p_order_id, 'paid',
    case when earlier then 'Paid on ' || to_char(p_paid_on, 'FMMon FMDD, YYYY') end);
  return payment_id;
end;
$$;

create or replace function public.save_order(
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
  p_branch_id uuid default null,
  p_custom_total numeric default null,
  p_discount_reason text default null,
  p_order_date date default null,
  p_paid_on date default null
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
  normalized_reason text := nullif(btrim(p_discount_reason), '');
  item_count integer;
  addon_count integer;
  item_snapshot jsonb;
  addon_snapshot jsonb;
  item_total numeric;
  addon_total numeric;
  regular_total numeric;
  charged_total numeric;
  shop_today date := (now() at time zone 'Asia/Manila')::date;
  has_payment boolean := false;
  backdated boolean := p_order_date is not null and p_order_date <> (now() at time zone 'Asia/Manila')::date;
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
  if p_paid_on is not null and p_payment_method is null then
    raise exception 'A payment date needs a payment.' using errcode = '22023';
  end if;
  if p_custom_total is not null and (normalized_reason is null or char_length(normalized_reason) > 200) then
    raise exception 'Give a reason for the custom price.' using errcode = '22023';
  end if;
  if p_custom_total is null and normalized_reason is not null then
    raise exception 'A discount reason needs a custom price.' using errcode = '22023';
  end if;
  -- An order entered late can carry any earlier day, never a future one. Only an owner can do
  -- this, and only for a new order. Its payment is dated today unless p_paid_on says otherwise.
  if backdated then
    if p_order_id is not null then
      raise exception 'The date of an existing order cannot be changed.' using errcode = '22023';
    end if;
    if p_order_date > shop_today then
      raise exception 'Choose today or an earlier day.' using errcode = '22023';
    end if;
  end if;
  -- Pickup cannot be before the day the order is for (new orders only; an old order keeps its time).
  if p_order_id is null and p_pickup_at is not null
      and (p_pickup_at at time zone 'Asia/Manila')::date < coalesce(p_order_date, shop_today) then
    raise exception 'The pickup time is in the past. Choose a later time.' using errcode = '22023';
  end if;
  if p_custom_total is not null and (p_custom_total < 0 or p_custom_total <> round(p_custom_total, 2)) then
    raise exception 'Enter a custom price of zero or more, in pesos and centavos.' using errcode = '22023';
  end if;

  request_hash := sha256(convert_to(jsonb_build_array(
    p_order_id, normalized_name, normalized_phone, extract(epoch from p_pickup_at), normalized_notes,
    p_items, p_addons, p_payment_method, trim_scale(p_expected_total), extract(epoch from p_expected_updated_at),
    p_branch_id, trim_scale(p_custom_total), normalized_reason, p_order_date, p_paid_on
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

  -- Owners and staff can edit an order until it is released or voided, paid or not.
  if p_order_id is not null then
    select * into target_order from laundry_private.lock_order(p_order_id);
    if p_branch_id is not null and p_branch_id <> target_order.branch_id then
      raise exception 'An order cannot move to another branch.' using errcode = '22023';
    end if;
    if target_order.status not in ('pending', 'done') then
      raise exception 'A released or voided order cannot be edited.' using errcode = '22023';
    end if;
    has_payment := exists (select 1 from public.order_payments pay where pay.order_id = p_order_id);
    if target_order.updated_at is distinct from p_expected_updated_at then
      raise exception 'This order changed. Reopen it before saving.' using errcode = '22023';
    end if;
  end if;

  if backdated and public.get_staff_role() is distinct from 'manager' then
    raise exception 'Only an owner can enter an order for an earlier day.' using errcode = '42501';
  end if;

  -- A shop can limit discounts and free orders to managers. Cashiers can still edit other
  -- details of an order whose custom price a manager already set.
  if p_custom_total is not null and public.get_staff_role() is distinct from 'manager'
      and (select s.discounts_managers_only from public.shops s where s.id = acting_shop)
      and not (p_order_id is not null and p_custom_total = target_order.total
               and normalized_reason is not distinct from target_order.discount_reason) then
    raise exception 'Only a manager can give a discount or a free order.' using errcode = '42501';
  end if;

  if p_order_id is not null then
    null;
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

  -- Preserve prices, names and pricing for existing lines. Use active catalog values for new lines.
  -- Per-kilo lines charge at least the service's minimum; the scale weight is kept when it is less.
  with lines as (
    select
      s.id,
      coalesce(old.service_name, s.name) as name,
      coalesce(old.price, s.price) as price,
      coalesce(old.pricing, s.pricing) as pricing,
      i.quantity as entered,
      case when coalesce(old.pricing, s.pricing) = 'per_kg'
        then greatest(i.quantity, coalesce(s.minimum_kg, 0)) else i.quantity end as charged
    from jsonb_to_recordset(p_items) as i(id bigint, quantity numeric)
    join public.services s on s.id = i.id and s.shop_id = acting_shop
    left join public.order_items old on old.order_id = p_order_id and old.service_id = s.id
    where (old.id is not null or (s.is_active and s.deleted_at is null))
      and i.quantity > 0 and i.quantity <= 1000 and i.quantity = round(i.quantity, 2)
  )
  select count(*),
    jsonb_agg(jsonb_build_object('id', id, 'quantity', charged, 'name', name, 'price', price, 'pricing', pricing,
      'weight', case when pricing = 'per_kg' and entered < charged then entered end)),
    sum(round(price * charged, 2))
  into item_count, item_snapshot, item_total
  from lines
  where pricing = 'per_kg' or entered = trunc(entered);

  select count(*), jsonb_agg(jsonb_build_object('id', a.id, 'quantity', i.quantity,
    'name', coalesce(old.addon_name, a.name), 'price', coalesce(old.unit_price, a.price))),
    coalesce(sum(coalesce(old.unit_price, a.price) * i.quantity), 0)
  into addon_count, addon_snapshot, addon_total
  from jsonb_to_recordset(p_addons) as i(id bigint, quantity integer)
  join public.addons a on a.id = i.id and a.shop_id = acting_shop
  left join public.order_addons old on old.order_id = p_order_id and old.addon_id = a.id
  where (old.id is not null or (a.is_active and a.deleted_at is null)) and i.quantity between 1 and 1000;

  if item_count <> jsonb_array_length(p_items) or addon_count <> jsonb_array_length(p_addons) then
    raise exception 'Check service and add-on availability and quantities.' using errcode = '22023';
  end if;
  regular_total := item_total + addon_total;
  if regular_total <> p_expected_total then
    raise exception 'The price changed. Reopen the order form and confirm the new total.' using errcode = '22023';
  end if;
  if p_custom_total is not null and p_custom_total >= regular_total then
    raise exception 'A custom price must be less than the regular price.' using errcode = '22023';
  end if;
  charged_total := coalesce(p_custom_total, regular_total);
  -- A paid order keeps its total, so its payment and cash shift still match.
  if has_payment and charged_total <> target_order.total then
    raise exception 'This order is paid, so its total must stay the same. To change the price, undo the payment first.'
      using errcode = '22023';
  end if;
  if charged_total = 0 and p_payment_method is not null then
    raise exception 'A free order needs no payment.' using errcode = '22023';
  end if;

  if p_order_id is null then
    update public.shops set next_order_number = next_order_number + 1
    where id = acting_shop
    returning next_order_number - 1 into claim_number;

    insert into public.orders (shop_id, branch_id, order_number, customer_name, customer_phone, pickup_at, notes,
      subtotal, total, discount_reason, payment_status, created_by, created_by_email, created_at, entered_at)
    values (acting_shop, target_branch, 'L-' || claim_number, normalized_name, normalized_phone, p_pickup_at,
      normalized_notes, regular_total, charged_total, normalized_reason, charged_total = 0,
      acting_user, auth.jwt()->>'email',
      -- The chosen day at the current Manila time of day.
      case when backdated
        then (p_order_date + (now() at time zone 'Asia/Manila')::time) at time zone 'Asia/Manila'
        else now() end,
      case when backdated then now() end)
    returning id into order_uuid;
    perform laundry_private.audit_order(order_uuid, 'created', normalized_reason);
  else
    order_uuid := p_order_id;
    update public.orders set customer_name = normalized_name, customer_phone = normalized_phone, pickup_at = p_pickup_at,
      notes = normalized_notes, subtotal = regular_total, total = charged_total, discount_reason = normalized_reason,
      payment_status = charged_total = 0 or has_payment, updated_at = clock_timestamp()
    where id = order_uuid;
    delete from public.order_addons where order_id = order_uuid;
    delete from public.order_items where order_id = order_uuid;
    perform laundry_private.audit_order(order_uuid, 'edited', normalized_reason);
  end if;

  insert into public.order_items (shop_id, order_id, service_id, service_name, price, quantity, pricing, weight_kg)
  select acting_shop, order_uuid, i.id, i.name, i.price, i.quantity, i.pricing, i.weight
  from jsonb_to_recordset(item_snapshot) as i(id bigint, name text, price numeric, quantity numeric, pricing text, weight numeric);
  insert into public.order_addons (shop_id, order_id, addon_id, addon_name, unit_price, quantity)
  select acting_shop, order_uuid, a.id, a.name, a.price, a.quantity
  from jsonb_to_recordset(coalesce(addon_snapshot, '[]')) as a(id bigint, name text, price numeric, quantity integer);

  if p_payment_method is not null then
    perform public.record_order_payment(order_uuid, p_request_id, p_payment_method, charged_total, p_paid_on);
  end if;

  update laundry_private.order_save_requests set order_id = order_uuid where request_id = p_request_id;
  return order_uuid;
end;
$$;

-------------------------------------------------------------------------------
-- 6. App errors: when the app crashes on someone's phone, it says so here
-------------------------------------------------------------------------------

-- Read it in the SQL Editor:
--   select * from laundry_private.client_errors order by created_at desc limit 50;
create table laundry_private.client_errors (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default clock_timestamp(),
  user_id uuid,
  shop_id uuid,
  message text not null,
  stack text,
  path text,
  app_version text,
  user_agent text
);
create index client_errors_created_idx on laundry_private.client_errors (created_at desc);

-- Called by the app after a crash. Signed-in users only, short texts only, and at most
-- 20 reports a user an hour, so it cannot be used to fill the table.
create function public.report_client_error(p_message text, p_stack text, p_path text, p_version text, p_user_agent text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    return;
  end if;
  if (select count(*) from laundry_private.client_errors
      where user_id = auth.uid() and created_at > clock_timestamp() - interval '1 hour') >= 20 then
    return;
  end if;
  insert into laundry_private.client_errors (user_id, shop_id, message, stack, path, app_version, user_agent)
  values (auth.uid(), public.current_shop_id(), left(coalesce(p_message, 'Unknown error'), 500), left(p_stack, 4000),
    left(p_path, 200), left(p_version, 40), left(p_user_agent, 300));
end;
$$;

-------------------------------------------------------------------------------
-- Permissions
-------------------------------------------------------------------------------

revoke execute on function laundry_private.staff_branch(uuid, text, uuid) from public, anon, authenticated;
revoke all on table laundry_private.client_errors from public, anon, authenticated;
revoke execute on function public.report_client_error(text, text, text, text, text) from public, anon;
grant execute on function public.report_client_error(text, text, text, text, text) to authenticated;
revoke execute on function public.staff_list(), public.save_staff(uuid, text, text, boolean, uuid),
  public.delete_order(uuid, text)
  from public, anon;
grant execute on function public.staff_list(), public.save_staff(uuid, text, text, boolean, uuid),
  public.delete_order(uuid, text)
  to authenticated;
revoke execute on function public.staff_admin_add(uuid, uuid, text, text, uuid),
  public.app_admin_add_staff(uuid, uuid, uuid, text, text, uuid)
  from public, anon, authenticated;
grant execute on function public.staff_admin_add(uuid, uuid, text, text, uuid),
  public.app_admin_add_staff(uuid, uuid, uuid, text, text, uuid)
  to service_role;

commit;

notify pgrst, 'reload schema';
