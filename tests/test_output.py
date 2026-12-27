import csv
import json
import math
import unittest
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]


class TestOutput(unittest.TestCase):
    def test_receiver(self):
        with ZipFile(ROOT / "public/line/C13.zip") as z:
            self.assertIsNone(z.testzip())
            self.assertEqual(
                z.read("OUTPUT.md"), (ROOT / "specs/OUTPUT.md").read_bytes()
            )
            data = json.loads(z.read("C13-loads.json"))
            self.assertEqual(
                data, json.loads((ROOT / "src/line/outputLoads.json").read_text())
            )
            for f in [
                "tray.stl",
                "tall.stl",
                "short.stl",
                "installed.step",
                "seated.step",
                "open.step",
                "out.step",
            ]:
                self.assertGreater(z.getinfo("C13-" + f).file_size, 1000)

            def table(name):
                return list(
                    csv.DictReader(z.read("C13-" + name + ".csv").decode().splitlines())
                )

            cycle, faults, travel = map(table, ["cycle", "faults", "travel"])
            self.assertEqual(len(travel), 12)
            self.assertEqual(
                [travel[i]["paperY"] for i in [0, 5, 8, 9, 11]],
                ["-250"] * 3 + ["-510"] * 2,
            )
            self.assertEqual(len(cycle), 150)
            self.assertEqual(
                [(r["virtual_input"], r["node"]) for r in cycle],
                [(r["input"], r["stop"]) for r in faults],
            )
            gate = next(r for r in cycle if r["virtual_input"] == "O-5")
            self.assertEqual(gate["node"], "1507")
            limits = data["sensitivity"]
            self.assertLess(data["rigid_minimum_mN"], 0)
            self.assertGreater(limits[1]["minimum_mN"], 2.35)
            self.assertAlmostEqual(limits[1]["mu"], float(gate["required_mu"]))
            self.assertTrue(
                0.10 < limits[1]["mu"] < float(gate["support_mu"]) < limits[2]["mu"]
            )
            for case in data["outbound"]:
                forces = case["forces_mN"]
                for component, acceleration in zip(
                    zip(*forces), [0, case["acceleration"], 9.80665], strict=True
                ):
                    self.assertAlmostEqual(
                        sum(component), acceleration * data["mass_kg"] * 1000
                    )
                for i, j in [(0, 1), (1, 2), (2, 0)]:
                    torque = sum(
                        (p[i] - data["center"][i]) * f[j]
                        - (p[j] - data["center"][j]) * f[i]
                        for f, p in zip(forces, data["sites"], strict=True)
                    )
                    self.assertAlmostEqual(torque, 0)
                for f, n in zip(forces, data["normal"], strict=True):
                    fn = sum(x * y for x, y in zip(f, n, strict=True))
                    self.assertGreater(fn, 0)
                    self.assertLessEqual(
                        math.dist(f, [fn * x for x in n]), case["mu"] * fn + 1e-9
                    )
