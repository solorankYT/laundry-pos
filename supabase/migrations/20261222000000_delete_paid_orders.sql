-- Owners can now delete paid orders too, for example test orders.
--
-- The payment is deleted with the order, so it leaves the sales reports and the open shift's
-- expected cash. A closed shift keeps the totals it was closed with. An order whose ready text
-- went out is still kept (void it instead), so the month's text count holds.

begin;

create or replace function public.delete_order(p_order_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.get_staff_role() is distinct from 'manager' then
    raise exception 'Only an owner can delete an order.' using errcode = '42501';
  end if;
  perform 1 from laundry_private.lock_order(p_order_id);
  -- A text that went out (or is going out) counts toward the month's limit, so its record stays.
  if exists (select 1 from public.sms_messages m
             where m.order_id = p_order_id and m.status in ('sending', 'sent')) then
    raise exception 'A text was already sent for this order, so it cannot be deleted. Void it instead.'
      using errcode = '22023';
  end if;

  delete from public.sms_messages where order_id = p_order_id;
  delete from public.order_payments where order_id = p_order_id;
  delete from public.order_audit where order_id = p_order_id;
  delete from public.order_addons where order_id = p_order_id;
  delete from public.order_items where order_id = p_order_id;
  delete from laundry_private.order_save_requests where order_id = p_order_id;
  delete from public.orders where id = p_order_id;
  return p_order_id;
end;
$$;

revoke execute on function public.delete_order(uuid) from public, anon, authenticated;
grant execute on function public.delete_order(uuid) to authenticated;

commit;

notify pgrst, 'reload schema';
