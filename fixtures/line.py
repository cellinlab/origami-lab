"""Generate the desktop cell at the B pickup inspection stop after node scripts/line.ts."""

import csv
import json
from zipfile import ZIP_DEFLATED, ZipFile

import cadquery as cq
from bench import export_bench
from stylus import export_press
from leaf import read_inputs, mounted
import gather
import preform
import bridge as installed
import nip
import rod
from pickup import assemble, components, d, out, root, verify

palette = {
    "ivory": "ivory",
    "slate": "darkslategray",
    "orange": "orange",
    "steel": "lightgray",
    "teal": "teal",
    "charcoal": "gray",
    "light": "white",
    "dark": "black",
}


def layout():
    press = export_press()
    stage = rod.pose()
    parts = json.loads((out / "layout.json").read_text())
    machine = cq.Assembly(name="OrigamiLab")
    rows = []

    def insert(name, p, shade):
        assert p.val().isValid() and p.val().Volume() > 0, name
        machine.add(p, name=name, color=cq.Color(palette[shade]))
        bb = p.val().BoundingBox()
        rows.append(
            [
                name,
                *(
                    round(v, 3)
                    for v in [bb.xmin, bb.ymin, bb.zmin, bb.xlen, bb.ylen, bb.zlen]
                ),
            ]
        )

    for p in parts:
        x, y, z = p["center"]
        w, l, h = p["size"]
        kind = p["shape"]
        if p["group"] == "tool0" and not p["id"].endswith("quill"):
            if kind == "stylus":
                for name, body in press.items():
                    insert(
                        "A02-" + name,
                        body.translate((x, y, z - h / 2)),
                        "orange"
                        if name == "shoe"
                        else "teal"
                        if name in ("cap", "stop")
                        else "steel",
                    )
            continue
        if p["group"] == "tool1" and not p["id"].endswith("quill"):
            if kind == "plate":
                for name, body in components(0).items():
                    insert(
                        "B09-" + name,
                        rod.lip(stage["seated"])
                        if name == "cup"
                        else body.translate(
                            (x, y, z - d["plateZ"] - d["plate"][2] / 2)
                        ),
                        "orange"
                        if name == "shoe"
                        else "teal"
                        if name == "cap"
                        else "steel",
                    )
            continue
        if kind == "round":
            body = cq.Workplane("XY").circle(w / 2).extrude(h / 2, both=True)
        elif kind == "wheel":
            body = cq.Workplane("XZ").circle(w / 2).extrude(l / 2, both=True)
        else:
            body = cq.Workplane("XY").box(w, l, h)
        insert(p["id"].replace(",", "_"), body.translate((x, y, z)), p["paint"])
    poses, leaf = read_inputs()
    for name, body, color in mounted(poses[0]["parts"], leaf):
        shade = next(key for key, value in palette.items() if value == color)
        insert(name, body, shade)
    for name, body, color in gather.mounted(
        next(q for q in gather.layouts() if q["t"] == 27)["parts"]
    ):
        insert(name, body, color)
    for name, body, color in preform.mounted(stage["support"]):
        insert(name, body, color)
    for name, body, color in rod.installed(stage, rod.carriage(rod.data()["fixture"])):
        insert(name, body, color)
    orient = installed.layouts()[0]
    assert orient["i"] == stage["i"]
    for name, body, color in installed.mounted(orient["parts"]):
        insert(name, body, color)
    for name, body, color in installed.take_parts(orient["take"]):
        insert(name, body, color)
    for name, body, color in nip.mounted(nip.positions()[0]["tool"]):
        insert(name, body, color)
    dst = out / "Line-01.step"
    machine.export(str(dst))
    back = cq.importers.importStep(str(dst))
    assert len(back.solids().vals()) == len(rows)
    assert all(s.isValid() for s in back.solids().vals())
    with (out / "envelopes-mm.csv").open("w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["part", "Xmin", "Ymin", "Zmin", "width", "depth", "height"])
        w.writerows(rows)
    print("STEP solids", len(rows))


def package():
    for dy in (-d["offset"], 0, d["offset"]):
        verify(components(dy))
    assemble()
    gather.package()
    stages = rod.package()
    preform.package(stages)
    export_bench()
    layout()
    installed.package(palette)
    files = [
        out / name
        for name in [
            "Line-01.step",
            *preform.files,
            *installed.files,
            "A04-layout.json",
            "A04-travel.csv",
            "A04-report.json",
            "A04-skin.json",
            "A04-bridge.stl",
            "A04-seat.stl",
            "A03-cycle.json",
            "A03-travel.csv",
            "A03-report.json",
            "A03-layout.json",
            "A02.step",
            "A02-shoe.stl",
            "A02-map.svg",
            "A02-paths.csv",
            "A02-report.json",
            "B09.step",
            "B09-bench.step",
            "B09-fit.stl",
            "B09-shoe.stl",
            "B09-cover.stl",
            "B09-base.stl",
            "B09-gasket.dxf",
            "envelopes-mm.csv",
            "cycle.json",
            "layout.json",
        ]
    ]
    files.extend(stages)
    files.extend(
        root / name
        for name in [
            "fixtures/parts.csv",
            "specs/LINE.md",
            "specs/PREFORM.md",
            "specs/BRIDGE.md",
            "specs/CLOSING.md",
            "specs/NIP.md",
            "specs/TAKE.md",
            "specs/SCORE.md",
            "specs/FOLDING.md",
            "specs/COLLAPSE.md",
            "src/line/dimensions.json",
            "src/line/deflection.json",
            "LICENSE",
        ]
    )
    dst = root / "public/line/Line-01.zip"
    dst.parent.mkdir(exist_ok=True, parents=True)
    with ZipFile(dst, "w", compression=ZIP_DEFLATED, compresslevel=9) as archive:
        for file in files:
            archive.write(file, file.name)
    with ZipFile(dst) as archive:
        assert archive.testzip() is None and len(archive.filelist) == len(files)
    print(dst.name, len(files), "files")


if __name__ == "__main__":
    package()
