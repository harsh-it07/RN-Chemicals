begin;
create type user_role as enum ('user','admin');
create type quote_status as enum ('pending','negotiating','finalized','accepted','declined','dispatched','cancelled');

create table profiles (
  id uuid primary key references auth.users on delete cascade,
  full_name text, phone text, business_name text, address text,
  role user_role not null default 'user',
  created_at timestamptz not null default now());
create table categories (
  id bigint generated always as identity primary key,
  name text not null unique, description text, image_url text);
create table products (
  id bigint generated always as identity primary key,
  category_id bigint not null references categories,
  name_en text not null, name_hi text, description text,
  uom text not null, hsn_code text,
  base_rate numeric(10,2) not null check (base_rate > 0),
  gst_percent numeric(4,2) not null check (gst_percent between 0 and 40),
  price_list text not null check (price_list in ('pratap_nagar','sitapura')),
  image_url text, stock integer check (stock >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now());
create table quotes (
  id bigint generated always as identity primary key,
  user_id uuid not null references profiles,
  status quote_status not null default 'pending',
  total_amount numeric(12,2) not null default 0,
  business_name text, delivery_address text not null, phone text not null, customer_note text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
-- name, unit, rate and GST are copied so later price changes never alter old quotes
create table quote_items (
  id bigint generated always as identity primary key,
  quote_id bigint not null references quotes on delete cascade,
  product_id bigint references products on delete set null,
  name_en text not null, uom text not null,
  base_rate numeric(10,2) not null, gst_percent numeric(4,2) not null,
  quantity integer not null check (quantity between 1 and 10000),
  requested_rate numeric(10,2) check (requested_rate > 0),
  final_negotiated_rate numeric(10,2) check (final_negotiated_rate > 0));
create table quote_notes (
  id bigint generated always as identity primary key,
  quote_id bigint not null references quotes on delete cascade,
  author_id uuid not null default auth.uid() references profiles,
  body text not null, created_at timestamptz not null default now());
create table contact_messages (
  id bigint generated always as identity primary key,
  name text not null check (length(name) between 1 and 100),
  phone text not null check (phone ~ '^[0-9+ -]{10,15}$'),
  email text check (length(email) <= 200),
  message text not null check (length(message) between 1 and 2000),
  created_at timestamptz not null default now());
create index on products (category_id);
create index on quotes (user_id);
create index on quote_items (quote_id);
create index on quote_notes (quote_id);

create function is_admin() returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin') $$;

create function handle_new_user() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, full_name, phone, business_name, address)
  values (new.id, new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'phone',
          new.raw_user_meta_data->>'business_name', new.raw_user_meta_data->>'address');
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function handle_new_user();

create function touch_quote() returns trigger language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
create trigger quotes_touch before update on quotes for each row execute function touch_quote();

create function lock_quote_items() returns trigger language plpgsql as $$
begin
  if exists (select 1 from public.quotes where id = old.quote_id and status in ('accepted','dispatched')) then
    raise exception 'Rates are locked after the customer accepts';
  end if;
  return new;
end $$;
create trigger items_lock before update on quote_items for each row execute function lock_quote_items();

create function refresh_quote_total() returns trigger language plpgsql security definer set search_path = '' as $$
declare q bigint := coalesce(new.quote_id, old.quote_id);
begin
  update public.quotes set total_amount = coalesce((
    select sum(quantity * coalesce(final_negotiated_rate, base_rate) * (1 + gst_percent / 100))
    from public.quote_items where quote_id = q), 0) where id = q;
  return null;
end $$;
create trigger items_total after insert or update or delete on quote_items for each row execute function refresh_quote_total();

create function submit_quote(p_items jsonb, p_business text, p_address text, p_phone text, p_note text default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare qid bigint; i jsonb; p public.products;
begin
  if auth.uid() is null then raise exception 'Please log in'; end if;
  if coalesce(jsonb_array_length(p_items), 0) not between 1 and 100 then raise exception 'Cart needs 1 to 100 items'; end if;
  if length(trim(coalesce(p_address, ''))) < 5 or coalesce(p_phone, '') !~ '^[0-9+ -]{10,15}$' then
    raise exception 'Enter a delivery address and phone number'; end if;
  insert into public.quotes (user_id, business_name, delivery_address, phone, customer_note)
  values (auth.uid(), p_business, p_address, p_phone, p_note) returning id into qid;
  for i in select * from jsonb_array_elements(p_items) loop
    select * into p from public.products where id = (i->>'product_id')::bigint and is_active;
    if not found then raise exception 'A product in your cart is no longer available'; end if;
    insert into public.quote_items (quote_id, product_id, name_en, uom, base_rate, gst_percent, quantity, requested_rate)
    values (qid, p.id, p.name_en, p.uom, p.base_rate, p.gst_percent, (i->>'quantity')::int, (i->>'requested_rate')::numeric);
  end loop;
  return qid;
end $$;

create function respond_to_quote(p_quote bigint, p_accept boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.quotes set status = (case when p_accept then 'accepted' else 'declined' end)::public.quote_status
  where id = p_quote and user_id = auth.uid() and status = 'finalized';
  if not found then raise exception 'This quote is not open for a response'; end if;
end $$;

alter table profiles enable row level security;
alter table categories enable row level security;
alter table products enable row level security;
alter table quotes enable row level security;
alter table quote_items enable row level security;
alter table quote_notes enable row level security;
alter table contact_messages enable row level security;

create policy profile_read on profiles for select using (id = auth.uid() or is_admin());
create policy profile_update on profiles for update using (id = auth.uid()) with check (id = auth.uid());
create policy category_read on categories for select using (true);
create policy category_admin on categories for all using (is_admin()) with check (is_admin());
create policy product_read on products for select using (is_active or is_admin());
create policy product_admin on products for all using (is_admin()) with check (is_admin());
create policy quote_read on quotes for select using (user_id = auth.uid() or is_admin());
create policy quote_admin on quotes for update using (is_admin()) with check (is_admin());
create policy item_read on quote_items for select using (exists (select 1 from quotes q where q.id = quote_id and (q.user_id = auth.uid() or is_admin())));
create policy item_admin on quote_items for update using (is_admin()) with check (is_admin());
create policy note_admin on quote_notes for all using (is_admin()) with check (is_admin());
create policy message_send on contact_messages for insert with check (true);
create policy message_read on contact_messages for select using (is_admin());
create policy message_delete on contact_messages for delete using (is_admin());

-- explicit API grants; the column list stops users from changing their own role
revoke all on profiles, categories, products, quotes, quote_items, quote_notes, contact_messages from anon, authenticated;
grant select on categories, products to anon, authenticated;
grant insert, update, delete on categories, products to authenticated;
grant select on profiles to authenticated;
grant update (full_name, phone, business_name, address) on profiles to authenticated;
grant select, update on quotes, quote_items to authenticated;
grant select, insert, delete on quote_notes to authenticated;
grant insert on contact_messages to anon, authenticated;
grant select, delete on contact_messages to authenticated;
grant all on profiles, categories, products, quotes, quote_items, quote_notes, contact_messages to service_role;
revoke execute on function submit_quote(jsonb,text,text,text,text), respond_to_quote(bigint,boolean) from public, anon;
grant execute on function submit_quote(jsonb,text,text,text,text), respond_to_quote(bigint,boolean) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-images', 'product-images', true, 2097152, array['image/jpeg','image/png','image/webp']) on conflict (id) do nothing;
create policy product_images_admin on storage.objects for all to authenticated
  using (bucket_id = 'product-images' and public.is_admin()) with check (bucket_id = 'product-images' and public.is_admin());
commit;
