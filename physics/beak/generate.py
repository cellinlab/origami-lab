"""Regenerate the numerical step-17 correction from the original web path."""

import argparse
import os
import subprocess
import sys
import sysconfig
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "body"))
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "path"))
from crosscheck import unpack
from grid import guide, load, save, unit

root = Path(".work/beak")
output = root / "solution"
binary = root / "solve"
original = root / "original"


def pose(k):
    return load(original / f"{k}.bin")


def quantize(base, current):
    return base + np.round((current - base) * 2**27) / 2**27


def mark(f, u, distance):
    p = u[f, :2]
    mat = p[:, 1:] - p[:, :1]
    w = np.einsum("ij,ijk->ik", [-distance, 0] - p[:, 0], np.linalg.inv(mat))
    weights = np.c_[1 - w.sum(1), w]
    i = weights.min(1).argmax()
    assert weights[i].min() > -1e-9
    return f[i], weights[i]


def action(a, b, tgt, gain):
    ids, weights = a
    ii, jj = b
    k, w = np.unique(np.r_[ids, ii], return_inverse=True)
    vals = np.zeros(6)
    np.add.at(vals, w, np.r_[weights, -np.asarray(jj)])
    return (
        np.pad(k, (0, 6 - len(k))).astype("<i4").tobytes()
        + vals.tobytes()
        + np.array([*tgt, gain], "<f8").tobytes()
    )


def rotated(v, target):
    a = np.arctan2(v[1], -v[0]) * 180 / np.pi - target
    cs = np.cos(np.deg2rad(a))
    sn = np.sin(np.deg2rad(a))
    return [cs * v[0] - sn * v[1], cs * v[1] + sn * v[0], v[2]]


def gauge(f, u, y, b, margin):
    n = unit(np.cross(y[f[:, 1]] - y[f[:, 0]], y[f[:, 2]] - y[f[:, 0]]))
    length = np.ones(len(y)) * 10.0
    np.minimum.at(length, f, (n[:, None, :] * b[f]).sum(-1) / 0.0355)
    sel = (length < margin) & (u[:, 0] < -29)
    if np.any(length <= 0):
        raise ValueError("inverted normal")
    b[sel] *= (margin / length[sel])[:, None]


def steer(k):
    f, (u, _s, x, d) = pose(k)
    goal = guide["x"][1156]
    m = x[:176]
    points = m.copy()
    w = np.clip((-u[:176, 0] - 36) / 43, 0, 1)
    points += (goal - m) * w[:, None] * 0.5
    points[:, 2] = m[:, 2]
    points[30] = m[30] + (goal[30] - m[30]) * 1.1
    points[41] = m[41] + np.array([0.62, 1, 0])
    path = root / f"{k}.guide"
    with path.open("wb") as handle:
        points.tofile(handle)
        actions = []
        for i, j, target, weight in [(100, 90, -18, 5), (75, 50, 45, 0.08)]:
            a, b = mark(f, u, i), mark(f, u, j)
            axis = a[1] @ x[a[0]] - b[1] @ x[b[0]]
            actions.append(action(a, b, rotated(axis, target), weight))
        for i, weight in [(41, 0.3), (30, 3)]:
            actions.append(action(([i], [1.0]), ([0], [0.0]), points[i], weight))
        # Bias the near-contact at the inner flap away from the opposing
        # surface. CCD later tests the entire solid, not only this pair.
        a, b, c = x[[1381, 1360, 94]] - d[[1381, 1360, 94]]
        n = unit(np.cross(b - a, c - a))
        delta = (
            x[1165] - x[1381] - 0.02 * (x[1360] - x[1381]) - 0.045 * (x[94] - x[1381])
        )
        actions.append(
            action(
                ([1165], [1.0]),
                ([1381, 1360, 94], [0.935, 0.02, 0.045]),
                delta - n * 0.04,
                10,
            )
        )
        np.array([len(actions)], "<i4").tofile(handle)
        for line in actions:
            handle.write(line)
    temp = root / f"{k}.fit"
    with (root / f"{k}.log").open("w") as log:
        subprocess.run(
            [binary, original / f"{k}.bin", temp, path], stdout=log, check=True
        )
    _, (_, _, y, b) = load(temp)
    y = x + (y - x)
    b = d + (b - d)
    gauge(f, u, y, b, 1.009)
    return np.stack([y - x, b - d])


def blend(delta):
    shots = []
    for k in range(67, 127):
        f, (u, _, x, d) = pose(k)
        base = np.stack([x, d])
        if k < 96:
            shots.append(base)
            continue
        i = k - 96
        z = delta[i]
        if 0 < i < len(delta) - 1:
            z = (1 - 0.55) * z + 0.275 * (delta[i + 1] + delta[i - 1])
        y, b = base + ((i + 1) / 31) ** 1.15 * z
        gauge(f, u, y, b, 1.007)
        shots.append(quantize(base, np.stack([y, b])))
    return np.stack(shots)


def restore(k, shots):
    f, (u, s, x, d) = pose(k)
    base = np.stack([x, d])
    rate = min(1.0, (k - 78) / 10, (126 - k) / 12.0)
    w = np.exp(-0.5 * ((np.arange(67, 127) - k) / 6) ** 2)
    avg = np.einsum("i,ijkl->jkl", w / w.sum(), shots)
    row = shots[k - 67]
    # Leave the fitted endpoint intact. Other poses must recover the
    # material metric locally after smoothing the motion in time.
    pair = quantize(base, row + (avg - row) * rate)
    if k != 126:
        before = root / f"{k}.average"
        after = root / f"{k}.repaired"
        save(before, f, [u, s, *pair])
        with (root / f"{k}.repair.log").open("w") as log:
            subprocess.run([binary, before, after], stdout=log, check=True)
        pair = quantize(base, load(after)[1][2:])
    save(output / f"{k}.bin", f, [u, s, *pair])


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--workers", type=int, default=6)
    workers = cli.parse_args().workers
    site = Path(sysconfig.get_paths()["purelib"])
    eigen = os.getenv("EIGEN_INCLUDE_DIR", site / "cmeel.prefix/include/eigen3")
    output.mkdir(exist_ok=True, parents=True)
    original.mkdir(exist_ok=True)
    unpack(17, original)
    subprocess.run(
        [
            os.getenv("CXX", "c++"),
            "-std=c++20",
            "-O3",
            "-DNDEBUG",
            "-Iphysics",
            f"-I{eigen}",
            "physics/beak/solve.cpp",
            "-o",
            binary,
        ],
        check=True,
    )
    with ThreadPoolExecutor(workers) as pool:
        shots = blend(list(pool.map(steer, range(96, 127))))
        list(pool.map(lambda k: restore(k, shots), range(79, 127)))
    subprocess.run(["node", "physics/beak/pack.ts"], check=True)


if __name__ == "__main__":
    main()
