-- Run with psql as the database owner on a disposable database after all migrations.
-- Checks that managers edit their own shop's prices and discount settings, and nobody else can.
-- The transaction rolls back its fixture rows.
begin;

insert into auth.users (id, email) values
  ('e1000000-0000-4000-8000-0000000000e1', 'owner-e@example.test'),
  ('e2000000-0000-4000-8000-0000000000e2', 'cashier-e@example.test'),
  ('d1000000-0000-4000-8000-0000000000d1', 'owner-d@example.test');
insert into public.shops (id, name) values
  ('eeeeeeee-0000-4000-8000-00000000000e', 'Edit Shop'),
  ('dddddddd-0000-4000-8000-00000000000d', 'Other Shop');
insert into public.branches (id, shop_id, name) values
  ('eeeeeeee-1111-4000-8000-0000000000e1', 'eeeeeeee-0000-4000-8000-00000000000e', 'Main'),
  ('dddddddd-1111-4000-8000-0000000000d1', 'dddddddd-0000-4000-8000-00000000000d', 'Main');
insert into public.staff_profiles (user_id, shop_id, branch_id, display_name, role, must_change_password) values
  ('e1000000-0000-4000-8000-0000000000e1', 'eeeeeeee-0000-4000-8000-00000000000e', null, 'Owner E', 'manager', false),
  ('e2000000-0000-4000-8000-0000000000e2', 'eeeeeeee-0000-4000-8000-00000000000e',
    'eeeeeeee-1111-4000-8000-0000000000e1', 'Cashier E', 'employee', false),
  ('d1000000-0000-4000-8000-0000000000d1', 'dddddddd-0000-4000-8000-00000000000d', null, 'Owner D', 'manager', false);

set local role authenticated;

-- Owner of Edit Shop
select set_config('request.jwt.claims', '{"sub":"e1000000-0000-4000-8000-0000000000e1"}', true);
do $$
declare
  wash bigint;
  dry bigint;
  fold bigint;
  soap bigint;
  oid uuid;
begin
  wash := public.save_service(null, ' Wash ', 60, 'fixed', null, true);
  dry := public.save_service(null, 'Dry', 60, 'fixed', null, true);
  fold := public.save_service(null, 'Fold', 30, 'fixed', null, true);
  soap := public.save_addon(null, 'Detergent', 20, true);
  perform set_config('test.wash', wash::text, true);
  perform set_config('test.fold', fold::text, true);

  if (select name from public.services where id = wash) <> 'Wash' then
    raise exception 'Service name was not trimmed';
  end if;
  if (select array_agg(name order by sort_order) from public.services where shop_id = 'eeeeeeee-0000-4000-8000-00000000000e')
      <> '{Wash,Dry,Fold}' then
    raise exception 'New services are not added at the end';
  end if;

  -- Edit: price change and switch to per kilo with a minimum.
  perform public.save_service(wash, 'Wash', 35, 'per_kg', 5, true);
  if not exists (select 1 from public.services where id = wash and price = 35 and pricing = 'per_kg' and minimum_kg = 5) then
    raise exception 'Service edit was not saved';
  end if;

  -- Invalid values are refused.
  begin
    perform public.save_service(null, 'Bad', 0, 'fixed', null, true);
    raise exception 'A zero price was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.save_service(null, 'Bad min', 60, 'fixed', 5, true);
    raise exception 'A minimum weight was accepted on a fixed-price service';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.save_service(null, 'dry', 50, 'fixed', null, true);
    raise exception 'A duplicate name (different case) was accepted';
  exception when invalid_parameter_value then null;
  end;

  -- Reorder: move Fold up twice, then up again at the top (no change).
  perform public.move_catalog_item('service', fold, -1);
  perform public.move_catalog_item('service', fold, -1);
  perform public.move_catalog_item('service', fold, -1);
  if (select array_agg(name order by sort_order) from public.services where shop_id = 'eeeeeeee-0000-4000-8000-00000000000e')
      <> '{Fold,Wash,Dry}' then
    raise exception 'Moving a service up did not reorder it: %',
      (select array_agg(name order by sort_order) from public.services where shop_id = 'eeeeeeee-0000-4000-8000-00000000000e');
  end if;

  -- Drag-and-drop order: the whole list in one call.
  perform public.reorder_catalog('service', array[dry, fold, wash]);
  if (select array_agg(name order by sort_order) from public.services where shop_id = 'eeeeeeee-0000-4000-8000-00000000000e')
      <> '{Dry,Fold,Wash}' then
    raise exception 'reorder_catalog did not save the new order';
  end if;
  begin
    perform public.reorder_catalog('service', array[dry, fold]);
    raise exception 'reorder_catalog accepted a list missing an item';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.reorder_catalog('service', array[dry, fold, wash, wash]);
    raise exception 'reorder_catalog accepted a list with an item twice';
  exception when invalid_parameter_value then null;
  end;
  perform public.reorder_catalog('service', array[fold, wash, dry]);

  -- Hide: still listed, not active.
  perform public.save_service(dry, 'Dry', 60, 'fixed', null, false);
  if (select is_active from public.services where id = dry) then
    raise exception 'Hiding a service did not work';
  end if;

  -- An order with Fold, before it is deleted.
  oid := public.save_order(gen_random_uuid(), null, 'Before delete', null, null, null,
    jsonb_build_array(jsonb_build_object('id', fold, 'quantity', 1)), '[]', null, 30, null);

  -- Delete needs the exact name.
  begin
    perform public.delete_catalog_item('service', fold, 'fold');
    raise exception 'Delete accepted a name that does not match';
  exception when invalid_parameter_value then null;
  end;
  perform public.delete_catalog_item('service', fold, 'Fold');
  if not exists (select 1 from public.services where id = fold and deleted_at is not null and not is_active) then
    raise exception 'Delete did not soft-delete the service';
  end if;
  if not exists (select 1 from public.order_items oi where oi.order_id = oid and oi.service_name = 'Fold') then
    raise exception 'Deleting a service removed it from a past order';
  end if;

  -- The deleted service cannot go on a new order, and its name can be used again.
  begin
    perform public.save_order(gen_random_uuid(), null, 'After delete', null, null, null,
      jsonb_build_array(jsonb_build_object('id', fold, 'quantity', 1)), '[]', null, 30, null);
    raise exception 'A deleted service went on a new order';
  exception when invalid_parameter_value then null;
  end;
  perform public.save_service(null, 'Fold', 35, 'fixed', null, true);

  -- Add-ons: edit and delete.
  perform public.save_addon(soap, 'Detergent', 25, true);
  perform public.delete_catalog_item('addon', soap, 'Detergent');
  if not exists (select 1 from public.addons where id = soap and price = 25 and deleted_at is not null) then
    raise exception 'Add-on edit or delete did not work';
  end if;

  -- Discount settings: cleaned up and saved.
  perform public.save_discount_settings('{15,5,15}', '{" Senior ","Suki / regular","", "Senior"}', true);
  if not exists (select 1 from public.shops where id = 'eeeeeeee-0000-4000-8000-00000000000e'
      and discount_percents = '{5,15}' and discount_reasons = '{Senior,"Suki / regular"}' and discounts_managers_only) then
    raise exception 'Discount settings were not cleaned and saved: %',
      (select row(discount_percents, discount_reasons, discounts_managers_only) from public.shops where id = 'eeeeeeee-0000-4000-8000-00000000000e');
  end if;
  begin
    perform public.save_discount_settings('{100}', '{}', false);
    raise exception 'A 100%% quick discount was accepted';
  exception when invalid_parameter_value then null;
  end;

  -- The manager can still give a discount.
  oid := public.save_order(gen_random_uuid(), null, 'Owner discount', null, null, null,
    jsonb_build_array(jsonb_build_object('id', (select id from public.services where shop_id = 'eeeeeeee-0000-4000-8000-00000000000e' and name = 'Fold' and deleted_at is null), 'quantity', 1)),
    '[]', null, 35, null, null, 30, 'Senior');
  perform set_config('test.discounted', oid::text, true);
