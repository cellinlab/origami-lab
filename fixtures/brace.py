"""B09-H retrofit for the existing two roller beams. All lengths in mm."""

import json
from zipfile import ZIP_DEFLATED, ZipFile

import cadquery as cq
import trimesh
from draw import build, check_overlap
from nip import cross, mounted
from pickup import out, root


def file(name):
    return out / ("B09-brace-" + name)


def axial(radius, y0, y1):
    return (
        cq.Workplane("XZ", origin=(0, (y0 + y1) / 2, 0))
        .circle(radius)
        .extrude((y1 - y0) / 2, both=True)
    )


def vertical(x, y, r):
    return cq.Workplane("XY").center(x, y).circle(r).extrude(6, both=True)


def adapter():
    wp = cq.Workplane("XY")
    slot = wp.box(7.85, 8, 5.25).translate((0, 2.5, 0))
    piece = cross().translate((26, 0, 0)).cut(slot).cut(axial(1.2, -7, 0))
    for x in (-2.55, 2.55):
        piece = piece.cut(vertical(x, 2.5, 0.88))
    return piece


def guide():
    # Origin at the crossbar. Internal stop block seats the screw.
    wp = cq.Workplane("XY")
    shell = wp.box(8, 138, 8).translate((0, 75, 0))
    tab = wp.box(7.60, 7, 5).translate((0, 2.5, 0))
    part = shell.union(tab).cut(axial(1.1, -2, 20))
    for x in (-2.55, 2.55):
        part = part.cut(vertical(x, 2.5, 0.88))
    # Seat the blade against -X and -Z. Leave the working clearance on
    # the two sides with adjusters; the blade stays on the screw axis.
    part = part.cut(wp.box(4.14, 131, 5.14).translate((0.07, 79.5, 0.07)))
    for y in (117, 140):
        part = part.cut(cq.Workplane("XY", origin=(0, y, 2.5)).circle(1.25).extrude(2))
        part = part.cut(cq.Workplane("YZ", origin=(2, y, 0)).circle(1.25).extrude(2.5))
    return part


def slider():
    # 136 long. The rear six millimetres are reserved for the traveling
    # nut. Threads and bearings are shown by their clearance diameters.
    part = cq.Workplane("XY").box(4, 136, 5).translate((0, -65, 0))
    return (
        part.cut(axial(1.05, -134, -127))
        .cut(axial(1.18, -127, -7))
        .cut(vertical(0, 0, 1.03))
    )


def addon(row):
    wp = cq.Workplane("XY")
    for i, sign in enumerate((1, -1)):
        sleeve, blade, stem, tip = row["parts"][i * 4 : i * 4 + 4]
        _, y, z = sleeve["center"]
        cy = y - 75
        _, ty, tz = tip["center"]
        assert abs(blade["center"][1] + blade["size"][1] / 2 - (ty + 3)) < 1.0e-8
        assert (
            abs(stem["center"][2] + sign * stem["size"][2] / 2 - (tz - sign)) < 1.0e-8
        )
        assert abs(tz - z - sign * 9) < 1.0e-8
        # Thread engagement and bottom clearance are affine through travel.
        assert cy + 125 - (ty - 133) > 10 and ty - 7 - (cy + 125) > 7
        assert cy + 144 - (ty - 133) > 31 and ty - 133 > cy + 14
        yield f"centre-guide{i}", guide().translate((0, cy, z)), "slate"
        for side in (-1, 1):
            pin = wp.circle(0.80).extrude(3.95, both=True)
            yield (
                f"centre-pin{i}x{side}",
                pin.translate((side * 2.55, cy + 2.5, z)),
                "steel",
            )
        # The four inserts represent compressed wear shoes and adjusters.
        # Axes 117 and 140 stay over the bar even at the end of travel.
        for u in (117, 140):
            assert ty - 133 < cy + u - 1.2 < cy + u + 1.2 < ty + 3
            top = (
                cq.Workplane("XY", origin=(0, cy + u, z + 2.5)).circle(1.2).extrude(1.5)
            )
            side = cq.Workplane("YZ", origin=(2, cy + u, z)).circle(1.2).extrude(2)
            yield f"top-shoe{i}-{u}", top, "orange"
            yield f"side-shoe{i}-{u}", side, "orange"
        yield f"centre-screw{i}", axial(1, -6, 125).translate((0, cy, z)), "charcoal"
        yield f"centre-slider{i}", slider().translate((0, ty, z)), "steel"
        post = wp.circle(1).extrude(5.25, both=True)
        yield f"centre-post{i}", post.translate((0, ty, z + sign * 2.75)), "steel"
        ball = wp.sphere(1.5).cut(
            cq.Workplane("XY", origin=(0, 0, -sign)).circle(1.01).extrude(-sign * 2)
        )
        yield f"centre-pad{i}", ball.translate((0, ty, tz)), tip["paint"]


