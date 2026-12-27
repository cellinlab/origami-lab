"""Refit the material feed without moving either surface of the step-17 crop.

The inverse slip field maps spatial chart coordinates to paper labels.
Its Jacobian J changes the paper metric to J^-T G J^-1. Use a damped
Gauss-Newton search on the singular values of the physical map. Bounds
in the objective shape a trial only. Test the decoded data independently.
"""

import json
from pathlib import Path

import fit_ply as p
import numpy as np
import scipy.sparse as sp
from fit_balance import solve

work = Path(".work/sequence/relax")


class Fit:
    def __init__(self, k, w):
        self.k = k
        p.root = work
        x, y, r, _, self.aa, self.ab, self.bb = p.adaptive(0.2, k)
        self.x, self.y, self.r = x, y, r
        self.w = w
        _, A, B, _, C, D = p.basis(x, y, 0.34)
        # Only vary coefficients with support on the annular sheet.
        self.j = np.unique((A + C).indices)
        self.mat = [A, B, C, D]
        self.small = [row[:, self.j] for row in self.mat]
        self.v = self.stretches(w)[1]
        # correction of sector membership
        x, y, j = np.unique(
            np.array(
                json.loads(Path(".work/sequence/balance/terminal.json").read_text())
            ),
            axis=0,
        ).T
        F, *_, G, _, _ = p.basis(x, y, 0.34)
        t1, t2 = j * np.pi / 16, (j + 1) * np.pi / 16
        W = sp.vstack(
            [
                F.multiply(np.sin(t1)[:, None]) - G.multiply(np.cos(t1)[:, None]),
                G.multiply(np.cos(t2)[:, None]) - F.multiply(np.sin(t2)[:, None]),
            ]
        ).tocsr()
        limit = (
            np.r_[y * np.cos(t1) - x * np.sin(t1), x * np.sin(t2) - y * np.cos(t2)]
            - W @ self.w
        )
        keep = limit < 0.07
        self.K = W[keep][:, self.j]
        self.limit = limit[keep]

    def stretches(self, w):
        a, b, c, d = [M @ w for M in self.mat]
        a += 1
        d += 1
        det = a * d - b * c
        assert det.min() > 0.1
        ia, ib, ic, it = d / det, -b / det, -c / det, a / det
        aa, ab, bb = self.aa, self.ab, self.bb
        f = aa * ia**2 + 2 * ab * ia * ic + bb * ic**2
        g = aa * ia * ib + ab * (ia * it + ib * ic) + bb * ic * it
        h = aa * ib**2 + 2 * ab * ib * it + bb * it**2
        delta = np.hypot(f - h, 2 * g)
        u, v = np.sqrt((f + h - delta) * 0.5), np.sqrt((f + h + delta) * 0.5)
        return u, v, ia, ib, ic, it, f, g, h

    def optimize(self):
        k = self.k
        J = self.j

        n = 46
        low = 0.84 if k == 60 else min(1 - (1 - 0.84) * k / 60 - 0.002, 0.979)
        high, guard, prior, bulk, mode, eta = (
            1.0174,
            0.002,
            0.000002,
            6e-6,
            0.35,
            0.0007,
        )
        w = self.w.copy()
        x, y = self.x, self.y
        rad = np.hypot(x, y)
        # At pinned boundaries approach the earlier excess stretch gradually.
        # This does not change the 2% reporting threshold at any location.
        outer = np.clip((rad - 36) / 9, 0, 1)
        inner = np.clip((7 - x) / 2, 0, 1)
        r = np.maximum(outer, inner)
        high = high + r * np.maximum(0, self.v - high - eta)

        weights = np.power(self.r / 0.0625, mode)
        H = sum(A.T @ A.multiply(weights[:, None]) for A in self.small)
        # Diagonal regularization in parameter space
        I = sp.eye(len(J)) * 0.0001
        highpad = 0.00065 if k == 60 else 0
        limit = self.limit - highpad if k == 60 else np.ones_like(self.limit)

        def penalty(a, bar):
            # Smooth quadratic outside a threshold with a C2 transition
            y = np.maximum(0, a)
            b = np.clip(y / bar, 0, 1)
            r = y - bar * b * (1 - 0.5 * b)
            E = r * r + bar * bar * b**3 * (1 / 3 - 0.25 * b)
            return 0.5 * E, r, b

        def evaluate(w, fac, build=False):
            z = w[J] - self.w[J]
            u, v, ia, ib, ic, it, f, g, h = self.stretches(w)
            ang = np.arctan2(2 * g, f - h) * 0.5
            c, s = np.cos(ang), np.sin(ang)
            D0 = (H @ z) * prior
            E = 0.5 * z @ D0
            R = H * (prior + 1.55 * bulk) + I
            rhs = D0
            for a, x, y, sign, target, ratio in [
                (u, -s, c, -1, low, guard),
                (v, c, s, 1, high, 1),
            ]:
                E1, r, b = penalty(sign * (a - target), 0.001)
                W = weights * fac * ratio
                E += W @ E1 + 0.5 * bulk * (weights @ ((a - 1) ** 2))
                if build:
                    D = a * (sign * W * r + bulk * (a - 1) * weights)
                    X = ia * x + ib * y
                    Y = ic * x + it * y
                    d = [-X * x, -Y * x, -X * y, -Y * y]
                    rhs += sum(M.T @ (q * D) for M, q in zip(self.small, d))
                    j = np.where(b > 0)[0]
                    if len(j):
                        A = sum(
                            M[j].multiply((a[j] * q[j])[:, None])
                            for M, q in zip(self.small, d)
                        )
                        R += A.T @ A.multiply((W[j] * b[j])[:, None])
            # Fit to both sector boundaries in the unchanged terminal inspection window.
            eps = self.K @ z - limit
            E2, r, b = penalty(eps, 0.000065)
            P = fac * 6e4
            E += P * np.sum(E2)
            if build:
                R += self.K.T @ self.K.multiply((P * b)[:, None])
                rhs += self.K.T @ (r * P)
                return (
                    E,
                    solve(R, rhs),
                    rhs,
                    (
                        u.min(),
                        v.max(),
                        (u < 0.98).sum(),
                        (v > 1.02).sum(),
                        np.sqrt(np.mean((u - 1) ** 2 + (v - 1) ** 2)),
                        eps.max(),
                    ),
                )
            return E

        # Ramp up the hinge penalties as the search approaches the constraints.
        for i in range(n):
            fac = 10 ** (min(0, -3 + 0.5 * (i // 5)))
            E, d, r, stats = evaluate(w, fac, True)
            scale = min(1.0, 0.025 / max(1e-10, abs(d).max()))
            while scale > 1e-6:
                z = w.copy()
                z[J] -= scale * d
                if evaluate(z, fac) < E - 0.06 * scale * (d @ r):
                    w = z
                    break
                scale *= 0.5
            if i % 5 == 0 or i == n - 1:
                print(k, i, *np.round([*stats, E, scale, abs(d).max()], 7), flush=True)
        return np.round(w * 32768) / 32768


def generate():
    controls = (
        np.fromfile("public/physics/balanceSlip.bin", "<i2").reshape(12, -1) / 32768.0
    )
    # Keep the opening and the first ten frames, refit later five-frame knots.
    for k in range(15, 61, 5):
        i = k // 5 - 1
        controls[i] = Fit(k, controls[i]).optimize()
    packed = np.round(controls * 32768)
    if not np.all(abs(packed) < 32768):
        raise ValueError("out of range coefficient")
    return packed.astype("<i2").tobytes()


if __name__ == "__main__":
    result = generate()
    (work / "relaxSlip.bin").write_bytes(result)
    if result != Path("public/physics/relaxSlip.bin").read_bytes():
        raise ValueError("unverified slide, repeat checks")
