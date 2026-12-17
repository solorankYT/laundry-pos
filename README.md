# Laundry POS

An online point of sale for laundry shops. Counter staff can accept orders, record full payments, and release completed laundry. Owners can review daily collections, export reports, and manage prices, texts and their own staff. One app deployment and one Supabase project serve every shop. The database keeps each shop's data separate, so staff only ever see their own shop.

## Set up the project (once)

1. Create the Supabase project. In the SQL Editor, run the files in [supabase/migrations](supabase/migrations/) in filename order on the **empty project**.

   To upgrade a project that already runs the pilot baseline, take a backup first, then run only the newer migrations. Existing staff, prices and orders move into one shop named "My laundry shop" with a branch named "Main branch". Rename them in the Table Editor (`shops` and `branches`). Claim numbers continue after the highest existing one.
2. In Supabase Authentication, disable public email sign-up.
3. For "Forgot password?" emails, set up custom SMTP in Authentication → Emails → SMTP Settings. Supabase's built-in email service only sends to members of your Supabase team and allows only a few emails per hour, so shop staff would not receive their reset links without it. Add `https://YOUR-APP-DOMAIN/change-password` to Authentication → URL Configuration → Redirect URLs.

## Your admin pages (Tenants and Plans)

As the person who runs this app for every shop, you get your own pages in the app instead of working in the database:

- **Tenants**: every shop, its plan and monthly fee, whether this month is paid (and how many earlier months are not), branches, staff and texts. Filter by Not paid, Paid, No fee or Suspended, and tap **Mark paid** to record a payment.
- **A tenant's page**: its payment history, the services it gets (point of sale, branches, staff logins, texts, discounts, price list), and changes you can make: rename or suspend the shop, change its plan, fee and first billed month, set its text limit and sender name, add, rename or close branches, and add staff, change their role, branch or access, or give them a new temporary password. Your notes about the shop are never shown to the shop.
- **Plans**: your prices. A plan fills in a shop's fee and text limit; each shop can then have its own fee. Each plan also says whether it includes the **Premium** features (SMS and Expenses) and whether it is a **free trial**.

### Free trial and Premium

`supabase/migrations/20261218000000_free_trial_premium.sql` adds a **Free trial** plan and marks Standard and Pro as Premium; Basic is not. `20261219000000_trial_expenses_only.sql` makes the trial ₱0 for 14 days with **Expenses but no SMS** (texts cost money, so they need a paid Premium plan). Run both.

- A shop on a plan without Premium still sees **SMS** and **Expenses** in its menu, with a lock. Opening them shows what Premium includes, your Premium plans and prices, and how to reach you to upgrade. Set `VITE_UPGRADE_CONTACT` (a phone number, email or link) so owners can tap to contact you. Ready texts are not sent and expenses cannot be saved, even through the API.
- The trial starts the day you put a shop on the trial plan. The owner sees a banner with the days left. SMS is locked during the trial. When it ends, the shop keeps the POS but Expenses locks too until you move it to another plan on its page (**Change plan**). The Tenants list shows each trial's days left or "Trial ended".
- A shop with no plan (custom price) keeps every feature, so shops set up before plans lose nothing.
- To make another page Premium, add it to `src/lib/plan.js` and to `laundry_private.has_feature`, and check `laundry_private.has_feature(shop_id, '<key>')` in its database functions.
- **Add tenant** creates the shop, its first branch and the owner's login in one step, and shows the owner's temporary password once.

One-time setup:

