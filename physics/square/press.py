"""Advance the arch from the exact, quantized square-collapse endpoint.

The soft terms propose a motion. Only check.cpp on the exported file
determines whether the solid passes the continuous geometric checks.
"""

import argparse
import hashlib
import json
import struct
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from closing import blur
from collapse import solver
from cvxopt import cholmod, matrix, spmatrix
from fit import chart, shape, sqrt2
from platen import Platen, couple
from projection import projector
from scipy import sparse as sp
from scipy.spatial import cKDTree

root = Path(".work/press")
n = 112
x, y, _, _, sample, _, _ = chart(n)
rest = np.c_[x, y, np.zeros_like(x)]
target = shape(x, y, np.pi / 2)


@dataclass(frozen=True)
class Stage:
    end: int
    samples: int
    amount: float
    attraction: float
    momentum: float
    sep: float
    guide: float
    iterations: int
    corner: float
    strength: float
    inward: tuple[float, float, float] | None = None
    tip: float = 2.0
    window: int = 15
    radius: int = 26
    density: int = 5


class Squeeze:
    # Smooth the onset of the strain penalty over six exponential scales.
    width = 3 * 1e-4

    gap_weight = 0.1

    def penalty(self, over, strength):
        width = self.width
        scaled = over / width
        if np.max(scaled) > 35:
            # Reject overlarge Newton proposals before overflow.
            return np.inf, np.zeros_like(over)
        amp = np.exp(scaled - 6)
        return (
            strength * width**2 * (amp - np.exp(-6) * (1 + scaled)).sum() * 2,
            width * (amp - np.exp(-6)),
        )

    @staticmethod
    def reference(u, v):
        return (
            0.5 * 0.985 * ((u * u).sum(1) - 1),
            0.5 * 0.985 * ((v * v).sum(1) - 1),
            0.985 * (u * v).sum(1) / sqrt2,
        )

    @staticmethod
    def solve(A, b):
        A = sp.tril(A, format="coo")
        rhs = matrix(b)
        cholmod.linsolve(
            spmatrix(A.data, A.row.astype("l"), A.col.astype("l"), A.shape), rhs
        )
        return np.asarray(rhs).ravel()

    def __init__(self):
        self.x, self.y, (self.S, self.U, self.V, *_) = sample(2)
        self.inside = np.flatnonzero((self.x >= self.y + 1.7) & (self.x > 8))
        self.outside = np.flatnonzero((self.y > self.x + 1.7) & (self.y > 8))

    def pairs(self, Q, maps, sep):
        # Match in 3D on the preceding pose. Opposed normals define a
        # linearized gap. Displacements tangent to the plane stay free.
        S, U, V, X, Y = self.S, self.U, self.V, self.x, self.y
        ids, outer = self.inside, self.outside
        p = S @ Q
        n = np.cross(U @ Q, V @ Q)
        n /= np.linalg.norm(n, axis=1)[:, None]
        k, j = cKDTree(p[outer]).query(p[ids])
        jj = outer[j]

        def dot(a, b):
            return (a * b).sum(1)

        no = n[jj] - n[ids]
        keep = (
            (k < sep + 1.4)
            & (dot(n[ids], n[jj]) < -0.6)
            & (dot(p[jj] - p[ids], no) > 0.01)
        )
        m = np.flatnonzero(keep)
        i, j = ids[m], jj[m]
        a = no[m]
        a /= np.linalg.norm(a, axis=1)[:, None]
        D = S[j] - S[i]
        g = sp.hstack(
            [D.multiply(a[:, l, None]) @ c for l, c in enumerate(maps)], format="csr"
        )
        extra = []
        for l, d in enumerate([X, Y]):
            sel = (d > 1.7) & (p[:, l] < sep + 0.75)
            if np.any(sel):
                extra.append(
                    sp.hstack(
                        [
                            S[sel] @ c
                            if t == l
                            else sp.csr_matrix((sel.sum(), c.shape[1]))
                            for t, c in enumerate(maps)
                        ]
                    )
                )
        return sp.vstack([g] + extra, format="csr")


