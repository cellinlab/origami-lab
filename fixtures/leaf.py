"""A03 split vacuum leaf, layout snapshots and trial parts, world mm."""

import math
import json
from zipfile import ZipFile, ZIP_DEFLATED

import cadquery as cq
import trimesh
from pickup import out, root, verify


def tube(r, start, length):
    return cq.Workplane("YZ", origin=(start, 0, 0)).circle(r).extrude(length)


def blade(ports):
    def block(x, y, w, l, h=8):
        return cq.Workplane("XY", origin=(x, y, 0)).box(w, l, h)

    # Split at z=0 for access to all passages before joining. Keep the
    # shaft inside the nominal shaft allowance in the player.
    plate = block(0, 0, 58, 12)
    for sign in [-1, 1]:
        plate = plate.union(block(sign * 53.5, 0, 49, 68))
    plate = plate.edges("|Z and (>Y or <Y)").fillet(2)
    bore = tube(3.1, 54, 25)
    feed = block(10, 0, 92, 2, 2)
    for u in [-35, 35]:
        feed = feed.union(block(u, 0, 2, 46, 2))
    core = plate.cut(bore).cut(feed)
    for x, y in ports:
        core = core.cut(cq.Workplane("XY", origin=(x, y, 0)).circle(1).extrude(5))
    for x in (-60, 60):
        for y in (-24, 24):
            core = core.cut(
                cq.Workplane("XY", origin=(x, y, -5)).circle(1.05).extrude(10)
            )
    spindle = tube(3, 54, 77).cut(tube(1.5, 53, 79))
    solids = {
        "base": core.intersect(block(0, 0, 160, 70, 4).translate((0, 0, -2))),
        "cover": core.intersect(block(0, 0, 160, 70, 4).translate((0, 0, 2))),
        "spindle": spindle,
    }
    for k, (x, y) in enumerate(ports):
        solids["gasket" + str(k)] = (
            cq.Workplane("XY", origin=(x, y, 4)).circle(4).circle(3).extrude(2)
        )
    verify(solids)
    assert (
        abs(
            solids["base"].val().Volume()
            + solids["cover"].val().Volume()
            - core.val().Volume()
        )
        < 1e-5
    )
    # Subtract the assembled solids from the intended cavity only. Confirm
    # all seven outlets connect to the bore without relying on the slip fit.
    air = feed.union(tube(1.5, 54, 77))
    for x, y in ports:
        air = air.union(cq.Workplane("XY", origin=(x, y, 0)).circle(1).extrude(6))
    assert len(air.solids().vals()) == 1
    for body in solids.values():
        assert air.val().intersect(body.val()).Volume() < 1e-6
    return solids


def mounted(parts, leaf):
    for item in parts:
        name = item["id"]
        x, y, z = item["center"]
        w, l, h = item["size"]
        if item["group"].startswith("leaf"):
            if not name.endswith("bridge"):
                continue
            side = -1 if item["group"].endswith("-1") else 1
            for sub, solid in leaf.items():
                shape = solid
                if side < 0:
                    shape = shape.rotate((0, 0, 0), (0, 0, 1), 180)
                shape = shape.rotate((0, 0, 0), (1, 0, 0), math.degrees(item["roll"]))
                color = (
                    "black"
                    if "gasket" in sub
                    else "lightgray"
                    if sub == "spindle"
                    else ("teal" if side < 0 else "orange")
                )
                yield item["group"] + "-" + sub, shape.translate((x, y, z)), color
        else:
            plane = cq.Workplane("XY")
            if item["shape"] == "round":
                if name.endswith("lip"):
                    plane = plane.circle(w / 2).circle(w / 2 - 3)
                else:
                    plane = plane.circle(w / 2)
                shape = plane.extrude(h / 2, both=True)
            else:
                shape = plane.box(w, l, h)
            colors = {
                "slate": "darkslategray",
                "dark": "black",
                "charcoal": "gray",
                "steel": "lightgray",
                "teal": "teal",
                "orange": "orange",
                "ivory": "ivory",
            }
            yield name, shape.translate((x, y, z)), colors[item["paint"]]


def read_inputs():
    poses = json.loads((out / "A03-layout.json").read_text())
    plan = json.loads((out / "A03-cycle.json").read_text())
    return poses, blade(plan["grips"])


def export_leaf():
    poses, leaf = read_inputs()
    names = []
    for name in ["base", "cover"]:
        # The flat, outer side faces the build plate in both trial STLs.
        part = leaf[name]
        if name == "cover":
            part = part.rotate((0, 0, 0), (1, 0, 0), 180)
        name = "A03-" + name + ".stl"
        part.translate((0, 0, 4)).val().exportStl(
            str(out / name), tolerance=0.012, angularTolerance=0.08
        )
        mesh = trimesh.load_mesh(out / name)
        assert (
            mesh.is_volume
            and mesh.body_count == 1
            and max(abs(mesh.extents - [156, 68, 4])) < 0.001
        )
        assert abs(mesh.volume / part.val().Volume() - 1) < 0.001
        names.append(name)
        print(name, round(mesh.volume, 2))
    cq.exporters.exportDXF(
        cq.Workplane("XY").circle(4).circle(3), str(out / "A03-ring.dxf")
    )
    names.append("A03-ring.dxf")
    for pose in poses:
        idx = pose["index"]
        assembly = cq.Assembly(name="A03")
        solids = {}
        for name, body, color in mounted(pose["parts"], leaf):
            solids[name] = body
            assembly.add(body, name=name, color=cq.Color(color))
        verify(solids)
        name = "A03-" + str(idx).zfill(2) + ".step"
        assembly.export(str(out / name))
        back = cq.importers.importStep(str(out / name)).solids().vals()
        assert len(back) == len(solids) and all(s.isValid() for s in back)
        print(name, len(back))
        names.append(name)
    return names


def package(names):
    files = [
        out / n
        for n in names
        + [
            "A03-cycle.json",
            "A03-report.json",
            "A03-travel.csv",
            "A03-loads.csv",
            "A03-layout.json",
        ]
    ]
    files.extend(
        root / n for n in ["fixtures/parts.csv", "specs/FOLDING.md", "LICENSE"]
    )
    dest = root / "public/line/A03.zip"
    with ZipFile(dest, "w", compression=ZIP_DEFLATED, compresslevel=9) as archive:
        for file in files:
            archive.write(file, file.name)
    with ZipFile(dest) as archive:
        assert archive.testzip() is None and len(archive.filelist) == len(files)
    print(dest.name, len(files))


if __name__ == "__main__":
    package(export_leaf())
