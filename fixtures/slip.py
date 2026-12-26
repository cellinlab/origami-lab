"""Passive multi-ply bend coupon, CadQuery 2.8.0. Millimetres, Z up.
For measurement planning only. Does not control a printer or actuator.
"""

from itertools import combinations
from pathlib import Path
from math import pi
import cadquery as cq
import trimesh
from hashlib import sha256

OUT = Path(".work/fixtures")
THICKNESS = 0.071
WIDTH = 18
GUIDE = 1.6
PIN_FIT = 0.15  # nominal radial clearance, calibrate after printing
RAIL_Y = 17
HOLES = [-60, -18]


def block(x, y, z, dx, dy, dz):
    return cq.Workplane("XY").box(dx, dy, dz, centered=False).translate((x, y, z))


def shaft(radius, y, length):
    return cq.Workplane("XZ", origin=(0, y, 0)).circle(radius).extrude(-length)


def drill(part, y):
    for x in HOLES:
        part = part.cut(cq.Workplane("XY", origin=(x, y, -19)).circle(1.7).extrude(30))
    return part


def rail(r, y):
    base = block(-72, y - 5, -16, 80, 10, 16 + r - GUIDE)
    lug = block(-8, y - 5, r - GUIDE, 16, 10, 8 - r + GUIDE)
    part = base.union(lug).cut(shaft(r + PIN_FIT, y - 6, 12))
    part = drill(part, y)
    # Bottom counterbores for M3 nuts. Nominal clearance; not a fit test.
    for x in HOLES:
        part = part.cut(
            cq.Workplane("XY", origin=(x, y, -17)).circle(3.65).extrude(4.3)
        )
    return part


def paper(r, n):
    # Ideal half-annulus with unequal free ends. The audit checks a
    # conservative rectangular tail envelope for all n separate strips.
    t = n * THICKNESS
    upper = block(-67, -WIDTH / 2, r, 67, WIDTH, t)
    lower = block(-67, -WIDTH / 2, -r - t, 67, WIDTH, t)
    arc = shaft(r + t, -WIDTH / 2, WIDTH).cut(shaft(r, -WIDTH / 2 - 1, WIDTH + 2))
    arc = arc.intersect(block(0, -WIDTH / 2 - 1, -10, 12, WIDTH + 2, 20))
    return arc.union(upper).union(lower)


def validate(name, part):
    if (
        not part.val().isValid()
        or part.val().Volume() <= 0
        or len(part.solids().vals()) != 1
    ):
        raise ValueError(name)


def disjoint(a, b):
    if a.val().intersect(b.val()).Volume() > 1e-6:
        raise ValueError("positive volume interference")


def build(r):
    folder = OUT / f"pin-{int(2 * r)}mm"
    folder.mkdir(parents=True, exist_ok=True)
    parts = {
        "left": rail(r, -RAIL_Y),
        "right": rail(r, RAIL_Y),
        "pin": shaft(r, -27, 54),
    }
    guide = block(-67, -22, r - GUIDE, 57, 44, GUIDE)
    parts["guide"] = drill(drill(guide, -RAIL_Y), RAIL_Y)
    for name, part in parts.items():
        validate(name, part)
    for a, b in combinations(parts.values(), 2):
        disjoint(a, b)
    for n in [1, 2, 4, 8]:
        stack = paper(r, n)
        validate("stack", stack)
        for part in parts.values():
            disjoint(stack, part)
        # For any wrap in [0,pi], a free tangent either points right,
        # or is below the axis and travels down-left. At the guide edge
        # (x = -10), the highest return path is at the full half turn.
        if (
            min(
                2 * r - GUIDE - PIN_FIT,
                RAIL_Y - 5 - WIDTH / 2,
                16 - r - n * THICKNESS - PIN_FIT,
            )
            <= 0
        ):
            raise ValueError("return path")
        print(
            f"pin {2 * r:g} mm / {n} plies: ideal free-end difference {pi * (n - 1) * THICKNESS:.4f} mm"
        )
    # Identical rails, quantity two. The smooth mandrel is purchased stock.
    for name in ("left", "guide"):
        cq.exporters.export(
            parts[name].translate((0, RAIL_Y, 16))
            if name == "left"
            else parts[name].translate((0, 0, GUIDE - r)),
            str(folder / ("rail.stl" if name == "left" else "guide.stl")),
        )
        file = folder / ("rail.stl" if name == "left" else "guide.stl")
        mesh = trimesh.load_mesh(file)
        expected = (80, 10, 24) if name == "left" else (57, 44, GUIDE)
        if (
            mesh.body_count != 1
            or not mesh.is_volume
            or not mesh.is_winding_consistent
            or abs(mesh.volume - parts[name].val().Volume()) > mesh.volume * 0.001
            or any(abs(a - b) > 0.01 for a, b in zip(mesh.extents, expected))
        ):
            raise ValueError(f"STL round trip {name}")
        print(
            file,
            mesh.extents,
            round(mesh.volume, 2),
            sha256(file.read_bytes()).hexdigest(),
        )
    assy = cq.Assembly()
    for name, part in parts.items():
        assy.add(part, name=name)
    assy.export(str(folder / "assembly.step"))
    solids = cq.importers.importStep(str(folder / "assembly.step")).solids().vals()
    if len(solids) != len(parts) or not all(s.isValid() for s in solids):
        raise ValueError("STEP round trip")


if __name__ == "__main__":
    for radius in (1.5, 2.0, 3.0):
        build(radius)
