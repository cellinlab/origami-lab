"""Guide the two material sites inwards with the original four clamps.
The least-squares weights are kinematic controls, not physical forces.
Reproduce the decoded trajectory before accepting it for use in the line.
"""

from pathlib import Path

import numpy as np
from deflection import basis, getq, grid, pack
from motion import D
from recover import Recover, correct, protect
from scipy import sparse as sp
from turn import middle


def sites(cols, rows, P):
    A = basis(np.array(cols), np.array(rows), 2)[0]
    return sp.block_diag([A] * 3, format="csr") @ P


class Traction(Recover):
    def __init__(self, initial):
        super().__init__(initial)
        self.P = grid()[3]
        self.clamps = sites([34, 221], [17, 60], self.P)
        self.pull = sites([112], [4], self.P)

    def step(self, q):
        x = self.project(q)
        J = self.membrane(q)
        H = (
            600 * self.curvature
            + 900 * J.T @ J
            + 0.002 * self.mass
            + 0.05 * self.gradient
        )
        b = np.zeros(H.shape[0])

        def control(A, d, w):
            nonlocal H, b
            H += w * A.T @ A
            b += w * A.T @ d

        control(self.clamps, np.zeros(6), 600)
        control(self.pull, np.array([-0.115, -0.070, -0.092]), 8000)
        # Preserve the two nearest mirrored edge pairs.
        _, _, gap, B = protect(q)
        control(B @ self.P, np.array([-max(0, min(0.004, gap + 0.0022))]), 20000)
        C, _ = self.pairs(q, x)
        g = C @ x
        C = C[g < 0.20]
        g = C @ x
        control(C, np.maximum(0, 0.114 - g), 40)
        return H, b, C, x


def generate():
    seed = np.memmap(D / "kami.seed", dtype="<f8", mode="r", shape=(480, 115**2, 3))
    mod = Traction(seed[0])
    q = getq("recover", 873, 19)
    nets = [q]
    for j in range(22):
        v = mod.move(
            q,
            iterations=42,
            tolerance=0.019735,
            projection=(1, 0.03, 0.001, 0.002, 0.93),
        )
        # Three direct chords fail the full-thickness swept test.
        if j in (0, 13):
            mid = middle(mod, q, v)[0]
            if j == 13:
                nets.append(middle(mod, q, mid)[0])
            nets.append(mid)
        if j == 9:
            for t in (0.25, 0.5, 0.75):
                nets.append(correct(mod, (1 - t) * q + t * v, iters=80))
        nets.append(v)
        print(j + 1, len(nets) - 1, flush=True)
        q = v
    return pack(nets, 892)


if __name__ == "__main__":
    if generate() != Path("public/physics/draw.bin").read_bytes():
        raise ValueError("different B09-D proposal")
