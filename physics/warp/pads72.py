"""Material and swept-face bounds over a rectangular patch in step 9."""

import sys

import numpy as np
from verify72 import meshes, root

sys.path.insert(0, str(root / "pleat"))
from pads import clipped, outside

low = np.array([17.5, 1.4])
high = np.array([19, 2])


def stack(faces, poses, k, pitch=0.084):
    pts = poses[k]
    heights = (
        pitch * np.array([-4.5, -3.5, 3.5, 4.5])[:, None] + [-0.036, 0.036]
    ).ravel()
    levels = np.arange(*{24: (2, 6), 48: (2, 8), 72: (0, 8)}[k])
    tri = pts[faces][:, :, :2]
    ids = faces[((tri.max(1) >= low) & (tri.min(1) <= high)).all(1)]
    pieces = []
    keep = []
    for i, p in enumerate(pts[ids]):
        poly = clipped(np.column_stack([p, poses[0, ids[i]][:, [0, 2]]]), low, high)
        if len(poly):
            pieces.extend(poly)
            keep.append(i)
    ids = ids[keep]
    p = pts[ids]
    index = abs(p[:, 0, 2, None] - heights).argmin(1)
    err = abs(p[:, :, 2] - heights[index, None]).max()
    points = np.array(pieces)
    sectors = np.array([1, 4, 5, 8])
    theta = (
        (sectors[abs(points[:, 2, None] - heights).argmin(1) // 2] - 4.5) * np.pi / 16
    )
    x, y = points[:, 3:5].T
    margin = min(
        (
            s
            * (y * np.cos(theta - s * np.pi / 32) - x * np.sin(theta - s * np.pi / 32))
        ).min()
        for s in (-1, 1)
    )
    a, b, c = p.transpose(1, 0, 2)
    u, v = b - a, c - a
    det = np.cross(u, v)[:, 2]
    if not (err < 1e-6 and margin > 0.061 and (det * (1 - 2 * (index % 2))).min() > 0):
        raise ValueError(("pad", k, err, margin, (det * (1 - 2 * (index % 2))).min()))
    h = [18.102, 1.5] - a[:, :2]
    s = (h[:, 0] * v[:, 1] - h[:, 1] * v[:, 0]) / det
    t = (u[:, 0] * h[:, 1] - u[:, 1] * h[:, 0]) / det
    edge = np.minimum.reduce([1 - s - t, s, t])
    if not (
        abs(edge).min() > 1e-9
        and np.array_equal(np.sort(index[edge > 0]), levels)
        and np.array_equal(np.unique(index), levels)
    ):
        raise ValueError("ambiguous ray")
    print(k, len(ids), "err", err, "margin", margin, "order", sectors[levels[::2] // 2])
    return ids


if __name__ == "__main__":
    if "--space" in sys.argv:
        from verify_space import check

        f, turn = check("spaceStart")
        pitch = 0.12
    else:
        f, turn, _, _ = meshes()
        pitch = 0.084
    a, q, v = turn[:73].astype(float).transpose(2, 0, 1)
    m = 1.38
    c = np.hypot(1, m)
    pts = np.stack(
        [0.39 * 150 / np.sqrt(8) - (m * a + q) / c, (m * q - a) / c, v], axis=2
    )
    for k, sign in [(24, 1), (48, -1)]:
        ids = stack(f, pts, k, pitch)
        outside(
            f,
            pts,
            k,
            sign,
            ids,
            low=low,
            high=high,
            base=0,
            radius=3.5 * pitch,
            steps=24,
        )
    stack(f, pts, 72, pitch)