end;
$$;

-- Cashier of Edit Shop: cannot edit prices or give discounts in a managers-only shop.
select set_config('request.jwt.claims', '{"sub":"e2000000-0000-4000-8000-0000000000e2"}', true);
do $$
declare
  fold bigint := (select id from public.services where shop_id = 'eeeeeeee-0000-4000-8000-00000000000e' and name = 'Fold' and deleted_at is null);
  discounted uuid := current_setting('test.discounted')::uuid;
begin
  begin
    perform public.save_service(null, 'Cashier service', 10, 'fixed', null, true);
    raise exception 'A cashier added a service';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.move_catalog_item('service', fold, 1);
    raise exception 'A cashier reordered services';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.reorder_catalog('service', (select array_agg(id) from public.services
      where shop_id = 'eeeeeeee-0000-4000-8000-00000000000e' and deleted_at is null));
    raise exception 'A cashier reordered services by drag';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.save_discount_settings('{50}', '{}', false);
    raise exception 'A cashier changed discount settings';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.save_order(gen_random_uuid(), null, 'Cashier discount', null, null, null,
      jsonb_build_array(jsonb_build_object('id', fold, 'quantity', 1)), '[]', null, 35, null, null, 0, 'Senior');
    raise exception 'A cashier gave a discount in a managers-only shop';
  exception when insufficient_privilege then null;
  end;

  -- Nor change an order at all: only owners edit orders.
  begin
    perform public.save_order(gen_random_uuid(), discounted, 'Owner discount, new phone', '0917 000 0000', null, null,
      jsonb_build_array(jsonb_build_object('id', fold, 'quantity', 1)), '[]', null, 35,
      (select updated_at from public.orders where id = discounted), null, 30, 'Senior');
    raise exception 'A cashier edited an order';
  exception when insufficient_privilege then null;
  end;
end;
$$;

-- Owner of another shop: cannot touch Edit Shop's prices.
select set_config('request.jwt.claims', '{"sub":"d1000000-0000-4000-8000-0000000000d1"}', true);
do $$
begin
  begin
    perform public.save_service(current_setting('test.wash')::bigint, 'Hijacked', 1, 'fixed', null, true);
    raise exception 'Another shop edited this shop''s service';
  exception when no_data_found then null;
  end;
  begin
    perform public.delete_catalog_item('service', current_setting('test.wash')::bigint, 'Wash');
    raise exception 'Another shop deleted this shop''s service';
  exception when no_data_found then null;
  end;
  begin
    perform public.reorder_catalog('service', array[current_setting('test.wash')::bigint]);
    raise exception 'Another shop reordered this shop''s services';
  exception when invalid_parameter_value then null;
  end;
end;
$$;

reset role;
do $$
begin
  if exists (select 1 from public.services where name in ('Hijacked', 'Cashier service')) then
    raise exception 'A refused change was saved anyway';
  end if;
  if (select customer_phone from public.orders where id = current_setting('test.discounted')::uuid) = '0917 000 0000' then
    raise exception 'The cashier''s refused edit was saved anyway';
  end if;
end;
$$;

rollback;
