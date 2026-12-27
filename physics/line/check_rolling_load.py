"""Independent checks on the roller-loaded closed mesh exported by Node."""

import gzip
import hashlib
import json
from pathlib import Path

import numpy as np
from deflection import skin, verify
from edge_pair import check_pair
from infeed import expand
from nip import feed, read, start, travel_radius, x
from rolling_load import command, path, scale
from trimesh.triangles import closest_point
from turn_order import audit
from window import window


def closest(v, faces, axis):
    mask = np.linalg.norm(v - axis, axis=1) < 4
    tri = v[faces[mask[faces].any(1)]]
    pts = closest_point(tri, np.tile(axis, (len(tri), 1)))
    return np.min(np.linalg.norm(pts - axis, axis=1))


def check():
    g, faces = read()
    report = json.loads(Path("src/line/rollingLoad.json").read_text())
    z = json.loads(Path("src/line/nip.json").read_text())
    data = Path("public/physics/rollingLoad.bin").read_bytes()
    assert hashlib.sha256(data).hexdigest() == report["hash"]
    increments = np.frombuffer(gzip.decompress(data), "<i4").reshape(-1, 6670, 3)
    base = path()
    xyz = g[start:]
    for j, (q, d, v) in enumerate(zip(base, increments, xyz, strict=True)):
        np.testing.assert_allclose(skin(q + expand(d / scale)), v, atol=1e-10, rtol=0)
        np.testing.assert_allclose(
            command(j) * 1000, report["rows"][j][:2], atol=1e-9, rtol=0
        )
    blob = (
        np.array([len(xyz[0]), len(faces), len(xyz) - 1], "<u4").tobytes()
        + faces.tobytes()
        + xyz.tobytes()
    )
    for gpu in (False, True):
        verify(blob, len(xyz) - 1, 224, gpu=gpu)
        p = xyz.astype("<f4").astype("<f8") if gpu else xyz
        check_pair(p)
        # Preserve the previous material window in each block.
        prev = 0
        for name, depth in [
            ("reach", 8.5),
            ("squeeze", 8.5),
            ("settle", 9),
            ("nest", 9),
            ("recover", 10),
        ]:
            end = (
                json.loads(Path(f"src/physics/{name}.json").read_text())["count"]
                - report["first"]
            )
            group = p[prev : end + 1]
            window(group, faces, gpu, 0, depth=depth)
            fresh = audit(faces, group, True, True)
            old = json.loads(Path(f"src/physics/{name}Rays.json").read_text())["bands"]
            for actual, original in zip(fresh, old, strict=True):
                if not set(map(tuple, actual["faces"])) <= set(
                    map(tuple, original["faces"])
                ):
                    raise ValueError(("missing gauge faces", name, actual["x"]))
            prev = end
        assert prev == len(p) - 1
        err = 0
        for j, (v, row) in enumerate(zip(p, z, strict=True)):
            for side in (1, -1):
                for i in (0, 1):
                    axis = [x * side, feed(j + start), row[i] - 120]
                    measured = report["pad"] * (travel_radius - closest(v, faces, axis))
                    err = max(err, abs(measured - command(j)[i]) * 1000)
        print("max load discrepancy mN", err)
        assert err < 0.001


if __name__ == "__main__":
    check()
