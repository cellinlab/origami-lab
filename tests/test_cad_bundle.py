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
