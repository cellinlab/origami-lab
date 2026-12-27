"""Screen the H fingers as a stepped steel cantilever. N, mm, MPa.

Use the effective second moments as design assumptions. The screw,
bonding, attachment compliance and real guide stiffness require calibration.
"""

import csv
import json
from pathlib import Path

root = Path(".work/line")
E = 200000
rho = 7.85e-6
g = 9.80665
guide = 138.0
rear, front = 117.0, 140.0
seat = 0.6
ig, ib = 245.0, 40.0


def compliance_at(distance):
    length = guide + distance
    return ((length**3 - distance**3) / ig + distance**3 / ib) / (3 * E)


def beam(distance, load, shear):
    length = guide + distance

    # Work of one vertical unit load. Distributed weight on [a,b]:
    # M(x)=w*((b-x)_+^2-(a-x)_+^2)/2. Integrate M(x)*(L-x)/EI.
    def weight(x):
        def moment(u):
            return (length - x) * u**3 / 6 + u**4 / 8

        return (moment(x) - moment(max(0, x - guide))) / (E * ig) + moment(
            max(0, x - guide)
        ) / (E * ib)

    def line(a, b, area):
        return (weight(b) - weight(a)) * area * rho * g

    tip = 0.001 * g
    compliance = compliance_at(distance)
    # Including the last 3 mm of bar as a tip load at its centroid is
    # approximated by a point mass at the tip.
    slide = line(length - 133, length, 20) + compliance * 3 * 20 * rho * g
    sleeve = line(0, guide, 8 * 8 - 4.14 * 5.14)
    screw = line(0, 119, 3.142)
    gravity = slide + sleeve + screw + compliance * tip
    # Downward bias from two adjusters on the blade. A negative lower
    # reaction would lift one end off the datum. Include a possible 9 mm
    # lever on the shear force. Other joint and inertial loads excluded.
    total = 136 * 20 * rho * g
    at = 144 + distance
    low = []
    for s in (-1, 1):
        for m in (-1, 1):
            p = tip + s * load
            a = (total * (at - 65 - rear) + p * (at - rear) + m * shear * 9) / (
                front - rear
            )
            low.extend((seat + a, seat + total + p - a))
    assert min(low) > 0
    return [
        distance,
        gravity * 1e3,
        compliance * load * 1.0e3,
        min(low),
        0.07 + 0.14 * distance / (136 - 3 - distance),
    ]


def report():
    data = json.loads(Path("src/line/braceLoad.json").read_text())["rows"]
    load = max(max(row[4:6]) for row in data) / 1000
    shear = max(row[6] for row in data) / 1000
    poses = list(csv.DictReader((root / "B09-brace.csv").open()))
    # Limit positions suffice for bearing reactions, which are affine in
    # extension. The full variable gravity profile needs tip calibration.
    a, b = (66 + float(row["slide"]) for row in (poses[0], poses[35]))
    rows = [beam(a + i * (b - a) / 100, load, shear) for i in range(101)]
    print("retracted", rows[0], "extended", rows[-1])
    with (root / "B09-brace-beam.csv").open("w", newline="") as stream:
        w = csv.writer(stream)
        w.writerow(
            [
                "overhang_mm",
                "sag_um",
                "load_um",
                "minimum_seating_N",
                "unbiased_play_mm",
            ]
        )
        w.writerows(rows)


if __name__ == "__main__":
    report()
