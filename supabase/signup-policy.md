# SXCLAW signup email policy

New users need a primary address at gmail.com, outlook.com, hotmail.com, live.com or msn.com. Plus tags, missing addresses, lookalike domains and subdomains are rejected. Sign-in and recovery for existing users stay unchanged. This is a signup rule, not a guarantee of one person per account.

## Enable in Supabase

1. Check **Authentication → Auth Hooks** in the intended project. If **Before User Created** already runs a hook, combine both checks in that hook before proceeding. Replacing it would remove the existing policy.
2. Run [the migration](migrations/20261215000100_signup_email_policy.sql) in the SQL Editor. It installs a function and sets its permissions. No existing user records are edited.
3. Run [the SQL checks](tests/signup_email_policy.sql) in the SQL Editor. They simulate hook events without sending mail.
4. In **Authentication → Auth Hooks**, add or enable **Before User Created**. Select **Postgres**, schema **public**, function **sxclaw_before_user_created** and save. Confirm that it shows as enabled.
5. Keep email confirmation enabled. Use a controlled test address on an unapproved domain to verify a rejection before email delivery. Confirm that an existing account on that domain can still sign in.

The server hook also covers older clients and new Google accounts. Deploying the desktop or website alone does not activate it. Disable the hook first if rolling back. Keep it enabled for desktop-only rollbacks.

If automated signups using real inboxes persist, review Supabase Auth rate limits and add CAPTCHA support to every client before requiring it on the server. Dotted Gmail aliases are not deduplicated.

[Supabase Before User Created hook](https://supabase.com/docs/guides/auth/auth-hooks/before-user-created-hook)
