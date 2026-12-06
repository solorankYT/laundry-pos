-- Customers: regulars are saved once, so the counter picks them instead of typing their name
-- and phone on every order, and owners can see each customer's order history.
--
-- Every order is linked to a customer automatically when it is saved, so save_order is
-- unchanged: an order's phone number finds the customer with that number (0917…, +63917… and
-- 63917… are the same number); an order without a phone finds the customer with that name and
-- no phone. If there is none yet, the customer is created. Existing orders are linked the same
-- way below.
--
-- Orders keep the name and phone typed on them, so editing a customer never rewrites old orders.
-- Each customer carries running totals (orders, amount, last visit) kept up to date by a trigger,
-- so the customer list can be sorted and paged quickly even for shops with many orders.

begin;

-- Digits only, with the Philippine country code turned into the local 0 prefix.
create function laundry_private.phone_key(p_phone text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when digits = '' then null
    when digits ~ '^63[0-9]{10}$' then '0' || substr(digits, 3)
    when digits ~ '^9[0-9]{9}$' then '0' || digits
    else digits
  end
  from (select regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g') as digits) d
$$;

create function laundry_private.name_key(p_name text)
returns text
language sql
immutable
set search_path = ''
as $$
  select lower(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'))
$$;

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops (id),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  phone text check (char_length(phone) <= 40),
  notes text check (char_length(notes) <= 500),
  phone_key text generated always as (laundry_private.phone_key(phone)) stored,
  name_key text generated always as (laundry_private.name_key(name)) stored,
  search_text text generated always as (
    name || ' ' || coalesce(phone, '') || ' ' || coalesce(laundry_private.phone_key(phone), '')
  ) stored,
  order_count integer not null default 0,
  total_spent numeric(14, 2) not null default 0,
  first_order_at timestamptz,
  last_order_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  created_by uuid,
  updated_at timestamptz,
  constraint customers_shop_id_id_key unique (shop_id, id)
);

-- One customer per phone number per shop; without a phone, one per name.
create unique index customers_shop_phone_key on public.customers (shop_id, phone_key) where phone_key is not null;
create unique index customers_shop_name_key on public.customers (shop_id, name_key) where phone_key is null;
-- The list's three sort orders, each paged with a stable tiebreak on id.
create index customers_shop_name_idx on public.customers (shop_id, name_key, id);
create index customers_shop_recent_idx on public.customers (shop_id, last_order_at desc nulls last, id);
create index customers_shop_orders_idx on public.customers (shop_id, order_count desc, id);
-- Search matches any part of a name or number. A trigram index keeps that fast when a shop
-- has tens of thousands of customers.
create schema if not exists extensions;
create extension if not exists pg_trgm with schema extensions;
create index customers_search_idx on public.customers using gin (search_text extensions.gin_trgm_ops);

alter table public.orders add column customer_id uuid;
alter table public.orders add constraint orders_customer_fk foreign key (shop_id, customer_id)
  references public.customers (shop_id, id);
create index orders_shop_customer_recent_idx on public.orders (shop_id, customer_id, created_at desc, id desc);

-- Every staff member of the shop can find customers at the counter. Writes go through
-- save_customer and delete_customer.
alter table public.customers enable row level security;
create policy customers_read on public.customers for select to authenticated
  using (shop_id = (select public.current_shop_id()));
revoke all on public.customers from anon, authenticated;
grant select on public.customers to authenticated;

-------------------------------------------------------------------------------
-- Linking orders to customers
-------------------------------------------------------------------------------

-- The customer for a name and phone in a shop, created if it does not exist yet.
create function laundry_private.customer_for(p_shop uuid, p_name text, p_phone text, p_user uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  key text := laundry_private.phone_key(p_phone);
  found_id uuid;
begin
  if key is not null then
    select c.id into found_id from public.customers c where c.shop_id = p_shop and c.phone_key = key;
    if found_id is null then
      insert into public.customers (shop_id, name, phone, created_by)
      values (p_shop, btrim(p_name), btrim(p_phone), p_user)
      on conflict (shop_id, phone_key) where phone_key is not null do nothing
      returning id into found_id;
      if found_id is null then
        select c.id into found_id from public.customers c where c.shop_id = p_shop and c.phone_key = key;
      end if;
    end if;
  else
    select c.id into found_id from public.customers c
    where c.shop_id = p_shop and c.phone_key is null and c.name_key = laundry_private.name_key(p_name);
    if found_id is null then
      insert into public.customers (shop_id, name, created_by)
      values (p_shop, btrim(p_name), p_user)
      on conflict (shop_id, name_key) where phone_key is null do nothing
      returning id into found_id;
      if found_id is null then
        select c.id into found_id from public.customers c
        where c.shop_id = p_shop and c.phone_key is null and c.name_key = laundry_private.name_key(p_name);
      end if;
    end if;
  end if;
  return found_id;
end;
$$;

create function laundry_private.link_order_customer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' or new.customer_name is distinct from old.customer_name
      or new.customer_phone is distinct from old.customer_phone then
    new.customer_id := laundry_private.customer_for(new.shop_id, new.customer_name, new.customer_phone, auth.uid());
  end if;
  return new;
end;
$$;

create trigger orders_link_customer
  before insert or update of customer_name, customer_phone on public.orders
  for each row execute function laundry_private.link_order_customer();

-- Recounts one customer's totals from their orders (voided orders do not count).
create function laundry_private.refresh_customer_stats(p_customer uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.customers c
  set order_count = s.order_count, total_spent = s.total_spent,
      first_order_at = s.first_order_at, last_order_at = s.last_order_at
  from (
    select count(*) filter (where o.status <> 'cancelled') as order_count,
           coalesce(sum(o.total) filter (where o.status <> 'cancelled'), 0) as total_spent,
           min(o.created_at) filter (where o.status <> 'cancelled') as first_order_at,
           max(o.created_at) filter (where o.status <> 'cancelled') as last_order_at
    from public.orders o
    join public.customers me on me.id = p_customer
    where o.shop_id = me.shop_id and o.customer_id = p_customer
  ) s
  where c.id = p_customer
$$;

create function laundry_private.on_order_customer_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') and old.customer_id is not null then
    perform laundry_private.refresh_customer_stats(old.customer_id);
  end if;
  if tg_op in ('INSERT', 'UPDATE') and new.customer_id is not null
      and (tg_op = 'INSERT' or new.customer_id is distinct from old.customer_id
           or new.status is distinct from old.status or new.total is distinct from old.total) then
    perform laundry_private.refresh_customer_stats(new.customer_id);
  end if;
  return null;
end;
$$;

create trigger orders_customer_stats
  after insert or update of customer_id, customer_name, customer_phone, status, total or delete on public.orders
  for each row execute function laundry_private.on_order_customer_change();

-------------------------------------------------------------------------------
-- Link the orders taken so far
-------------------------------------------------------------------------------

-- Newest name wins for each phone number (or each name without a phone).
insert into public.customers (shop_id, name, phone, created_at)
select distinct on (o.shop_id, laundry_private.phone_key(o.customer_phone))
  o.shop_id, btrim(o.customer_name), btrim(o.customer_phone), min(o.created_at) over w
from public.orders o
where laundry_private.phone_key(o.customer_phone) is not null
window w as (partition by o.shop_id, laundry_private.phone_key(o.customer_phone))
order by o.shop_id, laundry_private.phone_key(o.customer_phone), o.created_at desc;

insert into public.customers (shop_id, name, created_at)
select distinct on (o.shop_id, laundry_private.name_key(o.customer_name))
  o.shop_id, btrim(o.customer_name), min(o.created_at) over w
from public.orders o
where laundry_private.phone_key(o.customer_phone) is null
window w as (partition by o.shop_id, laundry_private.name_key(o.customer_name))
order by o.shop_id, laundry_private.name_key(o.customer_name), o.created_at desc;

-- Setting customer_id directly does not run the linking trigger; totals are counted once below.
alter table public.orders disable trigger orders_customer_stats;
update public.orders o set customer_id = c.id
from public.customers c
where c.shop_id = o.shop_id
  and ((laundry_private.phone_key(o.customer_phone) is not null and c.phone_key = laundry_private.phone_key(o.customer_phone))
    or (laundry_private.phone_key(o.customer_phone) is null and c.phone_key is null
        and c.name_key = laundry_private.name_key(o.customer_name)));
alter table public.orders enable trigger orders_customer_stats;

update public.customers c
set order_count = s.order_count, total_spent = s.total_spent,
    first_order_at = s.first_order_at, last_order_at = s.last_order_at
from (
  select o.customer_id,
         count(*) filter (where o.status <> 'cancelled') as order_count,
         coalesce(sum(o.total) filter (where o.status <> 'cancelled'), 0) as total_spent,
         min(o.created_at) filter (where o.status <> 'cancelled') as first_order_at,
         max(o.created_at) filter (where o.status <> 'cancelled') as last_order_at
  from public.orders o
  where o.customer_id is not null
  group by o.customer_id
) s
where c.id = s.customer_id;

-------------------------------------------------------------------------------
-- Adding, changing and removing customers
-------------------------------------------------------------------------------

-- Adds a customer (p_id null) or changes one. Any staff member can, so the counter can save a
-- new regular. Returns the customer's id.
create function public.save_customer(p_id uuid, p_name text, p_phone text default null, p_notes text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  shop uuid := public.current_shop_id();
  clean_name text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  clean_phone text := nullif(btrim(coalesce(p_phone, '')), '');
  clean_notes text := nullif(btrim(coalesce(p_notes, '')), '');
  key text := laundry_private.phone_key(p_phone);
  other record;
  saved uuid;
begin
  if shop is null or public.get_staff_role() is null then
    raise exception 'Only shop staff can save customers.' using errcode = '42501';
  end if;
  if char_length(clean_name) not between 1 and 120 then
    raise exception 'Enter the customer''s name.' using errcode = '22023';
  end if;
  if clean_phone is not null and (char_length(clean_phone) > 40 or key is null or char_length(key) < 7) then
    raise exception 'Check the phone number.' using errcode = '22023';
  end if;
  if char_length(clean_notes) > 500 then
    raise exception 'Keep the note under 500 characters.' using errcode = '22023';
  end if;

  select c.id, c.name into other from public.customers c
  where c.shop_id = shop and c.id is distinct from p_id
    and ((key is not null and c.phone_key = key)
      or (key is null and c.phone_key is null and c.name_key = laundry_private.name_key(clean_name)));
  if found then
    raise exception '% already has this %. Open their page instead.', other.name,
      case when key is null then 'name and no phone number' else 'phone number' end
      using errcode = '22023';
  end if;

  if p_id is null then
    insert into public.customers (shop_id, name, phone, notes, created_by)
    values (shop, clean_name, clean_phone, clean_notes, auth.uid())
    returning id into saved;
  else
    update public.customers c
    set name = clean_name, phone = clean_phone, notes = clean_notes, updated_at = clock_timestamp()
    where c.id = p_id and c.shop_id = shop
    returning c.id into saved;
    if saved is null then
      raise exception 'Customer not found.' using errcode = 'P0002';
    end if;
  end if;
  return saved;
end;
$$;

-- Removes a customer who has no orders (for example one added by mistake). Owners only.
create function public.delete_customer(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  shop uuid := laundry_private.require_owner(auth.uid());
begin
  if exists (select 1 from public.orders o where o.shop_id = shop and o.customer_id = p_id) then
    raise exception 'This customer has orders, so they stay on the list.' using errcode = '22023';
  end if;
  delete from public.customers c where c.id = p_id and c.shop_id = shop;
  if not found then
    raise exception 'Customer not found.' using errcode = 'P0002';
  end if;
end;
$$;

revoke execute on function laundry_private.phone_key(text), laundry_private.name_key(text),
  laundry_private.customer_for(uuid, text, text, uuid), laundry_private.link_order_customer(),
  laundry_private.refresh_customer_stats(uuid), laundry_private.on_order_customer_change()
  from public, anon, authenticated;
revoke execute on function public.save_customer(uuid, text, text, text), public.delete_customer(uuid) from public, anon;
grant execute on function public.save_customer(uuid, text, text, text), public.delete_customer(uuid) to authenticated;

commit;
