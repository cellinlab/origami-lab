"""First B09-H increment under prescribed grip motions, not a reference pose.

Evaluate a single tangent at the start of the first stroke. The fractional
states are cumulative displacements from that same configuration. Do not
extrapolate the linear response to the remainder of the 64 strokes.
"""

from pathlib import Path

import numpy as np
from alternate_path import decode, stagger
from brace import combined, contacts, size
from deflection import check_pair, skin, solids, solve, stiffness, verify
from scipy import sparse as sp


def trial(order):
    start, target = stagger(decode("alternate"))[:2]
    g = contacts(start)
    h = stiffness(start, sp.eye(size * 3, format="csr"), order, mirrored=False)
    modes = solve(h + g.T @ g, g.T.toarray())
    inv = np.linalg.inv(g @ modes)
    f = inv - np.eye(21)
    d = g @ (target - start).T.ravel()
    d[-1] = -f[-1] @ d / (f[-1, -1] + 2 * combined)
    shift = modes @ (inv @ d)
    np.testing.assert_allclose(h @ shift, g.T @ (f @ d), atol=1.0e-10)
    np.testing.assert_allclose(g @ shift, d, atol=1.0e-10)
    return start, shift.reshape(3, -1).T


def main():
    q, step = trial(3)
    _, fine = trial(4)
    change = np.linalg.norm(step - fine, axis=1).max()
    print("max change in control net, mm", change)
    assert change < 0.001
    with Path(".work/line/B09-alternate.grid").open("rb") as src:
        header = src.read(12 + 202496 * 12)
    assert tuple(np.frombuffer(header, "<u4", 3)) == (101250, 202496, 92)
    for mode in [step, fine]:
        for fraction in [1, 0.125]:
            nets = [q, q + mode * fraction]
            metrics = solids(nets)[0]
            assert np.isfinite(metrics).all()
            accepted = bool(
                metrics[1] == metrics[9] == 0
                and metrics[3] >= 0.98
                and metrics[4] <= 1.02
                and metrics[5] == metrics[6] == 1
                and metrics[8] >= 112**2
            )
            print("fraction", fraction, "whole sheet gate", accepted, metrics)
            assert accepted == (fraction == 0.125)
    xyz = np.stack([skin(q + fine * i / 32) for i in range(5)])
    blob = (
        np.array([101250, 202496, 4], "<u4").tobytes()
        + header[12:]
        + xyz.astype("<f8").tobytes()
    )
    for single in (False, True):
        verify(blob, 4, 224, gpu=single)
        check_pair(xyz.astype("f4") if single else xyz)
    print(
        "peak skin travel over four substeps, micrometres",
        1000 * np.linalg.norm(xyz[-1] - xyz[0], axis=1).max(),
    )


if __name__ == "__main__":
    main()
