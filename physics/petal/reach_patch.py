"""Check a finite footprint on the *smooth* sheet, independently of the display mesh.

Run after the regularity and injectivity checks in closure.ts. The two offsets
therefore inherit the orientation of the centre sheet. Dimensions in mm.
"""

import numpy as np

N = 112
HALF = 0.036
EPS = 1e-8
convert = np.array([[1, 4, 1, 0], [0, 4, 2, 0], [0, 2, 4, 0], [0, 1, 4, 1]]) / 6
left = np.array([[8, 0, 0, 0], [4, 4, 0, 0], [2, 4, 2, 0], [1, 3, 3, 1]]) / 8
right = left[::-1, ::-1]
expected = np.array([0, 1, -1, 1, -1])


def change(net, u, v):
    return np.einsum("ai,bj,n...ijd->n...abd", u, v, net, optimize=True)


def cells(q):
    net = q.reshape(N + 3, N + 3, 3)
    ij = np.indices((N, N)).reshape(2, -1).T
    blocks = np.lib.stride_tricks.sliding_window_view(net, (4, 4), axis=(0, 1))
    return change(
        blocks.reshape(-1, 3, 4, 4).transpose(0, 2, 3, 1), convert, convert
    ), ij


def refine(net, ij):
    boxes, grid = [], []
    for i, u in enumerate((left, right)):
        for j, v in enumerate((left, right)):
            boxes.append(change(net, u, v))
            grid.append(2 * ij + [i, j])
    return np.concatenate(boxes), np.concatenate(grid)


def candidates(net, ij, lo, hi):
    # Every point at every normal offset is within 36 um of the convex hull.
    xy = net[..., :2]
    use = (
        (xy.reshape(len(net), -1, 2).min(1) <= hi + HALF + EPS)
        & (xy.reshape(len(net), -1, 2).max(1) >= lo - HALF - EPS)
    ).all(1)
    return net[use], ij[use]


def classify(net, ij, depth):
    # Exclude cuts and material boundaries. Use all four parametric corners.
    a, b = (
        (ij[:, None, :] + np.array([[0, 0], [1, 0], [1, 1], [0, 1]]))
        * (150 / (N << depth))
    ).transpose(2, 0, 1)
    good = ((a > EPS) & (b < 150 - EPS) & (a < b - EPS) & (b > 75 + EPS)).all(1)
    for line in (a - 75, a + b - 150, a - (150 - b) * (np.sqrt(2) - 1)):
        good &= (line.min(1) > EPS) | (line.max(1) < -EPS)
    u, v = a[:, 0], b[:, 0]
    group = np.select(
        [u > 75, u + v > 150, u < (150 - v) * (np.sqrt(2) - 1)], [4, 3, 1], 2
    )

    # Convex hulls of each tangent. Bilinearity bounds their cross product.
    def partial(d):
        return np.diff(net[..., :2], axis=d - 4).reshape(len(net), -1, 2) * (
            3 * (N << depth) / 150
        )

    x, y = partial(1)[:, :, None, :], partial(2)[:, None, :, :]
    det = x[..., 0] * y[..., 1] - x[..., 1] * y[..., 0]
    sign = expected[group, None, None]
    return good & ((det * sign).min((1, 2)) > EPS), group


