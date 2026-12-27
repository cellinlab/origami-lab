"""Correct the neck and tail drift while compressing the same four layers.

All distances in mm. recovery_stage schedules the anchor correction, wing motion,
local pressure at the three innermost stations and hub recovery. The
penalty weights are geometric controls, not measured contact forces.
"""

import json
from pathlib import Path

import numpy as np
from closure import pack
from edge_pair import edges
from generate import quantize
from infeed import getq
from motion import D, basis
from nest import Nest, grid
from scipy import sparse as sp
from turn import active, middle


class Recover(Nest):
    mode = 2
    recovery_stage = 0

    def step(self, q):
        H, g, C, x = super().step(q)
        K, r, w, rho, W, d, l = (
            (32000, 0.035, 210, 0.18, 4400, 0.14, 35)
            if not self.recovery_stage
            else (21000, 0.04, 190, 0.22, 2400, 0.19, 31)
        )
        z = self.sheet.S @ q
        delta = (self.prev - z)[self.end]
        H += K * self.pin.T @ self.pin
        g += K * r * self.pin.T @ delta.T.ravel()
        a, b = self.a, self.b
        n = len(a)
        # Follow the tutorial marks and regularize spatial velocity.
        ids = [
            np.argmin(np.hypot(a - i, b - j)) for i, j in [(0, 0), (0, 75), (75, 75)]
        ]
        A = self.T[[i + n * j for i in ids for j in range(3)]]
        e = (self.goal - z)[ids]
        U = A.T.multiply(np.repeat([W * 0.8, W, 2.3 * W], 3))
        H += U @ A
        g += U @ ((e / np.linalg.norm(e, axis=1)[:, None]) * d).ravel()
        H += l * self.gradient
        A, air = self.gap_rates(q, grid)
        G = A.T.multiply(np.tile([w, w, w * 0.2], len(grid)))
        H += G @ A
        g += G @ (-np.minimum(rho, np.maximum(0, air - 0.1) * 0.19)).ravel()
        if self.recovery_stage >= 1:
            ids = np.flatnonzero(a * a + b * b < 17**2)
            e = (self.goal - z)[ids]
            A = self.T[[j + n * k for j in ids for k in range(3)]]
            weights = 7800 * (a[ids] + b[ids] == 0) + 5 * np.exp(
                -(a[ids] ** 2 + b[ids] ** 2) / 80
            )
            U = A.T.multiply(np.repeat(weights, 3))
            H += U @ A
            g += U @ ((e / np.linalg.norm(e, axis=1)[:, None]) * 0.19).ravel()
        if self.recovery_stage >= 2:
            K, u, v, t = self.guard()
            rates, _ = self.gap_rates(q, [3.17, 4, 5])
            A = rates[[0, 2, 3, 5, 6, 8]]
            U = A.T.multiply(K * np.array([1, t, 0.24, 0.25 * t, 0.065, 0.05 * t]))
            H += U @ A
            g += U @ np.array([-u, -v, -u * 0.87, -v, -u * 0.75, -v])
        if self.recovery_stage >= 3:
            K, d = 5500, 0.12
            i = np.argmin(np.hypot(a - 75, b - 75))
            A = self.T[[i + j * n for j in range(3)]]
            e = (self.goal - z)[i]
            H += K * A.T @ A
            g += K * A.T @ (e * (d / np.linalg.norm(e)))
        return H, g, C, x

    def guard(self):
        if self.recovery_stage == 2:
            return 5000, 0.14, 0.03, 1.8
        return 8500, 0.14, 0.10, 0.4

    def advance(self, q, k):
        n, tol, projection = [
            (62, 0.019744, (0.24, 0.15, 0.025, 0.004, 0.94)),
            (62, 0.019744, (0.223, 0.18, 0.025, 0.004, 0.94)),
            (60, 0.019764, (0.265, 0.115, 0.018, 0.002, 0.96)),
            (68, 0.01979, (0.18, 0.14, 0.022, 0.001, 0.936)),
            (54, 0.01993, (0.185, 0.16, 0.022, 0.001, 0.936)),
        ][self.recovery_stage]
        p = self.move(q, iterations=n, tolerance=tol, projection=projection)
        # Project the endpoint itself, not an average of neighbouring poses.
        if self.recovery_stage >= 4 or (self.recovery_stage == 3 and k == 1):
            return middle(self, p, p, quarter=False)[0]
        return p


def edge_positions(q):
    # The second skin at the two diagonals of the 224-cell display grid.
    # Mirror symmetry in the control map also moves the other side.
    S, U, V = basis(edges[:, 0], edges[:, 1], 2)[:3]
    n = np.cross(U @ q, V @ q)
    n /= np.linalg.norm(n, axis=1)[:, None]
    return S @ q - 0.036 * n, S


def protect(q):
    (a, b, c, d), S = edge_positions(q)
    t = np.cross(b - a, d - c)
    t /= np.linalg.norm(t)
    h, l, _ = np.linalg.solve(np.array([b - a, c - d, t]).T, c - a)
    B = (1 - h) * S[0] + h * S[1] - (1 - l) * S[2] - l * S[3]
    return h, l, (a - c) @ t, sp.hstack([B * x for x in t], format="csr")


def correct(m, q, iters=24):
    # Recompute both normals at each iteration. Only linearise the
    # mid-surface translations and enforce the stretch constraints again.
    # Negative gap keeps the starting handedness. Units are mm.
    y = m.project(q)
    J = m.membrane(q)
    H = (J.T @ J + m.B + sp.eye(J.shape[1]) * 0.01) * 0.00055
    for i in range(iters):
        p = m.pos(y)
        h, l, g, B = protect(p)
        B = B @ m.grid[3]
        A, e = active(m, p, 0.01978, 0.00033)
        err = max(g + 0.0015, 0)
        if not (0 < h < 1 and 0 < l < 1):
            raise ValueError("edge contact moved to an endpoint")
        if max(e) < 0.000014 and err < 0.00008:
            return quantize(p)
        w = np.clip(1 + e / 0.00033, 0.01, 1) ** 2
        R = H + A.T @ A.multiply(w[:, None]) + 0.12 * B.T @ B
        b = A.T @ (w * np.maximum(e, 0)) + 0.12 * B.T.toarray().ravel() * err
        d = m.sheet.solve(R, b)
        y -= d * min(0.9, 0.0035 / max(abs(d).max(), 1e-15))
    raise ValueError("projection")


def generate():
    seed = np.memmap(D / "kami.seed", dtype="<f8", mode="r", shape=(480, 115**2, 3))
    m = Recover(seed[0])
    path = [getq("nest", 845, 28)]
    for recovery_stage, steps in enumerate([4, 3, 4, 2, 6]):
        m.recovery_stage = recovery_stage
        for k in range(steps):
            path.append(m.advance(path[-1], k))
            print(recovery_stage, k, len(path) - 1, flush=True)
    # Retain just four vertices per pose as a negative control for the
    # chart. These are never part of the animated three-dimensional mesh.
    witness = json.loads(Path("src/physics/rejectedEdges.json").read_text())
    if not np.array_equal(np.stack([edge_positions(q)[0] for q in path[-7:]]), witness):
        raise ValueError("different failed edge witness")
    # Keep the predictor trajectory separate from the mesh corrections.
    # Only the corrected path may be replayed or tested for acceptance.
    for i in range(len(path) - 5, len(path)):
        path[i] = correct(m, path[i])
    return pack(path, 873)


if __name__ == "__main__":
    result = generate()
    (D / "recover.bin").write_bytes(result)
    if result != Path("public/physics/recover.bin").read_bytes():
        raise ValueError("different controls, repeat checks")
