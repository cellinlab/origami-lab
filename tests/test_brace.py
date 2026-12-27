import csv
import json
import unittest
from pathlib import Path
from zipfile import ZipFile


class CentreGrip(unittest.TestCase):
    def test_assembly_coordinates_and_load_report(self):
        root = Path(__file__).resolve().parents[1]
        data = json.loads((root / "src/line/braceLoad.json").read_text())
        self.assertTrue(0.46 < data["effective"] < data["spring"])
        with ZipFile(root / "public/line/B09-brace.zip") as z:
            self.assertIsNone(z.testzip())
            self.assertEqual(z.read("BRACE.md"), (root / "specs/BRACE.md").read_bytes())

            def rows(kind):
                return list(
                    csv.DictReader(
                        z.read("B09-brace" + kind + ".csv").decode().splitlines()
                    )
                )

            trace = rows("")
            self.assertEqual(len(trace), 111)
            for i, label in [
                (0, "installed"),
                (35, "extended"),
                (38, "held"),
                (110, "clear"),
            ]:
                row = trace[i]
                parts = json.loads(z.read(f"B09-brace-{i}.json"))["parts"]
                self.assertEqual(len(parts), 8)
                for sign, name in enumerate(("lower_z", "upper_z")):
                    x, y, z_mm = parts[4 * sign + 3]["center"]
                    self.assertEqual(x, 0)
                    self.assertAlmostEqual(y, float(row["tip_y"]), delta=1e-10)
                    self.assertAlmostEqual(z_mm, float(row[name]), delta=1e-10)
                self.assertGreater(
                    z.getinfo(f"B09-brace-{label}.step").file_size, 100000
                )
            for name in ["cross", "guide", "slider"]:
                self.assertGreater(z.getinfo(f"B09-brace-{name}.stl").file_size, 1000)
            values = [r for r in trace if r["mu"] and int(r["index"]) != 72]
            self.assertEqual(len(values), 64)
            for i, row in enumerate(values):
                self.assertEqual(
                    data["rows"][i], [float(x) for x in list(row.values())[-10:]]
                )
                self.assertAlmostEqual(
                    float(row["shear_mN"]),
                    2
                    * float(row["mu"])
                    * min(float(row["bottom_mN"]), float(row["top_mN"])),
                    places=6,
                )
            report = rows("-beam")
            self.assertEqual(len(report), 101)
            self.assertEqual(float(report[-1]["overhang_mm"]), data["overhang"])
            self.assertGreater(float(report[-1]["sag_um"]), data["preload"] * 1000)
            self.assertGreater(min(float(r["minimum_seating_N"]) for r in report), 0)
            gates = rows("-io")
            self.assertEqual(len(gates), 123)
            self.assertEqual(gates[-1]["result"], "reject")
            self.assertEqual(gates[-1]["node"], "1663")
