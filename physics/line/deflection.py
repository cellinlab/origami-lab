"""Small on-load probe at B09 with four jaws fixed. Units N, mm.

Solve for the *increment* relative to the already clamped pose. No rest
shape, residual stress, crease set or actual material data are inferred.
The independent replay audits must pass before using a new trajectory.
"""

import hashlib
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
from cvxopt import cholmod, matrix, spmatrix
from nip import high, read, root, travel_radius, x, y
from scipy import sparse as sp

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "petal"))
from display import verify

# isort: split
# Keep the display mesh checker ahead of the preform solver imports.
from closure import pack
from edge_pair import at, check_pair, cross, edges
from edge_pair import dot as exact_dot
from generate import quantize
from infeed import getq
from motion import basis, grid
from turn_order import audit

E = 2200.0
nu = 0.30
h = 0.072
pad = 0.50
step = 0.010
count = 4
start = 892


def dot(x, y):
    return (x * y).sum(1)


def project(A, d):
    return sp.hstack([A.multiply(p[:, None]) for p in d.T], format="csr")


def diff_normal(u, v):
    n = np.cross(u, v)
    det = dot(n, n)[:, None]
    n /= np.sqrt(det)
    return (
        n,
        (dot(v, v)[:, None] * u - dot(u, v)[:, None] * v) / det,
        (dot(u, u)[:, None] * v - dot(u, v)[:, None] * u) / det,
    )


def stiffness(q, P, nodes, *, mirrored=True):
    """First variations of membrane strain and curvature in the flat chart.
    For symmetric problems double off-diagonal weights on the mirrored half.
    Independent left/right commands require both halves and no elimination.
    The third component of each strain vector is engineering shear.
    """
    a, w = np.polynomial.legendre.leggauss(nodes)
    t = (np.arange(112)[:, None] + (a + 1) / 2).ravel()
    i, j = (
        np.triu_indices(len(t))
        if mirrored
        else np.indices((len(t), len(t))).reshape(2, -1)
    )
    weight = np.tile(w * 150 / 224, 112)
    wt = weight[i] * weight[j]
    if mirrored:
        wt *= np.where(i == j, 1, 2)
    _, U, V, B, C, D = basis(t[i], t[j], 1)
    u, v = U @ q, V @ q
    n, g, k = diff_normal(u, v)
    A = project(U, u)
    Z = project(V, v)
    R = project(U, v) + project(V, u)

    def bend(M):
        z = M @ q
        T = M - U.multiply(dot(z, g)[:, None]) - V.multiply(dot(z, k)[:, None])
        return project(T, n)

    J, K, L = bend(B), bend(D), bend(C) * 2

    def energy(T, W, R, F):
        def add(M, scale):
            M = M @ P
            return M.T @ M.multiply((wt * scale * F)[:, None])

        return (
            add(T + W, (1 + nu) / 2) + add(T - W, (1 - nu) / 2) + add(R, (1 - nu) / 2)
        )

    c = E * h / (1 - nu**2)
    return energy(A, Z, R, c) + energy(J, K, L, c * h * h / 12)


