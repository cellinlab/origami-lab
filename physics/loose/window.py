"""Bound all layers over X in [40,54], Z in [9,13], including the sweeps."""

import numpy as np
from layers import frame, load, probe

COS = np.cos(np.pi / 8)
SIN = np.sin(np.pi / 8)
LO = np.array([40.0, 9.0])
HI = np.array([54.0, 13.0])
CORNERS = np.array([[x, y] for x in (LO[0], HI[0]) for y in (LO[1], HI[1])])
ERR = 1e-6
TOL = 1e-5


def bands(k):
    # Axis heights of the six or eight flat faces. In the front-only
    # case the rear flap has not yet turned, so skip its first two slots.
    t = max(0, k - 72) / 192
    r = 2.01 * (0.042 / 2.01) ** t
    f = (r - 0.042) / (2.01 - 0.042)
    radius = 0.294 + (1.83 - 0.294) * f
    mid = (1.36 - np.pi * 1.83 / 2) * f
    heights = (
        mid
        + np.array([-radius - 2 * r, -radius, radius, radius + 2 * r])[:, None]
        + np.array([-0.0355, 0.0355])[None, :]
    )
    return heights.ravel(), radius, r, mid, f


def original(k, points, layer):
    # Inverse of the two rigid flanks. For a particular layer only the
    # translation depends on k. Linear interpolation of that translation
    # therefore bounds all intermediate material labels.
    _, radius, r, mid, f = bands(k)
    sign = np.where(layer[:, None] < 2, -1, 1)
    tangent = radius * np.pi / 2 + sign * mid
    offset = (
        0.32403262789041515 * (1 - f)
        + f * np.where(sign > 0, 0.29, (COS - SIN) * (np.pi * 1.83 - 1.36) + 0.015)
        + r * np.pi / 2
    )
    x = points[:, :, 0]
    y = points[:, :, 1] - radius + tangent
    d = np.where(
        ((layer == 0) | (layer == 3))[:, None], 2 * (offset + SIN * x - COS * y), 0
    )
    return np.stack([x - SIN * d, sign * (y + COS * d)], axis=2)


def sector_clearance(k, layers):
    x, y = original(k, CORNERS[None, :, :], layers).transpose(2, 0, 1)
    angle = (layers - 1.5) * np.pi / 8
    # Signed distance to both bounding lines at every box corner.
    return min(
        (
            sign
            * (
                y * np.cos(angle[:, None] - sign * np.pi / 16)
                - x * np.sin(angle[:, None] - sign * np.pi / 16)
            )
        ).min()
        for sign in (1, -1)
    )


def cross(a, b):
    return (a[:, 1, 0] - a[:, 0, 0]) * (b[:, 2, 1] - b[:, 0, 1]) - (
        a[:, 2, 0] - a[:, 0, 0]
    ) * (b[:, 1, 1] - b[:, 0, 1])


def window(faces, poses):
    raw = frame(poses[0])[:, [0, 2]]

    def boxes(k):
        p = frame(poses[k])
        projected = p[faces, :2]
        return p, projected.min(axis=1), projected.max(axis=1)

    candidates = 0
    error = label_error = 0.0
    det = margin = separation = np.inf
    for k in [48, *range(72, 264)]:
        if k in (48, 72):
            p, lo, hi = boxes(k)
        j = k if k == 48 else k + 1
        q, l, h = boxes(j)
        # Enclose the swept projected triangle using its six vertices.
        mask = (np.minimum(lo, l) <= HI + TOL) & (np.maximum(hi, h) >= LO - TOL)
        ids = faces[mask.all(axis=1)]
        candidates += len(ids)
        a = p[ids]
        b = q[ids]
        start = bands(k)[0]
        slot = abs(a[:, 0, 2, None] - start).argmin(axis=1)
        present = np.arange(2 if k == 48 else 0, 8)
        if not np.array_equal(np.unique(slot), present):
            raise ValueError("layer missing or duplicated")
        # Signed projected area is quadratic in time. Every candidate
        # stays strictly transverse, with fixed entry or exit direction.
        coeff = np.array(
            [cross(a, a), (cross(a, b) + cross(b, a)) / 2, cross(b, b)]
        ) * (1 - 2 * (slot % 2))
        det = min(det, coeff.min())
        for step, x in [(k, a), (j, b)]:
            levels = bands(step)[0]
            separation = min(separation, np.diff(levels[present]).min())
            error = max(error, np.max(abs(x[:, :, 2] - levels[slot, None])))
            diff = original(step, x, slot // 2) - raw[ids]
            label_error = max(label_error, np.linalg.norm(diff, axis=2).max())
            margin = min(margin, sector_clearance(step, present[::2] // 2))
        p, lo, hi = q, l, h
    print(
        "faces over time",
        candidates,
        "height and label errors",
        error,
        label_error,
        "projected area coefficient",
        det,
        "sector margin",
        margin,
        "slot separation",
        separation,
    )
    if not (
        det > 0 and error < ERR and label_error < TOL < margin and separation > 2 * ERR
    ):
        raise ValueError("unresolved layer window")


if __name__ == "__main__":
    faces, poses = load("loose")
    # The measured lines include an interior line to anchor the crossing
    # counts. Transversality and separated height intervals preserve them.
    probe(faces, poses)
    window(faces, poses)
