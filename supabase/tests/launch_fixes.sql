-- Run with psql as the database owner on a disposable database after all migrations.
-- Checks the launch fixes: staff of a multi-branch shop need a branch, deleted orders leave a
-- record and counted cash cannot be deleted, Ready and Released can be undone, a payment date is
-- never before its order, and a new order's pickup cannot be in the past. Rolls back.
begin;

insert into auth.users (id, email) values
  ('5f000000-0000-4000-8000-0000000000a1', 'owner-lf@example.test'),
  ('5f000000-0000-4000-8000-0000000000a2', 'cashier-lf@example.test'),
  ('5f000000-0000-4000-8000-0000000000a3', 'new-lf@example.test');
insert into public.shops (id, name, sms_enabled) values ('5f000000-0000-4000-8000-00000000000a', 'Launch Shop', true);
insert into public.branches (id, shop_id, name) values
  ('5f000000-1111-4000-8000-0000000000a1', '5f000000-0000-4000-8000-00000000000a', 'Main'),
  ('5f000000-1111-4000-8000-0000000000a2', '5f000000-0000-4000-8000-00000000000a', 'Second');
insert into public.staff_profiles (user_id, shop_id, branch_id, display_name, role, must_change_password) values
  ('5f000000-0000-4000-8000-0000000000a1', '5f000000-0000-4000-8000-00000000000a', null, 'Owner LF', 'manager', false),
  ('5f000000-0000-4000-8000-0000000000a2', '5f000000-0000-4000-8000-00000000000a',
    '5f000000-1111-4000-8000-0000000000a1', 'Cashier LF', 'employee', false);
insert into public.services (id, shop_id, name, price) values (-5101, '5f000000-0000-4000-8000-00000000000a', 'Wash', 150);

-- 1. Staff of a two-branch shop must be given a branch; owners get none.
do $$
begin
  begin
    perform public.staff_admin_add('5f000000-0000-4000-8000-0000000000a1',
      '5f000000-0000-4000-8000-0000000000a3', 'New', 'employee');
    raise exception 'Staff of a two-branch shop were added without a branch';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.staff_admin_add('5f000000-0000-4000-8000-0000000000a1',
      '5f000000-0000-4000-8000-0000000000a3', 'New', 'employee', gen_random_uuid());
    raise exception 'Staff were put in a branch of another shop';
  exception when invalid_parameter_value then null;
  end;
  perform public.staff_admin_add('5f000000-0000-4000-8000-0000000000a1',
    '5f000000-0000-4000-8000-0000000000a3', 'New', 'employee', '5f000000-1111-4000-8000-0000000000a2');
  if (select branch_id from public.staff_profiles where user_id = '5f000000-0000-4000-8000-0000000000a3')
      <> '5f000000-1111-4000-8000-0000000000a2' then
    raise exception 'The chosen branch was not saved';
  end if;
end $$;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"5f000000-0000-4000-8000-0000000000a1"}', true);
do $$
begin
  begin
    perform public.save_staff('5f000000-0000-4000-8000-0000000000a3', 'New', 'employee', true, null);
    raise exception 'An owner left staff of a two-branch shop without a branch';
  exception when invalid_parameter_value then null;
  end;
  -- Made an owner: sees every branch.
  perform public.save_staff('5f000000-0000-4000-8000-0000000000a3', 'New', 'manager', true, null);
  if (select branch_id from public.staff_profiles where user_id = '5f000000-0000-4000-8000-0000000000a3') is not null then
    raise exception 'An owner was tied to one branch';
  end if;
end $$;

-- 5. A new order's pickup cannot be in the past.
do $$
begin
  begin
    perform public.save_order(gen_random_uuid(), null, 'Past', null, now() - interval '3 days', null,
      '[{"id":-5101,"quantity":1}]', '[]', null, 150, null, '5f000000-1111-4000-8000-0000000000a1');
    raise exception 'A pickup time in the past was accepted';
  exception when invalid_parameter_value then null;
  end;
end $$;

-- 4. A payment dated earlier is never before the order.
do $$
begin
  perform set_config('test.early', public.save_order(gen_random_uuid(), null, 'Early', null, null, null,
    '[{"id":-5101,"quantity":1}]', '[]', null, 150, null, '5f000000-1111-4000-8000-0000000000a1',
    null, null, ((now() at time zone 'Asia/Manila')::date - 1))::text, true);
end $$;
-- Make the order late in its day, so the payment's time of day would fall before it.
reset role;
update public.orders
set created_at = (((now() at time zone 'Asia/Manila')::date - 1) + time '23:59') at time zone 'Asia/Manila'
where id = current_setting('test.early')::uuid;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"5f000000-0000-4000-8000-0000000000a1"}', true);
do $$
declare
  oid uuid := current_setting('test.early')::uuid;
