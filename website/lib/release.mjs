import { createHash } from "node:crypto";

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
    value.size < 1 || value.size > 2_147_483_648 ||
    typeof value.sha512 !== "string" ||
    !/^[A-Za-z0-9+/]{86}==$/.test(value.sha512) ||
    Buffer.from(value.sha512, "base64").toString("base64") !== value.sha512 ||
    (value.sha256 !== undefined && (typeof value.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(value.sha256)))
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
              ...(release.unsigned === true ? { unsigned: true } : {}),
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
          url.origin !== "https://release-assets.githubusercontent.com" ||
          url.hash ||
          url.username ||
          url.password
        )
          throw new Error("Invalid asset redirect");
        await asset.body?.cancel();
        res.setHeader("Referrer-Policy", "no-referrer");
        res.writeHead(302, { Location: url.href });
        return res.end();
      }
      // Large GitHub assets normally use an expiring CDN redirect. Keep the
      // alternate direct response out of the serverless function payload limit.
      if (asset.status === 200 && release.size <= 4_000_000) {
        const chunks = [];
        let count = 0;
        for await (const chunk of asset.body) {
          count += chunk.length;
          if (count > release.size) throw new Error("Unexpected installer size");
          chunks.push(chunk);
        }
        const bytes = Buffer.concat(chunks);
        if (count !== release.size || createHash("sha512").update(bytes).digest("base64") !== release.sha512 ||
            (release.sha256 && createHash("sha256").update(bytes).digest("hex") !== release.sha256)) {
          throw new Error("Installer integrity check failed");
        }
        res.setHeader(
          "Content-Disposition",
          'attachment; filename="' + file + '"',
        );
        return finish(
          200,
          bytes,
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
