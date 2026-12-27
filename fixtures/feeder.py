"""A01 single-pick trial. World mm. Run node scripts/feeder.ts first."""

import json
from zipfile import ZIP_DEFLATED, ZipFile

import cadquery as cq
import trimesh
from leaf import mounted
from pickup import out, root

data = json.loads((out / "A01-layout.json").read_text())
colour = {
    "teal": "teal",
    "slate": "darkslategray",
    "ivory": "ivory",
    "orange": "orange",
    "steel": "lightgray",
}


def parts(pose):
    items = {p["id"][4:]: p for p in pose["parts"]}

    def body(k):
        p = items[k]
        w, l, h = p["size"]
        base = cq.Workplane("XY")
        if p["shape"] == "round":
            base = base.circle(w / 2).extrude(h / 2, both=True)
        else:
            base = base.box(w, l, h)
        return base.translate(tuple(p["center"]))

    def bore(k, d, z, h):
        x, y, _ = items[k]["center"]
        return cq.Workplane("XY", origin=(x, y, z)).circle(d / 2).extrude(h)

    table = body("table")
    base = body("base")
    for k in items:
        if k.startswith("guide"):
            shape = body(k).edges(">Z").chamfer(1)
            shape = shape.cut(bore(k, 3.4, 43, 14)).cut(bore(k, 6.6, 52.5, 5))
            table = table.cut(bore(k, 3.4, 35, 10))
        elif k.startswith("foot"):
            shape = body(k).edges("|Z").fillet(2).cut(bore(k, 4.4, 15, 22))
            table = table.cut(bore(k, 4.4, 35, 10)).cut(bore(k, 8, 39.5, 5))
            base = base.cut(bore(k, 4.4, -1, 18))
        elif k in ("base", "table", "arm1", "arm-1"):
            continue
        elif k == "post":
            # Flat side down for printing. Coaxial bores for two trial
            # sensing tips, two longitudinal fixings in the foot.
            shape = body(k).union(body("arm1")).union(body("arm-1"))
            for side, z in (("-1", 55), ("1", 87)):
                shape = shape.cut(bore("sensor" + side, 4.2, z, 10))
            x, y, _ = items[k]["center"]
            for v in (-3.5, 3.5):
                shape = shape.cut(
                    cq.Workplane("XY", origin=(x, y + v, 33)).circle(1.3).extrude(11)
                )
        elif k == "slide":
            shape = body(k)
            x, y, _ = items[k]["center"]
            for v in (-3.5, 3.5):
                shape = shape.cut(
                    cq.Workplane("XY", origin=(x, y + v, 25)).circle(1.7).extrude(10)
                )
                shape = shape.cut(
                    cq.Workplane("XY", origin=(x, y + v, 25)).circle(3).extrude(4.5)
                )
        else:
            shape = body(k)
        yield k, shape, colour[items[k]["paint"]]
    yield "base", base, "darkslategray"
    yield "table", table, "ivory"


names = ["layout.json", "cycle.csv", "double.csv", "travel.csv", "missing.csv"]


def filename(name):
    names.append(name)
    return str(out / ("A01-" + name))


def publish():
    for pose in data["poses"][:2]:
        a = cq.Assembly(name="Stock")
        volumes = {}
        for k, shape, c in parts(pose):
            assert shape.val().isValid() and len(shape.solids().vals()) == 1, k
            b = shape.val().BoundingBox()
            for other, o in volumes.items():
                r = o.BoundingBox()
                if all(
                    min(getattr(b, u + "max"), getattr(r, u + "max"))
                    > max(getattr(b, u + "min"), getattr(r, u + "min")) + 1e-6
                    for u in "xyz"
                ):
                    assert o.intersect(shape.val()).Volume() < 1e-6, (other, k)
            volumes[k] = shape.val()
            a.add(shape, name="A01-" + k.replace(",", "_"), color=cq.Color(c))
            if not pose["i"] and k in ("guide1,1", "foot1,1", "post"):
                label = k.split("1")[0] if k != "post" else "fork"
                if k == "post":
                    shape = shape.rotate((0, 0, 0), (1, 0, 0), 90)
                r = shape.val().BoundingBox()
                part = shape.translate((-r.xmin, -r.ymin, -r.zmin))
                target = filename(label + ".stl")
                part.val().exportStl(target, tolerance=0.015, angularTolerance=0.1)
                mesh = trimesh.load_mesh(target)
                assert mesh.is_volume and len(mesh.split()) == 1
                assert abs(mesh.volume / part.val().Volume() - 1) < 0.002
                print(label, mesh.extents, flush=True)
        if not pose["i"]:
            # Read the distributed STEP to avoid relying on prior private builds.
            with ZipFile(root / "public/line/Line-01.zip") as z:
                (out / "A01-host.step").write_bytes(z.read("Line-01.step"))
            host = cq.importers.importStep(str(out / "A01-host.step"))
            a.add(host, name="Line-01")
            count = len(host.solids().vals())
            target = filename("installed.step")
        else:
            count = 0
            # A03 at actual gauge position, just the sliding parts.
            for k, shape, c in mounted(
                [p for p in pose["arm"] if p["group"] == "shuttle"], {}
            ):
                a.add(shape, name=k, color=cq.Color(c))
                count += 1
            target = filename("sense.step")
        a.export(target)
        reread = cq.importers.importStep(target)
        solids = reread.solids().vals()
        assert len(solids) == len(volumes) + count and all(s.isValid() for s in solids)
        print(target, len(solids), "solids", flush=True)
    with ZipFile(root / "public/line/A01.zip", "w", ZIP_DEFLATED) as z:
        for name in names:
            z.write(out / ("A01-" + name), "A01-" + name)


if __name__ == "__main__":
    publish()
