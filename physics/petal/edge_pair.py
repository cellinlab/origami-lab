"""Continuous lower bound for the two mirrored edge pairs in step 9.

Exact rational arithmetic on the stored binary positions. A separate
all-pairs collision check is still required for both display meshes.
"""

import json
from fractions import Fraction
from itertools import pairwise, product
from pathlib import Path

import numpy as np

edges = np.array([[50, 178], [49, 179], [178, 186], [177, 187]])


def sub(a, b):
    return tuple(x - y for x, y in zip(a, b, strict=True))


def cross(a, b):
    x, y, z = a
    u, v, w = b
    return y * w - z * v, z * u - x * w, x * v - y * u


def dot(a, b):
    return sum(x * y for x, y in zip(a, b, strict=True))


def at(pts):
    a, b, c, d = [tuple(map(Fraction.from_float, map(float, p))) for p in pts]
    return sub(b, a), sub(d, c), sub(c, a)


def check_rejected():
    # Endpoints of the original span 888 -> 889 have opposite signs.
    # At any root the two projected line parameters must be interior
    # to both segments. Bound their numerators and complements by
    # multilinearity (all sixteen endpoint combinations).
    path = json.loads(Path("src/physics/rejectedEdges.json").read_text())
    p = [at(q) for q in path[2:4]]
    a, b = (dot(cross(u, v), w) for u, v, w in p)
    if not a > 0 > b:
        raise ValueError("missing sign change")
    for s, t, r, l in product(range(2), repeat=4):
        n = cross(p[s][0], p[t][1])
        u, v, w = p[r][0], p[l][1], p[r][2]
        # AC = alpha AB - beta CD at intersection.
        denom = dot(n, cross(u, v))
        if not (
            0 < dot(n, cross(w, v)) < denom and 0 < dot(n, cross(p[l][2], u)) < denom
        ):
            raise ValueError("unresolved segment parameters")
    print("original diagonal pair crosses inside span 888 -> 889")


def check_pair(xyz):
    # A positive clearance for the infinite lines also separates the segments.
    # Bernstein controls of N = AB x CD are the averages of cross products
    # with the same number of end-time factors, similarly for AC dot N.
    margin = Fraction(14, 10000)
    lower = None
    for sign, (i, j) in [(1, edges.T), (-1, edges.T[::-1])]:
        track = xyz[-6:, 225**2 + 225 * j + i]

        for a, b in pairwise(track):
            p = [at(a), at(b)]
            normals = [cross(p[s][0], p[t][1]) for s, t in product(range(2), repeat=2)]
            size = max(dot(n, n) for n in normals)
            coefs = [0] * 4
            for s, t, r in product(range(2), repeat=3):
                coefs[s + t + r] += sign * dot(normals[2 * s + t], p[r][2])
            value = min(coefs[0], coefs[1] / 3, coefs[2] / 3, coefs[3])
            if value <= 0 or value**2 <= margin**2 * size:
                raise ValueError("insufficient signed edge clearance")
            bound = value**2 / size
            lower = bound if lower is None else min(lower, bound)
    print(
        "edge pair verified above 1.4 microns, estimated bound in mm",
        float(lower) ** 0.5,
    )
