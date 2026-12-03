# Warehouse Audit

Open this folder in SXCLAW's general coding workspace. The project models 256 depots receiving, transferring and shipping 128 products. Each transfer is delivered twice to exercise retry handling.

1. Run the **build** task. Node creates 256 input files under `data/`, reads them back and writes `summary.json`.
2. Open **Preview**. Search for a depot to inspect its inventory. Clear the search to restore all rows.
3. Run **test** to check transfers, shipments, rejected movements, retries and overflow.
4. Run **audit** with Python 3 on PATH. SQLite independently aggregates the input, checks all 256 depot balances against the JavaScript result and compares network totals with the inventory plan.

The commands also run directly with `node build.mjs`, `node --test ledger.test.mjs` and `python audit.py`. The project uses standard libraries and synthetic data throughout. Building again regenerates the same inputs and balances.
