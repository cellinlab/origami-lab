"""Re-fit the 150 mm sheet. No automatic replacement of published playback."""

from hashlib import sha256
from pathlib import Path
import os
import subprocess
import sys
import sysconfig

import numpy as np

base = Path(".work/rolling")
base.mkdir(parents=True, exist_ok=True)
guide = Path(".work/physics/guide.bin").read_bytes()
seed = Path("public/physics/crane-071.bin").read_bytes()
if (
    sha256(guide).hexdigest()
    != "d34681b8656062e0c964b717868b388534c134d24c2a1b15342b15070a6af21e"
    or sha256(seed).hexdigest()
    != "0e57908d39012f947c68529a40b67d181e10940d947ac22836884816c50be06a"
):
    raise ValueError(
        "This schedule is specific to the reference crease graph and sampling grid"
    )

n, m, z = (int(x) for x in np.frombuffer(guide, "<u4", 3))
frames = np.frombuffer(
    guide, np.dtype([("t", "<f8"), ("x", "<f8", (n, 3))]), offset=12 + 12 * m
)
target = np.stack(
    [frames["x"], np.repeat(frames["x"][0][None, ...], z, axis=0)], axis=1
)


def load(path):
    return np.fromfile(path, "<f8").reshape(z, 2, n, 3)


def pack(path):
    x = load(path)
    if not np.isfinite(x).all() or (x[:, 1, :, 2] != 0).any():
        raise ValueError("Invalid dual coordinates")
    # The original stream supplies timestamps. Store all world positions in
    # Float32, but preserve Float64 on the square boundary for the atlas audit.
    a = np.empty(len(x), dtype=[("x", "<f4", (n, 3)), ("u", "<f8", (n, 2))])
    a["x"], a["u"] = x[:, 0], x[:, 1, :, :2]
    a.tofile(base / "rolling.bin")
    print(sha256(a.tobytes()).hexdigest(), "rolling.bin")


def solve():
    site = Path(sysconfig.get_paths()["purelib"])
    eigen = os.getenv("EIGEN_INCLUDE_DIR", site / "cmeel.prefix/include/eigen3")
    binary = base / "fit"

    def compile_solver(source, binary):
        flags = [
            os.getenv("CXX", "c++"),
            "-DNDEBUG",
            "-std=c++20",
            "-Iphysics",
            "-O3",
            "-pthread",
            "-I" + str(eigen),
            source,
            "-o",
            binary,
        ]
        subprocess.run(flags, check=True)

    compile_solver("physics/rolling/solve.cpp", binary)
    filter_bin = base / "filter"
    compile_solver("physics/rolling/filter.cpp", filter_bin)

    def run(*args):
        print(*args, flush=True)
        subprocess.run([binary, *args], check=True)

    source = base / "seed"
    run("start", source)
    for phase, span in enumerate((4, 4, 3), 1):
        a = load(source)
        q = a.copy()
        delta = a - target
        r = np.arange(-span, span + 1)
        w = np.exp(-2 * (r / span) ** 2)
        for i in np.flatnonzero(frames["t"] >= 8.6):
            q[i] = target[i] + np.average(
                delta[np.clip(i + r, 0, z - 1)], axis=0, weights=w
            )
        anchor = base / "smoothed"
        q.tofile(anchor)
        out = base / f"pass-{phase}"
        run(str(phase), out, source, anchor)
        source = out
    run("advance", base / "local", source)
    run("finish", base / "optimized", base / "local")
    subprocess.run([filter_bin, base / "optimized", base / "protected"], check=True)
    pack(base / "protected")


if __name__ == "__main__":
    if sys.byteorder != "little":
        raise RuntimeError("The fit requires a little-endian host")
    solve()
