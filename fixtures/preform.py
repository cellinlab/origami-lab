"""B07 side pickup block and seven installation layouts, in machine mm."""

import json
from zipfile import ZipFile, ZIP_DEFLATED

import cadquery as cq
import trimesh
from pickup import root, out, verify

files = [
    "B07-block.stl",
    "B07-layout.json",
    "B07-cycle.json",
    "B07-travel.csv",
    "B07-report.json",
    "B07-solid.json",
    "B09-installed.json",
    "B09-12-clamp.stl",
]


def block():
    # Tube enters from below. Step down to the side port above its stop.
    body = cq.Workplane("XY").box(10, 8, 8)
    body = body.cut(cq.Workplane("XY", origin=(0, 0, -5)).circle(1.6).extrude(5))
    body = body.cut(cq.Workplane("XY", origin=(0, 0, -1)).circle(0.75).extrude(3))
    body = body.cut(cq.Workplane("XZ", origin=(0, 0, 1.5)).circle(0.75).extrude(5))
    for x in (-3.4, 3.4):
        body = body.cut(cq.Workplane("XY", origin=(x, 0, 0.5)).circle(0.8).extrude(4))
    part = body.val()
    for p in [(0, 0, -3), (0, 0, 1.5), (0, -3, 1.5), (3.4, 0, 3), (-3.4, 0, 3)]:
        assert not part.isInside(p)
    for p in [(0, 0, 3), (0, 3, 1.5), (1.2, 0, 0.5), (3.4, 0, 0)]:
        assert part.isInside(p)
    return body


def layouts():
    return json.loads((out / "B07-layout.json").read_text())


def mounted(parts):
    for p in parts:
        w, l, h = p["size"]
        if p["id"].endswith("-block"):
            body = block()
        elif p["id"].endswith("-tube"):
            body = (
                cq.Workplane("XY").circle(w / 2).circle(0.75).extrude(h / 2, both=True)
            )
        else:
            body = cq.Workplane("XY").box(w, l, h)
        yield p["id"], body.translate(tuple(p["center"])), p["paint"]


def package(stages):
    reports = [
        json.loads((out / f"B07-{name}.json").read_text())
        for name in ["report", "solid"]
    ]
    assert reports[0]["hash"] == reports[1]["hash"]
    stl = out / "B07-block.stl"
    part = block().translate((0, 0, 4)).val()
    part.exportStl(str(stl), tolerance=0.01, angularTolerance=0.08)
    mesh = trimesh.load_mesh(stl)
    assert mesh.is_volume and abs(mesh.volume - part.Volume()) < 0.25
    bundle = [out / f for f in files] + [
        root / "fixtures/parts.csv",
        root / "specs/PREFORM.md",
        root / "LICENSE",
    ]
    bundle.extend(stages)
    for q in layouts():
        parts = list(mounted(q["parts"]))
        verify({name: p for name, p, _ in parts})
        assembly = cq.Assembly(name="B07")
        for name, p, color in parts:
            shade = {
                "steel": "lightgray",
                "slate": "darkslategray",
                "charcoal": "gray",
            }.get(color, color)
            assembly.add(p, name=name, color=cq.Color(shade))
        pose = out / ("B07-%03d.step" % q["i"])
        assembly.export(str(pose))
        solids = cq.importers.importStep(str(pose)).solids().vals()
        assert len(solids) == 20 and all(p.isValid() for p in solids)
        bundle.append(pose)
    dest = root / "public/line/B07.zip"
    with ZipFile(dest, "w", ZIP_DEFLATED) as archive:
        for f in bundle:
            archive.write(f, f.name)
    with ZipFile(dest) as archive:
        assert archive.testzip() is None
    print(dest)


if __name__ == "__main__":
    import rod

    package(rod.package())
