-- Respect shops' privacy: the app admin no longer sees each shop's orders or sales for the month.
-- admin_tenants() drops orders_this_month and sales_this_month, and admin_tenant() drops them
-- from "usage". The admin still sees when a shop last took an order (to tell whether it still
-- uses the app) and its total order count (shown before deleting a shop).

begin;

drop function public.admin_tenants();
create function public.admin_tenants()
returns table (
  shop_id uuid,
  name text,
  active boolean,
  created_at timestamptz,
  plan_id bigint,
  plan_name text,
  monthly_fee numeric,
  billing_start date,
  paid_this_month boolean,
  paid_amount numeric,
  paid_on date,
  unpaid_months integer,
  owners text,
  owner_emails text,
  contact_name text,
  contact_phone text,
  branches integer,
  active_staff integer,
  last_order_at timestamptz,
  sms_enabled boolean,
  sms_used integer,
  sms_limit integer,
  premium boolean,
  trial_ends_on date
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  this_month date := laundry_private.manila_month();
begin
  perform laundry_private.require_app_admin(auth.uid());
  return query
  select s.id, s.name, s.active, s.created_at,
    a.plan_id, pl.name, coalesce(a.monthly_fee, 0), a.billing_start,
    pay.id is not null, pay.amount, pay.paid_on,
    laundry_private.unpaid_months(s.id),
    owner_list.names, owner_list.emails,
    a.contact_name, a.contact_phone,
    (select count(*)::integer from public.branches b where b.shop_id = s.id and b.active),
    (select count(*)::integer from public.staff_profiles p where p.shop_id = s.id and p.active),
    (select max(o.created_at) from public.orders o where o.shop_id = s.id),
    s.sms_enabled, laundry_private.sms_used_this_month(s.id), s.sms_monthly_limit,
    laundry_private.has_premium(s.id), a.trial_ends_on
  from public.shops s
  left join laundry_private.shop_accounts a on a.shop_id = s.id
  left join laundry_private.plans pl on pl.id = a.plan_id
  left join laundry_private.subscription_payments pay on pay.shop_id = s.id and pay.period = this_month
  left join lateral (
    select string_agg(p.display_name, ', ' order by p.display_name) as names,
      string_agg(u.email::text, ', ' order by p.display_name) as emails
    from public.staff_profiles p
    join auth.users u on u.id = p.user_id
    where p.shop_id = s.id and p.role = 'manager' and p.active
  ) owner_list on true
  order by lower(s.name);
end;
$$;

create or replace function public.admin_tenant(p_shop_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  this_month date := laundry_private.manila_month();
  result jsonb;
begin
  perform laundry_private.require_app_admin(auth.uid());

  select jsonb_build_object(
    'id', s.id,
    'name', s.name,
    'active', s.active,
    'created_at', s.created_at,
    'plan_id', a.plan_id,
    'plan_name', (select pl.name from laundry_private.plans pl where pl.id = a.plan_id),
    'monthly_fee', coalesce(a.monthly_fee, 0),
    'premium', laundry_private.has_premium(s.id),
    'trial_ends_on', a.trial_ends_on,
    'billing_start', coalesce(a.billing_start, this_month),
    'contact_name', a.contact_name,
    'contact_phone', a.contact_phone,
    'notes', a.notes,
    'this_month', this_month,
    'unpaid_months', laundry_private.unpaid_months(s.id),
    'sms', jsonb_build_object(
      'enabled', s.sms_enabled,
      'monthly_limit', s.sms_monthly_limit,
      'used_this_month', laundry_private.sms_used_this_month(s.id),
      'sender_name', s.sms_sender_name,
      'template', s.sms_ready_template),
    'discounts', jsonb_build_object(
      'percents', to_jsonb(s.discount_percents),
      'reasons', to_jsonb(s.discount_reasons),
      'owners_only', s.discounts_managers_only),
    'usage', jsonb_build_object(
      'orders_total', (select count(*) from public.orders o where o.shop_id = s.id and o.status <> 'cancelled'),
      'last_order_at', (select max(o.created_at) from public.orders o where o.shop_id = s.id)),
    'branches', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', b.id, 'name', b.name, 'active', b.active,
        'staff', (select count(*) from public.staff_profiles p where p.branch_id = b.id and p.active))
        order by b.active desc, b.created_at)
      from public.branches b where b.shop_id = s.id), '[]'),
    'staff', coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id', p.user_id, 'display_name', p.display_name, 'email', u.email, 'role', p.role,
        'active', p.active, 'branch_id', p.branch_id, 'must_change_password', p.must_change_password,
        'last_sign_in_at', u.last_sign_in_at)
        order by p.active desc, p.role desc, lower(p.display_name))
      from public.staff_profiles p join auth.users u on u.id = p.user_id
      where p.shop_id = s.id), '[]'),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id, 'period', x.period, 'amount', x.amount, 'method', x.method,
        'paid_on', x.paid_on, 'note', x.note)
        order by x.period desc)
      from (select * from laundry_private.subscription_payments sp
            where sp.shop_id = s.id order by sp.period desc limit 24) x), '[]'),
    'services', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', v.name, 'price', v.price, 'pricing', v.pricing, 'minimum_kg', v.minimum_kg, 'active', v.is_active)
        order by v.sort_order, v.name)
      from public.services v where v.shop_id = s.id and v.deleted_at is null), '[]'),
    'addons', coalesce((
      select jsonb_agg(jsonb_build_object('name', d.name, 'price', d.price, 'active', d.is_active)
        order by d.sort_order, d.name)
      from public.addons d where d.shop_id = s.id and d.deleted_at is null), '[]')
  )
  into result
  from public.shops s
  left join laundry_private.shop_accounts a on a.shop_id = s.id
  where s.id = p_shop_id;

  if result is null then
    raise exception 'This shop does not exist.' using errcode = 'P0002';
  end if;
  return result;
end;
$$;

revoke execute on function public.admin_tenants() from public, anon;
grant execute on function public.admin_tenants() to authenticated;

commit;

notify pgrst, 'reload schema';
