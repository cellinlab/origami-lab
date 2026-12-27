"""Fit the two skins through the first part of the square collapse.

These are kinematic objectives. Use the independent interval checker on
the *quantized* output, including between knots, before publishing it.
"""

import struct
from pathlib import Path

import numpy as np
from closing import continue_fold, separation
from fit import chart, refine, shape, sqrt2
from projection import restore
from scipy import sparse as sp
from scipy.sparse.linalg import spsolve


def solver(
    n,
    size=None,
    *,
    carry=False,
    band=None,
    press=None,
    platen=None,
    corner=None,
    petal=None,
):
    # A free corner and the intact, mirror-symmetric sheet share contact
    # planes and a line search. Only the latter tracks prior curvature and
    # adaptively selects strain collocation points.
    if petal:
        if corner:
            raise ValueError("choose one surface chart")
        corner = petal
    if corner and (carry or press or band or size is not None):
        raise ValueError("corner path requires a free crop")
    if platen and not press:
        raise ValueError("platen requires a full squeeze")
    if press and (not carry or not band or size is not None):
        raise ValueError("squeeze requires a full continuation")
    solve = press.solve if press else spsolve
    gap_weight = press.gap_weight if press else 0.1
    x0, y0, maps, P, sample, pos, project = (
        petal.grid if petal else chart(n, size, corner=bool(corner))
    )
    x, y, (S, U, V, E, G, H) = sample(1 if band or corner else 2)
    _, _, dense = sample(
        corner.samples if corner else band.samples if band else 4 if carry else 3
    )
    U2, V2, E2, G2, H2 = dense[1:]
    if corner:
        solve = corner.solve
        gap_weight = corner.weight
        avoid = corner.separation(sample)
    if band:
        # Extra quadrature around the intersection of the four creases.
        *_, dense, _, _ = chart(n, band.window)
        a, b, matrices = dense(band.density)
        inside = (a < band.radius) & (b < band.radius)
        U2, V2, E2, G2, H2 = [
            sp.vstack([base, extra[inside]], format="csr")
            for base, extra in zip([U2, V2, E2, G2, H2], matrices[1:], strict=True)
        ]
    activeids = None
    if size is not None:
        # The center has the highest curvature. Preserve the rest of
        # the net exactly during each local relaxation.
        free = np.maximum(np.abs(x0), np.abs(y0)) < (150 / n * size * sqrt2)
        activeids = np.nonzero(np.asarray(abs(P.T) @ np.tile(free, 3)) > 0)[0]

    def optimize(w, target, guide, reg, limit, k0, it, previous=None):
        def linear(m):
            return sp.block_diag([m] * 3, format="csr") @ P

        weights = guide * (
            1 + 1 * (x + y > 104) + 9 * ((x > 104) | (y > 104)) + 5 * (x + y < 2)
        )
        if corner:
            weights = guide * np.ones(len(x))
            prev = pos(w)
            gap, targetgap = avoid(prev, w)
            if petal:
                base = w * 0.997
                refa, refb, refc = petal.reference(U @ prev, V @ prev)
        if carry:
            weights = guide * (1 + 1 * (x + y > 104))
        if band:
            weights = guide * (1 + (x + y > 104) + band.tip * ((x > 103) | (y > 103)))
            base = project(previous)
            gap = (
                press.pairs(previous, maps, band.sep)
                if press
                else separation(previous, maps, S, U, V, x, y, band.sep)
            )
        weights = (
            platen.fit(weights, target, S @ previous, x, y)
            if platen
            else np.tile(weights, 3)
        )
        fit = linear(S).multiply(weights[:, None]).tocsr()
        curv = reg * linear(sp.vstack([E, G * sqrt2, H]))
        K = fit.T @ fit
        Uj = [U @ m for m in maps]
        Vj = [V @ m for m in maps]
        damp = 0.00001 if press else 0.000002
        if press:
            # Penalize strain increments relative to the preceding sheet.
            # Absolute limits on the two skins still apply below.
            refa, refb, refc = press.reference(U @ previous, V @ previous)

        default_basis = U2, V2, E2, G2, H2

        def energy(w, grad=False):
            Q = pos(w)
            u = U @ Q
            v = V @ Q
            a = 0.5 * (np.sum(u * u, axis=1) - 1)
            b = 0.5 * (np.sum(v * v, axis=1) - 1)
            c = np.sum(u * v, axis=1) / sqrt2
            if press or petal:
                a -= refa
                b -= refb
                c -= refc
            bend = (curv @ (w - base if band or petal else w)).reshape(9, -1)
            s2 = a * a + b * b + c * c + (bend * bend).sum(0)
            F = s2.sum() + np.sum((fit @ w - weights * target.T.ravel()) ** 2)
            # A denser quadrature penalizes excess principal Green strain
            # at both offsets. Keep terms linear in the offset here only.
            # Verification includes the positive quadratic term as well.
            ul, vl = u, v
            al, bl, cl = a, b, c
            U2, V2, E2, G2, H2 = (
                petal.active(Q, limit - petal.soft) if petal else default_basis
            )
            u, v = U2 @ Q, V2 @ Q
            a = 0.5 * (np.sum(u * u, axis=1) - 1)
            b = 0.5 * (np.sum(v * v, axis=1) - 1)
            c = np.sum(u * v, axis=1) / sqrt2
            N = np.cross(u, v)
            N /= np.linalg.norm(N, axis=1)[:, None]

            def dot(A, B):
                return np.sum(A * B, axis=1)

            eu, ev, ec = E2 @ Q, H2 @ Q, G2 @ Q
            cu, cv, cc = dot(N, eu), dot(N, ev), dot(N, ec)
            active = []
            for sign in [-0.0355, 0.0355]:
                mid = (a + b + sign * (cu + cv)) * 0.5
                p = (a - b + sign * (cu - cv)) * 0.5
                t = c / sqrt2 + sign * cc
                r = np.hypot(p, t)
                for side in [-1, 1]:
                    over = side * mid + r - limit
                    if press:
                        over += 6 * press.width
                    if petal:
                        over += petal.soft
                    ids = np.where(over > 0)[0]
                    if len(ids):
                        offset = over[ids]
                        if press:
                            cost, offset = press.penalty(offset, k0)
                            F += cost
                        elif petal:
                            cost, offset, d2 = petal.cost(offset, k0)
                            F += cost
                        elif carry:
                            # Shift more weight to the largest violations. Scale the
                            # sixth power to match the quadratic slope at 1.9%.
                            unit = 0.019 - limit
                            fraction = over[ids] / unit
                            power = 2 if band else 6
                            F += k0 * unit**2 * (fraction**power).sum() * (2 / power)
                        else:
                            F += k0 * (over[ids] @ over[ids])
                        if grad:
                            vx = side * p[ids] / np.maximum(1.0e-10, r[ids])
                            vy = side * t[ids] / np.maximum(1.0e-10, r[ids])
                            active.append(
                                (
                                    ids,
                                    sign,
                                    (1 + vx) * 0.5,
                                    (1 - vx) * 0.5,
                                    vy,
                                    side * offset,
                                    d2 if petal else offset,
                                    offset / np.maximum(1e-12, r[ids])
                                    if carry or petal
                                    else over[ids],
                                )
                            )

            if band or (corner and gap.shape[0]):
                slack = np.minimum(0, gap @ w - (band.sep if band else targetgap))
                F += gap_weight * (slack @ slack)
            if not grad:
                return F
            un, vn = u, v
            an, bn, cn = a, b, c
            u, v = ul, vl
            a, b, c = al, bl, cl

            def scale(m, v):
                return m.multiply(v[:, None])

            jac = sp.bmat(
                [
                    [scale(Uj[i], u[:, i]) for i in range(3)],
                    [scale(Vj[i], v[:, i]) for i in range(3)],
                    [
                        (scale(Uj[i], v[:, i] / sqrt2) + scale(Vj[i], u[:, i] / sqrt2))
                        for i in range(3)
                    ],
                ],
                format="csr",
            )
            jac = sp.vstack([jac, curv], format="csr")
            r = np.vstack([a, b, c, bend])
            grad = jac.T @ r.ravel() + K @ w - fit.T @ (weights * target.T.ravel())
            B = jac.T @ jac + K
            if band or (corner and gap.shape[0]):
                activegap = gap[slack < 0]
                grad += gap_weight * (gap.T @ slack)
                B += gap_weight * (activegap.T @ activegap)
            u, v = un, vn
            a, b, c = an, bn, cn
            if active:
                I, sign, pu, pv, pc, res, d2, transverse = map(
                    np.concatenate,
                    zip(
                        *[
                            (i, np.full(len(i), z), a, b, c, r, e, d)
                            for i, z, a, b, c, r, e, d in active
                        ]
                    ),
                )
                if carry or petal:
                    # The principal direction can turn quickly. Include the
                    # transverse term in the Hessian of the radial penalty.
                    if petal:
                        radial = d2
                        tangent = transverse
                        slope = res
                    elif press:
                        radial = np.abs(res) / press.width + np.exp(-6)
                        tangent = transverse
                        slope = res
                    else:
                        weight = (np.abs(res) / unit) ** (power - 2)
                        radial = weight * (power - 1)
                        tangent = weight * transverse
                        slope = res * weight
                    nact = len(I)
                    I = np.tile(I, 2)
                    sign = np.tile(sign, 2)
                    pu, pv, pc = (
                        np.r_[pu, -pc * 0.5],
                        np.r_[pv, pc * 0.5],
                        np.r_[pc, pu - pv],
                    )
                # Derivatives along each active principal direction.
                # dnU and dnV account for the normal rotating with the sheet.
                direction = (
                    pu[:, None] * eu[I] + pv[:, None] * ev[I] + pc[:, None] * ec[I]
                )
                i, j, cross = 1 + 2 * a[I], 1 + 2 * b[I], sqrt2 * c[I]
                A = dot(direction, u[I])
                C = dot(direction, v[I])
                dnU = (j * A - cross * C) / (i * j - cross * cross)
                dnV = (i * C - cross * A) / (i * j - cross * cross)
                n = sign[:, None] * N[I]
                du = pu[:, None] * u[I] + 0.5 * pc[:, None] * v[I] - dnU[:, None] * n
                dv = pv[:, None] * v[I] + 0.5 * pc[:, None] * u[I] - dnV[:, None] * n
                R = scale(E2[I], pu) + scale(H2[I], pv) + scale(G2[I], pc)
                T = [U2[I], V2[I]]
                A = sp.hstack(
                    [
                        (
                            scale(T[0], du[:, i])
                            + scale(T[1], dv[:, i])
                            + scale(R, n[:, i])
                        )
                        @ maps[i]
                        for i in range(3)
                    ],
                    format="csr",
                )
                if carry or petal:
                    grad += k0 * (A[:nact].T @ slope)
                    A = A.multiply(np.sqrt(np.r_[radial, tangent])[:, None]).tocsr()
                else:
                    grad += k0 * (A.T @ res)
                B += k0 * (A.T @ A)
            return F, grad, B

        if platen or corner:
            return (platen or corner).descend(w, energy, solve, damp, it)

        for i in range(it):
            F, g, B = energy(w, True)
            for j in range(15):
                if activeids is None:
                    step = solve(B + sp.eye(len(w), format="csc") * damp, -g)
                else:
                    step = np.zeros_like(w)
                    step[activeids] = spsolve(
                        (
                            B[activeids][:, activeids]
                            + sp.eye(len(activeids), format="csc") * damp
                        ).tocsc(),
                        -g[activeids],
                    )
                if carry:
                    step *= 0.9 if press else 0.84 if band else 0.62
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

    if corner:

        def advance(Q, T, g, r, limit, k0, it):
            return pos(optimize(project(Q), T, g, r, limit, k0, it))

        return sample, advance

    def fit_local(anchor, guide, limit, k0, it, *, desired=None, previous=None):
        w = optimize(
            project(anchor),
            S @ (anchor if desired is None else desired),
            guide,
            platen.regularization
            if platen
            else 0.17
            if press
            else 0.22
            if band
            else 0.016
            if carry
            else 0.0355,
            limit,
            k0,
            it,
            previous,
        )
        return pos(w)

    def follow(count):
        w = project(shape(x0, y0, 0))
        prev = project(shape(x0, y0, -0.025))
        for j in range(1, count + 1):
            old = w
            w = optimize(
                w + (w - prev),
                shape(x, y, j * 0.025),
                0.0018,
                0.045,
                0.014,
                18,
                18 if j > 12 else 7,
            )
            prev = old
            yield pos(w)

    return follow, fit_local


