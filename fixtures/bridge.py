"""Integrated B10 rotary bridge and rear receiving fork, dimensions in mm."""

import csv
import json
from zipfile import ZIP_DEFLATED, ZipFile

import cadquery as cq
import trimesh
from pickup import out, root, verify, components, tube
import rod
import preform
import nip

files = [
    "B10-layout.json",
    "B10-travel.csv",
    "B10-report.json",
    "B09-close-layout.json",
    "B09-close.csv",
    *nip.files,
    "B10-sleeve-fit.stl",
    "B11-bore-fit.stl",
    "B10-bushing.stl",
    "C12-riser.stl",
    "C12-loads.json",
]


def layouts():
    return json.loads((out / files[0]).read_text())


def bushing():
    # Local Y of the guide hole is offset from the carriage by 0.5.
    slot = cq.Workplane("YZ").center(0.5, 0).slot2D(4.7, 3.4).extrude(6, both=True)
    return cq.Workplane("XY").box(8, 11, 6).edges("|X").fillet(0.5).cut(slot)


def spine(length, bore):
    return (
        cq.Workplane("XY")
        .box(6, length, 12)
        .cut(cq.Workplane("XZ").circle(bore / 2).extrude(length / 2 + 1, both=True))
    )


def riser():
    return (
        cq.Workplane("XY")
        .box(14, 14, 62)
        .edges("|Z")
        .fillet(1.5)
        .faces(">Z")
        .workplane()
        .hole(4.4)
    )


def take_parts(parts):
    # Keep the B10 bushing and offset guide geometry, with a separate
    # name space in the combined machine. Bores run along world Z.
    bodies = mounted([{**p, "id": p["id"].removeprefix("take-")} for p in parts])
    for name, body, color in bodies:
        yield "take-" + name, body, color


def mounted(parts):
    group = {}
    colors = {}
    for p in parts:
        y = p["center"][1]
        name = p["id"]
        w, l, h = p["size"]
        if name.startswith("turn-") and "bearing" in name:
            shape = bushing()
        elif name.startswith("leg"):
            assert (w, l, h) == (14, 14, 62)
            shape = riser()
        elif name == "apron":
            shape = (
                cq.Workplane("XY")
                .box(w, l, h)
                .faces(">Z")
                .workplane()
                .pushPoints([(a * 132, b - y) for a in [-1, 1] for b in [-159, -362]])
                .hole(4.4)
            )
        elif name.startswith("way"):
            shape = (
                cq.Workplane("XY")
                .box(w, l, h)
                .faces(">Z")
                .workplane()
                .pushPoints([(0, b - y) for b in [-159, -362]])
                .cboreHole(4.4, 8, 5)
            )
        elif name == "fork-cassette":
            shape = spine(l, 4.1)
        elif name == "fork-stem0":
            # Nominal metal guide. The printed coupon has a looser bore.
            shape = tube(0, 0, -h / 2, h, 4, 3.01)
        elif name == "fork-piston":
            # In CAD the tube extends inside the guide. The checker
            # only needs its exposed envelope above the guide.
            shape = tube(0, 0, h / 2 - 15.7, 15.7, 3, 1.5)
        elif name == "fork-cross0":
            shape = (
                cq.Workplane("XY")
                .box(w, l, h)
                .cut(
                    cq.Workplane("XY").center(-14, 0).circle(1.5).extrude(3, both=True)
                )
            )
        elif name == "socket-cup":
            shape = tube(0, 0, -h / 2, h, 4, 1.5)
        elif p["shape"] == "bolt":
            shape = cq.Workplane("YZ").circle(h / 2).extrude(w / 2, both=True)
        elif p["shape"] == "round":
            shape = cq.Workplane("XY").circle(w / 2).extrude(h / 2, both=True)
        elif p["shape"] == "wheel":
            shape = cq.Workplane("XZ").circle(w / 2).extrude(l / 2, both=True)
        elif p["shape"] == "ball":
            shape = cq.Workplane("XY").sphere(w / 2)
        else:
            shape = cq.Workplane("XY").box(w, l, h)
            if name.startswith("arch-foot"):
                shape = (
                    shape.edges("|Z")
                    .fillet(1)
                    .faces(">Z")
                    .workplane()
                    .pushPoints([(0, -10.5), (0, 10.5)])
                    .hole(3.4)
                )
        group[name] = shape.translate(tuple(p["center"]))
        colors[name] = p["paint"]
    for i in range(4 if "turn-0-rod0" in group else 0):
        for j in range(2):
            rod, stem, pad = [f"turn-{i}-{k}{j}" for k in ("rod", "stem", "pad")]
            group[rod] = group[rod].union(group.pop(stem)).union(group.pop(pad))
    for name, body in group.items():
        yield name, body, colors[name]


