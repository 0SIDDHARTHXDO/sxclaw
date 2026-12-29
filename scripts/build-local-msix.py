"""Package an SXCLAW win-unpacked directory for offline validation only.

Requires Windows SDK (MakeAppx), Node with project dependencies, Python 3.11+
and Pillow. Does not register any package, change trust, or publish a release.
"""
import argparse
import base64
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import xml.etree.ElementTree as ET
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / "build/msix-local/AppxManifest.xml"
MARKER = "sxclaw-local-msix.json"


def digest(file):
    with file.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def prepare(source, stage, version):
    # Reject stale releases that could download the NSIS installer.
    check = """
    const asar = require('@electron/asar')
    const get = name => asar.extractFile(process.argv[1], require('node:path').normalize(name)).toString()
    const pkg = JSON.parse(get('package.json'))
    if (pkg.version !== process.argv[2] || !get(pkg.main).includes(process.argv[3]))
      throw Error('Rebuild the Windows payload with the local MSIX update guard.')
    """
    subprocess.run(["node", "-e", check, source / "resources/app.asar", version, MARKER],
                   cwd=ROOT, check=True)
    with (source / "SXCLAW.exe").open("rb") as exe:
        exe.seek(0x3C)
        exe.seek(int.from_bytes(exe.read(4), "little"))
        if exe.read(6) != b"PE\0\0\x64\x86":
            raise ValueError("Expected SXCLAW.exe for Windows x64")
    for item in source.rglob("*"):
        if item.lstat().st_file_attributes & 0x400:
            raise ValueError(f"Refusing reparse point in package input {item}")
    shutil.copytree(source, stage, ignore=lambda folder, _: (
        ["app-update.yml", "elevate.exe"] if Path(folder) == source / "resources" else []
    ))
    shutil.copyfile(MANIFEST, stage / "AppxManifest.xml")
    (stage / "resources" / MARKER).write_text(json.dumps({"version": version}), encoding="utf8")
    (stage / "Assets").mkdir()
    with Image.open(ROOT / "build/icon.png") as icon:
        for name, size in [("StoreLogo", 50), ("Square44x44Logo", 44), ("Square150x150Logo", 150)]:
            icon.convert("RGBA").resize((size, size), Image.Resampling.LANCZOS).save(
                stage / "Assets" / (name + ".png"))


def verify(stage, unpack):
    manifest = ET.parse(unpack / "AppxManifest.xml").getroot()
    identity = manifest.find("{*}Identity")
    if identity.attrib != ET.parse(MANIFEST).getroot().find("{*}Identity").attrib:
        raise ValueError("Package identity changed")
    files = {str(p.relative_to(stage)) for p in stage.rglob("*") if p.is_file()}
    actual = {str(p.relative_to(unpack)) for p in unpack.rglob("*") if p.is_file()}
    if actual - {"[Content_Types].xml", "AppxBlockMap.xml"} != files:
        raise ValueError(f"Unexpected unpacked inventory {sorted(actual ^ files)[:12]}")
    blockmap = ET.parse(unpack / "AppxBlockMap.xml").getroot()
    if blockmap.get("HashMethod") != "http://www.w3.org/2001/04/xmlenc#sha256":
        raise ValueError("Expected SHA-256 block map")
    remaining = files.copy()
    count = 0
    for entry in blockmap.findall("{*}File"):
        name = entry.attrib["Name"]
        remaining.remove(name)
        target = unpack / name
        if target.stat().st_size != int(entry.attrib["Size"]):
            raise ValueError(f"Size mismatch for {name}")
        with target.open("rb") as reader, (stage / name).open("rb") as original:
            for block in entry.findall("{*}Block"):
                data = reader.read(65536)
                if not data or data != original.read(65536):
                    raise ValueError(f"Content mismatch for {name}")
                if hashlib.sha256(data).digest() != base64.b64decode(block.attrib["Hash"]):
                    raise ValueError(f"Block hash mismatch for {name}")
                count += 1
            if reader.read(1) or original.read(1):
                raise ValueError(f"Incomplete block map for {name}")
    if remaining:
        raise ValueError(f"Files missing from block map {sorted(remaining)[:12]}")
    return len(files), count


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="Fresh win-unpacked directory")
    parser.add_argument("--sdk", type=Path, help="Path to x64 MakeAppx.exe")
    args = parser.parse_args()
    sdk = args.sdk or max(
        Path("C:/Program Files (x86)/Windows Kits/10/bin").glob("*/x64/makeappx.exe"),
        key=lambda path: tuple(map(int, path.parents[1].name.split("."))))
    version = json.loads((ROOT / "package.json").read_text("utf8"))["version"]
    output = ROOT / "release" / f"msix-validation-{version}"
    output.mkdir(parents=True, exist_ok=True)
    work_root = ROOT / ".local"
    work_root.mkdir(exist_ok=True)
    work = Path(tempfile.mkdtemp(prefix="msix-", dir=work_root))
    print(f"Evidence {work}", flush=True)
    package = work / f"SXCLAW-{version}-x64-LocalValidation.msix"
    if (output / package.name).exists():
        raise FileExistsError(f"Previous validation package exists in {output}")
    stage, unpack = work / "stage", work / "unpack"
    prepare(args.source.resolve(strict=True), stage, version)
    for action, folder in (("pack", stage), ("unpack", unpack)):
        log = work / f"{action}.log"
        print(f"{action} with {sdk}", flush=True)
        with log.open("wb") as stream:
            subprocess.run([sdk, action, "/d", folder, "/p", package], check=True,
                           stdout=stream, stderr=subprocess.STDOUT)
    files, blocks = verify(stage, unpack)
    checksum = digest(package)
    package_version = ET.parse(MANIFEST).getroot().find("{*}Identity").get("Version")
    report = [
        f"SXCLAW {version} | MSIX {package_version} | Windows x64",
        "Local validation only. Unsigned. Identity SXCLAW.LocalValidation.",
        "PASS  Windows SDK MakeAppx pack and unpack",
        f"PASS  {files:,} files compared with staging and {blocks:,} SHA-256 blocks checked",
        f"Size  {package.stat().st_size:,} bytes",
        f"SHA-256  {checksum}",
        "No installation, identity registration, certificate trust or Store certification performed.",
    ]
    print("\n".join(report))
    shutil.copyfile(MANIFEST, output / MANIFEST.name)
    (output / "report.txt").write_text("\n".join(report) + "\n", encoding="utf8")
    (output / "SHA256SUMS.txt").write_text(f"{checksum}  {package.name}\n", encoding="ascii")
    package.rename(output / package.name)


if __name__ == "__main__":
    main()
