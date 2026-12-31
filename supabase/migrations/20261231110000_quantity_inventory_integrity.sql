-- Strict quantity, inventory bounds, duplicate-SKU constraint, and atomic stock deduction/restock RPCs.
begin;

-- 1. Finite & upper-bound CHECK constraints on products (closes Postgres 'NaN'::numeric > 0 loophole).
alter table public.products
  drop constraint if exists products_base_rate_check,
  add constraint products_base_rate_check check (base_rate > 0 and base_rate < 100000000),
  drop constraint if exists products_stock_check,
  add constraint products_stock_check check (stock is null or (stock >= 0 and stock <= 1000000));

-- 2. Database-level duplicate-SKU guard per order (allows multiple NULLs when a product is deleted).
create unique index if not exists quote_items_quote_product_uniq
  on public.quote_items (quote_id, product_id)
  where product_id is not null;

-- 3. Idempotency timestamps for inventory deduction & cancellation restock.
alter table public.quotes
  add column if not exists stock_deducted_at timestamptz,
  add column if not exists stock_restocked_at timestamptz;

alter table public.quotes
  drop constraint if exists quotes_stock_timestamps_check,
  add constraint quotes_stock_timestamps_check check (stock_restocked_at is null or stock_deducted_at is not null);

-- 4. Protect stock audit timestamps against direct client tampering.
create or replace function public.protect_quote_integrity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.id is distinct from old.id
     or new.user_id is distinct from old.user_id
     or new.created_at is distinct from old.created_at then
    raise exception 'Order identity fields cannot be changed';
  end if;

  if (new.stock_deducted_at is distinct from old.stock_deducted_at
      or new.stock_restocked_at is distinct from old.stock_restocked_at)
     and current_setting('app.allow_stock_mark', true) is distinct from '1' then
    raise exception 'Inventory deduction timestamps are managed by the server';
  end if;

  if new.status is distinct from old.status then
    if not (
      (old.status = 'pending' and new.status in ('negotiating', 'finalized', 'declined', 'cancelled'))
      or (old.status = 'negotiating' and new.status in ('finalized', 'declined', 'cancelled'))
      or (old.status = 'finalized' and new.status in ('negotiating', 'accepted', 'declined', 'cancelled'))
      or (old.status = 'accepted' and new.status in ('dispatched', 'cancelled'))
    ) then
      raise exception 'Invalid status transition from % to %', old.status, new.status;
    end if;
  end if;

  new.total_amount := public.compute_quote_total(old.id);
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.protect_quote_integrity() from public, anon, authenticated;

