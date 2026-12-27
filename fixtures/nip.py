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


def arm():
    tenon = cq.Workplane("XY").box(3, 7, 5).translate((0, -107.5, 0))
    pin = cq.Workplane("XY").center(0, -107.5).circle(1.1).extrude(5, both=True)
    return cq.Workplane("XY").box(5, 208, 8).union(tenon).cut(pin)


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
            shape = arm()
        elif name.startswith("nip-stem"):
            continue
        elif name.startswith("nip-ball"):
            s = 1 if name.startswith("nip-ball1") else -1
            shape = box.sphere(2.5).union(
                cq.Workplane("XY").circle(1.1).extrude(s * 3.5)
            )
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
    bundle = []
    for pos in positions():
        i = pos["i"]
        row = table[i]
        for p in pos["tool"]:
            if p["shape"] == "ball":
                assert p["center"][1] == float(row["y"])
                high = p["id"].startswith("nip-ball1")
                assert p["center"][2] == float(row["upperZ" if high else "lowerZ"])
        bodies = list(mounted(pos["tool"])) + list(mount(pos["parts"]))
        assert len(bodies) == 65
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
