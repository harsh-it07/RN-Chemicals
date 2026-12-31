-- Transactional pricing, rounding, snapshot-immutability, and state-machine test suite.
-- Safe to run anywhere: rolls back all fixtures and DDL checks at the end.
begin;
create temp table _tx_results(check_name text, passed boolean, detail text) on commit drop;
grant insert on _tx_results to authenticated, anon, postgres;

do $$
declare
  v_user uuid := gen_random_uuid();
  v_admin uuid := gen_random_uuid();
  v_p1 bigint;
  v_p1_rate numeric;
  v_p1_gst numeric;
  v_p2 bigint;
  v_p2_rate numeric;
  v_p2_gst numeric;
  v_qid bigint;
  v_qi1 bigint;
  v_total numeric(12,2);
  v_expected numeric(12,2);
begin
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values
    ('00000000-0000-0000-0000-000000000000', v_user,  'authenticated', 'authenticated', 'tx_user@test.invalid', 'x', now(), '{}', '{"full_name":"TX Buyer"}', now(), now()),
    ('00000000-0000-0000-0000-000000000000', v_admin, 'authenticated', 'authenticated', 'tx_adm@test.invalid', 'x', now(), '{}', '{"full_name":"TX Admin"}', now(), now());
  update public.profiles set role = 'admin' where id = v_admin;

  select id, base_rate, gst_percent into v_p1, v_p1_rate, v_p1_gst from public.products where is_active order by gst_percent desc, id limit 1;
  select id, base_rate, gst_percent into v_p2, v_p2_rate, v_p2_gst from public.products where is_active and id <> v_p1 order by id limit 1;

  -- Act as authenticated buyer
  perform set_config('request.jwt.claims', json_build_object('sub', v_user::text, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);

  -- 1. Client-injected base_rate / gst_percent / total_amount inside p_items must be IGNORED
  v_qid := public.submit_quote(
    jsonb_build_array(
      jsonb_build_object('product_id', v_p1, 'quantity', 3, 'base_rate', 0.01, 'gst_percent', 0, 'total_amount', 0.03, 'requested_rate', 10),
      jsonb_build_object('product_id', v_p2, 'quantity', 2, 'base_rate', 0.01, 'gst_percent', 0)
    ),
    'TX Test Hotel', 'MI Road, Jaipur 302001', '9876543210', 'Tamper attempt'
  );

  v_expected :=
    (round((3 * round(v_p1_rate, 2))::numeric, 2) + round((round((3 * round(v_p1_rate, 2))::numeric, 2) * v_p1_gst / 100.0)::numeric, 2))
    + (round((2 * round(v_p2_rate, 2))::numeric, 2) + round((round((2 * round(v_p2_rate, 2))::numeric, 2) * v_p2_gst / 100.0)::numeric, 2));

  select total_amount into v_total from public.quotes where id = v_qid;
  insert into _tx_results values ('Client-injected base_rate/gst/total ignored in submit_quote', v_total = v_expected, format('got=%s expected=%s', v_total, v_expected));

  -- 2. Reject duplicate product_id in same cart
  begin
    perform public.submit_quote(
      jsonb_build_array(
        jsonb_build_object('product_id', v_p1, 'quantity', 5000),
        jsonb_build_object('product_id', v_p1, 'quantity', 5000)
      ),
      'TX', 'MI Road Jaipur', '9876543210', null
    );
    insert into _tx_results values ('Reject duplicate product_id in cart', false, 'unexpectedly allowed');
  exception when others then
    insert into _tx_results values ('Reject duplicate product_id in cart', true, sqlerrm);
  end;

  -- 3. Reject fractional / zero / overflow quantity
  begin
    perform public.submit_quote(jsonb_build_array(jsonb_build_object('product_id', v_p1, 'quantity', 1.5)), 'TX', 'MI Road Jaipur', '9876543210', null);
    insert into _tx_results values ('Reject fractional quantity', false, 'unexpectedly allowed');
  exception when others then
    insert into _tx_results values ('Reject fractional quantity', true, sqlerrm);
  end;

  begin
    perform public.submit_quote(jsonb_build_array(jsonb_build_object('product_id', v_p1, 'quantity', 10001)), 'TX', 'MI Road Jaipur', '9876543210', null);
    insert into _tx_results values ('Reject quantity > 10000', false, 'unexpectedly allowed');
  exception when others then
    insert into _tx_results values ('Reject quantity > 10000', true, sqlerrm);
  end;

  -- 4. Reject negative/zero/NaN requested_rate
  begin
    perform public.submit_quote(jsonb_build_array(jsonb_build_object('product_id', v_p1, 'quantity', 1, 'requested_rate', -5)), 'TX', 'MI Road Jaipur', '9876543210', null);
    insert into _tx_results values ('Reject negative requested_rate', false, 'unexpectedly allowed');
  exception when others then
    insert into _tx_results values ('Reject negative requested_rate', true, sqlerrm);
  end;

  begin
    perform public.submit_quote(jsonb_build_array(jsonb_build_object('product_id', v_p1, 'quantity', 1, 'requested_rate', 'NaN')), 'TX', 'MI Road Jaipur', '9876543210', null);
    insert into _tx_results values ('Reject NaN requested_rate', false, 'unexpectedly allowed');
  exception when others then
    insert into _tx_results values ('Reject NaN requested_rate', true, sqlerrm);
  end;

  -- Switch to Admin
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin::text, 'role', 'authenticated')::text, true);
  select id into v_qi1 from public.quote_items where quote_id = v_qid and product_id = v_p1;

  -- 5. Direct tampering with quotes.total_amount must be overwritten by server calculation
  update public.quotes set total_amount = 0.01 where id = v_qid;
  select total_amount into v_total from public.quotes where id = v_qid;
  insert into _tx_results values ('Direct quotes.total_amount tamper overwritten by server', v_total = v_expected, format('got=%s expected=%s', v_total, v_expected));

  -- 6. Changing quotes.user_id must fail
  begin
    update public.quotes set user_id = v_admin where id = v_qid;
    insert into _tx_results values ('Immutable quotes.user_id enforced', false, 'unexpectedly allowed');
  exception when others then
    insert into _tx_results values ('Immutable quotes.user_id enforced', true, sqlerrm);
  end;

  -- 7. Changing historical snapshot columns on quote_items must fail
  begin
    update public.quote_items set base_rate = 0.01 where id = v_qi1;
    insert into _tx_results values ('Immutable quote_items.base_rate enforced', false, 'unexpectedly allowed');
  exception when others then
    insert into _tx_results values ('Immutable quote_items.base_rate enforced', true, sqlerrm);
  end;

  begin
    update public.quote_items set gst_percent = case when v_p1_gst = 0 then 18 else 0 end where id = v_qi1;
    insert into _tx_results values ('Immutable quote_items.gst_percent enforced', false, 'unexpectedly allowed');
  exception when others then
    insert into _tx_results values ('Immutable quote_items.gst_percent enforced', true, sqlerrm);
  end;

  begin
    update public.quote_items set product_id = v_p2 where id = v_qi1;
    insert into _tx_results values ('Reject quote_items.product_id reassignment', false, 'unexpectedly allowed');
  exception when others then
    insert into _tx_results values ('Reject quote_items.product_id reassignment', true, sqlerrm);
  end;

  begin
    update public.quote_items set final_negotiated_rate = 'NaN'::numeric where id = v_qi1;
    insert into _tx_results values ('Reject NaN final_negotiated_rate', false, 'unexpectedly allowed');
  exception when others then
    insert into _tx_results values ('Reject NaN final_negotiated_rate', true, sqlerrm);
  end;

  -- 8. Invalid status skip pending -> dispatched must fail
  begin
    update public.quotes set status = 'dispatched' where id = v_qid;
    insert into _tx_results values ('Reject invalid transition pending -> dispatched', false, 'unexpectedly allowed');
  exception when others then
    insert into _tx_results values ('Reject invalid transition pending -> dispatched', true, sqlerrm);
  end;

  -- 9. Valid negotiation -> finalized -> customer accept -> lock -> dispatched -> immutable
  update public.quote_items set final_negotiated_rate = 50.00 where id = v_qi1;
  update public.quotes set status = 'negotiating' where id = v_qid;
  update public.quotes set status = 'finalized' where id = v_qid;

  perform set_config('request.jwt.claims', json_build_object('sub', v_user::text, 'role', 'authenticated')::text, true);
  perform public.respond_to_quote(v_qid, true);

  perform set_config('request.jwt.claims', json_build_object('sub', v_admin::text, 'role', 'authenticated')::text, true);
  begin
    update public.quote_items set final_negotiated_rate = 1 where id = v_qi1;
    insert into _tx_results values ('Accepted order locks final_negotiated_rate', false, 'unexpectedly allowed');
  exception when others then
    insert into _tx_results values ('Accepted order locks final_negotiated_rate', true, sqlerrm);
  end;

  update public.quotes set status = 'dispatched' where id = v_qid;
  begin
    update public.quotes set status = 'pending' where id = v_qid;
    insert into _tx_results values ('Dispatched order cannot revert to pending', false, 'unexpectedly allowed');
  exception when others then
    insert into _tx_results values ('Dispatched order cannot revert to pending', true, sqlerrm);
  end;

  perform set_config('role', 'postgres', true);
  if exists (select 1 from _tx_results where not passed) then
    raise exception 'Transaction integrity test failure detected!';
  end if;
end $$;

select check_name, passed, detail from _tx_results order by passed asc, check_name;
rollback;
