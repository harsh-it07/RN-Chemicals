-- Boundary-value tests for quantities, inventory constraints, duplicate SKUs, and atomic deduct/restock RPCs.
-- Safe to run anywhere: rolls back all fixtures at the end.
begin;
create temp table _qty_results(check_name text, passed boolean, detail text) on commit drop;
grant insert on _qty_results to authenticated, anon, postgres;

do $$
declare
  v_user uuid := gen_random_uuid();
  v_admin uuid := gen_random_uuid();
  v_cat bigint;
  v_p_untracked bigint;
  v_p_zero bigint;
  v_p_low bigint;
  v_p_five bigint;
  v_q_ok bigint;
  v_q_over bigint;
  v_q_cancel bigint;
  v_q_untracked bigint;
  v_stock integer;
  v_deducted integer;
  v_restocked integer;
begin
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values
    ('00000000-0000-0000-0000-000000000000', v_user,  'authenticated', 'authenticated', 'qty_user@test.invalid', 'x', now(), '{}', '{"full_name":"QTY Buyer"}', now(), now()),
    ('00000000-0000-0000-0000-000000000000', v_admin, 'authenticated', 'authenticated', 'qty_adm@test.invalid',  'x', now(), '{}', '{"full_name":"QTY Admin"}', now(), now());
  update public.profiles set role = 'admin' where id = v_admin;

  select id into v_cat from public.categories order by id limit 1;
  select id into v_p_untracked from public.products where is_active and stock is null order by id limit 1;

  insert into public.products (category_id, name_en, uom, base_rate, gst_percent, price_list, stock, is_active)
  values (v_cat, '__QTY_ZERO__', 'PCS', 50, 18, 'pratap_nagar', 0, true) returning id into v_p_zero;
  insert into public.products (category_id, name_en, uom, base_rate, gst_percent, price_list, stock, is_active)
  values (v_cat, '__QTY_LOW__', 'PCS', 50, 18, 'pratap_nagar', 3, true) returning id into v_p_low;
  insert into public.products (category_id, name_en, uom, base_rate, gst_percent, price_list, stock, is_active)
  values (v_cat, '__QTY_FIVE__', 'PCS', 50, 18, 'pratap_nagar', 5, true) returning id into v_p_five;

  -- 1. DB CHECK constraints on products (stock & finite base_rate)
  begin
    update public.products set stock = -1 where id = v_p_five;
    insert into _qty_results values ('DB rejects products.stock = -1', false, 'unexpectedly allowed');
  exception when check_violation then
    insert into _qty_results values ('DB rejects products.stock = -1', true, sqlerrm);
  end;

  begin
    update public.products set stock = 1000001 where id = v_p_five;
    insert into _qty_results values ('DB rejects products.stock = 1000001', false, 'unexpectedly allowed');
  exception when check_violation then
    insert into _qty_results values ('DB rejects products.stock = 1000001', true, sqlerrm);
  end;

  begin
    update public.products set stock = 1000000 where id = v_p_five;
    update public.products set stock = 5 where id = v_p_five;
    insert into _qty_results values ('DB allows products.stock = 1000000 boundary', true, 'ok');
  exception when others then
    insert into _qty_results values ('DB allows products.stock = 1000000 boundary', false, sqlerrm);
  end;

  begin
    update public.products set base_rate = 'NaN'::numeric where id = v_p_five;
    insert into _qty_results values ('DB rejects products.base_rate = NaN', false, 'unexpectedly allowed');
  exception when check_violation then
    insert into _qty_results values ('DB rejects products.base_rate = NaN', true, sqlerrm);
  end;

  -- 2. Buyer quantity boundary checks on submit_quote
  perform set_config('request.jwt.claims', json_build_object('sub', v_user::text, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);

  -- Exact boundaries 1 and 10000 succeed on untracked item
  v_q_untracked := public.submit_quote(
    jsonb_build_array(jsonb_build_object('product_id', v_p_untracked, 'quantity', 1)),
    'QTY Hotel', 'MI Road Jaipur', '9876543210', null
  );
  insert into _qty_results values ('submit_quote accepts quantity = 1', v_q_untracked is not null, format('qid=%s', v_q_untracked));

  perform public.submit_quote(
    jsonb_build_array(jsonb_build_object('product_id', v_p_untracked, 'quantity', 10000)),
    'QTY Hotel', 'MI Road Jaipur', '9876543210', null
  );
  insert into _qty_results values ('submit_quote accepts quantity = 10000', true, 'ok');

  -- Reject 0, -1, 10001, 1.0, 1.5, string "5", boolean true, scientific 1e2, string product_id "1"
  for v_stock in 1..9 loop
    declare
      v_payload jsonb;
      v_label text;
    begin
      case v_stock
        when 1 then v_payload := jsonb_build_object('product_id', v_p_untracked, 'quantity', 0); v_label := 'quantity = 0';
        when 2 then v_payload := jsonb_build_object('product_id', v_p_untracked, 'quantity', -1); v_label := 'quantity = -1';
        when 3 then v_payload := jsonb_build_object('product_id', v_p_untracked, 'quantity', 10001); v_label := 'quantity = 10001';
        when 4 then v_payload := jsonb_build_object('product_id', v_p_untracked, 'quantity', 1.0); v_label := 'quantity = 1.0';
        when 5 then v_payload := jsonb_build_object('product_id', v_p_untracked, 'quantity', 1.5); v_label := 'quantity = 1.5';
        when 6 then v_payload := jsonb_build_object('product_id', v_p_untracked, 'quantity', '5'); v_label := 'quantity = "5" (string)';
        when 7 then v_payload := jsonb_build_object('product_id', v_p_untracked, 'quantity', true); v_label := 'quantity = true';
        when 8 then v_payload := jsonb_build_object('product_id', v_p_untracked, 'quantity', '1e2'); v_label := 'quantity = "1e2"';
        when 9 then v_payload := jsonb_build_object('product_id', v_p_untracked::text, 'quantity', 1); v_label := 'product_id = string';
      end case;
      perform public.submit_quote(jsonb_build_array(v_payload), 'QTY', 'MI Road Jaipur', '9876543210', null);
      insert into _qty_results values ('submit_quote rejects ' || v_label, false, 'unexpectedly allowed');
    exception when others then
      insert into _qty_results values ('submit_quote rejects ' || v_label, true, sqlerrm);
    end;
  end loop;

  -- Cart length boundaries: 0 and 101 rejected
  begin
    perform public.submit_quote('[]'::jsonb, 'QTY', 'MI Road Jaipur', '9876543210', null);
    insert into _qty_results values ('submit_quote rejects empty cart (0 items)', false, 'unexpectedly allowed');
  exception when others then
    insert into _qty_results values ('submit_quote rejects empty cart (0 items)', true, sqlerrm);
  end;

  begin
    perform public.submit_quote(
      (select jsonb_agg(jsonb_build_object('product_id', g, 'quantity', 1)) from generate_series(1, 101) g),
      'QTY', 'MI Road Jaipur', '9876543210', null
    );
    insert into _qty_results values ('submit_quote rejects cart > 100 items', false, 'unexpectedly allowed');
  exception when others then
    insert into _qty_results values ('submit_quote rejects cart > 100 items', true, sqlerrm);
  end;

  -- Tracked stock boundaries at checkout
  begin
    perform public.submit_quote(jsonb_build_array(jsonb_build_object('product_id', v_p_zero, 'quantity', 1)), 'QTY', 'MI Road Jaipur', '9876543210', null);
    insert into _qty_results values ('submit_quote rejects out-of-stock tracked item (stock=0)', false, 'unexpectedly allowed');
  exception when others then
    insert into _qty_results values ('submit_quote rejects out-of-stock tracked item (stock=0)', true, sqlerrm);
  end;

  begin
    perform public.submit_quote(jsonb_build_array(jsonb_build_object('product_id', v_p_five, 'quantity', 6)), 'QTY', 'MI Road Jaipur', '9876543210', null);
    insert into _qty_results values ('submit_quote rejects quantity > available stock (6 > 5)', false, 'unexpectedly allowed');
  exception when others then
    insert into _qty_results values ('submit_quote rejects quantity > available stock (6 > 5)', true, sqlerrm);
  end;

  -- Valid orders for atomic deduction & restock tests
  v_q_ok := public.submit_quote(
    jsonb_build_array(
      jsonb_build_object('product_id', v_p_low, 'quantity', 2),
      jsonb_build_object('product_id', v_p_five, 'quantity', 4)
    ),
    'QTY Hotel', 'MI Road Jaipur', '9876543210', null
  );
  v_q_over := public.submit_quote(
    jsonb_build_array(
      jsonb_build_object('product_id', v_p_low, 'quantity', 1),
      jsonb_build_object('product_id', v_p_five, 'quantity', 3)
    ),
    'QTY Hotel', 'MI Road Jaipur', '9876543210', null
  );
  v_q_cancel := public.submit_quote(
    jsonb_build_array(jsonb_build_object('product_id', v_p_low, 'quantity', 1)),
    'QTY Hotel', 'MI Road Jaipur', '9876543210', null
  );

  -- Non-admin cannot call deduct_quote_stock or restock_quote_stock
  begin
    perform public.deduct_quote_stock(v_q_ok);
    insert into _qty_results values ('Non-admin rejected from deduct_quote_stock', false, 'unexpectedly allowed');
  exception when others then
    insert into _qty_results values ('Non-admin rejected from deduct_quote_stock', true, sqlerrm);
  end;

  begin
    perform public.restock_quote_stock(v_q_ok);
    insert into _qty_results values ('Non-admin rejected from restock_quote_stock', false, 'unexpectedly allowed');
  exception when others then
    insert into _qty_results values ('Non-admin rejected from restock_quote_stock', true, sqlerrm);
  end;

  -- 3. Admin atomic deduction, double-deduct guard, insufficient-stock rollback, and cancellation restock
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin::text, 'role', 'authenticated')::text, true);

  -- Pending order rejected
  begin
    perform public.deduct_quote_stock(v_q_ok);
    insert into _qty_results values ('deduct_quote_stock rejects pending order', false, 'unexpectedly allowed');
  exception when others then
    insert into _qty_results values ('deduct_quote_stock rejects pending order', true, sqlerrm);
  end;

  -- Direct client tamper on stock_deducted_at rejected
  begin
    update public.quotes set stock_deducted_at = now() where id = v_q_ok;
    insert into _qty_results values ('Direct stock_deducted_at tamper blocked', false, 'unexpectedly allowed');
  exception when others then
    insert into _qty_results values ('Direct stock_deducted_at tamper blocked', true, sqlerrm);
  end;

  -- Finalize & accept v_q_ok, v_q_over, v_q_cancel
  update public.quotes set status = 'finalized' where id in (v_q_ok, v_q_over, v_q_cancel);
  update public.quotes set status = 'accepted' where id in (v_q_ok, v_q_over, v_q_cancel);

  -- Deduct v_q_ok: low 3->1, five 5->1
  v_deducted := public.deduct_quote_stock(v_q_ok);
  select stock into v_stock from public.products where id = v_p_low;
  insert into _qty_results values ('deduct_quote_stock decrements atomically', v_deducted = 2 and v_stock = 1, format('count=%s low_stock=%s', v_deducted, v_stock));

  -- Second call rejected (idempotent)
  begin
    perform public.deduct_quote_stock(v_q_ok);
    insert into _qty_results values ('deduct_quote_stock prevents double deduction', false, 'unexpectedly allowed');
  exception when others then
    insert into _qty_results values ('deduct_quote_stock prevents double deduction', true, sqlerrm);
  end;

  -- v_q_over needs low:1 (ok, 1->0) and five:3 (fail, only 1 left) => low MUST remain 1 (atomic rollback!)
  begin
    perform public.deduct_quote_stock(v_q_over);
    insert into _qty_results values ('deduct_quote_stock aborts atomically on insufficient stock', false, 'unexpectedly allowed');
  exception when others then
    select stock into v_stock from public.products where id = v_p_low;
    insert into _qty_results values ('deduct_quote_stock aborts atomically on insufficient stock', v_stock = 1, format('low_stock_after_fail=%s err=%s', v_stock, sqlerrm));
  end;

  -- Deduct v_q_cancel (low 1->0), try restock before cancel (must fail), cancel, restock (0->1), double-restock (must fail)
  perform public.deduct_quote_stock(v_q_cancel);
  begin
    perform public.restock_quote_stock(v_q_cancel);
    insert into _qty_results values ('restock_quote_stock rejects non-cancelled order', false, 'unexpectedly allowed');
  exception when others then
    insert into _qty_results values ('restock_quote_stock rejects non-cancelled order', true, sqlerrm);
  end;

  update public.quotes set status = 'cancelled' where id = v_q_cancel;
  v_restocked := public.restock_quote_stock(v_q_cancel);
  select stock into v_stock from public.products where id = v_p_low;
  insert into _qty_results values ('restock_quote_stock restores exact cancelled quantity', v_restocked = 1 and v_stock = 1, format('count=%s low_stock=%s', v_restocked, v_stock));

  begin
    perform public.restock_quote_stock(v_q_cancel);
    insert into _qty_results values ('restock_quote_stock prevents double restock', false, 'unexpectedly allowed');
  exception when others then
    insert into _qty_results values ('restock_quote_stock prevents double restock', true, sqlerrm);
  end;

  -- Untracked-only order cannot be falsely marked deducted
  update public.quotes set status = 'finalized' where id = v_q_untracked;
  update public.quotes set status = 'accepted' where id = v_q_untracked;
  begin
    perform public.deduct_quote_stock(v_q_untracked);
    insert into _qty_results values ('deduct_quote_stock rejects untracked-only order', false, 'unexpectedly allowed');
  exception when others then
    insert into _qty_results values ('deduct_quote_stock rejects untracked-only order', true, sqlerrm);
  end;

  -- DB-level duplicate SKU unique index check (postgres role)
  perform set_config('role', 'postgres', true);
  begin
    insert into public.quote_items (quote_id, product_id, name_en, uom, base_rate, gst_percent, quantity)
    values (v_q_ok, v_p_low, '__QTY_LOW__', 'PCS', 50, 18, 1);
    insert into _qty_results values ('DB unique index blocks duplicate (quote_id, product_id)', false, 'unexpectedly allowed');
  exception when unique_violation then
    insert into _qty_results values ('DB unique index blocks duplicate (quote_id, product_id)', true, sqlerrm);
  end;

  -- DB-level stock timestamp consistency check (bypass trigger flag to verify CHECK constraint directly)
  begin
    perform set_config('app.allow_stock_mark', '1', true);
    update public.quotes set stock_restocked_at = now(), stock_deducted_at = null where id = v_q_untracked;
    perform set_config('app.allow_stock_mark', '', true);
    insert into _qty_results values ('DB rejects restocked without deducted timestamp', false, 'unexpectedly allowed');
  exception when check_violation then
    perform set_config('app.allow_stock_mark', '', true);
    insert into _qty_results values ('DB rejects restocked without deducted timestamp', true, sqlerrm);
  end;

  if exists (select 1 from _qty_results where not passed) then
    raise exception 'Quantity integrity test failure detected!';
  end if;
end $$;

select check_name, passed, detail from _qty_results order by passed asc, check_name;
rollback;
