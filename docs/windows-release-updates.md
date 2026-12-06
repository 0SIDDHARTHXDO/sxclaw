# SXCLAW Windows updates

Build 0.1.0-rc.manual.119 introduces the Windows update client. Install it once on each test PC. Builds made before this version need a manual installer upgrade.

## Keep a release local

Run the installer on your own PC or share the EXE directly with a tester. GitHub and a public source repository are optional. A release that exists only on your computer will not trigger an update badge on another computer.

## Publish on sxclawai.com

1. Build an installer with a higher embedded version. On GitHub, open the private SXCLAW repository and choose **Releases → Draft a new release**.
2. Create the tag for that version, for example `v0.1.1-rc.2`. Target the commit containing the release workflow. Attach `SXCLAW-Setup-0.1.1-rc.2-x64.exe` in the release assets area. Keep the generated filename.
3. Enter the English changes in the release description and select **Publish release**. The **Publish Windows download metadata** workflow verifies the installer, computes its SHA-512 and updates the `sxclaw-downloads` branch.
4. The production website must use the release handler from this repository and have server-side access to the private release assets. Once that version of the site is deployed, subsequent installer releases require only a published GitHub release and a successful workflow.
5. Check the version at [the Windows feed](https://sxclawai.com/updates/windows/latest.yml). Compatible installed clients check at startup, when coming back online and every 30 minutes. The user opens the green update button, chooses **Download update**, then opens the verified installer. Clients from 0.1.1-rc.2 onward can display the release description and saved profile name.

## Alternative static hosting

1. Increase the version in `electron-builder.rc.yml` and build the Windows candidate. Keep the EXE and its matching `latest.yml` together.
2. From the repository root, run `node scripts/prepare-windows-update.mjs <release-directory> <new-output-directory>`. The script validates the installer size and SHA-512 before creating the public files.
3. Include the files at `/updates/windows/` in the existing site's deployment. Preserve its other pages, including the sign-in callback. Upload the installer before switching the feed if the host deploys individual files separately.
4. For a large installer, upload the EXE to an HTTPS binary host first. Pass its full public download URL as the script's third argument. The output then contains only the small feed for the configured website. The download URL should return the installer directly without sign-in or an expiring link.
5. RC120 and newer use `https://sxclawai.com/updates/windows/latest.yml`. The website can serve this feed automatically from private GitHub Releases. Follow [the website deployment guide](../website/README.md). RC119 installations use the old domain and need a one-time upgrade to RC120 or a working migration feed on that domain.

SXCLAW checks when the main workspace opens, when the connection returns, and every 30 minutes while it runs. With the app closed, the next check happens on its next launch. Updates are user-initiated. The client verifies the checksum before launching the installer. These testing EXEs are unsigned, so Windows may display its publisher warning.
