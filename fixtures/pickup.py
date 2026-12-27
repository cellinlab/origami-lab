"""Printable M6 vacuum pickup carriage for the B station. All lengths are mm.
Only the shoe is a printed part. Other solids are installation envelopes."""

import json
from itertools import combinations
from pathlib import Path

import cadquery as cq
import trimesh

root = Path(__file__).resolve().parents[1]
d = json.loads((root / "src/line/dimensions.json").read_text())
out = root / ".work/line"
out.mkdir(exist_ok=True, parents=True)
x, y, h = d["plate"]
z = d["plateZ"]
top = d["capZ"]
a = d["boltPitch"] / 2
r = d["boltHole"] / 2
off = d["offset"]


def solid(w, v, t, b):
    return cq.Workplane("XY", origin=(0, 0, b)).box(
        w, v, t, centered=(True, True, False)
    )


def tube(X, Y, b, t, R, inner):
    return cq.Workplane("XY", origin=(X, Y, b)).circle(R).circle(inner).extrude(t)


def plate(b, slot=False):
    body = solid(x, y, h, b).edges("|Z").fillet(3)
    body = body.faces(">Z").workplane().pushPoints([(-a, 0), (a, 0)]).hole(2 * r)
    if slot:
        w = d["slot"]
        body = body.faces(">Z").workplane().slot2D(w + 2 * off, w, 90).cutThruAll()
    return body.edges(">Z or <Z").chamfer(0.35)


shoe = plate(z, True)
bridge = plate(top)


def elbow(dy):
    # The Z drive occupies the centre above the cap. Exit toward +Y.
    boss = cq.Workplane("XY", origin=(0, dy, 45)).circle(4.5).extrude(6)
    side = cq.Workplane("XZ", origin=(0, dy, 48))
    inlet = cq.Workplane("XY", origin=(0, dy, 44)).circle(1.5).extrude(5.5)
    return (
        boss.union(side.circle(2.4).extrude(-16))
        .cut(inlet)
        .cut(side.circle(1.5).extrude(-18))
    )


def components(dy):
    parts = {
        "shoe": shoe,
        "cap": bridge,
        "cup": tube(0, dy, 0, 8, d["cup"] / 2, 1.5),
        "stem": tube(0, dy, 8, 37, 3, 1.5),
        "fitting": elbow(dy),
    }
    for sign in (-1, 1):
        X = a * sign
        name = "L" if sign < 0 else "R"
        parts["spacer" + name] = tube(X, 0, z + h, top - z - h, 4, r)
        parts["screw" + name] = (
            cq.Workplane("XY", origin=(X, 0, z - 3))
            .circle(2.75)
            .extrude(3)
            .faces(">Z")
            .workplane()
            .circle(1.5)
            .extrude(40)
        )
        parts["lock" + name] = tube(X, 0, top + h, 3, 3, r)
        parts["washer" + name] = tube(0, dy, z - 1 if sign < 0 else z + h, 1, 6, 3.2)
        base = z - 6 if sign < 0 else z + h + 1
        parts["nut" + name] = (
            cq.Workplane("XY", origin=(0, dy, base))
            .polygon(6, 10 / (3**0.5 / 2))
            .circle(3)
            .extrude(5)
        )
    return parts


def verify(parts):
    for name, p in parts.items():
        assert (
            len(p.solids().vals()) == 1 and p.val().isValid() and p.val().Volume() > 0
        ), name
    for (n, u), (m, v) in combinations(parts.items(), 2):
        if (
            u.val().BoundingBox().zmax <= v.val().BoundingBox().zmin
            or v.val().BoundingBox().zmax <= u.val().BoundingBox().zmin
        ):
            continue
        if u.val().intersect(v.val()).Volume() > 1e-7:
            raise ValueError((n, m))


def assemble():
    assembly = cq.Assembly(name="B09")
    for name, p in components(0).items():
        shade = (
            "orange"
            if name == "shoe"
            else "black"
            if name in ("cup", "fitting")
            else "gray"
        )
        assembly.add(p, name=name, color=cq.Color(shade))
    dst = out / "B09.step"
    assembly.export(str(dst))
    back = cq.importers.importStep(str(dst))
    assert len(back.solids().vals()) == len(components(0))
    assert all(s.isValid() for s in back.solids().vals())
    stl = out / "B09-shoe.stl"
    shoe.translate((0, 0, -z)).val().exportStl(
        str(stl), tolerance=0.015, angularTolerance=0.08
    )
    t = trimesh.load_mesh(stl)
    assert (
        t.is_volume and t.body_count == 1 and max(abs(t.extents - d["plate"])) < 0.001
    )
    assert abs(t.volume / shoe.val().Volume() - 1) < 0.001
    # A mounting coupon with the same holes and slot, printed flat.
    coupon = plate(0, True).intersect(solid(x, y, 2, 0))
    fp = out / "B09-fit.stl"
    coupon.val().exportStl(str(fp), tolerance=0.015, angularTolerance=0.08)
    assert trimesh.load_mesh(fp).is_volume
    print(
        "B09 parts",
        len(components(0)),
        "shoe volume mm3",
        shoe.val().Volume(),
        "sizes",
        t.extents,
    )


if __name__ == "__main__":
    for dy in (-off, 0, off):
        verify(components(dy))
    assemble()
