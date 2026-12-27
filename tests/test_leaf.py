from pathlib import Path
from zipfile import ZipFile
import csv
import json
import unittest


class FoldingBundle(unittest.TestCase):
    def test_a03_is_part_of_the_downloadable_line(self):
        root = Path(__file__).resolve().parents[1]
        base = root / "public/line"
        with ZipFile(base / "A03.zip") as leaf, ZipFile(base / "Line-01.zip") as line:
            self.assertIsNone(leaf.testzip())
            for name in [
                "A03-cycle.json",
                "A03-travel.csv",
                "A03-layout.json",
                "A03-report.json",
                "parts.csv",
                "FOLDING.md",
            ]:
                self.assertEqual(leaf.read(name), line.read(name))
            self.assertEqual(
                leaf.read("FOLDING.md"), (root / "specs/FOLDING.md").read_bytes()
            )
            rows = list(
                csv.DictReader(leaf.read("A03-travel.csv").decode().splitlines())
            )
            plan = json.loads(leaf.read("A03-cycle.json"))
            physical = plan["program"]
            stops = [q for q in json.loads(line.read("cycle.json")) if "leaf" in q]
            self.assertEqual(len(physical), 78)
            self.assertEqual(len(stops), len(physical))
            self.assertEqual(len(rows), len(physical))
            self.assertEqual(sum(q["gate"] for q in stops), 28)
            for i, (row, state, stop) in enumerate(zip(rows, physical, stops)):
                self.assertEqual(int(row["node"]), i)
                self.assertEqual(stop["leaf"], i)
                self.assertEqual(stop["action"], state["action"])
                self.assertEqual(bool(row["required"]), stop["gate"])
                self.assertEqual(float(row["headZ"]), state["hz"])
                self.assertEqual(float(row["headX"]), state["hx"])
                self.assertEqual(bool(int(row["leaves"])), state["leaves"])
            for item in json.loads(leaf.read("A03-layout.json")):
                self.assertEqual(len(item["parts"]), 40)
                self.assertGreater(
                    leaf.getinfo("A03-%02d.step" % item["index"]).file_size, 10000
                )
            for part in ["base.stl", "cover.stl", "ring.dxf"]:
                self.assertGreater(leaf.getinfo("A03-" + part).file_size, 250)
            loads = list(
                csv.DictReader(leaf.read("A03-loads.csv").decode().splitlines())
            )
            self.assertEqual(len(loads), 1448)
            result = json.loads(leaf.read("A03-report.json"))
            self.assertEqual(result["results"]["sag20"], [])
            self.assertEqual(result["weak"], 0)
            self.assertLess(result["needed"], result["allAngles"])
            parts = line.read("envelopes-mm.csv").decode().splitlines()[1:]
            self.assertEqual(len(parts), 316)
            self.assertEqual(sum(row.startswith("nip-") for row in parts), 24)
            self.assertEqual(sum(row.startswith("take-") for row in parts), 36)
            self.assertEqual(sum(row.startswith("take-leg") for row in parts), 4)
