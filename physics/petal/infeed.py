"""Guide the leading edge inward, then recover the hub. Distances in mm.

The weights shape a kinematic proposal. Acceptance is separate, on the
decoded solid, the swept display shells and the original material regions.
"""

import gzip
import hashlib
import json
from pathlib import Path

import numpy as np
from closure import Continue, pack
from generate import quantize, scale
from motion import D
from scipy import sparse as sp


def getq(name="closure", start=510, spans=24, *, since=None):
    report = json.loads(Path(f"src/physics/{name}.json").read_text())
    raw = Path(f"public/physics/{name}.bin").read_bytes()
    if hashlib.sha256(raw).hexdigest() != report["hash"]:
        raise ValueError("unexpected predecessor")
    data = gzip.decompress(raw)
    if tuple(np.frombuffer(data, "<u4", 4)) != (0x31534C43, start, spans, 20010):
        raise ValueError("unexpected previous path dimensions")
    deltas = np.frombuffer(data, dtype="<i4", offset=16).reshape(spans + 1, -1, 3)
    if since is None:
        return expand(deltas.sum(0) / scale)
    if not 0 <= since <= spans:
        raise ValueError("invalid first span")
    return [expand(q / scale) for q in deltas.cumsum(0)[since:]]


def expand(net):
    idx = np.triu_indices(115)
    out = np.zeros((115, 115, 3))
    out[idx] = net
    out[(idx[1], idx[0])] = net * [-1, 1, 1]
    return out.reshape(-1, 3)


