from pathlib import Path
import unittest
import zipfile


class EngineeringDownload(unittest.TestCase):
    def test_download_matches_current_dimensions_and_parts(self):
        root = Path(__file__).resolve().parents[1]
        with zipfile.ZipFile(root / "public/line/Line-01.zip") as bundle:
            self.assertIsNone(bundle.testzip())
            for rel in ["fixtures/parts.csv", "src/line/dimensions.json", "specs/LINE.md"]:
                self.assertEqual(bundle.read(Path(rel).name), (root / rel).read_bytes())
            for name in [
                "Line-01.step", "B09.step", "B09-bench.step", "B09-fit.stl", "B09-shoe.stl",
                "B09-cover.stl", "B09-base.stl", "B09-gasket.dxf"
            ]:
                self.assertGreater(bundle.getinfo(name).file_size, 0)

    def test_b09_exchange_pack_has_the_complete_travel_table(self):
        import csv
        import json
        root = Path(__file__).resolve().parents[1]
        with zipfile.ZipFile(root / "public/line/B09-02.zip") as bundle:
            self.assertIsNone(bundle.testzip())
            self.assertEqual(bundle.read("HANDOFF.md"), (root / "specs/HANDOFF.md").read_bytes())
            for filename in ["B09-02.step", "B09-pedestal.stl", "B09-clamp.stl"]:
                self.assertGreater(bundle.getinfo(filename).file_size, 0)
            plan = json.loads(bundle.read("motion.json"))
            rows = list(csv.DictReader(bundle.read("travel.csv").decode().splitlines()))
            self.assertEqual(len(rows), 245)
            self.assertEqual(len(rows), len(plan["nodes"]))
            for row, pose in zip(rows, plan["nodes"]):
                self.assertEqual(float(row["ball Z"]), pose["ballZ"])
                self.assertEqual(float(row["ball Y"]), pose["ballY"])

    def test_neck_stand_matches_the_72_micron_motion(self):
        import csv
        import json

        root = Path(__file__).resolve().parents[1]
        with zipfile.ZipFile(root / "public/line/C17.zip") as bundle:
            self.assertIsNone(bundle.testzip())
            self.assertEqual(bundle.read("C17.md"), (root / "specs/C17.md").read_bytes())
            for part in ["C17.step", "C17-open.step", "C17-sled.stl", "C17-end-lo.stl", "C17-chuck.stl"]:
                self.assertGreater(bundle.getinfo(part).file_size, 0)
            motion = json.loads(bundle.read("motion.json"))
            poses = motion["nodes"]
            rows = list(csv.DictReader(bundle.read("travel.csv").decode().splitlines()))
            self.assertEqual(len(rows), 212)
            self.assertEqual(len(poses), len(rows))
            self.assertEqual(motion["headroom"], 24)
            for i, (row, pose) in enumerate(zip(rows, poses)):
                self.assertEqual(int(row["node"]), i)
                self.assertEqual(int(row["sheet"]), pose["k"])
                for axis in "XYZ":
                    self.assertEqual(float(row["ball " + axis]), pose["ball"][axis.lower()])

    def test_turnover_assembly_preserves_the_full_lift_and_resolved_gravity_loads(self):
        import csv
        import json
        import math

        root = Path(__file__).resolve().parents[1]
        with zipfile.ZipFile(root / "public/line/B10.zip") as bundle:
            self.assertIsNone(bundle.testzip())
            self.assertEqual(bundle.read("TURNOVER.md"), (root / "specs/TURNOVER.md").read_bytes())
            for name in ["B10-grip.step", "B10-land.step", "B10-guide.stl", "B10-base.stl", "B10-seat.stl"]:
                self.assertGreater(bundle.getinfo(name).file_size, 0)
            plan = json.loads(bundle.read("motion.json"))
            rows = list(csv.DictReader(bundle.read("travel.csv").decode().splitlines()))
            self.assertEqual(len(rows), 381)
            self.assertEqual(len(plan["nodes"]), len(rows))
            for pose, row in zip(plan["nodes"], rows):
                self.assertEqual(pose["height"], float(row["axis Z"]))
                self.assertEqual(pose["drive"]["k"], int(row["paper"]))
                self.assertEqual(pose["angle"], float(row["turn radians"]))
            grip = json.loads((root / "src/line/grip.json").read_text())
            self.assertEqual(plan["centroid"], grip["centroid"])
            forces = list(csv.DictReader(bundle.read("loads.csv").decode().splitlines()))
            self.assertEqual(len(forces), 183)
            for j, row in enumerate(forces):
                series = grip["series"][j // 61]
                self.assertEqual(float(row["mu"]), series["mu"])
                self.assertEqual(float(row["upper per weight"]), series["curve"][j % 61])
                angle = math.radians(float(row["angle deg"]))
                for axis, total in zip("XYZ", [-math.sin(angle), 0, math.cos(angle)]):
                    load = sum(float(row[f"{i} {axis} / weight"]) for i in range(8))
                    self.assertAlmostEqual(load, total, places=7)
