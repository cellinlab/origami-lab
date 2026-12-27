"""Relax the folded corners, then increment the beak turning angle."""

import argparse

import numpy as np
from optimize import Crop, J, S, a, b, candidate, guide, length, n, solver
from scipy.interpolate import BSpline

c = 150 / np.sqrt(2) / 2 * 0.39


def at(p):
    basis = BSpline.design_matrix(
        [p / np.sqrt(2) / length * n], np.arange(n + 7) - 3, 3
    ).toarray()[0]
    return np.outer(basis, basis).ravel()


coords = np.stack([at(p) for p in [0, c, 2 * c]])


def moment(Q):
    p, m, r = coords @ Q
    u = (p - m)[:2]
    v = (m - r)[:2]

    def grad(u):
        return np.array([-u[1], u[0], 0]) / np.dot(u, u)

    a, b = grad(u), grad(v)
    return np.arctan2(v[0] * u[1] - u[0] * v[1], u @ v) * 180 / np.pi, np.stack(
        [a, -a - b, b]
    )


def relax(wing, q):
    advance = solver(n, corner=Crop(3))[1]
    fine = solver(n, corner=Crop(4))[1]
    t = 9 if wing else 17
    y = guide(wing)(t)
    g, drag, reg, end = (0.05, 0.066, 0.009, 32) if wing else (0.018, 0.07, 0.01, 25)
    w = g * (
        1 + np.exp(-(a * a + b * b) / (100 if wing else 65)) * (0 if wing else 3.8)
    )
    for j in range(end):
        for r in range(5):
            x = w * 0.73**r
            d = drag * 1.18**r
            b0 = (d**2 * (S @ q) + x[:, None] ** 2 * y) / (d**2 + x[:, None] ** 2)
            p = (advance if not r else fine)(q, b0, np.hypot(x, d), reg, 0.014, 28, 8)
            steps = candidate(q, p)
            if steps:
                break
        else:
            raise ValueError(f"relaxation stalled at {j}")
        q = steps[-1]
        yield from steps

    if wing:
        return
    # The tip alone can be matched by translation. Differentiate the
    # signed turn at the root and spread its three gradients locally.
    for torque, k, base, count in [(6.5, 24, 0.005, 130), (5.5, 22, 0.005, 16)]:
        w = np.stack(
            [
                np.exp(-((a - p) ** 2 + (b - p) ** 2) / k)
                for p in [0, c / np.sqrt(2), np.sqrt(2) * c]
            ]
        )
        w /= w.sum(1)[:, None]
        for j in range(count):
            theta, gradient = moment(q)
            if j % 10 == 0:
                print(j, theta, flush=True)
            G = (w.T @ gradient) * torque
            for r in range(5):
                d = 0.063 * 1.38**r
                b0 = (d**2 * (S @ q) + base**2 * y + G) / (d**2 + base**2)
                p = (advance if not r else fine)(
                    q, b0, np.hypot(base, d), 0.008, 0.014, 28, 7
                )
                steps = candidate(q, p, 6)
                if steps:
                    break
            else:
                raise ValueError(f"turning stalled at {j}")
            q = steps[-1]
            yield from steps
    print("final spine angle", moment(q)[0])


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("name", choices=["wing", "neck"])
    name = parser.parse_args().name
    data = np.load(J / (name + ".npz"))
    seed = data[str(max(map(int, data.files)))][-1]
    np.save(J / (name + "-end.npy"), np.stack(list(relax(name == "wing", seed))))
