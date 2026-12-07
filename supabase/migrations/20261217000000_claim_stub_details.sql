-- Claim stub details: the shop's address, contact number and an optional note, printed on
-- the claim stub a customer takes home when an order is made. All optional; a manager sets
-- them in Settings. The shop's name stays as the app admin set it.

begin;

alter table public.shops
  add column stub_address text check (stub_address is null or char_length(stub_address) between 1 and 160),
  add column stub_phone text check (stub_phone is null or char_length(stub_phone) between 1 and 40),
  add column stub_note text check (stub_note is null or char_length(stub_note) between 1 and 200);

-- Set the claim stub details of the signed-in manager's shop. Blank values clear a line.
create function public.save_claim_stub_details(p_address text, p_phone text, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  shop uuid;
  address text := nullif(btrim(p_address), '');
  phone text := nullif(btrim(p_phone), '');
  note text := nullif(btrim(p_note), '');
begin
  if public.get_staff_role() is distinct from 'manager' then
    raise exception 'Only a manager can change the claim stub.' using errcode = '42501';
  end if;
  shop := laundry_private.require_shop();
  if char_length(address) > 160 then
    raise exception 'Keep the address to 160 characters.' using errcode = '22023';
  end if;
  if char_length(phone) > 40 then
    raise exception 'Keep the contact number to 40 characters.' using errcode = '22023';
  end if;
  if char_length(note) > 200 then
    raise exception 'Keep the note to 200 characters.' using errcode = '22023';
  end if;

  update public.shops
     set stub_address = address, stub_phone = phone, stub_note = note
   where id = shop;
end;
$$;

revoke execute on function public.save_claim_stub_details(text, text, text) from public, anon, authenticated;
grant execute on function public.save_claim_stub_details(text, text, text) to authenticated;

commit;

notify pgrst, 'reload schema';
