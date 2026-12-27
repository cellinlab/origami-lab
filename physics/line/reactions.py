"""Quasistatic external force/moment balance for the reverse pickup.

Hypotheses: given lift force, frictionless tip, vertical rear support,
adjustable forces at both side clamps. This cannot predict the pickup
force or the deformation of the sheet.
"""

import csv
import hashlib
import json
from pathlib import Path

import numpy as np
from scipy.optimize import linprog

folder = Path(".work/reverse")
motion = json.loads((folder / "motion.json").read_text())
data = (folder / "pick.grid").read_bytes()
assert hashlib.sha256(data).hexdigest() == motion["grid"]
n, m, count = map(int, np.frombuffer(data, "<u4", 3))
tri = np.frombuffer(data, "<u4", 3 * m, 12).reshape(m, 3)
frames = np.frombuffer(data, "<f8", offset=12 + 12 * m).reshape(count + 1, n, 3)
# One equal share per reference triangle, unwarped mass.
weights = np.bincount(tri[(tri < n // 2).all(1)].ravel(), minlength=n // 2)
assert weights.sum() == 6 * 224**2
centers = (weights @ (frames[:, : n // 2] + frames[:, n // 2 :])) / (2 * weights.sum())
flip = np.array([-1, 1, -1])
origin = np.array([0.0, 0.0, 66.0])
centers = centers * flip + origin
Z = np.array([0.0, 0.0, 1.0])


def point(v):
    return np.array([v.get("x", 0.0), v["y"], v["z"]])


pins = []
for hand in motion["nodes"][0]["hands"][2:]:
    mid = origin + flip * point(hand["point"])
    for e in hand["ends"]:
        axis = (mid - (origin + flip * point(e))) / 1.836
        assert abs(np.linalg.norm(axis) - 1) < 1e-9
        pins.append((mid - 0.036 * axis, axis))


def wrench(x, f):
    return np.r_[f, np.cross(x, f)]


# Moment arm of a vertical rear force does not depend on z.
rear = wrench([0.0, 64.0, 0.0], Z)
sides = 16
groups = np.repeat(np.eye(4), sides, axis=1)
bounds = np.vstack(
    [np.c_[groups, np.zeros(4), -np.ones(4)], np.c_[-groups, np.zeros((4, 2))]]
)
limit = np.r_[np.zeros(4), np.full(4, -0.05)]


def cone(mu):
    basis = []
    for p, axis in pins:
        a = np.cross(axis, [1, 0, 0])
        a /= np.linalg.norm(a)
        b = np.cross(axis, a)
        for theta in np.arange(sides) * 2 * np.pi / sides:
            f = axis + mu * (np.cos(theta) * a + np.sin(theta) * b)
            basis.append(wrench(p, f))
    return np.array(basis + [rear, np.zeros(6)]).T


def balance(matrix, target):
    r = linprog(
        np.r_[np.zeros(4 * sides + 1), 1], bounds, limit, matrix, target, method="highs"
    )
    if not r.success:
        raise ValueError(r.message)
    np.testing.assert_allclose(matrix @ r.x, target, rtol=0, atol=1e-6)
    assert np.max(bounds @ r.x - limit) < 1e-7
    forces = np.einsum(
        "kis,is->ki", matrix[:3, :-2].reshape(3, 4, sides), r.x[:-2].reshape(4, sides)
    ).T
    return r.fun, r.x[-2], forces


rows = []
for mu in [0.15, 0.3, 0.5]:
    inner, outer = cone(mu), cone(mu / np.cos(np.pi / sides))
    for factor in [0, 0.25, 0.5, 1, 2]:
        for j, k in enumerate([*range(21), 20]):
            contact = motion["track"][k]
            tip = j == 21
            pos = point(contact["lower" if tip else "upper"])
            # Compare a vertical cup load to the same vertical component on
            # the normal to the underside, without relying on probe friction.
            direction = pos - point(contact["ball"]) if tip else Z
            force = direction * (factor / direction[2])
            target = wrench(centers[k], Z) - wrench(pos, force)
            hi, reaction, jaws = balance(inner, target)
            lo, _, _ = balance(outer, target)
            assert lo <= hi + 1e-7
            np.testing.assert_allclose(jaws.sum(0) + Z * reaction + force, Z, atol=1e-7)
            rows.append(
                [
                    mu,
                    factor,
                    k + 510,
                    "probe" if tip else "cup",
                    lo,
                    hi,
                    reaction,
                    *force,
                    *jaws.ravel(),
                ]
            )
            if tip:
                print(
                    "mu",
                    mu,
                    "load",
                    factor,
                    "probe horizontal",
                    round(force[1], 5),
                    "clamp peak",
                    round(lo, 5),
                    round(hi, 5),
                    "rear",
                    round(reaction, 5),
                )
with (folder / "reactions.csv").open("w", newline="") as w:
    t = csv.writer(w)
    t.writerow(
        [
            "side friction",
            "vertical / weight",
            "paper",
            "support",
            "peak low",
            "peak high",
            "rear / weight",
            "tool X",
            "tool Y",
            "tool Z",
        ]
        + [str(i) + " " + k for i in range(4) for k in "XYZ"]
    )
    t.writerows(rows)

# Only the terminal transfer is plotted. Holding the paper still, a
# convex blend of the two equilibrium solutions transfers the tool load.
endpoints = []
for cup, probe in zip(rows[20::22], rows[21::22], strict=True):
    assert cup[0:3] == probe[0:3] and cup[3] == "cup" and probe[3] == "probe"
    endpoints.append(
        {
            "mu": probe[0],
            "lift": probe[1],
            "cup": cup[5],
            "probe": probe[5],
            "lateral": probe[8],
            "rear": probe[6],
        }
    )
report = {
    "grid": motion["grid"],
    "contact": motion["track"][-1]["lower"],
    "cases": endpoints,
}
Path("src/line/reactions.json").write_text(json.dumps(report, indent=2) + "\n")
