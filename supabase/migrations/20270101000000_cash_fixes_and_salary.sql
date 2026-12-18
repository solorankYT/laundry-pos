-- Fixing cash mistakes, and salaries paid from the drawer.
--
--   * Money taken out can be fixed or deleted:
--       - by the person who wrote it down, while the shift is still open;
--       - by the owner, any time. Fixing one in a shift that was already counted updates what
--         that shift should have had (expected), so its difference is right again. The count
--         itself and the envelope never change.
--     A fixed entry keeps who fixed it and when.
--   * Salary: staff often pay themselves (or each other) from the drawer when the owner is not
--     there. A cash out now has a kind, 'expense' or 'salary'; a salary says who was paid.
--     Salaries show under Salaries in Expenses, not as drawer spending.
--   * The start-of-shift count can be fixed while the shift is open, by whoever counted it or
--     the owner.

begin;

alter table public.cash_outs
  add column kind text not null default 'expense' check (kind in ('expense', 'salary')),
  add column paid_to uuid references auth.users (id),
  add column edited_at timestamptz,
  add column edited_by uuid references auth.users (id),
  add constraint cash_outs_salary_paid_to check ((kind = 'salary') = (paid_to is not null));

--------------------------------------------------------------------------------
-- Helpers
--------------------------------------------------------------------------------

