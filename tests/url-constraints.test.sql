-- Boundary-value tests for contact_messages.email and products.image_url constraints.
-- Safe to run anywhere: rolls back all fixtures at the end.
begin;
create temp table _url_results(check_name text, passed boolean, detail text) on commit drop;
grant insert on _url_results to authenticated, anon, postgres;

do $$
declare
  v_cat bigint;
  v_pid bigint;
  v_mid bigint;
begin
  select id into v_cat from public.categories order by id limit 1;

  -- Valid email & NULL email accepted
  insert into public.contact_messages (name, phone, email, message)
  values ('Valid Buyer', '9876543210', 'buyer+test@rn-chemicals.co.in', 'Hello')
  returning id into v_mid;
  insert into _url_results values ('Accepts valid contact email', v_mid is not null, 'ok');

  -- Reject mailto query injection, header injection, semicolon list, bad format
  for v_mid in 1..5 loop
    declare
      v_email text;
      v_label text;
    begin
      case v_mid
        when 1 then v_email := 'victim@x.com?subject=evil&body=phish'; v_label := 'mailto query injection';
        when 2 then v_email := E'victim@x.com\nBcc:evil@x.com'; v_label := 'newline header injection';
        when 3 then v_email := 'a@b.com;evil@c.com'; v_label := 'semicolon multi-address';
        when 4 then v_email := 'not-an-email'; v_label := 'missing @/domain';
        when 5 then v_email := 'a@b.c'; v_label := '1-char TLD';
      end case;
      insert into public.contact_messages (name, phone, email, message)
      values ('Attacker', '9876543210', v_email, 'Test');
      insert into _url_results values ('DB rejects contact email: ' || v_label, false, 'unexpectedly allowed');
    exception when check_violation then
      insert into _url_results values ('DB rejects contact email: ' || v_label, true, sqlerrm);
    end;
  end loop;

  -- Valid /products/* and https:// image URLs accepted
  insert into public.products (category_id, name_en, uom, base_rate, gst_percent, price_list, image_url, is_active)
  values (v_cat, '__URL_LOCAL__', 'PCS', 10, 18, 'pratap_nagar', '/products/chemical-can.jpg', false)
  returning id into v_pid;
  update public.products set image_url = 'https://znikvctlkcufdkpmpqjc.supabase.co/storage/v1/object/public/product-images/test.png' where id = v_pid;
  insert into _url_results values ('Accepts local /products/* and https:// image URLs', true, 'ok');

  -- Reject javascript:, data:, http://, //evil, traversal, userinfo
  for v_mid in 1..6 loop
    declare
      v_url text;
      v_label text;
    begin
      case v_mid
        when 1 then v_url := 'javascript:alert(1)'; v_label := 'javascript: scheme';
        when 2 then v_url := 'data:image/svg+xml,<svg onload=alert(1)>'; v_label := 'data: scheme';
        when 3 then v_url := 'http://example.com/a.jpg'; v_label := 'insecure http://';
        when 4 then v_url := '//evil.example/a.jpg'; v_label := 'protocol-relative //';
        when 5 then v_url := '/products/../secret.txt'; v_label := 'path traversal ..';
        when 6 then v_url := 'https://user:pass@evil.example/a.jpg'; v_label := 'userinfo @ in authority';
      end case;
      update public.products set image_url = v_url where id = v_pid;
      insert into _url_results values ('DB rejects image_url: ' || v_label, false, 'unexpectedly allowed');
    exception when check_violation then
      insert into _url_results values ('DB rejects image_url: ' || v_label, true, sqlerrm);
    end;
  end loop;

  if exists (select 1 from _url_results where not passed) then
    raise exception 'URL/email constraint test failure detected!';
  end if;
end $$;

select check_name, passed, detail from _url_results order by passed asc, check_name;
rollback;
