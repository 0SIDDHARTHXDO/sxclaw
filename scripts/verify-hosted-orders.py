"""Offline QA for the reviewed checkout.cjs and stock.py demo patches.

Run from the disposable, reviewed demo checkout. Do not use with arbitrary
downloads. This deliberately runs the two source files under test.
"""
import importlib.util
import json
from pathlib import Path
import sqlite3
import subprocess
import unittest


def stock_module():
    spec = importlib.util.spec_from_file_location("stock", Path.cwd() / "stock.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


allocate = stock_module().allocate


def prices(items):
    program = """
        const {checkout} = require('./checkout.cjs')
        const rows = JSON.parse(require('node:fs').readFileSync(0,'utf8'))
        console.log(JSON.stringify(rows.map(([c,d]) => checkout(c,d))))
    """
    return json.loads(subprocess.run(["node", "-e", program], text=True,
                                     input=json.dumps(items), check=True,
                                     capture_output=True, timeout=15).stdout)


class IntegratedCheckout(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.addCleanup(self.db.close)
        self.db.executescript("""
            CREATE TABLE products(sku TEXT PRIMARY KEY, available INTEGER CHECK(available>=0), price INTEGER);
            INSERT INTO products VALUES ('keyboard',2,999),('laptop',1,120000),('mouse',6,101);
            CREATE TABLE orders(order_id TEXT PRIMARY KEY, sku TEXT, shipped INTEGER,
                                pending INTEGER, charged INTEGER);
        """)

    def order(self, order_id, sku, requested, discount):
        with self.db:
            available, unit = self.db.execute(
                "SELECT available, price FROM products WHERE sku=?", (sku,)).fetchone()
            filled, pending = allocate(requested, available)
            charged, = prices([[filled * unit, discount]])
            self.db.execute("UPDATE products SET available=available-? WHERE sku=?", (filled, sku))
            self.db.execute("INSERT INTO orders VALUES(?,?,?,?,?)",
                            (order_id, sku, filled, pending, charged))
            return filled, pending, charged

    def test_backorders_and_partial_fulfillment(self):
        self.assertEqual(self.order("a", "keyboard", 3, 25), (2, 1, 1499))
        self.assertEqual(self.order("b", "keyboard", 1, 30), (0, 1, 0))

    def test_duplicate_id_rolls_back_stock_and_payment(self):
        self.assertEqual(self.order("c", "mouse", 1, 50), (1, 0, 51))
        with self.assertRaises(sqlite3.IntegrityError):
            self.order("c", "mouse", 2, 20)
        self.assertEqual(self.db.execute("SELECT available FROM products WHERE sku='mouse'").fetchone(), (5,))
        self.assertEqual(self.db.execute("SELECT SUM(charged) FROM orders").fetchone(), (51,))

    def test_discount_limits_on_separate_products(self):
        self.assertEqual(self.order("d", "laptop", 1, 120), (1, 0, 0))
        self.assertEqual(self.order("e", "mouse", 5, -10), (5, 0, 505))

    def test_inventory_grid(self):
        for requested in range(101):
            for available in range(101):
                self.assertEqual(allocate(requested, available),
                                 (min(requested, available), max(0, requested-available)))

    def test_integer_discount_grid(self):
        # Independent integer arithmetic, including half-cent ties.
        subprocess.run(["node", "-e", """
            const {checkout} = require('./checkout.cjs')
            const assert = require('node:assert/strict')
            for(let c=0;c<=10000;c++) for(let d=-20;d<=120;d++) {
              assert.equal(checkout(c,d),d<0?c:d>100?0:Math.floor((c*(100-d)+50)/100))
            }
        """], check=True, timeout=20)


if __name__ == "__main__":
    unittest.main(verbosity=2)
