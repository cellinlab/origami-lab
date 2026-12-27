"""Verify a fixed material chart through the complete bend, including between knots.
The pre-existing returns still fail the separate through-thickness test.
"""

import argparse
import hashlib
import json
from math import comb, pi
from pathlib import Path

import numpy as np
from chart import (
    HALF,
    PARTS,
    PITCH,
    RAMP,
    WIDTH,
    atlas,
    clamps,
    curvature,
    operators,
    surf,
)
from overlap import coverage

s = np.linspace(0, 1, 5)
inverse = np.linalg.inv(
    np.stack([comb(4, i) * s**i * (1 - s) ** (4 - i) for i in range(5)], 1)
)


def bernstein(z, g, k, H, limit):
    """Smallest eigenvalue of both matrix inequalities' Bernstein coefficients.

    Time degree two; the constant coefficient is a positive multiple
    of I. Angle parameter is the cosine within a cylindrical return,
    normalized to [0, 1]. z and both components of grad b are affine in it.
    """
    z = z[:, 0, None] * (1 - s) + z[:, 1, None] * s
    g = g[:, 0, :, None] * (1 - s) + g[:, 1, :, None] * s
    a = z * k[:, None]
    out = np.ones(len(z)) * 100
    for j, t in enumerate([-a, a * (a - 2)]):
        v = (g[:, 0] * g[:, 0] * t) @ inverse.T
        w = (g[:, 1] * g[:, 1] * t) @ inverse.T
        y = (g[:, 0] * g[:, 1] * t) @ inverse.T
        for delta in [limit, -limit]:
            factor = (1 + delta) ** 2
            f0 = 1 + v - factor * H[j, :, 0, 0, None]
            f1 = 1 + w - factor * H[j, :, 1, 1, None]
            f2 = y - factor * H[j, :, 0, 1, None]
            val = -np.sign(delta) * (f0 + f1) * 0.5 - np.hypot((f0 - f1) * 0.5, f2)
            out = np.minimum(out, np.min(val, 1))
    return out


def check_region(points, H, on_return, limit, half=HALF):
    count = len(points)
    margin = 1.0
    for depth in range(10):
        z, b, g, _ = surf(points.reshape(-1, 2))
        z = z.reshape(-1, 3)
        b = b.reshape(-1, 3)
        g = g.reshape(-1, 3, 2)
        # Arc height is monotone between generators on each half.
        c = np.stack([np.argmin(z, 1), np.argmax(z, 1)], 1)
        i = np.arange(len(z))[:, None]
        z = z[i, c]
        g = g[i, c]
        # b has a linear axial term and a single sine transverse term.
        # Largest full return radius 1.5p. The central 3.5p return
        # has half the angular increment. Linear interpolation error
        # <= rho * delta_phi^2 / 8, decreasing by 4 per subdivision.
        err = (
            (PITCH * 1.5 * (pi / PARTS) ** 2 / 8) * (0.25**depth) if on_return else 0.0
        )
        L = b.min(1) - err - 1e-10
        R = b.max(1) + err + 1e-10
        kmin = curvature(np.maximum(abs(L), abs(R)))
        kmax = curvature(np.maximum(0, np.maximum(L, -R)))
        # At fixed g, (1-k*z*t)^2 is monotone in k*z on this domain.
        offsets = [0] if on_return else [-half, half]
        gap = np.minimum.reduce(
            [bernstein(z + a, g, k, H, limit) for a in offsets for k in [kmin, kmax]]
        )
        if not np.isfinite(gap).all():
            raise ValueError("invalid bound")
        fail = gap < 1e-9
        margin = min(margin, gap[~fail].min(initial=1))
        if not fail.any():
            return {"triangles": count, "depth": depth, "margin": float(margin)}
        if fail.sum() > 5000:
            break
        P = points[fail]
        M = (P + np.roll(P, 1, axis=1)) / 2
        points = np.concatenate(
            [np.stack([P[:, k], M[:, k], M[:, (k + 1) % 3]], 1) for k in range(3)] + [M]
        )
        H = np.tile(H[:, fail], (1, 4, 1, 1))
    raise ValueError(f"not certified: {fail.sum()} unresolved cells")


def swept_area(x, tri, d, fold):
    """Enclose every material point entering an old return in a rectangle.
    A bilinear image lies within the convex hull of its corner values.
    """
    total = 0
    center = x[tri].mean(axis=1)
    for j in range(-3, 4):
        ids = fold == abs(j) + 1
        if j:
            ids &= center[:, 1] * np.sign(j) > 0
        t = j * pi / 16
        v = np.array([[np.cos(t), -np.sin(t)], [np.sin(t), np.cos(t)]])
        end = tri[ids].ravel()
        pts = np.vstack([x[end], x[end] - d[end]]) @ v
        total += np.prod(np.ptp(pts, axis=0) + 1e-8)
    return float(total)


