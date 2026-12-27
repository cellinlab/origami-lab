"""Fit the full paper, then refine intersecting bends with a finer cubic net.

The guide and penalties select kinematic candidates. They are not measured
paper properties. Run check.cpp on the quantized file to verify it.
"""

import struct
from pathlib import Path

import numpy as np
from scipy import sparse as sp
from scipy.optimize import minimize_scalar
from scipy.sparse.linalg import spsolve

step = 0.025
count = 24
folder = Path(".work/square")

sqrt2 = np.sqrt(2)


def xy(a, b, n):
    h = 150 / n
    return (a - b) * h / sqrt2, (a + b - n) * h / sqrt2


def shape(x, y, a):
    d, c = np.sin(a), np.cos(a)
    e = 2 * d / (1 + d * d)
    r = np.maximum(np.abs(x) - np.abs(y), 0)
    return np.stack(
        [x - d * e * r * np.sign(x), c * y, d * (75 / sqrt2 - np.abs(y)) - e * r],
        axis=1,
    )


def refine(C):
    # Exact knot insertion for a cardinal cubic, including the two ghost rows.
    def split(Q):
        R = np.zeros((2 * len(Q) - 3, *Q.shape[1:]))
        R[::2] = (Q[:-1] + Q[1:]) / 2
        R[1::2] = (Q[:-2] + 6 * Q[1:-1] + Q[2:]) / 8
        return R

    return split(split(C).transpose(1, 0, 2)).transpose(1, 0, 2).reshape(-1, 3)


