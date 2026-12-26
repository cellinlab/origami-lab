"""Refit a fixed material neighborhood of sharp folds in each solid trajectory."""

import argparse
import os
import subprocess
import sysconfig
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

root = Path(".work/fan")
binary = root / "solve"
counts = {9: 121, 17: 127}


def source(step, k):
    return root / "input" / str(step) / "decoded" / f"{k}.bin"


def pose(step, k):
    return read(source(step, k))


def read(path):
    with path.open("rb") as file:
        n, m = np.fromfile(file, "<i4", 2)
        faces = np.fromfile(file, "<i4", m * 3).reshape(-1, 3)
        data = np.fromfile(file, "<f8").reshape(4, n, 3)
    return faces, data


def norm(a):
    return np.linalg.norm(a, axis=-1)


def hinges(faces):
    pending = {}
    pairs = []
    for j, (a, b, c) in enumerate(faces):
        for r, s, u in ((a, b, c), (b, c, a), (c, a, b)):
            if (s, r) in pending:
                i, v = pending.pop((s, r))
                pairs.append([i, j, r, s, u, v])
            else:
                pending[(r, s)] = (j, u)
    return np.asarray(pairs)


def angle(faces, x, h):
    i, j, k = faces.T
    n = np.cross(x[j] - x[i], x[k] - x[i])
    n /= norm(n)[:, None]
    return np.rad2deg(np.arccos(np.clip((n[h[:, 0]] * n[h[:, 1]]).sum(1), -1, 1)))


def mask(step):
    # Selection uses every third pose to find a single material region.
    # Verification later uses all poses and every intervening time span.
    f, (u, _, _, _) = pose(step, 0)
    h = hinges(f)
    positions = [pose(step, k)[1][2:] for k in range(0, counts[step], 3)]
    degrees = np.max([angle(f, y, h) for y, _ in positions], axis=0)
    ratio = np.max([norm(d) for _, d in positions], axis=0) / 0.0355
    turns, stretch, rings = (109, 2.29, 2) if step == 9 else (114, 2.45, 1)
    active = ratio >= stretch
    active[h[degrees >= turns, 2:].flatten()] = True
    for _ in range(rings):
        active[f[active[f].any(1)].flatten()] = True

    return protect(step, f, u, active)


def protect(step, f, u, active):
    # Four corners, moving section and the measured beak and neck axes.
    active[[10, 30, 64, 126, 46]] = False
    if step == 17:
        p = u[f, :2]
        inverse = np.linalg.inv(p[:, 1:] - p[:, :1])
        for i in [50, 75, 90, 100]:
            w = np.einsum("ij,ijk->ik", [-i, 0] - p[:, 0], inverse)
            active[f[np.c_[1 - w.sum(1), w].min(1) >= -1e-9].flatten()] = False
    return np.flatnonzero(active)


def fit(job):
    step, k = job
    folder = root / "fitted" / str(step)
    with (folder / f"{k}.log").open("w") as log:
        subprocess.run(
            [binary, source(step, k), root / f"{step}.ids", folder / f"{k}.bin"],
            stdout=log,
            check=True,
        )


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--workers", type=int, default=6)
    options = cli.parse_args()
    subprocess.run(["node", "physics/fan/pack.ts", "--input"], check=True)
    compile_solver(binary)
    run(options.workers)


def compile_solver(binary):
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
            "physics/fan/solve.cpp",
            "-o",
            binary,
        ],
        check=True,
    )


def run(workers):
    jobs = []
    for step, count in counts.items():
        (root / "fitted" / str(step)).mkdir(exist_ok=True, parents=True)
        ids = mask(step)
        print(step, len(ids), "adjustable nodes")
        np.savetxt(root / f"{step}.ids", ids, fmt="%d")
        jobs.extend((step, k) for k in range(count))
    with ThreadPoolExecutor(workers) as pool:
        list(pool.map(fit, jobs))
    subprocess.run(["node", "physics/fan/pack.ts"], check=True)


if __name__ == "__main__":
    main()