def check(blob, limit=0.02, half=HALF):
    x, tri, ix = atlas()
    d = np.frombuffer(blob, dtype="<i4").reshape(x.shape) / 2**24
    side = ix[:, [0, -1]].ravel()
    if np.any(d[clamps(ix)]) or np.any(d[side, 0] != np.sign(x[side, 1]) * d[side, 1]):
        raise ValueError("anchors or material boundaries moved")
    area, U, V = operators(x, tri)
    D = np.stack([U @ d, V @ d], 2)
    lip = np.linalg.norm(D, axis=(1, 2)).max()
    if not lip < 1:
        raise ValueError("inverse displacement could fold the material chart")
    F = np.eye(2) - D
    H = np.stack([(F + F.transpose(0, 2, 1)) * 0.5, F.transpose(0, 2, 1) @ F])
    points = x[tri]
    z, b, _, fold = surf(points.mean(1))
    flat = fold == 0
    old = ~flat
    # Known grid topology. No triangle can straddle an old tangency.
    col = (tri % ix.shape[1]).min(1)
    expected = (
        (
            np.abs(np.where(col < 8 * PARTS, col - 8 * PARTS + 1, col - 8 * PARTS))
            // PARTS
        )
        % 2
    ) == 1
    if not np.array_equal(flat, expected):
        raise ValueError("mismatched crease cells")
    locked = abs(z[flat] * curvature(b[flat])).max()
    if locked <= limit:
        raise ValueError("missing locked control")
    footprint, clearance = coverage(x, tri, d)
    return {
        "registeredArea": footprint,
        "finalSectorMargin": clearance,
        "hash": hashlib.sha256(blob).hexdigest(),
        "pitch": PITCH,
        "width": WIDTH,
        "ramp": RAMP,
        "maxShift": float(np.linalg.norm(d, axis=1).max()),
        "gradient": float(lip),
        "materialArea": float(area.sum()),
        "oldArea": float(area[old].sum()),
        "sweptBound": swept_area(x, tri, d, fold),
        "flat": check_region(points[flat], H[:, flat], False, limit, half),
        "midReturn": check_region(points[old], H[:, old], True, limit, half),
        "limit": limit,
        "lockedMid": float(locked),
        "returnSurface": 2 * half / PITCH,
    }


def check_browser():
    x, tri, _ = atlas()
    center = x[tri].mean(1)
    # JS writes two faces per grid cell; Python lists the first half of each cell first.
    all_points = np.vstack(
        (x, center.reshape(2, -1, 2).transpose(1, 0, 2).reshape(-1, 2))
    )
    rows = np.fromfile(".work/feed/chart.bin", dtype="<f8").reshape(len(all_points), 7)
    z, b, g, _ = surf(all_points)
    expected = np.column_stack((all_points, b, z, curvature(b)))
    err = np.max(abs(expected - rows[:, :5]), axis=0)
    slope = np.max(abs(rows[len(x) :, 5:] - g[len(x) :]))
    print("chart errors", err, "grad b", slope)
    if not (np.max(err) < 1e-10 and slope < 1e-7):
        raise ValueError("browser geometry differs from strain chart")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--candidate", action="store_true")
    parser.add_argument("--accept", action="store_true")
    parser.add_argument("--browser", action="store_true")
    args = parser.parse_args()
    if args.browser:
        check_browser()
    data = Path(
        ".work/feed/feed.bin" if args.candidate else "public/physics/feed.bin"
    ).read_bytes()
    info = check(data)
    out = Path("src/physics/feed.json")
    print(json.dumps(info, indent=2))
    if args.candidate:
        Path(".work/feed/feed.json").write_text(json.dumps(info, indent=2) + "\n")
    else:
        expected = json.loads(out.read_text())
        for key in info:
            if isinstance(info[key], dict):
                if (
                    info[key]["depth"] != expected[key]["depth"]
                    or info[key]["triangles"] != expected[key]["triangles"]
                    or abs(info[key]["margin"] - expected[key]["margin"]) > 1e-8
                ):
                    raise ValueError("region audit mismatch")
            elif isinstance(info[key], str):
                if info[key] != expected[key]:
                    raise ValueError("different field")
            elif abs(info[key] - expected[key]) > 1e-8:
                raise ValueError("metric mismatch")
    if args.accept and info["returnSurface"] > info["limit"]:
        raise SystemExit(
            "FAIL: excessive stretch through the pre-existing return thickness."
        )
