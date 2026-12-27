"""Carry the free edge over the inner probe without losing the outside crease.

Rerun the independent continuous checks on decoded controls and closed shells
after any change to this search. Guide motion alone is not a load solution.
"""

from pathlib import Path

import numpy as np
from closure import pack
from infeed import Feed, getq
from motion import D
from turn import middle

# Count, projection tolerance, additional poses before the indexed endpoints
stages = [
    (27, 0.01976, {0, 11, 21, 23, 24, 25, 26}),
    (15, 0.01972, {10}),
    (25, 0.019735, {10, 11, 12, 13, 17}),
]


class Reach(Feed):
    def step(self, q):
        # Target displacements and least-squares weights, not measured forces.
        speed, weight, zt, hold, s, wing, back, side, extra, damping = [
            (0.32, 18, -0.45, 28, -0.003, 1.7, 0.014, 4, 0.046, 0.72),
            (0.27, 18, -0.48, 55, -0.047, 1.7, 0.014, 4, 0.04, 0.64),
            (0.034, 24, -0.4, 20, -0.009, 1.2, 0.012, 3, 0.025, 0.7),
        ][self.stage]
        a, b = self.a, self.b
        z = self.sheet.S @ q
        x = self.project(q)
        J = self.membrane(q)
        H = (
            32 * self.curvature
            + 0.03 * self.gradient
            + 320 * (J.T @ J)
            + self.hold * 0.1
            + self.mass * 0.002
        )
        rhs = np.zeros(H.shape[0])

        def guide(A, w, v):
            nonlocal H, rhs
            K = A.T.multiply(w)
            H += K @ A
            rhs += K @ v

        n = len(a)
        X, Y, Z = self.T[:n], self.T[n : 2 * n], self.T[2 * n :]

        def patch(u, v, r, t):
            return np.exp(-(((a - u) / r) ** 2) - ((b - v) / t) ** 2)

        # guide free edge with a velocity relative to the section
        g = patch(0, 105, 2.3, 9) * weight
        guide(X + 0.275 * Y, g, np.full(n, speed))
        guide(Z, g * 0.17, np.full(n, zt * speed))
        mid = patch(16.5, 110, 2.15, 2.0)
        guide(X + 0.198 * Y, mid * hold, np.full(n, s))
        # reduce lateral sliding near the central turn
        guide(X, patch(29, 118, 4, 5) * side, np.full(n, extra))
        guide(self.pin, np.full(6, 2600.0), (self.prev - z)[self.end].T.ravel() * back)
        d = self.goal - z
        v = d / np.maximum(10, np.linalg.norm(d, axis=1)[:, None])
        v[:, 0] *= 1.3
        w = (
            0.05 * patch(0, 55, 4, 50)
            + 0.35 * patch(0, 75, 7, 7)
            + 0.4 * patch(75, 75, 8, 8)
            + wing * patch(0, 0, 12, 12)
            + 0.002
        )
        guide(self.T, np.tile(w, 3), (v * 0.12).T.ravel())
        C, _ = self.pairs(q, x)
        g = C @ x
        C = C[g < 0.2]
        g = C @ x
        guide(C, np.full(len(g), 60.0), np.maximum(0, 0.119 - g))
        rhs = rhs * damping
        if self.stage == 2:
            # Recover the wing, side and hub. Bring the outside leaves closer
            # while the two existing in-plane guides keep the seam registered.
            w = (
                0.5 * patch(75, 75, 10, 10)
                + 0.7 * patch(0, 0, 11, 11)
                + 0.1 * patch(0, 75, 10, 10)
            )
            target = d / np.maximum(10, np.linalg.norm(d, axis=1)[:, None])
            guide(self.T, np.tile(w, 3), (target * 0.15).T.ravel())
            guide(Z, 0.3 * patch(120, 125, 12, 17), np.full(n, 0.105))
            guide(Z, 0.3 * patch(0, 105, 6, 14), np.full(n, -0.105 * 0.65))
        return H, rhs, C, x


def model():
    seed = np.memmap(D / "kami.seed", dtype="<f8", mode="r", shape=(480, 115**2, 3))
    return Reach(seed[0])


def advance(m, q, stage, k):
    _, tol, split = stages[stage]
    m.stage = stage
    p = m.move(q, iterations=36 if stage == 2 else 40, tolerance=tol)
    if k in split:
        return [middle(m, q, p, quarter=stage == 0 and k == 25)[0], p]
    return [p]


def generate():
    m = model()
    path = [getq("turn", 604, 76)]
    for stage, (steps, _, _) in enumerate(stages):
        for k in range(steps):
            path.extend(advance(m, path[-1], stage, k))
            print(stage, k, len(path) - 1, flush=True)
    return pack(path, 680)


if __name__ == "__main__":
    result = generate()
    (D / "reach.bin").write_bytes(result)
    if result != Path("public/physics/reach.bin").read_bytes():
        raise ValueError("path differs, repeat verification before replacing any data")