def drive(controls, stage):
    _, advance = solver(n, carry=True, band=stage, press=Squeeze())
    if stage.inward:
        a, b, (S, *_) = sample(1)
        line = np.flatnonzero((a > 30) & (a < 70) & (abs(b) < 0.01))

    while len(controls) <= stage.end:
        Q = controls[-1]
        prev = controls[-2] if len(controls) > 1 else Q
        pred = Q + stage.momentum * (Q - prev) + stage.attraction * blur(target - Q, 5)
        amp = abs(Q[:, 1])
        # Lower the high regions, while guiding both pairs of corners
        # inward. This is a kinematic objective, not a prescribed load.
        taper = np.clip((amp / np.max(amp) - 0.55) / 0.35, 0, 1)
        pred[:, 1] -= stage.amount * taper * np.sign(Q[:, 1])
        pred[:, 0] -= stage.corner * np.sign(x) * np.clip((abs(x) - 77) / 23, 0, 1)
        pred[:, 1] -= (
            stage.corner
            * 0.3
            * np.sign(y)
            * np.clip((abs(y) - 75) / 25, 0, 1)
            * np.clip((amp - 2) / 2, 0, 1)
        )
        if stage.inward:
            # Follow the inner edge near the midsection. Sample here
            # only to set a drive gain, never to certify the layer count.
            pull, rad, spread = stage.inward
            fold = (S @ Q)[line]
            first, second = fold[np.argsort(abs(fold[:, 2]))[:2]]
            inset = first[0] + (second[0] - first[0]) * first[2] / (
                first[2] - second[2]
            )
            dose = pull * max(0.4, min(1.0, (round(inset, 4) - 2.8) / 2.5))
            pred[:, 0] -= (
                dose
                * np.sign(x)
                * np.exp(-(((np.abs(x) - 51) / rad) ** 2) - (y / spread) ** 2)
                * np.clip((abs(Q[:, 0]) - 1.6) / 3, 0, 1)
            )
        z = advance(
            Q,
            stage.guide,
            0.01835,
            stage.strength,
            stage.iterations,
            desired=pred,
            previous=Q,
        )
        np.save(root / f"pole-{len(controls)}", z)
        print("proposed", len(controls), flush=True)
        controls.append(z)


def initial():
    raw = Path(".work/square/expanded.bin").read_bytes()
    report = json.loads(Path("src/physics/square.json").read_text())
    if hashlib.sha256(raw).hexdigest() != report["expandedHash"] or struct.unpack_from(
        "<4sIId", raw
    ) != (b"SQB1", n, 125, 0.0125):
        raise ValueError(
            "Run npm run physics:square on the original 125 intervals first"
        )
    return (
        np.frombuffer(raw, "<i4", offset=len(raw) - rest.size * 4).reshape(rest.shape)
        / 2**22
        + rest
    )


