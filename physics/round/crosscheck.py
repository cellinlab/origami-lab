"""Reconstruct the shell from each saved double-precision refined pose."""

import argparse
import json
import subprocess
import sys
from pathlib import Path

cli = argparse.ArgumentParser(description=__doc__)
cli.add_argument("step", choices=[9, 17], type=int)
step = cli.parse_args().step
rows = json.loads(Path("src/physics/paths.json").read_text())
count = next(row["count"] for row in rows if row["step"] == step)
files = [Path(f".work/round/{step}/decoded/{k}.bin") for k in range(count)]
subprocess.run([sys.executable, "physics/body/crosscheck.py", *files], check=True)
