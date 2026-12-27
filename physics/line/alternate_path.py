"""Right edge first, then left. One half-profile, two disjoint time windows.

All distances in mm. Kinematic proposal only. Run check_alternate.py on
the decoded export before accepting any motion. No inference of forces.
"""

import gzip
import hashlib
import json
from pathlib import Path

import numpy as np
from closure import pack
from closure_order import station_y, xs
from deflection import diff_normal, project, skin
from draw_path import Traction
from infeed import expand
from motion import D, basis
from nest import seam
from scipy import sparse as sp
from turn import middle


def decode(name):
    blob = Path(f"public/physics/{name}.bin").read_bytes()
    report = json.loads(Path(f"src/line/{name}.json").read_text())
    assert report["hash"] == hashlib.sha256(blob).hexdigest()
    raw = gzip.decompress(blob)
    first = 892 if name == "draw" else 920
    assert tuple(np.frombuffer(raw, "<u4", count=4)) == (
        0x31534C43,
        first,
        report["spans"],
        20010,
    )
    delta = np.frombuffer(raw, "<i4", offset=16).reshape(report["spans"] + 1, 6670, 3)
    return [expand(row / 2**22) for row in delta.cumsum(0)]


def stagger(path):
    i, j = np.indices((115, 115)).reshape(2, -1)
    strip = abs(i - j) < 4
    for q in path:
        if not np.array_equal(q[strip], path[0][strip]):
            raise ValueError("movement across centre support")

    # The complete surface has one set of poles even during a one-sided pull.
    def pose(right, left):
        return np.where((i > j)[:, None], right, left)

    return [pose(q, path[0]) for q in path] + [pose(path[-1], q) for q in path[1:]]


def beam(q):
    v = skin(q)
    j = 4 * 225 + 112
    n = (v[j] - v[j + 50625]) / 0.072
    return (v[j] + n * 1.46)[1]


class SingleSide(Traction):
    def __init__(self, initial, first):
        super().__init__(initial)
        self.y = beam(first)
        self.guided = False
        i, j = np.indices((115, 115)).reshape(2, -1)
        # Eliminate all unknowns shared by cubic patches on the bisector
        # in both the predictor and strain correction solves.
        fixed = np.tile((abs(i - j) < 4).astype(float), 3)
        free = (np.abs(self.P).T @ fixed) == 0
        raw = self.sheet.solve

        def solve(H, b):
            r = np.zeros_like(b)
            r[free] = raw(H.tocsr()[free, :][:, free], b[free])
            return r

        self.sheet.solve = solve

    def step(self, q):
        H, b, C, x = super().step(q)
        drive = np.array([-0.106, 0.0, -0.086] if self.guided else [-0.078, 0, -0.074])
        b += 8000 * self.pull.T @ (drive - [-0.115, -0.07, -0.092])
        _, U, V = basis(np.array([112]), np.array([4]), 2)[:3]
        N, u, v = diff_normal(U @ q, V @ q)
        # Linearise ball-centre Y and vertical component of the normal.
        dU, dV = project(U, N), project(V, N)

        def dn(j):
            return -(u[0, j] * dU + v[0, j] * dV) @ self.P

        T = sp.vstack((self.pull[1] + 1.496 * dn(1), dn(2)), format="csr")
        hold = np.array([self.y - beam(q), min(0.015, 0.49 - N[0, 2])])
        W = T.T.multiply([60000, 120000])
        H += W @ T + 1800 * self.curvature
        b += W @ hold
        T, air = self.gap_rates(q, xs)
        rate = np.minimum(0.073, np.maximum(0, air - 0.082) * 0.20)
        w = 680.0 if self.guided else 750.0
        H += w * T.T @ T
        b -= w * T.T @ rate.ravel()
        if self.guided:
            # Keep the outer crease beyond the 16.53 mm observation ray.
            S, abscissa, slope = seam(q, station_y)
            A = sp.hstack([S, -slope * S, 0 * S], format="csr") @ self.P
            H += 32000 * A.T @ A
            b += 32000 * A.T @ np.array([max(-0.018, -16.63 - abscissa)])
        return H, b, C, x


def generate(count, splits):
    q = decode("draw")[-1]
    raw = np.memmap(D / "kami.seed", dtype="<f8", mode="r", shape=(480, 115**2, 3))
    model = SingleSide(raw[0], q)
    path = [q]

    def refine(a, b, depth=0):
        if depth in splits.get(str(k), []):
            mid = middle(model, a, b)[0]
            return refine(a, mid, depth + 1) + refine(mid, b, depth + 1)
        return [b]

    for k in range(count):
        model.guided = k >= 9
        speed, limit = (0.64, 0.019775) if model.guided else (1.0, 0.01972)
        v = model.move(
            q,
            iterations=46,
            tolerance=limit,
            projection=(speed, 0.03, 0.001, 0.002, 0.93),
        )
        path.extend(refine(q, v))
        q = v
        print(k + 1, len(path) - 1, flush=True)
    return pack(path, 920)


if __name__ == "__main__":
    report = json.loads(Path("src/line/alternate.json").read_text())
    if (
        generate(report["advances"], report["splits"])
        != Path("public/physics/alternate.bin").read_bytes()
    ):
        raise ValueError("different sequential guide trajectory")
