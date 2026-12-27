"""Partition the projected motion at every edge and material boundary event.

The separate swept shell tests must pass. Within each open time interval the
set of hit faces, their material regions and depth order are then constant.
"""

import itertools
import json
import sys
from pathlib import Path

import numpy as np
from closure_check import read
from closure_order import M, N, coeff, cross, station_y, xs


def lines(faces, reach):
    a = (faces % M) * 150 / (M - 1)
    b = (faces % N // M) * 150 / (M - 1)
    rim = np.ptp(faces // N, axis=1) > 0
    if not np.all((a < b) & (b > 75)) or (
        rim.any() and (not reach or np.any(a[rim] != 0))
    ):
        raise ValueError("probe could meet another packet or a cut edge")
    return np.stack([a - 75, a + b - 150, a - (150 - b) * (np.sqrt(2) - 1)], axis=-1)


def stack(triangles, regions, skin):
    p = triangles[:, :, :2]
    r = cross(p[:, [1, 2, 0]], p[:, [2, 0, 1]])
    use = (r.min(1) > 0) | (r.max(1) < 0)
    v = r[use]
    weights = v / v.sum(1, keepdims=True)
    z = (triangles[use, :, 2] * weights).sum(1)
    order = np.argsort(-z)
    distances = (regions[use] * weights[:, :, None]).sum(1)
    if (
        np.min(abs(v)) < 1e-11
        or np.min(np.abs(distances)) < 1e-9
        or (np.diff(z[order]) >= -1e-8).any()
    ):
        raise ValueError("ambiguous reference")
    a, b, c = distances.T
    group = np.select([a > 0, b > 0, c < 0], [4, 3, 1], 2)
    return (group * 10 + skin[use])[order].tolist()


def zeros(poly):
    # Bernstein -> power basis. Ignore only sign-definite polynomials.
    continuous = (poly.min(-1) <= 1e-12) & (poly.max(-1) >= -1e-12)
    for k, i, j in zip(*continuous.nonzero(), strict=True):
        c, v, w = poly[k, i, j]
        a, b = c - 2 * v + w, 2 * (v - c)
        if abs(a) < 1e-14:
            if abs(b) < 1e-12:
                raise ValueError("uncertain constant")
            roots = [-c / b]
        else:
            det = b * b - 4 * a * c
            if det < -1e-18:
                continue
            if det < 1e-18:
                raise ValueError("near double root")
            h = -0.5 * (b + np.copysign(np.sqrt(det), b))
            roots = [h / a, c / h]
        for t in roots:
            if not -1e-11 <= t <= 1 + 1e-11:
                continue
            if min(t, 1 - t) < 1e-11 or abs((a * t + b) * t + c) > 1e-10:
                raise ValueError("unstable root")
            yield int(k), int(i), int(j), float(t)


def probe(faces, xyz, x, reach=False, squeeze=False):
    p = xyz - [-x, station_y, 0]
    lo, hi = p[:, :, :2].min(0)[faces].min(1), p[:, :, :2].max(0)[faces].max(1)
    ids = faces[((lo <= 1e-6) & (hi >= -1e-6)).all(1)]
    regions = lines(ids, reach)
    skin = np.where(np.ptp(ids // N, axis=1), 2, ids[:, 0] // N)
    tri = p[:, ids]
    # The three signed subareas are unnormalised barycentric weights.
    r = coeff(tri[:, :, [1, 2, 0], :2], tri[:, :, [2, 0, 1], :2])
    distances = np.einsum("tijk,ijl->tilk", r, regions)
    roots = [{} for _ in range(len(p) - 1)]
    for k, i, j, t in zeros(np.concatenate([r, distances], axis=2)):
        w = r[k, i] @ np.array([(1 - t) ** 2, 2 * t * (1 - t), t * t])
        if w.min() < -1e-10 and w.max() > 1e-10:
            continue
        if abs(w.sum()) < 1e-9:
            raise ValueError("projection singular at ray")
        # A material boundary lying exactly on a mesh edge is already
        # represented by the edge polynomial. Count that event once.
        if j >= 3:
            zero = np.flatnonzero(abs(regions[i, :, j - 3]) < 1e-12)
            if len(zero) == 2:
                if abs(w[3 - zero.sum()]) > 1e-9:
                    raise ValueError("unexpected seam")
                continue
        if j < 3:
            if min(abs(w[(j + 1) % 3]), abs(w[(j + 2) % 3])) < 1e-10:
                raise ValueError("vertex crossing")
            edge = tuple(sorted([int(ids[i, (j + 1) % 3]), int(ids[i, (j + 2) % 3])]))
            token = ("edge", *edge)
        else:
            token = ("seam", i, j)
        old = roots[k].get(token, t)
        if abs(t - old) > 1e-9:
            raise ValueError("different edge roots")
        roots[k][token] = t
    events = []
    seq = stack(tri[0], regions, skin)
    initial = seq
    inner = [21, 20, 30, 31, 41, 40]
    incoming = [10, 11, *inner] if squeeze else inner if reach else [41, 40]
    if initial != (incoming if x == xs[0] else [10, 11, *inner]):
        raise ValueError("wrong incoming stack")
    for k, span in enumerate(roots):
        cut = [0, *sorted(span.values()), 1]
        # Every edge or seam event is isolated in time. Distinct edges
        # meeting the ray at once would also preclude our orientation test.
        for a, b in itertools.pairwise(cut):
            if b - a < 1e-9:
                raise ValueError(("coincident crossings", x, k, span))
            t = (a + b) / 2
            order = stack((1 - t) * tri[k] + t * tri[k + 1], regions, skin)
            if order != seq:
                if a == 0:
                    raise ValueError("unresolved knot")
                events.append([k + a, order])
                seq = order
    if seq != stack(tri[-1], regions, skin):
        raise ValueError("unresolved end")
    expected = (
        [
            [21, 21, 41, 40],
            [21, 20, 20, 21, 41, 40],
            [21, 20, 20, 31, 41, 40],
            inner,
        ]
        if x == xs[0]
        else []
    )
    if reach and x == xs[0]:
        expected = [[12, 11, *inner], [10, 11, *inner]]
    if squeeze:
        expected = []
    if [event[1] for event in events] != expected:
        raise ValueError(("unexpected layer transition", x, events))
    print(x, len(ids), sum(map(len, roots)), initial, events, flush=True)
    return {"x": x, "faces": ids.tolist(), "events": events}


def audit(faces, xyz, reach=False, squeeze=False):
    return [probe(faces, xyz, x, reach, squeeze) for x in xs]


def full_section(
    faces, xyz, reach, squeeze=False, settle=False, nest=False, recover=False
):
    if reach:
        _, f, segment = read(
            "nest"
            if recover
            else "settle"
            if nest
            else "squeeze"
            if settle
            else "reach"
            if squeeze
            else "turn"
        )
        if not np.array_equal(f, faces) or not np.array_equal(segment[-1], xyz[0]):
            raise ValueError("turn mesh or seam differs")
        # Earlier frames keep their existing face list.
        xy = xyz[:, :, :2]
    else:
        return prior_section(faces, xyz)
    return section_faces(faces, xy)


def prior_section(faces, xyz):
    _, f, first = read()
    _, g, second = read("infeed")
    if not (
        np.array_equal(f, faces)
        and np.array_equal(g, faces)
        and np.array_equal(first[-1], second[0])
        and np.array_equal(second[-1], xyz[0])
    ):
        raise ValueError("different mesh or seam")
    xy = np.concatenate([x[:, :, :2] for x in (first, second, xyz)])
    return section_faces(faces, xy)


def section_faces(faces, xy):
    lo, hi = xy.min(0)[faces].min(1), xy.max(0)[faces].max(1)
    hit = (
        (lo[:, 0] <= 1e-6)
        & (hi[:, 0] >= -24 - 1e-6)
        & (lo[:, 1] <= station_y + 1e-6)
        & (hi[:, 1] >= station_y - 1e-6)
    )
    return faces[hit].tolist()


if __name__ == "__main__":
    recover = "--recover" in sys.argv
    nest = recover or "--nest" in sys.argv
    settle = nest or "--settle" in sys.argv
    squeeze = settle or "--squeeze" in sys.argv
    reach = squeeze or "--reach" in sys.argv
    name = (
        "recover"
        if recover
        else "nest"
        if nest
        else "settle"
        if settle
        else "squeeze"
        if squeeze
        else "reach"
        if reach
        else "turn"
    )
    _, faces, xyz = read(name)
    bands = audit(faces, xyz, reach, squeeze)
    low = audit(faces, xyz.astype("<f4").astype("<f8"), reach, squeeze)
    for a, b in zip(bands, low, strict=True):
        if a["faces"] != b["faces"]:
            raise ValueError("changed faces")
        for (x, left), (y, right) in zip(a["events"], b["events"], strict=True):
            if abs(x - y) > 0.0001 or left != right:
                raise ValueError("unstable event")
    result = {
        "y": station_y,
        "bands": bands,
        "section": full_section(faces, xyz, reach, squeeze, settle, nest, recover),
    }
    print("strip", len(result["section"]))
    file = Path(f"src/physics/{name}Rays.json")
    if "--record" in sys.argv:
        file.write_text(json.dumps(result, separators=(",", ":")) + "\n")
    elif json.loads(file.read_text()) != result:
        raise ValueError("different section")
