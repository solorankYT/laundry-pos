-- Run with psql as the database owner on a disposable database after all migrations.
-- Checks that a manager sets and clears their own shop's daily sales target, and nobody else can.
-- The transaction rolls back its fixture rows.
begin;

insert into auth.users (id, email) values
  ('f1000000-0000-4000-8000-0000000000f1', 'owner-f@example.test'),
  ('f2000000-0000-4000-8000-0000000000f2', 'cashier-f@example.test');
insert into public.shops (id, name) values
  ('ffffffff-0000-4000-8000-00000000000f', 'Target Shop'),
  ('cccccccc-0000-4000-8000-00000000000c', 'Other Target Shop');
insert into public.branches (id, shop_id, name) values
  ('ffffffff-1111-4000-8000-0000000000f1', 'ffffffff-0000-4000-8000-00000000000f', 'Main');
insert into public.staff_profiles (user_id, shop_id, branch_id, display_name, role, must_change_password) values
  ('f1000000-0000-4000-8000-0000000000f1', 'ffffffff-0000-4000-8000-00000000000f', null, 'Owner F', 'manager', false),
  ('f2000000-0000-4000-8000-0000000000f2', 'ffffffff-0000-4000-8000-00000000000f',
    'ffffffff-1111-4000-8000-0000000000f1', 'Cashier F', 'employee', false);

set local role authenticated;

-- Owner: sets, rejects bad amounts, clears; the other shop is untouched.
select set_config('request.jwt.claims', '{"sub":"f1000000-0000-4000-8000-0000000000f1"}', true);
do $$
begin
  perform public.save_daily_sales_target(5000.50);
  if (select daily_sales_target from public.shops where id = 'ffffffff-0000-4000-8000-00000000000f') is distinct from 5000.50 then
    raise exception 'The target was not saved';
  end if;
  begin
    perform public.save_daily_sales_target(0);
    raise exception 'A zero target was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.save_daily_sales_target(10.555);
    raise exception 'A target with three decimals was accepted';
  exception when invalid_parameter_value then null;
  end;
  perform public.save_daily_sales_target(null);
  if (select daily_sales_target from public.shops where id = 'ffffffff-0000-4000-8000-00000000000f') is not null then
    raise exception 'The target was not cleared';
  end if;
  perform public.save_daily_sales_target(8000);
end;
$$;

-- Cashier: cannot change it.
select set_config('request.jwt.claims', '{"sub":"f2000000-0000-4000-8000-0000000000f2"}', true);
do $$
begin
  begin
    perform public.save_daily_sales_target(1);
    raise exception 'A cashier changed the daily sales target';
  exception when insufficient_privilege then null;
  end;
end;
$$;

reset role;
do $$
begin
  if (select daily_sales_target from public.shops where id = 'ffffffff-0000-4000-8000-00000000000f') is distinct from 8000 then
    raise exception 'The target changed after the cashier tried';
  end if;
  if (select daily_sales_target from public.shops where id = 'cccccccc-0000-4000-8000-00000000000c') is not null then
    raise exception 'Another shop''s target changed';
  end if;
end;
$$;

rollback;
