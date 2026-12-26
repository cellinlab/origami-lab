"""Recreate the soft targets and candidate tracks. Run from the project root."""

import argparse
import json
import os
import subprocess
import sys
import sysconfig
from pathlib import Path

import numpy as np
from scipy.ndimage import gaussian_filter1d

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "body"))
from grid import F, U, X, guide, load, n, verify

root = Path(".work/path")
binary = root / "advance"


def sample(u, k):
    """Evaluate the coarse solution under the same ink marks at every time."""
    p, q, r = U[k, F].transpose(1, 0, 2)
    e = np.stack([q - p, r - p], 1)
    st = np.einsum("ijk,jkl->ijl", u[:, None, :] - p, np.linalg.inv(e))
    weights = np.concatenate([1 - st.sum(axis=-1, keepdims=True), st], -1)
    ids = weights.min(-1).argmax(-1)
    w = weights[np.arange(len(u)), ids]
    if w.min() < -1.0e-9:
        raise ValueError("Material point outside the square")
    return np.einsum("ij,ijk->ik", w, X[k][F[ids]])


def rotation(deg):
    t = np.deg2rad(deg)
    c, s = np.cos(t), np.sin(t)
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]]).T


def generate(step):
    petal = step == 9
    frame = 725 if petal else 1156
    folder = root / str(step)
    specimen = Path(f"public/physics/body-{step}-b.bin")
    manifest = json.loads(Path("src/physics/body.json").read_text())
    verify(specimen, next(row["hash"][1] for row in manifest if row["step"] == step))
    _, (u, _, x, _) = load(specimen)
    x = x[:n]
    u = u[:n, :2]
    actual = sample(u, frame)
    before = folder / "back"
    after = folder / "forward"

    def stage(
        destination,
        start,
        targets,
        iterations,
        profile,
        control,
        tether,
        damping,
        prediction,
    ):
        if destination.is_symlink():
            raise ValueError("Choose a local output folder")
        destination.mkdir(parents=True, exist_ok=True)
        inp = specimen if start == 0 else destination / f"{start - 1}.bin"
        prefix = destination / "trial-"
        data = destination / f"{start}.targets"
        np.asarray(targets, dtype="<f8").tofile(data)
        print(step, destination, start, len(targets), profile, flush=True)
        with (destination / f"{start}.log").open("w") as log:
            subprocess.run(
                [
                    binary,
                    inp,
                    data,
                    prefix,
                    str(iterations),
                    profile,
                    str(control),
                    str(tether),
                    str(damping),
                    str(prediction),
                ],
                check=True,
                stdout=log,
            )
        for k in range(len(targets)):
            (destination / f"trial-{k}.bin").replace(destination / f"{start + k}.bin")
        return load(destination / f"{start + len(targets) - 1}.bin")[1][2, :n]

    if petal:
        lift = (
            x[None] + np.array([sample(u, k) for k in range(724, 626 - 1, -1)]) - actual
        )
        stage(before, 0, lift[:49], 15, "lift", 0.009, 0.00001, 0.004, 0.35)
        stage(before, 49, lift[49:64], 12, "bend", 0.0017, 0.000002, 0.0035, 0.45)
        # Split each guide increment near the tucked corner into thirds.
        fine = np.stack(
            [
                lift[i - 1] + (lift[i] - lift[i - 1]) * j / 3
                for i in range(64, 73)
                for j in range(1, 4)
            ]
        )
        motion = np.concatenate([fine, lift[73:]])
        stage(before, 64, motion[:11], 8, "bend", 0.0012, 0.000001, 0.005, 0)
        a = stage(before, 75, motion[11:36], 11, "fold", 0.00025, 0.000001, 0.003, 0)
        q = a.copy()
        q[64] = [0, -53.033, 0.9]
        stage(
            before,
            100,
            [a + (q - a) * t for t in np.linspace(0, 1.1, 21)[1:]],
            8,
            "tip",
            0.001,
            0.000005,
            0.005,
            0,
        )
        back, forward = 120, 0
    else:
        # Smooth the reverse drive while pinning its endpoints. Fade the
        # influence towards the wings and tail.
        z = np.vstack(
            [
                x[None],
                x[None]
                + np.array([sample(u, k) for k in range(1155, 1108 - 1, -1)])
                - actual,
            ]
        )
        smoothed = gaussian_filter1d(z, 3.5, axis=0, mode="nearest")
        t = np.arange(len(z))[:, None, None] / 7
        smoothed += (z[0] - smoothed[0])[None] * np.exp(-(t**2))
        smoothed += (z[-1] - smoothed[-1])[None] * np.exp(-(t[::-1] ** 2))
        w = np.clip((-u[:, 0] - 38.0) / 40.0, 0.0, 1.0)
        path = x[None] + (smoothed[1:] - x[None]) * w[None, :, None]
        a = stage(before, 0, path[:15], 9, "turn", 0.012, 0.00002, 0.006, 0.18)
        q = guide["x"][1108] - a
        q[:, 2] *= 0.1
        q *= np.clip((-u[:, 0] - 39.0) / 39.0, 0.0, 1.0)[:, None]
        q[30] = guide["x"][1108, 30] - a[30]
        b = stage(
            before,
            15,
            (a + q * np.linspace(0, 1.16, 40)[1:, None, None])[:36],
            9,
            "tip",
            0.002,
            0.000002,
            0.005,
            0,
        )
        w = np.clip((-u[:, 0] - 81) / 5, 0.0, 1.0)
        pivot = b[41] + 0.035 * (b[30] - b[41])
        turn = (b - pivot) * w[:, None]
        restore = [
            b + turn @ rotation(-32 * t) - turn for t in np.linspace(0, 1, 31)[1:]
        ]
        back = 67
        stage(before, 51, restore[: back - 51], 9, "tip", 0.003, 0.000002, 0.004, 0.12)
        # Turn the tip into the neck beyond the old end specimen.
        pivot = x[41] + (x[30] - x[41]) * 0.075
        q = (x - pivot) * w[:, None]
        first = [x + q @ rotation(t) - q for t in range(1, 30)]
        c = stage(after, 0, first, 9, "turn", 0.007, 0.00001, 0.005, 0.12)
        turn = (c - c[41]) * w[:, None]
        shift = np.array([1.5, 5.2, -0.55])
        z = np.clip((-u[:, 0] - 37.0) / 41.0, 0.0, 1.0)
        last = [
            c + (turn @ rotation(41 * t) - turn) + (shift * t) * z[:, None]
            for t in np.linspace(0, 1, 31)[1:]
        ]
        stage(after, 29, last, 9, "tip", 0.002, 0.000002, 0.004, 0.1)
        forward = 59
    subprocess.run(
        ["node", "physics/path/pack.ts", str(step), str(back), str(forward)], check=True
    )


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("step", choices=[9, 17], type=int)
    opts = cli.parse_args()
    root.mkdir(exist_ok=True, parents=True)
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
            "physics/path/advance.cpp",
            "-o",
            binary,
        ],
        check=True,
    )
    generate(opts.step)
