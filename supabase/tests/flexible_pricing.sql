-- Run with psql as the database owner on a disposable database after all migrations.
-- Checks per-kilo pricing and custom prices. The transaction rolls back its fixture rows.
begin;

insert into auth.users (id, email) values
  ('f1000000-0000-4000-8000-0000000000f1', 'owner-f@example.test');
insert into public.shops (id, name) values ('ffffffff-0000-4000-8000-00000000000f', 'Pricing Shop');
insert into public.branches (id, shop_id, name) values
  ('ffffffff-1111-4000-8000-0000000000f1', 'ffffffff-0000-4000-8000-00000000000f', 'Main');
insert into public.staff_profiles (user_id, shop_id, display_name, role, must_change_password) values
  ('f1000000-0000-4000-8000-0000000000f1', 'ffffffff-0000-4000-8000-00000000000f', 'Owner F', 'manager', false);
insert into public.services (id, shop_id, name, price, pricing, minimum_kg) values
  (-3001, 'ffffffff-0000-4000-8000-00000000000f', 'Wash per kg', 35, 'per_kg', 5),
  (-3002, 'ffffffff-0000-4000-8000-00000000000f', 'Comforter', 150, 'fixed', null);
insert into public.addons (id, shop_id, name, price) values
  (-3101, 'ffffffff-0000-4000-8000-00000000000f', 'Detergent', 20);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f1000000-0000-4000-8000-0000000000f1","email":"owner-f@example.test"}', true);

do $$
declare
  oid uuid;
  line record;
begin
  -- 6.5 kg at 35/kg = 227.50, plus a comforter and detergent.
  oid := public.save_order(gen_random_uuid(), null, 'By weight', null, null, null,
    '[{"id":-3001,"quantity":6.5},{"id":-3002,"quantity":1}]', '[{"id":-3101,"quantity":1}]', null, 397.50, null);
  select * into line from public.order_items where order_items.order_id = oid and service_id = -3001;
  if line.quantity <> 6.5 or line.pricing <> 'per_kg' or line.weight_kg is not null then
    raise exception 'Per-kilo line was not saved as 6.5 kg: %', row_to_json(line);
  end if;
  if (select total from public.orders where id = oid) <> 397.50 then
    raise exception 'Per-kilo order total is wrong';
  end if;

  -- 3.2 kg is charged as the 5 kg minimum and keeps the scale weight.
  oid := public.save_order(gen_random_uuid(), null, 'Light load', null, null, null,
    '[{"id":-3001,"quantity":3.2}]', '[]', null, 175, null);
  select * into line from public.order_items where order_items.order_id = oid;
  if line.quantity <> 5 or line.weight_kg <> 3.2 then
    raise exception 'Minimum charge was not applied: %', row_to_json(line);
  end if;

  -- A fixed-price service cannot take a fractional quantity.
  begin
    perform public.save_order(gen_random_uuid(), null, 'Half comforter', null, null, null,
      '[{"id":-3002,"quantity":1.5}]', '[]', null, 225, null);
    raise exception 'A fixed-price service accepted a fractional quantity';
  exception when invalid_parameter_value then null;
  end;

  -- Discount: regular 150, charged 120, with a reason.
  oid := public.save_order(gen_random_uuid(), null, 'Suki', null, null, null,
    '[{"id":-3002,"quantity":1}]', '[]', null, 150, null, null, 120, 'Suki / regular');
  if not exists (select 1 from public.orders where id = oid and subtotal = 150 and total = 120
      and discount_reason = 'Suki / regular' and not payment_status) then
    raise exception 'Discounted order was not saved with its regular price and reason';
  end if;
  if not exists (select 1 from public.order_audit a where a.order_id = oid
      and action = 'created' and reason = 'Suki / regular') then
    raise exception 'The discount reason is missing from the activity log';
  end if;
  perform public.record_order_payment(oid, gen_random_uuid(), 'cash', 120);

  -- A custom price needs a reason, must be lower than the regular price, and cannot be negative.
  begin
    perform public.save_order(gen_random_uuid(), null, 'No reason', null, null, null,
      '[{"id":-3002,"quantity":1}]', '[]', null, 150, null, null, 100, null);
    raise exception 'A custom price was accepted without a reason';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.save_order(gen_random_uuid(), null, 'Overcharge', null, null, null,
      '[{"id":-3002,"quantity":1}]', '[]', null, 150, null, null, 200, 'Other');
    raise exception 'A custom price above the regular price was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.save_order(gen_random_uuid(), null, 'Negative', null, null, null,
      '[{"id":-3002,"quantity":1}]', '[]', null, 150, null, null, -1, 'Other');
    raise exception 'A negative custom price was accepted';
  exception when invalid_parameter_value then null;
  end;

  -- Free order: counts as paid, refuses a payment, and can be released.
  oid := public.save_order(gen_random_uuid(), null, 'Family', null, null, null,
    '[{"id":-3002,"quantity":1}]', '[]', null, 150, null, null, 0, 'Family or friend');
  if not (select payment_status from public.orders where id = oid) then
    raise exception 'A free order was not marked paid';
  end if;
  begin
    perform public.save_order(gen_random_uuid(), null, 'Free with cash', null, null, null,
      '[{"id":-3002,"quantity":1}]', '[]', 'cash', 150, null, null, 0, 'Family or friend');
    raise exception 'A free order accepted a payment';
  exception when invalid_parameter_value then null;
  end;
  perform public.advance_order(oid, 'done');
  perform public.advance_order(oid, 'released');
  if (select status from public.orders where id = oid) <> 'released' then
    raise exception 'A free order could not be released';
  end if;

  -- A free order can still be edited back to a charged order, which makes it unpaid again.
  oid := public.save_order(gen_random_uuid(), null, 'Changed mind', null, null, null,
    '[{"id":-3002,"quantity":1}]', '[]', null, 150, null, null, 0, 'Promo');
  perform public.save_order(gen_random_uuid(), oid, 'Changed mind', null, null, null,
    '[{"id":-3002,"quantity":1}]', '[]', null, 150,
    (select updated_at from public.orders where id = oid));
  if exists (select 1 from public.orders where id = oid and (payment_status or total <> 150 or discount_reason is not null)) then
    raise exception 'Editing a free order back to full price did not make it unpaid';
  end if;

  -- A free order can be voided.
  oid := public.save_order(gen_random_uuid(), null, 'Void me', null, null, null,
    '[{"id":-3002,"quantity":1}]', '[]', null, 150, null, null, 0, 'Other');
  perform public.void_order(oid, 'Entered by mistake');
  if (select status from public.orders where id = oid) <> 'cancelled' then
    raise exception 'A free order could not be voided';
  end if;
end;
$$;

rollback;
