"""Create read-only installer test media for a clean, disposable Windows 11 VirtualBox guest.
Requires pycdlib. No OS installation, licensing, host installer launch or network access.
Usage: python scripts/create-windows11-qa-media.py previous-dir candidate-dir output.iso [VirtualBox-hardware-uuid [Check.exe [--rollback|--resume-upgrade|--upgrade-only]]]
Build the optional Windows Forms runner from qa/windows/GuestUpgrade.cs.
It writes results to the guest's COM1 port and requires a pinned guest.
"""
import base64
import hashlib
import io
import json
from pathlib import Path
import re
import sys
import uuid

import pycdlib


def load(directory):
    meta = (directory / "latest.yml").read_text(encoding="utf-8")
    (version,) = re.findall(r"^version: (\d+\.\d+\.\d+)$", meta, re.M)
    (expected,) = re.findall(r"^sha512: ([A-Za-z0-9+/]{86}==)$", meta, re.M)
    file = directory / f"SXCLAW-Setup-{version}-x64.exe"
    sha256, sha512 = hashlib.sha256(), hashlib.sha512()
    with file.open("rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            sha256.update(block)
            sha512.update(block)
    if base64.b64decode(expected, validate=True) != sha512.digest():
        raise ValueError(f"Digest mismatch for {version}")
    return version, file, sha256.hexdigest()


def main(previous, candidate, output, guest_id=None, runner=None, mode=None):
    if mode not in (None, "--rollback", "--resume-upgrade", "--upgrade-only"):
        raise ValueError("Unrecognized QA media mode")
    old, new = load(previous), load(candidate)
    if tuple(map(int, old[0].split("."))) >= tuple(map(int, new[0].split("."))):
        raise ValueError("Expected an upgrade")
    template = Path(__file__).with_name("windows-sandbox-guest.ps1").read_text(encoding="utf8")
    guard = next(line for line in template.splitlines() if "Only for Windows Sandbox" in line)
    # The Sandbox-only script stays unchanged. Never allow this adaptation to run on a regular PC.
    vm_guard = r"""$pc=Get-CimInstance Win32_ComputerSystem
if ($pc.Model -notmatch '^VirtualBox' -or $pc.Name -ne 'SXCLAW-QA11' -or $env:USERNAME -ne 'SxLab') {throw 'Requires disposable SXCLAW-QA11 VirtualBox guest and SxLab user'}
if ((Get-CimInstance Win32_OperatingSystem).ProductType -ne 1 -or [Environment]::OSVersion.Version.Build -lt 22000 -or ![Environment]::Is64BitOperatingSystem){throw 'Requires Windows 11 x64 client'}
if ((Get-Volume -DriveLetter ([char]$PSScriptRoot[0])).FileSystemLabel -ne 'SXCLAW_QA'){throw 'Requires test DVD'}
if ((Get-NetAdapter -ErrorAction SilentlyContinue | Where-Object Status -eq 'Up')){throw 'Disconnect networking for the offline test'}
if ((Test-Path "$env:APPDATA\SXCLAW") -or (Test-Path "$env:APPDATA\openassist-desktop")){throw 'Expected a fresh test account'}
$null=New-Item -ItemType Directory -Path 'C:\TestOutput' -Force"""
    if guest_id is not None:
        # Pin an isolated test VM before boot, even when Windows assigns the PC name.
        identity = uuid.UUID(guest_id)
        swapped = uuid.UUID(bytes_le=identity.bytes)
        if not identity.int:
            raise ValueError("Empty VM ID")
        vm_guard = vm_guard.replace("$pc.Name -ne 'SXCLAW-QA11'",
            f"(Get-CimInstance Win32_ComputerSystemProduct).UUID -notin @('{identity}','{swapped}')")
        vm_guard = vm_guard.replace("SXCLAW-QA11 VirtualBox guest", "pinned VirtualBox guest")
    guest = template.replace(guard, vm_guard).replace('Windows Sandbox $(', 'Windows VirtualBox $(')
    guest = guest.replace('    Add-Content -LiteralPath $log', '    Write-Host $detail\n    Add-Content -LiteralPath $log')
    versions = {"requiredWindows": "11", "previous": old[0], "candidate": new[0], "diskProfile": "virtual-dvd"}
    media = pycdlib.PyCdlib()
    media.new(interchange_level=3, joliet=3, vol_ident="SXCLAW_QA")
    streams = []

    def text(short, long, value):
        blob = value.replace("\r\n", "\n").replace("\n", "\r\n").encode("ascii")
        streams.append(io.BytesIO(blob))
        media.add_fp(streams[-1], len(blob), iso_path="/" + short + ";1", joliet_path="/" + long)

    for short, (version, file, digest) in [("OLD", old), ("NEW", new)]:
        media.add_file(str(file), iso_path="/" + short + ".EXE;1", joliet_path="/" + file.name)
        text(short + ".SHA", file.name + ".sha256", digest)
        print(version, digest)
    if runner is not None:
        if not guest_id:
            raise ValueError("Pin the target guest before including the native runner")
        text("GUEST.ID", "guest.id", f"{identity}\n{swapped}")
        text("NAMES.TXT", "versions.txt", old[0] + "\n" + new[0])
        if mode == "--rollback":
            text("ROLLBACK.TXT", "rollback.txt", "Retry after interrupted rollback on the same guest")
        if mode == "--resume-upgrade":
            text("RESUME.TXT", "resume.txt", "Recheck installed upgrade on the original guest profile")
        if mode == "--upgrade-only":
            text("UPGRADE.TXT", "upgrade.txt", "Install previous, upgrade, reopen and remove")
        media.add_file(str(runner), iso_path="/CHECK.EXE;1", joliet_path="/Check.exe")
    text("VERSIONS.JSN", "versions.json", json.dumps(versions))
    text("VERIFY.PS1", "verify.ps1", guest)
    text("RUN.CMD", "Run checks.cmd", r"""@echo off
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0verify.ps1"
if errorlevel 1 (echo FAIL - see C:\TestOutput) else (echo PASS - see C:\TestOutput)
pause
""")
    with output.open("xb") as target:
        media.write_fp(target)
    media.close()
    check = pycdlib.PyCdlib()
    check.open(str(output))
    try:
        for _, file, digest in (old, new):
            h = hashlib.sha256()
            with check.open_file_from_iso(joliet_path="/" + file.name) as stream:
                for block in iter(lambda: stream.read(1024 * 1024), b""):
                    h.update(block)
            if h.hexdigest() != digest:
                raise ValueError("Test media readback failed")
    finally:
        check.close()
    print("Verified both installers on test media", output)


if __name__ == "__main__":
    main(*map(Path, sys.argv[1:4]), *sys.argv[4:])
