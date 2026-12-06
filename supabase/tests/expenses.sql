-- Run with psql as the database owner on a disposable database after all migrations.
-- Checks that only owners record, change, see and delete their own shop's expenses.
-- Rolls back its fixture rows.
begin;

insert into auth.users (id, email) values
  ('a1000000-0000-4000-8000-0000000000a1', 'exp-owner-a@example.test'),
  ('a2000000-0000-4000-8000-0000000000a2', 'exp-staff-a@example.test'),
  ('a3000000-0000-4000-8000-0000000000a3', 'exp-owner-b@example.test');
insert into public.shops (id, name) values
  ('aaaaaaaa-0000-4000-8000-0000000000a1', 'Expense Shop A'),
  ('aaaaaaaa-0000-4000-8000-0000000000a2', 'Expense Shop B');
insert into public.branches (id, shop_id, name) values
  ('aaaaaaaa-1111-4000-8000-0000000000a1', 'aaaaaaaa-0000-4000-8000-0000000000a1', 'Main'),
  ('aaaaaaaa-1111-4000-8000-0000000000a2', 'aaaaaaaa-0000-4000-8000-0000000000a2', 'Other');
insert into public.staff_profiles (user_id, shop_id, branch_id, display_name, role, must_change_password) values
  ('a1000000-0000-4000-8000-0000000000a1', 'aaaaaaaa-0000-4000-8000-0000000000a1', null, 'Exp Owner A', 'manager', false),
  ('a2000000-0000-4000-8000-0000000000a2', 'aaaaaaaa-0000-4000-8000-0000000000a1',
    'aaaaaaaa-1111-4000-8000-0000000000a1', 'Exp Staff A', 'employee', false),
  ('a3000000-0000-4000-8000-0000000000a3', 'aaaaaaaa-0000-4000-8000-0000000000a2', null, 'Exp Owner B', 'manager', false);

create temporary table expense_ids (id uuid) on commit drop;
grant all on expense_ids to authenticated;

set local role authenticated;

-- Owner A records rent and can read it back.
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-4000-8000-0000000000a1"}', true);
insert into expense_ids
  select public.save_expense(null, (now() at time zone 'Asia/Manila')::date, 'rent', 15000, 'December rent', null);
do $$
begin
  if (select count(*) from public.expenses) <> 1 then
    raise exception 'Owner should see the expense they recorded.';
  end if;
end;
$$;

-- Bad input is refused with a plain message.
do $$
begin
  begin
    perform public.save_expense(null, (now() at time zone 'Asia/Manila')::date + 2, 'rent', 100, null, null);
    raise exception 'A future date should be refused.';
  exception when sqlstate '22023' then null;
  end;
  begin
    perform public.save_expense(null, (now() at time zone 'Asia/Manila')::date, 'other', 100, null, null);
    raise exception 'Other without a note should be refused.';
  exception when sqlstate '22023' then null;
  end;
  begin
    perform public.save_expense(null, (now() at time zone 'Asia/Manila')::date, 'rent', 100, null,
      'aaaaaaaa-1111-4000-8000-0000000000a2');
    raise exception 'Another shop''s branch should be refused.';
  exception when sqlstate 'P0002' then null;
  end;
end;
$$;

-- Owner A can change it.
select public.save_expense((select id from expense_ids), (now() at time zone 'Asia/Manila')::date, 'rent', 16000, null, null);
do $$
begin
  if (select amount from public.expenses) <> 16000 then
    raise exception 'Owner should be able to change the amount.';
  end if;
end;
$$;

-- Staff in the same shop cannot see or record expenses.
select set_config('request.jwt.claims', '{"sub":"a2000000-0000-4000-8000-0000000000a2"}', true);
do $$
begin
  if exists (select 1 from public.expenses) then
    raise exception 'Staff must not see expenses.';
  end if;
  begin
    perform public.save_expense(null, (now() at time zone 'Asia/Manila')::date, 'water', 500, null, null);
    raise exception 'Staff must not record expenses.';
  exception when sqlstate '42501' then null;
  end;
end;
$$;

-- Another shop's owner cannot see, change or delete it.
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-4000-8000-0000000000a3"}', true);
do $$
begin
  if exists (select 1 from public.expenses) then
    raise exception 'Another shop must not see this expense.';
  end if;
  begin
    perform public.delete_expense((select id from expense_ids));
    raise exception 'Another shop must not delete this expense.';
  exception when sqlstate 'P0002' then null;
  end;
end;
$$;

-- Owner A deletes it.
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-4000-8000-0000000000a1"}', true);
select public.delete_expense((select id from expense_ids));
do $$
begin
  if exists (select 1 from public.expenses) then
    raise exception 'Deleted expense should be gone.';
  end if;
end;
$$;

-- Nobody writes the table directly.
do $$
begin
  begin
    insert into public.expenses (shop_id, spent_on, category, amount, recorded_by)
    values ('aaaaaaaa-0000-4000-8000-0000000000a1', current_date, 'rent', 1, 'a1000000-0000-4000-8000-0000000000a1');
    raise exception 'Direct inserts must be refused.';
  exception when insufficient_privilege then null;
  end;
end;
$$;

rollback;
