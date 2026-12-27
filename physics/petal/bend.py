"""A local steering field for the two sides of the neck crease.

The symmetry of the control net applies the same change to the tail.
Both fields only propose guide points. They never prescribe the final
positions, contact forces or a measured constitutive response.
"""

import numpy as np
from motion import basis


def steering(a, b, turn):
    c, s = np.cos(np.pi / 8), np.sin(np.pi / 8)
    root = np.sqrt(2)
    x = (a + 150 - b) / root
    y = (150 - b - a) / root
    t = x * c + y * s
    offset = 0.39
    d = -x * s + y * c - offset
    patch = np.exp(-((t - 21) ** 2) / 60 - d * d / 21)
    selected = np.where((abs(t - 21) < 14) & (abs(d) < 8))[0]

    def index(z):
        return np.rint(z * 112 / 150 * 1e6).astype("i8")

    def unit(q):
        return q / np.linalg.norm(q, axis=1)[:, None]

    along = t[selected]
    across = offset if turn else d[selected] + offset
    x = along * c - across * s
    y = along * s + across * c
    A, U, V = basis(index((x - y) / root), index(150 - (x + y) / root), 1000000)[:3]

    def guide(target, z, v, arc):
        if turn:
            axis = unit(((c - s) * U @ v - (s + c) * V @ v) / root)
            roll = (
                np.cross(axis, z[selected] - A @ v) * (-np.sign(d[selected]))[:, None]
            )
            target[selected] += arc * roll * patch[selected, None]
        else:
            normal = unit(np.cross(U @ v, V @ v))
            target[selected] += (
                arc
                * (abs(d[selected])[:, None] - 2.45)
                * normal
                * patch[selected, None]
            )

    return patch, guide
