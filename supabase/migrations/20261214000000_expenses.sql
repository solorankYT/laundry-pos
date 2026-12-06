-- Expenses: what the shop spends, so owners can see profit (money collected minus expenses).
--
-- Owners record bills paid outside the cash drawer here: rent, salaries, electricity, water,
-- supplies bought in bulk, LPG, repairs. Cash taken out of the drawer during a shift is already
-- in cash_outs; the app counts those as expenses too, so they are never entered twice.
--
-- Only owners can see or change expenses. Writes go through save_expense and delete_expense.

begin;

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops (id),
  branch_id uuid references public.branches (id),   -- null: for the whole shop
  spent_on date not null,
  category text not null check (category in
    ('rent', 'salaries', 'electricity', 'water', 'supplies', 'lpg', 'repairs', 'other')),
  amount numeric(12, 2) not null check (amount > 0 and amount < 10000000),
  note text check (char_length(note) between 1 and 200),
  recorded_by uuid not null references auth.users (id),
  recorded_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz
);

create index expenses_shop_day_idx on public.expenses (shop_id, spent_on desc);

alter table public.expenses enable row level security;
create policy expenses_read on public.expenses for select to authenticated
  using (shop_id = (select public.current_shop_id()) and (select public.get_staff_role()) = 'manager');
revoke all on public.expenses from anon, authenticated;
grant select on public.expenses to authenticated;

-- Adds an expense (p_id null) or changes one. Returns its id.
create function public.save_expense(
  p_id uuid,
  p_spent_on date,
  p_category text,
  p_amount numeric,
  p_note text default null,
  p_branch_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  shop uuid := laundry_private.require_owner(auth.uid());
  clean_note text := nullif(btrim(coalesce(p_note, '')), '');
  manila_today date := (now() at time zone 'Asia/Manila')::date;
  expense uuid;
begin
  if p_spent_on is null or p_spent_on > manila_today or p_spent_on < manila_today - 3650 then
    raise exception 'Choose the day the money was spent (not in the future).' using errcode = '22023';
  end if;
  if p_category is null or p_category not in
      ('rent', 'salaries', 'electricity', 'water', 'supplies', 'lpg', 'repairs', 'other') then
    raise exception 'Choose what the expense was for.' using errcode = '22023';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount >= 10000000 or p_amount <> round(p_amount, 2) then
    raise exception 'Enter the amount spent.' using errcode = '22023';
  end if;
  if clean_note is not null and char_length(clean_note) > 200 then
    raise exception 'Keep the note under 200 characters.' using errcode = '22023';
  end if;
  if p_category = 'other' and clean_note is null then
    raise exception 'Say what the expense was for.' using errcode = '22023';
  end if;
  if p_branch_id is not null and not exists (
      select 1 from public.branches b where b.id = p_branch_id and b.shop_id = shop) then
    raise exception 'Branch not found.' using errcode = 'P0002';
  end if;

  if p_id is null then
    insert into public.expenses (shop_id, branch_id, spent_on, category, amount, note, recorded_by)
    values (shop, p_branch_id, p_spent_on, p_category, p_amount, clean_note, auth.uid())
    returning id into expense;
  else
    update public.expenses e
    set branch_id = p_branch_id, spent_on = p_spent_on, category = p_category,
        amount = p_amount, note = clean_note, updated_at = clock_timestamp()
    where e.id = p_id and e.shop_id = shop
    returning e.id into expense;
    if expense is null then
      raise exception 'Expense not found.' using errcode = 'P0002';
    end if;
  end if;
  return expense;
end;
$$;

create function public.delete_expense(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  shop uuid := laundry_private.require_owner(auth.uid());
begin
  delete from public.expenses e where e.id = p_id and e.shop_id = shop;
  if not found then
    raise exception 'Expense not found.' using errcode = 'P0002';
  end if;
end;
$$;

revoke execute on function public.save_expense(uuid, date, text, numeric, text, uuid),
  public.delete_expense(uuid) from public, anon;
grant execute on function public.save_expense(uuid, date, text, numeric, text, uuid),
  public.delete_expense(uuid) to authenticated;

commit;
