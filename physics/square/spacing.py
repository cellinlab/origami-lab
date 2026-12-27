"""Search for a near contact in the closing flaps, in millimetres.

A witness can bound the minimum from above only. check.cpp independently
bounds it from below for all regions, including those not searched here.
Run after physics:square expands the exact serialized bytes.
"""

import argparse
import struct
from pathlib import Path

import numpy as np
from fit import chart
from scipy.optimize import minimize
from scipy.spatial import cKDTree

n = 112
m = n + 3
x0, y0, _, _, sample, _, _ = chart(n)
q = 3
x, y, (S, *_) = sample(q)
a = np.flatnonzero(x > y + 2)
b = np.flatnonzero(x + 2 < y)


def basis(u):
    v = 1 - u
    return np.array(
        [
            (v**3) / 6,
            (3 * u**3 - 6 * u * u + 4) / 6,
            (3 * v**3 - 6 * v * v + 4) / 6,
            (u**3) / 6,
        ]
    ), np.array([-v * v, 3 * u * u - 4 * u, 4 * v - 3 * v * v, u * u]) / 2


def find(controls, k, tries=15):
    data = controls[k - 1 : k + 3].reshape(4, m, m, 3)
    h = 150 / n
    best = np.inf

    def fn(c):
        w, t = basis(c[4])

        def evalpoint(u, v):
            i, j = int(u), int(v)
            i = min(n - 1, i)
            j = min(n - 1, j)
            p, r = basis(u - i)
            q, s = basis(v - j)
            block = data[:, i : i + 4, j : j + 4, :]
            a = np.einsum("i,ijkl->jkl", w, block)
            b = np.einsum("i,ijkl->jkl", t, block)
            return [
                np.einsum("i,j,ijk->k", aa, bb, z)
                for aa, bb, z in [(p, q, a), (r, q, a), (p, s, a), (p, q, b)]
            ]

        o, e, f, g = evalpoint(*c[:2])
        l, s, z, r = evalpoint(*c[2:4])
        d = o - l
        return 0.5 * (d @ d), np.array([e @ d, f @ d, -s @ d, -z @ d, (g - r) @ d])

    cand = []
    for j in [0.0, 0.5, 1.0]:
        p = S @ np.einsum("i,ijkl->jkl", basis(j)[0], data).reshape(-1, 3)
        d, l = cKDTree(p[b]).query(p[a])
        keys = set()
        for ii in np.argsort(d):
            i, jj = a[ii], b[l[ii]]
            if d[ii] > min(2, d.min() + 0.18):
                break
            key = (int(x[i] // 4), int(y[i] // 4))
            if key not in keys:
                keys.add(key)

                def init(k):
                    return [
                        n / 2 + (y[k] + x[k]) / (h * 2**0.5),
                        n / 2 + (y[k] - x[k]) / (h * 2**0.5),
                    ]

                cand.append((d[ii], [*init(i), *init(jj), j]))
            if len(keys) >= tries:
                break
    result = None
    for _, c in sorted(cand)[:tries]:
        r = minimize(
            fn,
            c,
            jac=True,
            method="L-BFGS-B",
            bounds=[(0, n)] * 4 + [(0, 1)],
            options={"gtol": 1e-11, "ftol": 1e-15, "maxiter": 160},
        )
        uv = r.x[:4] * h
        if np.linalg.norm(uv[:2] - uv[2:]) < 5:
            continue
        if r.fun < best:
            best = r.fun
            result = [float(np.sqrt(2 * best)), float(k + r.x[4]), *map(float, uv)]
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--press", action="store_true")
    parser.add_argument("--guide", action="store_true")
    args = parser.parse_args()
    press = args.press or args.guide
    buf = (
        Path(".work")
        / ("guide" if args.guide else "press" if press else "square")
        / "expanded.bin"
    ).read_bytes()
    tag, cells, count, inc = struct.unpack_from("<4sIId", buf)
    if cells != n or not (
        (tag == b"SQP1" and count >= 2 and inc == 1.5625)
        if press
        else (tag == b"SQB1" and count >= 107 and inc == 0.0125)
    ):
        raise ValueError("unexpected expanded control header")
    xy = np.c_[x0, y0, np.zeros_like(x0)]
    data = xy + np.frombuffer(buf, "<i4", offset=20).reshape(count, m * m, 3) / 2**22
    first = 2 * data[0] - data[1] if press else xy
    controls = np.concatenate(([first], data, [2 * data[-1] - data[-2]]))
    results = [
        find(controls, k, 6 if press else 24) for k in range(1 if press else 106, count)
    ]
    best = min(r for r in results if r)
    if press:
        best[1] -= 1
    print("mid-surface distance, knot coordinate, u1 v1 u2 v2")
    print(best)
