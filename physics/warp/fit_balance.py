"""Fit the last four beak poses and the terminal in-plane feed.

Both steps start from the public 120 µm spacing trial. All distances in mm.
This is a kinematic search. Check the quantized output independently.
"""

from pathlib import Path
import sys
import json
import fit_ply as p
import fit_carrier as c
import numpy as np
import scipy.sparse as sp
from cvxopt import cholmod, spmatrix, matrix

p.root = Path(".work/sequence/space")
work = Path(".work/sequence/balance")
w0 = np.fromfile("public/physics/spaceSlip.bin", "<i2").reshape(12, -1) / 32768.0


def solve(H, b):
    m = sp.tril(H).tocoo()
    M = spmatrix(m.data, m.row, m.col, H.shape)
    B = matrix(b)
    cholmod.linsolve(M, B)
    return np.ravel(B)


def dot(x, y):
    return np.einsum("ij,ij->i", x, y)


def point(M, q):
    return np.column_stack([M[0] @ q[:, :2], M[1] @ q[:, 2]])


class Shape:
    def __init__(self, k):
        self.q = (
            np.fromfile("public/physics/space.bin", "<i4").reshape(12, -1, 3)[
                k // 5 - 1
            ]
            / 2**21
        )
        xyz = np.fromfile(work / "local.bin", "<f8").reshape(-1, 4, 3)
        x, y = p.adaptive(0.2, k)[:2]
        u, l, _ = xyz[:, 0, :].T
        use = (abs(u) < 6.5) & (l > -3.5) & (l < 5.0)
        self.uv = xyz[use].reshape(-1, 3)
        self.x = x[use]
        self.y = y[use]
        self.P, self.U, self.L = c.mat(*self.uv[:, :2].T)[:3]

        _, A, B, _, C, D = p.basis(self.x, self.y, 0.34)
        w = w0[k // 5 - 1]
        a, b, r, d = 1 + A @ w, B @ w, C @ w, 1 + D @ w
        det = a * d - b * r
        self.ai, self.bi, self.ci, self.di = d / det, -b / det, -r / det, a / det
        self.J = self.uv[:, 2] + 0.18
        m = c.m
        i, j = np.unravel_index(np.arange(m), (29, 129))
        use = (i <= 10) & (j >= 84) & (j <= 95)

        self.keep = np.flatnonzero(np.r_[use, use, use & (i != 0)])
        self.u, self.v = self.metric(self.q)[:2]

        # weighted regularizer on grid curvature, over the carrier
        I = sp.eye(m, format="csr")
        H = I * 0.02
        for d in [1, 129]:
            B = I[: -2 * d] - 2 * I[d:-d] + I[2 * d :]
            H += B.T @ B
        self.H = sp.block_diag([H] * 3, format="csr")[self.keep][:, self.keep]
        rays = np.fromfile(work / "rays.bin", "<f8").reshape(-1, 3)[::7]
        R = c.mat(*rays[:, :2].T)
        U, L = [point(T, self.q) for T in R[1:3]]
        G = np.cross(U, L)
        G /= np.linalg.norm(G, axis=1)[:, None]
        a, b, c0 = dot(U, U), dot(U, L), dot(L, L)
        det = (a * c0 - b * b)[:, None]
        gu = (c0[:, None] * U - b[:, None] * L) / det
        gl = (a[:, None] * L - b[:, None] * U) / det
        # Keep the original inspection section close to the previous pose.
        self.pin = 0
        for k in range(3):
            W = []
            for j in range(3):
                q = int(j == 2)
                W.append(
                    R[0][q] * (k == j)
                    - R[1][q].multiply(
                        (G[:, j] * (rays[:, 2] + 0.18) * gu[:, k])[:, None]
                    )
                    - R[2][q].multiply(
                        (G[:, j] * (rays[:, 2] + 0.18) * gl[:, k])[:, None]
                    )
                )
            T = sp.hstack(W, format="csr")[:, self.keep]
            self.pin += T.T @ T

    def metric(self, q):
        U, L = [point(T, q) for T in (self.U, self.L)]
        G = np.cross(U, L)
        G /= np.linalg.norm(G, axis=1)[:, None]
        self.nor = G
        self.du, self.dl = U, L
        v = (point(self.P, q) + G * self.J[:, None]).reshape(-1, 4, 3)
        x = (v[:, 0] - v[:, 1]) * 5e5
        y = (v[:, 2] - v[:, 3]) * 5e5
        self.X = x * self.ai[:, None] + y * self.ci[:, None]
        self.Y = x * self.bi[:, None] + y * self.di[:, None]
        f, g, h = dot(self.X, self.X), dot(self.X, self.Y), dot(self.Y, self.Y)
        r = np.hypot(f - h, 2 * g)
        return (
            np.sqrt((f + h - r) * 0.5),
            np.sqrt((f + h + r) * 0.5),
            np.arctan2(2 * g, f - h) * 0.5,
        )

    def jac(self, idx, r, s, l):
        # Directional derivative of the principal stretch
        T = (r[:, None] * self.X[idx] + s[:, None] * self.Y[idx]) / l[:, None]
        d1 = r * self.ai[idx] + s * self.bi[idx]
        d2 = r * self.ci[idx] + s * self.di[idx]
        co = np.stack([d1, -d1, d2, -d2], 1) * 5e5
        ids = idx[:, None] * 4 + np.arange(4)
        i = ids.ravel()
        U, L = self.du[i], self.dl[i]
        N = self.nor[i]
        a, b, c = dot(U, U), dot(U, L), dot(L, L)
        det = a * c - b * b
        D = (T[:, None, :] * co[:, :, None]).reshape(-1, 3)
        x, y = dot(U, D), dot(L, D)
        w = -self.J[i] / det
        dU = N * (w * (c * x - b * y))[:, None]
        dL = N * (w * (a * y - b * x))[:, None]
        sub = []
        for j in range(3):
            V = 0
            for M, z in [(self.P, D), (self.U, dU), (self.L, dL)]:
                B = M[int(j == 2)]
                V += B.data.reshape(-1, 16)[i] * z[:, j, None]
            sub.append(V.reshape(len(idx), 64))
        cols = self.P[0].indices.reshape(-1, 16)[i].reshape(len(idx), 64)
        M = sp.csr_matrix(
            (
                np.hstack(sub).ravel(),
                np.hstack(
                    [cols, cols + self.q.shape[0], cols + 2 * self.q.shape[0]]
                ).ravel(),
                np.arange(len(idx) + 1) * 192,
            ),
            shape=(len(idx), self.q.size),
        )
        M.sum_duplicates()
        return M[:, self.keep]

    def fit(self, pars, n=15):
        low, high, slack, weight, reg, pin = pars
        q = self.q.copy()
        base = self.H * reg + self.pin * pin
        H = base
        floor = np.maximum(low, np.minimum(0.98, self.u - slack))
        for it in range(n):
            u, v, t = self.metric(q)
            e1, e2 = floor - u, v - high

            a = np.where(e1 > -0.002)[0]
            b = np.where(e2 > -0.002)[0]
            idx = np.r_[a, b]
            angle = np.r_[t[a] + np.pi / 2, t[b]]
            A = self.jac(idx, np.cos(angle), np.sin(angle), np.r_[u[a], v[b]])
            e = np.r_[e1[a], e2[b]]
            wt = (
                np.clip(1 + e / 0.002, 0.01, 1) ** 2
                * np.r_[np.full(len(a), weight), np.ones(len(b))]
            )
            B = A.T.multiply(wt).tocsr()
            C = B @ A
            g = (
                B @ (np.maximum(0, e) * np.r_[-np.ones(len(a)), np.ones(len(b))])
                + base @ (q - self.q).T.ravel()[self.keep] * 0.04
            )
            d = solve(H + C, g)
            shift = np.zeros_like(q.T, order="C")
            shift.ravel()[self.keep] = d
            q -= shift.T * min(0.88, 0.035 / max(1e-8, abs(d).max()))
            H += 0.02 * C
        return q


def surface():
    data = np.fromfile("public/physics/space.bin", "<i4").reshape(12, -1, 3)
    for k in [45, 50, 55, 60]:
        q = Shape(k).fit((0.818, 1.014, 0.014, 0.15, 0.45, 5.5), n=18)
        data[k // 5 - 1] = np.round(q * 2**21)
        print("fitted", k, flush=True)
    return data


# The two signed distances to a sector's bounding rays are affine in
# the inverse slip field. Modify only the interior of the working patch,
# penalizing the gradient and its spatial variation.
def correct(reg, smooth, pad):
    x, y, j = np.unique(
        np.array(json.loads((work / "terminal.json").read_text())), axis=0
    ).T
    F, *_, G, _, _ = p.basis(x, y, 0.34)
    t1, t2 = j * np.pi / 16, (j + 1) * np.pi / 16
    W = sp.vstack(
        [
            F.multiply(np.sin(t1)[:, None]) - G.multiply(np.cos(t1)[:, None]),
            G.multiply(np.cos(t2)[:, None]) - F.multiply(np.sin(t2)[:, None]),
        ]
    ).tocsr()
    b = (
        np.r_[y * np.cos(t1) - x * np.sin(t1), x * np.sin(t2) - y * np.cos(t2)]
        - W @ w0[-1]
        - pad
    )
    W = W[b < 0.06]
    b = b[b < 0.06]
    xs, ys = np.mgrid[14:26:0.17, 0:9:0.17]
    _, A, B, _, C, D = p.basis(xs.ravel(), ys.ravel(), 0.34)
    A0 = A + C
    J = np.setdiff1d(
        np.unique(A0.indices),
        np.unique(A0[((xs < 14.6) | (xs > 25.4) | (ys > 8.4)).ravel()].indices),
    )
    W = W[:, J]
    A, B, C, D = [M[:, J] for M in [A, B, C, D]]
    I = sp.eye(len(J))
    K = sum(M.T @ M for M in [A, B, C, D])
    m = p.splu((reg * I + K + smooth * (K @ K)).tocsc())
    d = np.zeros(len(J))
    for r in range(40):
        e = W @ d - b
        ii = np.argmax(e)
        if e[ii] < 1e-7:
            break
        z = W[ii].toarray().ravel()
        v = m.solve(z)
        d -= v * (e[ii] + 1e-6) / (z @ v)
    if np.max(W @ d - b) > 1e-7:
        raise ValueError("cannot preserve the old fold sectors")
    w = w0.copy()
    w[-1, J] += d
    encoded = np.round(w * 32768)
    if np.max(np.abs(encoded)) >= 32768:
        raise ValueError("material shift overflow")
    return encoded.astype("<i2")


if __name__ == "__main__":
    slip = "--slip" in sys.argv
    name = "balanceSlip.bin" if slip else "balance.bin"
    data = correct(0.01, 2, 0.001) if slip else surface()
    data.tofile(work / name)
    if (work / name).read_bytes() != (Path("public/physics") / name).read_bytes():
        raise ValueError("new solution, repeat the independent checks")
