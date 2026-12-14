// Read-only production check. Download and verify the exact public asset, never run it.
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { pipeline } from "node:stream/promises";
import { parse } from "yaml";

const [version, thumbprint] = process.argv.slice(2);
if (!/^\d+\.\d+\.\d+$/.test(version ?? "") || !/^[A-Fa-f0-9]{40}$/.test(thumbprint ?? ""))
  throw new Error("Supply the expected stable version and approved public signer thumbprint.");
const origin = new URL("https://sxclawai.com/updates/windows/");
const name = "SXCLAW-Setup-" + version + "-x64.exe";
const allowed = new Set(["sxclawai.com", "www.sxclawai.com"]);
async function read(path, asset) {
  let url = new URL(path, origin);
  const signal = AbortSignal.timeout(asset ? 600000 : 30000);
  for (let redirects = 0; redirects <= 5; redirects++) {
    if (url.protocol !== "https:" || url.username || url.password || url.port ||
        !(allowed.has(url.hostname) || (asset && url.hostname === "release-assets.githubusercontent.com")))
      throw Error("Rejected an unexpected update origin.");
    const response = await fetch(url, { redirect: "manual", signal, cache: "no-store" });
    if (response.status === 200) return response;
    await response.body?.cancel();
    if (![301,302,303,307,308].includes(response.status) || !response.headers.has("location"))
      throw Error("Unexpected update status " + response.status);
    url = new URL(response.headers.get("location"), url);
  }
  throw Error("Too many update redirects.");
}

const feed = await read("latest.yml", false);
const bytes = [];
let length = 0;
for await (const part of feed.body) {
  length += part.length;
  if (length > 65536) throw Error("Oversized feed.");
  bytes.push(part);
}
const meta = parse(Buffer.concat(bytes).toString("utf8"), { maxAliasCount: 0 });
if (meta?.version !== version) throw Error("Expected " + version + ", public version is " + String(meta?.version).slice(0,30));
const file = meta.files?.[0];
if (!Array.isArray(meta.files) || meta.files.length !== 1 || meta.path !== name || file?.url !== name ||
    !Number.isSafeInteger(file.size) || file.size < 1 || file.size > 2147483648 ||
    file.sha512 !== meta.sha512 || !/^[A-Za-z0-9+/]{86}==$/.test(file.sha512) ||
    typeof meta.releaseNotes !== "string" || !meta.releaseNotes.trim())
  throw Error("Unexpected release metadata or missing notes.");

const dir = await mkdtemp(join(tmpdir(), "sx-public-check-"));
try {
  const path = join(dir,name);
  const hash = createHash("sha512");
  let size = 0;
  const binary = await read(name, true);
  await pipeline(binary.body, async function* (source) {
    for await (const chunk of source) {
      size += chunk.length;
      if (size > file.size) throw Error("Too many bytes.");
      hash.update(chunk);
      yield chunk;
    }
  }, createWriteStream(path, { flags:"wx" }));
  if (size !== file.size || hash.digest("base64") !== file.sha512) throw Error("Installer checksum mismatch.");
  console.log("HTTPS feed, notes, download and SHA-512 verified", version, size);
  const check = fileURLToPath(new URL("./verify-release-signature.ps1",import.meta.url));
  // A parent pwsh 7 session can leave PSModulePath pointing at incompatible modules.
  const psHome = join(process.env.SystemRoot,"System32","WindowsPowerShell","v1.0");
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.toLowerCase() === "psmodulepath") delete env[key];
  env.PSModulePath = join(psHome, "Modules");
  const sha256 = execFileSync(join(psHome,"powershell.exe"),["-NoProfile","-NonInteractive","-File",check,"-File",path,"-Thumbprint",thumbprint],{windowsHide:true,encoding:"utf8",env}).trim();
  if (!/^[a-f0-9]{64}$/.test(sha256)) throw Error("Signature verification returned no digest.");
  console.log("Public installer verified", sha256);
} finally {
  await rm(dir, {recursive:true,force:true});
}
