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
                    lo, hi, y = motion[t - 223]
                    self.assertEqual(float(row["y"]), y)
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
            self.assertLess(report["contact_witness_mm"] + 0.008, 2.5)
            self.assertLess(report["lateral_witness_mm"], 1.8)
            self.assertEqual(len(report["lower_only"]), 12)
            for key, value in report["peak_mN"].items():
                self.assertAlmostEqual(value, max(float(row[key]) for row in loads))
            for i in [0, 221, 223, 305, 386, 390]:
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

    def test_roll_fit_matches_assembly_and_wheels_remain_on_the_crown(self):
        root = Path(__file__).resolve().parents[1]
        motion = json.loads((root / "src/line/rolling.json").read_text())
        with (
            ZipFile(root / "public/line/B10-installed.zip") as kit,
            ZipFile(root / "public/line/Line-01.zip") as line,
        ):
            for name in ["B09-wheel.step", "B09-yoke.step", "B09-rolling.csv"]:
                self.assertEqual(kit.read(name), line.read(name))
            fit = list(
                csv.DictReader(kit.read("B09-rolling.csv").decode().splitlines())
            )
            cmd = list(csv.DictReader(kit.read("B09-press.csv").decode().splitlines()))[
                223:387
            ]
            self.assertEqual(len(fit), 164)
            for row, p, js in zip(fit, cmd, motion, strict=True):
                self.assertEqual(int(row["stroke"]), int(p["stroke"]))
                self.assertEqual(float(row["y_mm"]), float(p["y"]))
                for name in ["lower_rad", "upper_rad"]:
                    self.assertAlmostEqual(float(row[name]), float(p[name]), places=7)
                for field, value in zip(
                    [
                        "air_mm",
                        "lower_rad",
                        "upper_rad",
                        "lower_slip_mm",
                        "upper_slip_mm",
                    ],
                    js,
                    strict=True,
                ):
                    self.assertAlmostEqual(float(row[field]), value, places=7)
            for side in ["lower", "upper"]:
                slip = float(fit[-1][side + "_slip_mm"])
                self.assertGreater(slip, 0.9)
                self.assertLess(slip, 0.07 * float(fit[-1][side + "_locked_mm"]))

    def test_rolling_increments_use_fixed_material_gauges_and_match_both_kits(self):
        root = Path(__file__).resolve().parents[1]
        record = json.loads((root / "src/line/rollingLoad.json").read_text())
        with (
            ZipFile(root / "public/line/B10-installed.zip") as kit,
            ZipFile(root / "public/line/Line-01.zip") as line,
        ):
            key = "B09-rolling-load.csv"
            self.assertEqual(kit.read(key), line.read(key))
            rows = list(csv.DictReader(kit.read(key).decode().splitlines()))
            self.assertEqual(len(rows), 164)
            count = 0
            for i, (r, cmd) in enumerate(zip(rows, record["rows"], strict=True)):
                self.assertEqual(int(r["stroke"]), 219 + i)
                for k, value in zip(list(r)[1:7], cmd, strict=True):
                    self.assertAlmostEqual(float(r[k]), value, places=8)
                if cmd[1]:
                    count += 1
                    self.assertGreater(cmd[4], cmd[5])
                    for field in list(r)[7:11]:
                        self.assertGreater(float(r[field]), 0)
                else:
                    self.assertEqual(cmd[4], cmd[5])
            self.assertEqual(count, 152)
