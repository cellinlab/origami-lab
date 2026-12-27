"""Check the stationary pads of the front and back folds on the display mesh."""

import hashlib
from pathlib import Path

import numpy as np
from layers import frame, load


def stack(faces, positions, k):
    pts = frame(positions[k])
    source = frame(positions[0])[:, [0, 2]]
    # Use the boundaries of the source sectors, never the displayed color.
    tri = pts[faces]
    keep = ((tri[:, :, :2].max(1) >= [47, 6]) & (tri[:, :, :2].min(1) <= [54, 8])).all(
        1
    )
    ids = faces[keep]
    p = pts[ids]
    centres = 1.36 - 0.5 * np.pi * 1.83 + np.array([-1.914, -1.83, 1.83, 1.914])
    heights = (centres[:, None] + np.array([-0.036, 0.036])).ravel()
    index = abs(p[:, 0, 2, None] - heights).argmin(1)
    levels = np.arange(*{24: (2, 6), 76: (2, 8), 128: (0, 8)}[k])
    if not np.array_equal(np.unique(index), levels):
        raise ValueError("missing pad")
    err = abs(p[:, :, 2] - heights[index, None]).max()
    XY = source[ids]
    theta = (index // 2 - 1.5) * np.pi / 8
    x, y = XY.transpose(2, 0, 1)
    margin = min(
        (
            s
            * (
                y * np.cos(theta[:, None] - s * np.pi / 16)
                - x * np.sin(theta[:, None] - s * np.pi / 16)
            )
        ).min()
        for s in (-1, 1)
    )
    a, b, c = p.transpose(1, 0, 2)
    u, v = b - a, c - a
    det = np.cross(u, v)[:, 2]
    if not (err < 1e-6 and margin > 0 and (det * (1 - 2 * (index % 2))).min() > 0):
        raise ValueError(
            ("invalid pad", k, err, margin, (det * (1 - 2 * (index % 2))).min())
        )
    # All triangles crossing the window have the same projected
    # orientation in each slot. One interior ray fixes the degree.
    q = (50.53, 7.012)
    h = q - a[:, :2]
    s = (h[:, 0] * v[:, 1] - h[:, 1] * v[:, 0]) / det
    t = (u[:, 0] * h[:, 1] - u[:, 1] * h[:, 0]) / det
    edge = np.minimum.reduce([1 - s - t, s, t])
    if not (
        abs(edge).min() > 1e-8 and np.array_equal(np.sort(index[edge > 0]), levels)
    ):
        raise ValueError("ambiguous interior ray")
    print(
        k,
        len(ids),
        "height error",
        err,
        "sector margin",
        margin,
        "gap lower bound",
        (heights[levels][2::2] - heights[levels][1:-1:2]).min() - 2 * err,
    )

    return ids


def outside(faces, positions, start, stop, sign, fixed):
    # Keep EVERY triangle touching the original window fixed. Any moving
    # triangle entering it must be entirely on the intended outer side,
    # even when only its swept bounding box touches the window.
    base = 1.36 - 0.5 * np.pi * 1.83
    a = frame(positions[start])
    count = 0
    gap = np.inf
    for k in range(start, stop):
        b = frame(positions[k + 1])
        moved = (a != b).any(1)
        if moved[fixed].any():
            raise ValueError("a stationary layer moved")
        low = np.minimum(a[:, :2], b[:, :2])[faces].min(1)
        high = np.maximum(a[:, :2], b[:, :2])[faces].max(1)
        touches = ((high >= [47, 6]) & (low <= [54, 8])).all(1)
        ids = faces[touches & moved[faces].any(1)]
        if len(ids):
            count += len(ids)
            # The reference faces differ from ideal height by <1e-6 mm.
            for p in (a, b):
                gap = min(gap, (sign * (p[ids, 2] - base)).min() - 1.83 - 0.036 - 1e-6)
        a = b
    if not (count and gap > 0.01199):
        raise ValueError(("layer order", start, count, gap))
    print(start, stop, "moving face spans", count, "gap bound", gap)


def trajectory():
    with Path(".work/sequence/roll.grid").open("rb") as data:
        if (
            hashlib.file_digest(data, "sha256").hexdigest()
            != "b61ce3131fb0d72fd34291c531e9e02e9e47cc5d2699f80055ac8d7a1224b185"
        ):
            raise ValueError("changed trajectory")
    return load("roll")


if __name__ == "__main__":
    F, P = trajectory()
    for k, sign in [(24, 1), (76, -1)]:
        fixed = stack(F, P, k)
        outside(F, P, k, k + 52, sign, fixed)
    stack(F, P, 128)