1. Run `supabase/migrations/20261212000000_app_admin.sql` in the SQL Editor. It adds three example plans with placeholder prices; change them on the Plans page. Existing shops start with no fee, billed from this month.
2. Redeploy the `manage-staff` function (see [Staff accounts](#staff-accounts)); it also creates shops and logins for you.
3. Create your own login in Authentication → Users (Auto Confirm User ticked) if you do not have one, then make it the app admin:

   ```sql
   select laundry_private.add_app_admin('you@example.com');
   ```

   Sign in with it. If your login is not staff of any shop, the app opens on Tenants. Keep the app admin list to yourself: an app admin can see and change every shop.

## Add a shop

The quickest way is **Add tenant** on your Tenants page. The SQL below still works.

For everyday changes after setup (staff, prices, branches, suspending a shop, checking orders), see the copy-and-run queries in [docs/admin-queries.md](docs/admin-queries.md).

Run these in the SQL Editor. The helper functions are not callable from the app.

1. Create the shop and its first branch. Copy the shop ID it returns.

   ```sql
   select laundry_private.create_shop('Sunshine Laundry', 'Sampaloc');
   ```

   For another branch: `insert into public.branches (shop_id, name) values ('SHOP-ID', 'Sta. Mesa');`
2. Create the **owner's** login in Authentication → Users → Add user → Create new user, with a temporary password and **Auto Confirm User** ticked. Copy its User UID and attach it to the shop as `manager` (shown in the app as **Owner**). Leave the branch out for an owner.

   After that, the owner adds their own staff on the app's **Staff** page: it creates the login, shows a temporary password to hand over, and lets them change names and roles, turn off someone who left, and give a new temporary password. This needs the `manage-staff` function (see [Staff accounts](#staff-accounts) below). You can still add people yourself with SQL: use `employee` (shown as **Staff**) for counter staff, and give them their branch ID so they only see that branch.

   ```sql
   select laundry_private.add_staff('SHOP-ID', 'AUTH-USER-UID', 'Aling Nena', 'manager');
   select laundry_private.add_staff('SHOP-ID', 'AUTH-USER-UID', 'Ate Joy', 'employee', 'BRANCH-ID');
   ```

   Staff added this way must choose their own password the first time they sign in. Staff can also change their password from the menu, or reset it with "Forgot password?" on the sign-in page. To give someone a new temporary password, set it in Authentication → Users, then make them change it at next sign-in:

   ```sql
   select laundry_private.require_password_change('joy@sunshine.ph');
   ```

   To disable POS access for a departing cashier, set their `active` flag to `false` in `staff_profiles`. Keep the profile so records retain their staff attribution. To suspend a whole shop (for example, an unpaid subscription), set `active` to `false` in `shops`. Its staff lose access to all shop data until you turn it back on.
3. Add the shop's services and add-ons. Owners and managers can do this themselves on the app's **Services** page, which also sets the order they appear in, hides or deletes items, and sets the discount options and who may give discounts. To set them up yourself instead, use the Table Editor with the shop's `shop_id`, or the queries in [docs/admin-queries.md](docs/admin-queries.md). For a shop that charges by weight, set a service's `pricing` to `per_kg` and its `price` to the price per kilo; `minimum_kg` (optional) is the least the customer pays for, such as 5. Cashiers then type the weight instead of a count. Leave `pricing` as `fixed` for prices per load or piece. A shop can mix both. Set names, prices in pesos, and whether each item is active. Verify the prices against the shop's price list. Deactivate an item when it is discontinued so historical orders keep their original details.

## Owners set up their own shop

Owners change these themselves in **Settings**, without asking you:

- **Shop name.** It is the only name the app shows: next to the Labada mark at the top of the menu, in the browser tab, and on claim stubs. The sign-in page shows the Labada mark alone, with no name.
- **Their own name and sign-in email.** Changing the email needs their current password. The new email works right away; no confirmation email is sent.

On the **Staff** page they can also fix a staff member's sign-in email (for example one added with a typo); that person's password stays the same.

One-time setup: run `supabase/migrations/20261224000000_owner_self_service.sql` in the SQL Editor, then redeploy the `manage-staff` function (see below), which changes the emails.

## Staff accounts

Owners add and manage their own staff on the **Staff** page. Creating a login, setting a password and deleting a login need Supabase's secret key, so the app asks the `manage-staff` Edge Function to do those steps; the database checks that the caller is an active owner of the same shop. An account can be deleted only if it was never used (no orders, payments, cash or expenses); otherwise turn it off. The function is also how the app admin deletes a whole shop and its logins, so redeploy it after `20261223000000_more_deletes.sql`.

One-time setup:

1. Run `supabase/migrations/20261210000000_staff_management.sql` in the SQL Editor.
2. Deploy the function with the [Supabase CLI](https://supabase.com/docs/guides/cli):

   ```sh
   supabase functions deploy manage-staff --no-verify-jwt
   ```

   The function checks the caller itself, so the gateway's JWT check is turned off. It needs no secrets of its own.

Owners cannot change their own role or turn off their own access, so every shop keeps an owner who can sign in. Temporary passwords are shown once, to the owner, and the person must choose their own password at first sign-in.

## Cash drawer

Each branch has one cash drawer, shared by everyone on duty. On the **Cash** page:

- **Start of shift:** staff confirm the change left in the drawer ("Is ₱1,000 in the drawer?"). If a payment comes in first, the shift opens by itself, so nobody is blocked from taking payment.
- **During the shift:** every payment is tied to the shift it was taken in, and cash taken out (detergent, water) is recorded with a reason.
- **End of shift:** staff count the drawer by bill type before seeing what it should hold, leave the change fund, and put the rest in an envelope. A difference needs a written reason. A count cannot be changed afterwards.
- **Owners** count each envelope under **Cash to receive**, see past shifts with any shortage and its reason, and set the change fund (₱1,000 by default).

Setup: run `supabase/migrations/20261211000000_cash_drawer.sql` in the SQL Editor. Payments taken before it was installed belong to no shift.

## Order date

An **owner** can add an order under an earlier day, for example one that was not entered during a rush. On **New order**, **Order date** shows "Today"; tap it to pick "Yesterday" or any earlier day from the calendar. Future days are greyed out and cannot be picked. The order and its sale count on that day in the dashboard and exports, and the order shows "Added late" with the time it was really entered. A payment taken with it is recorded **now** and goes into today's open cash shift, so closed shifts and their counts never change. Staff cannot change the date, and the date of an existing order cannot be changed.

Setup: run `supabase/migrations/20261226000000_late_orders.sql` and then `20261227000000_order_date_any_earlier_day.sql` in the SQL Editor before deploying the app.

## Editing orders

Owners and staff can edit an order until it is released or voided, paid or not. A paid order keeps its total, so its payment and cash shift still match: the name, phone, pickup time, notes and services can change as long as the total stays the same. To change a paid order's price, undo its payment first (below), or have the owner delete it and enter it again.

**Undo payment:** if an order was marked paid by mistake, owners and staff can tap **Undo payment** on it and choose why. The payment is removed, so the order is unpaid again and can be paid properly later; the open shift's expected cash and the sales drop by that amount, and the order's history keeps who undid it, when, why and the amount. This works only while the shift that took the payment is still open and the order has not been released. Once a shift is counted, its payments stay; the owner can delete the order and enter it again.

Run `supabase/migrations/20261228000000_edit_paid_orders.sql` and then `20261229000000_undo_payment.sql` in the SQL Editor before deploying the app.

## Bluetooth thermal printer

Claim stubs can print straight to a 58 mm Bluetooth thermal printer from the browser, with no printer app to buy or install. On the counter device, open **Settings → Claim stub printer**, choose **Bluetooth printer (direct)**, tap **Connect printer**, pick the printer and print a test stub. Each device remembers its own printer and choice; other devices keep the print dialog.

- Works in Chrome or Edge on Android, Windows, Mac and Chromebooks, over https. iPhone and iPad browsers do not allow Bluetooth, so they use the print dialog.
- Needs a printer that speaks ESC/POS over Bluetooth Low Energy, as most cheap 58 mm printers do. A printer that only pairs as classic Bluetooth will connect but report that it cannot take print data; use the print dialog for it.
- If the browser forgets the printer after a reload, tapping **Print claim stub** on an order lets staff pick it again, or reconnect in Settings.

## Text messages (SMS)

Shops can text customers when their laundry is marked ready. Owners turn this on and edit the message on the app's **SMS** page; each shop has a monthly limit that you set ([admin queries, section 8](docs/admin-queries.md#8-text-messages-sms)). You pay the SMS provider and bill shops for their texts.

One-time setup:

1. Run `supabase/migrations/20261209000000_sms_notifications.sql` in the SQL Editor.
2. Deploy the sending function with the [Supabase CLI](https://supabase.com/docs/guides/cli). It starts in **test mode**: texts are marked sent in the app (with "test mode") but nothing reaches a phone.

   ```sh
   supabase link --project-ref YOUR_PROJECT_REF
   supabase functions deploy send-sms --no-verify-jwt
   ```

   The function checks that the caller is signed-in, active staff itself, so the gateway's JWT check is turned off.
3. Try it in test mode: turn texts on in the SMS page, mark an order ready, and open the order to see the text's status.
4. Create a [Semaphore](https://semaphore.co) account, buy credits, and, if you want texts to show a shop's name, apply for a sender name. Check Semaphore's current API documentation against `supabase/functions/send-sms/sms.js`; that file is the only place that talks to the provider.
5. Add the secrets in the Supabase dashboard (**Edge Functions → Secrets**) or with the CLI. Never put the API key in the app, in `.env`, or in chat.

   ```sh
   supabase secrets set SEMAPHORE_API_KEY=your-key SMS_MODE=semaphore
   ```

   Secrets apply immediately. Text your own phone first. To pause all texts, set `SMS_MODE=test` again.

The sending logic has its own tests: `npm run test:sms`.

## Launch fixes (run before going live)

Run `supabase/migrations/20261231000000_launch_fixes.sql` in the SQL Editor, then redeploy `manage-staff` (`supabase functions deploy manage-staff --no-verify-jwt`). It brings:

- **One branch per staff member.** In a shop with more than one branch, owners now choose the branch when they add or edit Staff. Staff added before this in such a shop have no branch and still see every branch: the Staff page marks them **Tap to choose their branch**. Find them with:

  ```sql
  select s.name as shop, p.display_name from public.staff_profiles p join public.shops s on s.id = p.shop_id
  where p.role = 'employee' and p.branch_id is null
    and (select count(*) from public.branches b where b.shop_id = p.shop_id and b.active) > 1;
  ```
- **Deleted orders leave a record** in `public.deleted_orders` (who, when, why, and the whole order). An order whose cash was already counted at the end of a shift cannot be deleted; cancel it instead.
- **Undo** after **Mark ready** and **Give to customer**: one tap, then an Undo button for a few seconds. Ready can be undone until the customer's text goes out (texts wait about 9 seconds), and Picked up within 15 minutes, from the order.
- **App crashes** show a "Something went wrong · Start again" screen and are saved for you: `select * from laundry_private.client_errors order by created_at desc limit 50;`
- **Privacy notice and Terms** at `/privacy` and `/terms`, linked from sign-in and Settings. Set `VITE_OPERATOR_NAME` and `VITE_UPGRADE_CONTACT` so they name you, and have both checked for your business (Data Privacy Act of 2012) before launch.

## Deploy the app

1. Install and build with Node.js 24 and npm 11. Copy `.env.example` to `.env.local` for local development and replace the two Supabase values. The app reads each shop's name from the database after sign-in. Use the project's publishable key or legacy anon key. Keep administrative keys out of browser builds.

   ```sh
   npm ci
   npm run dev
   npm run build
   ```

   On the hosting service, set the same variables at build time, publish `dist`, and configure SPA fallback to `index.html` for URLs such as `/orders`, `/dashboard`, and `/users`. Configure Supabase Authentication's Site URL to match the deployment.
2. Run the go-live check below with disposable orders in a test project that uses the same migrations, price list, and role setup. Configure the real shop's backup routine and test a restore before handing it over. Review [Supabase's database backup and restore guidance](https://supabase.com/docs/guides/platform/backups) for the project's plan. Store backups in restricted storage outside the project and restore a copy to a separate test project. Verify the restored orders, payments, and staff sign-in. Excel downloads are sales records for analysis.

## Go-live check

- Sign in as a cashier. Create an unpaid order with a service and add-on. Find it by claim number, print the claim stub, and mark it done. Confirm it cannot be released before payment.
- Record Cash or GCash at pickup, then release the order. Have the manager compare the recorded collection against the closing totals. Run a payment on a different day from order intake and check that it appears on the payment date in Philippine time. Compare the Excel export with the dashboard.
- Interrupt a checkout in the test project and use the same form’s Retry save button. Verify exactly one complete order and at most one payment appear. Confirm that a manager can cancel (void) an unpaid order with a reason and that a cashier cannot. Confirm that staff and managers can edit an order until it is released, that a paid order's total cannot change, and that only a manager sees Delete on an order, and that deleting a paid order removes its payment from sales. Verify a disabled staff account cannot open order data, and that staff of a second test shop see none of the first shop's orders.
- Agree on a paper outage procedure. If the counter loses its connection, use numbered paper entries, then reconcile them against the order list before recording them online. If you closed an unconfirmed checkout, search for it first to avoid entering it twice. The installed web app requires an internet connection for order and payment writes.

Staff can charge less than the regular price, or nothing, with a reason; the order keeps both prices and the dashboard shows the discounts given. The pilot supports full payments. Deposits and refunds need a separate process. Paid and released orders are locked in the POS, so record any refund separately when reconciling the books.

## Developer checks

Run `npm run lint` and `npm run build` before deployment. With `psql` connected as the database owner to a disposable test project that already has all migrations, run:

```sh
psql -X -v ON_ERROR_STOP=1 -f supabase/tests/pilot_integrity.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/tests/tenant_isolation.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/tests/password_change.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/tests/flexible_pricing.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/tests/price_editing.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/tests/sms.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/tests/app_admin.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/tests/staff_names.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/tests/expenses.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/tests/customers.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/tests/sales_target.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/tests/premium.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/tests/deletes.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/tests/late_orders.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/tests/edit_orders.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/tests/undo_payment.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/tests/launch_fixes.sql
```

Faster: `npm test` runs the JavaScript tests, and `npm run test:db` builds a fresh database from every migration on a plain Postgres you can throw away (not your Supabase project) and runs every SQL test:

```sh
DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres npm run test:db
```

GitHub runs lint, the tests, the build and the SQL tests on every push (`.github/workflows/ci.yml`).

The SQL checks exercise rollback, retry, payment, release, and access rules, and confirm that shops and branches cannot see or change each other's data. Run it only in a disposable project. It rolls back fixture rows, and PostgreSQL sequences may still advance.
