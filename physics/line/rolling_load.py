"""Opposed normal loads during B09 rolling, measured relative to the guided path.

Solve for the local response of the whole sheet under each mirrored pair of
forces. No plastic memory is inferred from the unloaded reference trajectory.
Units mm, N. The actuator table uses mN, micrometres and machine Z.
"""

import csv
import gzip
import hashlib
import json
import subprocess
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from types import SimpleNamespace

import numpy as np
from closure_order import xs
from deflection import E, getq, h, modes, nu, pad, quantize, skin, solids
from motion import basis
from nip import centres, feed, read, root, start
from settle import Settle

first = 510 + start
end = 892
scale = 2**22


def smooth(u):
    v = min(1.0, max(0.0, u))
    return v * v * (3 - 2 * v)


def command(j):
    # Ramps around the two regions with tight strain and spacing limits.
    # Coast through the closest approach and before the stationary probe.
    gain = (
        smooth(j / 14)
        * smooth((158 - j) / 12)
        * (0.2 + 0.8 * smooth((abs(j - 125) - 3) / 8))
        * (0.2 + 0.8 * smooth((abs(j - 68) - 25) / 9))
        * smooth((abs(j - 88) - 2) / 6)
    )
    return np.array([0.00016, 0.00095]) * gain


def path():
    result = []
    for name in ["reach", "squeeze", "settle", "nest", "recover"]:
        info = json.loads(Path(f"src/physics/{name}.json").read_text())
        seq = getq(name, info["count"] - info["spans"], info["spans"], since=0)
        if result:
            np.testing.assert_array_equal(result[-1], seq[0])
        result.extend(seq[1:] if result else seq)
    assert info["count"] == end
    return result[-(end - first + 1) :]


def frame(args):
    j, q = args
    _, f = read()
    p = skin(q)
    k = j + start
    c, n, X, R, pos, _, _ = modes(q, p, f, 4, feed(k))
    F = command(j)
    z = quantize(q + pos(X @ F))
    # Correct the motor coordinates against the actual displaced facets,
    # including any change of the nearest material triangle. The elastic
    # tangent and force directions themselves are first order.
    v = skin(z)
    _, before = centres(p, f, k, [0, 0])
    after, axis = centres(v, f, k, F / pad)
    delta = (np.array(axis[:2]) - before[:2]) * [1, -1]
    linear = (c @ F + F / pad) / abs(n[:, 2])
    angular = np.linalg.norm(n - np.array(after)[:, 1:], axis=1)
    j1, i1 = np.indices((225, 225)).reshape(2, -1)
    S, u, w = basis(i1, j1, 2)[:3]
    model = SimpleNamespace(faces=f, skin=S, du=u, dv=w)

    def measure(net):
        return Settle.section(model, net, xs, gaps=True)[1].sum(1)

    base, loaded = measure(q), measure(z)
    if np.any(F):
        assert (loaded < base).all() and (delta > 0).all()
    else:
        np.testing.assert_array_equal(q, z)
    reaction = (R @ F).reshape(3, 2).T * 500
    row = np.r_[
        F * 1000,
        delta * 1000,
        base.max(),
        loaded.max(),
        (base - loaded) * 1000,
        reaction.ravel(),
        (delta - linear) * 1000,
        angular,
    ]
    return z, axis, row


def publish(file, content):
    if "--write" in sys.argv:
        file.write_bytes(content)
    elif content != file.read_bytes():
        raise ValueError(f"recompute and check {file}")


def check(batch):
    r = solids(batch)
    if not (
        np.isfinite(r).all()
        and np.all(r[:, 1] == 0)
        and np.min(r[:, 3]) >= 0.98
        and np.max(r[:, 4]) <= 1.02
        and np.all(r[:, 5:7] == 1)
        and np.min(r[:, 8]) >= 112**2
        and np.all(r[:, 9] == 0)
    ):
        raise ValueError(r)
    return len(r)


def generate():
    nets = path()
    subprocess.run(
        [
            "c++",
            "-std=c++20",
            "-O3",
            "-DJIN_KAMI",
            "-ffp-contract=off",
            "physics/corner/check.cpp",
            "-o",
            root / "probe72",
        ],
        check=True,
    )
    with ProcessPoolExecutor(6) as pool:
        results = list(pool.map(frame, enumerate(nets)))
        loaded, axes, rows = zip(*results, strict=True)
        rows = np.array(rows)
        print("peak, minimum", rows.max(0), rows.min(0), flush=True)
        assert np.max(abs(rows[:, 16:18])) < 1.0
        assert np.max(rows[:, 18:]) < 0.15
        spans = sum(
            pool.map(check, [loaded[j : j + 5] for j in range(0, end - first, 4)])
        )
        assert spans == end - first
    print(spans, "whole-sheet swept checks")
    idx = np.triu_indices(115)
    delta = (
        np.stack(
            [
                (p - q).reshape(115, 115, 3)[idx]
                for p, q in zip(loaded, nets, strict=True)
            ]
        )
        * scale
    )
    assert np.max(abs(delta)) < 2**31 and np.all(delta == np.round(delta))
    raw = gzip.compress(delta.astype("<i4").tobytes(), compresslevel=9, mtime=0)
    report = {
        "hash": hashlib.sha256(raw).hexdigest(),
        "parent": json.loads(Path("src/physics/recover.json").read_text())["hash"],
        "first": first,
        "count": end,
        "spans": end - first,
        "modulus": E,
        "nu": nu,
        "thickness": h,
        "pad": pad,
        "rows": np.round(rows[:, :6], 9).tolist(),
    }
    publish(Path("public/physics/rollingLoad.bin"), raw)
    for file, data in [("rollingLoad", report), ("nip", axes)]:
        publish(
            Path(f"src/line/{file}.json"),
            (json.dumps(data, separators=(",", ":")) + "\n").encode(),
        )
    with (root / "B09-rolling-load.csv").open("w") as out:
        writer = csv.writer(out, lineterminator="\n")
        writer.writerow(
            [
                "stroke",
                "lower_mN",
                "upper_mN",
                "lower_um",
                "upper_um",
                "reference_air_mm",
                "loaded_air_mm",
                *[f"reduction_{x}_um" for x in xs],
                *[f"{site}_{a}_mN" for site in ["wing", "front"] for a in "xyz"],
                "lower_correction_um",
                "upper_correction_um",
                "lower_normal_change",
                "upper_normal_change",
            ]
        )
        for j, row in enumerate(rows):
            writer.writerow([start + j, *row])
    return loaded


if __name__ == "__main__":
    generate()
