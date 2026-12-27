"""Shared B09 split socket, rod, contact boot and installed stages."""

import json
import cadquery as cq
import trimesh
from pickup import d, verify, tube, components, out
import gather
import preform


def cradle(cfg=None):
    cfg = cfg or {}
    blank = (
        cq.Workplane("XY").box(20, 24, cfg.get("clampHeight", 24)).edges("|X").fillet(2)
    )
    # Split so that both halves are printable with the outside flat.
    bore = cq.Workplane("XZ").circle(cfg.get("sleeve", 10) / 2).extrude(14, both=True)
    drilled = blank.cut(bore).cut(cq.Workplane("XY").box(0.5, 30, 30))
    bolt = cfg.get("bolt", 8.6)
    for y in (-6, 6):
        for z in (-bolt, bolt):
            drill = cq.Workplane("YZ", origin=(-12, y, z)).circle(1.7).extrude(24)
            drilled = drilled.cut(drill)
    halves = sorted(drilled.solids().vals(), key=lambda p: p.Center().x)
    assert len(halves) == 2
    return [cq.Workplane(obj=p) for p in halves]


def probe(cfg):
    r = cfg["sleeve"] / 2
    pin = (
        cq.Workplane("XZ", origin=(0, -12, 0))
        .circle(r)
        .circle(r - 1)
        .extrude(-(cfg["length"] - cfg["reach"] + 12))
    )
    stop = cfg["length"] - cfg["reach"]
    guide = (
        cq.Workplane("XZ", origin=(0, stop - 18, 0))
        .circle(r - 1)
        .circle(2.025)
        .extrude(-18)
    )
    shaft = (
        cq.Workplane("XZ", origin=(0, stop - 18, 0))
        .circle(2)
        .extrude(-(cfg["reach"] + 18 - 0.85))
    )
    nose = (
        cq.Workplane("XY", origin=(0, cfg["length"], 0))
        .sphere(cfg["nose"])
        .cut(
            cq.Workplane("XZ", origin=(0, cfg["length"] - 0.85, 0)).circle(2).extrude(4)
        )
    )
    return {"Sleeve": pin, "Insert": guide, "Rod": shaft, "Pad": nose}


def carriage(cfg):
    a, b = cradle(cfg)
    local = {"JawL": a, "JawR": b, **probe(cfg)}
    slide = (
        cq.Workplane("XY")
        .box(5, 24, cfg.get("clampHeight", 24))
        .translate((-12.5, 0, 0))
    )
    for i in (-1, 1):
        for j in (-1, 1):
            bore = (
                cq.Workplane("YZ", origin=(-16, i * 6, j * cfg.get("bolt", 8.6)))
                .circle(1.5)
                .extrude(6)
            )
            slide = slide.cut(bore)
            screw = (
                cq.Workplane("YZ", origin=(-14, i * 6, j * cfg.get("bolt", 8.6)))
                .circle(1.5)
                .extrude(24)
            )
            local[f"Bolt{i}_{j}"] = screw.union(
                cq.Workplane("YZ", origin=(10, i * 6, j * cfg.get("bolt", 8.6)))
                .circle(2.75)
                .extrude(3)
            )
    local["Saddle"] = slide
    verify(local)
    return local


def lip(q):
    origin = (0, q["upper"]["y"], q["upper"]["z"] + d["deck"])
    rim = cq.Plane(origin, (1, 0, 0), (0, q["ny"], q["nz"]))
    neck = cq.Plane((0, q["y"], q["z"] + d["deck"] + 8), (1, 0, 0), (0, 0, 1))

    def loft(r, s):
        wires = [
            cq.Workplane(pl).circle(radius).val()
            for pl, radius in ((rim, r), (neck, s))
        ]
        return cq.Workplane(obj=cq.Solid.makeLoft(wires))

    return loft(4, 2.9).cut(loft(3.6, 1.5))


def data():
    return json.loads((out / "B09-installed.json").read_text())


def pose():
    info = data()
    return next(q for q in info["stations"] if q["i"] == info["exchangeAt"])


def installed(q, local):
    v = q["pose"]
    y = next(p["center"][1] for p in q["probe"] if p["id"] == "handoff-clamp")
    for p in q["probe"]:
        if p["id"].split("-")[-1] in ("extension", "track", "slide", "column", "motor"):
            yield (
                p["id"],
                cq.Workplane("XY").box(*p["size"]).translate(tuple(p["center"])),
                p["paint"],
            )
    for name, body in local.items():
        yield (
            "probe-" + name,
            body.translate((0, y, v["ballZ"])),
            "orange"
            if name.startswith("Jaw")
            else "teal"
            if name == "Pad"
            else "steel",
        )
    if "lower" in q:
        yield "A04-boot", tube(0, -32, 68.5, q["lower"]["z"] - 68.5, 4, 1.5), "teal"


def package():
    info = data()
    local = carriage(info["fixture"])
    mesh = out / "B09-12-clamp.stl"
    half = cradle(info["fixture"])[0].rotate((0, 0, 0), (0, 1, 0), -90).val()
    half.translate(cq.Vector(0, 0, -half.BoundingBox().zmin)).exportStl(
        str(mesh), tolerance=0.01, angularTolerance=0.08
    )
    check = trimesh.load_mesh(mesh)
    assert (
        check.is_volume
        and check.body_count == 1
        and abs(check.volume / half.Volume() - 1) < 0.001
    )
    result = []
    for q in info["stations"]:
        v = q["pose"]
        items = (
            list(installed(q, local))
            + list(gather.mounted(info["receiver"]))
            + list(preform.mounted(q["support"]))
        )
        for name, part in components(0).items():
            shape = (
                lip(q["seated"])
                if name == "cup" and q["seated"]
                else part.translate((0, v["y"], v["z"]))
            )
            items.append(
                (
                    "upper-" + name,
                    shape,
                    "orange"
                    if name == "shoe"
                    else "teal"
                    if name == "cup"
                    else "steel",
                )
            )
        verify({name: p for name, p, _ in items})
        bench = cq.Assembly(name="B09Installed")
        for name, p, color in items:
            bench.add(
                p,
                name=name,
                color=cq.Color(
                    {
                        "steel": "lightgray",
                        "slate": "darkslategray",
                        "charcoal": "gray",
                    }.get(color, color)
                ),
            )
        dst = out / ("B09-%03d.step" % q["i"])
        bench.export(str(dst))
        back = cq.importers.importStep(str(dst)).solids().vals()
        assert len(back) == len(items) and all(p.isValid() for p in back)
        print(dst.name, len(back), "solids")
        result.append(dst)
    return result
