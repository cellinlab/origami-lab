import csv
import hashlib
import json
import unittest
from pathlib import Path
from zipfile import ZipFile


class DrawModule(unittest.TestCase):
    def test_draw_package_tracks_same_guide_and_sheet(self):
        root = Path(__file__).resolve().parents[1]
        motion = json.loads((root / "src/line/draw.json").read_text())
        asset = (root / "public/physics/draw.bin").read_bytes()
        self.assertEqual(hashlib.sha256(asset).hexdigest(), motion["hash"])
        with ZipFile(root / "public/line/B09-draw.zip") as z:
            self.assertIsNone(z.testzip())
            self.assertEqual(z.read("DRAW.md"), (root / "specs/DRAW.md").read_bytes())
            path = list(csv.DictReader(z.read("B09-draw.csv").decode().splitlines()))
            self.assertEqual(len(path), motion["spans"] + 5)
            for i, pose in [(0, "installed"), (4, "contact"), (32, "held")]:
                tools = json.loads(z.read(f"B09-draw-{i}.json"))["tool"]
                self.assertEqual(len(tools), 13)
                centers = {p["id"]: p["center"] for p in tools}
                x, y, h = (float(path[i][key]) for key in ("x", "y", "z"))
                for s in (-1, 1):
                    self.assertEqual(centers[f"draw-tip{s}"], [s * x, y, h])
                    self.assertEqual(centers[f"draw-guide{s}"], [s * x, y, 237])
                    self.assertEqual(centers[f"draw-stem{s}"], [s * x, y, h + 58])
                self.assertGreater(z.getinfo(f"B09-draw-{pose}.step").file_size, 10000)
            for name in ["guide", "bracket"]:
                self.assertGreater(z.getinfo(f"B09-draw-{name}.stl").file_size, 1000)
            self.assertAlmostEqual(float(path[-1]["air_mm"]), 5.50138312)
            self.assertAlmostEqual(float(path[-1]["edge_mm"]), 10.08021754)

    def test_alternating_package_matches_each_carriage(self):
        root = Path(__file__).resolve().parents[1]
        motion = json.loads((root / "src/line/alternate.json").read_text())
        asset = (root / "public/physics/alternate.bin").read_bytes()
        self.assertEqual(hashlib.sha256(asset).hexdigest(), motion["hash"])
        with ZipFile(root / "public/line/B09-alternate.zip") as z:
            self.assertIsNone(z.testzip())
            self.assertEqual(
                z.read("ALTERNATE.md"), (root / "specs/ALTERNATE.md").read_bytes()
            )
            data = z.read("B09-alternate.csv").decode().splitlines()
            path = [
                {k: float(v) for k, v in row.items()} for row in csv.DictReader(data)
            ]
            self.assertEqual(len(path), 33 + 2 * motion["spans"])
            self.assertEqual({p["y"] for p in path[32:]}, {path[32]["y"]})
            for i, pose in [(32, "start"), (64, "right"), (96, "both")]:
                parts = json.loads(z.read(f"B09-alternate-{i}.json"))["tool"]
                centers = {p["id"]: p["center"] for p in parts}
                self.assertEqual(len(centers), 13)
                for sign, side in [(1, "right"), (-1, "left")]:
                    x, y, h = (path[i][key] for key in (side + "_x", "y", side + "_z"))
                    self.assertEqual(centers[f"draw-tip{sign}"], [x, y, h])
                    self.assertEqual(centers[f"draw-guide{sign}"], [x, y, 237])
                    self.assertEqual(centers[f"draw-stem{sign}"], [x, y, h + 58])
                    moved = i == 96 or (i == 64 and sign == 1)
                    self.assertAlmostEqual(
                        path[i][side + "_yaw_rad"], -sign * 0.52139113 if moved else 0
                    )
                    self.assertAlmostEqual(
                        path[i][side + "_edge"], 8.85966618 if moved else 10.08021754
                    )
                    self.assertAlmostEqual(
                        path[i][side + "_air"], 3.80318509 if moved else 5.50138312
                    )
                self.assertGreater(
                    z.getinfo(f"B09-alternate-{pose}.step").file_size, 10000
                )
            with ZipFile(root / "public/line/B09-draw.zip") as shared:
                for name in ("guide", "bracket"):
                    self.assertEqual(
                        z.read(f"B09-alternate-{name}.stl"),
                        shared.read(f"B09-draw-{name}.stl"),
                    )
