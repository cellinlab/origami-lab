"""C14 sizing exercise. Motion in mm, seconds, loads in N or mN as labelled."""

import json
from pathlib import Path

import numpy as np
from take import reactions


def compute():
    root = Path(__file__).resolve().parents[2]
    src = root / "src/line"
    directory = root / ".work/line"
    data = json.loads((directory / "C14-layout.json").read_text())
    meta = json.loads((src / "grip.json").read_text())
    assert (
        meta["grid"]
        == json.loads((src / "../physics/kami.json").read_text())["gridHash"]
    )
    center = np.array(meta["centroid"]) * [-1, 1, -1]
    mass = 0.15**2 * 65 / 1000
    # No credit for vacuum. The same eight pads take the weight for
    # the entire outbound extension, up to the calibrated vertical handoff.
    rows = []
    reference = None
    for seat, time, poses in zip(
        data["seats"], data["batchDuration"], data["layouts"], strict=True
    ):
        for row in poses[:6]:
            pads = (
                np.array([p["center"] for p in row["fingers"] if p["shape"] == "ball"])
                - row["paper"]
            )
            if reference is None:
                reference = pads
            np.testing.assert_allclose(pads, reference, atol=1.0e-9)
        travel = abs(poses[1]["y"] - seat)
        assert poses[2]["y"] == poses[8]["y"] == seat and poses[9]["y"] == poses[1]["y"]
        dt = time / 1000
        peak = 10 / np.sqrt(3) * travel / 1000 / dt**2
        speed = 1.875 * travel / dt
        assert peak < 6 * 0.25 / 1.6**2
        cases = [
            reactions(pads, center, 0.15, [0, a, 0], mass) for a in (-peak, 0, peak)
        ]
        rows.append(
            {
                "travel_mm": travel,
                "seconds": dt,
                "peak_mm_s": speed,
                "peak_m_s2": peak,
                "grip": cases,
            }
        )
    # Size the entire axis against the fastest section, including the
    # original C12 cubic pickup. One simple span as a compliance estimate.
    carriage = 0.8
    gravity = 9.80665
    drag = 2.0
    accel = max(6 * 0.25 / 1.6**2, *(row["peak_m_s2"] for row in rows))
    speed = max(1.5 * 250 / 1.6, *(row["peak_mm_s"] for row in rows))
    thrust = (carriage + mass) * accel / 2 + drag
    radius = 6.0
    eta = 0.8
    load = (carriage + mass) * (gravity + 6 * 0.046 / 0.8**2) / 2
    rail = 18 * 16**3 / 12 * 0.4
    legs = [
        p["center"][1]
        for p in data["layouts"][0][0]["nest"]
        if p["id"].startswith("rack-leg1at")
    ]
    span = int(max(abs(np.diff(legs))))
    sag = load * span**3 / (48 * 69000 * rail)
    return {
        "paper_kg": mass,
        "paths": rows,
        "carriage_kg": carriage,
        "drag_per_axis_N": drag,
        "effective_I_mm4": rail,
        "span_mm": span,
        "axis_load_N": load,
        "static_sag_mm": sag,
        "axis_thrust_N": thrust,
        "peak_mm_s": speed,
        "drive_radius_mm": radius,
        "efficiency": eta,
        "peak_rpm": speed * 60 / (2 * np.pi * radius),
        "drive_torque_Nmm": thrust * radius / eta,
    }


if __name__ == "__main__":
    result = compute()
    file = Path(".work/line/C14-loads.json")
    file.write_text(json.dumps(result, indent=2) + "\n")
    for row in result.pop("paths"):
        print("peak mN", max(f["peak_mN"] for f in row.pop("grip")), row)
    print(result)
