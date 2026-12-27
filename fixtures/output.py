"""C13 table and removable receivers. All coordinates in machine mm."""

import json
from zipfile import ZIP_DEFLATED, ZipFile

import cadquery as cq
import trimesh
from bridge import take_parts
from draw import check_overlap
from pickup import out, root


def file(label):
    return out / ("C13-" + label)


def body(p, row):
    key = p["id"][4:]
    w, l, h = p["size"]
    xy = cq.Workplane("XY")
    xz = cq.Workplane("XZ")
    shape = xy.box(w, l, h)
    if key == "plate":
        shape = shape.edges("|Z").fillet(6)
        # Slip holes for the four support columns, counterbored underneath.
        seats = [
            (p["center"][0] - 280, p["center"][1] - row["y"])
            for p in row["nest"]
            if p["id"].startswith("out-socket")
        ]
        for x, y in seats:
            shape = shape.cut(xy.center(x, y).circle(1.7).extrude(6, both=True)).cut(
                cq.Workplane("XY", origin=(x, y, -5)).circle(3).extrude(3.4)
            )
        fasteners = [
            (i * 40, j * 31 + k * 9) for i in [-1, 1] for j in [-1, 1] for k in [-1, 1]
        ]
        fasteners.extend([(i * 8, 0) for i in [-1, 1]])
        shape = (
            shape.faces(">Z").workplane().pushPoints(fasteners).cboreHole(3.4, 6, 3.4)
        )
    elif key.startswith("runner"):
        shape = shape.faces(">Z").workplane().pushPoints([(0, -9), (0, 9)]).hole(2.6, 9)
    elif key == "screw":
        shape = xz.circle(4).extrude(l / 2, both=True)
    elif key == "nut":
        # The axis runs 3 mm below the centre of the traveling block.
        shape = shape.cut(xz.center(0, -3).circle(4.2).extrude(15, both=True))
        shape = shape.faces(">Z").workplane().pushPoints([(-8, 0), (8, 0)]).hole(2.6, 9)
    elif key.startswith("socket"):
        shape = xy.circle(5).extrude(h / 2, both=True)
        shape = shape.faces(">Z").workplane().hole(5.2, 10.5)
        shape = shape.faces("<Z").workplane().hole(2.6, 9)
    elif key.startswith("pin"):
        # Constant 16 mm plunger, with 5 to 6 mm hidden in the column.
        shape = cq.Workplane("XY", origin=(0, 0, h / 2 - 16)).circle(w / 2).extrude(16)
    elif key.startswith("pad"):
        shape = xy.sphere(w / 2).cut(
            cq.Workplane("XY", origin=(0, 0, -5)).circle(2.5).extrude(3)
        )
    return shape.translate(tuple(p["center"]))


def publish():
    names = ["layout.json", "loads.json", "cycle.csv", "faults.csv", "travel.csv"]
    rows = json.loads(file("layout.json").read_text())["poses"]
    colors = {
        "teal": "teal",
        "slate": "darkslategray",
        "ivory": "ivory",
        "orange": "orange",
        "steel": "lightgray",
        "charcoal": "darkslategray",
    }
    prints = {
        "out-plate": "tray.stl",
        "out-socket0x1": "tall.stl",
        "out-socket1x1": "short.stl",
    }
    for i, label in [(None, "installed"), (5, "seated"), (7, "open"), (9, "out")]:
        row = rows[0 if i is None else i]
        assembly = cq.Assembly(name="Receiver")
        if i is None:
            with ZipFile(root / "public/line/B09-draw.zip") as z:
                file("base.step").write_bytes(z.read("B09-draw-installed.step"))
            host = cq.importers.importStep(str(file("base.step")))
            solids = host.solids().vals()
            assert len(solids) == 346
            assembly.add(host, name="C12")
        else:
            solids = []
            for key, part, paint in take_parts(row["fingers"]):
                assembly.add(part, name=key, color=cq.Color(colors[paint]))
                solids.extend(part.solids().vals())
        for p in row["nest"]:
            item = body(p, row)
            solid = item.val()
            key = p["id"]
            assert len(item.solids().vals()) == 1 and solid.isValid(), key
            check_overlap(solid, solids)
            solids.append(solid)
            assembly.add(item, name=key, color=cq.Color(colors[p["paint"]]))
            if i is None and key in prints:
                stl = prints[key]
                names.append(stl)
                b = solid.BoundingBox()
                item.translate((-b.xmin, -b.ymin, -b.zmin)).val().exportStl(
                    str(file(stl)), tolerance=0.01, angularTolerance=0.08
                )
                mesh = trimesh.load_mesh(str(file(stl)))
                assert (
                    mesh.is_volume
                    and len(mesh.split()) == 1
                    and abs(mesh.volume / solid.Volume() - 1) < 0.002
                )
                print(stl, mesh.extents)
        name = label + ".step"
        assembly.export(str(file(name)))
        fresh = cq.importers.importStep(str(file(name))).solids().vals()
        assert len(fresh) == len(solids) and all(v.isValid() for v in fresh)
        names.append(name)
        print(name, len(fresh))
    with ZipFile(root / "public/line/C13.zip", "w", ZIP_DEFLATED) as z:
        for name in names:
            z.write(file(name), file(name).name)
        z.write(root / "specs/OUTPUT.md", "OUTPUT.md")


if __name__ == "__main__":
    publish()
