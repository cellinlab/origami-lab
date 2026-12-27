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
