"""Solve a continuous B07 guide extension and lift the crown before reopening.

Only proposals. Recheck the compressed path with scripts/formSolid.ts,
form_mesh.py and scripts/line.ts. Distances in mm and numerical weights
are not measured constitutive parameters or actuator forces.
"""

from pathlib import Path
import subprocess
import numpy as np
from infeed import Feed
from turn import middle

OUT = Path(".work/line")


class Preform(Feed):
    top = False

    def step(self, q):
        a, b = self.a, self.b
        z = self.sheet.S @ q
        x = self.project(q)
        J = self.membrane(q)
        H = (
            30 * self.curvature
            + 0.03 * self.gradient
            + 280 * (J.T @ J)
            + self.hold * 0.1
            + self.mass * (0.0008 if self.top else 0.0004)
        )
        rhs = np.zeros(H.shape[0])

        def guide(A, w, v):
            nonlocal H, rhs
            K = A.T.multiply(w)
            H += K @ A
            rhs += K @ v

        def patch(u, v, r, t):
            return np.exp(-(((a - u) / r) ** 2) - ((b - v) / t) ** 2)

        n = len(a)
        X, Y, Z = self.T[:n], self.T[n : 2 * n], self.T[2 * n :]
        if self.top:
            # Retain the two side regions. Raise both sides of the
            # crown and bias the lower target against fore/aft slip.
            anchor = (
                patch(138, 138, 4, 4) * 160
                + patch(74, 147, 7, 7) * 4
                + patch(4.7, 72, 3, 3) * 8
            )
            guide(self.T, np.tile(anchor, 3), ((self.prev - z) * 0.08).T.ravel())
            g = patch(61, 61, 3, 3) * 6
            r = patch(89, 89, 3, 3) * 6
            guide(Z, g, np.full(n, 0.25))
            guide(Z, r, np.full(n, 0.25 * 0.72))
            guide(Y, r, np.full(n, 0))
            guide(Y, g * 0.24, np.full(n, -0.25 * 0.19))
            guide(Z, patch(75, 75, 12, 12) * 6 * 0.18, np.full(n, 0.25 * 0.96))
        else:
            # Guide the front rim inward. Material coordinates here are
            # distances along adjacent paper edges, not machine axes.
            anchor = (
                patch(138, 138, 5, 5) * 200
                + patch(89, 89, 3, 3) * 18
                + patch(61, 61, 3, 3) * 12
                + patch(74, 147, 8, 8) * 5
            )
            guide(self.T, np.tile(anchor, 3), ((self.prev - z) * 0.25).T.ravel())
            g = patch(2.9, 73.6, 2, 2) * 3
            guide(X, g, np.full(n, 0.28))
            guide(Z, g * 0.4, np.full(n, 0.28 * 0.35))
            guide(Y, g * 0.1, np.full(n, 0))

        C, _ = self.pairs(q, x)
        C = C[C @ x < 0.22]
        guide(C, np.full(C.shape[0], 100.0), np.maximum(0, 0.137 - C @ x))
        return H, rhs, C, x


def check(a, b):
    raw = subprocess.check_output(
        [OUT / "B07-solid", "--whole"], input=np.stack([a, b]).astype("<f8").tobytes()
    )
    r = np.fromstring(raw, sep=" ")
    return (
        r.shape == (10,)
        and r[1] == 0
        and r[5] == r[6] == 1
        and r[3] >= 0.98
        and r[4] <= 1.02
        and not r[9]
    )


def connect(model, a, b, depth=0):
    if check(a, b):
        return [b]
    if depth > 3 or not check(b, b):
        raise ValueError("unverified interval or endpoint")
    for quarter in [False, True]:
        mid, _ = middle(model, a, b, quarter)
        if check(a, mid) and check(mid, b):
            return [mid, b]
    if not check(mid, mid):
        raise ValueError("invalid midpoint")
    return connect(model, a, mid, depth + 1) + connect(model, mid, b, depth + 1)


def solve():
    # Parent frame 33 corresponds to knot 34 after the 72 µm repair.
    q = np.memmap(
        ".work/petal/kami.seed", dtype="<f8", mode="r", shape=(480, 115**2, 3)
    )[33]
    groups = []
    for top, count in [(False, 44), (True, 34)]:
        model = Preform(q)
        model.top = top
        frames = []
        for k in range(count):
            if top:
                p = model.move(
                    q,
                    iterations=21,
                    tolerance=0.01973,
                    projection=(1, 1, 1, 0.03, 0.89),
                )
            else:
                p = model.move(q, iterations=32, tolerance=0.01971)
            frames.extend(connect(model, q, p))
            print("top" if top else "side", k + 1, len(frames), flush=True)
            q = p
        groups.append(np.stack(frames))
    with (OUT / "B07-proposal.bin").open("wb") as f:
        f.write(np.asarray(list(map(len, groups)), dtype="<u4").tobytes())
        for group in groups:
            f.write(group.astype("<f8").tobytes())


if __name__ == "__main__":
    solve()
