-- Run once, then enable public.sxclaw_before_user_created as the Postgres
-- "Before User Created" hook in Supabase Authentication > Auth Hooks.
-- New users only. Do not attach this to sign-in or token refresh.
begin;

create or replace function public.sxclaw_before_user_created(event jsonb)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  email text := coalesce(event #>> '{user,email}', '');
begin
  -- Only the top-level auth email is authoritative, never user_metadata.
  -- ASCII matching, exactly one @, no +tag aliases or trailing domain suffixes.
  if email collate "C" !~ '^[A-Za-z0-9_''-]+([.][A-Za-z0-9_''-]+)*@[A-Za-z.]+$'
     or lower(split_part(email, '@', 2) collate "C") not in
        ('gmail.com', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com') then
    return jsonb_build_object('error', jsonb_build_object(
      'http_code', 403,
      'message', 'SXCLAW signup requires a gmail.com, outlook.com, hotmail.com, live.com or msn.com address without a +tag.'
    ));
  end if;
  return '{}'::jsonb;
end;
$$;

revoke execute on function public.sxclaw_before_user_created(jsonb) from public, anon, authenticated;
grant usage on schema public to supabase_auth_admin;
grant execute on function public.sxclaw_before_user_created(jsonb) to supabase_auth_admin;

commit;
