"""Check the actual B09 alternating motion, including both hands and both skins."""

import json
from pathlib import Path

import numpy as np
from alternate_path import decode, stagger
from deflection import skin, solids, verify
from edge_pair import check_pair
from trimesh.triangles import closest_point
from turn_order import audit
from window import MARKS, window

base = Path(".work/line/B09-alternate")


def transpose(j):
    return j // 50625 * 50625 + j % 225 * 225 + j % 50625 // 225


def contacts(p, faces, cmd):
    points = np.stack([cmd[:, [2, 3, 4]], cmd[:, [5, 3, 6]]], axis=1)
    points[:, :, 2] -= 120
    # For a rigid, non-rotating ball this is the travel of the marked
    # material site relative to the head. Actual shear/slip is unknown.
    delta = points - p[:, [1012, 112 * 225 + 4]]
    n = len(delta) // 2
    assert np.max(abs(np.diff(points[: n + 1, 1], axis=0))) < 1e-10
    assert np.max(abs(np.diff(points[n:, 0], axis=0))) < 1e-10
    assert np.ptp(points[:, :, 1]) < 1e-10
    radius = np.linalg.norm(delta, axis=2)
    tilt = np.degrees(np.arccos(delta[:, :, 2] / radius))
    # Convex ball and cone constraints extend to interpolated marker vectors.
    assert tilt.max() < 65 and np.max(abs(radius - 1.46)) < 2e-5
    # A rotation by atan2(cross,dot) cancels the azimuth of the
    # horizontal vector from the mark to the ball. Its remaining path
    # has coordinates (hypot(x,y),z). Since hypot is convex on a line,
    # radial speed is monotone, so the two endpoint speeds bound the arc.
    xy = delta[:, :, :2]
    radii = np.linalg.norm(xy, axis=2)
    assert np.min((xy * xy[:1]).sum(2)) > 0
    angles = np.arctan2(xy[:, :, 1], xy[:, :, 0])
    np.testing.assert_allclose(cmd[:, 11:13], angles - angles[0], atol=4e-6, rtol=0)
    radial = xy / radii[:, :, None]
    dr = np.diff(xy, axis=0)
    peak = np.maximum(abs((radial[:-1] * dr).sum(2)), abs((radial[1:] * dr).sum(2)))
    arc = np.hypot(peak, np.diff(delta[:, :, 2], axis=0)).sum(0)
    straight = np.linalg.norm(np.diff(delta, axis=0), axis=2).sum(0)
    print(
        "relative travel with yaw <=",
        arc,
        "mm. final rotation",
        np.degrees(cmd[-1, 11:13]),
    )
    assert (arc < straight).all()
    depth = []
    for v, tips in zip(p, points, strict=True):
        for j, tip in zip([1012, 112 * 225 + 4], tips, strict=True):
            ids = faces[(np.linalg.norm(v - tip, axis=1) < 4)[faces].any(1)]
            pos = closest_point(v[ids], np.broadcast_to(tip, (len(ids), 3)))
            d = np.linalg.norm(pos - tip, axis=1)
            depth.append(1.5 - d.min())
            hit = ids[d <= 1.5]
            assert len(hit) > 0 and (hit < 50625).all()
            assert (
                np.max(abs(hit // 225 - j // 225)) <= 4
                and np.max(abs(hit % 225 - j % 225)) <= 4
            )
    assert min(depth) > 0 and max(depth) < 0.15
    print(
        "head tilt, depth, marker travel",
        tilt.max(),
        min(depth),
        max(depth),
        np.linalg.norm(np.diff(delta, axis=0), axis=2).sum(0),
    )


def check():
    report = json.loads(Path("src/line/alternate.json").read_text())
    n = report["spans"]
    orig = decode("draw")
    source = decode("alternate")
    assert np.array_equal(orig[-1], source[0])
    assert report["count"] == 920 + 2 * n and len(orig) == 29
    nets = stagger(source)
    data = base.with_suffix(".grid").read_bytes()
    assert tuple(np.frombuffer(data, "<u4", count=3)) == (101250, 202496, 28 + 2 * n)
    faces = (
        np.frombuffer(data, "<u4", count=202496 * 3, offset=12)
        .reshape(-1, 3)
        .astype(np.int64)
    )
    xyz = np.frombuffer(data, "<f8", offset=12 + 202496 * 12).reshape(
        29 + 2 * n, 101250, 3
    )
    for q, v in zip(orig[:-1] + nets, xyz, strict=True):
        np.testing.assert_allclose(skin(q), v, rtol=0, atol=1e-10)
    cmd = np.loadtxt(base.with_suffix(".csv"), delimiter=",", skiprows=1)[32:]
    assert np.array_equal(cmd[:, 0], 32 + np.arange(2 * n + 1))
    for single in (False, True):
        p = xyz[28:].astype("<f4").astype(float) if single else xyz[28:]
        contacts(p, faces, cmd)
        for i in range(0, 2 * n, 5):
            check_pair(p[i : i + 6])
        # Transpose *the actual mesh*, including the sidewalls; do not
        # reuse the opposite side and assume that poses remain symmetric.
        for rev in (False, True):
            mesh = p[:, transpose(np.arange(101250))] * [-1, 1, 1] if rev else p
            f = transpose(faces)[:, ::-1] if rev else faces
            fresh = audit(f, mesh, True, True)
            for r, b in zip(fresh, report["bands"], strict=True):
                assert r["x"] == b["x"] and set(
                    map(tuple, map(sorted, r["faces"]))
                ) <= set(map(tuple, map(sorted, b["faces"])))
            i, j = np.rint(MARKS * 224 / 150).astype(int).T
            drift = mesh[:, 225 * j + i].mean(axis=1)
            # Continue the moving prism from the beginning of the draw;
            # resetting the travel here would move it off the selected patch.
            ids = 225 * j + i
            init = xyz[0, transpose(ids)] * [-1, 1, 1] if rev else xyz[0, ids]
            if single:
                init = init.astype("<f4").astype(float)
            window(
                mesh - (drift - init.mean(axis=0))[:, None, :], f, False, 0, depth=10
            )
        verify(data, 28 + 2 * n, 224, gpu=single, start=28)
    from concurrent.futures import ThreadPoolExecutor

    with ThreadPoolExecutor(3) as pool:
        result = np.vstack(
            list(pool.map(solids, [nets[i : i + 5] for i in range(0, 2 * n, 4)]))
        )
    for i, r in enumerate(result):
        assert (
            np.isfinite(r).all()
            and r[0] == i % 4
            and r[1] == r[9] == 0
            and r[3] >= 0.98
            and r[4] <= 1.02
            and r[5] == r[6] == 1
            and r[8] >= 112**2
        ), r
    print(
        "verified",
        len(result),
        "whole sheet strokes",
        result[:, 3].min(),
        result[:, 4].max(),
    )


if __name__ == "__main__":
    check()
