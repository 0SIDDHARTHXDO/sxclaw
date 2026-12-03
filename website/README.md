# SXCLAW download website

## Preview on your PC

From the repository root, run the following with Node 22 or later. Open the address printed by the server. This serves the real local installer and its version without GitHub access.

```sh
node website/server.mjs release/rc122-workspace/SXCLAW-Setup-0.1.1-rc.1-x64.exe
```

## One-time setup for sxclawai.com

1. Create a **private** GitHub repository. Use Git or GitHub Desktop to commit and push the project from its root, including the hidden `.github/workflows` folder. Git uses the supplied ignore rules for local environment files, generated installers and build caches. Review the files shown in the first commit.
2. Import that private repository into Vercel. The default repository root has its own `vercel.json`, which copies only `website/public` into the static site output and serves one release function. Alternatively, select `website` as the Root Directory. Both layouts are configured. Use the Other framework preset and the repository's build settings.
3. Add two **server-side** Vercel environment variables in Production. `SXCLAW_RELEASE_REPO` is the repository name in `owner/repo` form. `SXCLAW_RELEASE_TOKEN` is a fine-grained GitHub token restricted to that repository with **Contents: Read-only**. Keep it in Vercel's environment settings. Deploy after saving these values.
4. Add `sxclawai.com` under the Vercel project's Domains settings. Set the DNS record displayed by Vercel at the domain registrar, then wait for domain and TLS verification.
5. Enable GitHub Actions for the private repo. The included Windows downloads workflow needs permission to write to the `sxclaw-downloads` branch. The workflow uses GitHub's temporary job token.

## Publish your first installer

Open **Releases → Draft a new release** in that private repository. Choose the commit that contains the workflow. For this build use tag `v0.1.1-rc.1` and attach `SXCLAW-Setup-0.1.1-rc.1-x64.exe`. Click **Publish release**. The EXE is the only asset you need to upload.

Production website deployment is manual. In Vercel, choose Deployments → Create Deployment and select the latest commit on `main`. The new website reads `windows/latest-setup.json`; the previous deployment continues reading its existing release metadata until you switch over.

The **Publish Windows download metadata** workflow reads the actual installer, verifies its size and available GitHub digest, calculates SHA-512, and publishes two small JSON files on the private metadata branch. The website's server reads that branch. Visitors receive a temporary installer-only download URL. The site and app both use the same version and checksum. The metadata cache can take up to a minute to refresh.

For each later release, build with a higher app version, create its matching `v<version>` tag and publish the new EXE. Routine installer releases require no website edits or Vercel redeploy. The workflow also supports a manual rerun for an existing published tag. Versioned installers are immutable.

## Verify the public launch

- Open `https://sxclawai.com/release.json` and confirm the version and file size.
- Click **Download for Windows** on the homepage from a signed-out browser. The downloaded filename should match the release.
- Open `https://sxclawai.com/updates/windows/latest.yml` and confirm its SHA-512 matches the generated build manifest.
- On an older **RC120 or newer** installation, use **Settings → About → Check for updates**. A newer published version enables the green sidebar control. RC119 users need RC120 once because RC119 points to the previous domain.

An unavailable or unconfigured feed produces a visible download status and can be retried. The website stays readable during release outages.
