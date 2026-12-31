-- Profile integrity, signup metadata sanitization, and defense-in-depth role protection.
begin;

-- 1. Check any existing rows safely via NOT VALID? No: clean oversized values first only if needed?
-- Better: constrain new/updated rows strictly (verified existing profile rows are normal sizes).
alter table public.profiles
  drop constraint if exists profiles_full_name_len_check,
  add constraint profiles_full_name_len_check check (full_name is null or length(full_name) <= 120),
  drop constraint if exists profiles_business_name_len_check,
  add constraint profiles_business_name_len_check check (business_name is null or length(business_name) <= 200),
  drop constraint if exists profiles_phone_len_check,
  add constraint profiles_phone_len_check check (phone is null or length(phone) <= 20),
  drop constraint if exists profiles_address_len_check,
  add constraint profiles_address_len_check check (address is null or length(address) <= 500);

-- 2. Harden handle_new_user(): never trust raw_user_meta_data.role and trim/bound all user-supplied text.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, phone, business_name, address, role)
  values (
    new.id,
    left(nullif(trim(coalesce(new.raw_user_meta_data->>'full_name', '')), ''), 120),
    left(nullif(trim(coalesce(new.raw_user_meta_data->>'phone', '')), ''), 20),
    left(nullif(trim(coalesce(new.raw_user_meta_data->>'business_name', '')), ''), 200),
    left(nullif(trim(coalesce(new.raw_user_meta_data->>'address', '')), ''), 500),
    'user'::public.user_role
  );
  return new;
end;
$$;
revoke all on function public.handle_new_user() from public, anon, authenticated;

-- 3. Defense-in-depth trigger on profiles: block role/id/created_at changes from any user session
--    even if column-level grants are ever accidentally widened.
create or replace function public.protect_profile_integrity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.id is distinct from old.id
     or new.created_at is distinct from old.created_at then
    raise exception 'Profile identity fields cannot be changed';
  end if;

  if new.role is distinct from old.role
     and auth.uid() is not null then
    raise exception 'Role changes are restricted to trusted server administrators';
  end if;

  new.full_name := left(nullif(trim(coalesce(new.full_name, '')), ''), 120);
  new.business_name := left(nullif(trim(coalesce(new.business_name, '')), ''), 200);
  new.phone := left(nullif(trim(coalesce(new.phone, '')), ''), 20);
  new.address := left(nullif(trim(coalesce(new.address, '')), ''), 500);
  return new;
end;
$$;
revoke all on function public.protect_profile_integrity() from public, anon, authenticated;

drop trigger if exists profiles_protect on public.profiles;
create trigger profiles_protect
  before update on public.profiles
  for each row execute function public.protect_profile_integrity();

-- 4. Keep strict minimum column grants explicitly asserted.
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (full_name, phone, business_name, address) on public.profiles to authenticated;

commit;
