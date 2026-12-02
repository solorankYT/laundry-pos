-- Branch staff see only their own branch's order details.
--
-- 20261202000000_multi_tenant.sql limits orders to the staff member's branch, but line items,
-- add-ons, payments and the audit log were limited only to the shop. A branch cashier could
-- read another branch's line items, and a branch manager its payments and audit log. These
-- policies now follow the order's branch as well. Owners (no branch) still see every branch.

begin;

drop policy order_items_read on public.order_items;
drop policy order_addons_read on public.order_addons;
drop policy order_payments_read on public.order_payments;
drop policy order_audit_read on public.order_audit;

create policy order_items_read on public.order_items for select to authenticated
  using (shop_id = (select public.current_shop_id())
    and ((select public.current_branch_id()) is null or exists (
      select 1 from public.orders o
      where o.id = order_items.order_id and o.branch_id = (select public.current_branch_id()))));

create policy order_addons_read on public.order_addons for select to authenticated
  using (shop_id = (select public.current_shop_id())
    and ((select public.current_branch_id()) is null or exists (
      select 1 from public.orders o
      where o.id = order_addons.order_id and o.branch_id = (select public.current_branch_id()))));

create policy order_payments_read on public.order_payments for select to authenticated
  using (shop_id = (select public.current_shop_id()) and (select public.get_staff_role()) = 'manager'
    and ((select public.current_branch_id()) is null or exists (
      select 1 from public.orders o
      where o.id = order_payments.order_id and o.branch_id = (select public.current_branch_id()))));

create policy order_audit_read on public.order_audit for select to authenticated
  using (shop_id = (select public.current_shop_id()) and (select public.get_staff_role()) = 'manager'
    and ((select public.current_branch_id()) is null or exists (
      select 1 from public.orders o
      where o.id = order_audit.order_id and o.branch_id = (select public.current_branch_id()))));

commit;
