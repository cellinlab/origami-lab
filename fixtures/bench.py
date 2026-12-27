"""Separate benchtop B09 vacuum hold-down for a pre-folded square. Millimetres."""

import cadquery as cq
import trimesh
from pickup import components, d, out, solid, verify

# Gasket and top sheet are lightly clamped by six through screws.
bolts = [(x, y) for x in [-61, 61] for y in [-56, 0, 56]]
ports = [(x, y) for x in [-8, 0, 8] for y in [-25, -15, -5, 5]]


def blank(z, h):
    stock = solid(138, 130, h, z).edges("|Z").fillet(5)
    return stock.faces(">Z").workplane().pushPoints(bolts).hole(3.4)


def fixture():
    bed = blank(-12, 8)
    # Open pocket from Z -4 to -10, meeting the side passage at Y=14.
    bed = bed.cut(solid(32, 48, 7, -10).translate((0, -8, 0)).edges("|Z").fillet(4))
    duct = cq.Workplane("XZ", origin=(0, 10, -7)).circle(2).extrude(-56)
    bed = bed.cut(duct)
    gasket = blank(-4, 1).cut(
        solid(32, 48, 3, -5).translate((0, -8, 0)).edges("|Z").fillet(4)
    )
    cover = blank(-3, 3).faces(">Z").workplane().pushPoints(ports).hole(1.4)
    return {"base": bed, "seal": gasket, "cover": cover}


def export_bench():
    support = fixture()
    # Place the nozzle at the bottom of the air stroke. Do not model suction.
    parts = {
        **support,
        **{
            name: part.translate((0, d["pickY"], d["hover"]))
            for name, part in components(0).items()
        },
    }
    verify(parts)
    assembly = cq.Assembly(name="Bench")
    for name, p in parts.items():
        assembly.add(p, name=name)
    dst = out / "B09-bench.step"
    assembly.export(str(dst))
    bodies = cq.importers.importStep(str(dst)).solids().vals()
    assert len(bodies) == len(parts) and all(p.isValid() for p in bodies)
    # Confirm each drilling reaches the pocket and the outlet goes through.
    for x, y in ports:
        assert abs(x) + abs(y) + 1 < 150 / 2**1.5
        probe = cq.Workplane("XY", origin=(x, y, -7)).circle(0.69).extrude(8)
        for body in support.values():
            assert body.val().intersect(probe.val()).Volume() < 1e-7
    assert (
        support["base"]
        .val()
        .intersect(
            cq.Workplane("XZ", origin=(0, 10, -7)).circle(1.99).extrude(-56).val()
        )
        .Volume()
        < 1e-7
    )
    for name in ("base", "cover"):
        shape = support[name].val()
        dest = out / f"B09-{name}.stl"
        shape.translate(cq.Vector(0, 0, -shape.BoundingBox().zmin)).exportStl(
            str(dest), tolerance=0.015, angularTolerance=0.08
        )
        mesh = trimesh.load_mesh(dest)
        assert (
            mesh.is_volume
            and mesh.body_count == 1
            and abs(mesh.volume / shape.Volume() - 1) < 0.001
        )
    # Nominal gasket outline; cutter compensation depends on process.
    seal = support["seal"].section(-0.5)
    assert len(seal.wires().vals()) == 8
    cq.exporters.export(seal, str(out / "B09-gasket.dxf"))
    print("B09 standalone jig:", len(parts), "solids,", len(ports), "ports")


if __name__ == "__main__":
    export_bench()