def touches(q, v, f, P, station=y):
    """Linearize each contact at the closest material point on the skin.
    Include change of surface normal from both tangents at each vertex.
    """
    out = []
    norms = []
    for s in [-1, 1]:
        z, n, idx = high(v, f, s, x, station)
        pt = n * travel_radius + [x, station, z]
        w = np.linalg.lstsq(np.c_[v[idx], np.ones(3)].T, np.r_[pt, 1], rcond=None)[0]
        assert w.min() > -1e-8
        S, U, V = basis(idx % 225, idx % 50625 // 225, 2)[:3]
        N, g, k = diff_normal(U @ q, V @ q)
        l = 0.036 * np.where(idx < 50625, 1, -1)
        D = (
            project(S, np.tile(n, (3, 1)))
            - project(U.multiply((l * (g @ n))[:, None]), N)
            - project(V.multiply((l * (k @ n))[:, None]), N)
        )
        out.append((w @ D) @ P)
        norms.append(n)
    return np.array(out), np.array(norms)


def solve(H, F):
    H = sp.tril(H, format="coo")
    b = matrix(F)
    cholmod.linsolve(spmatrix(H.data, H.row.astype("l"), H.col.astype("l"), H.shape), b)
    return np.array(b)


def modes(q, v, faces, nodes, station):
    _, _, _, P, _, pos, _ = grid()
    # Ideal no-slip point pivots. One wing and one front site on the
    # positive side, plus their mirrors. Independent of the punches.
    S = basis(np.array([34, 221]), np.array([17, 60]), 2)[0]
    G = sp.block_diag([S] * 3, format="csr") @ P
    A, n = touches(q, v, faces, P, station)
    H = stiffness(q, P, nodes)
    # Stabilise the free rigid modes only on the constrained subspace.
    # Eliminate the six reaction components with G X = 0, so G.T G
    # contributes no force. Each symmetric load is applied twice.
    Y = solve(H + G.T @ G, np.column_stack((2 * A.T, G.T.toarray())))
    R = -np.linalg.solve(G @ Y[:, 2:], G @ Y[:, :2])
    X = Y[:, :2] + Y[:, 2:] @ R
    np.testing.assert_allclose(G @ X, 0, atol=1e-9)
    np.testing.assert_allclose(H @ X, 2 * A.T + G.T @ R, atol=1e-9)
    C = A @ X
    np.testing.assert_allclose(C, C.T, atol=1e-8)
    assert np.linalg.eigvalsh(C).min() > 0

    return C, n, X, R, pos, A, H


def response(q, v, faces, nodes):
    C, n, X, R, pos, A, H = modes(q, v, faces, nodes, y)

    def drive(lower, upper, modulus=E, spring=pad):
        # Command measured tip travel, positive inward on both sides.
        # Total normal travel = sheet response + pad compression.
        scale = E / modulus
        b = abs(n[:, 2]) * [lower, upper]
        force = np.linalg.solve(C * scale + np.eye(2) / spring, b)
        if force.min() < 0:
            raise ValueError("contact would require tension")
        move = X @ force * scale
        np.testing.assert_allclose(A @ move + force / spring, b, atol=1e-11)
        np.testing.assert_allclose(
            move @ (H @ move) / scale, 2 * force @ (A @ move), atol=1e-12
        )
        return quantize(q + pos(move)), force * 1000, (R @ force).reshape(3, 2).T * 500

    return C, drive


def solids(nets):
    data = subprocess.check_output(
        [root / "probe72", "--whole"], input=np.stack(nets).astype("<f8").tobytes()
    )
    return np.fromstring(data, sep=" ").reshape(len(nets) - 1, 10)


def skin(q):
    j, i = np.indices((225, 225)).reshape(2, -1)
    S, U, V = basis(i, j, 2)[:3]
    N = np.cross(U @ q, V @ q)
    N *= h / 2 / np.linalg.norm(N, axis=1)[:, None]
    return np.vstack([S @ q + N, S @ q - N])


def invalid_edges(q, bad):
    # Opposite signs certify coplanarity somewhere inside the interval.
    # Bound both segment parameters there by all multilinear corners.
    from itertools import product

    j = 50625 + 225 * edges[:, 1] + edges[:, 0]
    a, b = [v[j] for v in [skin(q), skin(bad)]]
    for dtype in ("<f8", "<f4"):
        ends = [at(v.astype(dtype)) for v in (a, b)]
        signs = [exact_dot(cross(u, v), w) for u, v, w in ends]
        assert signs[0] * signs[1] < 0
        for s, t, r, l in product(range(2), repeat=4):
            axis = cross(ends[s][0], ends[t][1])
            u, v, w = ends[r][0], ends[l][1], ends[r][2]
            denom = exact_dot(axis, cross(u, v))
            assert 0 < exact_dot(axis, cross(w, v)) < denom
            assert 0 < exact_dot(axis, cross(ends[l][2], u)) < denom
    print("rejected: paired 20 um stroke crosses the folded mesh edges")


def generate():
    q = getq("recover", 873, 19)
    g, f = read()
    np.testing.assert_allclose(skin(q), g[-1], atol=1e-10, rtol=0)
    coarse, _ = response(q, g[-1], f, 3)
    C, drive = response(q, g[-1], f, 4)
    change = float(np.max(abs(coarse / C - 1)))
    if change > 0.01:
        raise ValueError("quadrature sensitivity")
    print("compliance, mm/N", C, "quadrature change", change)
    for modulus in [1100, E, 4400]:
        print(
            "trial E", modulus, "load increment mN", drive(0, step * count, modulus)[1]
        )
    invalid_edges(q, drive(0.02, 0.02)[0])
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
    bad = solids([q, drive(0, 0.080)[0]])[0]
    if not bad[1] or not bad[9]:
        raise ValueError("expected a strain witness at 80 um")
    print("rejected: 80 um upper stroke, strain witness", bad)
    nets = [q]
    levels = []
    for i in range(count + 1):
        z, loads, reactions = drive(0, step * i)
        if i:
            nets.append(z)
        assert np.max(loads) < 3
        levels.append(
            {
                "um": i * 10,
                "lower": round(loads[0], 6),
                "upper": round(loads[1], 6),
                "reactions": np.round(reactions, 6).tolist(),
            }
        )
    rows = solids(nets)
    assert np.isfinite(rows).all()
    for j, r in enumerate(rows):
        if not (
            r[0] == j
            and r[1] == 0
            and r[3] >= 0.98
            and r[4] <= 1.02
            and r[5] == r[6] == 1
            and r[8] >= 112**2
            and r[9] == 0
        ):
            raise ValueError(r)
    print(rows)
    raw = pack(nets, start)
    parent = json.loads(Path("src/physics/recover.json").read_text())["hash"]
    report = {
        "parent": parent,
        "hash": hashlib.sha256(raw).hexdigest(),
        "count": start + count,
        "spans": count,
        "modulus": E,
        "poisson": nu,
        "thickness": h,
        "pad": pad,
        "compliance": np.round(C, 6).tolist(),
        "levels": levels,
    }
    for target, blob in [
        (Path("public/physics/deflection.bin"), raw),
        (
            Path("src/line/deflection.json"),
            (json.dumps(report, indent=2) + "\n").encode(),
        ),
    ]:
        if "--write" in sys.argv:
            target.write_bytes(blob)
        elif target.read_bytes() != blob:
            raise ValueError("response changed, rerun independent verification")
    return nets, levels


def replay(nets, levels):
    """Audit actual JS coordinates, independent of the generator's Python mesh."""
    from trimesh.triangles import closest_point, points_to_barycentric

    data = (root / "B09-deflection.grid").read_bytes()
    n, m, k = np.frombuffer(data, "<u4", 3).tolist()
    if (n, m, k) != (101250, 202496, count):
        raise ValueError("rerun node scripts/line.ts")
    faces = np.frombuffer(data, "<u4", m * 3, 12).reshape(-1, 3)
    xyz = np.frombuffer(data, "<f8", offset=12 + m * 12).reshape(k + 1, n, 3)
    g, f = read()
    np.testing.assert_array_equal(faces, f)
    np.testing.assert_array_equal(g[-1], xyz[0])
    for z, v in zip(nets, xyz, strict=True):
        np.testing.assert_allclose(skin(z), v, atol=1e-10, rtol=0)
    bands = json.loads(Path("src/physics/recoverRays.json").read_text())["bands"]
    # The tips are measured in the shaft frame. The extra stroke keeps all
    # clamp points and the two lower ball centres stationary.
    rows = np.loadtxt(root / "B09-press.csv", delimiter=",", skiprows=1)[386:395]
    np.testing.assert_array_equal(rows[4:, 1:], rows[4::-1, 1:])
    np.testing.assert_allclose(
        rows[:5, 4] - rows[0, 4], -np.arange(5) * step, atol=1e-12
    )
    np.testing.assert_array_equal(rows[:, 3], np.repeat(rows[0, 3], 9))
    tools = np.array(
        [[[s * x, y, z - 120] for s in [-1, 1] for z in row[3:5]] for row in rows[:5]]
    )

    def closest(v, center):
        mask = np.linalg.norm(v - center, axis=1) < 4
        ids = faces[mask[faces].any(1)]
        tri = v[ids]
        p = closest_point(tri, np.tile(center, (len(ids), 1)))
        d = np.linalg.norm(p - center, axis=1)
        i = int(d.argmin())
        bar = points_to_barycentric(tri[i : i + 1], p[i : i + 1])[0]
        assert bar.min() >= -1e-8
        bar = bar.clip(min=0)
        return d[i], bar / bar.sum(), ids[i]

    for single in [False, True]:
        verify(data, k, 224, gpu=single)
        pos = xyz.astype("f4").astype("f8") if single else xyz
        check_pair(pos)
        candidate = audit(faces, pos, True, True)
        for old, new in zip(bands, candidate, strict=True):
            # The UI evaluates an existing superset of intersected faces.
            if old["x"] != new["x"] or not set(map(tuple, new["faces"])) <= set(
                map(tuple, old["faces"])
            ):
                raise ValueError("extend the column stencil")
        err = witness = lateral = 0
        for i, v in enumerate(pos):
            for j, center in enumerate(tools[i]):
                d, _, _ = closest(v, center)
                expected = levels[i]["upper" if j % 2 else "lower"]
                err = max(err, abs((travel_radius - d) * pad * 1000 - expected))
                if i:
                    _, b, ids = closest(
                        (pos[i - 1] + v) / 2, (center + tools[i - 1, j]) / 2
                    )
                    # A fixed material point stays on the affine triangle,
                    # distance is convex in time, so the endpoints suffice.
                    for t in [i - 1, i]:
                        delta = b @ pos[t, ids] - tools[t, j]
                        witness = max(witness, np.linalg.norm(delta))
                        lateral = max(lateral, abs(delta[0]))
        print("maximum load residual mN", err, "continuous contact bound mm", witness)
        print("roller band offset mm", lateral)
        if err > 0.006 or witness + 0.008 >= 2.5 or lateral >= 1.8:
            raise ValueError("inconsistent tip contact")


if __name__ == "__main__":
    nets, levels = generate()
    if "--write" not in sys.argv:
        replay(nets, levels)
