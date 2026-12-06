-- Run with psql as the database owner on a disposable database after all migrations.
-- Checks that orders link to customers by phone (in any format) or by name without a phone,
-- that each customer's totals stay right, and that shops cannot see each other's customers.
-- Rolls back its fixture rows.
begin;

insert into auth.users (id, email) values
  ('c1000000-0000-4000-8000-0000000000c1', 'cust-owner-a@example.test'),
  ('c2000000-0000-4000-8000-0000000000c2', 'cust-staff-a@example.test'),
  ('c3000000-0000-4000-8000-0000000000c3', 'cust-owner-b@example.test');
insert into public.shops (id, name) values
  ('cccccccc-0000-4000-8000-0000000000c1', 'Customer Shop A'),
  ('cccccccc-0000-4000-8000-0000000000c2', 'Customer Shop B');
insert into public.branches (id, shop_id, name) values
  ('cccccccc-1111-4000-8000-0000000000c1', 'cccccccc-0000-4000-8000-0000000000c1', 'Main'),
  ('cccccccc-1111-4000-8000-0000000000c2', 'cccccccc-0000-4000-8000-0000000000c2', 'Main');
insert into public.staff_profiles (user_id, shop_id, branch_id, display_name, role, must_change_password) values
  ('c1000000-0000-4000-8000-0000000000c1', 'cccccccc-0000-4000-8000-0000000000c1', null, 'Cust Owner A', 'manager', false),
  ('c2000000-0000-4000-8000-0000000000c2', 'cccccccc-0000-4000-8000-0000000000c1',
    'cccccccc-1111-4000-8000-0000000000c1', 'Cust Staff A', 'employee', false),
  ('c3000000-0000-4000-8000-0000000000c3', 'cccccccc-0000-4000-8000-0000000000c2', null, 'Cust Owner B', 'manager', false);

-- Orders as save_order writes them: the same phone in three formats, and a name without a phone.
insert into public.orders (shop_id, branch_id, order_number, customer_name, customer_phone, subtotal, total, created_by, status) values
  ('cccccccc-0000-4000-8000-0000000000c1', 'cccccccc-1111-4000-8000-0000000000c1', 'T-1', 'Ana Cruz', '0917 123 4567', 300, 300, 'c2000000-0000-4000-8000-0000000000c2', 'released'),
  ('cccccccc-0000-4000-8000-0000000000c1', 'cccccccc-1111-4000-8000-0000000000c1', 'T-2', 'Ana C.', '+63 917 123 4567', 200, 200, 'c2000000-0000-4000-8000-0000000000c2', 'pending'),
  ('cccccccc-0000-4000-8000-0000000000c1', 'cccccccc-1111-4000-8000-0000000000c1', 'T-3', 'ana', '9171234567', 500, 500, 'c2000000-0000-4000-8000-0000000000c2', 'cancelled'),
  ('cccccccc-0000-4000-8000-0000000000c1', 'cccccccc-1111-4000-8000-0000000000c1', 'T-4', 'Lolo  Ben', null, 150, 150, 'c2000000-0000-4000-8000-0000000000c2', 'pending'),
  ('cccccccc-0000-4000-8000-0000000000c1', 'cccccccc-1111-4000-8000-0000000000c1', 'T-5', 'lolo ben', '', 150, 150, 'c2000000-0000-4000-8000-0000000000c2', 'pending'),
  ('cccccccc-0000-4000-8000-0000000000c2', 'cccccccc-1111-4000-8000-0000000000c2', 'T-6', 'Ana Cruz', '09171234567', 100, 100, 'c3000000-0000-4000-8000-0000000000c3', 'pending');

do $$
declare
  ana record;
  ben record;
