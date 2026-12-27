"""Kinematic position targets on a closing square base, in mm.

No reaction forces are known. These weights generate proposals only.
The serialized full sheet is verified independently in check.cpp.
"""

from dataclasses import dataclass
from itertools import pairwise

import numpy as np
from closing import blur
from projection import projector
from scipy import sparse as sp


@dataclass(frozen=True)
class Platen:
    stroke: float = 1.12
    top: float = 0.22
    side: float = 0.22
    regularization: float = 0.15

    def fit(self, weights, target, reference, x, y):
        # Fit independently in each coordinate. A normal target adds no
        # tangential penalty. Merge squared residuals by weighted average.
        ws = np.repeat(weights[:, None], 3, axis=1) ** 2

        def combine(axis, w, to):
            total = ws[:, axis] + w * w
            target[:, axis] = (target[:, axis] * ws[:, axis] + w * w * to) / total
            ws[:, axis] = total

        ceiling = reference[:, 1].max() - self.stroke
        combine(1, self.top * (reference[:, 1] > ceiling), ceiling)
        side = np.exp(-(((x - 51) / 7) ** 2) - (y / 3.7) ** 2)
        combine(
            0,
            side * self.side,
            reference[:, 0] + np.clip(3.97 - reference[:, 0], -0.62, 0),
        )
        # The opposite two corners are fixed by reflection. Bias the two
        # pairs towards one another in Z without fixing their mean height.
        combine(0, np.clip((x - 98) / 8, 0, 1) * 0.15, 0.98)
        combine(1, np.clip((y - 98) / 8, 0, 1) * 0.15, 0.645)
        tx = np.clip((x - 97) / 9, 0, 1)
        ty = np.clip((y - 97) / 9, 0, 1)
        zx, zy = reference[x.argmax(), 2], reference[y.argmax(), 2]
        delta = np.clip(0.5 * (zy - zx) - 0.96, -0.35, 0.74)
        combine(2, (tx + ty) * 0.31, reference[:, 2] + delta * (tx - ty))
        return np.sqrt(ws).T.ravel()

    @staticmethod
    def predict(q, previous, target, x, y, inset, stage):
        pred = (
            q + stage.momentum * (q - previous) + stage.attraction * blur(target - q, 4)
        )
        pred[:, 0] -= (
            np.sign(x)
            * np.clip(1.5 * (abs(q[:, 0]) - 1.0), 0, 2.0)
            * np.clip((abs(x) - 79) / 27, 0, 1)
        )
        pred[:, 1] -= (
            np.sign(y)
            * np.clip(1.5 * (abs(q[:, 1]) - 0.65), -1.0, 2.0)
            * np.clip((abs(y) - 79) / 27, 0, 1)
        )
        pred[:, 0] += (
            stage.amount
            * np.sign(x)
            * np.exp(-(((abs(x) - abs(y)) / 15) ** 2))
            * np.clip(abs(x) / 37, 0, 1)
        )
        dose = stage.corner * max(0, min(1.0, (round(inset, 3) - 3.55) / 0.9))
        pred[:, 0] -= (
            dose
            * np.sign(x)
            * np.exp(-(((np.abs(x) - 51) / 22) ** 2) - (y / 18) ** 2)
            * np.clip((abs(q[:, 0]) - 1.6) / 3, 0, 1)
        )
        return pred

    @staticmethod
    def descend(w, energy, solve, damp, iterations):
        # Armijo backtracking retains the coupled descent direction.
        # Repeatedly increasing damping here can stall the entire sheet.
        identity = sp.eye(len(w), format="csc")
        for _ in range(iterations):
            cost, gradient, hessian = energy(w, True)
            step = solve(hessian + identity * damp, -gradient)
            scale = 0.7
            slope = step @ gradient
            for j in range(14):
                trial = energy(w + scale * step)
                if trial < cost + 0.2 * scale * slope:
                    break
                scale *= 0.5
            else:
                break
            damp = max(1e-7, min(0.001, damp * (0.6 if j == 0 else 1.05)))
            w += scale * step
            if abs(cost - trial) < cost * 1e-8:
                break
        return w


def couple(controls):
    # Higher temporal resolution at the start, where the inner hinge
    # changes direction most rapidly. Correct the *evaluated* knots.
    ps = [controls[0]]
    for j, (p, r) in enumerate(pairwise(controls)):
        d = 3 if j < 2 else 2
        ps.extend(p + (r - p) * (i / d) for i in range(1, d + 1))
    ps = np.array(ps)

    def mask(a, b, q):
        # Extra samples near the inner turn, free edge and diagonal
        # creases, in the 112-cell material chart.
        mid = np.abs(b - 56 * q)
        return (
            ((abs(a - 104 * q) < q * 5) & (abs(b - 20 * q) < q * 6))
            | ((mid <= 14 * q) & ((a > 76 * q) | (a < 72 * q)))
            | (abs(a + b - 112 * q) <= q * 7)
            | ((a >= 109 * q) & (b >= 80 * q))
            | ((mid <= 34 * q) & (a >= 77 * q) & (a < 100 * q))
        )

    fix = projector(112, 56, 4, extra=(10, mask))
    A = np.eye(len(ps))
    for i in range(1, len(ps) - 1):
        A[i, i - 1 : i + 2] = np.array([1.0, 4.0, 1.0]) / 6
    target = np.einsum("ji,ikl->jkl", A, ps)
    for j in range(1, len(ps)):
        target[j] = fix(
            target[j], g=0.01909, margin=0.0004, mu=1e-5, imax=140, count=14, step=0.54
        )
    # Recover every temporal pole together. Applying one local right
    # inverse per knot in sequence disturbs previously corrected knots.
    return np.einsum("ji,ikl->jkl", np.linalg.inv(A), target)
