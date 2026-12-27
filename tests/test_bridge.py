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
            self.assertEqual(len(rows), 1053)
            self.assertEqual(len(cmd), len(rows))
            for i, (row, q) in enumerate(zip(rows, cmd, strict=True)):
                self.assertEqual(int(row["node"]), i)
                self.assertEqual(float(row["axisZ"]), q["axis"])
                self.assertEqual(float(row["angle_rad"]), q["angle"])
                self.assertEqual(float(row["offsetY"]), q["receiver"])
                self.assertEqual(row["grip"] == "true", q["grip"])
                self.assertEqual(row["landed"] == "true", q["landed"])
                for label, attr in [
                    ("drop", "drop"),
                    ("takeY", "takeY"),
                    ("takeZ", "takeZ"),
                    ("takeOut", "takeOut"),
                    ("takeGap", "takeGap"),
                    ("trayX", "cart"),
                    ("splitY", "split"),
                    ("lowerWithdrawn", "tongue"),
                    ("probeCY", "cy"),
                    ("probeCZ", "cz"),
                    ("shoeStroke", "shoe"),
                    ("probeY", "ballY"),
                    ("probeZ", "ballZ"),
                    ("upperY", "y"),
                    ("upperZ", "z"),
                    ("reverseK", "reverseK"),
                    ("curlK", "curlK"),
                    ("sideX", "sx"),
                    ("sideY", "sy"),
                    ("sideZ", "sz"),
                    ("edgeX", "edgeX"),
                    ("cupTilt_deg", "cupAngle"),
                    ("inclination_deg", "tilt"),
                    ("tipRise", "tipRise"),
                ]:
                    self.assertEqual(float(row[label]), q[attr])
                for label, attr in [
                    ("upperVacuum", "tip"),
                    ("frontVacuum", "front"),
                    ("probeHeld", "rod"),
                    ("sideVacuum", "sides"),
                    ("takeHold", "takeHold"),
                ]:
                    self.assertEqual(row[label] == "true", q[attr])
                self.assertEqual(row["fault"], q["gate"])
            layouts = json.loads(kit.read("B10-layout.json"))
            self.assertEqual(
                [q["i"] for q in layouts],
                [
                    329,
                    553,
                    556,
                    560,
                    689,
                    690,
                    691,
                    693,
                    695,
                    699,
                    700,
                    720,
                    723,
                    724,
                    727,
                    808,
                    814,
                    856,
                    1015,
                    1019,
                    1023,
                    1025,
                    1026,
                    1028,
                    1030,
                    1034,
                    1036,
                    1037,
                    1040,
                ],
            )
            for frame in layouts:
                i = frame["i"]
                self.assertGreater(kit.getinfo("B10-%03d.step" % i).file_size, 100000)
                self.assertEqual(len(frame["parts"]), 61)
                for p in frame["parts"]:
                    if p["shape"] == "ball":
                        for k, val in zip("XYZ", p["center"], strict=True):
                            self.assertEqual(float(rows[i][p["id"] + "-" + k]), val)
            self.assertEqual(len(report["sweeps"]), 2)
            for sweep in report["sweeps"]:
                self.assertIn("faces 28754432", sweep)
            self.assertGreater(kit.getinfo("B10-sleeve-fit.stl").file_size, 500)
            self.assertEqual(len(report["backSweeps"]), 2)
            self.assertEqual(
                report["reverse"]["hash"],
                hashlib.sha256(
                    (root / "public/physics/reverse.bin").read_bytes()
                ).hexdigest(),
            )
            for sweep in report["backSweeps"]:
                self.assertIn("faces 13769728", sweep)
            for frame in layouts:
                if frame["i"] in [814, 856]:
                    self.assertEqual(len(frame["sideTools"]), 20)
                if frame["i"] in [723, 724, 808, 814, 856]:
                    self.assertEqual(frame["tools"]["pose"], cmd[frame["i"]])
                    self.assertEqual(len(frame["tools"]["probe"]), 14)
            self.assertEqual(len(report["edgeCoverage"]), 2)
            for edge in report["edgeCoverage"]:
                self.assertGreater(edge["approach"], 14.68)
                self.assertGreater(edge["low"], 0.32)
                self.assertLess(edge["high"], 2.25)
                self.assertGreater(edge["gaps"], 1.22)
                self.assertGreater(edge["degree"], 0.26)
                self.assertLess(edge["drift"], 1.36)
                self.assertEqual(edge["checked"], 23542)
            self.assertEqual(len(report["curlSweeps"]), 2)
            for sweep in report["curlSweeps"]:
                self.assertIn("faces 52243968", sweep)
            self.assertEqual(
                report["curl"],
                hashlib.sha256(
                    (root / "public/physics/curl.bin").read_bytes()
                ).hexdigest(),
            )
            self.assertEqual(len(report["carrySweeps"]), 2)
            for sweep in report["carrySweeps"]:
                self.assertIn("faces 2227456", sweep)
            self.assertEqual(len(report["takeSweeps"]), 2)
            for sweep in report["takeSweeps"]:
                self.assertIn("faces 1619968", sweep)
            self.assertEqual(report["take"]["parts"], 52)
            self.assertLess(report["take"]["exitY"], -176)
            self.assertGreater(report["take"]["gap"], 8.88)
            self.assertGreater(kit.getinfo("C12-riser.stl").file_size, 500)
            loads = json.loads(kit.read("C12-loads.json"))
            self.assertEqual(len(loads["cases"]), 15)
            self.assertEqual(
                loads["pads"],
                [
                    p["center"]
                    for f in layouts
                    if f["i"] == 1034
                    for p in f["take"]
                    if p["shape"] == "ball"
                ],
            )
            self.assertAlmostEqual(
                max(c["peak_mN"] for c in loads["cases"] if c["mu"] == 0.3),
                4.52755,
                places=4,
            )
            for c in loads["cases"]:
                forces = c["forces_mN"]
                self.assertEqual(len(forces), 8)
                for j, axis in enumerate(zip(*forces, strict=True)):
                    target = (
                        loads["mass_kg"]
                        * 1000
                        * (c["acceleration"][j] + (9.80665 if j == 2 else 0))
                    )
                    self.assertAlmostEqual(sum(axis), target, places=5)
            self.assertGreater(report["survey"]["gap"], 2.37)
            self.assertTrue(report["carrierLoad"]["pass"])
            self.assertGreater(kit.getinfo("B11-bore-fit.stl").file_size, 500)
            step = next(q for q in layouts if q["i"] == 1028)
            centers = {p["id"]: p["center"] for p in step["parts"] + step["carrier"]}
            self.assertEqual(centers["fork-sole0"], [310, -22, 46.5])
            self.assertEqual(centers["tool2-end"], [280, -32, 130])
            self.assertEqual(centers["fork-pilot"], [30, 113, 55])
            self.assertEqual(report["spins"], 2)
            self.assertLess(report["deviation"], 1e-9)
            self.assertGreater(kit.getinfo("B10-bushing.stl").file_size, 500)