class Feed(Continue):
    def __init__(self, initial):
        super().__init__(initial)
        self.recover = False
        self.turn = False
        self.a, self.b = self.sheet.a, self.sheet.b
        self.T = sp.block_diag([self.sheet.S] * 3, format="csr") @ self.grid[3]

    def step(self, q):
        K, rate = (0.45, 0.069) if self.recover else (0.6, 0.09)
        w, t, pin, reg, stiff, preserve, rim = 15, 0.11, 600, 30, 240, 0.1, 50
        a, b = self.a, self.b
        z = self.sheet.S @ q
        x = self.project(q)
        delta = self.goal - z
        J = self.membrane(q)
        # Focus extra weight along a continuous portion of the leading edge
        side = np.exp(-((a / 5) ** 2) - ((b - 104) / w) ** 2)
        weights = (
            0.01
            + 0.04 * np.exp(-a * a / 60)
            + 0.05 * np.exp(-((a - 75) ** 2 + (b - 75) ** 2) / 100)
            + 0.04 * np.exp(-(a * a + b * b) / 140)
        )
        wanted = (
            delta / np.maximum(17, np.linalg.norm(delta, axis=-1, keepdims=True)) * rate
        )
        wanted[:, 0] *= 1.4
        wanted += self.lock * ((self.prev - z) * 0.01 - wanted)
        weights = np.tile(weights, 3)
        H = self.T.T @ self.T.multiply(weights[:, None])
        rhs = self.T.T @ (weights * wanted.T.ravel())
        # Aim x and z components at the narrowing rim, leaving y free to slide
        rimw = np.r_[side * K, side * 0, side * K * t]
        rimv = np.r_[
            np.full(len(a), rate),
            a * 0,
            -rate * (z[:, 2] / np.maximum(-z[:, 0], 10)).clip(0, 1),
        ]
        H += self.T.T @ self.T.multiply(rimw[:, None])
        rhs += self.T.T @ (rimw * rimv)
        H += pin * (self.pin.T @ self.pin)
        rhs += pin * 0.004 * (self.pin.T @ (self.prev - z)[self.end].T.ravel())
        H += (
            reg * self.curvature
            + 0.03 * self.gradient
            + stiff * (J.T @ J)
            + preserve * self.hold
        )
        C, _ = self.pairs(q, x)
        g = C @ x
        C = C[g < 0.20]
        g = C @ x
        H += rim * C.T @ C
        rhs += rim * C.T @ np.maximum(0, 0.119 - g)
        if not self.recover:
            return H, rhs, C, x
        # Keep the edge guide active during recovery. Do not pin a paper crease to space.
        gp, gt, rate, axis, mass = 0.65, 0.22, 0.125, 1.05, 0.04
        wanted = delta / np.maximum(np.linalg.norm(delta, axis=1), 18)[:, None] * rate
        wanted[:, 1] *= axis
        w = gp * np.exp(-((a - 75) ** 2 + (b - 75) ** 2) / 110) + gt * np.exp(
            -(a * a + b * b) / 120
        )
        w += mass * np.exp(-((a - 38) ** 2 + (b - 50) ** 2) / 1200)
        W = self.T.T.multiply(np.tile(w, 3))
        H, rhs = H + W @ self.T, rhs + W @ wanted.T.ravel()
        if self.turn:
            # Carry material near the inner turn along with the leading edge.
            # Let the two resting corners slip under the original guides.
            near = np.exp(-((a - 27) ** 2 + (b - 116) ** 2) / 47)
            A = self.T.T.multiply(np.r_[near, near * 0, near * 0])
            H += A @ self.T
            rhs += A @ np.full(3 * len(a), 0.127)
            side = 0.24 * np.exp(-(a**2 + (b - 75) ** 2) / 140)
            hub = 1.2 * np.exp(-((a - 75) ** 2 + (b - 75) ** 2) / 125)
            tip = 0.4 * np.exp(-(a**2 + b**2) / 160)
            A = self.T.T.multiply(np.tile(side + hub + tip, 3))
            target = (
                delta / np.maximum(np.linalg.norm(delta, axis=1), 12)[:, None] * 0.19
            )
            target[:, 0] *= 1.5
            H, rhs = H + A @ self.T, rhs + A @ target.T.ravel()
        return H, rhs, C, x

    def move(self, q, *, iterations=24, tolerance=0.019705, projection=None):
        H, b, C, x = self.step(q)
        ratio, cut, damp, coef, add, amp, lim, r, act = (
            85000,
            0.0171,
            0.000017,
            0.001,
            0.03,
            0.89,
            0.01956,
            0.003,
            0.01,
        )
        if projection is not None:
            speed, regularization, memory, add, amp = projection
            b = b * speed
            damp *= regularization
            coef *= regularization
            act *= memory
            r *= regularization
        # Slow motion near the stretch limit before imposing the local corrections.
        self.density = 6
        A, e = self.evaluate(x, cut, 0)
        wt = ratio * (0.0004 / np.maximum(0.01976 - e - cut, 0.00008)) ** 3
        v = self.sheet.solve(H + A.T @ A.multiply(wt[:, None]), b)
        y = x + v
        G = C[C @ y < 0.14]
        M = damp * (H + G.T @ G + 0.01 * self.mass) + coef * A.T @ A.multiply(
            np.minimum(1, wt * 0.002)[:, None]
        )
        # Bias the projection toward preserving the proposed five marker displacements.
        a, b0 = self.a, self.b
        ids = [
            np.argmin(np.hypot(a - u, b0 - v))
            for u, v in [(0, 0), (0, 75), (75, 75), (0, 150), (150, 150)]
        ]
        self.aim = self.T[[i + len(a) * j for i in ids for j in range(3)]]
        keep = self.aim.T @ self.aim
        M += r * keep
        for it in range(iterations):
            self.density = 12
            A, e = self.evaluate(y, lim, 0.00018)
            g = C @ y
            p = quantize(self.pos(y))
            if self.peak < tolerance and g.min(initial=np.inf) > 0.112:
                return p
            if it > 6 and self.peak > 0.025:
                raise ValueError("divergent projection")
            if it == iterations - 1:
                raise ValueError("unresolved projection")
            w = np.clip((e + 0.00018) / 0.00033, 0.03, 1) ** 2
            R = A.T @ A.multiply(w[:, None])
            G = C[g < 0.12]
            R += 0.08 * G.T @ G
            f = A.T @ (w * np.maximum(e, 0)) + 0.08 * G.T @ np.minimum(0, G @ y - 0.115)
            d = self.sheet.solve(M + R, f + act * r * keep @ (y - x - v))
            y -= d * amp
            M += add * R


if __name__ == "__main__":
    raw = np.memmap(D / "kami.seed", dtype="<f8", mode="r", shape=(480, 115**2, 3))
    model = Feed(raw[0])
    nets = [getq()]
    for k in range(70):
        model.recover = k >= 36
        model.turn = k >= 62
        nets.append(model.move(nets[-1]))
        print(k + 1, model.peak, flush=True)
    result = pack(nets, 534)
    (D / "infeed.bin").write_bytes(result)
    if result != Path("public/physics/infeed.bin").read_bytes():
        raise ValueError("check generated candidate before replacing the recorded path")
