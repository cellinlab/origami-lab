"""A04 rigid envelopes. The pressure circuits and soft boots are external."""

import json
import math
from zipfile import ZipFile, ZIP_DEFLATED

import cadquery as cq
import trimesh
from pickup import root, out, verify


def bridge():
    # Two Ø4 pickup tubes, 20 pitch. The positive X end takes a
    # separate Ø4 pilot, not the entire drive journal.
    body = cq.Workplane("XY").box(38, 8, 8)
    for x in (-13, 7):
        body = body.cut(cq.Workplane("XY", origin=(x, 0, -5)).circle(2.1).extrude(10))
    return body.cut(cq.Workplane("YZ", origin=(12, 0, 0)).circle(2.1).extrude(8))


def receiver():
    # Side entry to the top face, two blind pilot holes on the bearing side.
    body = cq.Workplane("XY").circle(6).extrude(9.75, both=True)
    body = body.cut(cq.Workplane("XY").circle(1.5).extrude(10))
    body = body.cut(cq.Workplane("XZ").circle(1.5).extrude(-7))
    for x in (-3.5, 3.5):
        body = body.cut(cq.Workplane("XY", origin=(x, 0, -9)).circle(0.8).extrude(5.75))
    check = body.val()
    assert not check.isInside((0, 0, 7)) and not check.isInside((0, 4, 0))
    assert check.isInside((0, 0, -2)) and check.isInside((0, -3, 0))
    return body


def mounted(parts):
    for p in parts:
        w, l, h = p["size"]
        if p["id"].endswith("bridge"):
            solid = bridge()
        elif p["id"].endswith("tongue-post"):
            assert h == 19.5
            solid = receiver()
        elif p["id"].endswith("tongue-slide"):
            solid = cq.Workplane("XY").box(w, l, h)
            for x in [-3.5, 3.5]:
                solid = solid.cut(
                    cq.Workplane("XY", origin=(x, -96, 0))
                    .circle(1.1)
                    .extrude(4, both=True)
                )
                solid = solid.cut(
                    cq.Workplane("XY", origin=(x, -96, -h / 2)).circle(2).extrude(2.3)
                )
        elif p["shape"] == "round":
            solid = cq.Workplane("XY").circle(w / 2).circle(1).extrude(h / 2, both=True)
        elif p["shape"] == "bolt":
            solid = cq.Workplane("YZ").circle(h / 2).extrude(w / 2, both=True)
        else:
            solid = cq.Workplane("XY").box(w, l, h)
        shape = solid.rotate((0, 0, 0), (1, 0, 0), math.degrees(p["roll"])).translate(
            tuple(p["center"])
        )
        yield p["id"], shape, p["paint"]


def layouts():
    return json.loads((out / "A04-layout.json").read_text())


def package():
    stl = out / "A04-bridge.stl"
    bridge().translate((0, 0, 4)).val().exportStl(
        str(stl), tolerance=0.01, angularTolerance=0.08
    )
    obj = trimesh.load_mesh(stl)
    assert obj.is_volume and abs(obj.volume - bridge().val().Volume()) < 1
    seat = out / "A04-seat.stl"
    receiver().translate((0, 0, 9.75)).val().exportStl(
        str(seat), tolerance=0.01, angularTolerance=0.08
    )
    mesh = trimesh.load_mesh(seat)
    assert mesh.is_volume and abs(mesh.volume - receiver().val().Volume()) < 1
    files = [
        seat,
        stl,
        out / "A04-layout.json",
        out / "A04-travel.csv",
        out / "A04-report.json",
        out / "A04-skin.json",
        root / "fixtures/parts.csv",
        root / "specs/COLLAPSE.md",
        root / "LICENSE",
    ]
    for q in layouts():
        pose = out / ("A04-%02d.step" % q["t"])
        parts = list(mounted(q["parts"]))
        verify({name: p for name, p, _ in parts})
        assembly = cq.Assembly(name="A04")
        for name, shape, color in parts:
            assembly.add(
                shape,
                name=name,
                color=cq.Color(
                    {"steel": "lightgray", "charcoal": "gray"}.get(color, color)
                ),
            )
        assembly.export(str(pose))
        check = cq.importers.importStep(str(pose)).solids().vals()
        assert len(check) == 26 and all(p.isValid() for p in check)
        files.append(pose)
    dest = root / "public/line/A04.zip"
    with ZipFile(dest, "w", ZIP_DEFLATED) as archive:
        for f in files:
            archive.write(f, f.name)
    with ZipFile(dest) as archive:
        assert archive.testzip() is None
    print(dest)


if __name__ == "__main__":
    package()
