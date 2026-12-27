"""B09-H. Local tangents for an actual pair of compliant fingers at one site.

One independent load case per commanded advance. The trajectory remains
prescribed and the increments must not be summed as a material history.
Use N, mm, MPa internally. Report mN and micrometres.
"""

import argparse
import itertools
import json
from pathlib import Path

import numpy as np
from alternate_path import decode, stagger
from brace_beam import compliance_at
from deflection import basis, diff_normal, project, solve, stiffness
from scipy import sparse as sp

# Two identical compression springs. The actuator positions compensate
# static sag and the preload at contact, not changes in the sheet reaction.
spring = 0.50
overhang = 101.07494630
combined = 1 / (1 / spring + compliance_at(overhang))
preload = 0.020
width = 115
size = width**2
site = 203
station = np.arange(225)
seam = basis(station, station, 2)[0]
out = Path("src/line/braceLoad.json")


def contacts(q):
    # Four jaw midpoints, two upper skin marks, then one centre pivot.
    # Columns in X,Y,Z blocks, rows in groups of three per contact.
    i = np.array([34, 17, 221, 60, 112, 4, site])
    j = np.array([17, 34, 60, 221, 4, 112, site])
    B, U, V = basis(i, j, 2)[:3]
    n, g, k = diff_normal(U @ q, V @ q)
    A = project(U, n)
    C = project(V, n)
    depth = np.array([0, 0, 0, 0, 0.036, 0.036, 0])
    rows = []
    for axis in range(3):
        unit = np.broadcast_to(np.eye(3)[axis], n.shape)
        rows.append(
            project(B, unit)
            - A.multiply((depth * g[:, axis])[:, None])
            - C.multiply((depth * k[:, axis])[:, None])
        )
    G = sp.vstack(rows, format="csr")
    return G[np.arange(21).reshape(3, -1).T.ravel()]


def check(q, delta, nodes):
    G = contacts(q)
    H = stiffness(q, sp.eye(3 * size, format="csr"), nodes, mirrored=False)
    # Let Gx=d. Stabilize the six rigid modes with G'G, then subtract
    # that known artificial reaction from the reduced stiffness matrix.
    Y = solve(H + G.T @ G, G.T.toarray())
    inv = np.linalg.inv(G @ Y)
    F = inv - np.eye(21)
    X = Y @ inv
    np.testing.assert_allclose(G @ X, np.eye(21), atol=1e-9)
    np.testing.assert_allclose(H @ X, G.T @ F, atol=1e-9)
    np.testing.assert_allclose(F, F.T, atol=1e-9)
    d = G @ delta.T.ravel()
    np.testing.assert_array_equal(d[-3:], np.zeros(3))
    J = F[-3:, -3:]
    assert np.min(np.linalg.eigvalsh(J)) > 0
    free = -np.linalg.solve(J, F[-3:] @ d)
    # Sticking in X,Y, with opposed vertical springs acting at the same
    # mid-surface point. Reject a loss of normal contact on either side.
    held = d.copy()
    held[-1] = -(F[-1] @ d) / (J[2, 2] + 2 * combined)
    force = (F @ held).reshape(-1, 3)
    np.testing.assert_allclose(force[-1, 2], -2 * combined * held[-1], atol=1e-10)
    np.testing.assert_allclose(force.sum(0), np.zeros(3), atol=1e-9)
    pads = spring * preload + combined * np.array([-1.0, 1.0]) * held[-1]
    assert pads.min() > 0
    # Equal shear sharing. Each pad must satisfy its own friction cone.
    shear = np.linalg.norm(force[-1, :2])
    mu = shear / (2 * pads.min())

    def peak(b):
        return np.linalg.norm(seam @ (X @ b).reshape(3, -1).T, axis=1).max()

    return [
        1000 * v
        for v in [
            np.linalg.norm(free),
            abs(held[-1]),
            peak(np.r_[d[:-3], free]),
            peak(held),
            *pads,
            shear,
            *np.linalg.norm(force[4:6], axis=1),
        ]
    ] + [mu]


def run(write):
    info = json.loads(Path("src/line/alternate.json").read_text())
    q = stagger(decode("alternate"))
    rows = []
    for i, (a, b) in enumerate(itertools.pairwise(q)):
        row = check(a, b - a, 3)
        print(i + 1, *np.round(row, 6), flush=True)
        rows.append(row)
    # Quadrature convergence on both first moves and largest demands.
    data = np.array(rows)
    ids = sorted({0, len(rows) // 2, *map(int, data.argmax(axis=0))})
    for i in ids:
        ref = check(q[i], q[i + 1] - q[i], 4)
        err = abs(data[i] - ref) / np.maximum(data.max(axis=0), 1.0e-10)
        print("quadrature", i + 1, max(err), flush=True)
        assert max(err) < 0.05
    payload = {
        "parent": info["hash"],
        "site": site,
        "spring": spring,
        "overhang": overhang,
        "effective": combined,
        "preload": preload,
        "rows": np.round(data, 8).tolist(),
    }
    if write:
        out.write_text(json.dumps(payload, separators=(",", ":")) + "\n")
    else:
        ref = json.loads(out.read_text())
        np.testing.assert_allclose(ref.pop("rows"), payload.pop("rows"), atol=1.0e-6)
        assert ref == payload
    print("max", data.max(axis=0), "min", data.min(axis=0))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--write", action="store_true")
    run(parser.parse_args().write)