def package(palette):
    stand = riser().translate((0, 0, 31)).val()
    stand.exportStl(str(out / "C12-riser.stl"), tolerance=0.01, angularTolerance=0.06)
    stl = trimesh.load_mesh(out / "C12-riser.stl")
    assert stl.is_volume and stl.body_count == 1
    assert abs(stl.volume / stand.Volume() - 1) < 0.001
    assert not stand.isInside((2.1, 0, 31)) and stand.isInside((2.3, 0, 31))
    assert not stand.isInside((0, 0, 1)) and not stand.isInside((0, 0, 61))

    coupon = spine(22, 4.4).rotate((0, 0, 0), (1, 0, 0), 90).translate((0, 0, 11)).val()
    coupon.exportStl(
        str(out / "B11-bore-fit.stl"), tolerance=0.01, angularTolerance=0.07
    )
    fit = trimesh.load_mesh(out / "B11-bore-fit.stl")
    assert (
        fit.is_volume
        and fit.body_count == 1
        and abs(fit.volume / coupon.Volume() - 1) < 0.001
    )
    assert coupon.isInside((2.5, 0, 10)) and not coupon.isInside((2.1, 0, 10))
    sample = tube(0, 0, 0, 15.7, 4, 3.2).val()
    sample.exportStl(
        str(out / "B10-sleeve-fit.stl"), tolerance=0.01, angularTolerance=0.07
    )
    fit = trimesh.load_mesh(out / "B10-sleeve-fit.stl")
    assert (
        fit.is_volume
        and fit.body_count == 1
        and abs(fit.volume / sample.Volume() - 1) < 0.001
    )
    assert not sample.isInside((3.1, 0, 8)) and sample.isInside((3.5, 0, 8))
    guide = bushing().val()
    assert not guide.isInside((0, 0.5, 0)) and guide.isInside((0, -4, 0))
    guide = guide.rotate((0, 0, 0), (0, 1, 0), 90).translate((0, 0, 4))
    guide.exportStl(str(out / "B10-bushing.stl"), tolerance=0.01, angularTolerance=0.07)
    stl = trimesh.load_mesh(out / "B10-bushing.stl")
    assert (
        stl.is_volume
        and stl.body_count == 1
        and abs(stl.volume / guide.Volume() - 1) < 0.001
    )
    with (out / "B10-travel.csv").open() as f:
        trace = list(csv.DictReader(f))
    bundle = [out / name for name in files]
    bundle.extend(nip.package(mounted, palette))
    with (out / "B09-close.csv").open() as f:
        close = list(csv.DictReader(f))
    end = json.loads((out / "B09-close-layout.json").read_text())
    assert len(close) == end["i"] + 1 == 383
    for q in [*layouts(), end]:
        i = q["i"]
        row = close[i] if q is end else trace[i]
        assert float(row["angle_rad"]) in (0, 3.141592653589793)
        for p in q["parts"]:
            for label, center in zip("XYZ", p["center"]):
                key = p["id"] + "-" + label
                if key in row:
                    assert float(row[key]) == center
        group = list(mounted(q["parts"]))
        assert len(group) == 45
        if "carrier" in q:
            group.extend(mounted(q["carrier"]))
        shapes = {k: b for k, b, _ in group}
        stem = shapes["fork-stem0"].val().BoundingBox()
        shaft = shapes["fork-piston"].val().BoundingBox()
        assert abs(stem.zmax - shaft.zmin - 3.7 - float(row.get("drop", 0))) < 1e-6
        assert shaft.zmin > stem.zmin and shaft.zmax > stem.zmax
        if "take" in q and "carrier" in q:
            group.extend(take_parts(q["take"]))
        if "sideTools" in q:
            group.extend(preform.mounted(q["sideTools"]))
        if "tools" in q:
            # Free lip envelopes at insertion and handoff. The A04 boot
            # remains parked and has its own drawing in the main line.
            tools = q["tools"]
            v = tools["pose"]
            group.extend(rod.installed(tools, rod.carriage(rod.data()["fixture"])))
            for name, body in components(0).items():
                group.append(
                    (
                        "upper-" + name,
                        body.translate((0, v["y"], v["z"])),
                        "teal" if name == "cup" else "steel",
                    )
                )
        verify({k: b for k, b, _ in group})
        stage = cq.Assembly(name="B10-installed")
        for name, body, shade in group:
            stage.add(body, name=name, color=cq.Color(palette[shade]))
        path = out / ("B09-close.step" if q is end else "B10-%03d.step" % i)
        stage.export(str(path))
        solids = cq.importers.importStep(str(path)).solids().vals()
        assert len(solids) == len(group) and all(s.isValid() for s in solids)
        bundle.append(path)
        print(path.name, len(solids))
    bundle.extend(
        [
            root / "fixtures/parts.csv",
            root / "specs/BRIDGE.md",
            root / "specs/TAKE.md",
            root / "specs/CLOSING.md",
            root / "specs/NIP.md",
            root / "src/line/deflection.json",
            root / "LICENSE",
        ]
    )
    with ZipFile(root / "public/line/B10-installed.zip", "w", ZIP_DEFLATED) as target:
        for p in bundle:
            target.write(p, p.name)
    with ZipFile(root / "public/line/B10-installed.zip") as target:
        assert target.testzip() is None and len(target.namelist()) == len(bundle)
