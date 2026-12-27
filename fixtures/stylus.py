"""A02. Rounded marking pin captured between a shouldered shoe and a hard stop."""

import json

import cadquery as cq
import trimesh

from pickup import a, d, out, solid, tube, verify


def parts():
    spec = json.loads((out / "A02-report.json").read_text())["stylus"]
    z = spec["shoe"]
    r = spec["radius"]
    x, y, h = d["plate"]
    gap = d["capZ"] - z - h
    assert (z, r, gap) == (32, 2.5, 17)
    holes = [(-a, 0), (a, 0)]
    shoe = (
        solid(x, y, h, z)
        .edges("|Z")
        .fillet(3)
        .faces(">Z")
        .workplane()
        .cboreHole(2 * r + 0.2, 10.2, 2)
        .faces("<Z")
        .workplane()
        .pushPoints(holes)
        .cboreHole(3.4, 6.2, 3.2)
    )
    pin = (
        cq.Workplane("XZ")
        .moveTo(0, 0)
        .radiusArc((r, r), -r)
        .lineTo(r, z + h - 2)
        .lineTo(5, z + h - 2)
        .lineTo(5, z + h)
        .lineTo(0, z + h)
        .close()
        .revolve(360, (0, 0), (0, 1))
    )
    # Exact lower hemisphere and straight shaft below the shoulder.
    from math import pi

    assert abs(pin.val().Volume() - pi * (r * r * (z + h - 2 - r / 3) + 50)) < 1e-5
    cap = (
        solid(x, y, h, d["capZ"])
        .edges("|Z")
        .fillet(3)
        .faces("<Z")
        .workplane()
        .pushPoints(holes)
        .hole(3)
    )
    stop = cq.Workplane("XY", origin=(0, 0, z + h)).circle(5).extrude(gap)
    items = {"shoe": shoe, "pin": pin, "cap": cap, "stop": stop}
    for k, (u, _) in enumerate(holes):
        items[f"spacer{k}"] = tube(u, 0, z + h, gap, 4, 1.7)
        items[f"screw{k}"] = (
            cq.Workplane("XY", origin=(u, 0, z + 0.2))
            .circle(2.75)
            .extrude(3)
            .faces(">Z")
            .workplane(centerOption="CenterOfMass")
            .circle(1.5)
            .extrude(25)
        )
    verify(items)
    return items


def export_press():
    items = parts()
    assembly = cq.Assembly(name="A02")
    for name, body in items.items():
        assembly.add(
            body, name=name, color=cq.Color("orange" if name == "shoe" else "steelblue")
        )
    path = out / "A02.step"
    assembly.export(str(path))
    back = cq.importers.importStep(str(path)).solids().vals()
    assert len(back) == len(items) and all(s.isValid() for s in back)
    stl = out / "A02-shoe.stl"
    body = items["shoe"]
    body.translate((0, 0, -32)).val().exportStl(
        str(stl), tolerance=0.01, angularTolerance=0.08
    )
    mesh = trimesh.load_mesh(stl)
    assert (
        mesh.is_volume
        and mesh.body_count == 1
        and max(abs(mesh.extents - d["plate"])) < 0.001
    )
    assert abs(mesh.volume / body.val().Volume() - 1) < 0.001
    print("A02 solids", len(items), "shoe volume", mesh.volume)
    return items


if __name__ == "__main__":
    export_press()
