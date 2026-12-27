# SXCLAW account recovery

In Supabase Authentication → URL Configuration set the Site URL to
`https://www.sxclawai.com`. Use the following redirect URLs. Review any legacy domains separately for ownership and client requirements.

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
On Windows 0.1.11 and later, the branded callback returns Google sign-in and
email-link signup to the running desktop app on the same PC. The app exchanges
the one-time code with its own PKCE verifier, then restores and focuses its
window. Keep SXCLAW open while confirming. A link opened on another device or
after quitting the app can confirm the address. Sign in on the desktop in that
case. Older confirmation emails retain the callback created by the earlier build.

For signup by link or code, turn on Confirm email in Authentication settings, and
use confirm-signup.html as the Confirm signup email body. The template reads
the signup_method metadata chosen before registration in SXCLAW 0.1.9.
The code branch includes the one-time token. The default branch includes the
confirmation link and also serves requests from older versions. Save the full
conditional template in the Supabase dashboard before testing. Set Email OTP
length to 6. For ten-minute links set Email OTP expiration to 600
seconds under Authentication → Sign In / Providers → Email. Supabase also
uses this expiry for password recovery and other email action links.

Google sign-in on Windows 0.1.7 adds a per-instance ticket to the HTTPS
callback. Deploy the website from the same release. The callback navigates to
the running app on loopback, which exchanges the PKCE code before focusing
the window. Older app releases continue using the previous delivery route.