def degree(net, ij, depth, ref):
    # All tiles with a possible hit have the same size. Remove shared edges.
    # An edge on the outside borders a rejected tile, so its hull enlarged
    # by HALF misses ref. Check that again explicitly before replacing each
    # offset boundary arc with its centre-sheet chord for the winding count.
    good, tag = classify(net, ij, depth)
    if not good.all():
        raise ValueError("ambiguous reference tile")
    index = {tuple(k): g for k, g in zip(ij, tag, strict=True)}
    winding = np.zeros(5, dtype=int)
    boundary = 0
    for (i, j), p, g in zip(ij, net, tag, strict=True):
        for neighbour, arc in [
            ((i, j - 1), p[:, 0]),
            ((i + 1, j), p[-1, :]),
            ((i, j + 1), p[::-1, -1]),
            ((i - 1, j), p[0, ::-1]),
        ]:
            if neighbour in index:
                if index[neighbour] != g:
                    raise ValueError("adjacent sectors")
                continue
            xy = arc[:, :2] - ref
            if not ((xy.min(0) > HALF + EPS) | (xy.max(0) < -HALF - EPS)).any():
                raise ValueError("unresolved boundary")
            a, b = xy[[0, 3]]
            if min(abs(a[1]), abs(b[1])) < EPS:
                raise ValueError("vertex on winding ray")
            if (a[1] > 0) != (b[1] > 0):
                x = a[0] - a[1] * (b[0] - a[0]) / (b[1] - a[1])
                if abs(x) < EPS:
                    raise ValueError("ambiguous chord")
                if x > 0:
                    winding[g] += 1 if b[1] > a[1] else -1
            boundary += 1
    if not np.array_equal(winding, expected):
        raise ValueError(("unexpected degree", winding))
    # At this ray the four whole z ranges are disjoint. Which skin comes
    # first in each pair follows from its outward normal.
    ranges = []
    for g in range(1, 5):
        z = net[tag == g, ..., 2]
        ranges.append([z.min() - HALF, z.max() + HALF])
    z = np.array(ranges)
    if not (z[:-1, 0] > z[1:, 1] + EPS).all():
        raise ValueError(("depth order", z))
    print(
        "reference tiles",
        len(ij),
        "boundary edges",
        boundary,
        "degree",
        winding[1:],
        "height bounds",
        z,
    )


def cover(series, lo, hi):
    # Positions and both tangents lie in their joint endpoint hulls
    # because the control points move piecewise linearly in time.
    if not np.isfinite(series).all():
        raise ValueError("invalid control net")
    p, grid = zip(*(cells(q) for q in series), strict=True)
    net, grid = np.stack(p, axis=1), grid[0]
    count = 0
    for d in range(7):
        net, grid = candidates(net, grid, lo, hi)
        if not len(net):
            break
        ok, _ = classify(net, grid, d)
        count += ok.sum()
        if ok.all():
            break
        net, grid = refine(net[~ok], grid[~ok])
    else:
        raise ValueError(("unresolved footprint", grid[0] * 150 / (N << 7)))
    return count, d


def check(series, width=0.7):
    if not width > 0 or len(series) < 2:
        raise ValueError("empty footprint")
    # A connected rectangle with no projected silhouette, seam or paper edge.
    # The count cannot change here. A depth swap would require penetration.
    ref = np.array([-3.17, -10.15])
    lo, hi = ref - [13.36, width], ref + [0, width]
    spans = len(series) - 1
    checks = [cover(series[k : k + 5], lo, hi) for k in range(0, spans, 4)]
    print(
        "rectangle",
        lo,
        hi,
        "spans",
        spans,
        "accepted tiles",
        sum(t for t, _ in checks),
        "depth",
        max(d for _, d in checks),
    )
    p, k = cells(series[-1])
    for depth in range(7):
        p, k = candidates(p, k, ref, ref)
        if depth < 6:
            p, k = refine(p, k)
    degree(p, k, 6, ref)


if __name__ == "__main__":
    import json
    from pathlib import Path

    from infeed import getq

    report = json.loads(Path("src/physics/reach.json").read_text())
    nets = getq("reach", 680, report["spans"], since=50)
    check(nets)
    import sys

    for name in (
        ["squeeze", "settle", "nest", "recover"]
        if "--recover" in sys.argv
        else ["squeeze", "settle", "nest"]
        if "--nest" in sys.argv
        else ["squeeze", "settle"]
        if "--settle" in sys.argv
        else ["squeeze"]
        if "--squeeze" in sys.argv
        else []
    ):
        current = json.loads(Path(f"src/physics/{name}.json").read_text())
        path = getq(name, report["count"], current["spans"], since=0)
        if current["parent"] != report["hash"] or not np.array_equal(nets[-1], path[0]):
            raise ValueError("different smooth sheet at join")
        check(path)
        nets, report = path, current
    base = getq("turn", 604, 76)
    try:
        check([base, base])
    except ValueError as e:
        if "unresolved footprint" not in str(e):
            raise
        print("parent correctly rejected", e)
    else:
        raise ValueError("missing negative control")
