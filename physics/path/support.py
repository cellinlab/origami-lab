"""Falsification experiment. Do not replace the web paths with these motions."""

import json
import os
import subprocess
import sysconfig
from pathlib import Path

import numpy as np
from crosscheck import unpack

root = Path(".work/path/support")
root.mkdir(exist_ok=True, parents=True)
solver = root / "fit"
audit = root / "sweep"
site = Path(sysconfig.get_paths()["purelib"])
eigen = os.getenv("EIGEN_INCLUDE_DIR", site / "cmeel.prefix/include/eigen3")
flags = [os.getenv("CXX", "c++"), "-std=c++20", "-O3", "-DNDEBUG", "-Iphysics"]
subprocess.run(
    [*flags, f"-I{eigen}", "physics/path/advance.cpp", "-o", solver], check=True
)
subprocess.run([*flags, "physics/body/audit.cpp", "-o", audit], check=True)


def positions(file):
    data = file.read_bytes()
    n = int.from_bytes(data[:4], "little")
    return np.frombuffer(data[-48 * n :], "<f8").reshape(2, n, 3)[0]


def probe(step, frame, gain, source):
    folder = root / f"{step}-{frame}-{gain}"
    folder.mkdir(exist_ok=True)
    ref = positions(Path(f"public/physics/body-{step}-b.bin"))
    start = positions(source)
    corners = [10, 126, 30 if step == 9 else 64]
    marks = start[:176]
    stop = marks.copy()
    stop[corners] = ref[corners]
    move = folder / "move"
    np.stack([marks + (stop - marks) * t for t in [0.2, 0.4, 0.6, 0.8, 1.0]]).tofile(
        move
    )
    with (folder / "solve.log").open("w") as out:
        subprocess.run(
            [
                solver,
                source,
                move,
                str(folder) + "/",
                "4",
                "lift",
                ".0006",
                ".000001",
                ".004",
                "0",
                str(gain),
            ],
            check=True,
            stdout=out,
        )
    tests = [folder / f"{k}.bin" for k in range(5)]
    run = subprocess.run(
        [audit, source, *tests], check=False, capture_output=True, text=True
    )
    if run.returncode not in [0, 1] or len(run.stdout.splitlines()) != 6:
        raise RuntimeError(run.stderr)
    rows = list(map(json.loads, run.stdout.splitlines()))[1:]
    (folder / "sweep.json").write_text(json.dumps(rows))

    def dist(x):
        return np.linalg.norm(x[corners] - ref[corners], axis=1).max()

    return dict(
        step=step,
        frame=frame,
        gain=gain,
        initial=dist(start),
        remaining=dist(positions(tests[-1])),
        minimum=min(r["gauge"][0] for r in rows),
        passed=run.returncode == 0,
        **{
            key: sum(r[key] for r in rows)
            for key in ["failed", "uncertain", "hinges", "inverted"]
        },
    )


out = []
for step, indices in [(9, [0, 25, 42]), (17, [0, 126])]:
    folder = root / str(step)
    folder.mkdir(exist_ok=True)
    files = unpack(step, folder)
    for k in indices:
        for gain in [12, 160]:
            result = probe(step, k, gain, files[k])
            print(json.dumps(result), flush=True)
            out.append(result)
(root / "report.json").write_text(json.dumps(out, indent=2))
