"""C12 quasi-static contact reactions on the actual eight pad centres.

Explicit contact forces at each extreme of the single-axis accelerations
also provide a convex interpolation for every intermediate load. Units:
mm, seconds and N. No credit for suction once the seats have vented.
"""

import json
from pathlib import Path

import numpy as np
from scipy.optimize import linprog


def reactions(pads, center, mu, acceleration, mass):
    # Each pair has two opposing inward normals. Radius 1.8, gauge 0.072.
    delta = pads[1::2] - pads[::2]
    np.testing.assert_allclose(np.linalg.norm(delta, axis=1), 3.672, atol=1e-9)
    n = np.repeat(delta / 3.672, 2, axis=0)
    n[1::2] *= -1
    arms = pads + 1.8 * n - center
    u = np.cross(n, [1, 0, 0])
    u /= np.linalg.norm(u, axis=1, keepdims=True)
    v = np.cross(n, u)
    t = np.arange(16) * np.pi / 8
    rays = n[:, None] + mu * (
        u[:, None] * np.cos(t)[None, :, None] + v[:, None] * np.sin(t)[None, :, None]
    )
    wrench = (
        np.concatenate((rays, np.cross(arms[:, None], rays)), axis=2).reshape(-1, 6).T
    )
    sums = np.repeat(np.eye(8), 16, axis=1)
    # Normalised by weight. Keep every pad preloaded at >=5% of weight.
    cap = np.c_[sums, -np.ones(8)]
    minimum = np.c_[-sums, np.zeros(8)]
    target = np.r_[np.array(acceleration) / 9.80665 + [0, 0, 1], np.zeros(3)]
    lp = linprog(
        np.r_[np.zeros(128), 1],
        np.vstack([cap, minimum]),
        np.r_[np.zeros(8), np.full(8, -0.05)],
        np.c_[wrench, np.zeros(6)],
        target,
        method="highs",
        options={"primal_feasibility_tolerance": 1e-9},
    )
    if not lp.success:
        raise ValueError(lp.message)
    f = np.einsum("ij,ijk->ik", lp.x[:-1].reshape(8, 16), rays)
    np.testing.assert_allclose(f.sum(axis=0), target[:3], atol=1e-7)
    np.testing.assert_allclose(np.cross(arms, f).sum(axis=0), 0, atol=1e-6)
    pressure = (f * n).sum(axis=1)
    assert min(pressure) >= 0.05 - 1e-8 and max(pressure) <= lp.fun + 1e-8
    assert np.all(
        np.linalg.norm(f - pressure[:, None] * n, axis=1) <= mu * pressure + 1e-8
    )
    weight = mass * 9.80665 * 1000
    return {
        "acceleration": acceleration,
        "peak_mN": lp.fun * weight,
        "forces_mN": (f * weight).tolist(),
    }


def screen(root, layout):
    nominal = json.loads((root / "src/line/grip.json").read_text())
    source = json.loads((root / "src/physics/kami.json").read_text())
    if source["gridHash"] != nominal["grid"]:
        raise ValueError("C12 requires the centroid of the current B10 sheet")
    base = next(row for row in layout if row["i"] == 1034)

    def balls(frame):
        return np.array([p["center"] for p in frame["take"] if p["shape"] == "ball"])

    pads = balls(base)
    # Match the flipped, loaded B10 grip and the rigid takeoff trajectory.
    original = next(row for row in layout if row["i"] == 693)
    before = np.array([p["center"] for p in original["parts"] if p["shape"] == "ball"])
    np.testing.assert_allclose(pads, before + [280, 0, 0], atol=1e-9)
    for i, move in [(1036, [0, 0, 46]), (1037, [0, -250, 46])]:
        np.testing.assert_allclose(
            balls(next(row for row in layout if row["i"] == i)), pads + move, atol=1e-9
        )
    center = np.array(nominal["centroid"]) * [-1, 1, -1] + [280, 0, 124]
    mass = 0.15**2 * 65 / 1000
    az = 6 * 0.046 / 0.8**2
    ay = 6 * 0.25 / 1.6**2
    cases = []
    for mu in [0.15, 0.3, 0.5]:
        for a in [[0, 0, 0], [0, 0, az], [0, 0, -az], [0, ay, 0], [0, -ay, 0]]:
            cases.append({"mu": mu, **reactions(pads, center, mu, a, mass)})
    return {
        "mass_kg": mass,
        "center": center.tolist(),
        "pads": pads.tolist(),
        "lift_s": 0.8,
        "pull_s": 1.6,
        "cases": cases,
    }


if __name__ == "__main__":
    folder = Path(__file__).resolve().parents[2]
    directory = folder / ".work/line"
    out = screen(folder, json.loads((directory / "B10-layout.json").read_text()))
    (directory / "C12-loads.json").write_text(json.dumps(out, indent=2) + "\n")
    for c in out["cases"]:
        print(c["mu"], c["acceleration"], c["peak_mN"])
