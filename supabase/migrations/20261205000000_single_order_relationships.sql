-- Fix: "Orders could not be loaded" after the multi-tenant migration.
--
-- 20261202000000_multi_tenant.sql added shop-aware foreign keys such as
-- order_items (shop_id, order_id) -> orders (shop_id, id) but kept the original
-- order_items (order_id) -> orders (id) keys. With two relationships between the same
-- tables, the Supabase API cannot tell which one an embedded select such as
-- orders?select=*,order_items(*) means and rejects the request (PGRST201).
--
-- The shop-aware keys already guarantee everything the original ones did, so the
-- original single-column keys are dropped.

begin;

alter table public.order_items
  drop constraint if exists order_items_order_id_fkey,
  drop constraint if exists order_items_service_id_fkey;

alter table public.order_addons
  drop constraint if exists order_addons_order_id_fkey,
  drop constraint if exists order_addons_addon_id_fkey;

alter table public.order_payments
  drop constraint if exists order_payments_order_id_fkey;

alter table public.order_audit
  drop constraint if exists order_audit_order_id_fkey;

commit;

-- Make the Supabase API pick up the change right away.
notify pgrst, 'reload schema';
