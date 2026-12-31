-- Access control & defense-in-depth hardening migration (apply after user review & OK).
begin;

-- 1. Lock search_path on trigger functions to prevent search-path shadowing.
create or replace function public.touch_quote()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create or replace function public.lock_quote_items()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.quantity, new.base_rate, new.gst_percent, new.requested_rate, new.final_negotiated_rate)
     is distinct from (old.quantity, old.base_rate, old.gst_percent, old.requested_rate, old.final_negotiated_rate)
     and exists (
       select 1 from public.quotes
       where id = old.quote_id and status in ('accepted', 'dispatched')
     ) then
    raise exception 'Rates are locked after the customer accepts';
  end if;
  return new;
end;
$$;

-- 2. Harden RPC input validation (fail closed, explicit bounds & array type checks).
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

  insert into public.quotes (user_id, business_name, delivery_address, phone, customer_note)
  values (auth.uid(), nullif(trim(coalesce(p_business, '')), ''), trim(p_address), trim(p_phone), nullif(trim(coalesce(p_note, '')), ''))
  returning id into qid;

  for i in select * from jsonb_array_elements(p_items) loop
    v_qty := (i->>'quantity')::integer;
    if v_qty is null or v_qty not between 1 and 10000 then
      raise exception 'Each quantity must be between 1 and 10000';
    end if;
    v_req := nullif(i->>'requested_rate', '')::numeric;
    if v_req is not null and v_req <= 0 then
      raise exception 'Requested rate must be positive';
    end if;

    select * into p
    from public.products
    where id = (i->>'product_id')::bigint and is_active;
    if not found then
      raise exception 'A product in your cart is no longer available';
    end if;

    insert into public.quote_items (
      quote_id, product_id, name_en, uom, base_rate, gst_percent, quantity, requested_rate
    ) values (
      qid, p.id, p.name_en, p.uom, p.base_rate, p.gst_percent, v_qty, v_req
    );
  end loop;

  return qid;
end;
$$;

create or replace function public.respond_to_quote(p_quote bigint, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Please log in';
  end if;
  if p_quote is null or p_accept is null then
    raise exception 'Invalid quote response';
  end if;

  update public.quotes
  set status = (case when p_accept then 'accepted' else 'declined' end)::public.quote_status
  where id = p_quote
    and user_id = auth.uid()
    and status = 'finalized';

  if not found then
    raise exception 'This quote is not open for a response';
  end if;
end;
$$;

-- 3. Scope RLS policies explicitly to intended roles (TO authenticated / TO anon) instead of {public}.
drop policy if exists profile_read on public.profiles;
create policy profile_read on public.profiles for select to authenticated
  using (id = (select auth.uid()) or public.is_admin());

drop policy if exists profile_update on public.profiles;
create policy profile_update on public.profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

drop policy if exists category_read on public.categories;
create policy category_read on public.categories for select to anon, authenticated
  using (true);

drop policy if exists category_admin on public.categories;
create policy category_admin on public.categories for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists product_read on public.products;
create policy product_public_read on public.products for select to anon
  using (is_active);
create policy product_auth_read on public.products for select to authenticated
  using (is_active or public.is_admin());

drop policy if exists product_admin on public.products;
create policy product_admin on public.products for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists quote_read on public.quotes;
create policy quote_read on public.quotes for select to authenticated
  using (user_id = (select auth.uid()) or public.is_admin());

drop policy if exists quote_admin on public.quotes;
create policy quote_admin on public.quotes for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists item_read on public.quote_items;
create policy item_read on public.quote_items for select to authenticated
  using (
    exists (
      select 1 from public.quotes q
      where q.id = quote_id
        and (q.user_id = (select auth.uid()) or public.is_admin())
    )
  );

drop policy if exists item_admin on public.quote_items;
create policy item_admin on public.quote_items for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists note_admin on public.quote_notes;
create policy note_admin on public.quote_notes for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists message_send on public.contact_messages;
create policy message_send on public.contact_messages for insert to anon, authenticated
  with check (true);

drop policy if exists message_read on public.contact_messages;
create policy message_read on public.contact_messages for select to authenticated
  using (public.is_admin());

drop policy if exists message_delete on public.contact_messages;
create policy message_delete on public.contact_messages for delete to authenticated
  using (public.is_admin());

-- 4. Revoke direct API execution from trigger & helper functions (minimum privilege).
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.refresh_quote_total() from public, anon, authenticated;
revoke all on function public.touch_quote() from public, anon, authenticated;
revoke all on function public.lock_quote_items() from public, anon, authenticated;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;
revoke execute on function public.submit_quote(jsonb, text, text, text, text) from public, anon;
grant execute on function public.submit_quote(jsonb, text, text, text, text) to authenticated;
revoke execute on function public.respond_to_quote(bigint, boolean) from public, anon;
grant execute on function public.respond_to_quote(bigint, boolean) to authenticated;

commit;
