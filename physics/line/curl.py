"""B10 reverse-side ball stroke, prescribed displacements in millimetres.

The projector proposes symmetric bends in the exposed corner only. Weights
and the sampled spacing target regularise this search. Recheck the decoded
nets, mesh and installed hardware independently before using the stroke.
"""

from relieve import Relief
from kami import Midpoints, scan72
from motion import basis, Petal
from generate import quantize
import numpy as np
from scipy import sparse as sp
from scipy.ndimage import maximum_filter
import gzip, struct
from pathlib import Path

D = Path(".work/reverse")
MIN_SUM = 144
ROW, COL = 154, 216
idx = np.array([207])
S, U, V, *_ = basis(idx, idx, 2)


def load(f):
    return np.fromfile(f, "<f8").reshape(-1, 115 * 115, 3)


class Climb(Midpoints):
    def __init__(self, gather=False):
        self.gather = gather
        self.start = MIN_SUM if gather else 170
        super().__init__()
        a, b = np.indices((115, 115))
        # Hold the two side pads and the first wing. Let the second leaf slide.
        mask = a + b >= self.start
        if gather:
            # Freeze both B10 side pad stencils even when the transverse
            # region becomes mobile. The two other corners remain fixed.
            mask &= ~((np.minimum(a, b) <= 34) & (np.maximum(a, b) >= 108))
        self.ids = ids = np.flatnonzero(
            abs(self.grid[3].T) @ np.tile(mask.ravel(), 3) > 0
        )
        i, j = np.triu_indices(113)
        go = (i + j >= self.start - 6) if gather else (i + j > 134)
        i, j = i[go], j[go]
        patch = self.S = basis(i, j, 1)[0]
        self.T = T = sp.block_diag([patch] * 3, format="csr") @ self.grid[3][:, ids]
        if gather:
            r2 = (i - ROW / 2) ** 2 + (j - COL / 2) ** 2
            self.ball = sp.block_diag([S] * 3, format="csr") @ self.grid[3][:, ids]
            self.tilt = sp.block_diag([U + V] * 3, format="csr") @ self.grid[3][:, ids]
            self.w = np.tile(0.000003 + 0.065 * np.exp(-r2 / 50), 3)
        else:
            r2 = (i - 109) ** 2 + (j - 109) ** 2
            self.w = np.tile(
                0.000025 * np.clip((i + j - 150) / 48, 0, 1) ** 2
                + 0.005 * np.exp(-r2 / 132),
                3,
            )
        # pure curvature, no old corner anchor
        a, b, (_, _, _, E, F, G) = self.grid[4](1)
        bend = (
            sp.block_diag([sp.vstack([E, F * np.sqrt(2), G])] * 3, format="csr")
            @ self.grid[3][:, ids]
        )
        self.B0 = (
            1.1 * bend.T @ bend
            + sp.eye(len(ids)) * 0.000018
            + T.T @ T.multiply(self.w[:, None])
        )
        self.pairs = Relief.separation(self, self.grid[4])
        self.n = 6

    def peaks(self, Q, limit, margin):
        n = self.n
        r = np.zeros((n * 112 + 1,) * 2)
        q = np.ascontiguousarray(Q, "d")
        scan72.scan(q.ctypes.data, n, r.ctypes.data)
        i, j = np.nonzero(r > limit - margin)
        ok = (i + j >= (self.start - 7) * n) & (i >= 6 * n)
        i, j = i[ok], j[ok]
        dense = maximum_filter(r, size=3)
        ok = (r[i, j] >= dense[i, j]) | ((i % 3 == 0) & (j % 3 == 0))
        self.maximum = r[i, j].max(initial=0)
        return basis(i[ok], j[ok], n)[1:] if np.any(ok) else None

    def step(self, q):
        ids = self.ids
        w = self.project(q)
        x = self.S @ q
        tip = (S @ q)[0]
        norm = np.cross((U @ q)[0], (V @ q)[0])
        norm /= np.linalg.norm(norm)
        speed = 0.45
        omega = 1 / 51
        target = speed * (
            np.tile(norm, (len(x), 1))
            + omega * np.c_[np.zeros(len(x)), tip[2] - x[:, 2], x[:, 1] - tip[1]]
        )
        target[:, 0] = 0
        if self.gather:
            # Symmetry reflects this command about the central plane.
            # Local x and z have the opposite sign after turnover.
            target = np.tile([0.12, 0.19, -0.051], (len(x), 1))
        self.n = 6
        J = self.membrane(q)[:, ids]
        C, _ = self.pairs(q, w)
        gap = C @ w
        C = C[:, ids]
        free = abs(C).sum(1).A1 > 1e-6
        C = C[free]
        gap = gap[free]
        G = C[gap < (0.217 if self.gather else 0.24)]
        H = J.T @ J * (370 if self.gather else 420) + self.B0 + 3 * G.T @ G
        rhs = self.T.T @ (target.T.ravel() * self.w)
        if self.gather:
            # Penalise pole translation and steer the contact inclination
            # back towards vertical as both edge cups fold in.
            T = sp.csr_matrix(norm.reshape(1, 3)) @ self.tilt
            H += 120 * T.T @ T + 0.4 * self.ball.T @ self.ball
            rhs += T.T @ np.array([-0.18])
        A, e = self.evaluate(w, 0.0175, 0.0001)
        if A is not None:
            A = A[:, ids]
            W = (
                np.clip(0.00075 / np.maximum(0.01988 - 0.0175 - e, 0.00001), 0, 2) ** 2
                * 1600
            )
            H += A.T @ A.multiply(W[:, None])
        d = Petal.solve(H, rhs)
        self.n = 10
        smooth, ridge, limit, clearance, step, goal = (
            (0.00002, 0.00004, 0.01959, 0.105, 0.012, 0.109)
            if self.gather
            else (0.00004, 0.00007, 0.01952, 0.108, 0.009, 0.112)
        )
        M = smooth * (J.T @ J * 3 + self.B0 + G.T @ G) + ridge * sp.eye(len(ids))
        for _ in range(17):
            v = w.copy()
            v[ids] += d
            p = quantize(self.pos(v))
            A, e = self.evaluate(v, 0.01938, 0.00025)
            g = gap + C @ d

            if A is None:
                break
            if self.maximum < limit and g.min(initial=1) > clearance:
                break
            A = A[:, ids]
            W = np.clip((e + 0.00025) / 0.00032, 0.01, 1) ** 2
            G = C[g < 0.12]
            R = A.T @ A.multiply(W[:, None]) + 0.28 * G.T @ G
            corr = Petal.solve(
                M + R,
                A.T @ (W * np.maximum(e, 0))
                + 0.28 * G.T @ np.minimum(g[g < 0.12] - goal, 0),
            )
            d -= min(0.78, step / max(abs(corr))) * corr
            M += 0.003 * R
        return p


