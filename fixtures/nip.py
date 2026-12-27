"""B09-P beam, press fork crosspiece, and nominal dry-fit pins, in mm."""

import csv
import json

import cadquery as cq
import trimesh
from pickup import out, verify

files = [
    "B09-press.csv",
    "B09-press-layout.json",
    "B09-balance.json",
    "B09-deflection.csv",
    "B09-force.csv",
    "B09-cross.stl",
    "B09-rolling.csv",
    "B09-rolling-load.csv",
    "B09-wheel.step",
    "B09-yoke.step",
]


def positions():
    return json.loads((out / "B09-press-layout.json").read_text())


def cross():
    plate = cq.Workplane("XY").box(78, 12, 8).edges("|Z").fillet(0.8)
    for x in [-34.5, -17.5]:
        slot = cq.Workplane("XY").box(3.25, 8, 5.25).translate((x, 2.5, 0))
        bore = cq.Workplane("XY").center(x, 2.5).circle(1.1).extrude(5, both=True)
        plate = plate.cut(slot).cut(bore)
    return (
        plate.faces(">Z")
        .workplane(centerOption="CenterOfBoundBox")
        .pushPoints([(24, 0), (34, 0)])
        .hole(3.4)
    )


def arm(sign):
    tenon = cq.Workplane("XY").box(3, 7, 5).translate((0, -107.5, 0))
    pin = cq.Workplane("XY").center(0, -107.5).circle(1.1).extrude(5, both=True)
    body = cq.Workplane("XY").box(5, 208, 8).union(tenon).cut(pin)
    for dx in (-2.2, 2.2):
        body = body.union(
            cq.Workplane("XY").box(0.6, 1.5, 4.2).translate((dx, 100, -sign * 6.1))
        )
    axle = (
        cq.Workplane("YZ", origin=(0, 100, -sign * 7.5))
        .circle(0.4)
        .extrude(3, both=True)
    )
    return body.cut(axle)


def wheel():
    # Revolve about the actual pin axis. The spherical seam then stays
    # away from both cropped polar caps in STEP exchange.
    half = 3.79 / 2
    edge = (2.5**2 - half**2) ** 0.5
    return (
        cq.Workplane("XY")
        .moveTo(-half, 0.405)
        .lineTo(-half, edge)
        .threePointArc((0, 2.5), (half, edge))
        .lineTo(half, 0.405)
        .close()
        .revolve(360, (0, 0), (1, 0))
    )


def mounted(parts):
    for p in parts:
        name = p["id"]
        x, y, z = p["center"]
        box = cq.Workplane("XY")
        if name.startswith("nip-cross"):
            shape = cross()
            for i in [-1, 1]:
                shaft = cq.Workplane("XY").circle(1).extrude(3.95, both=True)
                yield (
                    name + "-pin" + str(i),
                    shaft.translate((8.5 * i, y + 2.5, z)),
                    "steel",
                )
        elif name.startswith("nip-bar"):
            shape = arm(1 if name.startswith("nip-bar1") else -1)
        elif name.startswith("nip-ear"):
            continue
        elif name.startswith("nip-pin"):
            shape = cq.Workplane("YZ").circle(0.4).extrude(2.5, both=True)
        elif name.startswith("nip-roller"):
            assert p["size"] == [3.79, 5, 5]
            shape = wheel()
        else:
            shape = box.box(*p["size"])
        yield name, shape.translate((x, y, z)), p["paint"]


def package(mount, palette):
    piece = cross().translate((0, 0, 4)).val()
    piece.exportStl(str(out / "B09-cross.stl"), tolerance=0.01, angularTolerance=0.08)
    sample = trimesh.load_mesh(out / "B09-cross.stl")
    assert (
        sample.is_volume
        and sample.body_count == 1
        and abs(sample.volume / piece.Volume() - 1) < 0.001
    )
    for x in [-34.5, -17.5]:
        assert not piece.isInside((x, 5, 4)) and piece.isInside((x, 5, 7))
        assert not piece.isInside((x, 2.5, 7))
    for x in [24, 34]:
        assert not piece.isInside((x, 0, 4)) and piece.isInside((x, 2, 4))
    with (out / "B09-press.csv").open() as f:
        table = list(csv.DictReader(f))
    for name, part in [("wheel", wheel()), ("yoke", arm(1))]:
        file = out / f"B09-{name}.step"
        part.val().exportStep(str(file))
        check = cq.importers.importStep(str(file)).solids().vals()
        assert len(check) == 1 and check[0].isValid()
        if name == "wheel":
            import math

            a = 3.79 / 2
            volume = 2 * math.pi * a * (2.5**2 - a**2 / 3 - 0.405**2)
            assert abs(check[0].Volume() - volume) < 1e-6
            assert abs(check[0].BoundingBox().xlen - 3.79) < 1e-5
            assert not check[0].isInside((0, 0.404, 0)) and check[0].isInside(
                (0, 0.406, 0)
            )
        else:
            assert not check[0].isInside((2.2, 100, -7.5))
            assert check[0].isInside((2.2, 100.5, -7.5))
    bundle = []
    for pos in positions():
        i = pos["i"]
        row = table[i]
        for p in pos["tool"]:
            if p["shape"] == "ball":
                assert p["center"][1] == float(row["y"])
                high = p["id"].startswith("nip-roller1")
                assert p["center"][2] == float(row["upperZ" if high else "lowerZ"])
        bodies = list(mounted(pos["tool"])) + list(mount(pos["parts"]))
        assert len(bodies) == 69
        verify({name: body for name, body, _ in bodies})
        assy = cq.Assembly(name="B09-press")
        for name, body, shade in bodies:
            assy.add(body, name=name, color=cq.Color(palette[shade]))
        dst = out / f"B09-press-{i:03d}.step"
        assy.export(str(dst))
        solids = cq.importers.importStep(str(dst)).solids().vals()
        assert len(solids) == len(bodies) and all(s.isValid() for s in solids)
        print(dst.name, len(solids))
        bundle.append(dst)
    return bundle
