"""Fit the continuous surface halfway through the opened beak packet.

Membrane, curvature and displacement penalties are in the opened chart.
They steer the shape, without asserting a calibrated constitutive model.
Lengths are mm. The positive half is reflected about u=0, with z odd.
"""

import hashlib
import sys
from pathlib import Path

import numpy as np
from reform import basis, bend, wall
from scipy import sparse as sp
from scipy.sparse.linalg import splu

step = 0.5
w = 28
a, b = 88, 40
m = (w + 1) * (a + b + 1)


def mat(u, l):
    def one(X):
        x = X / step
        k = np.floor(x).astype(int)
        p = x - k
        s = 1 - p
        return k[:, None] + [-1, 0, 1, 2], [
            np.stack([s**3, 4 - 6 * p**2 + 3 * p**3, 4 - 6 * s**2 + 3 * s**3, p**3], 1)
            / 6,
            np.stack([-s * s, 3 * p * p - 4 * p, 4 * s - 3 * s * s, p * p], 1)
            / (2 * step),
            np.stack([s, 3 * p - 2, 3 * s - 2, p], 1) / step**2,
        ]

    i, X = one(u)
    j, Y = one(l)
    assert abs(i).max() <= w and j.min() >= -a and j.max() <= b
    ix = (abs(i)[:, :, None] * (a + b + 1) + a + j[:, None, :]).reshape(-1)
    d = np.arange(len(i) + 1) * 16
    out = []
    for A, B in [(0, 0), (1, 0), (0, 1), (2, 0), (1, 1), (0, 2)]:
        r = X[A][:, :, None] * Y[B][:, None, :]
        out.append(
            [
                sp.csr_matrix((v.ravel(), ix, d), shape=(len(i), m))
                for v in (r, r * np.sign(i)[:, :, None])
            ]
        )
    return out


