import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createReleaseHandler } from "../lib/release.mjs";

const bytes = Buffer.from("fixture Windows installer");
const metadata = {
  version: "1.2.3",
  filename: "SXCLAW-Setup-1.2.3-x64.exe",
  assetId: 17,
  releaseNotes: "Improved workspace setup.",
  size: bytes.length,
  sha256: createHash("sha256").update(bytes).digest("hex"),
  sha512: createHash("sha512").update(bytes).digest("base64"),
};
const cdn = "https://release-assets.githubusercontent.com/example/download";
function request(kind, file, fetcher, method = "GET") {
  const paths = [];
  const handle = createReleaseHandler({
    repo: "private/repo",
    token: "test-credential",
    request: async (url, options) => {
      assert(url.startsWith("https://api.github.com/repos/private/repo/"));
      assert.equal(options.headers.Authorization, "Bearer test-credential");
      assert.equal(options.redirect, "manual");
      paths.push(url);
      if (fetcher) return fetcher(url);
      return url.includes("/contents/windows/")
        ? Response.json(metadata)
        : new Response(null, { status: 302, headers: { location: cdn } });
    },
  });
  const res = {
    headers: {},
    setHeader(k, v) {
      this.headers[k] = v;
    },
    writeHead(status, headers) {
      this.statusCode = status;
      Object.assign(this.headers, headers);
    },
    end(data) {
      this.data = data;
    },
  };
  return handle({ method, query: { kind, file } }, res).then(() => ({
    ...res,
    paths,
  }));
}
test("web and updater use the same pinned, checksum-verified installer", async () => {
  const info = JSON.parse((await request("info")).data);
  const feed = JSON.parse((await request("feed")).data);
  assert.equal(info.version, feed.version);
  assert.equal(info.sha256, metadata.sha256);
  assert.equal(feed.releaseNotes, metadata.releaseNotes);
  assert.equal(info.download, "/updates/windows/" + feed.files[0].url);
  assert.equal(feed.files[0].sha512, metadata.sha512);
  assert.equal((await request("latest")).headers.Location, info.download);
  const asset = await request("asset", metadata.filename);
  assert.equal(asset.statusCode, 302);
  assert.equal(asset.headers.Location, cdn);
  assert.equal(asset.headers["Cache-Control"], "no-store");
  assert(asset.paths[0].includes("/windows/1.2.3.json"));
  assert(asset.paths[1].endsWith("/releases/assets/17"));
  assert.equal((await request("info", null, null, "HEAD")).data, undefined);
});
test("arbitrary resources cannot be passed through the private repository token", async () => {
  for (const name of [
    "../../package.json",
    ".env",
    "SXCLAW-1.2.3-x64.exe?asset=4",
    "latest.zip",
  ]) {
    const reply = await request("asset", name);
    assert.equal(reply.statusCode, 404);
    assert.equal(reply.paths.length, 0);
  }
  assert.equal(
    (await request("asset", "SXCLAW-9.9.9-x64.exe")).statusCode,
    404,
  );
  assert.equal((await request("info", null, null, "POST")).statusCode, 405);
  const bad = await request("asset", metadata.filename, (url) =>
    url.includes("/contents/")
      ? Response.json(metadata)
      : new Response(null, {
          status: 302,
          headers: { location: "https://example.org/" },
        }),
  );
  assert.equal(bad.statusCode, 503);
  assert(!bad.data.includes("test-credential"));
});
test("unavailable feed cannot claim an update; small direct GitHub responses work", async () => {
  assert.equal(
    (await request("feed", null, () => new Response(null, { status: 404 })))
      .statusCode,
    503,
  );
  assert.equal(
    (
      await request("feed", null, () =>
        Response.json({ ...metadata, sha512: "absent" }),
      )
    ).statusCode,
    503,
  );
  const asset = await request("asset", metadata.filename, (url) =>
    url.includes("/contents/") ? Response.json(metadata) : new Response(bytes),
  );
  assert.deepEqual(asset.data, bytes);
});

test("the installer proxy accepts only the designated GitHub release asset host", async () => {
  for (const location of [
    "https://other.githubusercontent.com/file",
    "https://release-assets.githubusercontent.com:8443/file",
    "https://user@release-assets.githubusercontent.com/file",
  ]) {
    const reply = await request("asset", metadata.filename, url => url.includes("/contents/")
      ? Response.json(metadata) : new Response(null, { status: 302, headers: { location } }))
    assert.equal(reply.statusCode, 503)
    assert.equal(reply.headers.Location, undefined)
  }
})

test("small direct responses must match the release digests and length", async () => {
  for (const data of [Buffer.alloc(bytes.length), bytes.subarray(0, 1), Buffer.alloc(bytes.length + 1)]) {
    const result = await request("asset", metadata.filename, url =>
      url.includes("/contents/") ? Response.json(metadata) : new Response(data))
    assert.equal(result.statusCode, 503)
    assert.equal(result.headers["Content-Disposition"], undefined)
  }
  const mismatch = await request("asset", metadata.filename, url => url.includes("/contents/")
    ? Response.json({ ...metadata, sha256: "0".repeat(64) }) : new Response(bytes))
  assert.equal(mismatch.statusCode, 503)
})

test("the release catalog rejects incomplete or oversized assets", async () => {
  for (const patch of [{ sha256: "invalid" }, { size: 2147483649 }, { sha512: "a".repeat(86) + "==" }]) {
    const res = await request("feed", null, () => Response.json({ ...metadata, ...patch }))
    assert.equal(res.statusCode, 503)
  }
})
