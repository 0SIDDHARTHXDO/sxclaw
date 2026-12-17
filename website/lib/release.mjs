// The public routes accept only versioned Windows installer names. Repository,
// branch, metadata paths and asset IDs are controlled by the release publisher.
export const installerPattern =
  /^SXCLAW-(?:Setup-)?(\d+\.\d+\.\d+(?:-[0-9A-Za-z]+(?:\.[0-9A-Za-z-]+)*)?)-x64(?:-unsigned)?\.exe$/;

export function validateRelease(value) {
  const match =
    typeof value?.filename === "string" &&
    installerPattern.exec(value.filename);
  if (
    !match ||
    match[1] !== value.version ||
    !Number.isSafeInteger(value.assetId) ||
    value.assetId < 1 ||
    !Number.isSafeInteger(value.size) ||
    value.size < 1 ||
    !/^[A-Za-z0-9+/]{86}==$/.test(value.sha512)
  ) {
    throw new Error("Invalid release metadata");
  }
  return value;
}

export function createReleaseHandler({ repo, token, request = fetch }) {
  const base = "https://api.github.com/repos/" + repo;
  async function github(path, accept) {
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo ?? "") || !token)
      throw new Error("Release service is not configured");
    return request(base + path, {
      headers: {
        Accept: accept,
        Authorization: "Bearer " + token,
        "User-Agent": "sxclaw-downloads",
      },
      redirect: "manual",
      signal: AbortSignal.timeout(12000),
    });
  }
  return async function handle(req, res) {
    const finish = (status, value, type = "application/json") => {
      res.setHeader("Content-Type", type);
      res.statusCode = status;
      res.end(req.method === "HEAD" ? undefined : value);
    };
    res.setHeader("Cache-Control", "no-store");
    if (!["GET", "HEAD"].includes(req.method)) {
      res.setHeader("Allow", "GET, HEAD");
      return finish(405, "{}");
    }
    const { kind, file } = req.query;
    const match = typeof file === "string" && installerPattern.exec(file);
    if (
      !["info", "feed", "latest", "asset"].includes(kind) ||
      (kind === "asset" && !match)
    )
      return finish(404, "{}");
    try {
      const key = kind === "asset" ? match[1] : "latest-setup";
      const meta = await github(
        "/contents/windows/" + key + ".json?ref=sxclaw-downloads",
        "application/vnd.github.raw+json",
      );
      if (meta.status === 404 && kind === "asset") return finish(404, "{}");
      if (!meta.ok) throw new Error("Release unavailable");
      const release = validateRelease(await meta.json());
      const path = "/updates/windows/" + release.filename;
      if (kind === "info" || kind === "feed") {
        res.setHeader("Cache-Control", "public, max-age=0, s-maxage=60");
        if (kind === "info")
          return finish(
            200,
            JSON.stringify({
              version: release.version,
              size: release.size,
              download: path,
              ...(typeof release.sha256 === "string" && /^[a-f0-9]{64}$/.test(release.sha256) ? { sha256: release.sha256 } : {}),
            }),
          );
        // JSON is valid YAML and preserves the exact SHA-512 and numeric file size.
        return finish(
          200,
          JSON.stringify({
            version: release.version,
            path: release.filename,
            ...(typeof release.releaseNotes === "string" ? { releaseNotes: release.releaseNotes.slice(0, 4000) } : {}),
            sha512: release.sha512,
            files: [
              {
                url: release.filename,
                sha512: release.sha512,
                size: release.size,
              },
            ],
          }),
          "application/yaml",
        );
      }
      if (kind === "latest") {
        res.writeHead(302, { Location: path });
        return res.end();
      }
      if (release.filename !== file || key !== release.version)
        return finish(404, "{}");
      const asset = await github(
        "/releases/assets/" + release.assetId,
        "application/octet-stream",
      );
      const location = asset.headers.get("location");
      if (asset.status === 302 && location) {
        const url = new URL(location);
        if (
          url.protocol !== "https:" ||
          !url.hostname.endsWith(".githubusercontent.com") ||
          url.username ||
          url.password
        )
          throw new Error("Invalid asset redirect");
        res.writeHead(302, { Location: url.href });
        return res.end();
      }
      // Large GitHub assets normally use an expiring CDN redirect. Keep the
      // alternate direct response out of the serverless function payload limit.
      if (asset.status === 200 && release.size <= 4_000_000) {
        res.setHeader(
          "Content-Disposition",
          'attachment; filename="' + file + '"',
        );
        return finish(
          200,
          Buffer.from(await asset.arrayBuffer()),
          "application/octet-stream",
        );
      }
      await asset.body?.cancel();
      throw new Error("Asset delivery unavailable");
    } catch {
      res.setHeader("Retry-After", "60");
      return finish(
        503,
        JSON.stringify({
          message: "The Windows installer is temporarily unavailable.",
        }),
      );
    }
  };
}