begin
  perform public.record_order_payment(oid, gen_random_uuid(), 'cash', 150, ((now() at time zone 'Asia/Manila')::date - 1));
  if (select recorded_at from public.order_payments where order_id = oid)
      < (select created_at from public.orders where id = oid) then
    raise exception 'A payment was dated before its order';
  end if;
end $$;

-- 3. Undo Ready (before the text goes out) and Undo Released (within 15 minutes).
select set_config('request.jwt.claims', '{"sub":"5f000000-0000-4000-8000-0000000000a2"}', true);
do $$
declare
  oid uuid;
begin
  oid := public.save_order(gen_random_uuid(), null, 'Ready', '09171234567', null, null,
    '[{"id":-5101,"quantity":1}]', '[]', 'cash', 150, null);
  perform public.advance_order(oid, 'done');
  if not exists (select 1 from public.sms_messages where order_id = oid and status = 'queued') then
    raise exception 'Ready did not queue the text';
  end if;
  perform public.advance_order(oid, 'pending');
  if (select status from public.orders where id = oid) <> 'pending'
      or exists (select 1 from public.sms_messages where order_id = oid) then
    raise exception 'Undo Ready did not put the order back and cancel the text';
  end if;
  perform public.advance_order(oid, 'done');
  if not exists (select 1 from public.sms_messages where order_id = oid and status = 'queued') then
    raise exception 'Ready again did not queue the text again';
  end if;
  perform set_config('test.ready', oid::text, true);

  perform public.advance_order(oid, 'released');
  perform public.advance_order(oid, 'done');
  if (select status from public.orders where id = oid) <> 'done' then
    raise exception 'Undo Released did not put the order back';
  end if;
end $$;

reset role;
update public.sms_messages set status = 'sent' where order_id = current_setting('test.ready')::uuid;
update public.order_audit set recorded_at = now() - interval '1 hour'
where order_id = current_setting('test.ready')::uuid;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"5f000000-0000-4000-8000-0000000000a2"}', true);
do $$
declare
  oid uuid := current_setting('test.ready')::uuid;
begin
  begin
    perform public.advance_order(oid, 'pending');
    raise exception 'Ready was undone after the text went out';
  exception when invalid_parameter_value then null;
  end;
  perform public.advance_order(oid, 'released');
end $$;

reset role;
update public.order_audit set recorded_at = now() - interval '1 hour'
where order_id = current_setting('test.ready')::uuid and action = 'released';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"5f000000-0000-4000-8000-0000000000a2"}', true);
do $$
begin
  begin
    perform public.advance_order(current_setting('test.ready')::uuid, 'done');
    raise exception 'Released was undone after 15 minutes';
  exception when invalid_parameter_value then null;
  end;
end $$;

-- 2. Deleting keeps a record; counted cash cannot be deleted.
select set_config('request.jwt.claims', '{"sub":"5f000000-0000-4000-8000-0000000000a2"}', true);
do $$
begin
  perform set_config('test.open', public.save_order(gen_random_uuid(), null, 'Open', null, null, null,
    '[{"id":-5101,"quantity":1}]', '[]', 'cash', 150, null)::text, true);
  perform set_config('test.counted', public.save_order(gen_random_uuid(), null, 'Counted', null, null, null,
    '[{"id":-5101,"quantity":1}]', '[]', 'cash', 150, null)::text, true);
end $$;

select set_config('request.jwt.claims', '{"sub":"5f000000-0000-4000-8000-0000000000a1"}', true);
do $$
begin
  perform public.delete_order(current_setting('test.open')::uuid, 'Entered twice');
  perform 1 from public.deleted_orders
  where order_id = current_setting('test.open')::uuid and reason = 'Entered twice' and paid_amount = 150
    and jsonb_array_length(snapshot->'payments') = 1;
  if not found then raise exception 'The deleted order left no record'; end if;
end $$;

reset role;
update public.cash_shifts set closed_at = now(), counted = 0
where shop_id = '5f000000-0000-4000-8000-00000000000a' and closed_at is null;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"5f000000-0000-4000-8000-0000000000a1"}', true);
do $$
begin
  begin
    perform public.delete_order(current_setting('test.counted')::uuid, 'Mistake');
    raise exception 'An order whose cash was counted was deleted';
  exception when invalid_parameter_value then null;
  end;
end $$;

-- Staff never see deleted orders.
select set_config('request.jwt.claims', '{"sub":"5f000000-0000-4000-8000-0000000000a2"}', true);
do $$
begin
  if exists (select 1 from public.deleted_orders) then
    raise exception 'Staff can see deleted orders';
  end if;
end $$;

rollback;