def chart(n, size=None, *, corner=False):
    h = (n * 150 / 112) / n if corner else 150 / n

    def basis(u):
        t = u[:, None]
        p = 1 - t
        return [
            np.hstack([p**3, 3 * t**3 - 6 * t**2 + 4, 3 * p**3 - 6 * p**2 + 4, t**3])
            / 6,
            np.hstack([-(p**2), 3 * t**2 - 4 * t, 4 * p - 3 * p**2, t**2]) / (2 * h),
            np.hstack([p, 3 * t - 2, 3 * p - 2, t]) / h**2,
        ]

    def square(m):
        return np.indices((m, m)).reshape(2, -1)

    i, j = square(n + 3)
    u, v = i - 1, j - 1
    if corner:
        # Local side coordinates on a crop of the 112-cell press net.
        # No artificial mirrors or periodic boundaries at the cuts.
        x0, y0 = u * h, v * h
        maps = [sp.eye(len(u), format="csr")] * 3
    else:
        x0, y0 = xy(u, v, n)
        _, inv = np.unique(
            np.stack([np.abs(u - v), np.abs(u + v - n)], axis=1),
            axis=0,
            return_inverse=True,
        )
        # The two reflections fix x=0 and y=0. Tie off-axis control points
        # rather than penalizing departures from symmetry after each solve.
        maps = []
        for sign in [np.sign(x0), np.sign(y0), np.ones(len(x0))]:
            m = sp.coo_matrix((sign, (np.arange(len(inv)), inv))).tocsc()
            m = m[:, np.asarray(np.abs(m).sum(0)).flatten() > 0]
            maps.append(m.tocsr())
    P = sp.block_diag(maps, format="csr")

    def sample(q, *, mask=None):
        a, b = square(n * q + 1)
        z = np.ones_like(a, dtype=bool) if corner else (a >= b) & (a + b >= n * q)
        if mask is not None:
            z &= mask(a, b, q)
        if size is not None:
            cut = q * (2 * size + 6)
            z &= (a - b <= cut) & (a + b - n * q <= cut)
        a, b = a[z], b[z]
        x, y = (a * h / q, b * h / q) if corner else xy(a / q, b / q, n)
        i, j = np.minimum(n - 1, a // q), np.minimum(n - 1, b // q)
        A, B = basis(a / q - i), basis(b / q - j)
        I, J = square(4)
        cols = ((i[:, None] + I) * (n + 3) + j[:, None] + J).ravel()
        rows = np.repeat(np.arange(len(i)), 16)

        def mat(l, m):
            return sp.coo_matrix(
                ((A[l][:, I] * B[m][:, J]).ravel(), (rows, cols)),
                shape=(len(x), len(x0)),
            ).tocsr()

        return x, y, [mat(0, 0), mat(1, 0), mat(0, 1), mat(2, 0), mat(1, 1), mat(0, 2)]

    def pos(w):
        return (P @ w).reshape(3, -1).T

    def project(Q):
        return np.asarray(P.T @ Q.T.ravel()) / np.asarray(P.multiply(P).sum(0)).ravel()

    return x0, y0, maps, P, sample, pos, project


def fit(n, q, coarse=None):
    x0, y0, maps, P, sample, pos, project = chart(n)
    x, y, (S, U, V, E, G, H) = sample(q)

    def optimize(w, a, guide, limit, it):
        target = shape(x, y, a)

        def linear(m):
            return sp.block_diag([m] * 3, format="csr") @ P

        weights = guide * (
            1 + 1 * (x + y > 104) + 12 * ((x > 104) | (y > 104)) + 12 * (x + y < 1)
        )
        weights = np.tile(weights, 3)
        fit = linear(S).multiply(weights[:, None]).tocsr()
        curv = 0.0355 * linear(sp.vstack([E, G * sqrt2, H]))
        K = fit.T @ fit
        Uj = [U @ m for m in maps]
        Vj = [V @ m for m in maps]
        damp = 0.000002

        def energy(w, grad=False):
            Q = pos(w)
            u = U @ Q
            v = V @ Q
            a = 0.5 * (np.sum(u * u, axis=1) - 1)
            b = 0.5 * (np.sum(v * v, axis=1) - 1)
            c = np.sum(u * v, axis=1) / sqrt2
            bend = (curv @ w).reshape(9, -1)
            # Squared Green strain and scaled curvature in side coordinates.
            s2 = a * a + b * b + c * c + (bend * bend).sum(0)
            pen = s2 / limit**2
            F = (s2 * (1 + pen**5 / 6)).sum() + np.sum(
                (fit @ w - weights * target.T.ravel()) ** 2
            )
            if not grad:
                return F

            def scale(m, v):
                return m.multiply(v[:, None])

            wt = np.sqrt(1 + pen**5)
            jac = sp.bmat(
                [
                    [scale(Uj[i], u[:, i] * wt) for i in range(3)],
                    [scale(Vj[i], v[:, i] * wt) for i in range(3)],
                    [
                        (
                            scale(Uj[i], v[:, i] * wt / sqrt2)
                            + scale(Vj[i], u[:, i] * wt / sqrt2)
                        )
                        for i in range(3)
                    ],
                ],
                format="csr",
            )
            jac = sp.vstack([jac, scale(curv, np.tile(wt, 9))], format="csr")
            r = np.vstack([a, b, c, bend])
            grad = (
                jac.T @ (r * wt).ravel() + K @ w - fit.T @ (weights * target.T.ravel())
            )
            adjust = np.sqrt(10) * pen**2 / limit / wt**2
            A = sp.hstack([sp.diags(v * adjust) for v in r], format="csr") @ jac
            return F, grad, jac.T @ jac + K + A.T @ A

        # Damped Gauss-Newton with a rank-one update for the high-order term.
        for i in range(it):
            F, g, B = energy(w, True)
            for j in range(15):
                step = spsolve(B + sp.eye(len(w), format="csc") * damp, -g)
                f = energy(w + step)
                if f < F:
                    gain = (F - f) / (-step @ g + damp * (step @ step))
                    damp = max(
                        1e-11,
                        damp * (0.4 if gain > 0.7 else 1.4 if gain < 0.25 else 0.95),
                    )
                    w = w + step
                    break
                damp *= 5
            if abs(F - f) < F * 1e-8:
                break
        return w

    w = project(shape(x0, y0, 0))
    prev = w
    result = []
    for j in range(1, count + 1):
        a = j * step
        wt = project(shape(x0, y0, a)) if j == 1 else w + (w - prev)
        prev = w
        if coarse is None:
            w = optimize(wt, a, 0.002, 0.0057, 35)
        else:
            w = project(refine(coarse[j - 1]))
            if j >= 15:
                seed = w if j == 15 else (wt + w) * 0.5
                w = optimize(seed, a, 0.0023, 0.0048, 18)
        print("net", n, "control", j, flush=True)
        result.append(pos(w).reshape(n + 3, n + 3, 3))
    Q = np.stack(result)
    if coarse is None:
        return Q

    # One rigid translation per control, along the axis perpendicular to
    # the sheet before rotation. Minimize worst sampled registration error.
    # Recheck the entire position envelope after this, including between knots.
    x2, y2, (positions, *_) = sample(6)
    for j, C in enumerate(Q):
        diff = positions @ C.reshape(-1, 3) - shape(x2, y2, (j + 1) * step)

        def cost(z, diff=diff):
            return np.max(np.linalg.norm(diff + [0, 0, z], axis=1))

        offset = minimize_scalar(cost).x
        C[:, :, 2] += offset
        print(j + 1, "shift", offset, "maximum sampled error", cost(offset), flush=True)
    return Q


def save(Q):
    n = Q.shape[1] - 3
    i, j = np.indices((n + 3, n + 3))
    rest = 150 / n / np.sqrt(2) * np.stack((i - j, i + j - 2 - n, i * 0), axis=-1)
    delta = np.rint((Q - rest) * 2**22)
    if not np.all(np.abs(delta) < 2**31):
        raise ValueError("offset out of range")
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "candidate.bin").write_bytes(
        struct.pack("<4sIId", b"SQB1", n, len(Q), step) + delta.astype("<i4").tobytes()
    )


if __name__ == "__main__":
    save(fit(56, 2, fit(28, 3)))
