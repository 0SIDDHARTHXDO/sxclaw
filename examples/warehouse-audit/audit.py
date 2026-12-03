"""Independently reconcile every depot using SQLite and the input movement files."""
import json
import sqlite3
from pathlib import Path

root = Path(__file__).resolve().parent
db = sqlite3.connect(":memory:")
db.execute("create table movement(id text, sku text, src text, dst text, qty integer)")
shards = sorted((root / "data").glob("Depot-*.jsonl"))
if len(shards) != 256:
    raise ValueError("Expected 256 depot files. Run the build first.")
for shard in shards:
    with shard.open(encoding="utf-8") as stream:
        db.executemany(
            "insert into movement values (:id,:sku,:from,:to,:units)",
            (json.loads(line) for line in stream),
        )
db.execute("create temp table distinct_rows as select distinct * from movement")
db.execute("create unique index movement_id on distinct_rows(id)")
sites = [
    dict(site=site, products=products, units=units)
    for site, products, units in db.execute("""
        with changes as (
          select dst as site, sku, qty as change from distinct_rows where dst <> ''
          union all select src, sku, -qty from distinct_rows where src <> ''
        )
        select site, count(distinct sku), sum(change) from changes group by site order by site
    """)
]
rows = db.execute("select count(*) from movement").fetchone()[0]
events = db.execute("select count(*) from distinct_rows").fetchone()[0]
result = dict(inputRows=rows, events=events, units=sum(row["units"] for row in sites), sites=sites)
expected_units = sum(20 + sku % 7 - (2 + depot % 3) for depot in range(256) for sku in range(128))
if (rows, events, result["units"]) != (131072, 98304, expected_units):
    raise ValueError("Network totals differ from the inventory plan")
if result != json.loads((root / "summary.json").read_text(encoding="utf-8")):
    raise ValueError("JavaScript and SQL disagree on the depot balances")
print(f"SQL verified {len(sites)} depots, {events} unique movements and {expected_units} units.")
