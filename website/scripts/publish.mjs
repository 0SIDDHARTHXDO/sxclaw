import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { installerPattern, validateRelease } from "../lib/release.mjs";

const {
  RELEASE_TAG: tag,
  GH_TOKEN: token,
  GITHUB_REPOSITORY: repo,
} = process.env;
if (!tag || !token || !repo || !process.argv[2])
  throw new Error(
    "Release publishing requires a tag, repository, token and catalog directory.",
  );
const base = "https://api.github.com/repos/" + repo;
const headers = {
  Authorization: "Bearer " + token,
  "User-Agent": "sxclaw-release",
};
const releaseResponse = await fetch(
  base + "/releases/tags/" + encodeURIComponent(tag),
  { headers },
);
if (!releaseResponse.ok) throw new Error("Published release could not be read");
const release = await releaseResponse.json();
const installers = release.assets.filter(
  (asset) => asset.state === "uploaded" && installerPattern.test(asset.name),
);
if (release.draft || release.prerelease || installers.length !== 1)
  throw new Error(
    "Publish a release with exactly one SXCLAW Windows x64 installer.",
  );
const asset = installers[0];
const version = installerPattern.exec(asset.name)[1];
if (tag !== "v" + version)
  throw new Error("The tag must be v followed by the exact installer version.");
const response = await fetch(base + "/releases/assets/" + asset.id, {
  headers: { ...headers, Accept: "application/octet-stream" },
});
if (!response.ok) throw new Error("Could not download the release asset");
const hash = createHash("sha512");
const githubHash = createHash("sha256");
let size = 0;
for await (const chunk of response.body) {
  hash.update(chunk);
  githubHash.update(chunk);
  size += chunk.length;
}
const digest = githubHash.digest("hex");
if (!/^[a-f0-9]{64}$/.test(process.env.VERIFIED_WINDOWS_SHA256 ?? "") ||
    process.env.VERIFIED_WINDOWS_SHA256 !== digest)
  throw new Error("Installer bytes differ from the Windows publisher verification job.");
if (
  size !== asset.size ||
  (asset.digest && asset.digest !== "sha256:" + digest)
)
  throw new Error("Release asset integrity check failed");
const entry = validateRelease({
  version,
  assetId: asset.id,
  sha256: digest,
  filename: asset.name,
  ...(release.body?.trim() ? { releaseNotes: release.body.trim().slice(0, 4000) } : {}),
  size,
  sha512: hash.digest("base64"),
});
const dir = join(process.argv[2], "windows");
await mkdir(dir, { recursive: true });
const output = JSON.stringify(entry, null, 2) + "\n";
const pinned = join(dir, version + ".json");
const readOptional = (path) =>
  readFile(path, "utf8").catch((error) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
const old = await readOptional(pinned);
if (old && old !== output)
  throw new Error(
    "This installer version was already published. Increase the app version for changed bytes.",
  );
await writeFile(pinned, output);
// Keep the previous website's catalog readable until the owner deploys the new site.
const latestPath = join(dir, "latest-setup.json");
const current = await readOptional(latestPath) ?? await readOptional(join(dir, "latest.json"));
// Use SemVer precedence, including numeric pre-release identifiers (119 < 120).
function compare(a, b) {
  const split = (version) =>
    version.match(/^(\d+)\.(\d+)\.(\d+)(?:-(.+))?$/).slice(1);
  const left = split(a),
    right = split(b);
  for (let i = 0; i < 3; i++)
    if (BigInt(left[i]) !== BigInt(right[i]))
      return BigInt(left[i]) > BigInt(right[i]) ? 1 : -1;
  if (!left[3] || !right[3]) return Number(!left[3]) - Number(!right[3]);
  const x = left[3].split("."),
    y = right[3].split(".");
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    if (x[i] === y[i]) continue;
    const nx = /^\d+$/.test(x[i]),
      ny = /^\d+$/.test(y[i]);
    if (nx && ny) return BigInt(x[i]) > BigInt(y[i]) ? 1 : -1;
    if (nx !== ny) return nx ? -1 : 1;
    return x[i] > y[i] ? 1 : -1;
  }
  return x.length - y.length;
}
if (!current || compare(version, JSON.parse(current).version) >= 0)
  await writeFile(latestPath, output);
