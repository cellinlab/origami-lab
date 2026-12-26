"""Independent Additive CCD and stretch check on the decoded web payload."""

import argparse
import gzip
import hashlib
import json
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np


def unpack(step, folder):
    base = Path(f"public/physics/body-{step}-b.bin").read_bytes()
    packed = Path(f"public/physics/path-{step}.bin").read_bytes()
    for payload, name in [(base, "body"), (packed, "paths")]:
        rows = json.loads(Path(f"src/physics/{name}.json").read_text())
        digest = next(row["hash"] for row in rows if row["step"] == step)
        if hashlib.sha256(payload).hexdigest() != (
            digest[1] if name == "body" else digest
        ):
            raise ValueError("Wrong web payload")
    data = gzip.decompress(packed)
    magic, s, n, count, pivot = map(int, np.frombuffer(data, "<u4", 5))
    if (
        magic != 0x314C464F
        or s != step
        or pivot >= count
        or n != int.from_bytes(base[:4], "little")
    ):
        raise ValueError("Unexpected path header")
    code = np.frombuffer(data, np.uint8, offset=20).reshape(count - 1, 4, 6 * n)
    code = (
        code.transpose(0, 2, 1)
        .copy()
        .view("<u4")
        .reshape(count - 1, 6 * n)
        .astype(np.int64)
    )
    delta = (code >> 1) ^ -(code & 1)
    seed = np.frombuffer(base[-48 * n :], "<f8")
    paths = [folder / f"{k}.bin" for k in range(count)]
    paths[pivot].write_bytes(base)
    for seq, direction in [(delta[:pivot], -1), (delta[pivot:], 1)]:
        for i, row in enumerate(np.cumsum(seq, axis=0), start=1):
            pos = seed + row / (2**27)
            paths[pivot + i * direction].write_bytes(
                base[: -48 * n] + pos.astype("<f8").tobytes()
            )
    return paths


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("step", choices=[9, 17], type=int)
    with tempfile.TemporaryDirectory() as d:
        files = unpack(cli.parse_args().step, Path(d))
        subprocess.run(
            [sys.executable, "physics/body/crosscheck.py", *files], check=True
        )