-- 5. Hardened submit_quote: require JSON numbers (no string coercion), strict positive integers, stock check for tracked items.
create or replace function public.submit_quote(
  p_items jsonb,
  p_business text,
  p_address text,
  p_phone text,
  p_note text default null
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  qid bigint;
  i jsonb;
  p public.products;
  v_pid bigint;
  v_seen bigint[] := '{}';
  v_qty_raw text;
  v_qty integer;
  v_req_type text;
  v_req numeric;
begin
  if auth.uid() is null then
    raise exception 'Please log in';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'Invalid cart format';
  end if;
  if jsonb_array_length(p_items) not between 1 and 100 then
    raise exception 'Cart needs 1 to 100 items';
  end if;
  if length(coalesce(p_business, '')) > 200 then
    raise exception 'Business name is too long';
  end if;
  if length(trim(coalesce(p_address, ''))) not between 5 and 500
     or coalesce(p_phone, '') !~ '^[0-9+ -]{10,15}$' then
    raise exception 'Enter a valid delivery address and phone number';
  end if;
  if length(coalesce(p_note, '')) > 1000 then
    raise exception 'Note is too long';
  end if;

  insert into public.quotes (user_id, status, total_amount, business_name, delivery_address, phone, customer_note)
  values (
    auth.uid(),
    'pending',
    0,
    nullif(trim(coalesce(p_business, '')), ''),
    trim(p_address),
    trim(p_phone),
    nullif(trim(coalesce(p_note, '')), '')
  )
  returning id into qid;

  for i in select * from jsonb_array_elements(p_items) loop
    if jsonb_typeof(i) <> 'object' then
      raise exception 'Invalid line item';
    end if;

    if jsonb_typeof(i->'product_id') <> 'number'
       or coalesce(i->>'product_id', '') !~ '^[1-9][0-9]*$'
       or length(i->>'product_id') > 18 then
      raise exception 'Invalid product id';
    end if;
    v_pid := (i->>'product_id')::bigint;
    if v_pid = any(v_seen) then
      raise exception 'Duplicate product in cart';
    end if;
    v_seen := array_append(v_seen, v_pid);

    if jsonb_typeof(i->'quantity') <> 'number' then
      raise exception 'Each quantity must be a whole number between 1 and 10000';
    end if;
    v_qty_raw := coalesce(i->>'quantity', '');
    if v_qty_raw !~ '^[1-9][0-9]*$' or length(v_qty_raw) > 5 then
      raise exception 'Each quantity must be a whole number between 1 and 10000';
    end if;
    v_qty := v_qty_raw::integer;
    if v_qty not between 1 and 10000 then
      raise exception 'Each quantity must be between 1 and 10000';
    end if;

    v_req := null;
    if i ? 'requested_rate' then
      v_req_type := jsonb_typeof(i->'requested_rate');
      if v_req_type <> 'null' then
        if v_req_type not in ('number', 'string') then
          raise exception 'Requested rate must be a valid positive amount';
        end if;
        v_req := nullif(trim(i->>'requested_rate'), '')::numeric;
        if v_req is not null then
          if v_req::text in ('NaN', 'Infinity', '-Infinity') or v_req <= 0 or v_req >= 100000000 then
            raise exception 'Requested rate must be a valid positive amount';
          end if;
          v_req := round(v_req, 2);
          if v_req <= 0 then
            raise exception 'Requested rate must be a valid positive amount';
          end if;
        end if;
      end if;
    end if;

    select * into p
    from public.products
    where id = v_pid and is_active;
    if not found then
      raise exception 'A product in your cart is no longer available';
    end if;

    if p.stock is not null then
      if p.stock = 0 then
        raise exception '% is currently out of stock', p.name_en;
      end if;
      if v_qty > p.stock then
        raise exception 'Requested quantity for % exceeds available stock (% left)', p.name_en, p.stock;
      end if;
    end if;

    insert into public.quote_items (
      quote_id, product_id, name_en, uom, base_rate, gst_percent, quantity, requested_rate
    ) values (
      qid, p.id, p.name_en, p.uom, round(p.base_rate, 2), round(p.gst_percent, 2), v_qty, v_req
    );
  end loop;

  return qid;
end;
$$;
revoke execute on function public.submit_quote(jsonb, text, text, text, text) from public, anon;
grant execute on function public.submit_quote(jsonb, text, text, text, text) to authenticated;

-- 6. Atomic, deadlock-free, idempotent inventory deduction RPC (admin only).
create or replace function public.deduct_quote_stock(p_quote_id bigint)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quote public.quotes;
  v_rec record;
  v_count integer := 0;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Admin access required';
  end if;
  if p_quote_id is null or p_quote_id < 1 then
    raise exception 'Invalid order id';
  end if;

  select * into v_quote
  from public.quotes
  where id = p_quote_id
  for update;
  if not found then
    raise exception 'Order not found';
  end if;
  if v_quote.status not in ('accepted', 'dispatched') then
    raise exception 'Stock can only be deducted for accepted or dispatched orders';
  end if;
  if v_quote.stock_deducted_at is not null then
    raise exception 'Stock has already been deducted for order #%', p_quote_id;
  end if;

  for v_rec in
    select qi.product_id, qi.quantity, qi.name_en, p.stock
    from public.quote_items qi
    join public.products p on p.id = qi.product_id
    where qi.quote_id = p_quote_id
      and qi.product_id is not null
      and p.stock is not null
    order by qi.product_id
    for update of p
  loop
    if v_rec.stock < v_rec.quantity then
      raise exception 'Insufficient stock for % (available: %, required: %)', v_rec.name_en, v_rec.stock, v_rec.quantity;
    end if;

    update public.products
    set stock = stock - v_rec.quantity
    where id = v_rec.product_id;

    v_count := v_count + 1;
  end loop;

  if v_count = 0 then
    raise exception 'No tracked inventory items to deduct for order #%', p_quote_id;
  end if;

  perform set_config('app.allow_stock_mark', '1', true);
  update public.quotes
  set stock_deducted_at = now()
  where id = p_quote_id;
  perform set_config('app.allow_stock_mark', '', true);

  return v_count;
end;
$$;
revoke execute on function public.deduct_quote_stock(bigint) from public, anon;
grant execute on function public.deduct_quote_stock(bigint) to authenticated;

-- 7. Atomic, deadlock-free, idempotent inventory restock RPC for cancelled orders (admin only).
create or replace function public.restock_quote_stock(p_quote_id bigint)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quote public.quotes;
  v_rec record;
  v_count integer := 0;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Admin access required';
  end if;
  if p_quote_id is null or p_quote_id < 1 then
    raise exception 'Invalid order id';
  end if;

  select * into v_quote
  from public.quotes
  where id = p_quote_id
  for update;
  if not found then
    raise exception 'Order not found';
  end if;
  if v_quote.status <> 'cancelled' then
    raise exception 'Only cancelled orders can be restocked';
  end if;
  if v_quote.stock_deducted_at is null then
    raise exception 'No stock deduction recorded for order #%', p_quote_id;
  end if;
  if v_quote.stock_restocked_at is not null then
    raise exception 'Stock has already been restocked for order #%', p_quote_id;
  end if;

  for v_rec in
    select qi.product_id, qi.quantity, qi.name_en, p.stock
    from public.quote_items qi
    join public.products p on p.id = qi.product_id
    where qi.quote_id = p_quote_id
      and qi.product_id is not null
      and p.stock is not null
    order by qi.product_id
    for update of p
  loop
    if v_rec.stock + v_rec.quantity > 1000000 then
      raise exception 'Restocking % would exceed maximum stock limit (1,000,000)', v_rec.name_en;
    end if;

    update public.products
    set stock = stock + v_rec.quantity
    where id = v_rec.product_id;

    v_count := v_count + 1;
  end loop;

  perform set_config('app.allow_stock_mark', '1', true);
  update public.quotes
  set stock_restocked_at = now()
  where id = p_quote_id;
  perform set_config('app.allow_stock_mark', '', true);

  return v_count;
end;
$$;
revoke execute on function public.restock_quote_stock(bigint) from public, anon;
grant execute on function public.restock_quote_stock(bigint) to authenticated;

commit;
