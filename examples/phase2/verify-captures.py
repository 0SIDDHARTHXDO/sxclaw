"""Check GraphicsLab, AllocationStress or NewTrace captures with Python 3."""
import json
import math
from pathlib import Path


def require(ok, message):
    if not ok:
        raise ValueError(message)


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def check_snapshot(report):
    rows = report["blocks"]
    require(0 < len(rows) <= 30000, "Unexpected allocation count")
    for size, start, end in rows:
        require(size >= 0 and 0 <= start <= report["at"], "Bad allocation")
        require(end == -1 or start <= end <= report["at"], "Bad release time")
    return sum(size for size, _, end in rows if end == -1)


def check(root, require_replay=False):
    snapshots = sorted(root.glob("*.allocations.json"), key=lambda f: f.stat().st_mtime_ns)
    require(snapshots, "No allocation reports in " + str(root))
    newest = read(snapshots[-1])
    if require_replay:
        require(newest["name"] == "Image cache", "Replay requires GraphicsLab reports")
    if newest["name"] == "C++ new and delete":
        require(len(snapshots) >= 2, "Need two intervals")
        pair = sorted(map(read, snapshots[-2:]), key=lambda r: len(r["blocks"]), reverse=True)
        for capture in pair:
            require(not capture["limited"], "Unexpected truncation")
            check_snapshot(capture)
        for size in [384, 913]:
            require(sum(n == size and end >= 0 for n, _, end in pair[0]["blocks"]) == 8192, "Missing worker allocations")
        for report, size in zip(pair, [77777, 2048]):
            require(any(n == size and end == -1 for n, _, end in report["blocks"]), "Live block missing")
        print("NewTrace passed. Both recording intervals and all worker allocations verified.")
        return
    if newest["name"] == "Eight worker threads":
        require(len(snapshots) >= 2, "Need both snapshots")
        pair = sorted(map(read, snapshots[-2:]), key=lambda r: r["at"])
        for report in pair:
            require(report["limited"] and len(report["blocks"]) == 30000, "Truncation flag or count incorrect")
        require(list(map(check_snapshot, pair)) == [65536, 0], "Unexpected retained bytes")
        print("AllocationStress passed. Both reports are limited to 30,000 blocks.")
        return
    check_snapshot(newest)
    require(newest["name"] == "Image cache" and not newest["limited"], "Expected a GraphicsLab capture")
    for size, live in [(4096, True), (16384, False)]:
        require(any(s == size and (end == -1) == live for s, _, end in newest["blocks"]), "Missing buffer")
    counters = sorted(root.glob("*.counters.json"), key=lambda f: f.stat().st_mtime_ns)
    require(counters, "No GPU reports")
    events = read(counters[-1])["Events"]
    for name in ["D3D12", "Vulkan"]:
        samples = [e for e in events if e["name"] == name + " GPU elapsed (ms)"]
        times = [e["value"] for e in samples if "Replay" not in e["tags"]]
        if require_replay or any("Replay" in e["tags"] for e in events):
            replay = [e["value"] for e in samples if "Replay" in e["tags"]]
            require(len(replay) == 5 and all(math.isfinite(v) and v > 0 for v in replay), "Invalid replay counters")
            print(name, "replay passed", replay)
        require(len(times) == 6 and all(math.isfinite(v) and v > 0 for v in times), "Invalid " + name + " timings")
        print(name, "passed. Positive GPU durations in ms", times)


if __name__ == "__main__":
    import argparse
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("directory", type=Path, nargs="?", default=Path.cwd())
    cli.add_argument("--require-replay", action="store_true", help="Require five replay samples for each graphics API")
    args = cli.parse_args()
    check(args.directory, args.require_replay)
