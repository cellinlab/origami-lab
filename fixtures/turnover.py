"""B10 rotating frame, pickup and landing envelopes. Coordinates in mm."""

import csv
import json
import sys
from itertools import combinations
from zipfile import ZIP_DEFLATED, ZipFile

import cadquery as cq
import trimesh
from pickup import d, root

from line import palette

reverse = sys.argv[1:] == ["--reverse"]
out = root / (".work/reverse" if reverse else ".work/turn")
layouts = json.loads((out / "layout.json").read_text())
motion = json.loads((out / "motion.json").read_text())
nodes = motion["nodes"]
files = ["motion.json", "travel.csv", "guards.csv" if reverse else "loads.csv"]


def local(v):
    name = v["id"]
    w, l, h = v["size"]
    if v["shape"] == "bolt":
        return cq.Workplane("YZ").circle(h / 2).extrude(w / 2, both=True)
    if v["shape"] == "round":
        return cq.Workplane("XY").circle(w / 2).extrude(h / 2, both=True)
    if v["shape"] == "wheel":
        return cq.Workplane("XZ").circle(w / 2).extrude(l / 2, both=True)
    if v["shape"] == "ball":
        return cq.Workplane("XY").sphere(w / 2)
    shape = cq.Workplane("XY").box(w, l, h)
    if "bearing" in name and name.startswith("turn-"):
        # Room for the compliant guide, centred on the marked line.
        slot = cq.Workplane("YZ").center(0.5, 0).slot2D(4.7, 3.4).extrude(6, both=True)
        shape = shape.edges("|X").fillet(0.5).cut(slot)
    if name == "catch-foot":
        shape = (
            shape.edges("|Z")
            .fillet(3)
            .faces(">Z")
            .workplane()
            .pushPoints([(i, j) for i in (-7.5, 7.5) for j in (-7.5, 7.5)])
            .hole(3.4)
        )
    if name == "tower-base":
        shape = (
            shape.edges("|Z")
            .fillet(3)
            .faces(">Z")
            .workplane()
            .pushPoints([(i, j) for i in (-22, 22) for j in (-14, 14)])
            .hole(4.4)
        )
    return shape


def print_part(part, label):
    path = out / ("B10-" + label + ".stl")
    body = part.val()
    body.translate((0, 0, -body.BoundingBox().zmin)).exportStl(
        str(path), tolerance=0.01, angularTolerance=0.07
    )
    mesh = trimesh.load_mesh(path)
    assert (
        mesh.is_volume
        and mesh.body_count == 1
        and abs(mesh.volume / body.Volume() - 1) < 0.001
    )
    files.append(path.name)


