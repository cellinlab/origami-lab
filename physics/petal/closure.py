"""Propose an intact 72 µm continuation. No stiffness or measured load is inferred.

Run after generating kami.seed and the step 9 target. Do not use the result
without the independent solid, mesh and material-order checks.
"""

import gzip
import struct

import numpy as np
from bend import steering
from generate import quantize, scale
from kami import Midpoints, scan72
from motion import D, basis
from relieve import Relief
from scipy import sparse as sp
from scipy.ndimage import maximum_filter


class Continue(Midpoints):
    def __init__(self, initial):
        super().__init__()
        self.sheet = Relief(4)
        a, b, S = self.sheet.a, self.sheet.b, self.sheet.S
        self.goal = self.sheet.goal(9)
        self.prev = S @ initial
        self.pairs = self.sheet.separation(self.grid[4])
        P = self.grid[3]

        def vector(M):
            return sp.block_diag([M] * 3, format="csr")

        T = vector(S) @ P
        self.mass = T.T @ T + sp.eye(P.shape[1]) * 0.002
        self.gradient = P.T @ vector(self.U.T @ self.U + self.V.T @ self.V) @ P

        # Remove the old motion prior in Repair.B to use a different guide.
        def corners(r):
            return np.exp(-(a * a + (150 - b) ** 2) / r) + np.exp(
                -((150 - a) ** 2 + (150 - b) ** 2) / r
            )

        old = 0.01 * (1 + np.exp(-a * a / 145) + 6 * corners(140))
        self.curvature = (
            self.B
            - sp.eye(P.shape[1]) * 0.000002
            - T.T @ T.multiply(np.tile(old**2, 3)[:, None])
        )
        self.lock = np.clip(corners(85) * 1.6, 0, 1)[:, None]
        w = (
            1
            + 5 * corners(85)
            + 1.1 * np.exp(-a * a / 270)
            + 1.3 * np.exp(-(self.sheet.zone**2) / 270)
        )
        self.arm = T.T.multiply(np.tile(w, 3))
        # Gaussian displacement guides on tip, edge, hub and resting corners.
        markers = [(0, 0), (0, 75), (75, 75), (0, 150), (150, 150)]
        ids = [np.argmin(np.hypot(a - x, b - y)) for x, y in markers]
        weights = sum(
            np.exp(-((a - a[i]) ** 2 + (b - b[i]) ** 2) / 80) * c
            for i, c in zip(ids, [1, 0.7, 1, 2, 2], strict=True)
        )
        self.press = T.T.multiply(np.tile(weights * 0.0006, 3))
        self.tip = 1 + 0.8 * np.exp(-(a * a + b * b) / 140)[:, None]
        self.end = ids[3:]
        self.pin = T[[i + len(a) * d for d in range(3) for i in self.end]]
        self.guides = self.press @ T
        # Slow rotation of the old neck and tail folds, without freezing their positions.
        patch, _ = steering(a, b, False)
        self.hold = 0.1 * sum(
            P.T @ vector(M.T @ M.multiply(patch[:, None])) @ P for M in [self.U, self.V]
        )

    def peaks(self, Q, limit, margin):
        n = self.density
        raw = np.ascontiguousarray(Q, dtype="d")
        r = np.zeros((n * 112 + 1,) * 2)
        scan72.scan(raw.ctypes.data, n, r.ctypes.data)
        self.peak = r.max()
        i, j = np.nonzero(r > limit - margin)
        if not len(i):
            return None
        keep = (r[i, j] >= maximum_filter(r, size=3)[i, j]) | (
            (i % 3 == 0) & (j % 3 == 0)
        )
        return basis(i[keep], j[keep], n)[1:]

    def proposal(self, q):
        x = self.project(q)
        C, _ = self.pairs(q, x)
        J = self.membrane(q)
        H = (
            2 * self.curvature
            + 0.0015 * self.gradient
            + 0.000008 * self.mass
            + J.T @ J
            + self.guides
        )
        z = self.sheet.S @ q
        delta = self.goal - z
        v = delta / np.maximum(np.linalg.norm(delta, axis=1), 16)[:, None] * 0.18
        v[:, 0] *= 1.3
        v *= self.tip
        v += self.lock * ((self.prev - z) * 0.01 - v)
        rhs = self.press @ v.T.ravel() + 5e-8 * (self.arm @ delta.T.ravel())
        H += self.pin.T @ self.pin
        rhs += 0.004 * (self.pin.T @ (self.prev - z)[self.end].T.ravel())
        H += self.hold
        self.density = 6
        A, e = self.evaluate(x, 0.0169, 0)
        wt = 85 * (0.0004 / np.maximum(0.01968 - (e + 0.0169), 0.00008)) ** 3
        G = C[C @ x < 0.14]
        H = H + 0.4 * (G.T @ G)
        rhs = (
            rhs
            - A.T @ (wt * 0.015 * np.maximum(0, e + 0.0169 - 0.01945))
            + 0.4 * (G.T @ np.clip(0.116 - G @ x, 0, 0.01))
        )
        d = self.sheet.solve(H + A.T @ A.multiply(wt[:, None]), rhs)
        # Recompute active strains at the *new* pose. Accumulate resistance
        # to bringing earlier peaks back while correcting the next one.
        M = 0.01 * (H + 0.00045 * self.mass) + 0.003 * A.T @ A.multiply(
            np.minimum(1, wt)[:, None]
        )
        self.density = 12
        for it in range(9):
            y = quantize(self.pos(x + d))
            A, e = self.evaluate(self.project(y), 0.01948, 0.00018)
            if self.peak < 0.019665 or it == 8:
                return y
            w = np.clip((e + 0.00018) / 0.00033, 0.01, 1.0) ** 2
            T = A.T @ A.multiply(w[:, None])
            d -= self.sheet.solve(M + T, A.T @ (w * np.maximum(e, 0))) * 0.88
            M += 0.1 * T


def pack(nets, start=510):
    idx = np.triu_indices(115)

    def half(q):
        values = q.reshape(115, 115, 3)[idx] * scale
        if not np.array_equal(values, np.rint(values)):
            raise ValueError("unquantized")
        return values.astype("i8").ravel()

    prev = half(nets[0])
    result = bytearray(struct.pack("<4I", 0x31534C43, start, len(nets) - 1, len(prev)))
    result += prev.astype("<i4").tobytes()
    for net in nets[1:]:
        cur = half(net)
        result += (cur - prev).astype("<i4").tobytes()
        prev = cur
    return gzip.compress(result, compresslevel=9, mtime=0)


if __name__ == "__main__":
    raw = np.memmap(D / "kami.seed", dtype="<f8", mode="r", shape=(480, 115**2, 3))
    model = Continue(raw[0])
    nets = [raw[-1]]
    for k in range(24):
        nets.append(model.proposal(nets[-1]))
        print(k + 1, model.peak, flush=True)
    (D / "closure.bin").write_bytes(pack(nets))
