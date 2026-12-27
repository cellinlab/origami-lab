"""Fit paired surface offsets to the decoded joint path, without editing the midsurface."""

import gzip
import struct
import subprocess
from pathlib import Path

import numpy as np

work = Path(".work/directors/candidate")
half = 0.0355
units = 2**27


def read(path):
    with path.open("rb") as file:
        n, m = np.fromfile(file, "<i4", 2)
        faces = np.fromfile(file, "<i4", m * 3).reshape(-1, 3)
        data = np.fromfile(file, "<f8").reshape(4, n, 3)
    return faces, data


def norm(a):
    return np.linalg.norm(a, axis=-1)


def dot(a, b):
    return (a * b).sum(-1)


def normals(f, x):
    """Quadratic Bernstein coefficients of the unnormalized normal on each interval."""
    a = x[:, f[:, 1]] - x[:, f[:, 0]]
    c = x[:, f[:, 2]] - x[:, f[:, 0]]
    return np.cross(a, c), (np.cross(a[:-1], c[1:]) + np.cross(a[1:], c[:-1])) * 0.5


def gauge(f, x, d, v):
    """Bound losses of projected thickness at all four cubic coefficients."""
    n, m = normals(f, x)
    pn = norm(n)
    margin = 1.0002
    # Limit each negative contribution, ignoring all positive changes.
    scale = np.ones(x.shape[:2])
    change = v - d

    def restrict(a, b, da, db, i):
        z = (dot(a, d[:-1, i]) + dot(b, d[1:, i])) - (norm(a) + norm(b)) * margin
        cap = np.maximum(z, 0)
        r = np.minimum(dot(a, da), 0) + np.minimum(dot(b, db), 0)
        where = np.where(cap + r < 0)
        if where[0].size:
            jj, tt = where
            ids = i[tt]
            out = -cap[where] / r[where]
            np.minimum.at(scale, (jj, ids), out)
            np.minimum.at(scale, (jj + 1, ids), out)

    for i in f.T:
        dz = change[:, i]
        cap = dot(n, d[:, i]) - pn * margin
        r = dot(n, dz)
        where = np.where((r < 0) & (cap + r < 0))
        np.minimum.at(
            scale, (where[0], i[where[1]]), -np.maximum(cap[where], 0) / r[where]
        )
        restrict(2 * m, n[:-1], dz[:-1], dz[1:], i)
        restrict(n[1:], 2 * m, dz[:-1], dz[1:], i)
    return scale


def required_scale(f, x, d):
    """Smallest common retention per endpoint satisfying all incident normals."""
    n, m = normals(f, x)
    pn, pm = norm(n), norm(m)
    scale = np.zeros(x.shape[:2])
    for i in f.T:
        q = d[:, i]
        limit = pn / dot(n, q)
        bound = np.maximum(
            (pn[:-1] + 2 * pm) / (dot(n[:-1], q[1:]) + 2 * dot(m, q[:-1])),
            (pn[1:] + 2 * pm) / (dot(n[1:], q[:-1]) + 2 * dot(m, q[1:])),
        )
        np.maximum(limit[:-1], bound, out=limit[:-1])
        np.maximum(limit[1:], bound, out=limit[1:])
        np.maximum.at(scale, (slice(None), i), limit)
    return np.minimum(1, scale * 1.00019)


def fit(step, count):
    paths = [Path(f".work/join/{step}/decoded/{k}.bin") for k in range(count)]
    raw = subprocess.check_output([work / "smooth", *paths])
    f, data = read(paths[0])
    x, offset = np.stack([read(p)[1][2:] for p in paths], axis=1)
    d = offset / half
    z = np.frombuffer(raw, "<f8").reshape(d.shape)
    fixed = np.zeros(data.shape[1], bool)
    if step == 17:
        # Preserve the one-ring of the eight edge/face proximity witnesses
        # in the early part of the reverse fold. All remain in the CCD mesh.
        fixed[[57, 2090, 2197, 2194, 2191, 2039, 927, 926]] = True
        fixed[f[fixed[f].any(1)].flatten()] = True

    def limit(seeds, candidate, stage, files):
        delta = (candidate - seeds) * half
        delta[:, fixed] = 0
        src = work / "delta.dat"
        delta.tofile(src)
        scale = work / "alpha.dat"
        subprocess.run([work / "limit", scale, src, str(stage), *files], check=True)
        return seeds + delta / half * np.fromfile(scale, "<f8")[None, :, None]

    change = (z - d) * gauge(f, x, d, z)[:, :, None] * half
    a = limit(d, d + change / half, 1, paths)
    temp = []
    for p, v in zip(paths, a, strict=True):
        buf = bytearray(p.read_bytes())
        buf[-v.nbytes :] = (v * half).tobytes()
        temp.append(work / p.name)
        temp[-1].write_bytes(buf)
    scale = np.maximum(0.98, required_scale(f, x, a))
    b = limit(a, a * scale[:, :, None], 2, temp)
    w = np.rint((b - d) * half * units)
    if not np.isfinite(w).all() or np.abs(w).max() > units * 0.15:
        raise ValueError("Director displacement out of bounds")
    stream = w.astype("<i4")
    stream[1:] = stream[1:] - stream[:-1]
    header = struct.pack("<4sIII", b"ODR1", step, d.shape[1], count)
    compressed = gzip.compress(header + stream.tobytes(), compresslevel=6, mtime=0)
    out = work / f"directors-{step}.bin"
    out.write_bytes(compressed)
    print(out, len(compressed), flush=True)


if __name__ == "__main__":
    work.mkdir(parents=True, exist_ok=True)
    for tool in ("smooth", "limit"):
        subprocess.run(
            [
                "c++",
                "-Iphysics",
                "-std=c++20",
                "-O3",
                Path(__file__).with_name(tool + ".cpp"),
                "-o",
                work / tool,
            ],
            check=True,
        )
    for step, count in [(9, 121), (17, 127)]:
        fit(step, count)