def build(index, pose, export=False):
    frame = layouts[index]
    q = nodes[pose if reverse else motion["start"] + pose]
    body = {}
    color = {}
    for v in frame:
        name = v["id"]
        if min(v["size"]) < 1e-6:
            continue
        shape = local(v)
        if name == "turn-0-bearing0" and index == 0:
            print_part(shape.rotate((0, 0, 0), (0, 1, 0), 90), "guide")
        if name == "tower-base" and index == 0:
            print_part(shape, "base")
        body[name] = shape.translate(tuple(v["center"]))
        color[name] = v["paint"]
    for i in range(4):
        for t in range(2):
            keys = [
                "turn-" + str(i) + "-" + key + str(t) for key in ["rod", "stem", "pad"]
            ]
            body[keys[0]] = (
                body[keys[0]].union(body.pop(keys[1])).union(body.pop(keys[2]))
            )
    rear = body["catch-foot"].union(body.pop("catch-post"))
    body["catch-foot"] = rear.faces(">Z").workplane().hole(2)
    if index == 0:
        print_part(body["catch-foot"], "seat")
    # Separate full-length telescoping sleeves even in the retracted drawing.
    for j in range(4):
        r = 7.5 - j
        color["socket-plunger" + str(j)] = "steel"
        h = 20.5
        z = d["deck"] + 4 + j * (q["seat"] - 24.5) / 3
        body["socket-plunger" + str(j)] = (
            cq.Workplane("XY", origin=(0, -32, z)).circle(r).circle(r - 0.8).extrude(h)
        )
    assembly = cq.Assembly(name="B10-pick" if reverse else "B10")
    checked = {}
    for name, b in body.items():
        if name.startswith("turn-"):
            b = b.rotate(
                (0, 0, 0), (0, 1, 0), q["angle"] * 180 / 3.141592653589793
            ).translate((0, 0, d["deck"] + q["height"]))
        if name.startswith(("turn-", "tower-", "socket-", "catch-")) or (
            reverse
            and name in {"tool1-cup", "tool1-stem", "handoff-shaft", "handoff-tip"}
        ):
            assert b.val().isValid() and len(b.solids().vals()) == 1, name
            checked[name] = b.val()
        assembly.add(b, name=name, color=cq.Color(palette[color[name]]))
    for (i, a), (j, b) in combinations(checked.items(), 2):
        x, y = a.BoundingBox(), b.BoundingBox()
        if all(
            getattr(x, d + "min") < getattr(y, d + "max") - 1e-6
            and getattr(y, d + "min") < getattr(x, d + "max") - 1e-6
            for d in "xyz"
        ):
            assert a.intersect(b).Volume() < 1e-6, (i, j)
    if export:
        path = out / ("B10-grip.step" if index == 0 else "B10-land.step")
        if reverse:
            path = out / ("B10-contact.step" if index == 0 else "B10-support.step")
        assembly.export(str(path))
        count = len(cq.importers.importStep(str(path)).solids().vals())
        assert count == len(body), (count, len(body))
        files.append(path.name)
    print(pose, len(checked), "checked parts", len(body), "assembly solids")


if reverse:
    files.append("reactions.csv")
    build(0, 4, True)
    build(1, 30, True)
    build(2, 33)
    with (out / "guards.csv").open("w", newline="") as w:
        table = csv.writer(w)
        table.writerow(["index", "stop if", "hold"])
        for g in motion["guards"]:
            table.writerow([g["index"], g["fault"], g["hold"]])
else:
    build(0, 2, True)
    build(1, 134)
    build(2, 137, True)
with (out / "travel.csv").open("w", newline="") as w:
    table = csv.writer(w)
    table.writerow(
        [
            "index",
            "paper",
            "axis Z",
            "turn radians",
            "front seat Z",
            "probe Y",
            "probe Z",
        ]
        + (
            [
                "upper Y",
                "upper Z",
                "front vacuum",
                "upper vacuum",
                "rear vacuum",
                "side lock",
                "probe loaded",
            ]
            if reverse
            else []
        )
        + [
            str(j) + " " + pin + " " + axis
            for j in range(4)
            for pin in ("minus", "plus")
            for axis in "XYZ"
        ]
    )
    for i, q in enumerate(nodes):
        t = q["drive"]
        table.writerow(
            [
                i + motion["start"] if reverse else i,
                t["k"],
                q["height"],
                q["angle"],
                q["seat"],
                t["ballY"],
                t["ballZ"],
            ]
            + (
                [t["y"], t["z"]]
                + [
                    int(motion["supports"][i][key])
                    for key in ("front", "upper", "rear", "sides", "probe")
                ]
                if reverse
                else []
            )
            + [point[axis] for h in q["hands"] for point in h["ends"] for axis in "xyz"]
        )
target = root / "public/line" / ("B10-pick.zip" if reverse else "B10.zip")
with ZipFile(out / "B10.zip", "w", compression=ZIP_DEFLATED, compresslevel=9) as z:
    for name in files:
        z.write(out / name, name)
    if reverse:
        z.write(root / "specs/REVERSE.md", "REVERSE.md")
    for name in ["specs/TURNOVER.md", "LICENSE"]:
        z.write(root / name, name.split("/")[-1])
(out / "B10.zip").replace(target)