def init(k, u, l, factor):
    u, l = u / factor, l / factor
    X = (
        np.fromfile("public/physics/reform.bin", "<i4").reshape(13, 2, -1)[k // 5]
        / 2**22
    )
    t = np.clip((wall(u, l) - abs(u) - 0.11) / 1.85, 0, 1)
    v = t * t * (3 - 2 * t)
    A, B = basis(u, l, 16, 0.6)
    u, l = u + v * (A @ X[0]), l + v * (B @ X[1])
    return factor * bend(u, l, np.full(len(u), -0.126), np.pi * k / 120)


def dot(A, B):
    return np.einsum("ij,ij->i", A, B)


def norm(A):
    return np.sqrt(dot(A, A))


def system(ds=0.25, stiff=0.024, hold=0.0005, pin=140, prox=0.00001, factor=1):
    U, L = np.mgrid[0:13.01:ds, -43:19.01:ds]
    use = U < wall(U, L) + 1.45
    u, l = U[use], L[use]
    mats = mat(u, l)
    # smooth local weight distribution, rooted at opened packet
    x = np.exp(
        -((u / factor - 3.8) ** 2 / 0.08 + (l / factor - 0.81) ** 2 / 0.06)
    ) + np.exp(-((u / factor - 0.95) ** 2 / 0.42 + (l / factor - 2.245) ** 2 / 0.08))
    floor, margin = (0.015, 0.72) if factor == 1 else (0.05, 0.86)
    score = np.maximum(floor, np.minimum(1, (wall(u, l) - u + margin) * 1.5))
    Q = score
    H = (
        Q * (hold + pin * x)
        + 0.02 * (1 - Q)
        + 0.18 * np.clip((-l - 3) / 6, 0, 1) ** 2
        + 0.01 * np.clip((l - 9) / 6, 0, 1) ** 2
    )
    C = stiff * Q
    U0, L0 = np.mgrid[0 : w + 1, -a : b + 1]
    ii, jj = U0.ravel() * step, L0.ravel() * step

    def op(M, p):
        return np.c_[M[0] @ p[:, :2], M[1] @ p[:, 2]]

    def T(M):
        return [v.T.tocsr() for v in M]

    P, A, B, X, Y, Z = mats
    At, Bt = T(A), T(B)

    def tri(j):
        R = sp.eye(m) * prox
        for pair, wt in [(P, H), (X, C), (Y, 2 * C), (Z, C)]:
            R += pair[j].T @ pair[j].multiply(wt[:, None])
        T = A[j].T @ A[j].multiply(Q[:, None]) + B[j].T @ B[j].multiply(Q[:, None])
        F = splu((R + 0.6 * T).tocsc(), permc_spec="MMD_AT_PLUS_A")
        return R.tocsr(), F

    R, F = zip(tri(0), tri(1))

    def solve(k, niter=180):
        goal = init(k, u, l, factor)
        q0 = init(k, ii, jj, factor)
        # Evaluate the quadratic relative to the initial net. The absolute
        # constant swamps the last few line-search differences.
        linear = op(R, q0) - op(T(P), H[:, None] * goal) - prox * q0

        def energy(q):
            du = op(A, q)
            dl = op(B, q)
            E = (dot(du, du) - 1) / 2
            G = (dot(dl, dl) - 1) / 2
            J = dot(du, dl) / 2
            val = E * E + G * G + 2 * J * J
            delta = q - q0
            K = op(R, delta)
            loss = 0.5 * (Q @ val + np.sum(delta * (K + 2 * linear)))
            Gx = Q[:, None] * (E[:, None] * du + J[:, None] * dl)
            Gy = Q[:, None] * (G[:, None] * dl + J[:, None] * du)
            return loss, K + linear + op(At, Gx) + op(Bt, Gy)

        def pre(q):
            return np.c_[F[0].solve(q[:, :2]), F[1].solve(q[:, 2])]

        # Check the gradient at a displaced state, away from the control net.
        rng = np.random.default_rng(k)
        probe = q0 + rng.normal(0, 0.001, q0.shape)
        direction = rng.normal(size=q0.shape)
        z = np.sum(energy(probe)[1] * direction)
        fd = (
            energy(probe + direction * 1e-5)[0] - energy(probe - direction * 1e-5)[0]
        ) / 2e-5
        np.testing.assert_allclose(fd, z, atol=1e-4, rtol=1e-5)
        q = q0
        loss, g = energy(q)
        start = loss
        prev = []
        for it in range(niter):
            p = g.copy()
            coeff = []
            for s, y, t in reversed(prev):
                e = t * np.sum(s * p)
                coeff.append(e)
                p -= e * y
            p = pre(p)
            for (s, y, t), e in zip(prev, reversed(coeff)):
                p += s * (e - t * np.sum(p * y))
            alpha = 1.0
            gg = np.sum(g * p)
            for j in range(22):
                r = q - alpha * p
                fx, h = energy(r)
                if fx <= loss - 0.0001 * alpha * gg:
                    break
                alpha *= 0.5
            else:
                break
            s = r - q
            y = h - g
            sy = np.sum(s * y)
            if sy > 1e-15:
                prev = (prev + [(s, y, 1 / sy)])[-10:]
            q, loss, g = r, fx, h
            if np.linalg.norm(g) < 1e-6:
                break
        if np.linalg.norm(g) >= 1e-6:
            raise ValueError("carrier fit did not converge")
        norm0 = norm(op(P, q) - goal)
        du = op(A, q)
        dl = op(B, q)
        E = dot(du, du)
        G = dot(dl, dl)
        J = dot(du, dl)
        gap = np.hypot((E - G) * 0.5, J)
        use = u < wall(u, l)
        mn = np.sqrt((E + G) * 0.5 - gap)[use]
        mx = np.sqrt((E + G) * 0.5 + gap)[use]
        print(
            k,
            it,
            f"res {np.linalg.norm(g):.6f} drop {start - loss:.5f} move {norm0[use].max():.5f} pin {norm0[x > 0.2].max():.4f} centre {mn.min():.5f}..{mx.max():.5f} rms {np.mean((mn - 1) ** 2 + (mx - 1) ** 2) ** 0.5:.6f}",
            flush=True,
        )
        return q

    return solve


if __name__ == "__main__":
    space = "--space" in sys.argv
    solve = system(factor=0.94 if space else 1)
    coeff = np.stack([solve(k) for k in range(5, 61, 5)])
    if abs(coeff).max() > 80:
        raise ValueError("invalid carrier coefficient")
    data = np.round(coeff * 2**21).astype("<i4").tobytes()
    print(hashlib.sha256(data).hexdigest())
    path = Path("public/physics") / ("space.bin" if space else "carrier.bin")
    if "--write" in sys.argv:
        path.write_bytes(data)
    elif data != path.read_bytes():
        raise ValueError("different carrier")