def encode(nets):
    i, j = np.triu_indices(115)
    use = i + j >= MIN_SUM
    keys = 115 * i[use] + j[use]
    raw = struct.pack("<4I", 0x314C5243, len(nets) - 1, MIN_SUM, len(keys))
    for a, b in zip(nets, nets[1:]):
        d = (b - a)[keys] * (2**22)
        assert np.max(abs(d)) < 2**23 and np.all(d == np.rint(d))
        raw += d.astype("<i4").tobytes()
    (D / "curl.bin").write_bytes(gzip.compress(raw, compresslevel=9, mtime=0))


if __name__ == "__main__":
    model = Climb()
    frames = [load(D / "nets")[-1]]
    # Stop while the upward component of a frictionless normal force
    # still amounts to at least half its magnitude. Not a force solution.
    for k in range(125):
        q = model.step(frames[-1])
        normal = np.cross(U @ q, V @ q)[0]
        if -normal[2] < 0.5 * np.linalg.norm(normal):
            break
        frames.append(q)
    else:
        raise RuntimeError("inclination limit not reached")
    print("ball stroke", len(frames) - 1)
    edge = Climb(gather=True)
    _, du, dv, *_ = basis(np.array([ROW]), np.array([COL]), 2)
    for _ in range(90):
        q = edge.step(frames[-1])
        normal = np.cross(du @ q, dv @ q)[0]
        # A design envelope for the flexible lip. Stop before exceeding
        # 45 degrees at the suction centre, independently of ball tilt.
        if -normal[2] < np.linalg.norm(normal) / np.sqrt(2):
            break
        frames.append(q)
    else:
        raise RuntimeError("edge inclination limit not reached")
    print("total", len(frames) - 1)
    encode(frames)
