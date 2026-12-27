"""Independent, through-thickness rays and moving entry on the browser mesh."""

import hashlib
from pathlib import Path

import numpy as np
from mesh import trajectory
from pads import check, clipped


def probe():
    f, poses = trajectory()
    # The first and last grid have different material labels.
    # The petal subtrajectory keeps the initial material assignment.
    check(f, poses)

    a, b, c = poses[-1][f].astype(float).transpose(1, 0, 2)
    data = Path(".work/sequence/pleat.material").read_bytes()
    if (
        hashlib.sha256(data).hexdigest()
        != "7455909e051b3c1e0580f83785c7dc71feffdda50ce5f6ec0ff8039a6864eae7"
    ):
        raise ValueError("wrong final labels")
    raw = np.frombuffer(data, "<f8").reshape(-1, 3)
    if not np.allclose(raw[:, 0], poses[-1, :, 0], rtol=0, atol=3e-6):
        raise ValueError("misregistered labels")
    u = b - a
    v = c - a
    det = u[:, 0] * v[:, 2] - v[:, 0] * u[:, 2]

    def read(x, h, faces=False):
        dx = x - a[:, 0]
        dz = -h - a[:, 2]
        with np.errstate(divide="ignore", invalid="ignore"):
            s = (dx * v[:, 2] - dz * v[:, 0]) / det
            t = (dz * u[:, 0] - dx * u[:, 2]) / det
            edge = np.minimum.reduce([1 - s - t, s, t])
        mask = (det != 0) & (edge >= -1e-9)
        if not np.all(edge[mask] > 1e-9):
            raise ValueError(("edge", x, h))
        ids = np.flatnonzero(mask)
        val = a[ids, 1] + s[ids] * u[ids, 1] + t[ids] * v[ids, 1]
        j = val.argsort()
        heights = val[j]
        ids = ids[j]
        if (
            not len(ids)
            or len(ids) % 2
            or np.min(det[ids] * np.tile([1, -1], len(ids) // 2)) <= 0
        ):
            raise ValueError((x, h, "invalid entry/exit"))
        weights = np.stack([1 - s[ids] - t[ids], s[ids], t[ids]], axis=1)
        orig = np.einsum("ij,ijk->ik", weights, raw[f[ids]])
        labels = (
            np.floor(16 * np.arctan2(orig[:, 1], orig[:, 0]) / np.pi).astype(int) + 5
        )
        if faces:
            return ids
        return heights, labels

    order = np.array([4, 1, 2, 3, 6, 7, 8, 5]).repeat(2)
    gap = 100
    h0 = 4.08 + 10.72 - 4.08 * np.pi / 2

    def cover(lo, hi, expected=None):
        # Check a whole closed rectangle, including shared edges. Each
        # projected sheet has constant multiplicity if the projection
        # never folds and no edge of the sheet ends inside the rectangle.
        target = np.array([lo, hi])
        tri = poses[-1][f].astype(float)
        proj = tri[:, :, [0, 2]] * [1, -1]
        keep = ((proj.max(1) >= lo) & (proj.min(1) <= hi)).all(1)
        groups = {}
        err = 0
        margin = 100
        if expected is not None:
            mid = read(*target.mean(0))[0]
        for i in np.flatnonzero(keep):
            poly = clipped(np.column_stack([proj[i], raw[f[i], :2]]), lo, hi)
            if not poly:
                continue
            if expected is None:
                # Each positive/negative Y skin has its own sign. No
                # cut wall or tangent triangle may touch the rectangle.
                _, y, z = raw[f[i]].T
                side = np.sign(y[0])
                skin = np.sign(z[0])
                if not (
                    (side * y > 0).all()
                    and (skin * z > 0).all()
                    and (side * tri[i, :, 1] > 0).all()
                    and side * skin * det[i] != 0
                ):
                    raise ValueError(("tip boundary", i))
                key = (side, skin)
            else:
                key = np.abs(tri[i, 0, 1] - mid).argmin()
                err = max(err, abs(tri[i, :, 1] - mid[key]).max())
                x, y = np.array(poly)[:, 2:].T
                theta = (expected[key] - 4.5) * np.pi / 16
                for s in (-1, 1):
                    margin = min(
                        margin,
                        (
                            s
                            * (
                                y * np.cos(theta - s * np.pi / 32)
                                - x * np.sin(theta - s * np.pi / 32)
                            )
                        ).min(),
                    )
            if det[i] == 0:
                raise ValueError("projection lost rank")
            groups.setdefault(key, []).append(i)
        seed = read(*target.mean(0), faces=True)
        counts = []
        for key, ids in groups.items():
            if (det[ids] * np.sign(det[ids[0]]) <= 0).any():
                raise ValueError(("turnback", key))
            if len(np.intersect1d(ids, seed)) != 1:
                raise ValueError(("wrong degree", key))
            pieces = f[ids]
            edge = np.vstack([pieces[:, [j, (j + 1) % 3]] for j in range(3)])
            # A manifold edge between this group and another triangle
            # can only lie outside the window. A projected vertex inside
            # could otherwise be a branching point. Check the whole star.
            edge, num = np.unique(np.sort(edge, axis=1), axis=0, return_counts=True)
            for e in edge[num == 1]:
                p = poses[-1][e][:, [0, 2]] * [1.0, -1.0]
                if clipped(p, lo, hi):
                    raise ValueError(("open boundary", key, e))
            counts.append(len(ids))
        heights, labels = read(*target.mean(0))
        if len(groups) != len(heights) or len(heights) != (
            4 if expected is None else len(expected)
        ):
            raise ValueError(("coverage", counts, labels))
        if expected is not None and (
            not np.array_equal(labels, expected)
            or err > 1e-6
            or margin <= 0
            or np.min(heights[2::2] - heights[1:-1:2]) - 2 * err < 0.01199
        ):
            raise ValueError(("flat", labels, margin, err))
        print(
            "rectangle",
            lo,
            hi,
            "sheet triangles",
            counts,
            "sector margin",
            margin if expected is not None else "-",
        )

    def seam():
        # At H below half the thickness the two ends of a U-shaped
        # cross section merge. Count the connected intervals of solid,
        # separately from crossings of the midsurface.
        keep = (raw[:, 1] >= 0) & (raw[:, 1] < 1.3)
        levels = np.unique(raw[keep, 1])
        for side in [-1, 1]:
            for z in [-0.036, 0.036]:
                last = -np.inf
                for y in levels:
                    i = np.flatnonzero((raw[:, 1] == side * y) & (raw[:, 2] == z))
                    x, v, h = poses[-1][i].T
                    if not (
                        len(i) == 2
                        and np.min(x) < 16
                        and np.max(x) > 21
                        and h[0] == h[1]
                        and v[0] == v[1]
                        and -h[0] > last
                        and (v[0] * side > 0 if y else v[0] == 0)
                    ):
                        raise ValueError(("seam slopes", i))
                    last = -h[0]
                    if not y and last != np.float32(-z):
                        raise ValueError("seam gauge")
                if last <= 0.1:
                    raise ValueError("incomplete seam")
        p = poses[-1][f]
        near = (
            (p[:, :, 0].max(1) >= 16)
            & (p[:, :, 0].min(1) <= 21)
            & (-p[:, :, 2].max(1) <= 0.1)
            & (-p[:, :, 2].min(1) >= 0)
        )
        src = raw[f[near]]
        if (
            np.any(np.ptp(src[:, :, 2], axis=1) > 0)
            or np.max(abs(src[:, :, 1])) > levels[-1]
        ):
            raise ValueError("another fold overlaps seam")
        print("seam", near.sum(), "transition H", float(np.float32(0.036)))

    seam()
    cover([7.0, 0.1], [20.69, 4.12])
    cover([5.8, 0.1], [7.0, 1.5])
    cover([57.04, h0 - 0.03], [57.10, h0 + 0.03], order)

    for x in np.linspace(57.04, 57.10, 21):
        for h in np.linspace(h0 - 0.03, h0 + 0.03, 21):
            y, labels = read(x, h)
            if not np.array_equal(labels, order):
                raise ValueError(("stack", x, h, labels))
            gap = min(gap, np.min(y[2::2] - y[1:-1:2]))
    _, wrong = read(52, h0)
    if not np.array_equal(wrong, np.repeat([3, 1, 1, 2, 7, 8, 8, 6], 2)):
        raise ValueError(wrong)
    print("52 mm", wrong[::2])
    print("root", 441, order[::2], "least gap", gap)
    if gap < 0.01199:
        raise ValueError(gap)

    def count(lines):
        hist = {}
        for x, h in lines:
            _, labels = read(x, h)
            num = len(labels) // 2
            hist[num] = hist.get(num, 0) + 1
        if hist != {2: len(lines)}:
            raise ValueError(hist)
        return hist

    print(
        "tip",
        count(
            [
                (r * np.cos(t), r * np.sin(t))
                for r in np.linspace(6, 14, 21)
                for t in np.linspace(0.1, 0.9, 21) * np.pi / 16
            ]
        ),
    )
    pivot = 0.39 * 150 / (2 * np.sqrt(2))
    print(
        "diagonal", count([(pivot - 1.38 * h, h) for h in np.linspace(0.1, 3.1, 101)])
    )
    print("bill", read(pivot - 2 * 1.38, 2))


if __name__ == "__main__":
    probe()