-- Checks one cash out and returns the reason to store. A salary needs a person of this shop.
create function laundry_private.clean_cash_out(
  p_shop_id uuid, p_amount numeric, p_reason text, p_kind text, p_paid_to uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  clean_reason text := btrim(coalesce(p_reason, ''));
begin
  if p_amount is null or p_amount <= 0 or p_amount >= 1000000 or p_amount <> round(p_amount, 2) then
    raise exception 'Enter the amount taken out.' using errcode = '22023';
  end if;
  if p_kind = 'salary' then
    if p_paid_to is null or not exists (
        select 1 from public.staff_profiles where user_id = p_paid_to and shop_id = p_shop_id) then
      raise exception 'Choose who got the salary.' using errcode = '22023';
    end if;
    return case when clean_reason = '' then 'Salary' else left(clean_reason, 120) end;
  elsif p_kind = 'expense' then
    if p_paid_to is not null then
      raise exception 'Only a salary is paid to a person.' using errcode = '22023';
    end if;
    if char_length(clean_reason) not between 1 and 120 then
      raise exception 'Say what the cash was for.' using errcode = '22023';
    end if;
    return clean_reason;
  end if;
  raise exception 'Unknown kind of cash out.' using errcode = '22023';
end;
$$;

-- The shift a cash out belongs to, locked, if the caller may change it: its recorder while the
-- shift is open, or the owner.
create function laundry_private.cash_out_shift(p_id uuid)
returns public.cash_shifts
language plpgsql
security definer
set search_path = ''
as $$
declare
  shop uuid := laundry_private.require_shop();
  owner boolean := public.get_staff_role() = 'manager';
  staff_branch uuid := public.current_branch_id();
  shift public.cash_shifts%rowtype;
  target uuid;
  recorder uuid;
begin
  select c.shift_id, c.recorded_by into target, recorder
  from public.cash_outs c join public.cash_shifts s on s.id = c.shift_id
  where c.id = p_id and c.shop_id = shop and (staff_branch is null or s.branch_id = staff_branch)
  for update of s, c;
  if not found then
    raise exception 'This entry was already removed.' using errcode = 'P0002';
  end if;
  select * into shift from public.cash_shifts where id = target;
  if not owner then
    if recorder is distinct from auth.uid() then
      raise exception 'Only the person who wrote this down, or the owner, can change it.' using errcode = '42501';
    end if;
    if shift.closed_at is not null then
      raise exception 'This shift was already counted. Ask the owner to fix it.' using errcode = '42501';
    end if;
  end if;
  return shift;
end;
$$;

-- After an owner fixes a counted shift's cash outs: what it should have had, again.
create function laundry_private.recount_closed_shift(p_shift_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  outs numeric;
begin
  select coalesce(sum(amount), 0) into outs from public.cash_outs where shift_id = p_shift_id;
  update public.cash_shifts
  set cash_out_total = outs,
      expected = coalesce(opening_counted, opening_expected) + cash_sales - outs
  where id = p_shift_id and closed_at is not null;
end;
$$;

--------------------------------------------------------------------------------
-- Recording, fixing and deleting money taken out
--------------------------------------------------------------------------------

drop function public.record_cash_out(numeric, text, uuid);
create function public.record_cash_out(
  p_amount numeric, p_reason text, p_branch_id uuid default null,
  p_kind text default 'expense', p_paid_to uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  branch uuid := laundry_private.drawer_branch(p_branch_id);
  shop uuid := laundry_private.require_shop();
  clean_reason text := laundry_private.clean_cash_out(shop, p_amount, p_reason, p_kind, p_paid_to);
  cash_out uuid;
begin
  insert into public.cash_outs (shop_id, shift_id, amount, reason, kind, paid_to, recorded_by)
  values (shop, laundry_private.open_shift(shop, branch), p_amount, clean_reason, p_kind, p_paid_to, auth.uid())
  returning id into cash_out;
  return cash_out;
end;
$$;

create function public.update_cash_out(
  p_id uuid, p_amount numeric, p_reason text, p_kind text default 'expense', p_paid_to uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  shift public.cash_shifts := laundry_private.cash_out_shift(p_id);
  clean_reason text := laundry_private.clean_cash_out(shift.shop_id, p_amount, p_reason, p_kind, p_paid_to);
begin
  update public.cash_outs
  set amount = p_amount, reason = clean_reason, kind = p_kind, paid_to = p_paid_to,
      edited_at = clock_timestamp(), edited_by = auth.uid()
  where id = p_id;
  if shift.closed_at is not null then
    perform laundry_private.recount_closed_shift(shift.id);
  end if;
end;
$$;

-- Replaces the owner-only version: the recorder can delete their own while the shift is open.
create or replace function public.delete_cash_out(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  shift public.cash_shifts := laundry_private.cash_out_shift(p_id);
begin
  delete from public.cash_outs where id = p_id;
  if shift.closed_at is not null then
    perform laundry_private.recount_closed_shift(shift.id);
  end if;
end;
$$;

-- The start-of-shift count, fixed while the shift is open.
create function public.fix_start_count(p_shift_id uuid, p_counted numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  shop uuid := laundry_private.require_shop();
  staff_branch uuid := public.current_branch_id();
  shift public.cash_shifts%rowtype;
begin
  if p_counted is null or p_counted < 0 or p_counted >= 1000000 or p_counted <> round(p_counted, 2) then
    raise exception 'Enter the cash in the drawer.' using errcode = '22023';
  end if;
  select * into shift from public.cash_shifts
  where id = p_shift_id and shop_id = shop and (staff_branch is null or branch_id = staff_branch)
  for update;
  if not found then
    raise exception 'This shift is not at your drawer.' using errcode = 'P0002';
  end if;
  if shift.closed_at is not null then
    raise exception 'This shift was already counted.' using errcode = '22023';
  end if;
  if shift.opening_counted is null then
    raise exception 'The start of this shift was not counted yet.' using errcode = '22023';
  end if;
  if shift.opening_checked_by is distinct from auth.uid() and public.get_staff_role() <> 'manager' then
    raise exception 'Only the person who counted it, or the owner, can change it.' using errcode = '42501';
  end if;
  update public.cash_shifts
  set opening_counted = p_counted, opening_checked_at = clock_timestamp()
  where id = shift.id;
end;
$$;

--------------------------------------------------------------------------------
-- What the screens read
--------------------------------------------------------------------------------

-- One cash out as the screens show it. can_fix: whether the caller may change it now.
create function laundry_private.cash_out_json(c public.cash_outs, p_closed boolean)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', c.id, 'amount', c.amount, 'reason', c.reason, 'kind', c.kind,
    'paid_to', c.paid_to, 'paid_to_name', laundry_private.staff_name(c.paid_to),
    'recorded_at', c.recorded_at, 'recorded_by', laundry_private.staff_name(c.recorded_by),
    'edited_at', c.edited_at, 'edited_by', laundry_private.staff_name(c.edited_by),
    'can_fix', public.get_staff_role() = 'manager' or (not p_closed and c.recorded_by = auth.uid()))
$$;

create or replace function public.cash_drawer(p_branch_id uuid default null)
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
    -- Who can get a salary here: active staff of this branch (or of every branch).
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', p.user_id, 'name', p.display_name)
        order by p.display_name)
      from public.staff_profiles p
      where p.shop_id = shop and p.active and p.role = 'employee'
        and (p.branch_id is null or p.branch_id = branch)), '[]'::jsonb),
    'shift', case when shift.id is null then null else jsonb_build_object(
      'id', shift.id,
      'opened_at', shift.opened_at,
      'opening_expected', shift.opening_expected,
      'opening_counted', shift.opening_counted,
      'opening_checked_by', laundry_private.staff_name(shift.opening_checked_by),
      'can_fix_start', shift.opening_counted is not null
        and (shift.opening_checked_by = auth.uid() or public.get_staff_role() = 'manager'),
      'payments', (select jsonb_build_object(
          'cash', count(*) filter (where method = 'cash'),
          'gcash', count(*) filter (where method = 'gcash'),
          'other', count(*) filter (where method = 'other'))
        from public.order_payments where shift_id = shift.id),
      'cash_outs', coalesce((select jsonb_agg(laundry_private.cash_out_json(c, false) order by c.recorded_at)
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

create or replace function public.cash_history(p_limit integer default 30)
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
        'cash_outs', coalesce((select jsonb_agg(laundry_private.cash_out_json(c, true) order by c.recorded_at)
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

revoke execute on function
  laundry_private.clean_cash_out(uuid, numeric, text, text, uuid),
  laundry_private.cash_out_shift(uuid),
  laundry_private.recount_closed_shift(uuid),
  laundry_private.cash_out_json(public.cash_outs, boolean)
  from public, anon, authenticated;
revoke execute on function
  public.record_cash_out(numeric, text, uuid, text, uuid),
  public.update_cash_out(uuid, numeric, text, text, uuid),
  public.fix_start_count(uuid, numeric)
  from public, anon;
grant execute on function
  public.record_cash_out(numeric, text, uuid, text, uuid),
  public.update_cash_out(uuid, numeric, text, text, uuid),
  public.delete_cash_out(uuid),
  public.fix_start_count(uuid, numeric)
  to authenticated;

commit;
