# SXCLAW Windows updates

Build 0.1.0-rc.manual.119 introduces the Windows update client. Install it once on each test PC. Builds made before this version need a manual installer upgrade.

## Keep a release local

Run the installer on your own PC or share the EXE directly with a tester. GitHub and a public source repository are optional. A release that exists only on your computer will not trigger an update badge on another computer.

## Offer a release through the configured website

1. Increase the version in `electron-builder.rc.yml` and build the Windows candidate. Keep the EXE and its matching `latest.yml` together.
2. From the repository root, run `node scripts/prepare-windows-update.mjs <release-directory> <new-output-directory>`. The script validates the installer size and SHA-512 before creating the public files.
3. Include the files at `/updates/windows/` in the existing site's deployment. Preserve its other pages, including the sign-in callback. Upload the installer before switching the feed if the host deploys individual files separately.
4. For a large installer, upload the EXE to an HTTPS binary host first. Pass its full public download URL as the script's third argument. The output then contains only the small feed for the configured website. The download URL should return the installer directly without sign-in or an expiring link.
5. RC120 and newer use `https://sxclawai.com/updates/windows/latest.yml`. The website can serve this feed automatically from private GitHub Releases. Follow [the website deployment guide](../website/README.md). RC119 installations use the old domain and need a one-time upgrade to RC120 or a working migration feed on that domain.

SXCLAW checks when the main workspace opens, when the connection returns, and every 30 minutes while it runs. With the app closed, the next check happens on its next launch. Updates are user-initiated. The client verifies the checksum before launching the installer. These testing EXEs are unsigned, so Windows may display its publisher warning.