begin
  if exists (select 1 from public.orders where order_number like 'T-%' and customer_id is null) then
    raise exception 'Every order should be linked to a customer.';
  end if;
  select * into ana from public.customers where shop_id = 'cccccccc-0000-4000-8000-0000000000c1' and phone_key = '09171234567';
  if ana.order_count <> 2 or ana.total_spent <> 500 or ana.name <> 'Ana Cruz' then
    raise exception 'Ana should have 2 orders worth 500 (voided order left out), got % / %', ana.order_count, ana.total_spent;
  end if;
  if (select count(distinct customer_id) from public.orders where order_number in ('T-1', 'T-2', 'T-3')) <> 1 then
    raise exception 'The same phone in different formats should be one customer.';
  end if;
  select * into ben from public.customers where shop_id = 'cccccccc-0000-4000-8000-0000000000c1' and name_key = 'lolo ben';
  if ben.order_count <> 2 or ben.phone is not null then
    raise exception 'Orders without a phone should link by name.';
  end if;
  if (select count(*) from public.customers where shop_id = 'cccccccc-0000-4000-8000-0000000000c2') <> 1 then
    raise exception 'Shop B should have its own Ana.';
  end if;

  -- Voiding and repricing keep the totals right.
  update public.orders set status = 'cancelled' where order_number = 'T-2';
  update public.orders set subtotal = 350, total = 350 where order_number = 'T-1';
  select * into ana from public.customers where id = ana.id;
  if ana.order_count <> 1 or ana.total_spent <> 350 then
    raise exception 'Totals should follow voids and price changes, got % / %', ana.order_count, ana.total_spent;
  end if;

  -- Changing an order's phone moves it to the other customer.
  update public.orders set customer_phone = '0918 000 0000', customer_name = 'Ana Cruz' where order_number = 'T-1';
  select * into ana from public.customers where id = ana.id;
  if ana.order_count <> 0 or not exists (select 1 from public.customers where phone_key = '09180000000') then
    raise exception 'An order whose phone changes should move to that phone''s customer.';
  end if;
end;
$$;

create temporary table saved (id uuid) on commit drop;
grant all on saved to authenticated;
set local role authenticated;

-- Staff can add a regular and see their own shop's customers only.
select set_config('request.jwt.claims', '{"sub":"c2000000-0000-4000-8000-0000000000c2"}', true);
insert into saved select public.save_customer(null, '  Carla   Santos ', '0920 555 1234', 'Prefers unscented');
do $$
begin
  if (select name from public.customers where id = (select id from saved)) <> 'Carla Santos' then
    raise exception 'Name should be tidied.';
  end if;
  if exists (select 1 from public.customers where shop_id <> 'cccccccc-0000-4000-8000-0000000000c1') then
    raise exception 'Staff must not see another shop''s customers.';
  end if;
  begin
    perform public.save_customer(null, 'Someone Else', '+639205551234');
    raise exception 'A second customer with the same phone should be refused.';
  exception when sqlstate '22023' then null;
  end;
  begin
    perform public.save_customer(null, 'LOLO BEN', null);
    raise exception 'A second customer with the same name and no phone should be refused.';
  exception when sqlstate '22023' then null;
  end;
  begin
    perform public.delete_customer((select id from saved));
    raise exception 'Staff must not delete customers.';
  exception when sqlstate '42501' then null;
  end;
end;
$$;

-- An order typed with the saved customer's phone links to them.
reset role;
insert into public.orders (shop_id, branch_id, order_number, customer_name, customer_phone, subtotal, total, created_by) values
  ('cccccccc-0000-4000-8000-0000000000c1', 'cccccccc-1111-4000-8000-0000000000c1', 'T-7', 'Carla Santos', '09205551234', 400, 400, 'c2000000-0000-4000-8000-0000000000c2');
do $$
begin
  if (select customer_id from public.orders where order_number = 'T-7') <> (select id from saved)
      or (select order_count from public.customers where id = (select id from saved)) <> 1 then
    raise exception 'A new order should link to the saved customer and count.';
  end if;
end;
$$;
set local role authenticated;

-- Owners can delete a customer only while they have no orders; other shops cannot touch it.
select set_config('request.jwt.claims', '{"sub":"c3000000-0000-4000-8000-0000000000c3"}', true);
do $$
begin
  begin
    perform public.save_customer((select id from saved), 'Hijack', null);
    raise exception 'Another shop must not change this customer.';
  exception when sqlstate 'P0002' then null;
  end;
end;
$$;
select set_config('request.jwt.claims', '{"sub":"c1000000-0000-4000-8000-0000000000c1"}', true);
do $$
begin
  begin
    perform public.delete_customer((select id from saved));
    raise exception 'A customer with orders must stay.';
  exception when sqlstate '22023' then null;
  end;
end;
$$;
select public.delete_customer(public.save_customer(null, 'Added By Mistake', null));

-- Nobody writes the table directly.
do $$
begin
  begin
    insert into public.customers (shop_id, name) values ('cccccccc-0000-4000-8000-0000000000c1', 'Direct');
    raise exception 'Direct inserts must be refused.';
  exception when insufficient_privilege then null;
  end;
end;
$$;

rollback;
