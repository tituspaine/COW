"""Run with python3 test/city-tile.test.py. The fixture is original and synthetic."""

from pathlib import Path
from tempfile import TemporaryDirectory
import hashlib
import json
import math
import subprocess
import sys

script = Path(__file__).resolve().parents[1] / "scripts" / "city-tile.py"
mesh = """mtllib quay.mtl
o Station
g roof
s 2
usemtl copper
v 25490000 6668000 12
v 25490004 6668000 12
v 25490004 6668004 12
v 25490000 6668004 12
vt 0 0
vt 1 0
vt 1 1
vt 0 1
vn 0 0 1
f 1/1/1 2/2/1 3/3/1 4/4/1
g wall
usemtl brick
v 25490000 6668002 10
v 25490004 6668002 10
v 25490004 6668002 12
vn 0 -1 0
f -3//-1 -2//-1 -1//-1
v 25490002 6668000 10
f 1 2 -1
"""

with TemporaryDirectory() as tmp:
    src = Path(tmp) / "block.obj"
    out = Path(tmp) / "crops" / "west.obj"
    src.write_text(mesh)
    (src.parent / "quay.mtl").touch()
    cmd = [
        sys.executable,
        str(script),
        str(src),
        str(out),
        "--bounds",
        "25490001",
        "6668001",
        "25490003",
        "6668003",
    ]
    subprocess.run(cmd, check=True)
    result = json.loads(out.with_suffix(".json").read_text())
    assert result["source_origin_xyz"] == [25490002, 6668002, 10]
    assert result["retained_faces"] == 2 and result["source_faces"] == 3
    assert result["sha256"] == hashlib.sha256(src.read_bytes()).hexdigest()
    assert result["triangles_by_material"] == {"copper": 2, "brick": 2}
    assert result["triangles_without_uv"] == 2 and not result["missing_material_libraries"]
    lines = out.read_text().splitlines()
    assert "mtllib ../quay.mtl" in lines and "s 2" in lines
    assert "# source_face 1 line 15" in lines and "# source_face 2 line 22" in lines
    assert {"o Station", "g wall", "g roof", "usemtl copper", "usemtl brick"} <= set(lines)
    rows = lambda kind: [
        tuple(map(float, line.split()[1:])) for line in lines if line.startswith(kind + " ")
    ]
    positions, uv = rows("v"), rows("vt")
    assert all(-1 <= x <= 1 and -1 <= y <= 1 for x, y, z in positions)
    assert len(rows("vn")) == 2
    area = 0
    for line in lines:
        if not line.startswith("f ") or "//" in line:
            continue
        triangle = []
        for ref in line.split()[1:]:
            v, t, n = map(int, ref.split("/"))
            x, y, z = positions[v - 1]
            assert uv[t - 1] == ((x + 2) / 4, (y + 2) / 4) and z == 2
            triangle.append((x, y))
        a, b, c = triangle
        area += ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2
    assert math.isclose(area, 4)
    assert subprocess.run(cmd + ["--max-runs", "1"], capture_output=True).returncode == 1
    assert not json.loads(out.with_suffix(".json").read_text())["within_budget"]
    seams = []
    for left, right in [(25490001, 25490002), (25490002, 25490003)]:
        part = cmd + ["--origin", "25490002", "6668002", "10", "--credit", "Synthetic station"]
        part[5], part[7] = str(left), str(right)
        subprocess.run(part, check=True, capture_output=True)
        lines = out.read_text().splitlines()
        assert "# Synthetic station" in lines
        seams.append({v for v in rows("v") if v[0] == 0})
    assert seams[0] == seams[1] and len(seams[0]) >= 4
    src.write_text(mesh + "f 1 2 999\n")
    assert subprocess.run(cmd, capture_output=True).returncode == 2
    print("PASS: geometry, seams, winding, UVs, normals, groups, credits, budgets and invalid indices")
