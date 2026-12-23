// Local preview. Only public/ and the explicitly selected installer are served.
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { basename, extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { pipeline } from "node:stream/promises";
import { createReleaseHandler, installerPattern } from "./lib/release.mjs";

const root = fileURLToPath(new URL("./public/", import.meta.url));
const live = process.argv[2] === "--live";
const installer = !live && process.argv[2] && resolve(process.argv[2]);
let release;
if (installer) {
  const filename = basename(installer);
  const match = installerPattern.exec(filename);
  if (!match) throw new Error("Use a versioned SXCLAW Windows installer");
  const hash = createHash("sha512");
  const digest = createHash("sha256");
  for await (const chunk of createReadStream(installer)) {
    hash.update(chunk);
    digest.update(chunk);
  }
  const releaseNotes = process.argv[3] ? await readFile(process.argv[3], "utf8") : undefined;
  if (releaseNotes && !releaseNotes.startsWith("SXCLAW " + match[1] + " "))
    throw new Error("The selected release notes do not match the installer version");
  release = {
    version: match[1],
    size: (await stat(installer)).size,
    sha512: hash.digest("base64"),
    sha256: digest.digest("hex"),
    releaseNotes,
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
    if (live && kind) {
      const origin = "https://www.sxclawai.com";
      if (kind === "latest" || kind === "asset") {
        if (kind === "asset" && !installerPattern.test(file)) {
          res.writeHead(404);
          return res.end();
        }
        const route = kind === "asset" ? "/updates/windows/" + file : path;
        res.writeHead(302, { Location: origin + route });
        return res.end();
      }
      const response = await fetch(origin + path, {
        redirect: "error",
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new Error("Release unavailable");
      res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      return res.end(JSON.stringify(await response.json()));
    }
    if (kind && !isInstaller) {
      if (installer) res.setHeader("X-SXCLAW-Preview", "local");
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
