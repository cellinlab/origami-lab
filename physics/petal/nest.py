"""Move all three gaps of the four-ply packet toward contact.

Linearize at sixteen fixed stations. Guard the moving outer crease
at the edge of the original rectangle. Neither the linearization nor
the pressure weights certify the resulting motion.
"""

from pathlib import Path

import numpy as np
from closure import pack
from infeed import getq
from motion import D, basis
from scipy import sparse as sp
from scipy.optimize import brentq
from settle import Settle
from turn import middle

grid = [3.17, 4, 5, 6, 7, 8, 9, 10, 11, 11.47, 12, 13, 14, 15.1, 16, 16.53]


def seam(q, y=-10.85):
    def bs(b):
        a = np.array([(150 - b) * (np.sqrt(2) - 1)])
        return basis(a * 112 / 150, np.array([b * 112 / 150]), 1)[:3]

    def at(b):
        return (bs(b)[0] @ q)[0]

    u = brentq(lambda b: at(b)[1] - y, 107, 112)
    S, U, V = bs(u)
    v = ((V - (np.sqrt(2) - 1) * U) @ q)[0]
    return S, (S @ q)[0, 0], v[0] / v[1]


# step, weights (deep and upper), desired rates, smoothing,
# mark weight and travel, projection damping
phases = [
    (0.33, 290, 130, 0.13, 0.09, 22, 0.05, 0.25, 0.8),
    (0.36, 220, 105, 0.12, 0.16, 28, 0.18, 0.25, 0.9),
    (0.34, 330, 155, 0.14, 0.145, 44, 0.65, 0.185, 0.82),
]


class Nest(Settle):
    def gap_rates(self, q, stations):
        uv, air = self.section(q, stations, gaps=True)
        S, U, V = basis(*uv.reshape(-1, 2).T, 1)[:3]
        N = np.cross(U @ q, V @ q)
        N /= N[:, 2:]
        T = (
            sp.hstack([S.multiply(e[:, None]) for e in N.T], format="csr")
            @ self.grid[3]
        )
        ids = np.arange(len(stations) * 4).reshape(-1, 4)[:, :3].ravel()
        return T[ids] - T[ids + 1], air

    def step(self, q):
        H, g, C, x = super().step(q)
        _, w, w0, u, v, r, vel, d, _ = phases[self.mode]
        A, air = self.gap_rates(q, grid)
        W = A.T.multiply(np.tile([w0, w0, w], len(grid)))
        rate = -np.minimum([u, u, v], np.maximum(0, air - 0.08) * 0.23)
        H += W @ A
        g += W @ rate.ravel()
        # oppose mean-square velocity gradients
        H += r * self.gradient
        # bring paper marks toward goals
        a, b = self.a, self.b
        z = self.sheet.S @ q
        ids = [
            np.argmin(np.hypot(a - i, b - j)) for i, j in [(0, 0), (0, 75), (75, 75)]
        ]
        A = self.T[[i + len(z) * j for i in ids for j in range(3)]]
        M = (self.goal - z)[ids]
        K = 1500 * vel
        H += K * A.T @ A
        g += K * A.T @ ((M / np.linalg.norm(M, axis=1)[:, None]) * d).ravel()
        if self.mode == 2:
            S, x0, slope = seam(q)
            A = sp.hstack([S, -slope * S, 0 * S], format="csr") @ self.grid[3]
            H += 18000 * A.T @ A
            g += 18000 * A.T @ np.array([-16.66 - x0])
        return H, g, C, x

    def advance(self, q):
        s, *_, damp = phases[self.mode]
        return self.move(
            q,
            iterations=48 if self.mode == 2 else 36,
            tolerance=0.019721 if self.mode == 2 else 0.019747,
            projection=(s, 0.58 * damp, 0.04, 0.013, 0.91),
        )


def generate():
    seed = np.memmap(D / "kami.seed", dtype="<f8", mode="r", shape=(480, 115**2, 3))
    model = Nest(seed[0])
    path = [getq("settle", 817, 28)]
    for mode, steps in enumerate([6, 2, 18]):
        model.mode = mode
        for k in range(steps):
            q = path[-1]
            p = model.advance(q)
            if (mode, k) in [(0, 0), (2, 8)]:
                path.append(middle(model, q, p, quarter=False)[0])
            path.append(p)
            print(mode, k, len(path) - 1, flush=True)
    return pack(path, 845)


if __name__ == "__main__":
    result = generate()
    (D / "nest.bin").write_bytes(result)
    if result != Path("public/physics/nest.bin").read_bytes():
        raise ValueError("different controls, repeat checks")
