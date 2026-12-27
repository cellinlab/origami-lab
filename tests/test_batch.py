import csv
import json
import unittest
from pathlib import Path
from zipfile import ZipFile


class PairedDelivery(unittest.TestCase):
    def test_sheet_receipts_and_retrofit(self):
        root = Path(__file__).resolve().parents[1]
        with ZipFile(root / "public/line/C14.zip") as kit:
            self.assertIsNone(kit.testzip())
            for f in ("specs/BATCH.md", "fixtures/C14-parts.csv"):
                self.assertEqual(kit.read(Path(f).name), (root / f).read_bytes())
            parts = kit.read("base-parts.csv").decode()
            self.assertNotIn("C12取件,导轨垫柱,", parts)
            self.assertNotIn("C12取件,纵轨与滑块,", parts)
            self.assertIn("C12取件,夹指导套,", parts)
            self.assertEqual(sum(f.endswith(".step") for f in kit.namelist()), 4)
            self.assertEqual(sum(f.endswith(".stl") for f in kit.namelist()), 5)
            trace = list(
                csv.DictReader(kit.read("C14-cycle.csv").decode().splitlines())
            )
            faults = list(
                csv.DictReader(kit.read("C14-faults.csv").decode().splitlines())
            )
            self.assertEqual(len(trace), 290)
            for event, fault in zip(trace, faults, strict=True):
                self.assertEqual(event["virtual_input"], fault["input"])
                self.assertEqual(event["node"], fault["stop"])
            layout = json.loads(kit.read("C14-layout.json"))
            loads = json.loads(kit.read("C14-loads.json"))
            self.assertEqual(layout["seats"], [-684, -480])
            for n, seq in enumerate(layout["layouts"]):
                self.assertEqual(seq[2]["y"], layout["seats"][n])
                self.assertEqual(seq[5]["paper"], seq[-1]["paper"])
                self.assertEqual(seq[-1]["y"], -250)
                self.assertEqual(
                    loads["paths"][n]["travel_mm"], abs(seq[-1]["y"] - seq[2]["y"])
                )
