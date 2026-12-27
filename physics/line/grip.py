"""Rigid-pose gravity screening, with inscribed and circumscribed friction cones."""

import csv
import json
from pathlib import Path

import numpy as np
from scipy.optimize import linprog

root = Path(__file__).resolve().parents[2]
folder = root / ".work/turn"
motion = json.loads((folder / "motion.json").read_text())
q = motion["nodes"][motion["start"] + 134]


def vec(p):
    return np.array([p[c] for c in "xyz"])


center = np.array(motion["centroid"])
hands = q["hands"]
rays = []
for h in hands:
    for end in h["ends"]:
        d = vec(h["point"]) - vec(end)
        assert abs(np.linalg.norm(d) - 1.836) < 1e-8
        inward = d / np.linalg.norm(d)
        point = vec(h["point"]) - 0.036 * inward
        rays.append((point, inward))

sides = 16
cells = 60
angles = np.arange(cells + 1) * np.pi / cells
preload = 0.05


def cone(mu):
    basis = []
    for _, n in rays:
        u = np.cross(n, [1, 0, 0])
        u /= np.linalg.norm(u)
        v = np.cross(n, u)
        a = np.arange(sides) * (np.pi * 2 / sides)
        basis.append(n + mu * (np.cos(a)[:, None] * u + np.sin(a)[:, None] * v))
    basis = np.array(basis)
    arms = np.array([p - center for p, _ in rays])
    torque = np.cross(arms[:, None, :], basis)
    balance = np.concatenate([basis, torque], axis=2).reshape(-1, 6).T
    columns = len(rays) * sides
    # The epigraph variable caps all eight inward normal reactions.
    sums = np.repeat(np.eye(8), sides, axis=1)
    lhs = np.vstack(
        [np.column_stack([sums, -np.ones(8)]), np.column_stack([-sums, np.zeros(8)])]
    )
    rhs = np.r_[np.zeros(8), np.full(8, -preload)]
    costs = np.r_[np.zeros(columns), 1.0]
    equality = np.column_stack([balance, np.zeros(6)])
    results = []
    for a in angles:
        target = np.array([-np.sin(a), 0, np.cos(a), 0, 0, 0])
        lp = linprog(
            costs,
            lhs,
            rhs,
            equality,
            target,
            method="highs",
            options={
                "primal_feasibility_tolerance": 1e-9,
                "dual_feasibility_tolerance": 1e-9,
            },
        )
        assert lp.success, lp.message
        forces = np.einsum("ij,ijk->ik", lp.x[:-1].reshape(8, sides), basis)
        np.testing.assert_allclose(forces.sum(axis=0), target[:3], atol=1e-7)
        np.testing.assert_allclose(np.cross(arms, forces).sum(axis=0), 0, atol=1e-6)
        for f, (_, n) in zip(forces, rays):
            t = f @ n
            assert (
                preload - 1e-8 <= t <= lp.fun + 1e-8
                and np.linalg.norm(f - t * n) <= t * mu + 1e-8
            )
        results.append((lp.fun, forces))
    return results


result = {
    "grid": motion["grid"],
    "centroid": center.tolist(),
    "sides": sides,
    "preload": preload,
    "intervals": cells,
    "series": [],
}
with (folder / "loads.csv").open("w", newline="") as file:
    w = csv.writer(file)
    w.writerow(
        ["mu", "angle deg", "lower per weight", "upper per weight"]
        + [f"{j} {k} / weight" for j in range(8) for k in "XYZ"]
    )
    for mu in (0.15, 0.3, 0.5):
        inner = cone(mu)
        outer = cone(mu / np.cos(np.pi / sides))
        lo = np.array([v[0] for v in outer])
        hi = np.array([v[0] for v in inner])
        assert np.min(hi - lo) > -1e-8
        for i, a in enumerate(angles):
            w.writerow([mu, np.rad2deg(a), lo[i], hi[i], *inner[i][1].ravel()])
        peak = max(hi) / np.cos(np.pi / (2 * cells))
        print(
            mu,
            round(max(lo), 5),
            round(peak, 5),
            round(peak * 65 * 0.15**2 * 9.81, 4),
            "mN at 65 gsm",
        )
        result["series"].append(
            {"mu": mu, "lower": max(lo), "upper": peak, "curve": hi.tolist()}
        )
(root / "src/line/grip.json").write_text(json.dumps(result, indent=2) + "\n")
