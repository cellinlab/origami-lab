"""Quantize the candidate before checking and repairing each linear chord."""

import argparse
import gzip
import struct
import subprocess
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from motion import D, Petal, plan, propose, scan, start

folds = 31
tops = 40
lifts = 197
scale = 2**22


def quantize(q):
    return np.rint(q * scale) / scale


def refine(fix, q, p, depth=0):
    raw = subprocess.check_output(
        [D / "check", "--whole"], input=np.stack([q, p]).astype("<f8").tobytes()
    )
    row = np.fromstring(raw, sep=" ")
    if row.shape != (9,) or min(row[5:7]) < 1:
        raise ValueError(f"clearance {row}")
    if row[1] == 0:
        return [p]
    if depth >= 5:
        raise ValueError(f"unresolved strain {row}")
    z = quantize(
        fix((q + p) / 2, g=0.01925, margin=0.0003, count=10, step=0.48, imax=110)
    )
    if scan(z, 14).max() > 0.01966:
        z = quantize(fix(z, g=0.01928, margin=0.00035, count=15, step=0.36, imax=155))
    return refine(fix, q, z, depth + 1) + refine(fix, z, p, depth + 1)


def encode(groups, branch=False):
    # Each phase starts at the preceding endpoint except lift, which
    # starts at the original net after both exact retraces.
    initial = start()
    idx = np.triu_indices(115)

    def integers(q):
        return np.rint(q.reshape(115, 115, 3)[idx] * scale).astype("i8")

    prev = integers(initial)
    stream = bytearray(struct.pack("<4s3I", b"PET1", *[len(group) for group in groups]))
    stream += initial.astype("<f8").tobytes()
    for k, group in enumerate(groups):
        if k == 2:
            prev = integers(initial)
        for t, net in group:
            cur = integers(net)
            delta = cur - prev
            if np.max(np.abs(delta)) >= 2**31:
                raise ValueError("delta overflow")
            stream += struct.pack("<d", t) + delta.astype("<i4").tobytes()
            prev = cur
    filename = "petal.bin"
    if branch:
        # A trajectory delta based at the same quantized control net.
        prefix = 144
        split = len(groups[0]) + len(groups[1]) + prefix
        offset = 16 + initial.size * 8 + split * (8 + 12 * len(idx[0]))
        parent = gzip.decompress((D / "petal.bin").read_bytes())
        if parent[16:offset] != stream[16:offset]:
            raise ValueError("inconsistent common history")
        stream = (
            struct.pack(
                "<4sIII",
                b"HLD1",
                split,
                len(groups[2]) - prefix,
                struct.unpack_from("<I", parent, 12)[0],
            )
            + stream[offset:]
        )
        filename = "retained.bin"
    with (
        open(D / filename, "wb") as f,
        gzip.GzipFile(filename="", fileobj=f, mode="wb", mtime=0, compresslevel=6) as z,
    ):
        z.write(stream)


def assemble(load, branch=False):
    model = Petal(5)

    def phase(name, length, distance):
        ts = [t for t, _ in plan(model, name, distance)]
        seq = []
        for i in range(length):
            rows = load(name, i)
            for j, q in enumerate(rows, 1):
                seq.append((ts[i] + (ts[i + 1] - ts[i]) * j / len(rows), q))
        print(name, len(seq), seq[-1][0], flush=True)
        return seq

    encode(
        [phase("flap", folds, 1), phase("top", tops, 0.45), phase("lift", lifts, 1.2)],
        branch,
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--retained", action="store_true")
    branch = parser.parse_args().retained

    def flap():
        if branch:
            return
        q = propose("flap", start(), folds, 1, 0.03, 0.5, 18, 6, 5, 0.01895, 0.02)
        propose("top", q, tops, 0.45, 0.015, 0.5, 24, 7, 6, 0.01885, 0.02)

    def lift():
        propose(
            "lift",
            start(),
            lifts,
            1.2,
            0.023,
            0.61,
            18,
            5,
            5,
            0.0189,
            0.023,
            retained=branch,
        )

    with ThreadPoolExecutor(2) as pool:
        job = pool.submit(flap)
        lift()
        job.result()
    fix = Petal(5).fix

    def key(label, k):
        name = "retained" if branch and label == "lift" and k >= 120 else label
        return name + str(k)

    def repair(task):
        name, i = task

        if branch and (name != "lift" or i < 120):
            return

        def read(label, k):
            return quantize(np.load(D / (key(label, k) + ".npy")))

        q = (
            read(name, i - 1)
            if i
            else read("flap", folds - 1)
            if name == "top"
            else start()
        )
        rows = refine(fix, q, read(name, i))
        np.save(D / ("group_" + key(name, i)), np.stack(rows))

    with ThreadPoolExecutor(4) as pool:
        list(
            pool.map(
                repair,
                [
                    (name, i)
                    for name, n in [("flap", folds), ("top", tops), ("lift", lifts)]
                    for i in range(n)
                ],
            )
        )
    assemble(lambda name, i: np.load(D / ("group_" + key(name, i) + ".npy")), branch)
