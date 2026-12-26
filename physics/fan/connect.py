"""Fit four-point targets within the original sheet, keeping the measured axes fixed."""

import argparse
import json
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from generate import angle, compile_solver, counts, hinges, norm, protect, read, root

out = Path(".work/join")


def prior(step, k):
    return root / "fitted" / str(step) / f"{k}.bin"


def region(doc):
    step = doc["step"]
    f, (u, _, _, _) = read(prior(step, 0))
    h = hinges(f)
    panel = np.zeros(len(u), bool)
    panel[doc["ids"]] = True
    active = panel.copy()
    # Earlier peak tetrahedra, long directors and nearby sharp bends.
    active[[3105, 1183, 1174] if step == 9 else [546, 615, 547, 939, 106, 87]] = True
    for k in range(0, counts[step], 6):
        _, (_, _, x, d) = read(prior(step, k))
        active[norm(d) / 0.0355 >= 2.3] = True
        active[h[angle(f, x, h) >= 116, 2:].flatten()] = True
    for a, rings in [(panel, 3), (active, 2)]:
        for _ in range(rings):
            a[f[a[f].any(1)].flatten()] = True
    return protect(step, f, u, active | panel), protect(step, f, u, panel)


def rigid(doc, u, x):
    w = np.asarray(doc["weights"])
    q = x[doc["ids"]]
    p = u[doc["ids"], :2]
    flat = p - np.average(p, 0, weights=w)
    center = np.average(q, 0, weights=w)
    left, _, right = np.linalg.svd(
        (q - center).T @ (w[:, None] * flat), full_matrices=False
    )
    return center + flat @ (left @ right).T


def taper(step, k, path, f, u, x, d, active, panel):
    _, (_, _, y, g) = read(path)
    if step == 9:
        # The full update thinned the interpolant near 39 and 43 and strained
        # the rounded patch in the first 20 frames. Retain the panel update.
        scale = min(
            1.0, 0.10 + max(0, k - 19) / 15, 0.10 + max(0, abs(k - 41) - 4) / 20
        )
        w = np.full(len(x), scale)
        w[panel] = 1
    else:
        # Reduce the update on the lower side of the beak toward the end.
        # The upper side includes the previous worst volume element.
        w = np.where(
            (u[:, 0] < -103) & (u[:, 1] < 0), max(0.20, min(1.0, (110 - k) / 16)), 1.0
        )
    x += w[:, None] * (y - x)
    d += w[:, None] * (g - d)
    i, j, l = f.T
    n = np.cross(x[j] - x[i], x[l] - x[i])
    n /= norm(n)[:, None]
    projected = (n[:, None, :] * d[f]).sum(-1)
    if projected.min() <= 0:
        raise ValueError("director reversed")
    ratio = np.ones(len(x))
    np.maximum.at(ratio, f, 0.0355 * 1.007 / projected)
    d[active] *= ratio[active, None]
    with path.open("r+b") as file:
        file.seek(-x.nbytes - d.nbytes, 2)
        x.tofile(file)
        d.tofile(file)


def fit(job):
    doc, k, active, panel = job
    step = doc["step"]
    folder = out / "fitted" / str(step)
    file = prior(step, k)
    f, (u, _, x, d) = read(file)
    mask = folder / f"{k}.txt"
    result = folder / f"{k}.bin"
    with mask.open("w") as stream:
        for i, p in zip(doc["ids"], rigid(doc, u, x), strict=True):
            print(i, *p, file=stream)
        np.savetxt(stream, active, fmt="%d")
    with (folder / f"{k}.log").open("w") as log:
        subprocess.run(
            [out / "solve", file, mask, result, "--join"], stdout=log, check=True
        )
    taper(step, k, result, f, u, x, d, active, panel)


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--workers", type=int, default=6)
    args = cli.parse_args()
    out.mkdir(exist_ok=True, parents=True)
    compile_solver(out / "solve")
    jobs = []
    subprocess.run(["node", "physics/fan/pack.ts"], check=True)
    for doc in json.loads(Path("src/physics/history.json").read_text()):
        step = doc["step"]
        name = f"fan-{step}.bin"
        if (root / "candidate" / name).read_bytes() != (
            Path("public/physics") / name
        ).read_bytes():
            raise ValueError("regenerate the baseline in the reference environment")
        (out / "fitted" / str(step)).mkdir(exist_ok=True, parents=True)
        active, panel = region(doc)
        both = np.union1d(active, np.loadtxt(root / f"{step}.ids", dtype=int))
        np.savetxt(out / f"{step}.ids", both, fmt="%d")
        jobs.extend((doc, k, active, panel) for k in range(counts[step]))
    with ThreadPoolExecutor(args.workers) as pool:
        list(pool.map(fit, jobs))
    subprocess.run(["node", "physics/fan/pack.ts", "--join"], check=True)


if __name__ == "__main__":
    main()
