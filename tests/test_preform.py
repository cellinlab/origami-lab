import csv
import json
import unittest
from pathlib import Path
from zipfile import ZipFile


class PreformKit(unittest.TestCase):
    def test_machine_files(self):
        root = Path(__file__).resolve().parents[1]
        assets = root / "public/line"
        with (
            ZipFile(assets / "B07.zip") as kit,
            ZipFile(assets / "Line-01.zip") as line,
        ):
            self.assertIsNone(kit.testzip())
            for name in kit.namelist():
                if not name.endswith(".step"):
                    self.assertEqual(kit.read(name), line.read(name))
            for src in ["specs/PREFORM.md", "fixtures/parts.csv"]:
                self.assertEqual(kit.read(Path(src).name), (root / src).read_bytes())
            layouts = json.loads(kit.read("B07-layout.json"))
            self.assertEqual([q["i"] for q in layouts], [0, 6, 40, 80, 154, 175])
            for q in layouts:
                self.assertEqual(len(q["parts"]), 20)
                self.assertGreater(
                    kit.getinfo("B07-%03d.step" % q["i"]).file_size, 10000
                )
            data = json.loads(kit.read("B07-cycle.json"))
            stops = [q for q in json.loads(line.read("cycle.json")) if "form" in q]
            rows = list(
                csv.DictReader(kit.read("B07-travel.csv").decode().splitlines())
            )
            self.assertEqual(len(rows), 193)
            self.assertEqual(len(stops), len(rows))
            self.assertEqual(data["sequence"][data["liftAt"]]["k"], 162)
            for r, q, pose in zip(rows, stops, data["sequence"], strict=True):
                self.assertEqual(int(r["node"]), q["form"])
                self.assertEqual(bool(r["gate"]), q["gate"])
                self.assertEqual(r["action"], q["action"])
                self.assertEqual(int(r["k"]), pose["k"])
                self.assertAlmostEqual(float(r["z"]), q["z"] + 44)
                self.assertAlmostEqual(float(r["y"]), q["y"])
            report = json.loads(kit.read("B07-report.json"))
            self.assertLess(report["deviation"], 1e-9)
            self.assertGreater(report["beam"]["margin"], 0)
