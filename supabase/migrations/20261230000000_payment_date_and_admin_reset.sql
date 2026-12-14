-- Payment date, and a reset for the app admin.
--
--   * Payment date: an owner can say a payment was made on an earlier day, for example when
--     entering a missed order whose customer paid that day. It is optional: without it the
--     payment is dated now, as before (so a late order paid today counts as today's sale).
--     The date can be any day from the order's own day up to today. Only the sales date
--     changes: the payment still goes into the cash shift that is open now, so closed shifts
--     and their counts never change.
--   * Reset: the app admin can clear chosen parts of a shop's data (orders and payments,
--     customers, cash drawer, expenses) and restart claim numbers at L-1, by typing the shop's
--     name. Prices, branches, staff, settings and billing stay.

begin;

-------------------------------------------------------------------------------
-- 1. record_order_payment takes an optional payment date
-------------------------------------------------------------------------------

drop function public.record_order_payment(uuid, uuid, text, numeric);

create function public.record_order_payment(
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
    case when earlier
      then (p_paid_on + (now() at time zone 'Asia/Manila')::time) at time zone 'Asia/Manila'
      else clock_timestamp() end)
  returning id into payment_id;
  update public.orders set payment_status = true, updated_at = clock_timestamp() where id = p_order_id;
  perform laundry_private.audit_order(p_order_id, 'paid',
    case when earlier then 'Paid on ' || to_char(p_paid_on, 'FMMon FMDD, YYYY') end);
  return payment_id;
end;
$$;

revoke execute on function public.record_order_payment(uuid, uuid, text, numeric, date) from public, anon, authenticated;
grant execute on function public.record_order_payment(uuid, uuid, text, numeric, date) to authenticated;

-------------------------------------------------------------------------------
-- 2. save_order passes the payment date on, for a payment taken with a new order
-------------------------------------------------------------------------------

drop function public.save_order(uuid, uuid, text, text, timestamptz, text, jsonb, jsonb, text, numeric, timestamptz, uuid, numeric, text, date);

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

revoke execute on function public.save_order(uuid, uuid, text, text, timestamptz, text, jsonb, jsonb, text, numeric, timestamptz, uuid, numeric, text, date, date) from public, anon, authenticated;
grant execute on function public.save_order(uuid, uuid, text, text, timestamptz, text, jsonb, jsonb, text, numeric, timestamptz, uuid, numeric, text, date, date) to authenticated;

-------------------------------------------------------------------------------
-- 3. Reset a shop's data (app admin)
-------------------------------------------------------------------------------

-- p_parts: any of 'orders' (orders, their payments, history and texts), 'customers',
-- 'cash' (cash drawer shifts and cash taken out), 'expenses', 'numbers' (claim numbers start
-- again at L-1). Returns how many of each were removed.
create function public.admin_reset_tenant(p_shop_id uuid, p_parts text[], p_confirm_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  shop_name text;
  parts text[] := coalesce(p_parts, '{}');
  removed jsonb := '{}';
  n integer;
begin
  perform laundry_private.require_app_admin(auth.uid());
  select name into shop_name from public.shops where id = p_shop_id for update;
  if not found then
    raise exception 'This shop does not exist.' using errcode = 'P0002';
  end if;
  if btrim(coalesce(p_confirm_name, '')) <> btrim(shop_name) then
    raise exception 'Type the shop name exactly as shown to reset it.' using errcode = '22023';
  end if;
  if cardinality(parts) = 0 or not parts <@ array['orders', 'customers', 'cash', 'expenses', 'numbers'] then
    raise exception 'Choose what to reset.' using errcode = '22023';
  end if;
  -- Claim numbers can only start again when no order would clash with them.
  if 'numbers' = any(parts) and not 'orders' = any(parts)
      and exists (select 1 from public.orders where shop_id = p_shop_id) then
    raise exception 'Claim numbers can only start again at L-1 when the orders are reset too.' using errcode = '22023';
  end if;

  if 'orders' = any(parts) then
    delete from laundry_private.order_save_requests r
    where r.order_id in (select id from public.orders where shop_id = p_shop_id);
    delete from public.sms_messages where shop_id = p_shop_id;
    delete from public.order_audit where shop_id = p_shop_id;
    delete from public.order_payments where shop_id = p_shop_id;
    delete from public.order_addons where shop_id = p_shop_id;
    delete from public.order_items where shop_id = p_shop_id;
    delete from public.orders where shop_id = p_shop_id;
    get diagnostics n = row_count;
    removed := removed || jsonb_build_object('orders', n);
  end if;

  if 'customers' = any(parts) then
    -- Orders that stay keep the name and phone they were taken with.
    update public.orders set customer_id = null where shop_id = p_shop_id and customer_id is not null;
    delete from public.customers where shop_id = p_shop_id;
    get diagnostics n = row_count;
    removed := removed || jsonb_build_object('customers', n);
  end if;

  if 'cash' = any(parts) then
    -- Payments that stay are no longer part of any shift.
    update public.order_payments set shift_id = null where shop_id = p_shop_id and shift_id is not null;
    delete from public.cash_outs where shop_id = p_shop_id;
    delete from public.cash_shifts where shop_id = p_shop_id;
    get diagnostics n = row_count;
    removed := removed || jsonb_build_object('cash_shifts', n);
  end if;

  if 'expenses' = any(parts) then
    delete from public.expenses where shop_id = p_shop_id;
    get diagnostics n = row_count;
    removed := removed || jsonb_build_object('expenses', n);
  end if;

  if 'numbers' = any(parts) then
    update public.shops set next_order_number = 1 where id = p_shop_id;
  end if;

  return removed;
end;
$$;

revoke execute on function public.admin_reset_tenant(uuid, text[], text) from public, anon, authenticated;
grant execute on function public.admin_reset_tenant(uuid, text[], text) to authenticated;

commit;

notify pgrst, 'reload schema';
