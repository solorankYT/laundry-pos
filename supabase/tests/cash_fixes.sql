-- Run with psql as the database owner on a disposable database after all migrations.
-- Fixing cash mistakes and salaries from the drawer: staff fix or delete their own entries
-- while the shift is open, the owner fixes any (a counted shift's expected cash follows),
-- salaries name who was paid, and the start count can be fixed. Rolls back its fixture rows.
begin;

insert into auth.users (id, email) values
  ('cf000000-0000-4000-8000-0000000000a1', 'owner-fix@example.test'),
  ('cf000000-0000-4000-8000-0000000000a2', 'joy-fix@example.test'),
  ('cf000000-0000-4000-8000-0000000000a3', 'ben-fix@example.test'),
  ('cf000000-0000-4000-8000-0000000000b1', 'other-fix@example.test');
insert into public.shops (id, name) values
  ('cf000000-0000-4000-8000-00000000000a', 'Fix Shop'),
  ('cf000000-0000-4000-8000-00000000000b', 'Other Fix Shop');
insert into public.branches (id, shop_id, name) values
  ('cf000000-1111-4000-8000-0000000000a1', 'cf000000-0000-4000-8000-00000000000a', 'Main'),
  ('cf000000-1111-4000-8000-0000000000b1', 'cf000000-0000-4000-8000-00000000000b', 'Main');
insert into public.staff_profiles (user_id, shop_id, branch_id, display_name, role, must_change_password) values
  ('cf000000-0000-4000-8000-0000000000a1', 'cf000000-0000-4000-8000-00000000000a', null, 'Owner Fix', 'manager', false),
  ('cf000000-0000-4000-8000-0000000000a2', 'cf000000-0000-4000-8000-00000000000a',
    'cf000000-1111-4000-8000-0000000000a1', 'Joy', 'employee', false),
  ('cf000000-0000-4000-8000-0000000000a3', 'cf000000-0000-4000-8000-00000000000a',
    'cf000000-1111-4000-8000-0000000000a1', 'Ben', 'employee', false),
  ('cf000000-0000-4000-8000-0000000000b1', 'cf000000-0000-4000-8000-00000000000b', null, 'Other Owner', 'manager', false);

set local role authenticated;

-- Joy starts the shift, typing P100 by mistake, and fixes it to P1,000.
select set_config('request.jwt.claims', '{"sub":"cf000000-0000-4000-8000-0000000000a2"}', true);
do $$
declare
  shift uuid := public.start_shift(100);
  detergent uuid;
  salary uuid;
  drawer jsonb;
begin
  perform set_config('test.shift', shift::text, true);
  perform public.fix_start_count(shift, 1000);

  -- She types P1,500 for detergent instead of P150, and fixes it.
  detergent := public.record_cash_out(1500, 'Detergent');
  perform public.update_cash_out(detergent, 150, 'Detergent');
  perform set_config('test.detergent', detergent::text, true);

  -- She takes her P400 salary, first marked as Ben's by mistake.
  salary := public.record_cash_out(400, null, null, 'salary', 'cf000000-0000-4000-8000-0000000000a3');
  perform public.update_cash_out(salary, 400, null, 'salary', 'cf000000-0000-4000-8000-0000000000a2');
  perform set_config('test.salary', salary::text, true);

  begin
    perform public.record_cash_out(400, null, null, 'salary', null);
    raise exception 'a salary without a person was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.record_cash_out(400, null, null, 'salary', 'cf000000-0000-4000-8000-0000000000b1');
    raise exception 'a salary for another shop''s person was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.record_cash_out(50, 'Water', null, 'expense', 'cf000000-0000-4000-8000-0000000000a3');
    raise exception 'an expense paid to a person was accepted';
  exception when invalid_parameter_value then null;
  end;

  -- A wrong tap, taken back right away.
  perform public.delete_cash_out(public.record_cash_out(20, 'Water'));

  drawer := public.cash_drawer();
  if (drawer->'shift'->>'opening_counted')::numeric <> 1000
      or not (drawer->'shift'->>'can_fix_start')::boolean
      or jsonb_array_length(drawer->'shift'->'cash_outs') <> 2
      or (drawer->'shift'->'cash_outs'->0->>'amount')::numeric <> 150
      or drawer->'shift'->'cash_outs'->0->>'edited_by' <> 'Joy'
      or drawer->'shift'->'cash_outs'->1->>'kind' <> 'salary'
      or drawer->'shift'->'cash_outs'->1->>'paid_to_name' <> 'Joy'
      or drawer->'shift'->'cash_outs'->1->>'reason' <> 'Salary'
      or not (drawer->'shift'->'cash_outs'->0->>'can_fix')::boolean
      or jsonb_array_length(drawer->'people') <> 2 then
    raise exception 'The drawer does not show the fixes: %', drawer;
  end if;
end $$;

-- Ben cannot change Joy's entries or her start count, and sees he cannot.
select set_config('request.jwt.claims', '{"sub":"cf000000-0000-4000-8000-0000000000a3"}', true);
do $$
declare
  drawer jsonb := public.cash_drawer();
begin
  if (drawer->'shift'->'cash_outs'->0->>'can_fix')::boolean or (drawer->'shift'->>'can_fix_start')::boolean then
    raise exception 'Ben is offered to fix Joy''s entries: %', drawer;
  end if;
  begin
    perform public.update_cash_out(current_setting('test.detergent')::uuid, 1, 'Detergent');
    raise exception 'Ben changed Joy''s cash out';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.delete_cash_out(current_setting('test.salary')::uuid);
    raise exception 'Ben deleted Joy''s salary';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.fix_start_count(current_setting('test.shift')::uuid, 5);
    raise exception 'Ben changed Joy''s start count';
  exception when insufficient_privilege then null;
  end;
end $$;

-- Joy closes: expected 1000 - 150 - 400 = 450. After that she cannot change her entries.
select set_config('request.jwt.claims', '{"sub":"cf000000-0000-4000-8000-0000000000a2"}', true);
do $$
declare
  result jsonb := public.close_shift(current_setting('test.shift')::uuid, '{"200": 2, "50": 1}', 450);
begin
  if (result->>'expected')::numeric <> 450 or (result->>'difference')::numeric <> 0 then
    raise exception 'The close is wrong: %', result;
  end if;
  begin
    perform public.update_cash_out(current_setting('test.detergent')::uuid, 100, 'Detergent');
    raise exception 'Joy changed a counted shift';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.fix_start_count(current_setting('test.shift')::uuid, 900);
    raise exception 'A counted shift''s start was changed';
  exception when invalid_parameter_value then null;
  end;
end $$;

-- Another shop's owner cannot touch it.
select set_config('request.jwt.claims', '{"sub":"cf000000-0000-4000-8000-0000000000b1"}', true);
do $$
begin
  perform public.delete_cash_out(current_setting('test.detergent')::uuid);
  raise exception 'Another shop''s owner deleted a cash out';
exception when no_data_found then null;
end $$;

-- The owner sees the detergent was really P100: the shift should have had P50 more,
-- so its count is now P50 short. The count and the envelope stay as they were.
select set_config('request.jwt.claims', '{"sub":"cf000000-0000-4000-8000-0000000000a1"}', true);
do $$
declare
  history jsonb;
begin
  perform public.update_cash_out(current_setting('test.detergent')::uuid, 100, 'Detergent');
  history := public.cash_history();
  if (history->0->>'cash_out_total')::numeric <> 500 or (history->0->>'expected')::numeric <> 500
      or (history->0->>'difference')::numeric <> -50 or (history->0->>'counted')::numeric <> 450
      or (history->0->>'to_remit')::numeric <> 0
      or history->0->'cash_outs'->0->>'edited_by' <> 'Owner Fix'
      or not (history->0->'cash_outs'->0->>'can_fix')::boolean then
    raise exception 'The owner''s fix did not update the counted shift: %', history;
  end if;
  perform public.delete_cash_out(current_setting('test.salary')::uuid);
  if (select expected from public.cash_shifts where id = current_setting('test.shift')::uuid) <> 900 then
    raise exception 'Deleting from a counted shift did not update it';
  end if;
end $$;

rollback;
