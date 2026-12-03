// Local preview. Only public/ and the explicitly selected installer are served.
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { basename, extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { pipeline } from "node:stream/promises";
import { createReleaseHandler, installerPattern } from "./lib/release.mjs";

const root = fileURLToPath(new URL("./public/", import.meta.url));
const installer = process.argv[2] && resolve(process.argv[2]);
let release;
if (installer) {
  const filename = basename(installer);
  const match = installerPattern.exec(filename);
  if (!match) throw new Error("Use a versioned SXCLAW Windows installer");
  const hash = createHash("sha512");
  for await (const chunk of createReadStream(installer)) hash.update(chunk);
  release = {
    version: match[1],
    size: (await stat(installer)).size,
    sha512: hash.digest("base64"),
    filename,
    assetId: 1,
  };
}
const localRequest = async (url) =>
  new Response(JSON.stringify(release), {
    status: url.includes("/contents/windows/") && release ? 200 : 404,
  });
const handle = installer
  ? createReleaseHandler({
      repo: "local/preview",
      token: "local",
      request: localRequest,
    })
  : createReleaseHandler({
      repo: process.env.SXCLAW_RELEASE_REPO,
      token: process.env.SXCLAW_RELEASE_TOKEN,
    });
const mime = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "text/javascript",
  ".png": "image/png",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".txt": "text/plain",
};
const server = createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(
      new URL(req.url, "http://localhost").pathname,
    );
    if (!["GET", "HEAD"].includes(req.method)) {
      res.writeHead(405);
      return res.end();
    }
    const file = basename(path);
    const isInstaller =
      release && path === "/updates/windows/" + release.filename;
    const routes = {
      "/release.json": "info",
      "/updates/windows/latest.yml": "feed",
      "/download/windows": "latest",
    };
    const kind =
      routes[path] ??
      (path.startsWith("/updates/windows/") ? "asset" : undefined);
    if (kind && !isInstaller) {
      req.query = { kind, file };
      return await handle(req, res);
    }
    const source = isInstaller
      ? installer
      : resolve(root, "." + (path === "/" ? "/index.html" : path));
    if (!isInstaller && !source.startsWith(resolve(root) + sep))
      throw new Error("Outside public");
    const entry = await stat(source);
    if (!entry.isFile()) throw new Error("No file");
    if (isInstaller)
      res.setHeader(
        "Content-Disposition",
        'attachment; filename="' + release.filename + '"',
      );
    res.writeHead(200, {
      "Content-Type": mime[extname(source)] ?? "application/octet-stream",
      "Content-Length": entry.size,
    });
    if (req.method === "HEAD") return res.end();
    await pipeline(createReadStream(source), res);
  } catch {
    if (!res.headersSent) res.writeHead(404);
    res.end();
  }
});
server.listen(Number(process.env.PORT || 4281), "127.0.0.1", () =>
  console.log("SXCLAW preview at http://127.0.0.1:" + server.address().port),
);
