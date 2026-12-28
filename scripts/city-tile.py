#!/usr/bin/env python3
"""Crop one Z-up city mesh to an XY rectangle. Python 3.10+, standard library."""

import argparse
import hashlib
import json
import math
import os
import shutil
import sys
from array import array
from pathlib import Path
from tempfile import TemporaryFile


def unit(v):
    length = math.hypot(*v)
    if not length:
        raise ValueError("zero normal, check the source or recalculate normals")
    return tuple(x / length for x in v)


def cross(a, b, c):
    x, y, z = (j - i for i, j in zip(a, b))
    u, v, w = (j - i for i, j in zip(a, c))
    return y * w - z * v, z * u - x * w, x * v - y * u


def corner(token, streams):
    parts = token.split("/")
    if len(parts) > 3 or not parts[0]:
        raise ValueError(f"invalid face corner {token!r}")
    result = []
    for raw, values in zip(parts + ["", ""], streams):
        if not raw:
            result.append(())
            continue
        n = len(values) // 3
        i = int(raw)
        i = i - 1 if i >= 0 else i + n
        if not 0 <= i < n:
            raise ValueError(f"out-of-range OBJ index in {token!r}")
        result.append(tuple(values[i * 3 : i * 3 + 3]))
    return result


def clip(poly, axis, limit, sign):
    """Clip one plane. Carry the same edge parameter through XYZ, UVW and normals."""
    out = []
    a = poly[-1]
    for b in poly:
        inside = (b[0][axis] - limit) * sign >= 0
        if inside != ((a[0][axis] - limit) * sign >= 0):
            # Always evaluate a shared edge from its lower coordinate.
            lo, hi = (a, b) if a[0][axis] < b[0][axis] else (b, a)
            t = (limit - lo[0][axis]) / (hi[0][axis] - lo[0][axis])
            p = [tuple(x + (y - x) * t for x, y in zip(u, v)) for u, v in zip(lo, hi)]
            p[0] = tuple(limit if i == axis else x for i, x in enumerate(p[0]))
            out.append(p)
        if inside:
            out.append(b)
        a = b
    return out


def triangles(face, planes):
    # City meshes use triangles. Convex quads are common in hand-built additions.
    if len(face) > 3:
        turns = [cross(face[i - 2][0], face[i - 1][0], p[0]) for i, p in enumerate(face)]
        ref = max(turns, key=lambda n: math.hypot(*n))
        if any(sum(x * y for x, y in zip(t, ref)) < -1e-15 for t in turns):
            raise ValueError("triangulate concave faces before cropping")
    for i in range(2, len(face)):
        poly = [face[0], face[i - 1], face[i]]
        for plane in planes:
            poly = clip(poly, *plane)
            if len(poly) < 3:
                break
        for j in range(2, len(poly)):
            yield poly[0], poly[j - 1], poly[j]


def index_corner(p, tables):
    if p[2]:
        p = [p[0], p[1], unit(p[2])]
    indices = [
        str(table.setdefault(row, len(table) + 1)) if row else "" for table, row in zip(tables, p)
    ]
    return "/".join(indices).rstrip("/")


