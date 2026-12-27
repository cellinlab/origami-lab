"""C17 neck test stand. Build from the same poses and bodies as the web view."""

import csv
import json
from itertools import combinations
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

import cadquery as cq
import trimesh

root = Path(__file__).resolve().parents[1]
out = root / ".work/beak"
motion = json.loads((out / "motion.json").read_text())
poses = json.loads((out / "parts.json").read_text())
names = ["C17.step", "C17-open.step", "motion.json", "travel.csv"]
palette = {
    "base": "e1e5e0",
    "grey": "81979c",
    "ink": "2c3c42",
    "teal": "117c75",
    "steel": "a0b4bd",
    "gold": "f99a24",
}


def point(d):
    return cq.Vector(d["x"], d["y"], d["z"])


def cut(shape, axis, center, r):
    v = cq.Vector(*axis)
    drill = cq.Solid.makeCylinder(r, 250, cq.Vector(*center) - v * 125, v)
    return shape.cut(drill)


def solids(row):
    bodies = {}
    p = {v["id"]: v for v in row}
    for name, v in p.items():
        a, b = point(v["a"]), point(v["b"])
        if "size" in v:
            s = cq.Workplane("XY").box(*point(v["size"]).toTuple()).val().translate(a)
        elif (b - a).Length < 1e-8:
            s = cq.Solid.makeSphere(v["r"], a, angleDegrees1=-90)
        else:
            s = cq.Solid.makeCylinder(v["r"], (b - a).Length, a, b - a)
        bodies[name] = s
    y = point(p["sled"]["a"]).y
    x = point(p["chuck"]["a"]).x
    for side, j in [("lo", 0), ("hi", 1)]:
        end = "end-" + side
        ry = point(p[end]["a"]).y
        for name in [end, "plate"]:
            for xx in [5, 15]:
                bodies[name] = cut(bodies[name], (0, 0, 1), (xx, ry, 0), 1.7)
        for name, r in [("sled", 2.13), ("end-lo", 2.025), ("end-hi", 2.025)]:
            bodies[name] = cut(bodies[name], (0, 1, 0), (20 * j, 0, 9), r)
        # Unions make each moving subassembly a continuous nominal envelope.
        for child, parent in [
            ("inlet-", "arm-"),
            ("block-", "arm-"),
            ("pivot-", "arm-"),
            ("stem-", "arm-"),
            ("collar-", "pin-"),
            ("finger-", "pin-"),
        ]:
            bodies[parent + side] = bodies[parent + side].fuse(bodies.pop(child + side))

        bodies["sled"] = bodies["sled"].fuse(bodies.pop("ear-" + side))
    bodies["jaw-Z"] = cut(
        bodies["jaw-Z"], (1, 0, 0), point(p["jaw-Z"]["a"]).toTuple(), 1.78
    )
    for yy in (y - 3, y + 3):
        for name, r in [("sled", 1.53), ("chuck", 1.62)]:
            bodies[name] = cut(bodies[name], (1, 0, 0), (0, yy, 17), r)
    bodies["chuck"] = cut(bodies["chuck"], (0, 1, 0), (x, 0, motion["headroom"]), 0.9)
    bodies["push"] = bodies["push"].fuse(bodies.pop("nose"))
    for name, b in bodies.items():
        assert b.isValid() and len(b.Solids()) == 1, name
    for (i, a), (j, b) in combinations(bodies.items(), 2):
        u, v = a.BoundingBox(), b.BoundingBox()
        if all(
            getattr(u, k + "min") < getattr(v, k + "max") - 1e-7
            and getattr(v, k + "min") < getattr(u, k + "max") - 1e-7
            for k in "xyz"
        ):
            assert a.intersect(b).Volume() < 1e-6, (i, j)
    return bodies


def stl(name, part):
    path = out / ("C17-" + name + ".stl")
    c = part.Center()
    part.translate((-c.x, -c.y, -part.BoundingBox().zmin)).exportStl(
        str(path), tolerance=0.01, angularTolerance=0.075
    )
    mesh = trimesh.load_mesh(path)
    assert (
        mesh.is_volume
        and mesh.body_count == 1
        and abs(mesh.volume / part.Volume() - 1) < 0.001
    )
    names.append(path.name)


def build(index, file=None, printables=False):
    row = poses[index]
    bodies = solids(row)
    if printables:
        for name in ["sled", "chuck", "end-lo"]:
            stl(name, bodies[name])
    if file:
        assembly = cq.Assembly()
        for name, b in bodies.items():
            color = palette[next(v["tone"] for v in row if v["id"] == name)]
            rgb = [v / 255 for v in bytes.fromhex(color)]
            assembly.add(b, name=name, color=cq.Color(*rgb))
        assembly.export(str(out / file))
        step = cq.importers.importStep(str(out / file))
        assert len(step.solids().vals()) == len(bodies)
    print("C17 pose", index, "checked", len(bodies), "solids")


nodes = motion["nodes"]
assert len(nodes) == len(poses) == 212
build(149, "C17-open.step")
build(180, "C17.step", True)
for axis in "xy":
    for extreme in (min, max):
        build(extreme(range(len(nodes)), key=lambda i: nodes[i]["ball"][axis]))
with (out / "travel.csv").open("w", newline="") as w:
    table = csv.writer(w)
    table.writerow(
        ["node", "sheet"]
        + [
            name + " " + d
            for name in [
                "ball",
                "lower jaw",
                "upper jaw",
                "lower rim",
                "upper rim",
                "lower joint",
                "upper joint",
            ]
            for d in "XYZ"
        ]
    )
    for i, v in enumerate(nodes):
        targets = [v["ball"], *v["jaws"]] + [
            q[k] for k in ["face", "joint"] for q in v["pads"]
        ]
        table.writerow([i, v["k"]] + [p[d] for p in targets for d in "xyz"])
dst = root / "public/line/C17.zip"
with ZipFile(dst, "w", compression=ZIP_DEFLATED, compresslevel=9) as z:
    for name in names:
        z.write(out / name, name)
    for src in ["specs/C17.md", "LICENSE"]:
        z.write(root / src, Path(src).name)
print(dst.name)
