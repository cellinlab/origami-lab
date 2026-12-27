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
