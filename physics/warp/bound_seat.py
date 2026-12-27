"""Continuous envelope of the *additional* planar relabelling.

On each knot span r times the displacement Jacobian in a polar frame
is cubic in r. On angular tiles use the tangent half-angle parameter
for 4 theta. Multiplying by (1+t^2)^7 clears all trig denominators.
Positive denominator Bernstein coefficients give a convex enclosure
of the matrix, valid also through all linear blends of control nets.
"""

import json
from math import comb
from pathlib import Path

import numpy as np


def convert(n):
    u = 0.5 * (1 - np.cos(np.pi * np.arange(n + 1) / n))
    basis = np.stack(
        [comb(n, j) * u**j * (1 - u) ** (n - j) for j in range(n + 1)], axis=1
    )
    return u, np.linalg.inv(basis)


def envelope(net, sub=10, tiles=96):
    u, P = convert(3)
    v, Q = convert(14)
    r = 4 + 4 * (np.arange(14 * sub)[:, None] + u) / sub
    d = (r[:, :, None] - 4) / 4 - np.arange(2, 13)
    a = np.maximum(0, 2 - np.abs(d))
    b = np.maximum(0, 1 - np.abs(d))
    w = (a**3 - 4 * b**3) / 6
    dw = -np.sign(d) * (a**2 - 4 * b**2) / 8
    co = np.array(net).reshape(11, 15) / 1e8
    # Full angular half-sector by reflection symmetry. t is local
    # to each tile, so there is no pole at theta=pi/4.
    t = (2 * v - 1) * np.tan(np.pi / (4 * tiles))
    phi = np.pi * (np.arange(tiles)[:, None] + 0.5) / tiles + 2 * np.arctan(t)
    den = (1 + t * t) ** 7

    def radii(g):
        return (P @ g).reshape(-1, 15)

    def angles(f):
        return (
            ((f * den[None, :, None]).transpose(0, 2, 1) @ Q.T)
            .transpose(0, 2, 1)
            .reshape(-1, 15)
            .T
        )

    R = radii(w @ co)
    A = radii((dw @ co) * r[:, :, None])
    j = np.arange(15)
    n = (j + 1) // 2
    odd = j % 2
    si = np.sin(phi[:, :, None] * n)
    cs = np.cos(phi[:, :, None] * n)
    er = angles((1 - odd) * cs)
    et = angles(odd * si)
    weight = (r @ P.T).reshape(-1, 1) * np.tile(Q @ den, tiles)
    assert weight.min() > 0
    a = (A @ er) / weight
    b = (R @ angles(-4 * n * (1 - odd) * si - odd * si)) / weight
    c = (A @ et) / weight
    d = (R @ angles(4 * n * odd * cs + (1 - odd) * cs)) / weight
    dist = (
        np.hypot(
            radii((w @ co) * r[:, :, None]) @ er, radii((w @ co) * r[:, :, None]) @ et
        )
        / weight
    )
    spread = np.hypot(a - d, b + c)
    contraction = ((np.hypot(a + d, b - c) + spread) / 2).max()
    hi = ((np.hypot(2 + a + d, b - c) + spread) / 2).max()
    low = (1 + (a + d - spread) / 2).min()
    return np.array([1 / hi, 1 / low, contraction, dist.max()])


if __name__ == "__main__":
    modes = json.loads(Path("src/physics/seat.json").read_text())
    modes["stack"] = json.loads(Path("src/physics/stackSeat.json").read_text())
    modes["laminate"] = json.loads(Path("src/physics/laminateSeat.json").read_text())
    modes["space"] = json.loads(Path("src/physics/spaceSeat.json").read_text())
    for mode, nets in modes.items():
        for i, net in enumerate(nets):
            lo, hi, norm, shift = envelope(net)
            print(mode, i, lo, hi, norm, shift)
            assert norm < 0.25
            if mode == "limited":
                assert lo > 0.98 and hi < 1.02