def crop(args, body):
    source, target = args.source.resolve(), args.output.resolve()
    report = target.with_suffix(".json")
    if source in (target, report) or target.suffix.lower() != ".obj":
        raise ValueError("choose a distinct output .obj path")
    x0, y0, x1, y1 = args.bounds
    if not (all(map(math.isfinite, args.bounds)) and x0 < x1 and y0 < y1):
        raise ValueError("bounds must be finite with min < max on X and Y")
    planes = [(0, x0, 1), (0, x1, -1), (1, y0, 1), (1, y1, -1)]
    kinds = ["v", "vt", "vn"]
    streams = [array("d") for _ in kinds]
    tables = [{} for _ in kinds]
    state, previous, materials = {}, {}, {}
    libs, ignored = {}, set()
    digest = hashlib.sha256()
    faces = kept = count = degenerate = runs = missing_uv = missing_normals = 0
    with source.open("rb") as handle:
        for line, raw in enumerate(handle, 1):
            digest.update(raw)
            fields = raw.decode("utf-8-sig").partition("#")[0].split()
            if not fields:
                continue
            key, *data = fields
            try:
                if fields[-1].endswith(chr(92)):
                    raise ValueError("join continued lines before import")
                if key in kinds:
                    row = tuple(map(float, data))
                    if key == "vt" and len(row) in (1, 2):
                        row += (0.0,) * (3 - len(row))
                    if key == "v" and len(row) == 4 and row[-1] == 1:
                        row = row[:3]
                    if len(row) != 3 or not all(map(math.isfinite, row)):
                        raise ValueError(f"unsupported or non-finite {key} record")
                    streams[kinds.index(key)].extend(row)
                    continue
                if key == "mtllib":
                    # Repoint references without moving the MTL away from its own maps.
                    combined = " ".join(data)
                    if not data:
                        raise ValueError("mtllib requires a filename")
                    for name in [combined] if (source.parent / combined).is_file() else data:
                        path = source.parent / name
                        libs[Path(os.path.relpath(path, target.parent)).as_posix()] = path.is_file()
                    continue
                if key in ("o", "g", "s", "usemtl"):
                    state[key] = " ".join(data)
                    continue
                if key != "f":
                    ignored.add(key)
                    continue
                faces += 1
                face = [corner(token, streams) for token in data]
                if len(face) < 3 or len({tuple(map(bool, p)) for p in face}) != 1:
                    raise ValueError("invalid or inconsistent face attributes")
                if any(
                    all((p[0][axis] - limit) * sign < 0 for p in face) for axis, limit, sign in planes
                ):
                    continue
                first = True
                mat = state.get("usemtl", "(unassigned)")
                for tri in triangles(face, planes):
                    # 3D area matters here. Vertical facades have zero projected XY area.
                    if math.hypot(*cross(*(p[0] for p in tri))) <= 1e-12:
                        degenerate += 1
                        continue
                    if first:
                        first = False
                        kept += 1
                        if not count or previous.get("usemtl") != state.get("usemtl"):
                            runs += 1
                        for directive in ("o", "g", "s", "usemtl"):
                            if previous.get(directive) != state.get(directive):
                                print(directive, state[directive], file=body)
                        previous = state.copy()
                        print(f"# source_face {faces} line {line}", file=body)
                    print("f", *(index_corner(p, tables) for p in tri), file=body)
                    count += 1
                    missing_uv += int(not tri[0][1])
                    missing_normals += int(not tri[0][2])
                    materials[mat] = materials.get(mat, 0) + 1
            except ValueError as exc:
                raise ValueError(f"{source.name}:{line}: {exc}") from exc
    if not count:
        raise ValueError("no non-degenerate triangles inside bounds")
    origin = args.origin or [(x0 + x1) / 2, (y0 + y1) / 2, min(p[2] for p in tables[0])]
    if not all(map(math.isfinite, origin)):
        raise ValueError("origin must be finite")
    target.parent.mkdir(parents=True, exist_ok=True)
    with target.open("w", encoding="utf-8", newline="\n") as dest:
        print("# Local Z-up crop. Source SHA-256", digest.hexdigest(), file=dest)
        print("# Add source origin", *origin, file=dest)
        if args.credit:
            print("#", args.credit, file=dest)
        for lib in libs:
            print("mtllib", lib, file=dest)
        for key, table in zip(kinds, tables):
            for row in table:
                if key == "v":
                    row = tuple(x - o for x, o in zip(row, origin))
                if key == "vt" and row[2] == 0:
                    row = row[:2]
                print(key, *(format(x, ".15g") for x in row), file=dest)
        body.seek(0)
        shutil.copyfileobj(body, dest)
    result = {
        "source": source.name,
        "sha256": digest.hexdigest(),
        "credit": args.credit,
        "bounds_xy": args.bounds,
        "source_origin_xyz": origin,
        "source_faces": faces,
        "retained_faces": kept,
        "triangles": count,
        "local_min_xyz": [min(v[i] for v in tables[0]) - origin[i] for i in range(3)],
        "local_max_xyz": [max(v[i] for v in tables[0]) - origin[i] for i in range(3)],
        "vertices": len(tables[0]),
        "texture_coordinates": len(tables[1]),
        "normals": len(tables[2]),
        "material_runs": runs,
        "triangles_by_material": materials,
        "triangles_without_uv": missing_uv,
        "triangles_without_normals": missing_normals,
        "degenerate_fragments_skipped": degenerate,
        "ignored_records": sorted(ignored),
        "missing_material_libraries": [name for name, exists in libs.items() if not exists],
        "obj_bytes": target.stat().st_size,
        "budget": {"triangles": args.max_triangles, "material_runs": args.max_runs},
        "within_budget": count <= args.max_triangles and runs <= args.max_runs,
    }
    report.write_text(json.dumps(result, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    print(f"{count} triangles, {runs} material runs. Report {report}")
    if not result["within_budget"]:
        print("Crop exceeds the specified budget.", file=sys.stderr)
        return 1
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument(
        "--bounds", type=float, nargs=4, required=True, metavar=("XMIN", "YMIN", "XMAX", "YMAX")
    )
    parser.add_argument("--origin", type=float, nargs=3, metavar=("X", "Y", "Z"))
    parser.add_argument("--credit", default="", help="Source credit to include in OBJ and report")
    parser.add_argument("--max-triangles", type=int, default=50000)
    parser.add_argument("--max-runs", type=int, default=12)
    args = parser.parse_args()
    if min(args.max_triangles, args.max_runs) <= 0 or len(args.credit.splitlines()) > 1:
        parser.error("use positive budgets and a single-line credit")
    try:
        with TemporaryFile(mode="w+", encoding="utf-8", newline="\n") as body:
            return crop(args, body)
    except (OSError, ValueError, OverflowError) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    sys.exit(main())
