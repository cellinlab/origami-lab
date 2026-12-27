"""Check the wide fixed-topology crop and its colliding control."""

import argparse
import hashlib
from pathlib import Path

import ipctk as ipc
import numpy as np
from verify72 import collision_mesh, load, orientation

digests = {
    "balanceEnd": "d2b9269601bfb32342f7415a779e5f62155a2ca2396bd06af303cb79397a3d64",
    "spaceBad": "3d7b5f8f765be83dd3365604268fc1489e4d46230eba3219153d7fa3d3a958e5",
    "spaceStart": "f11e99a9fd3233e64d1ce6756c9ba4a694db3eb5e707bbd7835ee3ecd02e4812",
    "spaceEnd": "9a13cdeefeb51e1a6a32e6a59a316904d97fa45452048746afec059e3f50dc66",
}


def check(name):
    with Path(f".work/sequence/{name}.grid").open("rb") as f:
        if hashlib.file_digest(f, "sha256").hexdigest() != digests[name]:
            raise ValueError(("unexpected trajectory", name))
    return load(name)


def certify(mesh, a, b, level=0):
    # A conservative advancement may run out of iterations near contact.
    # Bisect the same linear segment, without evaluating a new analytic pose.
    if ipc.is_step_collision_free(mesh, a, b, 1e-6, narrow_phase_ccd=ipc.AdditiveCCD()):
        return True
    if level >= 3:
        return False
    c = (a + b) * 0.5
    print("subdivide", level, flush=True)
    return certify(mesh, a, c, level + 1) and certify(mesh, c, b, level + 1)


def sweep(name, faces, points):
    mesh = collision_mesh(faces, points[0])
    a = np.asfortranarray(points[0], dtype=float)
    if ipc.has_intersections(mesh, a):
        raise ValueError(("initial intersection", name))
    for i, x in enumerate(points[1:]):
        b = np.asfortranarray(x, dtype=float)
        hit = ipc.has_intersections(mesh, b)
        clear = certify(mesh, a, b)
        bad = name == "spaceBad"
        if hit != bad or clear == bad:
            raise ValueError((name, i, hit, clear))
        print(name, i, "control hit" if bad else "clear", flush=True)
        a = b
    if name != "spaceBad":
        orientation(name, faces, points, search=True)


def verify(part, total, balance=False):
    if not 0 <= part < total <= 60:
        raise ValueError("invalid shard")
    f, P = check("spaceStart")
    end = "balanceEnd" if balance else "spaceEnd"
    g, Q = check(end)
    if balance:
        old_f, old = check("spaceEnd")
        if not (np.array_equal(g, old_f) and np.array_equal(old[:31], Q[:31])):
            raise ValueError("modified prefix")
    if not np.array_equal(f, g) or P[144].tobytes() != Q[0].tobytes():
        raise ValueError("different vertices or faces at join")
    if part == 0:
        h, R = check("spaceBad")
        if not np.array_equal(f, h):
            raise ValueError("control connectivity")
        sweep("spaceBad", h, R)
    for name, X in [("spaceStart", P), (end, Q)]:
        k = len(X) - 1
        lo, hi = k * part // total, k * (part + 1) // total
        sweep(name + str(lo), f, X[lo : hi + 1])


if __name__ == "__main__":
    args = argparse.ArgumentParser()
    args.add_argument("--parts", type=int, default=1)
    args.add_argument("--part", type=int, default=0)
    args.add_argument("--balance", action="store_true")
    opts = args.parse_args()
    verify(opts.part, opts.parts, opts.balance)
