"""Build a compact locomotion atlas from local CMU BVH files. Requires NumPy and SciPy."""

import numpy as np
from scipy.spatial.transform import Rotation as R


def read(path):
    txt = open(path).read().split("MOTION")
    names = []
    parents = {}
    offsets = {}
    channels = {}
    stack = []
    for line in txt[0].splitlines():
        s = line.strip().split()
        if not s:
            continue
        if s[0] in ("ROOT", "JOINT", "End"):
            n = s[1] if s[0] != "End" else stack[-1] + "Tip"
            names.append(n)
            parents[n] = stack[-1] if stack else None
            stack.append(n)
        elif s[0] == "OFFSET":
            offsets[stack[-1]] = np.array([float(f) for f in s[1:]])
        elif s[0] == "CHANNELS":
            channels[stack[-1]] = s[2:]
        elif s[0] == "}":
            stack.pop()
    x = np.array([np.fromstring(l, sep=" ") for l in txt[1].strip().splitlines()[2:][:710]])
    dt = float(txt[1].split("Frame Time:")[1].split()[0])
    P = {}
    Q = {}
    i = 0
    for n in names:
        par = parents[n]
        ch = channels.get(n, [])
        if par == None:
            P[n] = x[:, :3]
            i += 3
            ch = ch[3:]
        else:
            P[n] = P[par] + Q[par].apply(offsets[n])
        if ch:
            q = R.from_euler("".join(j[0] for j in ch), x[:, i : i + 3], degrees=True)
            Q[n] = q if par == None else Q[par] * q
            i += 3
    assert i == x.shape[1]
    scale = 0.848 / sum(np.linalg.norm(offsets[n]) for n in ("LeftLeg", "LeftFoot"))
    root = (P["LeftUpLeg"] + P["RightUpLeg"]) * 0.5
    side = np.mean(P["RightUpLeg"] - P["LeftUpLeg"], axis=0)
    side[1] = 0
    side /= np.linalg.norm(side)
    forward = np.cross([0, 1, 0], side)
    T = np.array([side, [0, 1, 0], forward]).T * scale
    return {n: v @ T for n, v in {**P, "hip": root}.items()}, dt


def compile_clip(p, start, end, strike, jump=False):
    """Retarget 120 Hz CMU trajectories to 32 uniformly spaced samples of game pose."""
    k = slice(start, end)
    hip = p["hip"][k]

    def smooth(v):
        return gaussian_filter(v, 1.6, axis=0)

    def centred(v):
        return v - v.mean(axis=0)

    def trend(v):
        return v - np.linspace(v[:4].mean(), v[-4:].mean(), len(v))

    def euler(s):
        vector = p["Right" + s][k] - p["Left" + s][k]
        return centred(np.arctan2(vector[:, 2], vector[:, 0])), centred(
            np.arctan2(vector[:, 1], vector[:, 0])
        )

    yaw, roll = euler("UpLeg")
    upper, tilt = euler("Arm")
    neck = p["Neck"][k] - hip
    bend = centred(np.arctan2(neck[:, 2], neck[:, 1]))
    channels = [trend(hip[:, 0]), centred(hip[:, 1]), yaw, roll, upper, tilt, bend]
    for side in ["Left", "Right"]:
        ankle = p[side + "Foot"][k]
        toe = p[side + "ToeBase"][k] - ankle
        toe_angle = np.arctan2(toe[:, 1], np.hypot(toe[:, 0], toe[:, 2]))
        delta = ankle - hip
        # Remove each performer's ankle marker offset. Leave game-world jump height to physics.
        lift = ankle[:, 1] - np.percentile(ankle[:, 1], 7)
        if jump:
            lift = 0.845 + delta[:, 1]
        channels.extend(
            [
                centred(delta[:, 0]),
                np.maximum(lift, 0),
                delta[:, 2],
                np.clip(toe_angle + 0.322, -1.08, 0.52),
            ]
        )
    a = smooth(np.array(channels).T)
    if not jump:
        # Blend the seam away from contact, then phase-align on left foot contact.
        n = len(a)
        a -= np.linspace(-0.5, 0.5, n)[:, None] * (a[-1] - a[0])
        a = gaussian_filter(a, 1.6, axis=0, mode="wrap")
        a = np.roll(a, start - strike, axis=0)
    else:
        a[:, 1] = np.clip(hip[:, 1] - np.maximum(hip[:, 1] - 0.899, 0) - 0.899, -0.095, 0.05)
    grid = np.linspace(0, len(a) - 1 if jump else len(a), 32, endpoint=jump)
    return (
        np.rint(np.column_stack([np.interp(grid, np.arange(len(c)), c) for c in a.T]) * 1000)
        .astype(int)
        .flatten()
        .tolist()
    )


if __name__ == "__main__":
    from scipy.ndimage import gaussian_filter1d as gaussian_filter
    import json, sys, pathlib

    folder = pathlib.Path(sys.argv[1])
    out = {}
    for kind, name, a, b, c in [
        ("walk", "35_01", 116, 250, 151),
        ("jog", "02_03", 32, 126, 54),
        ("sprint", "127_07", 48, 125, 79),
        ("back", "132_13", 421, 586, 479),
        ("low", "136_09", 550, 702, 593),
        ("jump", "16_01", 115, 193, 115),
    ]:
        p, dt = read(folder / (name + ".bvh"))
        assert len(p["hip"]) >= b and abs(dt - 1 / 120) < 0.00001
        out[kind] = compile_clip(p, a, b, c, kind == "jump")
    print(
        "// CMU Graphics Lab. Run scripts/retarget.py on the source BVHs to regenerate. See third-party/ASSETS.md."
    )
    print("export default " + json.dumps(out, separators=(",", ":")) + ";")
