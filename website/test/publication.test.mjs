import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("stable catalog requires the signed download's digest before writing metadata", async t => {
  const root = await mkdtemp(join(tmpdir(), "sx-release-check-"));
  const original = process.argv;
  const env = process.env;
  t.after(async () => {
    process.argv = original;
    process.env = env;
    await rm(root, { recursive: true, force: true });
  });
  process.argv = [...original.slice(0, 2), root];
  process.env = { RELEASE_TAG: "v1.2.3", GH_TOKEN: "fixture", GITHUB_REPOSITORY: "test/sample" };
  const bytes = Buffer.from("release fixture");
  const expected = createHash("sha256").update(bytes).digest("hex");
  const asset = { id: 42, state: "uploaded", size: bytes.length, name: "SXCLAW-Setup-1.2.3-x64.exe" };
  let prerelease = false;
  t.mock.method(globalThis, "fetch", async url => url.includes("/releases/tags/")
    ? Response.json({ assets: [asset], prerelease })
    : new Response(bytes));
  const latest = join(root, "windows", "latest-setup.json");
  await assert.rejects(import("../scripts/publish.mjs?missing"), /publisher verification/);
  process.env.VERIFIED_WINDOWS_SHA256 = "0".repeat(64);
  await assert.rejects(import("../scripts/publish.mjs?changed"), /publisher verification/);
  process.env.VERIFIED_WINDOWS_SHA256 = expected;
  prerelease = true;
  await assert.rejects(import("../scripts/publish.mjs?preview"), /exactly one/);
  await assert.rejects(readFile(latest), { code: "ENOENT" });
  prerelease = false;
  await import("../scripts/publish.mjs?approved");
  assert.equal(JSON.parse(await readFile(latest, "utf8")).assetId, 42);
});
