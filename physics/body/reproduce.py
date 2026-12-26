"""Run from the repository root. Writes candidates only, never the web files."""

import argparse
import os
import subprocess
import sysconfig
from pathlib import Path

from grid import grid, handles, refine

root = Path(".work/body")
root.mkdir(exist_ok=True, parents=True)
binary = root / "fit"


def compile_solver():
    site = Path(sysconfig.get_paths()["purelib"])
    eigen = os.getenv("EIGEN_INCLUDE_DIR", site / "cmeel.prefix/include/eigen3")
    subprocess.run(
        [
            os.getenv("CXX", "c++"),
            "-std=c++20",
            "-O3",
            "-DNDEBUG",
            "-Iphysics",
            f"-I{eigen}",
            "physics/body/solve.cpp",
            "-o",
            binary,
        ],
        check=True,
    )


def build(step):
    petal = step == 9
    frame = 725 if petal else 1156
    folder = root / str(step)
    folder.mkdir(exist_ok=True)
    reference = folder / "flat.bin"
    grid(frame, reference)
    current = reference

    def solve(phase, reach=0):
        nonlocal current
        candidate = folder / (phase + ".bin")
        print(step, phase, flush=True)
        with (folder / (phase + ".log")).open("w") as out:
            subprocess.run(
                [binary, reference, current, phase, str(reach), candidate],
                stdout=out,
                check=True,
            )
        current = candidate

    def split(label, cut, limit, biased=False):
        nonlocal current, reference
        reference = folder / (label + ".bin")
        refine(current, reference, cut, limit, biased)
        current = reference

    for phase in ["open", "slide", "thicken"]:
        solve(phase)
    solve("spread", 1.92)
    if petal:
        split("junctions", 0.99, 1.8, True)
        solve("relax", 1.8)
    solve("contact", 1.6 if petal else 2.0)
    if petal:
        split("edges", 1.012, 1.42)
        solve("refine", 1.3)
    else:
        split("edges", 0.94, 2.4)
        solve("refine", 2.3)
        split("tips", 0.973, 2.13)
    solve("cover", 1.28 if petal else 2.0)
    solve("bend", 1.6 if petal else 1.9)
    solve("smooth", 1.50 if petal else 2.0)
    if not petal:
        solve("restore", 1.9)
    # Restart the mesh-quality and tether references after each pass.
    # The seed field still identifies each parent triangle.
    passes = (
        [("bulk", 1.65), ("polish", 1.7), ("shear", 1.7)]
        if petal
        else [("guided", 2.0)]
    )
    for phase, limit in passes:
        reference = current
        solve(phase, limit)
    reference = folder / "handles.bin"
    handles(frame, current, reference)
    solve("move", 1.70 if petal else 2.0)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--step", type=int, choices=(9, 17))
    args = parser.parse_args()
    compile_solver()
    for step in [args.step] if args.step else [9, 17]:
        build(step)
