"""Repair sampled strain violations in the continuation candidate.

Linearize the two principal strains on each skin, retaining nearly active
directions. Solve the nonnegative dual of a minimum-displacement step
with quadratic slack. Each accepted correction is relinearized. This
only proposes controls. Full verification is independent of these samples.
"""

import numpy as np
from fit import chart, sqrt2
from scipy import sparse as sp
from scipy.optimize import minimize


def projector(
    n=112,
    size=15,
    q=6,
    *,
    extra=None,
    corner=False,
    petal=None,
    linearize_only=False,
    half=0.0355,
):
    x0, y0, maps, P, sample, pos, project = (
        petal.grid if petal else chart(n, None if corner else size, corner=corner)
    )
    _, _, (_, U2, V2, E2, G2, H2) = sample(1 if petal else q)
    if extra:
        density, mask = extra
        additional = sample(density, mask=mask)[2][1:]
        U2, V2, E2, G2, H2 = [
            sp.vstack([a, b], format="csr")
            for a, b in zip((U2, V2, E2, G2, H2), additional, strict=True)
        ]
    free = np.maximum(np.abs(x0), np.abs(y0)) < 150 / n * size * sqrt2
    activeids = np.nonzero(np.asarray(abs(P.T) @ np.tile(free, 3)) > 0)[0]

    if corner or petal:
        activeids = np.arange(P.shape[1])

    def scale(m, v):
        return m.multiply(v[:, None])

    default_basis = U2, V2, E2, G2, H2

    def evaluate(w, limit, margin):
        Q = pos(w)
        if petal:
            data = petal.peaks(Q, limit, margin)
            if data is None:
                return None, None
        U2, V2, E2, G2, H2 = data if petal else default_basis
        u, v = U2 @ Q, V2 @ Q
        a = 0.5 * (np.sum(u * u, axis=1) - 1)
        b = 0.5 * (np.sum(v * v, axis=1) - 1)
        c = np.sum(u * v, axis=1) / sqrt2
        N = np.cross(u, v)
        N /= np.linalg.norm(N, axis=1)[:, None]
        dot = lambda A, B: np.sum(A * B, axis=1)
        eu, ev, ec = E2 @ Q, H2 @ Q, G2 @ Q
        cu, cv, cc = dot(N, eu), dot(N, ev), dot(N, ec)
        # For the signed constraint side * mid + r <= limit,
        # pu, pv and pc are derivatives w.r.t. the two diagonal
        # entries and the single symmetric off-diagonal entry.
        active = []
        for sign in [-half, half]:
            mid = (a + b + sign * (cu + cv)) * 0.5
            t = c / sqrt2 + sign * cc
            p = (a - b + sign * (cu - cv)) * 0.5
            r = np.hypot(p, t)
            for side in [-1, 1]:
                over = side * mid + r - limit
                ids = np.where(over > -margin)[0]
                if len(ids):
                    vx = p[ids] / np.maximum(1e-12, r[ids])
                    vy = t[ids] / np.maximum(1e-12, r[ids])
                    active.append(
                        (ids, sign, (side + vx) * 0.5, (side - vx) * 0.5, vy, over[ids])
                    )
        if not active:
            return None, None
        I, sign, pu, pv, pc, res = map(
            np.concatenate,
            zip(*[(i, np.full(len(i), z), a, b, c, r) for i, z, a, b, c, r in active]),
        )
        direction = pu[:, None] * eu[I] + pv[:, None] * ev[I] + pc[:, None] * ec[I]
        i, j, cross = 1 + 2 * a[I], 1 + 2 * b[I], sqrt2 * c[I]
        A = dot(direction, u[I])
        C = dot(direction, v[I])
        dnU = (j * A - cross * C) / (i * j - cross * cross)
        dnV = (i * C - cross * A) / (i * j - cross * cross)
        nt = sign[:, None] * N[I]
        du = pu[:, None] * u[I] + 0.5 * pc[:, None] * v[I] - dnU[:, None] * nt
        dv = pv[:, None] * v[I] + 0.5 * pc[:, None] * u[I] - dnV[:, None] * nt
        R = scale(E2[I], pu) + scale(H2[I], pv) + scale(G2[I], pc)
        T = [U2[I], V2[I]]
        A = sp.hstack(
            [
                (scale(T[0], du[:, i]) + scale(T[1], dv[:, i]) + scale(R, nt[:, i]))
                @ maps[i]
                for i in range(3)
            ],
            format="csr",
        )[:, activeids]
        return A, res

    def solve(Q, g=0.019, margin=0.001, mu=None, imax=120, count=10, step=0.35):
        if mu is None:
            mu = 0.000015 if petal else 0.00001
        w = project(Q)
        for _ in range(count):
            A, e = evaluate(w, g, margin)
            if A is None or max(e) < 0.00001:
                break
            ids = activeids
            if petal:
                ids = np.flatnonzero(np.asarray(abs(A).sum(0)).ravel() > 0)
                A = A[:, ids]
            AT = A.T.tocsr()

            # min ||d||^2/2 + ||slack||^2/(2 mu)
            # subject to A d + e <= slack. Thus d = -A^T lambda.
            def fun(lam, A=A, AT=AT, e=e):
                v = AT @ lam
                z = A @ v + mu * lam - e
                return 0.5 * np.dot(lam, z - e), z

            ans = minimize(
                fun,
                np.zeros_like(e),
                method="L-BFGS-B",
                jac=True,
                bounds=[(0, None)] * len(e),
                options={"maxiter": imax, "ftol": 1e-14, "gtol": 1e-10, "maxcor": 6},
            )
            d = AT @ ans.x
            w[ids] -= step * d
        return pos(w)

    return evaluate if linearize_only else solve


def restore(controls):
    solve = projector()
    for j in range(90, len(controls)):
        controls[j] = solve(controls[j], g=0.0192, imax=150, count=22, step=0.3)
    # Two inter-knot neighborhoods still over-compress after the individual
    # corrections. Project the motion at these angles and distribute the
    # displacement over its four poles by a minimum-norm right inverse.
    for t in (86.75, 87.35, 86.75):
        i = int(t)
        u = t - i
        v = 1 - u
        w = np.array([v**3, 3 * u**3 - 6 * u**2 + 4, 3 * v**3 - 6 * v**2 + 4, u**3]) / 6
        chunk = controls[i - 2 : i + 2]
        point = (
            v**3 * chunk[0]
            + (3 * u**3 - 6 * u * u + 4) * chunk[1]
            + (3 * v**3 - 6 * v * v + 4) * chunk[2]
            + u**3 * chunk[3]
        ) / 6
        delta = solve(point) - point
        chunk += (w / (w @ w))[:, None, None] * delta
    return controls
