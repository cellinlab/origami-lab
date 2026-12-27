"""Check a moving four-layer column and estimate passive roller rotation.

Coordinates in mm. Rotation is an ideal tangential fit along Y, not a
prescribed speed. Keep the axial slip that this one-axis fit cannot remove.
"""

import csv
import json
import sys
from pathlib import Path

import numpy as np
from nip import feed, read, root, start, x
from trimesh.triangles import closest_point, points_to_barycentric

expected = [10, 11, 21, 20, 30, 31, 41, 40]
n = 225**2


def weights(t):
    a, b, c = t

    def det(p, q):
        return p[0] * q[1] - p[1] * q[0]

    return np.array([det(b, c), det(c, a), det(a, b)])


def certify(a, b, ids, depth=0):
    # Quadratic Bernstein coefficients of the three projected barycentric
    # numerators. Opposite signs on any two certify a miss, even for a
    # projected triangle that turns over between two ordinary poses.
    m = (a + b) * 0.5
    A, B = weights(a), weights(b)
    c = np.stack((A, 2 * weights(m) - 0.5 * (A + B), B))
    eps = 1e-10
    if np.any(c.min(0) > eps) and np.any(c.max(0) < -eps):
        return
    area = c.sum(1)
    if area.max() < -eps:
        c = -c
        area = -area
    # Exclude any tangency, paper boundary or change of material sector
    # on the ray. Other-sheet intersections are screened by the sheet CCD.
    if area.min() > eps and (ids // n).min() == (ids // n).max():
        if np.any(c.max(0) < -eps):
            return
        u = ids % 225
        v = ids % n // 225
        if (
            min(u.min(), v.min()) > 0
            and max(u.max(), v.max()) < 224
            and all(
                (c @ line).min() > eps or (c @ line).max() < -eps
                for line in [
                    u - v,
                    u - 112,
                    v - 112,
                    u + v - 224,
                    v - (224 - u) * (np.sqrt(2) - 1),
                ]
            )
        ):
            return
    if depth >= 12:
        raise ValueError(("unresolved material column", ids, a, b))
    certify(a, m, ids, depth + 1)
    certify(m, b, ids, depth + 1)


def scan(p, q, tri, side):
    # X and Y are relative to the moving roller axis. Mirroring the
    # material indices leaves the layer labels unchanged.
    cut = (np.minimum(p[:, :2], q[:, :2]) <= 1e-9)[tri].any(1).all(1)
    cut &= (np.maximum(p[:, :2], q[:, :2]) >= -1e-9)[tri].any(1).all(1)
    hits = []
    for ids in tri[cut]:
        mat = ids if side > 0 else (ids // n) * n + ids % 225 * 225 + (ids % n) // 225
        a, b = p[ids], q[ids]
        certify(a, b, mat)
        r = weights(b)
        if abs(r.sum()) < 1e-11:
            continue
        r /= r.sum()
        if r.min() < -1e-10:
            continue
        u, v = r @ (mat % 225), r @ (mat % n // 225)
        group = (
            4
            if v > 112
            else 3
            if u + v > 224
            else 1
            if v < (224 - u) * (np.sqrt(2) - 1)
            else 2
        )
        z = r @ b[:, 2]
        if all(abs(z - previous) > 1e-9 for previous, _ in hits):
            hits.append((z, group * 10 + mat[0] // n))
    hits.sort(reverse=True)
    assert [h[1] for h in hits] == expected, hits
    heights = np.array([h[0] for h in hits])
    return float(sum(heights[1:-1:2] - heights[2::2]))


def bearing(prev, now, tri, a, b):
    # A material point chosen on the midpoint skin has an affine path.
    # Its two endpoint distances bound the entire interval, including
    # the distance from the two flat sides of the truncated sphere.
    mid = (prev + now) * 0.5
    center = (a + b) * 0.5
    faces = tri[(np.linalg.norm(mid - center, axis=1) < 3.6)[tri].any(1)]
    near = closest_point(mid[faces], np.tile(center, (len(faces), 1)))
    i = np.linalg.norm(near - center, axis=1).argmin()
    bary = points_to_barycentric(mid[faces[i : i + 1]], near[i : i + 1])[0]
    assert bary.min() > -1e-9
    bary = np.maximum(bary, 0)
    bary /= bary.sum()
    p = bary @ prev[faces[i]] - a
    q = bary @ now[faces[i]] - b
    r = (p + q) * 0.5
    delta = q - p
    tangent = delta - r * (delta @ r) / (r @ r)
    axis = np.array([0, -r[2], r[1]])
    angle = (axis @ tangent) / (axis @ axis)
    return np.array(
        [
            angle,
            np.linalg.norm(tangent - angle * axis),
            np.linalg.norm(tangent),
            max(np.linalg.norm(p), np.linalg.norm(q)),
            max(abs(p[0]), abs(q[0])),
        ]
    )


def roll(gpu=False):
    g, f = read()
    table = json.loads(Path("src/line/nip.json").read_text())
    total = np.zeros((2, 3))
    rows = []
    maximum = np.zeros(2)
    # Only a face straddling X can be intersected by the column. Screen
    # both ends of each interval in case that face was initially outside.
    prev = g[start]
    if gpu:
        prev = prev.astype("f4").astype("f8")
    last = table[0]
    for j, row in enumerate(table):
        k = start + j
        curr = g[k]
        if gpu:
            curr = curr.astype("f4").astype("f8")
        assert row[2] == feed(k)
        air = []
        turns = []
        for side in (1, -1):
            X = side * x
            small = f[
                (np.minimum(prev[:, 0], curr[:, 0]) <= X + 1e-9)[f].any(1)
                & (np.maximum(prev[:, 0], curr[:, 0]) >= X - 1e-9)[f].any(1)
            ]
            air.append(scan(prev - [X, last[2], 0], curr - [X, row[2], 0], small, side))
            if j:

                def axis(record, d, xx=X):
                    return np.array([xx, record[2], record[d] - 120])

                turns.append(
                    np.array(
                        [
                            bearing(prev, curr, f, axis(last, d), axis(row, d))
                            for d in (0, 1)
                        ]
                    )
                )
        assert abs(air[0] - air[1]) < 1e-7
        if j:
            np.testing.assert_allclose(turns[0][:, :3], turns[1][:, :3], atol=1e-6)
            maximum = np.maximum(
                maximum, np.max(np.stack(turns)[:, :, 3:], axis=(0, 1))
            )
            total += turns[0][:, :3]
        rows.append([k, row[2], air[0], *total.T.ravel().tolist()])
        prev, last = curr, row
    assert maximum[0] + 0.008 < 2.5 and maximum[1] < 1.8
    print(
        "single" if gpu else "double",
        "witness radius, half width",
        maximum,
        "first/last",
        rows[0],
        rows[-1],
        flush=True,
    )
    return rows


if __name__ == "__main__":
    rows = roll()
    check = roll(True)
    np.testing.assert_allclose(rows, check, atol=2e-4)
    path = Path("src/line/rolling.json")
    content = (
        json.dumps(
            [[round(v, 8) for v in row[2:7]] for row in rows], separators=(",", ":")
        )
        + "\n"
    )
    if "--write" in sys.argv:
        path.write_text(content)
    else:
        assert json.loads(path.read_text()) == json.loads(content)
    with (root / "B09-rolling.csv").open("w") as out:
        writer = csv.writer(out, lineterminator="\n")
        writer.writerow(
            [
                "stroke",
                "y_mm",
                "air_mm",
                "lower_rad",
                "upper_rad",
                "lower_slip_mm",
                "upper_slip_mm",
                "lower_locked_mm",
                "upper_locked_mm",
            ]
        )
        writer.writerows(rows)
