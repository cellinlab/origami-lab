import csv
import json
from pathlib import Path
from unittest import TestCase
from zipfile import ZipFile


class PressKit(TestCase):
    def test_press_axes_and_loads_share_the_browser_geometry(self):
        root = Path(__file__).resolve().parents[1]
        motion = json.loads((root / "src/line/nip.json").read_text())
        with ZipFile(root / "public/line/B10-installed.zip") as z:
            self.assertEqual(z.read("NIP.md"), (root / "specs/NIP.md").read_bytes())
            path = list(csv.DictReader(z.read("B09-press.csv").decode().splitlines()))
            loads = list(csv.DictReader(z.read("B09-force.csv").decode().splitlines()))
            self.assertEqual(len(path), 399)
            self.assertEqual(len(loads), 164)
            for t, row in enumerate(path):
                k = min(t, 219) + min(163, max(0, t - 223))
                self.assertEqual(int(row["stroke"]), k + max(0, 4 - abs(t - 390)))
                if 223 <= t <= 386:
                    lo, hi = motion[t - 223]
                    self.assertEqual(
                        [float(row["lowerZ"]), float(row["upperZ"])], [lo, hi]
                    )
                    self.assertAlmostEqual(float(row["nominalGap"]), hi - lo - 5)
                    force = loads[t - 223]
                    self.assertEqual(int(force["k"]), k)
                    self.assertAlmostEqual(
                        float(force["loZ"]) + 120, lo, delta=0.000001
                    )
                    self.assertAlmostEqual(
                        float(force["hiZ"]) + 120, hi, delta=0.000001
                    )
            report = json.loads(z.read("B09-balance.json"))
            self.assertLess(report["contact_witness_mm"], 2.5)
            self.assertEqual(len(report["lower_only"]), 12)
            for key, value in report["peak_mN"].items():
                self.assertAlmostEqual(value, max(float(row[key]) for row in loads))
            for i in [0, 221, 223, 386, 390]:
                self.assertGreater(
                    z.getinfo(f"B09-press-{i:03d}.step").file_size, 10000
                )
            self.assertGreater(z.getinfo("B09-cross.stl").file_size, 1000)

    def test_increment_replays_in_reverse_with_measured_upper_axis(self):
        import hashlib

        root = Path(__file__).resolve().parents[1]
        with ZipFile(root / "public/line/B10-installed.zip") as z:
            record = json.loads(z.read("deflection.json"))
            self.assertEqual(
                record, json.loads((root / "src/line/deflection.json").read_text())
            )
            self.assertEqual(
                record["hash"],
                hashlib.sha256(
                    (root / "public/physics/deflection.bin").read_bytes()
                ).hexdigest(),
            )
            table = list(
                csv.DictReader(z.read("B09-deflection.csv").decode().splitlines())
            )
            axes = list(csv.DictReader(z.read("B09-press.csv").decode().splitlines()))
            self.assertEqual(len(table), 9)
            for j, row in enumerate(table):
                i = 386 + j
                level = record["levels"][min(j, 8 - j)]
                self.assertEqual(int(row["index"]), i)
                self.assertAlmostEqual(
                    float(axes[i]["lowerZ"]), float(axes[386]["lowerZ"])
                )
                self.assertAlmostEqual(
                    float(axes[386]["upperZ"]) - float(axes[i]["upperZ"]),
                    level["um"] / 1000,
                )
                self.assertEqual(float(row["upperDelta_mN"]), level["upper"])
                self.assertEqual(float(row["lowerDelta_mN"]), level["lower"])
                self.assertEqual(row["air_mm"], table[8 - j]["air_mm"])
            self.assertAlmostEqual(float(table[4]["air_mm"]), 6.127631, places=6)
            self.assertAlmostEqual(float(table[0]["air_mm"]), 6.164420, places=6)
