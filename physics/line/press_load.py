"""B09-P whole-sheet free body. mN, mm; trials, not motor settings."""

import csv
import json
from pathlib import Path

import numpy as np
from nip import feed, read, root, start, track, x
from scipy.optimize import linprog


def balance(points, n, centre, forces, moments, mu, weight):
    """Minimise the largest pad preload with a 16-ray inner friction cone."""
    # Both loads and grip sites are mirrored. Choose mirrored reactions.
    # Only Fy,Fz,Mx are independent. Check the full wrench afterwards.
    right = np.array([2, 3, 6, 7])
    left = np.array([0, 1, 4, 5])
    mirror = np.array([-1, 1, 1])
    np.testing.assert_allclose(points[right] * mirror, points[left], atol=1e-10)
    np.testing.assert_allclose(n[right] * mirror, n[left], atol=1e-10)
    u = np.cross(n, [1, 0, 0])
    u /= np.linalg.norm(u, axis=1)[:, None]
    v = np.cross(n, u)
    a = np.arange(16) * np.pi / 8
    cone = n[:, None] + mu * (
        np.cos(a)[:, None] * u[:, None] + np.sin(a)[:, None] * v[:, None]
    )
    cone[left] = cone[right] * mirror
    A = (
        np.concatenate((cone, np.cross((points - centre)[:, None], cone)), axis=2)
        .reshape(-1, 6)
        .T
    )
    # Total reaction to gravity and the four assumed normal loads.
    rhs = np.r_[np.array([0.0, 0.0, weight]) - forces, -moments]
    basis = A.reshape(6, 8, 16)
    A = (basis[:, left] + basis[:, right]).reshape(6, 64)
    rows = [1, 2, 3]
    sums = np.repeat(np.eye(4), 16, axis=1)
    result = linprog(
        np.r_[np.zeros(64), 1.0],
        np.vstack((np.c_[sums, -np.ones(4)], np.c_[-sums, np.zeros(4)])),
        np.r_[np.zeros(4), np.full(4, -1.0)],
        np.c_[A[rows], np.zeros(3)],
        rhs[rows],
        method="highs",
        options={
            "primal_feasibility_tolerance": 1e-9,
            "dual_feasibility_tolerance": 1e-9,
        },
    )
    if not result.success:
        raise ValueError(result.message)
    reaction = np.einsum(
        "ij,ijk->ik", result.x[:-1].reshape(4, 16)[[0, 1, 0, 1, 2, 3, 2, 3]], cone
    )
    np.testing.assert_allclose(reaction.sum(0), rhs[:3], atol=1e-6)
    np.testing.assert_allclose(
        np.cross(points - centre, reaction).sum(0), rhs[3:], atol=1e-6
    )
    p = (n * reaction).sum(1)
    assert p.min() >= 1.0 - 1e-6 and p.max() <= result.fun + 1e-6
    assert np.all(np.linalg.norm(reaction - p[:, None] * n, axis=1) <= mu * p + 1e-6)
    return result.fun


