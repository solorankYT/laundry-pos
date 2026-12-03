-- Owners edit their own prices: services, add-ons and discount settings, from the app.
--
-- 1. Services and add-ons get a display order and a soft delete. Deleted items leave the price
--    list and new orders but stay on past orders and in reports, and can be restored by an admin.
-- 2. Shops get discount settings: the quick percentage options, the reasons cashiers pick from,
--    and whether only managers may give discounts and free orders (enforced in save_order).
-- 3. Managers change these through the functions below. Cashiers and other shops cannot.
--
-- Runs on top of 20261206000000_flexible_pricing.sql.

begin;

-------------------------------------------------------------------------------
-- 1. Columns
-------------------------------------------------------------------------------

alter table public.services
  add column sort_order integer not null default 0,
  add column deleted_at timestamptz;
alter table public.addons
  add column sort_order integer not null default 0,
  add column deleted_at timestamptz;

-- Keep today's alphabetical order as the starting order.
update public.services v set sort_order = ranked.position
from (select id, row_number() over (partition by shop_id order by name) as position from public.services) ranked
where ranked.id = v.id;
update public.addons a set sort_order = ranked.position
from (select id, row_number() over (partition by shop_id order by name) as position from public.addons) ranked
where ranked.id = a.id;

-- A deleted name can be used again for a new item.
alter table public.services drop constraint services_shop_name_key;
alter table public.addons drop constraint addons_shop_name_key;
create unique index services_shop_name_live on public.services (shop_id, lower(btrim(name))) where deleted_at is null;
create unique index addons_shop_name_live on public.addons (shop_id, lower(btrim(name))) where deleted_at is null;

alter table public.shops
  add column discount_percents integer[] not null default '{10,20}'
    check (cardinality(discount_percents) <= 4 and 0 < all (discount_percents) and 100 > all (discount_percents)),
  add column discount_reasons text[] not null default '{"Suki / regular","Family or friend","Promo","Complaint"}'
    check (cardinality(discount_reasons) <= 10),
  add column discounts_managers_only boolean not null default false;

-------------------------------------------------------------------------------
-- 2. Manager-only editing
-------------------------------------------------------------------------------

-- The signed-in manager's shop, or an error for anyone else.
create function laundry_private.require_manager_shop()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if public.get_staff_role() is distinct from 'manager' then
    raise exception 'Only a manager can change prices.' using errcode = '42501';
  end if;
  return laundry_private.require_shop();
end;
$$;

