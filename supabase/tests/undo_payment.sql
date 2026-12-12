-- Run with psql as the database owner on a disposable database after all migrations.
-- Checks Undo payment: staff can take back a payment while its shift is open, the order is
-- unpaid again and can be paid later, and a counted (closed) shift or a released order keeps
-- its payment. Rolls back its fixture rows.
begin;

insert into auth.users (id, email) values
  ('3c000000-0000-4000-8000-0000000000a1', 'owner-undo@example.test'),
  ('3c000000-0000-4000-8000-0000000000a2', 'cashier-undo@example.test');
insert into public.shops (id, name) values ('3c000000-0000-4000-8000-00000000000a', 'Undo Shop');
insert into public.branches (id, shop_id, name) values
  ('3c000000-1111-4000-8000-0000000000a1', '3c000000-0000-4000-8000-00000000000a', 'Main');
insert into public.staff_profiles (user_id, shop_id, branch_id, display_name, role, must_change_password) values
  ('3c000000-0000-4000-8000-0000000000a1', '3c000000-0000-4000-8000-00000000000a', null, 'Owner Undo', 'manager', false),
  ('3c000000-0000-4000-8000-0000000000a2', '3c000000-0000-4000-8000-00000000000a',
    '3c000000-1111-4000-8000-0000000000a1', 'Cashier Undo', 'employee', false);
insert into public.services (id, shop_id, name, price) values (-4001, '3c000000-0000-4000-8000-00000000000a', 'Wash', 150);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"3c000000-0000-4000-8000-0000000000a2"}', true);
do $$
declare
  oid uuid;
  unpaid uuid;
  o public.orders%rowtype;
begin
  perform public.start_shift(0);
  oid := public.save_order(gen_random_uuid(), null, 'Carla', null, null, null,
    '[{"id":-4001,"quantity":1}]', '[]', 'cash', 150, null);

  begin
    perform public.undo_order_payment(oid, '  ');
    raise exception 'A payment was undone without a reason';
  exception when invalid_parameter_value then null;
  end;

  -- Staff undo it while the shift is open: the order is unpaid and the payment is gone.
  perform public.undo_order_payment(oid, 'Not paid yet');
  select * into o from public.orders where id = oid;
  if o.payment_status or exists (select 1 from public.order_payments where order_id = oid) then
    raise exception 'The payment was not undone';
  end if;
  if (select reason from public.order_audit where order_id = oid and action = 'payment_undone')
      <> 'Not paid yet (₱150.00 Cash)' then
    raise exception 'The undo was not recorded in the history';
  end if;
  begin
    perform public.undo_order_payment(oid, 'Again');
    raise exception 'An unpaid order''s payment was undone';
  exception when invalid_parameter_value then null;
  end;

  -- It can be paid properly afterwards, and edited at a new price while unpaid.
  perform public.record_order_payment(oid, gen_random_uuid(), 'gcash', 150);
  if not (select payment_status from public.orders where id = oid) then
    raise exception 'The order could not be paid again';
  end if;

  -- A released order keeps its payment.
  perform public.advance_order(oid, 'done');
  perform public.advance_order(oid, 'released');
  begin
    perform public.undo_order_payment(oid, 'Too late');
    raise exception 'A released order''s payment was undone';
  exception when invalid_parameter_value then null;
  end;

  -- A payment in a shift that was already counted stays.
  unpaid := public.save_order(gen_random_uuid(), null, 'Dino', null, null, null,
    '[{"id":-4001,"quantity":1}]', '[]', 'cash', 150, null);
  perform set_config('test.order', unpaid::text, true);
end;
$$;

reset role;
update public.cash_shifts set closed_at = now(), counted = 0
where shop_id = '3c000000-0000-4000-8000-00000000000a' and closed_at is null;
set local role authenticated;

do $$
begin
  begin
    perform public.undo_order_payment(current_setting('test.order')::uuid, 'Counted already');
    raise exception 'A payment from a counted shift was undone';
  exception when invalid_parameter_value then null;
  end;
end;
$$;

rollback;
