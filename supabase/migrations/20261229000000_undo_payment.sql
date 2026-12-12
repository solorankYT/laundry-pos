-- Undo payment: owners and staff can take back a payment recorded by mistake, for example an
-- order marked paid before the customer paid.
--
--   * Only while the cash shift that took the payment is still open: a closed shift keeps the
--     count it was closed with. Only for an order that is not released or voided.
--   * The payment is removed, so the order is unpaid again and can be paid properly later.
--     The open shift's expected cash and the sales reports drop by that amount.
--   * The order's history keeps who undid it, when, why, and the amount and method.

begin;

alter table public.order_audit drop constraint if exists order_audit_action_check;
alter table public.order_audit add constraint order_audit_action_check
  check (action in ('created', 'edited', 'done', 'released', 'cancelled', 'paid', 'payment_undone'));

create function public.undo_order_payment(p_order_id uuid, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  normalized_reason text := nullif(btrim(p_reason), '');
  target_order public.orders%rowtype;
  payment public.order_payments%rowtype;
  method_label text;
begin
  perform laundry_private.require_staff();
  if normalized_reason is null or char_length(normalized_reason) > 200 then
    raise exception 'Choose why you are undoing the payment.' using errcode = '22023';
  end if;

  select * into target_order from laundry_private.lock_order(p_order_id);
  if target_order.status not in ('pending', 'done') then
    raise exception 'This order was already given to the customer or voided, so its payment stays.'
      using errcode = '22023';
  end if;

  select * into payment from public.order_payments where order_id = p_order_id for update;
  if not found then
    raise exception 'This order has no payment to undo.' using errcode = '22023';
  end if;
  if payment.shift_id is null
      or exists (select 1 from public.cash_shifts s where s.id = payment.shift_id and s.closed_at is not null) then
    raise exception 'The cash for this payment was already counted at the end of a shift, so it cannot be undone. Ask the owner to delete the order and enter it again.'
      using errcode = '22023';
  end if;

  method_label := case payment.method when 'cash' then 'Cash' when 'gcash' then 'GCash' else 'Other' end;
  delete from public.order_payments where id = payment.id;
  update public.orders set payment_status = total = 0, updated_at = clock_timestamp() where id = p_order_id;
  perform laundry_private.audit_order(p_order_id, 'payment_undone',
    normalized_reason || ' (₱' || to_char(payment.amount, 'FM999,999,990.00') || ' ' || method_label || ')');
  return p_order_id;
end;
$$;

revoke execute on function public.undo_order_payment(uuid, text) from public, anon, authenticated;
grant execute on function public.undo_order_payment(uuid, text) to authenticated;

commit;

notify pgrst, 'reload schema';