-- Adds a service (p_id null) or changes one. Returns its id.
create function public.save_service(
  p_id bigint,
  p_name text,
  p_price numeric,
  p_pricing text,
  p_minimum_kg numeric,
  p_active boolean
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  shop uuid := laundry_private.require_manager_shop();
  clean_name text := btrim(p_name);
  saved_id bigint;
begin
  if clean_name is null or char_length(clean_name) not between 1 and 120 then
    raise exception 'Enter a name of up to 120 characters.' using errcode = '22023';
  end if;
  if p_price is null or p_price <= 0 or p_price > 1000000 or p_price <> round(p_price, 2) then
    raise exception 'Enter a price above zero, in pesos and centavos.' using errcode = '22023';
  end if;
  if p_pricing is null or p_pricing not in ('fixed', 'per_kg') then
    raise exception 'Choose per load or per kg.' using errcode = '22023';
  end if;
  if p_minimum_kg is not null and (p_pricing <> 'per_kg' or p_minimum_kg <= 0 or p_minimum_kg > 1000
      or p_minimum_kg <> round(p_minimum_kg, 2)) then
    raise exception 'A minimum weight only applies to per kg services, and must be above zero.' using errcode = '22023';
  end if;

  begin
    if p_id is null then
      insert into public.services (shop_id, name, price, pricing, minimum_kg, is_active, sort_order)
      values (shop, clean_name, p_price, p_pricing, p_minimum_kg, coalesce(p_active, true),
        coalesce((select max(sort_order) from public.services where shop_id = shop and deleted_at is null), 0) + 1)
      returning id into saved_id;
    else
      update public.services
      set name = clean_name, price = p_price, pricing = p_pricing, minimum_kg = p_minimum_kg,
          is_active = coalesce(p_active, is_active)
      where id = p_id and shop_id = shop and deleted_at is null
      returning id into saved_id;
      if saved_id is null then
        raise exception 'Service not found.' using errcode = 'P0002';
      end if;
    end if;
  exception when unique_violation then
    raise exception 'There is already a service called %.', clean_name using errcode = '22023';
  end;
  return saved_id;
end;
$$;

-- Adds an add-on (p_id null) or changes one. Returns its id.
create function public.save_addon(p_id bigint, p_name text, p_price numeric, p_active boolean)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  shop uuid := laundry_private.require_manager_shop();
  clean_name text := btrim(p_name);
  saved_id bigint;
begin
  if clean_name is null or char_length(clean_name) not between 1 and 120 then
    raise exception 'Enter a name of up to 120 characters.' using errcode = '22023';
  end if;
  if p_price is null or p_price < 0 or p_price > 1000000 or p_price <> round(p_price, 2) then
    raise exception 'Enter a price of zero or more, in pesos and centavos.' using errcode = '22023';
  end if;

  begin
    if p_id is null then
      insert into public.addons (shop_id, name, price, is_active, sort_order)
      values (shop, clean_name, p_price, coalesce(p_active, true),
        coalesce((select max(sort_order) from public.addons where shop_id = shop and deleted_at is null), 0) + 1)
      returning id into saved_id;
    else
      update public.addons
      set name = clean_name, price = p_price, is_active = coalesce(p_active, is_active)
      where id = p_id and shop_id = shop and deleted_at is null
      returning id into saved_id;
      if saved_id is null then
        raise exception 'Add-on not found.' using errcode = 'P0002';
      end if;
    end if;
  exception when unique_violation then
    raise exception 'There is already an add-on called %.', clean_name using errcode = '22023';
  end;
  return saved_id;
end;
$$;

-- Moves a service or add-on one place up (-1) or down (1) in the new order form.
create function public.move_catalog_item(p_kind text, p_id bigint, p_direction integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  shop uuid := laundry_private.require_manager_shop();
  ordered bigint[];
  position integer;
  other_position integer;
begin
  if p_kind not in ('service', 'addon') or p_direction not in (-1, 1) then
    raise exception 'Choose a service or add-on and a direction.' using errcode = '22023';
  end if;
  -- Renumber the shop's live items 1..n in their current order, then swap two neighbours.
  if p_kind = 'service' then
    select array_agg(id order by sort_order, name, id) into ordered
    from public.services where shop_id = shop and deleted_at is null;
  else
    select array_agg(id order by sort_order, name, id) into ordered
    from public.addons where shop_id = shop and deleted_at is null;
  end if;
  position := array_position(ordered, p_id);
  if position is null then
    raise exception 'Item not found.' using errcode = 'P0002';
  end if;
  other_position := position + p_direction;
  if other_position < 1 or other_position > cardinality(ordered) then
    return;
  end if;
  ordered[position] := ordered[other_position];
  ordered[other_position] := p_id;

  if p_kind = 'service' then
    update public.services v set sort_order = numbered.position
    from unnest(ordered) with ordinality as numbered(id, position)
    where v.id = numbered.id;
  else
    update public.addons a set sort_order = numbered.position
    from unnest(ordered) with ordinality as numbered(id, position)
    where a.id = numbered.id;
  end if;
end;
$$;

-- Deletes a service or add-on: it leaves the price list and new orders but stays on past
-- orders. Needs the item's exact name typed again, so it cannot happen by a stray tap.
create function public.delete_catalog_item(p_kind text, p_id bigint, p_confirm_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  shop uuid := laundry_private.require_manager_shop();
  item_name text;
begin
  if p_kind = 'service' then
    select name into item_name from public.services where id = p_id and shop_id = shop and deleted_at is null;
  elsif p_kind = 'addon' then
    select name into item_name from public.addons where id = p_id and shop_id = shop and deleted_at is null;
  else
    raise exception 'Choose a service or add-on.' using errcode = '22023';
  end if;
  if item_name is null then
    raise exception 'Item not found.' using errcode = 'P0002';
  end if;
  if btrim(coalesce(p_confirm_name, '')) <> btrim(item_name) then
    raise exception 'Type the name exactly as shown to delete it.' using errcode = '22023';
  end if;

  if p_kind = 'service' then
    update public.services set deleted_at = clock_timestamp(), is_active = false where id = p_id;
  else
    update public.addons set deleted_at = clock_timestamp(), is_active = false where id = p_id;
  end if;
end;
$$;

-- Discount settings for the signed-in manager's shop.
create function public.save_discount_settings(p_percents integer[], p_reasons text[], p_managers_only boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  shop uuid := laundry_private.require_manager_shop();
  clean_reasons text[];
  clean_percents integer[];
begin
  select coalesce(array_agg(distinct percent order by percent), '{}') into clean_percents
  from unnest(coalesce(p_percents, '{}')) as percent;
  if cardinality(clean_percents) > 4 or exists (select 1 from unnest(clean_percents) p where p not between 1 and 99) then
    raise exception 'Use up to 4 quick discounts between 1%% and 99%%.' using errcode = '22023';
  end if;

  select coalesce(array_agg(reason order by first_seen), '{}') into clean_reasons
  from (
    select btrim(r) as reason, min(n) as first_seen
    from unnest(coalesce(p_reasons, '{}')) with ordinality as given(r, n)
    where btrim(r) <> ''
    group by btrim(r)
  ) reasons;
  if cardinality(clean_reasons) > 10 or exists (select 1 from unnest(clean_reasons) r where char_length(r) > 60) then
    raise exception 'Use up to 10 reasons of up to 60 characters each.' using errcode = '22023';
  end if;
  if p_managers_only is null then
    raise exception 'Choose who can give discounts.' using errcode = '22023';
  end if;

  update public.shops
  set discount_percents = clean_percents,
      discount_reasons = clean_reasons,
      discounts_managers_only = p_managers_only
  where id = shop;
end;
$$;

-------------------------------------------------------------------------------
-- 3. Saving orders: no deleted items on new lines; managers-only discounts
-------------------------------------------------------------------------------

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
  p_discount_reason text default null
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
  if p_custom_total is not null and (normalized_reason is null or char_length(normalized_reason) > 200) then
    raise exception 'Give a reason for the custom price.' using errcode = '22023';
  end if;
  if p_custom_total is null and normalized_reason is not null then
    raise exception 'A discount reason needs a custom price.' using errcode = '22023';
  end if;
  if p_custom_total is not null and (p_custom_total < 0 or p_custom_total <> round(p_custom_total, 2)) then
    raise exception 'Enter a custom price of zero or more, in pesos and centavos.' using errcode = '22023';
  end if;

  request_hash := sha256(convert_to(jsonb_build_array(
    p_order_id, normalized_name, normalized_phone, extract(epoch from p_pickup_at), normalized_notes,
    p_items, p_addons, p_payment_method, trim_scale(p_expected_total), extract(epoch from p_expected_updated_at),
    p_branch_id, trim_scale(p_custom_total), normalized_reason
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
    -- A free order counts as paid without a payment record, and can still be edited.
    if target_order.status not in ('pending', 'done')
        or exists (select 1 from public.order_payments pay where pay.order_id = p_order_id) then
      raise exception 'Only unpaid, unreleased orders can be edited.' using errcode = '22023';
    end if;
    if target_order.updated_at is distinct from p_expected_updated_at then
      raise exception 'This order changed. Reopen it before saving.' using errcode = '22023';
    end if;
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
  if charged_total = 0 and p_payment_method is not null then
    raise exception 'A free order needs no payment.' using errcode = '22023';
  end if;

  if p_order_id is null then
    update public.shops set next_order_number = next_order_number + 1
    where id = acting_shop
    returning next_order_number - 1 into claim_number;

    insert into public.orders (shop_id, branch_id, order_number, customer_name, customer_phone, pickup_at, notes,
      subtotal, total, discount_reason, payment_status, created_by, created_by_email)
    values (acting_shop, target_branch, 'L-' || claim_number, normalized_name, normalized_phone, p_pickup_at,
      normalized_notes, regular_total, charged_total, normalized_reason, charged_total = 0,
      acting_user, auth.jwt()->>'email')
    returning id into order_uuid;
    perform laundry_private.audit_order(order_uuid, 'created', normalized_reason);
  else
    order_uuid := p_order_id;
    update public.orders set customer_name = normalized_name, customer_phone = normalized_phone, pickup_at = p_pickup_at,
      notes = normalized_notes, subtotal = regular_total, total = charged_total, discount_reason = normalized_reason,
      payment_status = charged_total = 0, updated_at = clock_timestamp()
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
    perform public.record_order_payment(order_uuid, p_request_id, p_payment_method, charged_total);
  end if;

  update laundry_private.order_save_requests set order_id = order_uuid where request_id = p_request_id;
  return order_uuid;
end;
$$;

-------------------------------------------------------------------------------
-- 4. Permissions
-------------------------------------------------------------------------------

revoke execute on function laundry_private.require_manager_shop() from public, anon, authenticated;
revoke execute on function
  public.save_service(bigint, text, numeric, text, numeric, boolean),
  public.save_addon(bigint, text, numeric, boolean),
  public.move_catalog_item(text, bigint, integer),
  public.delete_catalog_item(text, bigint, text),
  public.save_discount_settings(integer[], text[], boolean)
  from public, anon, authenticated;
grant execute on function
  public.save_service(bigint, text, numeric, text, numeric, boolean),
  public.save_addon(bigint, text, numeric, boolean),
  public.move_catalog_item(text, bigint, integer),
  public.delete_catalog_item(text, bigint, text),
  public.save_discount_settings(integer[], text[], boolean)
  to authenticated;

commit;

notify pgrst, 'reload schema';