def assembly(row, installed):
    palette = {
        "slate": "darkslategray",
        "steel": "lightgray",
        "charcoal": "slategray",
        "teal": "teal",
        "orange": "orange",
        "ivory": "ivory",
    }
    assy = cq.Assembly(name="B09-H")
    solids = []
    if installed:
        with ZipFile(root / "public/line/C13.zip") as src:
            file("host.step").write_bytes(src.read("C13-installed.step"))
        for body in cq.importers.importStep(str(file("host.step"))).solids().vals():
            b = body.BoundingBox()
            # Replace only the two existing B09 roller crosspieces.
            if (
                max(
                    abs(b.xmin + 13),
                    abs(b.ymin + 411),
                    abs(b.xlen - 78),
                    abs(b.ylen - 12),
                    abs(b.zlen - 8),
                )
                < 1.0e-5
            ):
                assert min(abs(b.zmin - z) for z in (172.5, 213.5)) < 1.0e-5
                continue
            solids.append(body)
        assert len(solids) == 368
        assy.add(cq.Compound.makeCompound(solids), name="C13")

    def entries():
        for key, body, color in mounted(row["frame"]):
            if key in ("nip-cross0", "nip-cross1"):
                _, y, z = next(p["center"] for p in row["frame"] if p["id"] == key)
                yield key, adapter().translate((0, y, z)), color
            elif not installed:
                yield key, body, color
        if not installed:
            for p in row["head"]:
                yield p["id"], build(p), p["paint"]
        yield from addon(row)

    for name, body, color in entries():
        assert len(body.solids().vals()) == 1 and body.val().isValid(), name
        try:
            check_overlap(body.val(), solids)
        except AssertionError as exc:
            raise ValueError(name) from exc
        solids.append(body.val())
        assy.add(body, name=name, color=cq.Color(palette[color]))
    return assy, len(solids)


def publish():
    names = [out / "B09-brace.csv", file("io.csv"), file("beam.csv")]
    for i, name in [(38, "held"), (35, "extended"), (110, "clear"), (0, "installed")]:
        path = file(f"{i}.json")
        row = json.loads(path.read_text())
        assy, count = assembly(row, i == 0)
        step = file(name + ".step")
        assy.export(str(step))
        bodies = cq.importers.importStep(str(step)).solids().vals()
        assert len(bodies) == count and all(b.isValid() for b in bodies)
        print(name, count, flush=True)
        names.extend([path, step])
    for key, part in [("cross", adapter()), ("guide", guide()), ("slider", slider())]:
        b = part.val().BoundingBox()
        path = file(key + ".stl")
        part.translate((-b.xmin, -b.ymin, -b.zmin)).val().exportStl(
            str(path), tolerance=0.01, angularTolerance=0.08
        )
        mesh = trimesh.load_mesh(path)
        assert (
            mesh.is_volume
            and mesh.body_count == 1
            and abs(mesh.volume / part.val().Volume() - 1) < 0.002
        )
        names.append(path)
        print(key, mesh.extents)
    with ZipFile(root / "public/line/B09-brace.zip", "w", ZIP_DEFLATED) as z:
        for item in names:
            z.write(item, item.name)
        z.write(root / "specs/BRACE.md", "BRACE.md")


if __name__ == "__main__":
    publish()
