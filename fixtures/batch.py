"""C14 retrofit. Two fixed, removable nests and two long Y stages (mm)."""

import json
from zipfile import ZIP_DEFLATED, ZipFile

import cadquery as cq
import trimesh
from bridge import take_parts
from draw import check_overlap
from output import body
from pickup import out, root


def file(k):
    return out / ("C14-" + k)


def machine():
    with ZipFile(root / "public/line/B09-draw.zip") as zipfile:
        file("host.step").write_bytes(zipfile.read("B09-draw-installed.step"))
    parts = []
    for item in cq.importers.importStep(str(file("host.step"))).solids().vals():
        box = item.BoundingBox()
        if abs(abs(box.center.x - 280) - 132) < 1.0e-5 and (
            (
                abs(box.zmin - 16) < 1.0e-5
                and abs(box.zlen - 62) < 1.0e-5
                and min(abs(box.center.y - y) for y in (-159, -362)) < 1.0e-5
            )
            or (
                abs(box.zmin - 78) < 1.0e-5
                and abs(box.ylen - 310) < 1.0e-5
                and abs(box.center.y + 224) < 1.0e-5
            )
        ):
            continue
        parts.append(item)
    assert len(parts) == 340, len(parts)
    return parts


def parts(row, seats):
    xy = cq.Workplane("XY")
    for p in row["nest"]:
        key = p["id"]
        x, y, z = p["center"]
        shape = xy.box(*p["size"])
        if key.startswith("out-"):
            n = int(key[-1])
            if key.startswith("out-plate"):
                shape = shape.edges("|Z").fillet(6)
                for s in (-1, 1):
                    for u, v in [(s * 9, -12), (s * 13, 44)]:
                        shape = shape.cut(
                            xy.center(u, v).circle(1.7).extrude(6, both=True)
                        ).cut(
                            cq.Workplane("XY", origin=(u, v, -5)).circle(3).extrude(3.4)
                        )
                shape = (
                    shape.faces(">Z")
                    .workplane()
                    .pushPoints([(s * 40, t * 40) for s in (-1, 1) for t in (-1, 1)])
                    .cboreHole(3.4, 6, 3.4)
                )
            else:
                yield key, body(p, {"y": seats[n]}), p["paint"]
                continue
        if key.startswith("rack-leg"):
            shape = shape.edges("|Z").fillet(1.5).faces(">Z").workplane().hole(4.4)
        if key.startswith("rack-beam"):
            shape = shape.edges("|Z").fillet(2)
            for face, pitch in [(">Z", 40), ("<Z", 24)]:
                shape = (
                    shape.faces(face)
                    .workplane()
                    .pushPoints([(0, -pitch), (0, pitch)])
                    .hole(2.6, 12)
                )
        if key.startswith("rack-axis"):
            shape = (
                shape.faces(">Z")
                .workplane()
                .pushPoints([(0, dy - y) for dy in (-159, -362, -566, -784)])
                .cboreHole(4.4, 8, 5)
            )
        if key == "rack-base":
            shape = (
                shape.faces(">Z")
                .workplane()
                .pushPoints([(s * 132, v - y) for s in (-1, 1) for v in (-566, -784)])
                .hole(4.4)
            )
            pts = [
                (s * 40, v - y + t * 24)
                for v in seats
                for s in (-1, 1)
                for t in (-1, 1)
            ]
            for u, v in pts:
                shape = shape.cut(
                    xy.center(u, v).circle(1.7).extrude(9, both=True)
                ).cut(cq.Workplane("XY", origin=(u, v, -8)).circle(3).extrude(3.4))
        yield key, shape.translate((x, y, z)), p["paint"]


def publish():
    data = json.loads(file("layout.json").read_text())
    files = [file(k) for k in ["layout.json", "cycle.csv", "faults.csv", "loads.json"]]
    colors = {
        "slate": "darkslategray",
        "ivory": "ivory",
        "charcoal": "slategray",
        "teal": "teal",
        "orange": "orange",
        "steel": "lightgray",
    }
    prints = {
        "rack-leg1at-566": "riser",
        "rack-beam0x1": "beam",
        "out-plate-seat0": "plate",
        "out-socket0x1-seat0": "tall",
        "out-socket1x1-seat0": "short",
    }
    for name, lane, i in [
        ("installed", 0, 0),
        ("far", 0, 5),
        ("near", 1, 5),
        ("clear", 1, 11),
    ]:
        row = data["layouts"][lane][i]
        assy = cq.Assembly(name="C14")
        full = name == "installed"
        solids = machine() if full else []
        if full:
            assy.add(cq.Compound.makeCompound(solids), name="C12")
        group = list(parts(row, data["seats"]))
        if not full:
            group.extend(take_parts(row["fingers"]))
        for key, item, color in group:
            solid = item.val()
            assert len(item.solids().vals()) == 1 and solid.isValid(), key
            try:
                check_overlap(solid, solids)
            except AssertionError as error:
                raise ValueError(key) from error
            solids.append(solid)
            assy.add(item, name=key, color=cq.Color(colors[color]))
            if full and key in prints:
                path = file(prints[key] + ".stl")
                b = solid.BoundingBox()
                item.translate((-b.xmin, -b.ymin, -b.zmin)).val().exportStl(
                    str(path), tolerance=0.01, angularTolerance=0.08
                )
                mesh = trimesh.load_mesh(path)
                assert (
                    mesh.is_volume
                    and mesh.body_count == 1
                    and abs(mesh.volume / solid.Volume() - 1) < 0.002
                )
                files.append(path)
                print(path.name, mesh.extents, flush=True)
        path = file(name + ".step")
        assy.export(str(path))
        fresh = cq.importers.importStep(str(path)).solids().vals()
        assert len(fresh) == len(solids) and all(s.isValid() for s in fresh)
        print(name, len(fresh), flush=True)
        files.append(path)
    with ZipFile(root / "public/line/C14.zip", "w", ZIP_DEFLATED) as z:
        for p in files:
            z.write(p, p.name)
        z.write(root / "specs/BATCH.md", "BATCH.md")
        z.write(root / "fixtures/C14-parts.csv", "C14-parts.csv")
        base = (root / "fixtures/parts.csv").read_text().splitlines(keepends=True)
        omit = ("C12取件,导轨垫柱,", "C12取件,纵轨与滑块,")
        assert sum(line.startswith(omit) for line in base) == 2
        z.writestr(
            "base-parts.csv",
            "".join(line for line in base if not line.startswith(omit)),
        )


if __name__ == "__main__":
    publish()
