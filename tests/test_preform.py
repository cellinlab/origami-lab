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
            self.assertEqual([q["i"] for q in layouts], [0, 6, 40, 121, 155, 304, 325])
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
            self.assertEqual(len(rows), 1046)
            self.assertEqual(len(stops), len(rows))
            self.assertEqual(data["sequence"][data["liftAt"]]["k"], 312)
            for r, q, pose in zip(rows, stops, data["sequence"], strict=True):
                self.assertEqual(int(r["node"]), q["form"])
                self.assertEqual(bool(r["gate"]), q["gate"])
                self.assertEqual(r["action"], q["action"])
                self.assertEqual(int(r["k"]), pose["k"])
                self.assertAlmostEqual(float(r["cz" if pose["cart"] else "z"]), q["z"] + 44)
                self.assertAlmostEqual(float(r["cy" if pose["cart"] else "y"]), q["y"])
            report = json.loads(kit.read("B07-report.json"))
            solid = json.loads(kit.read("B07-solid.json"))
            self.assertEqual(report["hash"], solid["hash"])
            self.assertEqual([s["spans"] for s in solid["reports"]], [149, 362])
            self.assertEqual(len(solid["rows"]), 511)
            for r in solid["rows"]:
                self.assertTrue(
                    r[1] == 0
                    and r[3] >= 0.98
                    and r[4] <= 1.02
                    and r[5] == r[6] == 1
                    and r[9] == 0
                )
            self.assertGreater(report["oldGap"] - report["gap"], 10)
            self.assertEqual(report["contact"]["faces"], [41, 41])
            self.assertLess(report["deviation"], 1e-9)
            self.assertGreater(report["beam"]["margin"], 2.44)
            self.assertGreater(report["tongue"], 1.42)
            self.assertGreater(report["minCup"], 1.60)
            self.assertGreater(report["probe"]["railMargin"], 4.41)
            self.assertLess(report["probe"]["deflection"]["total"], 0.018)
            self.assertGreater(report["probe"]["baseline"]["total"], 0.048)
            self.assertIn("tip unresolved", report["probe"]["overtravel"])
            self.assertIn("50421504", report["probe"]["sweep"])
            installed = json.loads(kit.read("B09-installed.json"))
            self.assertEqual(installed["exchangeAt"], 329)
            self.assertEqual(installed["heldAt"], 553)
            self.assertEqual(len(installed["receiver"]), 6)
            self.assertEqual(len(installed["stations"]), 6)
            self.assertGreater(len(kit.read("B09-12-clamp.stl")), 2000)
            for frame in installed["stations"]:
                idx = frame["i"]
                name = "B09-%03d.step" % idx
                self.assertEqual(kit.read(name), line.read(name))
                self.assertEqual(len(frame["probe"]), 14)
                for axis in ("ballY", "ballZ"):
                    self.assertAlmostEqual(float(rows[idx][axis]), frame["pose"][axis])
            self.assertEqual(rows[-1]["ballY"], "-180")
