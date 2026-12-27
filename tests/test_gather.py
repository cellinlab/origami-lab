import csv
import json
from pathlib import Path
import unittest
from zipfile import ZipFile


class GatherKit(unittest.TestCase):
    def test_motion_and_layouts_match_line(self):
        root = Path(__file__).resolve().parents[1]
        assets = root / "public/line"
        with (
            ZipFile(assets / "A04.zip") as kit,
            ZipFile(assets / "Line-01.zip") as line,
        ):
            self.assertIsNone(kit.testzip())
            for f in [
                "A04-report.json",
                "A04-travel.csv",
                "A04-layout.json",
                "A04-skin.json",
                "A04-bridge.stl",
                "A04-seat.stl",
                "COLLAPSE.md",
                "parts.csv",
            ]:
                self.assertEqual(kit.read(f), line.read(f))
            self.assertEqual(
                kit.read("COLLAPSE.md"), (root / "specs/COLLAPSE.md").read_bytes()
            )
            audit = json.loads(kit.read("A04-report.json"))
            self.assertLess(audit["seam"], 1e-9)
            self.assertLess(audit["peak"]["need"], audit["peak"]["threshold"])
            self.assertGreater(audit["results"]["minZ"], 3.5)
            scans = json.loads(kit.read("A04-skin.json"))
            self.assertEqual(len(scans), 125)
            for q in scans:
                self.assertTrue(q["clear"] and q["room"] and not q["unresolved"])
                self.assertGreaterEqual(q["lower"], 0.98)
                self.assertLessEqual(q["upper"], 1.02)
            for q in json.loads(kit.read("A04-layout.json")):
                self.assertEqual(len(q["parts"]), 26)
                self.assertGreater(
                    kit.getinfo("A04-%02d.step" % q["t"]).file_size, 10000
                )
            nodes = [p for p in json.loads(line.read("cycle.json")) if "gather" in p]
            rows = list(
                csv.DictReader(kit.read("A04-travel.csv").decode().splitlines())
            )
            self.assertEqual(len(rows), 249)
            self.assertEqual(len(nodes), 29)
            for r in rows:
                t = float(r["node"])
                if t.is_integer():
                    self.assertEqual(bool(r["gate"]), nodes[int(t)]["gate"])
                    self.assertEqual(r["action"], nodes[int(t)]["action"])
