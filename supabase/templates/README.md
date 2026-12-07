# SXCLAW account recovery

In Supabase Authentication → URL Configuration set the Site URL to
`https://www.sxclawai.com`. Add these Redirect URLs and keep existing entries for
older clients:

- `https://www.sxclawai.com/auth/reset/`
- `https://www.sxclawai.com/auth/callback`
- `https://www.sxclawai.com/auth/callback/**`

In Authentication → Email Templates → Reset password, copy the HTML from
[recovery.html](recovery.html) into the message body and save. It uses the
Supabase recovery token hash in the URL fragment. Opening the page only displays
the form. Submitting a valid new password redeems the recovery credential with
Supabase. Old messages keep their original link. Request a new message after
deploying the website and saving the template.

The Google provider keeps its existing Supabase OAuth callback in Google Cloud.
After consent the branded SXCLAW page delivers the authorization code to the
running app, which restores and focuses its window. The browser can ask for
local-network access. When delivery is blocked, the page offers Open SXCLAW.

For link-based signup, turn on Confirm email in Authentication settings, and
use confirm-signup.html as the Confirm signup email body. An email/password
account uses the link to confirm ownership. The desktop app can then sign in
with the password. For ten-minute links set Email OTP expiration to 600
seconds under Authentication → Sign In / Providers → Email. Supabase also
uses this expiry for password recovery and other email action links.

Google sign-in on Windows 0.1.7 adds a per-instance ticket to the HTTPS
callback. Deploy the website from the same release. The callback navigates to
the running app on loopback, which exchanges the PKCE code before focusing
the window. Older app releases continue using the previous delivery route.
