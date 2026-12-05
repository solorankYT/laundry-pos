# Admin queries

Ready-to-run SQL for everyday changes that the app does not have screens for yet: adding shops, staff and prices, fixing accounts, and checking on a shop.

Most of this is now on your own **Tenants** and **Plans** pages in the app (see the README section "Your admin pages"): adding shops with their owner, branches, staff, suspending a shop, text limits and sender names, and tracking who has paid. Use these queries for what those pages do not cover, or when you cannot sign in.

## How to use these

1. Open the Supabase dashboard for the project, then **SQL Editor → New query**.
2. Copy **one** query, change the values listed under **What to change**, and click **Run**.
3. Read the result at the bottom. "Success. No rows returned" is normal for changes. An error means nothing was changed; read it, fix the value, and run again.

Rules that apply to every query:

- Text values go inside single quotes: `'Sunshine Laundry'`. If a value has an apostrophe, type it twice: `'Aling Nena''s Laundry'`.
- Shop, branch and service names must match **exactly**, including capital letters and spaces. Use the [find queries](#1-find-things) to see the exact names.
- Shops are looked up by name. If two shops ever share a name, these queries stop with "more than one row returned" instead of changing the wrong shop. Rename one of them first.
- Changes take effect immediately. Staff may need to refresh the app to see them.
- Queries marked **Careful** change who can sign in or what customers pay. Double-check the values before running.

Contents:

1. [Find things](#1-find-things)
2. [Set up a shop](#2-set-up-a-shop)
3. [Staff accounts](#3-staff-accounts)
4. [Prices and services](#4-prices-and-services)
5. [Billing your clients](#5-billing-your-clients)
6. [Checking on a shop](#6-checking-on-a-shop)
7. [Troubleshooting](#7-troubleshooting)
8. [Text messages (SMS)](#8-text-messages-sms)

---

## 1. Find things

These only read data. They never change anything.

### 1.1 List all shops

**Used for:** seeing every client shop, whether it is active, and how many branches and staff it has.
**What to change:** nothing.

```sql
select s.name as shop,
  s.active,
  (select count(*) from public.branches b where b.shop_id = s.id) as branches,
  (select count(*) from public.staff_profiles p where p.shop_id = s.id and p.active) as active_staff,
  s.created_at::date as since,
  s.id as shop_id
from public.shops s
order by s.name;
```

### 1.2 List a shop's staff

**Used for:** seeing who can sign in to a shop, their email, role and branch.
**What to change:** `'Sunshine Laundry'` → the shop name.

```sql
select p.display_name,
  u.email,
  case p.role when 'manager' then 'Manager' else 'Cashier' end as role,
  coalesce(b.name, 'All branches') as branch,
  p.active as can_sign_in,
  p.must_change_password
from public.staff_profiles p
join public.shops s on s.id = p.shop_id
join auth.users u on u.id = p.user_id
left join public.branches b on b.id = p.branch_id
where s.name = 'Sunshine Laundry'
order by p.role, p.display_name;
```

### 1.3 Look up one login

**Used for:** "I can't sign in" or "I can't see orders". Shows the login's shop, role, branch and whether it is turned on. No shop in the result means the login was never added as staff (see [3.1](#31-add-a-staff-member)).
**What to change:** `'joy@example.com'` → the person's email.

```sql
select u.email,
  s.name as shop,
  s.active as shop_active,
  p.display_name,
  p.role,
  coalesce(b.name, 'All branches') as branch,
  p.active as can_sign_in,
  p.must_change_password
from auth.users u
left join public.staff_profiles p on p.user_id = u.id
left join public.shops s on s.id = p.shop_id
left join public.branches b on b.id = p.branch_id
where u.email = 'joy@example.com';
```

### 1.4 Find an order by claim number

**Used for:** checking an order when a customer or owner asks about it.
**What to change:** `'Sunshine Laundry'` → the shop name. `'L-121'` → the claim number on the tag.

```sql
select o.order_number as claim,
  o.customer_name,
  o.customer_phone,
  o.status,
  o.payment_status as paid,
  o.subtotal as regular_price,
  o.total as charged,
  o.discount_reason,
  b.name as branch,
  o.created_at at time zone 'Asia/Manila' as dropped_off,
  o.created_by_email as taken_by
from public.orders o
join public.shops s on s.id = o.shop_id
join public.branches b on b.id = o.branch_id
where s.name = 'Sunshine Laundry'
  and o.order_number = 'L-121';
```

`status` is `pending`, `done` (ready for pickup), `released` or `cancelled` (voided).

### 1.5 See everything that happened to an order

**Used for:** settling disputes: who took the order, who received payment, who released or voided it, and when.
**What to change:** `'Sunshine Laundry'` → the shop name. `'L-121'` → the claim number.

```sql
select a.recorded_at at time zone 'Asia/Manila' as happened_at,
  a.action,
  a.reason,
  coalesce(p.display_name, a.recorded_by_email) as by_staff
from public.order_audit a
join public.orders o on o.id = a.order_id
join public.shops s on s.id = o.shop_id
left join public.staff_profiles p on p.user_id = a.recorded_by
where s.name = 'Sunshine Laundry'
  and o.order_number = 'L-121'
order by a.recorded_at;
```

---

## 2. Set up a shop

### 2.1 Create a new client shop

**Used for:** onboarding a new client: creates the shop, its first branch, the owner and cashier accounts, and the price list in one go. If anything is wrong (for example a mistyped email), nothing is created.
**Before running:** create each person's login in **Authentication → Users → Add user → Create new user**, with a temporary password and **Auto Confirm User** ticked. They will be asked to choose their own password when they first sign in.
**What to change:**
- `'Sunshine Laundry'` → the shop name. `'Sampaloc'` → the first branch.
- The emails and display names of the owner and cashiers. The owner line has no branch, so the owner sees every branch. Add or delete cashier lines as needed.
- The price list. Services use `'fixed'` (per load or piece) or `'per_kg'` (price per kilo, with an optional minimum in kilos; use `null` for no minimum).

```sql
do $$
declare
  shop uuid := laundry_private.create_shop('Sunshine Laundry', 'Sampaloc');
  first_branch uuid := (select id from public.branches where shop_id = shop);
begin
  -- Owner: manager of every branch.
  perform laundry_private.add_staff(shop,
    (select id from auth.users where email = 'owner@example.com'), 'Aling Nena', 'manager');
  -- Cashiers: tied to the first branch.
  perform laundry_private.add_staff(shop,
    (select id from auth.users where email = 'joy@example.com'), 'Ate Joy', 'employee', first_branch);

  -- Services: name, price, 'fixed' or 'per_kg', minimum kilos (or null).
  insert into public.services (shop_id, name, price, pricing, minimum_kg) values
    (shop, 'Wash', 60, 'fixed', null),
    (shop, 'Dry', 60, 'fixed', null),
    (shop, 'Fold', 30, 'fixed', null),
    (shop, 'Wash per kg', 35, 'per_kg', 5);

  -- Add-ons: name and price.
  insert into public.addons (shop_id, name, price) values
    (shop, 'Detergent', 20),
    (shop, 'Fabric softener', 15);

  raise notice 'Created shop %', shop;
end
$$;
```

**If it fails:**
- `null value in column "user_id"`: an email has no login yet, or is mistyped. Create the login in Authentication → Users, or fix the email.
- `duplicate key value violates unique constraint "staff_profiles_pkey"`: that email already belongs to a shop. One login can only belong to one shop. Use a different email, or [move the account](#37-move-a-login-to-another-shop).

### 2.2 Add a branch

**Used for:** a client opening another location.
**What to change:** `'Sunshine Laundry'` → the shop name. `'Sta. Mesa'` → the new branch name.

```sql
insert into public.branches (shop_id, name)
values ((select id from public.shops where name = 'Sunshine Laundry'), 'Sta. Mesa');
```

Once a shop has two or more branches, the owner chooses the branch on each new order, and the dashboard shows a branch picker. To give a cashier the new branch, see [3.4](#34-change-someones-branch).

### 2.3 Rename a branch

**What to change:** `'Sunshine Laundry'` → the shop name. `'Sampaloc'` → the current branch name. `'Sampaloc Main'` → the new name.

```sql
update public.branches
set name = 'Sampaloc Main'
where shop_id = (select id from public.shops where name = 'Sunshine Laundry')
  and name = 'Sampaloc';
```

### 2.4 Close a branch

**Used for:** a location that closed. Its past orders stay in reports. New orders can no longer be saved to it.
**What to change:** `'Sunshine Laundry'` → the shop name. `'Sta. Mesa'` → the branch. Use `true` instead of `false` to reopen it.

**Careful:** first move that branch's cashiers to another branch ([3.4](#34-change-someones-branch)), or they will not be able to take orders.

```sql
update public.branches
set active = false
where shop_id = (select id from public.shops where name = 'Sunshine Laundry')
  and name = 'Sta. Mesa';
```

### 2.5 Rename a shop

**Used for:** a client changing their business name. The new name shows in the app sidebar and on claim stubs.
**What to change:** `'Sunshine Laundry'` → the current name. `'Sunshine Laundry & Dry Clean'` → the new name.

```sql
update public.shops
set name = 'Sunshine Laundry & Dry Clean'
where name = 'Sunshine Laundry';
```

---

## 3. Staff accounts

Owners can now do 3.1 to 3.5 themselves on the app's **Staff** page (add someone, turn off access, change role, give a new temporary password). Use these queries for a shop's first owner, for moving someone between branches, or when an owner is locked out. In the app, `manager` shows as **Owner** and `employee` as **Staff**.

### 3.1 Add a staff member

**Used for:** a new cashier or manager at an existing shop.
**Before running:** create their login in **Authentication → Users → Add user → Create new user** with a temporary password and **Auto Confirm User** ticked. They will be asked to choose their own password at first sign-in.
**What to change:**
- `'Sunshine Laundry'` → the shop name (it appears twice).
- `'ben@example.com'` → their email. `'Kuya Ben'` → the name shown in the app and activity log.
- `'employee'` → use `'employee'` for a cashier or `'manager'` for an owner or manager.
- `'Sampaloc'` → their branch. For someone who works across all branches (usually an owner), replace the whole last line (`(select b.id ... )`) with `null`.

```sql
select laundry_private.add_staff(
  (select id from public.shops where name = 'Sunshine Laundry'),
  (select id from auth.users where email = 'ben@example.com'),
  'Kuya Ben',
  'employee',
  (select b.id from public.branches b
   join public.shops s on s.id = b.shop_id
   where s.name = 'Sunshine Laundry' and b.name = 'Sampaloc')
);
```

### 3.2 Turn off someone's access

**Used for:** a staff member who left. They are signed out of order data immediately, even on a device where they are still logged in. Their name stays on past orders.
**What to change:** `'ben@example.com'` → their email. Use `true` instead of `false` to turn their access back on.

**Careful:** do not delete the login or the staff row; past orders point to it.

```sql
update public.staff_profiles
set active = false
where user_id = (select id from auth.users where email = 'ben@example.com');
```

### 3.3 Change someone's role

**Used for:** promoting a cashier to manager (they then see the dashboard, payments, staff list and can void orders), or the reverse.
**What to change:** `'joy@example.com'` → their email. `'manager'` → `'manager'` or `'employee'` (cashier).

```sql
update public.staff_profiles
set role = 'manager'
where user_id = (select id from auth.users where email = 'joy@example.com');
```

### 3.4 Change someone's branch

**Used for:** moving a cashier to another branch, or letting someone see every branch.
**What to change:** `'joy@example.com'` → their email. `'Sunshine Laundry'` and `'Sta. Mesa'` → their shop and new branch.

```sql
update public.staff_profiles
set branch_id = (select b.id from public.branches b
                 join public.shops s on s.id = b.shop_id
                 where s.name = 'Sunshine Laundry' and b.name = 'Sta. Mesa')
where user_id = (select id from auth.users where email = 'joy@example.com');
```

To let them see **all branches**, use `set branch_id = null` instead of the `set branch_id = (...)` lines.

### 3.5 Give someone a new temporary password

**Used for:** a staff member who forgot their password, when "Forgot password?" emails are not set up. Sets the password and makes them choose their own at next sign-in.
**What to change:** `'joy@example.com'` → their email (it appears twice). `'Temp-Pass-1234'` → a temporary password of at least 8 characters. Tell them the temporary password in person or by message, not in a group chat.

**Careful:** this writes directly to Supabase's login table. Run it exactly as written.

```sql
update auth.users
set encrypted_password = extensions.crypt('Temp-Pass-1234', extensions.gen_salt('bf'))
where email = 'joy@example.com';

select laundry_private.require_password_change('joy@example.com');
```

### 3.6 Make someone choose a new password at next sign-in

**Used for:** after you set a password some other way, or when you suspect a password was shared.
**What to change:** `'joy@example.com'` → their email.

```sql
select laundry_private.require_password_change('joy@example.com');
```

### 3.7 Move a login to another shop

**Used for:** a person who now works for a different client, or fixing a login added to the wrong shop. One login belongs to one shop.
**What to change:** `'Other Laundry'` → the shop they should belong to. `'joy@example.com'` → their email. This puts them on all branches; then use [3.4](#34-change-someones-branch) if they should be tied to one branch.

**Careful:** they immediately lose access to their old shop.

```sql
update public.staff_profiles
set shop_id = (select id from public.shops where name = 'Other Laundry'),
    branch_id = null
where user_id = (select id from auth.users where email = 'joy@example.com');
```

---

## 4. Prices and services

Owners and managers can now do all of this themselves on the **Services** page of the app (services, add-ons, order on the new order form, and discount options). Use these queries when you set up a shop for them, or to restore something they deleted.

Changing a price only affects **new** orders. Existing orders keep the price they were taken at.

### 4.1 See a shop's price list

**What to change:** `'Sunshine Laundry'` → the shop name (it appears twice).

```sql
select 'Service' as kind, v.name, v.price, v.pricing, v.minimum_kg, v.is_active,
  v.deleted_at is not null as deleted, v.sort_order
from public.services v
join public.shops s on s.id = v.shop_id
where s.name = 'Sunshine Laundry'
union all
select 'Add-on', a.name, a.price, 'fixed', null, a.is_active,
  a.deleted_at is not null, a.sort_order
from public.addons a
join public.shops s on s.id = a.shop_id
where s.name = 'Sunshine Laundry'
order by kind desc, deleted, sort_order, name;
```

### 4.2 Add a service

**What to change:** `'Sunshine Laundry'` → the shop name. Then the values on the last line:
- `'Comforter'` → the service name, and `150` → its price in pesos.
- `'fixed'` → `'fixed'` for a price per load or piece, or `'per_kg'` for a price per kilo.
- `null` → for a per-kilo service, the minimum kilos charged (for example `5`); otherwise `null`.

```sql
insert into public.services (shop_id, name, price, pricing, minimum_kg)
values ((select id from public.shops where name = 'Sunshine Laundry'), 'Comforter', 150, 'fixed', null);
```

### 4.3 Add an add-on

**What to change:** `'Sunshine Laundry'` → the shop name. `'Bleach'` → the add-on name. `10` → its price.

```sql
insert into public.addons (shop_id, name, price)
values ((select id from public.shops where name = 'Sunshine Laundry'), 'Bleach', 10);
```

### 4.4 Change a service's price

**What to change:** `'Sunshine Laundry'` → the shop name. `'Wash'` → the service name. `65` → the new price.

```sql
update public.services
set price = 65
where shop_id = (select id from public.shops where name = 'Sunshine Laundry')
  and name = 'Wash';
```

For an add-on, use `update public.addons` instead of `update public.services`.

### 4.5 Switch a service to per-kilo pricing

**Used for:** a shop that starts charging by weight. Cashiers then type the weight instead of tapping +/−.
**What to change:** `'Sunshine Laundry'` → the shop name. `'Wash'` → the service name. `35` → the price per kilo. `5` → the minimum kilos charged (or `null` for no minimum).

```sql
update public.services
set pricing = 'per_kg', price = 35, minimum_kg = 5
where shop_id = (select id from public.shops where name = 'Sunshine Laundry')
  and name = 'Wash';
```

To switch back to a fixed price, use `set pricing = 'fixed', price = 60, minimum_kg = null`.

### 4.6 Stop offering a service

**Used for:** a discontinued service or add-on. It disappears from the new order form but stays on past orders. Never remove a service row; past orders point to it.
**What to change:** `'Sunshine Laundry'` → the shop name. `'Fold'` → the service name. Use `true` instead of `false` to offer it again. For an add-on, use `update public.addons`.

```sql
update public.services
set is_active = false
where shop_id = (select id from public.shops where name = 'Sunshine Laundry')
  and name = 'Fold';
```

### 4.7 Restore a deleted service or add-on

**Used for:** an owner deleted a service on the Services page by mistake. Deleting only hides it from the price list and new orders, so it can be brought back with its old price.
**What to change:** `'Sunshine Laundry'` → the shop name. `'Fold'` → the service name. For an add-on, use `update public.addons`.

**If it fails** with "duplicate key value": the shop has since added a new service with the same name. Rename one of them first.

```sql
update public.services
set deleted_at = null, is_active = true
where shop_id = (select id from public.shops where name = 'Sunshine Laundry')
  and name = 'Fold'
  and deleted_at is not null;
```

---

## 5. Billing your clients

### 5.1 Orders per shop this month

**Used for:** billing clients by usage, or seeing which shops actually use the app.
**What to change:** nothing. Uses the current month in Philippine time; voided orders are not counted.

```sql
select s.name as shop,
  s.active,
  count(o.id) filter (where o.status <> 'cancelled') as orders,
  coalesce(sum(o.total) filter (where o.status <> 'cancelled'), 0) as order_value
from public.shops s
left join public.orders o
  on o.shop_id = s.id
  and o.created_at >= date_trunc('month', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila'
group by s.id
order by orders desc;
```

### 5.2 Suspend a shop

**Used for:** a client who stopped paying. All of the shop's staff lose access immediately. Their data is kept.
**What to change:** `'Sunshine Laundry'` → the shop name. Use `true` instead of `false` to restore access.

**Careful:** the shop cannot take orders until you turn it back on.

```sql
update public.shops
set active = false
where name = 'Sunshine Laundry';
```

---

## 6. Checking on a shop

### 6.1 Money collected today

**Used for:** a quick look at today's collections for every shop and branch, split by Cash and GCash.
**What to change:** nothing. To see one shop, add `and s.name = 'Sunshine Laundry'` on a new line after the `where` line.

```sql
select s.name as shop,
  b.name as branch,
  count(*) as payments,
  sum(p.amount) as collected,
  coalesce(sum(p.amount) filter (where p.method = 'cash'), 0) as cash,
  coalesce(sum(p.amount) filter (where p.method = 'gcash'), 0) as gcash
from public.order_payments p
join public.orders o on o.id = p.order_id
join public.shops s on s.id = o.shop_id
join public.branches b on b.id = o.branch_id
where p.recorded_at >= date_trunc('day', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila'
group by s.name, b.name
order by s.name, b.name;
```

### 6.2 Laundry ready but not picked up

**Used for:** finding customers to call about laundry that has waited a long time.
**What to change:** `'Sunshine Laundry'` → the shop name. `7` → the number of days.

```sql
select o.order_number as claim,
  o.customer_name,
  o.customer_phone,
  o.total,
  o.payment_status as paid,
  b.name as branch,
  (now() - o.updated_at)::interval(0) as waiting
from public.orders o
join public.shops s on s.id = o.shop_id
join public.branches b on b.id = o.branch_id
where s.name = 'Sunshine Laundry'
  and o.status = 'done'
  and o.updated_at < now() - interval '1 day' * 7
order by o.updated_at;
```

### 6.3 Discounts and free orders this month

**Used for:** checking who gave discounts, how much, and why.
**What to change:** `'Sunshine Laundry'` → the shop name.

```sql
select o.order_number as claim,
  o.customer_name,
  o.subtotal as regular_price,
  o.total as charged,
  o.subtotal - o.total as discount,
  o.discount_reason,
  o.created_by_email as taken_by,
  o.created_at at time zone 'Asia/Manila' as taken_at
from public.orders o
join public.shops s on s.id = o.shop_id
where s.name = 'Sunshine Laundry'
  and o.total < o.subtotal
  and o.status <> 'cancelled'
  and o.created_at >= date_trunc('month', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila'
order by o.created_at desc;
```

### 6.4 Voided orders this month

**Used for:** checking why orders were voided and by whom.
**What to change:** `'Sunshine Laundry'` → the shop name.

```sql
select o.order_number as claim,
  o.customer_name,
  o.total,
  a.reason,
  coalesce(p.display_name, a.recorded_by_email) as voided_by,
  a.recorded_at at time zone 'Asia/Manila' as voided_at
from public.order_audit a
join public.orders o on o.id = a.order_id
join public.shops s on s.id = o.shop_id
left join public.staff_profiles p on p.user_id = a.recorded_by
where s.name = 'Sunshine Laundry'
  and a.action = 'cancelled'
  and a.recorded_at >= date_trunc('month', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila'
order by a.recorded_at desc;
```

---

## 7. Troubleshooting

### 7.1 Check which database updates are installed

**Used for:** before deploying a new app version, or when the app shows errors after an update. Every row should say `true`. A `false` row means that migration file in `supabase/migrations` has not been run yet; run it in the SQL Editor, in date order.
**What to change:** nothing.

```sql
select 'Multi-tenant shops (20261202)' as database_update,
  to_regclass('public.shops') is not null as installed
union all
select 'Branch-scoped order details (20261203)',
  exists (select 1 from pg_policies
          where tablename = 'order_items' and policyname = 'order_items_read'
            and qual like '%current_branch_id%')
union all
select 'Temporary passwords (20261204)',
  exists (select 1 from information_schema.columns
          where table_schema = 'public' and table_name = 'staff_profiles' and column_name = 'must_change_password')
union all
select 'Single order relationships (20261205)',
  not exists (select 1 from pg_constraint where conname = 'order_items_order_id_fkey')
union all
select 'Per-kilo and custom prices (20261206)',
  exists (select 1 from information_schema.columns
          where table_schema = 'public' and table_name = 'orders' and column_name = 'subtotal')
union all
select 'Owners edit prices (20261207)',
  to_regprocedure('public.save_service(bigint, text, numeric, text, numeric, boolean)') is not null
union all
select 'Drag to reorder prices (20261208)',
  to_regprocedure('public.reorder_catalog(text, bigint[])') is not null
union all
select 'Text messages (20261209)',
  to_regclass('public.sms_messages') is not null
union all
select 'Owners manage staff (20261210)',
  to_regprocedure('public.staff_list()') is not null
union all
select 'Cash drawer (20261211)',
  to_regclass('public.cash_shifts') is not null
union all
select 'App admin pages (20261212)',
  to_regprocedure('public.admin_tenants()') is not null;
```

### 7.2 Refresh the API after a database change

**Used for:** when the app shows errors like "Could not find the column" or "Could not embed" right after running a migration. Makes Supabase's API re-read the database structure. Safe to run any time.
**What to change:** nothing.

```sql
notify pgrst, 'reload schema';
```

### 7.3 Someone says they can't sign in or can't see orders

1. Run [1.3](#13-look-up-one-login) with their email.
2. No row at all: the email has no login. Create it in Authentication → Users.
3. A row but no shop: the login was never added as staff. Run [3.1](#31-add-a-staff-member).
4. `can_sign_in` is `false`: their access was turned off. Run [3.2](#32-turn-off-someones-access) with `true`.
5. `shop_active` is `false`: the shop is suspended. See [5.2](#52-suspend-a-shop).
6. Everything is `true` but they forgot the password: run [3.5](#35-give-someone-a-new-temporary-password).

---

## 8. Text messages (SMS)

Shop owners turn texts on and edit the message on the app's **SMS** page. You set the limits, because you pay the SMS provider. See the README section "Text messages (SMS)" for the one-time setup.

### 8.1 Texts used per shop this month

**Used for:** billing shops for texts, and spotting a shop close to its limit. One text is up to 160 characters; longer messages count as more than one.
**What to change:** nothing.

```sql
select s.name as shop,
  s.sms_enabled as texts_on,
  coalesce(sum(m.segments) filter (where m.status = 'sent'), 0) as texts_sent,
  count(*) filter (where m.status = 'failed') as failed,
  count(*) filter (where m.status = 'skipped') as skipped,
  s.sms_monthly_limit as monthly_limit
from public.shops s
left join public.sms_messages m
  on m.shop_id = s.id
  and m.created_at >= date_trunc('month', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila'
group by s.id
order by texts_sent desc;
```

### 8.2 Change a shop's monthly text limit

**Used for:** a shop that needs more texts (for example on a bigger plan), or to stop a shop's texts by setting `0`.
**What to change:** `'Sunshine Laundry'` → the shop name. `1000` → texts per month.

```sql
update public.shops
set sms_monthly_limit = 1000
where name = 'Sunshine Laundry';
```

### 8.3 Set a shop's sender name

**Used for:** making texts show the shop's name (for example `SUNSHINE`) instead of the provider's default sender. Only use a sender name the SMS provider has **approved** for your account; unapproved names can make texts fail.
**What to change:** `'Sunshine Laundry'` → the shop name. `'SUNSHINE'` → the approved sender name (up to 11 characters). Use `null` to go back to the default.

```sql
update public.shops
set sms_sender_name = 'SUNSHINE'
where name = 'Sunshine Laundry';
```

### 8.4 Texts that failed or were skipped

**Used for:** checking why customers did not get a text. Skipped texts were never sent (no mobile number, or the monthly limit was reached). Failed texts were refused by the SMS provider; the error says why.
**What to change:** `'Sunshine Laundry'` → the shop name.

```sql
select o.order_number as claim,
  o.customer_name,
  o.customer_phone,
  m.status,
  m.error,
  m.attempts,
  m.updated_at at time zone 'Asia/Manila' as last_try
from public.sms_messages m
join public.orders o on o.id = m.order_id
join public.shops s on s.id = m.shop_id
where s.name = 'Sunshine Laundry'
  and m.status in ('failed', 'skipped')
order by m.updated_at desc
limit 50;
```

### 8.5 Texts stuck while sending

**Used for:** texts that show "Sending…" for more than a few minutes, for example after the SMS provider was down. Lists them first; the second query puts them back in the queue so the next send picks them up.
**What to change:** nothing. Run the first query, then the second only if the list looks right.

**Careful:** a stuck text may have reached the customer even though the app never heard back. Re-queuing can send it twice.

```sql
select s.name as shop, o.order_number as claim, m.phone, m.attempts, m.updated_at at time zone 'Asia/Manila' as since
from public.sms_messages m
join public.orders o on o.id = m.order_id
join public.shops s on s.id = m.shop_id
where m.status = 'sending' and m.updated_at < now() - interval '10 minutes';
```

```sql
update public.sms_messages
set status = 'queued', updated_at = clock_timestamp()
where status = 'sending' and updated_at < now() - interval '10 minutes';
```
