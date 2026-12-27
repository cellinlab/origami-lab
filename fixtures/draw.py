"""B09-D world-space installation study. Dimensions in mm."""

import json
import sys
from zipfile import ZIP_DEFLATED, ZipFile

import cadquery as cq
import trimesh
from pickup import out, root


def build(p):
    key = p["id"]
    w, l, h = p["size"]
    wp = cq.Workplane("XY")
    body = wp.box(w, l, h)
    if key.startswith("draw-guide"):
        body = body.edges("|Z").fillet(0.8).faces(">Z").workplane().hole(2.3)
        # Two opposed diagonal M2 clearance holes to a sliding X shoe.
        body = (
            body.faces("<Y")
            .workplane()
            .pushPoints([(-2.8, -3.4), (2.8, 3.4)])
            .hole(2.2)
        )
    elif key.startswith("draw-bracket"):
        body = body.edges("|Y").fillet(1).faces("<Y").workplane().hole(3.4)
    elif key.startswith("draw-stem"):
        body = wp.circle(1).circle(0.4).extrude(h / 2, both=True)
    elif key.startswith("draw-tip"):
        # Porous ball envelope. The tube seats on a shoulder 1 mm up.
        body = wp.sphere(w / 2).cut(
            cq.Workplane("XY", origin=(0, 0, 1)).circle(1).extrude(2)
        )
        body = body.cut(wp.circle(0.4).extrude(1.1))
    return body.translate(tuple(p["center"]))


def check_overlap(body, others):
    b = body.BoundingBox()
    for k, other in enumerate(others):
        r = other.BoundingBox()
        if all(
            min(getattr(b, u + "max"), getattr(r, u + "max"))
            > max(getattr(b, u + "min"), getattr(r, u + "min")) + 1e-6
            for u in "xyz"
        ):
            assert body.intersect(other).Volume() < 1e-6, k


def publish(alternate=False):
    base = "B09-alternate" if alternate else "B09-draw"
    positions = (
        [(32, "start"), (64, "right"), (96, "both")]
        if alternate
        else [(0, "installed"), (4, "contact"), (32, "held")]
    )

    def filename(suffix):
        return out / (base + suffix)

    paths = [filename(".csv")]
    colors = {
        "teal": "teal",
        "slate": "darkslategray",
        "orange": "orange",
        "steel": "lightgray",
    }
    for i, label in positions:
        scene = cq.Assembly(name="Draw")
        layout = filename(f"-{i}.json")
        paths.append(layout)
        volumes = []
        if not i:
            with ZipFile(root / "public/line/A01.zip") as z:
                host = filename("-host.step")
                host.write_bytes(z.read("A01-installed.step"))
            line = cq.importers.importStep(str(host))
            scene.add(line, name="A01")
            volumes.extend(line.solids().vals())
            assert len(volumes) == 333
        for p in json.loads(layout.read_text())["tool"]:
            key = p["id"]
            body = build(p)
            assert len(body.solids().vals()) == 1 and body.val().isValid()
            check_overlap(body.val(), volumes)
            volumes.append(body.val())
            scene.add(body, name=key, color=cq.Color(colors[p["paint"]]))
            if not i and key in ("draw-guide1", "draw-bracket1"):
                if "bracket" in key:
                    body = body.rotate((0, 0, 0), (1, 0, 0), 90)
                b = body.val().BoundingBox()
                stl = filename("-" + key[5:-1] + ".stl")
                body.translate((-b.xmin, -b.ymin, -b.zmin)).val().exportStl(
                    str(stl), tolerance=0.01, angularTolerance=0.1
                )
                mesh = trimesh.load_mesh(str(stl))
                assert (
                    mesh.is_volume
                    and len(mesh.split()) == 1
                    and abs(mesh.volume / body.val().Volume() - 1) < 0.002
                )
                paths.append(stl)
                print(stl, mesh.extents)
        target = filename("-" + label + ".step")
        scene.export(str(target))
        shapes = cq.importers.importStep(str(target)).solids().vals()
        assert len(shapes) == len(volumes) and all(v.isValid() for v in shapes)
        paths.append(target)
        print(target, len(shapes))
    with ZipFile(root / f"public/line/{base}.zip", "w", ZIP_DEFLATED) as z:
        spec = "ALTERNATE.md" if alternate else "DRAW.md"
        z.write(root / "specs" / spec, spec)
        if alternate:
            with ZipFile(root / "public/line/B09-draw.zip") as src:
                for name in ("guide", "bracket"):
                    z.writestr(f"{base}-{name}.stl", src.read(f"B09-draw-{name}.stl"))
        for item in paths:
            z.write(item, item.name)


if __name__ == "__main__":
    publish("--alternate" in sys.argv)
