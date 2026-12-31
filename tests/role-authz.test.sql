-- Role-based authorization & profile integrity regression tests.
-- Safe to run anywhere: rolls back all fixtures at the end.
begin;
create temp table _role_results(check_name text, passed boolean, detail text) on commit drop;
grant insert on _role_results to authenticated, anon, postgres;

do $$
declare
  v_attacker uuid := gen_random_uuid();
  v_admin    uuid := gen_random_uuid();
  v_role     public.user_role;
  v_name_len integer;
  v_is_adm   boolean;
  v_cnt      integer;
begin
  -- 1. Signup metadata trying to inject role=admin + oversized full_name must downgrade to 'user' and truncate.
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values
    (
      '00000000-0000-0000-0000-000000000000',
      v_attacker,
      'authenticated',
      'authenticated',
      'role_atk@test.invalid',
      'x',
      now(),
      '{}',
      jsonb_build_object('role', 'admin', 'full_name', repeat('A', 500), 'business_name', 'Evil Corp', 'phone', repeat('9', 40)),
      now(),
      now()
    ),
    (
      '00000000-0000-0000-0000-000000000000',
      v_admin,
      'authenticated',
      'authenticated',
      'role_adm@test.invalid',
      'x',
      now(),
      '{}',
      '{"full_name":"Legit Admin"}',
      now(),
      now()
    );

  select role, length(full_name) into v_role, v_name_len from public.profiles where id = v_attacker;
  insert into _role_results values (
    'handle_new_user ignores injected role=admin in metadata',
    v_role = 'user',
    format('role=%s', v_role)
  );
  insert into _role_results values (
    'handle_new_user truncates oversized metadata safely',
    v_name_len = 120,
    format('full_name_len=%s', v_name_len)
  );

  -- Trusted server-side promotion (auth.uid() is null in SQL Editor / migration context)
  update public.profiles set role = 'admin' where id = v_admin;
  select role into v_role from public.profiles where id = v_admin;
  insert into _role_results values (
    'Server SQL context (auth.uid() null) can promote admin',
    v_role = 'admin',
    format('role=%s', v_role)
  );

  -- 2. Trigger defense-in-depth: even bypassing column grants, role change with auth.uid() set MUST fail!
  perform set_config('request.jwt.claims', json_build_object('sub', v_attacker::text, 'role', 'authenticated')::text, true);
  begin
    update public.profiles set role = 'admin' where id = v_attacker;
    insert into _role_results values ('protect_profile_integrity blocks role escalation with auth.uid()', false, 'unexpectedly allowed');
  exception when others then
    insert into _role_results values ('protect_profile_integrity blocks role escalation with auth.uid()', true, sqlerrm);
  end;

  begin
    update public.profiles set created_at = '2000-01-01'::timestamptz where id = v_attacker;
    insert into _role_results values ('protect_profile_integrity blocks created_at change', false, 'unexpectedly allowed');
  exception when others then
    insert into _role_results values ('protect_profile_integrity blocks created_at change', true, sqlerrm);
  end;

  -- 3. Authenticated attacker checks (column grants + RLS + is_admin)
  perform set_config('role', 'authenticated', true);
  select public.is_admin() into v_is_adm;
  insert into _role_results values ('is_admin() returns false for customer', v_is_adm = false, format('is_admin=%s', v_is_adm));

  begin
    update public.profiles set role = 'admin' where id = v_attacker;
    insert into _role_results values ('Authenticated user cannot update own role column', false, 'unexpectedly allowed');
  exception when insufficient_privilege then
    insert into _role_results values ('Authenticated user cannot update own role column', true, 'column grant denied');
  end;

  begin
    update public.profiles set id = v_admin where id = v_attacker;
    insert into _role_results values ('Authenticated user cannot update own id column', false, 'unexpectedly allowed');
  exception when insufficient_privilege then
    insert into _role_results values ('Authenticated user cannot update own id column', true, 'column grant denied');
  end;

  begin
    update public.profiles set created_at = now() where id = v_attacker;
    insert into _role_results values ('Authenticated user cannot update created_at column', false, 'unexpectedly allowed');
  exception when insufficient_privilege then
    insert into _role_results values ('Authenticated user cannot update created_at column', true, 'column grant denied');
  end;

  -- Editable fields still work and get safely bounded
  update public.profiles set full_name = '  Updated Buyer  ', phone = '9876543210' where id = v_attacker;
  select count(*) into v_cnt from public.profiles where id = v_attacker and full_name = 'Updated Buyer';
  insert into _role_results values ('Authenticated user can update own editable profile fields', v_cnt = 1, format('rows=%s', v_cnt));

  -- 4. Admin checks
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin::text, 'role', 'authenticated')::text, true);
  select public.is_admin() into v_is_adm;
  insert into _role_results values ('is_admin() returns true for admin', v_is_adm = true, format('is_admin=%s', v_is_adm));

  -- Even an admin cannot change roles via the authenticated Data API role!
  begin
    update public.profiles set role = 'admin' where id = v_attacker;
    insert into _role_results values ('Admin cannot escalate roles via authenticated API', false, 'unexpectedly allowed');
  exception when insufficient_privilege then
    insert into _role_results values ('Admin cannot escalate roles via authenticated API', true, 'column grant denied');
  end;

  -- 5. Anon has zero access to profiles and cannot call is_admin()
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  begin
    perform count(*) from public.profiles;
    insert into _role_results values ('Anon denied SELECT on profiles', false, 'unexpectedly allowed');
  exception when insufficient_privilege then
    insert into _role_results values ('Anon denied SELECT on profiles', true, 'grant denied');
  end;

  begin
    perform public.is_admin();
    insert into _role_results values ('Anon denied EXECUTE on is_admin()', false, 'unexpectedly allowed');
  exception when insufficient_privilege then
    insert into _role_results values ('Anon denied EXECUTE on is_admin()', true, 'grant denied');
  end;

  perform set_config('role', 'postgres', true);
  if exists (select 1 from _role_results where not passed) then
    raise exception 'Role authorization test failure detected!';
  end if;
end $$;

select check_name, passed, detail from _role_results order by passed asc, check_name;
rollback;
