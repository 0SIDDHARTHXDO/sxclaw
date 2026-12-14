-- Run in SQL Editor after the migration. No accounts are created.
-- Hosted postgres cannot assume the reserved supabase_auth_admin role.
begin;
do $$
begin
  if has_function_privilege('anon', 'public.sxclaw_before_user_created(jsonb)', 'execute')
     or has_function_privilege('authenticated', 'public.sxclaw_before_user_created(jsonb)', 'execute') then
    raise exception 'Clients may not call auth hooks directly';
  end if;
  if not has_function_privilege('supabase_auth_admin', 'public.sxclaw_before_user_created(jsonb)', 'execute')
     or not has_schema_privilege('supabase_auth_admin', 'public', 'usage') then
    raise exception 'Auth cannot execute the signup policy';
  end if;
  if pg_has_role(current_user, 'supabase_auth_admin', 'member') then
    execute 'set local role supabase_auth_admin';
  end if;
end;
$$;
do $$
declare
  address text;
  result jsonb;
begin
  foreach address in array array['first.last@Gmail.COM', 'a@OUTLOOK.COM', 'b@hotmail.com', 'c_d@live.com', 'd-1@msn.com'] loop
    result := public.sxclaw_before_user_created(jsonb_build_object('user', jsonb_build_object('email', address)));
    if result is distinct from '{}'::jsonb then raise exception 'Expected to allow %', address; end if;
  end loop;
  foreach address in array array[null, '', 'a@mailinator.com', 'a@sub.gmail.com', 'a@gmail.com.evil',
      'a@msn.com.', 'a@fakegmail.com', 'a@b@gmail.com', '@live.com', 'a+1@gmail.com',
      'a+tag@hotmail.com', 'a@outlооk.com', 'a..b@gmail.com', 'a @live.com', E'a@gmail.com\n'] loop
    result := public.sxclaw_before_user_created(jsonb_build_object('user', jsonb_build_object(
      'email', address, 'app_metadata', jsonb_build_object('provider', 'google'),
      'user_metadata', jsonb_build_object('email', 'valid@gmail.com'))));
    if (result #>> '{error,http_code}') is distinct from '403'
       or coalesce(result #>> '{error,message}', '') not like 'SXCLAW signup requires %'
      then raise exception 'Expected to reject %', address; end if;
  end loop;
end;
$$;
rollback;
