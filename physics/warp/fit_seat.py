"""Fit an extra, boundary-preserving displacement of the paper labels.

Use a cutting-plane QP to limit the largest eigenvalue in absolute
value of the symmetric displacement gradient. This is only a design
objective. Check the quantised inverse separately with bound_seat.py.
"""

import json
import sys
from pathlib import Path

import cvxopt as cv
import numpy as np


def basis(r, t, n):
    # cubic splines with boundary control pinned, vanishing at r=4 and 60
    z = (r - 4) / 4
    off = z[:, None] - np.arange(2, 13)
    a = np.maximum(2 - abs(off), 0)
    b = np.maximum(1 - abs(off), 0)
    V = (a**3 - 4 * b**3) / 6
    W = np.sign(-off) * (a**2 - 4 * b**2) / 8
    j = np.arange(2 * n + 1)
    f = 4 * ((j + 1) // 2)
    zz = f * t[:, None]
    val = np.where(j % 2, np.sin(zz), np.cos(zz))
    dv = f * np.where(j % 2, np.cos(zz), -np.sin(zz))

    def outer(u, v):
        return (u[:, :, None] * v[:, None, :]).reshape(len(r), -1)

    def group(a, b):
        return a * (j % 2 == 0) + b * (j % 2 == 1)

    Z = np.zeros_like(val)
    R = group(val, Z)
    T = group(Z, val)
    Rp = group(dv, Z)
    Tp = group(Z, dv)
    U = outer(V, R)
    L = outer(V, T)
    A = outer(W, R)
    B = outer(V / r[:, None], Rp - T)
    C = outer(W, T)
    D = outer(V / r[:, None], Tp + R)
    return U, L, A, B, C, D


root = Path(".work/sequence")


def data(run, first, last):
    P = np.array(json.loads((root / f"seat{60 * run}.json").read_text()))[
        first : 101 - last
    ]
    sectors = np.tile([0, 0, 3, 3, 2, 2, 1, 1, 1, 1, 2, 2, 3, 3, 0, 0], len(P))
    return P.reshape(-1, 2), sectors.repeat(P.shape[2])


def targets(run, first, last, guard, center, n, pad):
    P, j = data(run, first, last)
    x, y = P.T
    r = np.hypot(x, y)
    t = np.arctan2(y, x)
    U, L, *_ = basis(r, t, n)
    A = []
    K = []
    for s in [1, -1]:
        v = t - (j + (s < 0)) * np.pi / 16
        z = s * np.sin(v)
        M = U * z[:, None] + L * (s * np.cos(v))[:, None]
        b = r * z - np.where(((j == 3) & (s < 0)) | ((j == 0) & (s > 0)), 0.0003, pad)
        keep = b < 0.55
        A.append(-M[keep])
        K.append(b[keep])
    if guard:
        q = np.array(
            [
                (x, y)
                for x, y0, y1 in [(21, 0, 4.15), (20.1, 1.8, 3), (15, 3.45, 4.75)]
                for y in np.linspace(y0, y1, 25)
            ]
        )
        r = np.linalg.norm(q, axis=1)
        t = np.arctan2(*q.T[::-1])
        U, L, a, b, c, z = basis(r, t, n)
        e = np.sin(t)[:, None]
        f = np.cos(t)[:, None]
        axial = a * e * e + (b + c) * e * f + z * f * f
        for sign in [1, -1]:
            A.append(sign * axial)
            K.append(
                np.where(
                    (q[:, 0] == 21) & (q[:, 1] < 0.9),
                    center * sign + 0.0002 if run else guard,
                    guard,
                )
            )
    return np.vstack(A), np.hstack(K)


def solve(run, first=0, last=0, guard=0, center=0):
    n, penalty = 7, 5
    S, b = targets(run, first, last, guard, center, n, 0.0005 if first else 0.006)
    r, t = np.mgrid[4.0:60.0:0.3, 0.0 : np.pi / 4 : 41j]
    r = r.ravel()
    t = t.ravel()
    _, _, A, B, C, D = basis(r, t, n)
    w = len(A)
    m = A.shape[1]
    H = sum(M.T @ M for M in [A, B, C, D]) * (penalty / w) + np.eye(m) * 1e-6
    J = np.zeros((m + 1, m + 1))
    J[:-1, :-1] = H
    g = np.zeros(m + 1)
    g[-1] = 1
    W = np.vstack([np.c_[S, np.zeros(len(S))], np.r_[np.zeros(m), -1]])
    y = np.r_[b, 0.0]
    cv.solvers.options.update(
        show_progress=False, abstol=1e-9, reltol=1e-9, feastol=1e-9
    )
    Q = cv.matrix(J)
    p = cv.matrix(g)
    for i in range(35):
        res = cv.solvers.qp(Q, p, cv.matrix(W), cv.matrix(y))
        x = np.array(res["x"]).ravel()
        a, b0, c, d0 = [M @ x[:-1] for M in [A, B, C, D]]
        q = 0.5 * np.arctan2(b0 + c, a - d0)
        z = 0.5 * (a + d0)
        gap = 0.5 * np.hypot(a - d0, b0 + c)
        # Upper bound on spectr. norm of symmetric gradient
        peak = np.abs(z) + gap
        score = peak - x[-1]
        if score.max() < 1e-6:
            break
        rowscore = score.reshape(-1, 41)
        ij = (
            rowscore[:184, :40]
            .reshape(23, 8, 8, 5)
            .transpose(0, 2, 1, 3)
            .reshape(-1, 40)
        )
        take = np.argmax(ij, axis=1)
        u, v = np.divmod(np.arange(len(ij)), 8)
        ix = (u * 8 + take // 5) * 41 + v * 5 + take % 5
        ix = np.unique(
            np.r_[
                ix,
                np.argmax(rowscore, axis=0) * 41 + np.arange(41),
                np.argsort(-score)[:15],
            ]
        )
        ix = ix[score[ix] > 1e-7]
        s = np.sign(z[ix])
        theta = q[ix] + (s < 0) * (np.pi / 2)
        cos = np.cos(theta)[:, None]
        sin = np.sin(theta)[:, None]
        rows = (A[ix] * cos**2 + (B[ix] + C[ix]) * cos * sin + D[ix] * sin**2) * s[
            :, None
        ]
        keep = (np.ravel(res["z"]) > 1e-10) | (W @ x - y > -0.00002)
        keep[: len(S) + 1] = True
        W = np.vstack([W[keep], np.c_[rows, -np.ones(len(rows))]])
        y = np.r_[y[keep], np.zeros(len(rows))]

    # Only a feasible candidate is needed. Check actual residuals and gap.
    print(run, first, res["status"], res["dual infeasibility"])
    if (
        not np.all(np.isfinite(x))
        or res["dual infeasibility"] > 1e-7
        or res["primal infeasibility"] > 1e-9
        or res["gap"] > 1e-8
        or score.max() > 1e-6
        or np.max(S @ x[:-1] - b) > 1e-8
    ):
        raise ValueError("unresolved fit")
    return [round(v * 1e8) for v in x[:-1]]


if __name__ == "__main__":
    # For the limited path, constrain the interior rays and additionally
    # guard the transverse component along four instrumented lines.
    if "--stack" in sys.argv:
        root /= "stack"
        result = [solve(0), solve(1)]
        dst = Path("src/physics/stackSeat.json")
    elif "--laminate" in sys.argv:
        root /= "laminate"
        result = [solve(0), solve(1)]
        dst = Path("src/physics/laminateSeat.json")
    elif "--space" in sys.argv:
        root /= "space"
        result = [solve(0), solve(1)]
        dst = Path("src/physics/spaceSeat.json")
    else:
        result = {
            "limited": [solve(0, 7, 4, 0.014, 0), solve(1, 8, 4, 0.0032, 0.0018)],
            "full": [solve(0), solve(1)],
        }
        dst = Path("src/physics/seat.json")
    if "--write" in sys.argv:
        dst.write_text(json.dumps(result, indent=2) + "\n")
    if json.loads(dst.read_text()) != result:
        raise ValueError("coefficient mismatch")
    print("verified", dst)
