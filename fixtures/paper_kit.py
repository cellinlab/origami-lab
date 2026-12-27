"""Package the three passive fixtures with a blank calibration record."""

from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

import slip

root = Path(__file__).resolve().parents[1]


def publish():
    slip.THICKNESS = 0.072
    with ZipFile(root / "public/line/paper-kit.zip", "w", ZIP_DEFLATED) as kit:
        for diameter in (3, 4, 6):
            slip.build(diameter / 2)
            name = f"pin-{diameter}mm"
            for part in ("assembly.step", "rail.stl", "guide.stl"):
                kit.write(slip.OUT / name / part, f"{name}/{part}")
        for file in ("paper-record.csv", "PAPER.md"):
            kit.write(root / "specs" / file, file)


if __name__ == "__main__":
    publish()
