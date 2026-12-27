import csv
import json
import unittest
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET


class ScoreDownload(unittest.TestCase):
    def test_strokes_match_package_and_stops(self):
        root = Path(__file__).resolve().parents[1]
        with zipfile.ZipFile(root / "public/line/Line-01.zip") as bundle:
            self.assertEqual(
                bundle.read("SCORE.md"), (root / "specs/SCORE.md").read_bytes()
            )
            report = json.loads(bundle.read("A02-report.json"))
            points = json.loads(bundle.read("cycle.json"))
            rows = list(
                csv.DictReader(bundle.read("A02-paths.csv").decode().splitlines())
            )
            self.assertEqual(len(rows), 56)
            self.assertAlmostEqual(
                sum(float(r["length"]) for r in rows), report["totalLength"]
            )
            svg = ET.fromstring(bundle.read("A02-map.svg"))
            self.assertEqual(svg.get("width"), "230mm")
            guides = svg.findall(".//{*}path[@id]")
            self.assertEqual(len(guides), len(rows))
            self.assertGreater(bundle.getinfo("A02.step").file_size, 1000)
            self.assertGreater(bundle.getinfo("A02-shoe.stl").file_size, 1000)
            stops = [
                k
                for k, q in enumerate(points)
                if q.get("score", {}).get("phase") == "draw"
            ]
            self.assertEqual(len(stops), len(rows))
            for k, row, guide in zip(stops, rows, guides):
                self.assertEqual(guide.get("id"), "guide-" + row["stroke"])
                self.assertEqual(points[k]["score"]["index"] + 1, int(row["stroke"]))
                for prefix, q in [("start", points[k - 1]), ("end", points[k])]:
                    for axis in "xy":
                        self.assertAlmostEqual(
                            float(row[prefix + axis.upper()]), q[axis]
                        )
                    self.assertAlmostEqual(q["z"], 0.032)
