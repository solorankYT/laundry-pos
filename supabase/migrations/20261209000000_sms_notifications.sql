-- Text messages (SMS): tell customers when their laundry is ready.
--
-- 1. When an order becomes Ready, a text is queued in sms_messages (at most one per order),
--    if the shop has texts turned on and the order has a Philippine mobile number.
-- 2. The send-sms Edge Function sends queued texts through the SMS provider. The provider's
--    API key lives only in the function's secrets, never in the app or this database.
-- 3. Each shop has a monthly limit (set by the app administrator), so a mistake or a busy
--    month cannot run up a surprise bill. Texts over the limit are logged as skipped.
-- 4. Owners turn texts on or off and edit the message on the Settings page.
--
-- Runs on top of 20261208000000_reorder_catalog.sql.

begin;

-------------------------------------------------------------------------------
-- 1. Settings and log
-------------------------------------------------------------------------------

alter table public.shops
  add column sms_enabled boolean not null default false,
  add column sms_ready_template text not null
    default '{shop}: Hi {customer}, your laundry ({claim}) is ready for pickup. Total {total}. Thank you!'
    check (char_length(sms_ready_template) between 1 and 320),
  -- Set by the app administrator (see docs/admin-queries.md), not by shop owners.
  add column sms_monthly_limit integer not null default 500 check (sms_monthly_limit between 0 and 100000),
  add column sms_sender_name text check (char_length(sms_sender_name) between 1 and 11);

create table public.sms_messages (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops (id),
  order_id uuid not null,
  kind text not null check (kind in ('ready')),
  phone text,
  body text not null,
  segments integer not null check (segments between 1 and 10),
  status text not null check (status in ('queued', 'sending', 'sent', 'failed', 'skipped')),
  error text,
  provider_message_id text,
  attempts integer not null default 0,
  created_at timestamptz not null default clock_timestamp(),
  sent_at timestamptz,
  updated_at timestamptz not null default clock_timestamp(),
  constraint sms_messages_order_fk foreign key (shop_id, order_id) references public.orders (shop_id, id),
  constraint sms_messages_one_per_kind unique (order_id, kind)
);

create index sms_messages_queue_idx on public.sms_messages (shop_id, created_at) where status = 'queued';
create index sms_messages_shop_month_idx on public.sms_messages (shop_id, created_at);

alter table public.sms_messages enable row level security;
revoke all on table public.sms_messages from public, anon, authenticated;
grant select on table public.sms_messages to authenticated;

-- Staff see the texts of orders they can see (same rule as order details).
create policy sms_messages_read on public.sms_messages for select to authenticated
  using (shop_id = (select public.current_shop_id())
    and ((select public.current_branch_id()) is null or exists (
      select 1 from public.orders o
      where o.id = sms_messages.order_id and o.branch_id = (select public.current_branch_id()))));

-------------------------------------------------------------------------------
-- 2. Helpers
-------------------------------------------------------------------------------

