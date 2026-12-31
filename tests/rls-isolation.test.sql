-- Transactional cross-account isolation (BOLA / IDOR) test suite.
-- Safe to run against any environment: all fixtures and mutations roll back at the end.
begin;
create temp table _iso_results(check_name text, passed boolean, detail text) on commit drop;
grant insert on _iso_results to authenticated, anon, postgres;

do $$
declare
  v_user_a uuid := gen_random_uuid();
  v_user_b uuid := gen_random_uuid();
  v_admin  uuid := gen_random_uuid();
  v_cat    bigint;
  v_active_p bigint;
  v_inactive_p bigint;
  v_quote_a bigint;
  v_note_a bigint;
  v_msg_id bigint;
  v_cnt integer;
begin
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values
    ('00000000-0000-0000-0000-000000000000', v_user_a, 'authenticated', 'authenticated', 'iso_a@test.invalid', 'x', now(), '{}', '{"full_name":"User A"}', now(), now()),
    ('00000000-0000-0000-0000-000000000000', v_user_b, 'authenticated', 'authenticated', 'iso_b@test.invalid', 'x', now(), '{}', '{"full_name":"User B"}', now(), now()),
    ('00000000-0000-0000-0000-000000000000', v_admin,  'authenticated', 'authenticated', 'iso_adm@test.invalid', 'x', now(), '{}', '{"full_name":"Admin"}', now(), now());

  update public.profiles set role = 'admin' where id = v_admin;
  select id into v_cat from public.categories order by id limit 1;
  select id into v_active_p from public.products where is_active order by id limit 1;

  insert into public.products (category_id, name_en, uom, base_rate, gst_percent, price_list, is_active)
  values (v_cat, '__ISO_HIDDEN__', 'PCS', 100, 18, 'pratap_nagar', false)
  returning id into v_inactive_p;

  insert into public.contact_messages (name, phone, message)
  values ('Private Inquiry', '9876543210', 'Confidential wholesale inquiry')
  returning id into v_msg_id;

  -- User A creates Quote A
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  v_quote_a := public.submit_quote(
    jsonb_build_array(jsonb_build_object('product_id', v_active_p, 'quantity', 2, 'requested_rate', 50)),
    'Hotel A', 'Address A Jaipur', '9876543210', 'User A order'
  );

  -- Admin finalizes Quote A and attaches a private note
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin::text, 'role', 'authenticated')::text, true);
  update public.quotes set status = 'finalized' where id = v_quote_a;
  insert into public.quote_notes (quote_id, author_id, body)
  values (v_quote_a, v_admin, 'Internal margin note')
  returning id into v_note_a;

  -- User B cross-account checks
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_b::text, 'role', 'authenticated')::text, true);

  select count(*) into v_cnt from public.quotes where id = v_quote_a;
  insert into _iso_results values ('User B cannot read User A quote', v_cnt = 0, format('rows=%s', v_cnt));

  select count(*) into v_cnt from public.quote_items where quote_id = v_quote_a;
  insert into _iso_results values ('User B cannot read User A quote_items', v_cnt = 0, format('rows=%s', v_cnt));

  select count(*) into v_cnt from public.quote_notes where quote_id = v_quote_a;
  insert into _iso_results values ('User B cannot read User A quote_notes', v_cnt = 0, format('rows=%s', v_cnt));

  select count(*) into v_cnt from public.profiles where id = v_user_a;
  insert into _iso_results values ('User B cannot read User A profile', v_cnt = 0, format('rows=%s', v_cnt));

  update public.profiles set full_name = 'Hijacked' where id = v_user_a;
  get diagnostics v_cnt = row_count;
  insert into _iso_results values ('User B cannot update User A profile', v_cnt = 0, format('updated=%s', v_cnt));

  begin
    perform public.respond_to_quote(v_quote_a, true);
    insert into _iso_results values ('User B cannot accept User A finalized quote', false, 'unexpectedly allowed');
  exception when others then
    insert into _iso_results values ('User B cannot accept User A finalized quote', true, sqlerrm);
  end;

  select count(*) into v_cnt from public.contact_messages where id = v_msg_id;
  insert into _iso_results values ('User B cannot read contact_messages', v_cnt = 0, format('rows=%s', v_cnt));

  delete from public.contact_messages where id = v_msg_id;
  get diagnostics v_cnt = row_count;
  insert into _iso_results values ('User B cannot delete contact_messages', v_cnt = 0, format('deleted=%s', v_cnt));

  -- User A owner / non-admin checks
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);

  select count(*) into v_cnt from public.quotes where id = v_quote_a;
  insert into _iso_results values ('User A can read own quote', v_cnt = 1, format('rows=%s', v_cnt));

  select count(*) into v_cnt from public.quote_notes where quote_id = v_quote_a;
  insert into _iso_results values ('User A cannot read private admin quote_notes', v_cnt = 0, format('rows=%s', v_cnt));

  update public.quotes set status = 'dispatched' where id = v_quote_a;
  get diagnostics v_cnt = row_count;
  insert into _iso_results values ('User A cannot directly update own quote status', v_cnt = 0, format('updated=%s', v_cnt));

  update public.quote_items set final_negotiated_rate = 1 where quote_id = v_quote_a;
  get diagnostics v_cnt = row_count;
  insert into _iso_results values ('User A cannot tamper with own quote_items rate', v_cnt = 0, format('updated=%s', v_cnt));

  update public.products set base_rate = 1 where id = v_active_p;
  get diagnostics v_cnt = row_count;
  insert into _iso_results values ('Non-admin cannot modify products', v_cnt = 0, format('updated=%s', v_cnt));

  delete from public.products where id = v_active_p;
  get diagnostics v_cnt = row_count;
  insert into _iso_results values ('Non-admin cannot delete products', v_cnt = 0, format('deleted=%s', v_cnt));

  begin
    insert into public.categories (name) values ('__ISO_BAD_CAT__');
    insert into _iso_results values ('Non-admin cannot insert categories', false, 'unexpectedly allowed');
  exception when insufficient_privilege then
    insert into _iso_results values ('Non-admin cannot insert categories', true, 'RLS denied');
  end;

  select count(*) into v_cnt from public.products where id = v_inactive_p;
  insert into _iso_results values ('Non-admin cannot view inactive/hidden product', v_cnt = 0, format('rows=%s', v_cnt));

  begin
    perform public.submit_quote(
      jsonb_build_array(jsonb_build_object('product_id', v_inactive_p, 'quantity', 1)),
      'Hotel A', 'Address A Jaipur', '9876543210', null
    );
    insert into _iso_results values ('User A cannot quote inactive product ID', false, 'unexpectedly allowed');
  exception when others then
    insert into _iso_results values ('User A cannot quote inactive product ID', true, sqlerrm);
  end;

  begin
    perform public.submit_quote('{"not":"an array"}'::jsonb, 'Hotel A', 'Address A Jaipur', '9876543210', null);
    insert into _iso_results values ('submit_quote rejects non-array p_items', false, 'unexpectedly allowed');
  exception when others then
    insert into _iso_results values ('submit_quote rejects non-array p_items', true, sqlerrm);
  end;

  begin
    update public.profiles set role = 'admin' where id = v_user_a;
    insert into _iso_results values ('User A cannot escalate own role', false, 'unexpectedly allowed');
  exception when insufficient_privilege then
    insert into _iso_results values ('User A cannot escalate own role', true, 'column grant denied');
  end;

  begin
    update public.profiles set id = v_user_b where id = v_user_a;
    insert into _iso_results values ('User A cannot reassign profile id', false, 'unexpectedly allowed');
  exception when insufficient_privilege then
    insert into _iso_results values ('User A cannot reassign profile id', true, 'column grant denied');
  end;

  begin
    insert into storage.objects (bucket_id, name, owner) values ('product-images', '__iso_test.png', v_user_a);
    insert into _iso_results values ('Non-admin cannot upload to product-images', false, 'unexpectedly allowed');
  exception when insufficient_privilege then
    insert into _iso_results values ('Non-admin cannot upload to product-images', true, 'RLS denied');
  end;

  perform public.respond_to_quote(v_quote_a, true);
  perform set_config('role', 'postgres', true);
  select count(*) into v_cnt from public.quotes where id = v_quote_a and status = 'accepted';
  insert into _iso_results values ('User A can accept own finalized quote', v_cnt = 1, format('accepted=%s', v_cnt));

  -- Admin positive controls
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin::text, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  select count(*) into v_cnt from public.products where id = v_inactive_p;
  insert into _iso_results values ('Admin can view hidden product', v_cnt = 1, format('rows=%s', v_cnt));
  select count(*) into v_cnt from public.contact_messages where id = v_msg_id;
  insert into _iso_results values ('Admin can read contact_messages', v_cnt = 1, format('rows=%s', v_cnt));
  select count(*) into v_cnt from public.quote_notes where id = v_note_a;
  insert into _iso_results values ('Admin can read quote_notes', v_cnt = 1, format('rows=%s', v_cnt));

  perform set_config('role', 'postgres', true);
  if exists (select 1 from _iso_results where not passed) then
    raise exception 'Cross-account isolation test failure detected!';
  end if;
end $$;

select check_name, passed, detail from _iso_results order by passed asc, check_name;
rollback;
