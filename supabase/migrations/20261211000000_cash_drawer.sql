-- Cash drawer: count the cash at the end of every shift and hand it to the owner without gaps.
--
-- One drawer per branch, shared by everyone on duty. A shift runs from when the drawer is
-- opened until it is counted and closed.
--   * Opening: the next person confirms the change fund left by the last shift ("Is P1,000 in
--     the drawer?"). If a payment comes in first, the shift opens by itself; nobody is ever
--     blocked from taking payment.
--   * During the shift: every payment is tied to the shift it was taken in, and cash taken out
--     (detergent, water...) is recorded with a reason.
--   * Closing: staff count the drawer by bill type BEFORE seeing what it should hold (a blind
--     count), leave the change fund, and put the rest in an envelope for the owner. A
--     difference needs a written reason. A count cannot be changed afterwards.
--   * Remitting: the owner counts the envelope and records what they received.

begin;

alter table public.shops
  add column change_fund numeric(12, 2) not null default 1000
    check (change_fund >= 0 and change_fund < 1000000);

create table public.cash_shifts (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops (id),
  branch_id uuid not null references public.branches (id),
  opened_at timestamptz not null default clock_timestamp(),
  opening_expected numeric(12, 2) not null,     -- what the last shift left (or the change fund)
  opening_counted numeric(12, 2),               -- what the next person found
  opening_checked_by uuid references auth.users (id),
  opening_checked_at timestamptz,
  closed_at timestamptz,
  closed_by uuid references auth.users (id),
  denominations jsonb,
  counted numeric(12, 2),
  cash_sales numeric(12, 2),
  cash_out_total numeric(12, 2),
  gcash_sales numeric(12, 2),
  other_sales numeric(12, 2),
  expected numeric(12, 2),
  left_in_drawer numeric(12, 2),
  to_remit numeric(12, 2),
  difference_note text check (char_length(difference_note) between 1 and 300),
  received_at timestamptz,
  received_by uuid references auth.users (id),
  received_denominations jsonb,
  received_amount numeric(12, 2),
  received_note text check (char_length(received_note) between 1 and 300),
  check ((closed_at is null) = (counted is null)),
  check (received_at is null or closed_at is not null)
);

-- One open shift per branch drawer.
create unique index cash_shifts_one_open on public.cash_shifts (branch_id) where closed_at is null;
create index cash_shifts_shop_idx on public.cash_shifts (shop_id, opened_at desc);

create table public.cash_outs (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops (id),
  shift_id uuid not null references public.cash_shifts (id),
  amount numeric(12, 2) not null check (amount > 0 and amount < 1000000),
  reason text not null check (char_length(reason) between 1 and 120),
  recorded_at timestamptz not null default clock_timestamp(),
  recorded_by uuid not null references auth.users (id)
);

create index cash_outs_shift_idx on public.cash_outs (shift_id, recorded_at);

alter table public.order_payments add column shift_id uuid references public.cash_shifts (id);
create index order_payments_shift_idx on public.order_payments (shift_id);

-- Owners may read their shop's cash records directly; everything else goes through the
-- functions below. Nobody writes these tables directly.
alter table public.cash_shifts enable row level security;
alter table public.cash_outs enable row level security;
create policy cash_shifts_read on public.cash_shifts for select to authenticated
  using (shop_id = (select public.current_shop_id()) and (select public.get_staff_role()) = 'manager');
create policy cash_outs_read on public.cash_outs for select to authenticated
  using (shop_id = (select public.current_shop_id()) and (select public.get_staff_role()) = 'manager');
revoke all on public.cash_shifts, public.cash_outs from anon, authenticated;
grant select on public.cash_shifts, public.cash_outs to authenticated;

--------------------------------------------------------------------------------
-- Helpers
--------------------------------------------------------------------------------

-- The drawer the caller works at: their own branch, or for someone who covers every branch,
-- the branch they chose or the shop's only branch.
create function laundry_private.drawer_branch(p_branch_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  shop uuid := laundry_private.require_shop();
  mine uuid := public.current_branch_id();
  only_branch uuid;
begin
  if mine is not null then
    return mine;
  end if;
  if p_branch_id is not null then
    if not exists (select 1 from public.branches where id = p_branch_id and shop_id = shop) then
      raise exception 'Choose one of your branches.' using errcode = '22023';
    end if;
    return p_branch_id;
  end if;
  if (select count(*) from public.branches where shop_id = shop) = 1 then
    select id into only_branch from public.branches where shop_id = shop;
    return only_branch;
  end if;
  raise exception 'Choose a branch.' using errcode = '22023';
end;
$$;

-- The branch's open shift, opened now if there is none. Waits for a close in progress, so a
-- payment never lands in a shift that is being counted.
create function laundry_private.open_shift(p_shop_id uuid, p_branch_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  shift uuid;
  start_cash numeric(12, 2);
begin
  select id into shift from public.cash_shifts
  where branch_id = p_branch_id and closed_at is null
  for share;
  if shift is not null then
    return shift;
  end if;

  select coalesce(
    (select left_in_drawer from public.cash_shifts
     where branch_id = p_branch_id and closed_at is not null
     order by closed_at desc limit 1),
    (select change_fund from public.shops where id = p_shop_id))
  into start_cash;

  insert into public.cash_shifts (shop_id, branch_id, opening_expected)
  values (p_shop_id, p_branch_id, start_cash)
  on conflict (branch_id) where closed_at is null do nothing;

  select id into shift from public.cash_shifts
  where branch_id = p_branch_id and closed_at is null;
  return shift;
end;
$$;

-- Adds up a count by bill type: {"1000": 2, "500": 3, ..., "20": 1, "coins": 45.50}.
create function laundry_private.count_cash(p_denominations jsonb)
returns numeric
language plpgsql
immutable
set search_path = ''
as $$
declare
  total numeric := 0;
  item record;
begin
  if p_denominations is null or jsonb_typeof(p_denominations) <> 'object' then
    raise exception 'Count the cash by bill type.' using errcode = '22023';
  end if;
  for item in select key, value from jsonb_each(p_denominations) loop
    if jsonb_typeof(item.value) <> 'number' or (item.value)::text::numeric < 0 then
      raise exception 'Counts must be zero or more.' using errcode = '22023';
    end if;
    if item.key = 'coins' then
      if (item.value)::text::numeric >= 100000 or (item.value)::text::numeric <> round((item.value)::text::numeric, 2) then
        raise exception 'Enter coins in pesos, such as 45.50.' using errcode = '22023';
      end if;
      total := total + (item.value)::text::numeric;
    elsif item.key in ('1000', '500', '200', '100', '50', '20') then
      if (item.value)::text::numeric <> trunc((item.value)::text::numeric) or (item.value)::text::numeric > 10000 then
        raise exception 'Enter how many bills of each kind.' using errcode = '22023';
      end if;
      total := total + item.key::numeric * (item.value)::text::numeric;
    else
      raise exception 'Unknown bill type %.', item.key using errcode = '22023';
    end if;
  end loop;
  return total;
end;
$$;

create function laundry_private.staff_name(p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select display_name from public.staff_profiles where user_id = p_user_id
$$;

-- Every payment belongs to the shift of the drawer it was taken at.
create function laundry_private.payment_shift()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.shift_id := laundry_private.open_shift(
    new.shop_id, (select o.branch_id from public.orders o where o.id = new.order_id));
  return new;
end;
$$;

create trigger order_payments_shift
before insert on public.order_payments
for each row execute function laundry_private.payment_shift();

--------------------------------------------------------------------------------
-- For everyone at the counter
--------------------------------------------------------------------------------

-- The drawer as staff see it during a shift. Deliberately leaves out the cash total, so the
-- count at closing is honest.
create function public.cash_drawer(p_branch_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  branch uuid := laundry_private.drawer_branch(p_branch_id);
  shop uuid := laundry_private.require_shop();
  shift public.cash_shifts%rowtype;
  last public.cash_shifts%rowtype;
begin
  select * into shift from public.cash_shifts where branch_id = branch and closed_at is null;
  select * into last from public.cash_shifts
  where branch_id = branch and closed_at is not null order by closed_at desc limit 1;

  return jsonb_build_object(
    'branch_id', branch,
    'change_fund', (select change_fund from public.shops where id = shop),
    'opening_expected', coalesce(shift.opening_expected, last.left_in_drawer,
                                 (select change_fund from public.shops where id = shop)),
    'shift', case when shift.id is null then null else jsonb_build_object(
      'id', shift.id,
      'opened_at', shift.opened_at,
      'opening_expected', shift.opening_expected,
      'opening_counted', shift.opening_counted,
      'opening_checked_by', laundry_private.staff_name(shift.opening_checked_by),
      'payments', (select jsonb_build_object(
          'cash', count(*) filter (where method = 'cash'),
          'gcash', count(*) filter (where method = 'gcash'),
          'other', count(*) filter (where method = 'other'))
        from public.order_payments where shift_id = shift.id),
      'cash_outs', coalesce((select jsonb_agg(jsonb_build_object(
          'id', c.id, 'amount', c.amount, 'reason', c.reason, 'recorded_at', c.recorded_at,
          'recorded_by', laundry_private.staff_name(c.recorded_by)) order by c.recorded_at)
        from public.cash_outs c where c.shift_id = shift.id), '[]'::jsonb)
    ) end,
    'last_closed', case when last.id is null then null else jsonb_build_object(
      'closed_at', last.closed_at,
      'closed_by', laundry_private.staff_name(last.closed_by),
      'left_in_drawer', last.left_in_drawer
    ) end
  );
end;
$$;

-- Start of shift: confirms how much cash is in the drawer.
create function public.start_shift(p_counted numeric, p_branch_id uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  branch uuid := laundry_private.drawer_branch(p_branch_id);
  shift uuid;
begin
  if p_counted is null or p_counted < 0 or p_counted >= 1000000 or p_counted <> round(p_counted, 2) then
    raise exception 'Enter the cash in the drawer.' using errcode = '22023';
  end if;
  shift := laundry_private.open_shift(laundry_private.require_shop(), branch);
  update public.cash_shifts
  set opening_counted = p_counted, opening_checked_by = auth.uid(), opening_checked_at = clock_timestamp()
  where id = shift and opening_counted is null;
  return shift;
end;
$$;

-- Cash taken out of the drawer during the shift, with what it was for.
create function public.record_cash_out(p_amount numeric, p_reason text, p_branch_id uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  branch uuid := laundry_private.drawer_branch(p_branch_id);
  shop uuid := laundry_private.require_shop();
  clean_reason text := btrim(coalesce(p_reason, ''));
  cash_out uuid;
begin
  if p_amount is null or p_amount <= 0 or p_amount >= 1000000 or p_amount <> round(p_amount, 2) then
    raise exception 'Enter the amount taken out.' using errcode = '22023';
  end if;
  if char_length(clean_reason) not between 1 and 120 then
    raise exception 'Say what the cash was for.' using errcode = '22023';
  end if;
  insert into public.cash_outs (shop_id, shift_id, amount, reason, recorded_by)
  values (shop, laundry_private.open_shift(shop, branch), p_amount, clean_reason, auth.uid())
  returning id into cash_out;
  return cash_out;
end;
$$;

-- End of shift: records the count and closes the shift, then shows what the drawer should
-- have held. The count cannot be changed afterwards.
create function public.close_shift(p_shift_id uuid, p_denominations jsonb, p_left_in_drawer numeric)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  shop uuid := laundry_private.require_shop();
  mine uuid := public.current_branch_id();
  shift public.cash_shifts%rowtype;
  total numeric := laundry_private.count_cash(p_denominations);
  opening numeric;
  sales record;
  outs numeric;
  should_have numeric;
begin
  select * into shift from public.cash_shifts where id = p_shift_id and shop_id = shop for update;
  if not found or (mine is not null and shift.branch_id <> mine) then
    raise exception 'This shift is not at your drawer.' using errcode = 'P0002';
  end if;
  if shift.closed_at is not null then
    raise exception 'This shift was already closed.' using errcode = '22023';
  end if;
  if total >= 10000000 then
    raise exception 'That count is too large. Check the numbers.' using errcode = '22023';
  end if;
  if p_left_in_drawer is null or p_left_in_drawer < 0 or p_left_in_drawer > total
      or p_left_in_drawer <> round(p_left_in_drawer, 2) then
    raise exception 'The change left in the drawer must be between zero and what you counted.' using errcode = '22023';
  end if;

  opening := coalesce(shift.opening_counted, shift.opening_expected);
  select coalesce(sum(amount) filter (where method = 'cash'), 0) as cash,
         count(*) filter (where method = 'cash') as cash_count,
         coalesce(sum(amount) filter (where method = 'gcash'), 0) as gcash,
         count(*) filter (where method = 'gcash') as gcash_count,
         coalesce(sum(amount) filter (where method = 'other'), 0) as other,
         count(*) filter (where method = 'other') as other_count
  into sales
  from public.order_payments where shift_id = shift.id;
  select coalesce(sum(amount), 0) into outs from public.cash_outs where shift_id = shift.id;
  should_have := opening + sales.cash - outs;

  update public.cash_shifts
  set closed_at = clock_timestamp(), closed_by = auth.uid(), denominations = p_denominations,
      counted = total, cash_sales = sales.cash, cash_out_total = outs, gcash_sales = sales.gcash,
      other_sales = sales.other, expected = should_have, left_in_drawer = p_left_in_drawer,
      to_remit = total - p_left_in_drawer
  where id = shift.id;

  return jsonb_build_object(
    'shift_id', shift.id, 'opening', opening,
    'cash_sales', sales.cash, 'cash_count', sales.cash_count,
    'cash_out_total', outs, 'expected', should_have, 'counted', total,
    'difference', total - should_have,
    'gcash_sales', sales.gcash, 'gcash_count', sales.gcash_count,
    'other_sales', sales.other, 'other_count', sales.other_count,
    'left_in_drawer', p_left_in_drawer, 'to_remit', total - p_left_in_drawer);
end;
$$;

-- The reason for a difference: 'count' by whoever closed the shift, 'receive' by the owner.
-- Written once; it cannot be changed afterwards.
create function public.explain_cash_difference(p_shift_id uuid, p_kind text, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  shop uuid := laundry_private.require_shop();
  clean_note text := btrim(coalesce(p_note, ''));
  shift public.cash_shifts%rowtype;
begin
  if char_length(clean_note) not between 1 and 300 then
    raise exception 'Write what happened, up to 300 characters.' using errcode = '22023';
  end if;
  select * into shift from public.cash_shifts where id = p_shift_id and shop_id = shop for update;
  if not found then
    raise exception 'This shift is not in your shop.' using errcode = 'P0002';
  end if;
  if p_kind = 'count' then
    if shift.closed_by is distinct from auth.uid() and public.get_staff_role() <> 'manager' then
      raise exception 'Only the person who counted can explain the count.' using errcode = '42501';
    end if;
    if shift.difference_note is not null then
      raise exception 'A reason was already written.' using errcode = '22023';
    end if;
    update public.cash_shifts set difference_note = clean_note where id = shift.id;
  elsif p_kind = 'receive' then
    if public.get_staff_role() <> 'manager' or shift.received_at is null then
      raise exception 'Only the owner who received the cash can explain it.' using errcode = '42501';
    end if;
    if shift.received_note is not null then
      raise exception 'A reason was already written.' using errcode = '22023';
    end if;
    update public.cash_shifts set received_note = clean_note where id = shift.id;
  else
    raise exception 'Unknown kind of note.' using errcode = '22023';
  end if;
end;
$$;

--------------------------------------------------------------------------------
-- For owners
--------------------------------------------------------------------------------

-- The owner counts an envelope and records what they received.
create function public.receive_cash(p_shift_id uuid, p_denominations jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  shop uuid := laundry_private.require_owner(auth.uid());
  total numeric := laundry_private.count_cash(p_denominations);
  shift public.cash_shifts%rowtype;
begin
  select * into shift from public.cash_shifts where id = p_shift_id and shop_id = shop for update;
  if not found then
    raise exception 'This shift is not in your shop.' using errcode = 'P0002';
  end if;
  if shift.closed_at is null then
    raise exception 'This shift is still open.' using errcode = '22023';
  end if;
  if shift.received_at is not null then
    raise exception 'This cash was already received.' using errcode = '22023';
  end if;
  if total >= 10000000 then
    raise exception 'That count is too large. Check the numbers.' using errcode = '22023';
  end if;
  update public.cash_shifts
  set received_at = clock_timestamp(), received_by = auth.uid(),
      received_denominations = p_denominations, received_amount = total
  where id = shift.id;
  return jsonb_build_object('to_remit', shift.to_remit, 'received', total, 'difference', total - shift.to_remit);
end;
$$;

create function public.save_change_fund(p_amount numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  shop uuid := laundry_private.require_owner(auth.uid());
begin
  if p_amount is null or p_amount < 0 or p_amount >= 1000000 or p_amount <> round(p_amount, 2) then
    raise exception 'Enter the change fund in pesos.' using errcode = '22023';
  end if;
  update public.shops set change_fund = p_amount where id = shop;
end;
$$;

-- Closed shifts for the owner, newest first, with names.
create function public.cash_history(p_limit integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  shop uuid := laundry_private.require_owner(auth.uid());
begin
  return coalesce((
    select jsonb_agg(row_data order by closed_at desc)
    from (
      select s.closed_at, jsonb_build_object(
        'id', s.id, 'branch', b.name, 'opened_at', s.opened_at, 'closed_at', s.closed_at,
        'closed_by', laundry_private.staff_name(s.closed_by),
        'opening', coalesce(s.opening_counted, s.opening_expected),
        'opening_expected', s.opening_expected, 'opening_counted', s.opening_counted,
        'opening_checked_by', laundry_private.staff_name(s.opening_checked_by),
        'cash_sales', s.cash_sales, 'cash_out_total', s.cash_out_total,
        'cash_outs', coalesce((select jsonb_agg(jsonb_build_object('amount', c.amount, 'reason', c.reason,
            'recorded_by', laundry_private.staff_name(c.recorded_by)) order by c.recorded_at)
          from public.cash_outs c where c.shift_id = s.id), '[]'::jsonb),
        'gcash_sales', s.gcash_sales, 'other_sales', s.other_sales,
        'expected', s.expected, 'counted', s.counted, 'difference', s.counted - s.expected,
        'difference_note', s.difference_note, 'left_in_drawer', s.left_in_drawer, 'to_remit', s.to_remit,
        'received_at', s.received_at, 'received_by', laundry_private.staff_name(s.received_by),
        'received_amount', s.received_amount, 'received_note', s.received_note
      ) as row_data
      from public.cash_shifts s
      join public.branches b on b.id = s.branch_id
      where s.shop_id = shop and s.closed_at is not null
      order by s.closed_at desc
      limit least(greatest(coalesce(p_limit, 30), 1), 200)
    ) rows
  ), '[]'::jsonb);
end;
$$;

--------------------------------------------------------------------------------
-- Permissions
--------------------------------------------------------------------------------

revoke execute on function laundry_private.drawer_branch(uuid), laundry_private.open_shift(uuid, uuid),
  laundry_private.count_cash(jsonb), laundry_private.staff_name(uuid), laundry_private.payment_shift()
  from public, anon, authenticated;
revoke execute on function
  public.cash_drawer(uuid), public.start_shift(numeric, uuid), public.record_cash_out(numeric, text, uuid),
  public.close_shift(uuid, jsonb, numeric), public.explain_cash_difference(uuid, text, text),
  public.receive_cash(uuid, jsonb), public.save_change_fund(numeric), public.cash_history(integer)
  from public, anon;
grant execute on function
  public.cash_drawer(uuid), public.start_shift(numeric, uuid), public.record_cash_out(numeric, text, uuid),
  public.close_shift(uuid, jsonb, numeric), public.explain_cash_difference(uuid, text, text),
  public.receive_cash(uuid, jsonb), public.save_change_fund(numeric), public.cash_history(integer)
  to authenticated;

commit;
