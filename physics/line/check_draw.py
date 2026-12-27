"""Replay B09-D from the Node motion export, in mm."""

import gzip
import hashlib
import json
from pathlib import Path

import numpy as np
from deflection import skin, solids, verify
from edge_pair import check_pair
from infeed import expand
from trimesh.triangles import closest_point
from turn_order import audit
from window import MARKS, window


def contacts(p, faces, cmd):
    # The marked points and ball centres interpolate affinely. Their
    # difference stays inside both the 65 degree cone and the outer ball.
    angles = []
    depth = []
    for v, (_, _, x, y, z, *_) in zip(p, cmd, strict=True):
        for sign, j in [(1, 1012), (-1, 112 * 225 + 4)]:
            tip = np.array([sign * x, y, z - 120])
            vec = tip - v[j]
            angles.append(np.degrees(np.arccos(vec[2] / np.linalg.norm(vec))))
            assert np.linalg.norm(vec) < 1.5
            ids = faces[(np.linalg.norm(v - tip, axis=1) < 4)[faces].any(1)]
            nearest = closest_point(v[ids], np.broadcast_to(tip, (len(ids), 3)))
            dist = np.linalg.norm(nearest - tip, axis=1)
            depth.append(1.5 - dist.min())
            hit = ids[dist <= 1.5]
            assert len(hit) > 0 and (hit < 225**2).all()
            assert np.max(np.abs(hit // 225 - j // 225)) <= 4
            assert np.max(np.abs(hit % 225 - j % 225)) <= 4
    print("angle, nominal indentation range", max(angles), min(depth), max(depth))
    assert max(angles) < 65 and max(depth) < 0.15


def check():
    data = Path(".work/line/B09-draw.grid").read_bytes()
    assert tuple(np.frombuffer(data, "<u4", count=3)) == (101250, 202496, 28)
    xyz = np.frombuffer(data, "<f8", offset=12 + 202496 * 12).reshape(29, 101250, 3)
    faces = (
        np.frombuffer(data, "<u4", count=202496 * 3, offset=12)
        .reshape(-1, 3)
        .astype(np.int64)
    )
    report = json.loads(Path("src/line/draw.json").read_text())
    blob = Path("public/physics/draw.bin").read_bytes()
    assert hashlib.sha256(blob).hexdigest() == report["hash"]
    delta = np.frombuffer(gzip.decompress(blob), "<i4", offset=16).reshape(29, 6670, 3)
    nets = [expand(row / 2**22) for row in delta.cumsum(0)]
    for q, v in zip(nets, xyz, strict=True):
        np.testing.assert_allclose(skin(q), v, atol=1e-10, rtol=0)
    cmd = np.loadtxt(".work/line/B09-draw.csv", delimiter=",", skiprows=1)[4:]
    rows = solids(nets)
    for j, r in enumerate(rows):
        assert (
            np.isfinite(r).all()
            and r[0] == j
            and r[1] == 0
            and r[3] >= 0.98
            and r[4] <= 1.02
            and r[5] == r[6] == 1
            and r[8] >= 112**2
            and r[9] == 0
        ), r
    print("stretch bounds", rows[:, 3].min(), rows[:, 4].max())
    for single in (False, True):
        p = xyz.astype("<f4").astype("<f8") if single else xyz
        contacts(p, faces, cmd)
        verify(data, 28, 224, gpu=single)
        fresh = audit(faces, p, True, True)
        for a, b in zip(fresh, report["bands"], strict=True):
            assert a["x"] == b["x"] and set(map(tuple, a["faces"])) <= set(
                map(tuple, b["faces"])
            )
        for i in range(0, 28, 5):
            check_pair(p[i : i + 6])
        # Translation only. The four gauges above stay fixed on the machine.
        i, j = np.rint(MARKS * 224 / 150).astype(int).T
        delta = p[:, j * 225 + i].mean(1)
        window(p - (delta - delta[0])[:, None, :], faces, False, 0, depth=10)


if __name__ == "__main__":
    check()