def run():
    follow, _ = solver(56)
    _, refit = solver(112, 16)
    _, between = solver(112, 17)
    _, advance = solver(112, 16, carry=True)
    poses = []
    for j, coarse in enumerate(follow(49), start=1):
        fine = refine(coarse.reshape(59, 59, 3))
        poses.append(refit(fine, 0.005, 0.0155, 100, 20))
        print("coarse control", j, flush=True)
    result = []
    last = None
    for j in range(1, 99):
        net = (poses[j // 2 - 1] + poses[(j + 1) // 2 - 1]) * 0.5 if j > 1 else None
        # The missing angle-0 control is the undeformed plane.
        if net is None:
            x, y, *_ = chart(112)
            net = (shape(x, y, 0) + poses[0]) * 0.5
        # Interpolating independently relaxed controls induced transient
        # compression in these two bands. Re-fit after halving the step.
        anchor = net
        if j >= 83:
            assert last is not None
            # Transport the previous relaxation with the change in the guide.
            # Independent minimizers can land on different buckle shapes.
            pred = anchor + 0.9 * (result[-1] - last)
            net = advance(pred, 0.035, 0.012, 24, 16)
        elif 36 <= j <= 48 or j >= 69:
            net = between(net, 0.06, 0.0135, 80, 16)
        last = anchor
        result.append(net)
        print("fine control", j, flush=True)
    return restore(np.asarray(result))


def save(Q):
    n = 112
    i, j = np.indices((n + 3, n + 3))
    rest = (
        150
        / n
        / np.sqrt(2)
        * np.stack((i - j, i + j - 2 - n, i * 0), axis=-1).reshape(-1, 3)
    )
    delta = np.rint((Q - rest) * 2**22)
    if not np.all(np.abs(delta) < 2**31):
        raise ValueError("offset out of range")
    root = Path(".work/square")
    root.mkdir(parents=True, exist_ok=True)
    # Store one quadrant. Both reflection axes belong to the quadrant.
    keep = ((i >= j) & (i + j >= n + 2)).ravel()
    (root / "candidate.bin").write_bytes(
        struct.pack("<4sIId", b"SQB2", n, len(Q), 0.0125)
        + delta[:, keep].astype("<i4").tobytes()
    )


if __name__ == "__main__":
    save(continue_fold(run(), solver))
