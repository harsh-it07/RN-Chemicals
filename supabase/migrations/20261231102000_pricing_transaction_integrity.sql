-- Pricing, rounding, snapshot immutability, and order state-transition integrity.
begin;

-- 1. Numeric sanity constraints on order snapshots and totals.
alter table public.quotes
  drop constraint if exists quotes_total_amount_check,
  add constraint quotes_total_amount_check check (total_amount >= 0 and total_amount < 10000000000);

alter table public.quote_items
  drop constraint if exists quote_items_base_rate_check,
  add constraint quote_items_base_rate_check check (base_rate > 0 and base_rate < 100000000),
  drop constraint if exists quote_items_gst_percent_check,
  add constraint quote_items_gst_percent_check check (gst_percent >= 0 and gst_percent <= 40),
  drop constraint if exists quote_items_requested_rate_finite_check,
  add constraint quote_items_requested_rate_finite_check check (requested_rate is null or (requested_rate > 0 and requested_rate < 100000000)),
  drop constraint if exists quote_items_final_rate_finite_check,
  add constraint quote_items_final_rate_finite_check check (final_negotiated_rate is null or (final_negotiated_rate > 0 and final_negotiated_rate < 100000000));

-- 2. Consistent per-line rounding helper matching client calcOrderTotals() to the exact paisa.
create or replace function public.compute_quote_total(p_quote_id bigint)
returns numeric(12,2)
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    sum(
      round((quantity * round(coalesce(final_negotiated_rate, base_rate), 2))::numeric, 2)
      + round((round((quantity * round(coalesce(final_negotiated_rate, base_rate), 2))::numeric, 2) * gst_percent / 100.0)::numeric, 2)
    ),
    0
  )::numeric(12,2)
  from public.quote_items
  where quote_id = p_quote_id;
$$;
revoke all on function public.compute_quote_total(bigint) from public, anon, authenticated;

create or replace function public.refresh_quote_total()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  q bigint := coalesce(new.quote_id, old.quote_id);
begin
  update public.quotes
  set total_amount = public.compute_quote_total(q)
  where id = q;
  return null;
end;
$$;
revoke all on function public.refresh_quote_total() from public, anon, authenticated;

-- 3. Protect quote integrity: immutable ownership/timestamps, server-derived total_amount, valid status transitions.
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

  -- Always derive total_amount from trusted line items; ignore any client-supplied total.
  new.total_amount := public.compute_quote_total(old.id);
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.protect_quote_integrity() from public, anon, authenticated;

drop trigger if exists quotes_touch on public.quotes;
create trigger quotes_protect
  before update on public.quotes
  for each row execute function public.protect_quote_integrity();

-- 4. Lock historical snapshot columns on quote_items & freeze terminal/accepted orders.
create or replace function public.lock_quote_items()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status public.quote_status;
begin
  -- Allow FK ON DELETE SET NULL when a product is deleted from catalog, but reject reassignment.
  if (new.id, new.quote_id, new.name_en, new.uom, new.base_rate, new.gst_percent, new.requested_rate)
     is distinct from (old.id, old.quote_id, old.name_en, old.uom, old.base_rate, old.gst_percent, old.requested_rate)
     or (new.product_id is not null and new.product_id is distinct from old.product_id) then
    raise exception 'Snapshot item fields cannot be modified';
  end if;

  if (new.quantity, new.final_negotiated_rate) is distinct from (old.quantity, old.final_negotiated_rate) then
    select status into v_status from public.quotes where id = old.quote_id;
    if v_status in ('accepted', 'dispatched', 'declined', 'cancelled') then
      raise exception 'Rates and quantities are locked when order status is %', v_status;
    end if;
  end if;

  if new.final_negotiated_rate is not null then
    if new.final_negotiated_rate::text in ('NaN', 'Infinity', '-Infinity')
       or new.final_negotiated_rate <= 0
       or new.final_negotiated_rate >= 100000000 then
      raise exception 'Final negotiated rate must be a valid positive amount';
    end if;
    new.final_negotiated_rate := round(new.final_negotiated_rate, 2);
    if new.final_negotiated_rate <= 0 then
      raise exception 'Final negotiated rate must be a valid positive amount';
    end if;
  end if;

  return new;
end;
$$;
revoke all on function public.lock_quote_items() from public, anon, authenticated;

-- 5. Hardened submit_quote: strict object/array/integer/bounds validation, duplicate rejection, server-side prices only.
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

    if coalesce(i->>'product_id', '') !~ '^[1-9][0-9]*$' then
      raise exception 'Invalid product id';
    end if;
    v_pid := (i->>'product_id')::bigint;
    if v_pid = any(v_seen) then
      raise exception 'Duplicate product in cart';
    end if;
    v_seen := array_append(v_seen, v_pid);

    v_qty_raw := coalesce(i->>'quantity', '');
    if v_qty_raw !~ '^[1-9][0-9]*$' or length(v_qty_raw) > 5 then
      raise exception 'Each quantity must be a whole number between 1 and 10000';
    end if;
    v_qty := v_qty_raw::integer;
    if v_qty not between 1 and 10000 then
      raise exception 'Each quantity must be between 1 and 10000';
    end if;

    v_req := nullif(trim(coalesce(i->>'requested_rate', '')), '')::numeric;
    if v_req is not null then
      if v_req::text in ('NaN', 'Infinity', '-Infinity') or v_req <= 0 or v_req >= 100000000 then
        raise exception 'Requested rate must be a valid positive amount';
      end if;
      v_req := round(v_req, 2);
      if v_req <= 0 then
        raise exception 'Requested rate must be a valid positive amount';
      end if;
    end if;

    select * into p
    from public.products
    where id = v_pid and is_active;
    if not found then
      raise exception 'A product in your cart is no longer available';
    end if;

    -- Always copy authoritative name, unit, base_rate, and gst_percent from public.products.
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

commit;