def refine(controls, start, prefix=None, *, guide=False, corners=False):
    # Two temporal poles per proposal. Correct the two bands separately,
    # revisiting the shared knot only after the second band exists.
    early = prefix is None
    poses = [controls[0]] if early else list(prefix)
    for p, q in zip(controls[start:], controls[start + 1 :]):
        poses.extend(p + (q - p) * t for t in (0.5, 1.0))
    poses = np.asarray(poses)

    def mask(a, b, q):
        mid = np.abs(b - n * q // 2)
        strip = ((mid <= q * 15) & (a >= q * 78)) | ((mid <= q * 12) & (a <= q * 72))
        if corners:
            # Resolve both sides of the inner hinges as the tips slide.
            return (
                strip | (abs(a + b - n * q) < q * 7) | ((mid <= q * 34) & (a >= q * 70))
            )
        if early:
            return strip
        return strip | ((np.abs(b - 31 * q) <= q * 6) & (abs(a - 90 * q) <= q * 7))

    fix = projector(n, 56, 4, extra=(10 if early and not corners else 11, mask))

    def fit(b):
        return fix(
            b,
            g=0.01916 if corners else 0.01932 if early and not guide else 0.01930,
            margin=0.00045,
            mu=1e-5,
            imax=130 if early else 110,
            count=10 if guide else 9 if early else 8,
            step=0.45,
        )

    for j in range(max(1, 2 * start), len(poses) - 1):
        # At a uniform cubic knot, distribute a position correction to
        # the neighbouring poles by the minimum-norm right inverse.
        rows = np.zeros(len(poses))
        rows[j - 1 : j + 2] = np.array([1.0, 4.0, 1.0]) / 6
        b = np.einsum("i,ijk->jk", rows, poses)
        d = fit(b) - b
        if np.max(abs(d)) > 1e-8:
            rows[0] = 0
            rows /= rows @ rows
            for k in np.flatnonzero(rows):
                poses[k] += rows[k] * d
    poses[-1] = fit(poses[-1])
    return poses


def align(poses):
    # Start from the actual serialized pole. Appending more poles changes
    # the old end condition, so recheck the whole path, including the join.
    q = prev = np.rint((poses[-1] - rest) * 2**22) / 2**22 + rest
    contact = Squeeze()
    contact.width = 0.00037
    contact.gap_weight = 0.9
    stage = Stage(8, 3, 3.4, 0.075, 0.23, 0.233, 0.025, 10, 0, 340, tip=5)
    _, advance = solver(n, carry=True, band=stage, press=contact)
    a, b, (S, *_) = sample(2)
    tips = [np.argmax(a), np.argmax(b)]
    line = np.flatnonzero((a > 30) & (a < 70) & (abs(b) < 0.01))
    controls = [q]
    for _ in range(stage.end):
        amp = abs(q[:, 1])
        taper = np.clip((amp / np.max(amp) - 0.6) / 0.36, 0, 1)
        pred = q + stage.momentum * (q - prev) + stage.attraction * blur(target - q, 4)
        pred[:, 1] -= stage.amount * np.sign(y) * taper
        # Each symmetric pair has its own axial coordinate. Closing X
        # and Y alone can leave all four adjacent corners far apart.
        p = S @ q
        u, v = p[tips]
        zbar = (u[2] + v[2]) * 0.5
        for axis, point, r in [(0, u, x), (1, v, y)]:
            taper = np.clip((abs(r) - 70) / 36, 0, 1) ** 1.25
            pred[:, axis] -= (
                np.sign(r) * np.clip(1.10 * (point[axis] - 0.6), 0, 1.25) * taper
            )
            pred[:, 2] += 1.4 * (zbar - point[2]) * taper
        # Keep the inner edges inside the 5 mm probe while moving the tips.
        fold = p[line]
        first, second = fold[np.argsort(abs(fold[:, 2]))[:2]]
        inset = first[0] + (second[0] - first[0]) * first[2] / (first[2] - second[2])
        dose = 3.8 * max(0, min(2.0, (round(inset, 3) - 3.55) / 0.70))
        pred[:, 0] -= (
            dose
            * np.sign(x)
            * np.exp(-(((abs(x) - 51) / 22) ** 2) - (y / 18) ** 2)
            * np.clip((abs(q[:, 0]) - 1.6) / 3, 0, 1)
        )
        prev, q = (
            q,
            advance(
                q,
                stage.guide,
                0.0181,
                stage.strength,
                stage.iterations,
                desired=pred,
                previous=q,
            ),
        )
        controls.append(q)
    tail = refine(controls, 0, guide=True, corners=True)
    return np.concatenate([poses, tail[1:]])


def lower(poses):
    if n != 112:
        raise ValueError("the platen targets use the 112-cell chart")
    q = prev = np.rint((poses[-1] - rest) * 2**22) / 2**22 + rest
    stage = Stage(8, 3, 0.9, 0.09, 0.32, 0.245, 0.019, 15, 2.3, 480, tip=6)
    contact = Squeeze()
    contact.width = 0.00029
    contact.gap_weight = 0.97
    plate = Platen()
    _, advance = solver(n, carry=True, band=stage, press=contact, platen=plate)
    a, b, (S, *_) = sample(2)
    line = np.flatnonzero((a > 30) & (a < 70) & (abs(b) < 0.01))
    controls = [q]
    for _ in range(stage.end):
        fold = (S @ q)[line]
        first, second = fold[np.argsort(abs(fold[:, 2]))[:2]]
        inset = first[0] + (second[0] - first[0]) * first[2] / (first[2] - second[2])
        pred = plate.predict(q, prev, target, x, y, inset, stage)
        prev, q = (
            q,
            advance(
                q,
                stage.guide,
                0.0181,
                stage.strength,
                stage.iterations,
                desired=pred,
                previous=q,
            ),
        )
        controls.append(q)
    return np.concatenate([poses, couple(controls)[1:]])


def export(controls, guide=False):
    poses = (
        lower(align(refine(controls, 0, guide=True)))
        if guide
        else refine(controls, 24, refine(controls[:25], 0))
    )
    delta = np.rint((poses - rest) * 2**22)
    if not np.all(np.abs(delta) < 2**31):
        raise ValueError("displacement out of range")
    header = struct.pack("<4sIId", b"SQP2", n, len(poses), 1.5625)
    body = delta[:, (x >= 0) & (y >= 0)].astype("<i4").tobytes()
    (root / "candidate.bin").write_bytes(header + body)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--guide", action="store_true")
    guided = parser.parse_args().guide
    if guided:
        root = Path(".work/guide")
    root.mkdir(parents=True, exist_ok=True)
    controls = [initial()]
    if guided:
        drive(
            controls,
            Stage(
                10, 4, 1.44, 0.008, 0.15, 0.25, 0.026, 9, 0.4, 260, (1.5, 19.0, 14.0)
            ),
        )
        drive(
            controls,
            Stage(
                24, 4, 1.9, 0.008, 0.15, 0.30, 0.026, 9, 0.53, 260, (2.4, 21.0, 19.0)
            ),
        )
    else:
        drive(controls, Stage(24, 5, 1.44, 0.008, 0.15, 0.2, 0.026, 10, 0.4, 180))
        drive(controls, Stage(44, 4, 2, 0.02, 0.1, 0.27, 0.032, 8, 0.53, 440))
    export(controls, guided)