def solve():
    g, f = read()
    data, d = track()
    assert np.array_equal(json.loads(Path("src/line/nip.json").read_text()), d)
    pads = np.loadtxt(
        root / "B09-close.csv", delimiter=",", skiprows=1, usecols=range(6, 30)
    ).reshape(-1, 8, 3)
    pads[:, :, 2] -= 120
    travel = np.loadtxt(root / "B09-press.csv", delimiter=",", skiprows=1)
    assert np.array_equal(travel[223:387, 3:5], d[:, :2])
    assert np.array_equal(travel[223:387, 2], d[:, 2])
    W = np.ones(225)
    W[[0, -1]] = 0.5
    w = np.outer(W, W).ravel() / 224**2
    loads = []
    rays = []
    support = []
    min_angle = 1
    witness = lateral = 0
    prev = midpoints = None
    for k in range(start, len(g)):
        frame = g[k]
        mid = (frame[:50625] + frame[50625:]) / 2
        c = w @ mid
        # Original four material sites. The relieved lower pads contact
        # adjacent material on the curved underside.
        a = np.array([34 * 225 + 17, 3859, 221 * 225 + 60, 60 * 225 + 221])
        pts = frame[np.c_[a, a + 50625]]
        pts = pts[np.arange(4)[:, None], np.argsort(pts[:, :, 2], axis=1)].reshape(8, 3)
        pts[[0, 2]] = 0.6 * frame[a[:2]] + 0.4 * frame[a[:2] - [1, 225]]
        n = pts - pads[k]
        norm = np.linalg.norm(n, axis=1)
        assert norm.min() > 1.78 and norm.max() < 1.800001
        n = n / norm[:, None]
        z = data[k - start]
        # Geometry is mirror symmetric. The force on the paper points
        # from ball centre towards the contact point.
        punch = np.array([[x, feed(k), q] for q in z[:, 0]])
        normal = z[:, 1:]
        min_angle = min(min_angle, float(abs(normal[:, 2]).min()))
        punch = np.vstack((punch, punch * [-1, 1, 1]))
        normal = np.vstack((normal, normal * [-1, 1, 1]))
        # Find a single material point on a fixed face that stays
        # inside the soft sphere throughout each swept interval.
        actual = punch.copy()
        actual[:, 2] = np.tile(d[k - start, :2] - 120, 2)
        if k > start:
            assert prev is not None and midpoints is not None
            from trimesh.triangles import closest_point, points_to_barycentric

            for j in range(4):
                center = (actual[j] + prev[j]) / 2
                mask = np.linalg.norm(midpoints - center, axis=1) < 3.6
                faces = f[mask[f].any(axis=1)]
                tri = midpoints[faces]
                near = closest_point(tri, np.tile(center, (len(tri), 1)))
                arg = np.linalg.norm(near - center, axis=1).argmin()
                bar = points_to_barycentric(tri[arg : arg + 1], near[arg : arg + 1])[0]
                assert bar.min() >= -1e-9
                bar = np.maximum(0, bar)
                bar /= bar.sum()
                for index, tool in [(k - 1, prev[j]), (k, actual[j])]:
                    lateral = max(
                        lateral, abs((bar @ g[index, faces[arg]])[0] - tool[0])
                    )
                    witness = max(
                        witness,
                        float(np.linalg.norm(bar @ g[index, faces[arg]] - tool)),
                    )
        prev = actual
        if k + 1 < len(g):
            midpoints = (g[k] + g[k + 1]) * 0.5
        gravity = 65 * 0.15**2 * 9.80665
        a = []
        for mu in [0.15, 0.3, 0.5]:
            for force in [0, 20, 40]:
                force_vec = normal * force
                a.append(
                    balance(
                        pts,
                        n,
                        c,
                        force_vec.sum(0),
                        np.cross(punch - c, force_vec).sum(0),
                        mu,
                        gravity,
                    )
                )
        if k in [start, len(g) - 1]:
            for mu in [0.15, 0.3, 0.5]:
                for force in [20, 40]:
                    F = normal[::2] * force
                    peak = balance(
                        pts,
                        n,
                        c,
                        F.sum(0),
                        np.cross(punch[::2] - c, F).sum(0),
                        mu,
                        gravity,
                    )
                    support.append(
                        {"k": k, "mu": mu, "each_mN": force, "peak_mN": peak}
                    )
        loads.append(a)
        rays.append([k, *c, *z.ravel(), *a])
    assert witness + 0.008 < 2.5 and lateral < 1.8
    names = [
        "grip_mN_mu" + str(mu) + "_press" + str(force)
        for mu in [0.15, 0.3, 0.5]
        for force in [0, 20, 40]
    ]
    with (root / "B09-force.csv").open("w") as out:
        writer = csv.writer(out, lineterminator="\n")
        writer.writerow(
            [
                "k",
                "cx",
                "cy",
                "cz",
                *[s + t for s in ["lo", "hi"] for t in ["Z", "nx", "ny", "nz"]],
                *names,
            ]
        )
        writer.writerows(rays)
    # Nominal solid steel rectangular beam clamped at the crosshead.
    # Place weight of the 4 mm overhang at the free end (use full beam
    # length for both loads). Include tip mass and a 40 mN vertical load.
    L, b, h, E = 208.0, 5.0, 8.0, 200000.0
    I = b * h**3 / 12
    weight = b * h * 7.85e-6 * 9.80665
    sag = weight * L**4 / (8 * E * I) + (0.001 * 9.80665 + 0.040) * L**3 / (3 * E * I)
    result = {
        "sag_mm": sag,
        "lower_only": support,
        "contact_witness_mm": witness,
        "lateral_witness_mm": lateral,
        "vertical_component": min_angle,
        "peak_mN": dict(zip(names, np.max(loads, axis=0).tolist())),
    }
    print(result)
    (root / "B09-balance.json").write_text(json.dumps(result, indent=2) + "\n")


if __name__ == "__main__":
    solve()