-- A Philippine mobile number as 639XXXXXXXXX, or null when it is not one.
-- Accepts 0917 555 0101, 09175550101, +63 917 555 0101, 639175550101 and 9175550101.
create function laundry_private.ph_mobile(p_phone text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when digits ~ '^09[0-9]{9}$' then '63' || substr(digits, 2)
    when digits ~ '^639[0-9]{9}$' then digits
    when digits ~ '^9[0-9]{9}$' then '63' || digits
  end
  from (select regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g') as digits) cleaned
$$;

-- How many texts a message costs: 160 characters per text, or 153 per part when longer.
-- Characters outside the standard SMS alphabet (emoji, ₱, curly quotes) switch the whole
-- message to 70 characters per text (67 per part), which is why bodies avoid them.
create function laundry_private.sms_segments(p_body text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case
    when p_body ~ '^[A-Za-z0-9 \n\r@£$¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ!"#¤%&''()*+,./:;<=>?¡ÄÖÑÜ§¿äöñüà-]*$' then
      case when char_length(p_body) <= 160 then 1 else ceil(char_length(p_body) / 153.0)::integer end
    else
      case when char_length(p_body) <= 70 then 1 else ceil(char_length(p_body) / 67.0)::integer end
  end
$$;

-- Fills in a message template for an order. The peso sign becomes "P" so the text stays in
-- the standard SMS alphabet and costs one text instead of two.
create function laundry_private.render_sms(p_template text, p_order_id uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select replace(replace(replace(replace(replace(replace(p_template,
      '{shop}', s.name),
      '{customer}', o.customer_name),
      '{claim}', o.order_number),
      '{total}', 'P' || to_char(o.total, 'FM999,999,990.00')),
      '{branch}', b.name),
      '₱', 'P')
  from public.orders o
  join public.shops s on s.id = o.shop_id
  join public.branches b on b.id = o.branch_id
  where o.id = p_order_id
$$;

-- Texts this shop has used this month (Philippine time): sent, plus waiting to be sent.
create function laundry_private.sms_used_this_month(p_shop_id uuid)
returns integer
language sql
stable
set search_path = ''
as $$
  select coalesce(sum(m.segments), 0)::integer
  from public.sms_messages m
  where m.shop_id = p_shop_id
    and m.status in ('queued', 'sending', 'sent')
    and m.created_at >= date_trunc('month', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila'
$$;

-- Queues (or re-queues) the "ready for pickup" text for an order, or logs why it was skipped.
create function laundry_private.queue_ready_sms(p_order_id uuid)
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
  if not shop.sms_enabled then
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

-------------------------------------------------------------------------------
-- 3. Queue the text when an order becomes Ready
-------------------------------------------------------------------------------

create function laundry_private.on_order_ready()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'done' and old.status is distinct from 'done'
      and not exists (select 1 from public.sms_messages m where m.order_id = new.id and m.kind = 'ready') then
    perform laundry_private.queue_ready_sms(new.id);
  end if;
  return new;
end;
$$;

create trigger orders_queue_ready_sms
  after update of status on public.orders
  for each row execute function laundry_private.on_order_ready();

-------------------------------------------------------------------------------
-- 4. Functions the app calls
-------------------------------------------------------------------------------

-- Sends the "ready" text again, for example after fixing the phone number. Any staff member
-- who can see the order may resend. Re-reads the phone number and message.
create function public.resend_ready_sms(p_order_id uuid)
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

-- Owner settings: texts on or off, and the "ready" message.
create function public.save_sms_settings(p_enabled boolean, p_template text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  shop uuid := laundry_private.require_manager_shop();
  clean text := btrim(p_template);
begin
  if p_enabled is null or clean is null or char_length(clean) not between 1 and 320 then
    raise exception 'Write a message of up to 320 characters.' using errcode = '22023';
  end if;
  if clean !~ '\{claim\}' then
    raise exception 'Keep {claim} in the message so customers know which order is ready.' using errcode = '22023';
  end if;
  update public.shops set sms_enabled = p_enabled, sms_ready_template = clean where id = shop;
end;
$$;

-- What the Settings page shows: the shop's settings and this month's usage.
create function public.sms_overview()
returns table (enabled boolean, template text, monthly_limit integer, used_this_month integer, sender_name text)
language sql
stable
security definer
set search_path = ''
as $$
  select s.sms_enabled, s.sms_ready_template, s.sms_monthly_limit,
    laundry_private.sms_used_this_month(s.id), s.sms_sender_name
  from public.shops s
  where s.id = laundry_private.require_manager_shop()
$$;

-------------------------------------------------------------------------------
-- 5. For the send-sms Edge Function only (service role)
-------------------------------------------------------------------------------

-- Claims up to p_limit queued texts for sending. Each text is claimed once, even if two
-- copies of the function run at the same time.
create function laundry_private.claim_sms(p_shop_id uuid, p_limit integer)
returns table (id uuid, phone text, body text, sender_name text)
language sql
security definer
set search_path = ''
as $$
  update public.sms_messages m
  set status = 'sending', attempts = m.attempts + 1, updated_at = clock_timestamp()
  from public.shops s
  where m.id in (
      select q.id from public.sms_messages q
      where q.status = 'queued' and (p_shop_id is null or q.shop_id = p_shop_id)
      order by q.created_at
      limit p_limit
      for update skip locked)
    and s.id = m.shop_id
  returning m.id, m.phone, m.body, s.sms_sender_name
$$;

-- Records the provider's answer for a claimed text.
create function laundry_private.finish_sms(p_id uuid, p_sent boolean, p_provider_id text, p_error text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.sms_messages
  set status = case when p_sent then 'sent' else 'failed' end,
      provider_message_id = p_provider_id,
      error = case when p_sent then null else left(p_error, 300) end,
      sent_at = case when p_sent then clock_timestamp() end,
      updated_at = clock_timestamp()
  where id = p_id and status = 'sending'
$$;

-- Public wrappers the Edge Function calls with the service role key.
create function public.sms_claim(p_shop_id uuid, p_limit integer default 20)
returns table (id uuid, phone text, body text, sender_name text)
language sql
security definer
set search_path = ''
as $$ select * from laundry_private.claim_sms(p_shop_id, p_limit) $$;

create function public.sms_finish(p_id uuid, p_sent boolean, p_provider_id text, p_error text)
returns void
language sql
security definer
set search_path = ''
as $$ select laundry_private.finish_sms(p_id, p_sent, p_provider_id, p_error) $$;

-------------------------------------------------------------------------------
-- 6. Permissions
-------------------------------------------------------------------------------

revoke execute on all functions in schema laundry_private from public, anon, authenticated;
revoke execute on function public.resend_ready_sms(uuid), public.save_sms_settings(boolean, text),
  public.sms_overview(), public.sms_claim(uuid, integer), public.sms_finish(uuid, boolean, text, text)
  from public, anon, authenticated;
grant execute on function public.resend_ready_sms(uuid), public.save_sms_settings(boolean, text),
  public.sms_overview() to authenticated;
-- Only the Edge Function (service role) claims and finishes texts.
grant execute on function public.sms_claim(uuid, integer), public.sms_finish(uuid, boolean, text, text)
  to service_role;

commit;

notify pgrst, 'reload schema';
