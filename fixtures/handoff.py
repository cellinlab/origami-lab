"""B09-02 experimental module and installed layout, in mm."""

import csv
import json
from zipfile import ZIP_DEFLATED, ZipFile

import cadquery as cq
import trimesh
from pickup import components, d, root, solid, tube, verify

from line import palette
from rod import cradle, carriage, lip

out = root / ".work/handoff"
plan = json.loads((out / "motion.json").read_text())
first, exchange, last = (plan["nodes"][plan["marks"][i]] for i in (0, 4, 7))
cfg = plan["fixture"]
position = exchange["ballY"] - cfg["length"]
Z = d["deck"] + exchange["ballZ"]


def export_mesh(shape, name):
    target = out / ("B09-" + name + ".stl")
    body = shape.val()
    body.translate(cq.Vector(0, 0, -body.BoundingBox().zmin)).exportStl(
        str(target), tolerance=0.01, angularTolerance=0.08
    )
    mesh = trimesh.load_mesh(target)
    assert (
        mesh.body_count == 1
        and mesh.is_volume
        and abs(mesh.volume / body.Volume() - 1) < 0.001
    )


def pedestal():
    # Vacuum feed through a matching removable pallet. The port must
    # not be sealed by installing this over a flat work surface.
    foot = solid(30, 28, 4, 0).edges("|Z").fillet(3)
    foot = (
        foot.faces(">Z")
        .workplane()
        .pushPoints([(x, y) for x in (-10, 10) for y in (-9, 9)])
        .hole(3.4)
    )
    post = cq.Workplane("XY", origin=(0, 0, 4)).circle(6).extrude(cfg["lowerSeat"] - 4)
    return foot.union(post).faces(">Z").workplane().hole(3)


def assembly():
    a, b = cradle()
    post = pedestal()
    export_mesh(a.rotate((0, 0, 0), (0, 1, 0), -90), "clamp")
    export_mesh(post, "pedestal")
    local = carriage(cfg)
    parts = {name: p.translate((0, position, Z)) for name, p in local.items()}
    parts["Stand"] = post.translate((0, cfg["lowerY"], d["deck"]))
    parts["Seal"] = tube(
        0,
        cfg["lowerY"],
        d["deck"] + cfg["lowerSeat"],
        exchange["lower"]["z"] - cfg["lowerSeat"],
        4,
        1.5,
    )
    # Cup envelope in the tilted pose. The web view resolves the flexible
    # lip to individual skin samples. The STEP uses two circular sections.
    q = exchange
    parts["UpperCup"] = lip(q)
    for name, part in components(0).items():
        if name != "cup":
            parts["Upper-" + name] = part.translate((0, q["y"], d["deck"] + q["z"]))
    verify(parts)
    for item in plan["layout"]:
        key = item["id"]
        if item["group"] == "tool1" and not key.endswith("quill"):
            continue
        if key.startswith("handoff-") and key[8:] not in [
            "extension",
            "track",
            "slide",
            "column",
            "motor",
        ]:
            continue
        w, l, h = item["size"]
        if item["shape"] == "round":
            p = cq.Workplane("XY").circle(w / 2).extrude(h / 2, both=True)
        elif item["shape"] == "wheel":
            p = cq.Workplane("XZ").circle(w / 2).extrude(l / 2, both=True)
        else:
            p = cq.Workplane("XY").box(w, l, h)
        parts[key] = p.translate(tuple(item["center"]))
    paint = {item["id"]: palette[item["paint"]] for item in plan["layout"]}
    for name in ("JawL", "JawR", "Stand", "Upper-shoe"):
        paint[name] = "orange"
    for name in ("UpperCup", "Pad", "Upper-cap", "Seal"):
        paint[name] = "teal"
    machine = cq.Assembly(name="B09Station")
    for name, p in parts.items():
        machine.add(
            p, name=name.replace(",", "_"), color=cq.Color(paint.get(name, "gray"))
        )
    file = out / "B09-02.step"
    machine.export(str(file))
    solids = cq.importers.importStep(str(file)).solids().vals()
    assert len(parts) == len(solids) and all(
        s.isValid() and s.Volume() > 0 for s in solids
    )
    print(len(solids), "valid solids")
    with (out / "travel.csv").open("w", newline="") as fp:
        writer = csv.writer(fp)
        writer.writerow(
            [
                "node",
                "paper",
                "upper axis Y",
                "upper joint Z",
                "ball Y",
                "ball Z",
                "front saddle Y",
                "upper skin Y",
                "upper skin Z",
                "lower skin Y",
                "lower skin Z",
            ]
        )
        for i, v in enumerate(plan["nodes"]):
            writer.writerow(
                [
                    i,
                    v["k"],
                    v["y"],
                    v["z"] + 8,
                    v["ballY"],
                    v["ballZ"],
                    v["ballY"] - cfg["length"],
                    v["upper"]["y"],
                    v["upper"]["z"],
                    v["lower"]["y"],
                    v["lower"]["z"],
                ]
            )
    return file


if __name__ == "__main__":
    file = assembly()
    dest = root / "public/line/B09-02.zip"
    dest.parent.mkdir(exist_ok=True, parents=True)
    with ZipFile(dest, "w", compression=ZIP_DEFLATED, compresslevel=9) as archive:
        for p in [
            file,
            out / "B09-clamp.stl",
            out / "B09-pedestal.stl",
            out / "travel.csv",
            out / "motion.json",
            root / "specs/HANDOFF.md",
            root / "LICENSE",
        ]:
            archive.write(p, p.name)
    with ZipFile(dest) as archive:
        assert archive.testzip() is None
