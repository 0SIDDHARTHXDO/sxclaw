# Session Z live Open VSX evidence

These are bounded HTTP reads only. No package was downloaded or installed.

- `live-openvsx-search.json`: HTTPS 200 for `GET /api/-/search?query=python&size=3&offset=0&sortBy=relevance&includeAllVersions=false`; totalSize 926; first hits ms-python.python@2026.4.0, ms-python.vscode-python-envs@1.42.0, ms-python.debugpy@2026.6.0.
- `live-openvsx-detail.json`: HTTPS 200 for `GET /api/ms-python/python`; version 2026.4.0; files include sha256, download, signature, manifest, README, changelog, license, icon, vsixmanifest and publicKey; the Open VSX record's `verification` field is null.
- `live-openvsx-fuzzy-empty-query.json`: HTTPS 200 for an empty query; Open VSX still returned three fuzzy hits, so an empty query is not treated as a zero-state promise.

SXCLAW continues to show publisher verification as **unavailable** because the registry record did not
provide an authoritative verification signal. The archive SHA-256 is verified after download when the
registry supplies it; signature/public-key assets are displayed only as source facts, not claimed as
verified publisher identity.
