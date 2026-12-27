"""Advance the original sheet without letting the free rim leave the stack.

The three groups of guide displacements and relative weights steer a search.
Run the continuous tests on the decoded result before accepting a path.
"""

from pathlib import Path
import numpy as np
from reach import Reach
from motion import D
from infeed import getq
from closure import pack
from turn import middle

targets = [
    (0.24, 22, 0.5, 0.023, 19, 0.6, 1.4, 0.041, 55, 0.012, 0.18, 0.75),
    (0.1, 20, 0.55, 0.045, 35, 1.3, 1.1, 0.0, 45, 0.01, 0.12, 0.85),
    (0.132, 18, 0.7, 0.056, 29, 1.5, 1.4, 0.012, 65, 0.015, 0.164, 0.8),
]

# Number of steps, projection tolerance and a map from step index to
# additional intermediate pose (True also constrains the quarters).
phases = [
    (20, 0.019742, dict.fromkeys([8, 14, 16, 18, 19], False)),
    (3, 0.019745, {0: True, 1: False, 2: True}),
    (25, 0.019731, {0: False}),
]


class Squeeze(Reach):
    def step(self, q):
        self.stage = 2
        H, b0, C, x = super().step(q)
        a, b = self.a, self.b
        z = self.sheet.S @ q

        def guide(A, w, v):
            nonlocal H, b0
            K = A.T.multiply(w)
            H += K @ A
            b0 += K @ v

        n = len(a)
        X, Y, Z = self.T[:n], self.T[n : 2 * n], self.T[2 * n :]

        def patch(u, v, r, t):
            return np.exp(-(((a - u) / r) ** 2) - ((b - v) / t) ** 2)

        speed, top, lower, slide, near, hub, wing, force, weight, s, t, r = targets[
            self.phase
        ]
        guide(X + 0.10 * Y, patch(31.6, 118.4, 2.6, 3) * near, np.full(n, slide))
        p = patch(0, 105.3, 2.3, 9)
        guide(Z - 0.4 * Y, p * top, np.full(n, -speed))
        guide(X + 0.086 * Y, p * weight, np.full(n, force))
        d = self.goal - z
        vel = d / np.maximum(12, np.linalg.norm(d, axis=1)[:, None])
        w = hub * patch(75, 75, 10, 10) + wing * patch(0, 0, 14, 14)
        guide(self.T, np.tile(w, 3), (vel * t).T.ravel())
        guide(Z, patch(115, 125, 12, 17) * lower, np.full(n, r * speed))
        guide(X + 0.27 * Y, patch(17, 108.5, 2, 4) * 15.0, np.full(n, s))
        return H, b0 * (0.67 if self.phase == 2 else 1), C, x


def generate():
    seed = np.memmap(D / "kami.seed", dtype="<f8", mode="r", shape=(480, 115**2, 3))
    m = Squeeze(seed[0])
    path = [getq("reach", 680, 80)]
    for stage, (steps, tolerance, mid) in enumerate(phases):
        m.phase = stage
        for k in range(steps):
            q = path[-1]
            p = m.move(q, iterations=32, tolerance=tolerance)
            if k in mid:
                path.append(middle(m, q, p, quarter=mid[k])[0])
            path.append(p)
            print(stage, k, len(path) - 1, flush=True)
    return pack(path, 760)


if __name__ == "__main__":
    result = generate()
    (D / "squeeze.bin").write_bytes(result)
    if result != Path("public/physics/squeeze.bin").read_bytes():
        raise ValueError("different controls, repeat checks")
