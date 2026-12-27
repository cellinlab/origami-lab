import csv
import hashlib
import json
import unittest
from pathlib import Path
from zipfile import ZipFile


class InstalledTurnover(unittest.TestCase):
    def test_rear_fork_and_bridge_share_the_installed_axis_table(self):
        root = Path(__file__).resolve().parents[1]
        assets = root / "public/line"
        with (
            ZipFile(assets / "B10-installed.zip") as kit,
            ZipFile(assets / "Line-01.zip") as line,
        ):
            self.assertIsNone(kit.testzip())
            for name in kit.namelist():
                if not name.endswith(".step"):
                    self.assertEqual(kit.read(name), line.read(name))
            for name in ["specs/BRIDGE.md", "fixtures/parts.csv"]:
                self.assertEqual(kit.read(Path(name).name), (root / name).read_bytes())
            report = json.loads(kit.read("B10-report.json"))
            sheet = (root / "public/physics/preform.bin").read_bytes()
            self.assertEqual(report["hash"], hashlib.sha256(sheet).hexdigest())
            trace = kit.read("B10-travel.csv")
            self.assertEqual(report["travel"], hashlib.sha256(trace).hexdigest())
            rows = list(csv.DictReader(trace.decode().splitlines()))
            cmd = json.loads(line.read("B07-cycle.json"))["sequence"]
            self.assertEqual(len(rows), 707)
            self.assertEqual(len(cmd), len(rows))
            for i, (row, q) in enumerate(zip(rows, cmd, strict=True)):
                self.assertEqual(int(row["node"]), i)
                self.assertEqual(float(row["axisZ"]), q["axis"])
                self.assertEqual(float(row["angle_rad"]), q["angle"])
                self.assertEqual(float(row["offsetY"]), q["receiver"])
                self.assertEqual(row["grip"] == "true", q["grip"])
                self.assertEqual(row["landed"] == "true", q["landed"])
            layouts = json.loads(kit.read("B10-layout.json"))
            self.assertEqual([q["i"] for q in layouts],
                             [329, 553, 556, 560, 689, 690, 691, 693, 695])
            for frame in layouts:
                i = frame["i"]
                self.assertGreater(kit.getinfo("B10-%03d.step" % i).file_size, 100000)
                self.assertEqual(len(frame["parts"]), 56)
                for p in frame["parts"]:
                    if p["shape"] == "ball":
                        for k, val in zip("XYZ", p["center"], strict=True):
                            self.assertEqual(float(rows[i][p["id"] + "-" + k]), val)
            self.assertEqual(len(report["sweeps"]), 2)
            for sweep in report["sweeps"]:
                self.assertIn("faces 28754432", sweep)
            self.assertEqual(report["spins"], 2)
            self.assertLess(report["deviation"], 1e-9)
            self.assertGreater(kit.getinfo("B10-bushing.stl").file_size, 500)
