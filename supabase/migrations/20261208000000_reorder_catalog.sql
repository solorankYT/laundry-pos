-- Drag-and-drop ordering on the Prices page: save a whole new order in one call.
--
-- move_catalog_item (20261207) moves an item one place. Dragging can move an item any
-- distance, so the app sends the full list of ids in their new order instead. The list must
-- contain exactly the shop's current (not deleted) items, so a screen that is out of date
-- (someone added or deleted an item meanwhile) is refused rather than scrambling the order.

begin;

create function public.reorder_catalog(p_kind text, p_ids bigint[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  shop uuid := laundry_private.require_manager_shop();
  current_ids bigint[];
begin
  if p_kind not in ('service', 'addon') or p_ids is null then
    raise exception 'Choose services or add-ons to reorder.' using errcode = '22023';
  end if;

  if p_kind = 'service' then
    select coalesce(array_agg(id order by id), '{}') into current_ids
    from public.services where shop_id = shop and deleted_at is null;
  else
    select coalesce(array_agg(id order by id), '{}') into current_ids
    from public.addons where shop_id = shop and deleted_at is null;
  end if;

  if cardinality(p_ids) <> cardinality(current_ids)
      or (select array_agg(id order by id) from unnest(p_ids) as id) is distinct from current_ids then
    raise exception 'The list changed while you were reordering. Refresh the page and try again.' using errcode = '22023';
  end if;

  if p_kind = 'service' then
    update public.services v set sort_order = numbered.position
    from unnest(p_ids) with ordinality as numbered(id, position)
    where v.id = numbered.id;
  else
    update public.addons a set sort_order = numbered.position
    from unnest(p_ids) with ordinality as numbered(id, position)
    where a.id = numbered.id;
  end if;
end;
$$;

revoke execute on function public.reorder_catalog(text, bigint[]) from public, anon, authenticated;
grant execute on function public.reorder_catalog(text, bigint[]) to authenticated;

commit;

notify pgrst, 'reload schema';
